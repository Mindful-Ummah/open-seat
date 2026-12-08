import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { CinemaFrame } from './CinemaFrame';
import { GlobePoster, TablePoster } from './Poster';
import type { GeoPoint, TableSceneProps } from './shots';

/* ------------------------------------------------------------------ */
/* Generic: the shared table scene, any shot.                          */
/* ------------------------------------------------------------------ */

export function TableScene({ className, ...scene }: TableSceneProps & { className?: string }) {
  const finite = scene.shot === 'seatClose' || scene.shot === 'globe';
  return (
    <CinemaFrame
      className={className}
      scene={scene}
      skippable={finite}
      onDone={scene.onDone}
      poster={() => (scene.shot === 'globe' ? <GlobePoster fromLabel={scene.from?.label} toLabel={scene.to?.label} /> : <TablePoster />)}
    />
  );
}

/* ------------------------------------------------------------------ */
/* 1. Home hero: ambient drift along the table.                        */
/* ------------------------------------------------------------------ */

export interface DuskTableHeroProps {
  /** Open seats nearby tonight: each is a lantern glowing faintly. */
  openSeats?: number;
  /** Seats already claimed (lit lanterns). */
  lit?: number;
  /** 1 morning → 0 at maghrib (HomeSummary.fractionUntilMaghrib). */
  maghribFraction?: number;
  className?: string;
}

export function DuskTableHero({ openSeats, lit = 0, maghribFraction, className }: DuskTableHeroProps) {
  const open = Math.max(0, Math.round(openSeats ?? 0));
  const seatCount = Math.min(48, Math.max(12, open + lit));
  return (
    <>
      <CinemaFrame
        className={className}
        scene={{ shot: 'drift', seatCount, litCount: Math.min(lit, seatCount), openCount: openSeats === undefined ? 0 : open, maghribFraction }}
        poster={() => <TablePoster />}
      />
      <p className="sr-only">
        Illustration: a long, low iftar table at dusk in an open courtyard. Each place setting has a small brass lantern;
        {openSeats !== undefined ? ` ${open} lanterns glow faintly for tonight's open seats nearby.` : ''}
      </p>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 2. Seat confirmed: one lantern catches flame (≤ 2 s, tap to skip).  */
/* ------------------------------------------------------------------ */

export interface SeatLitMomentProps {
  /** Seats at this table (default 8). */
  seatCount?: number;
  /** Seats taken including yours (lit lanterns after the moment). */
  litCount?: number;
  /** Lanterns that catch flame together (your party). */
  partySize?: number;
  /** Play once per key (e.g. claim id); later visits show the lit still. */
  playKey?: string;
  onDone?: () => void;
  className?: string;
  /** Visible text equivalent under the scene. */
  caption?: ReactNode;
}

const playedKey = (k: string) => `open-seat:lit:${k}`;

export function SeatLitMoment({ seatCount = 8, litCount, partySize = 1, playKey, onDone, className, caption }: SeatLitMomentProps) {
  const [alreadyPlayed] = useState(() => {
    if (!playKey) return false;
    try {
      return sessionStorage.getItem(playedKey(playKey)) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!playKey) return;
    try {
      sessionStorage.setItem(playedKey(playKey), '1');
    } catch {
      /* ignore */
    }
  }, [playKey]);
  const seats = Math.max(2, Math.min(64, Math.round(seatCount)));
  const party = Math.max(1, Math.min(4, Math.round(partySize)));
  const lit = Math.max(party, Math.min(seats, Math.round(litCount ?? party)));
  const [ignited, setIgnited] = useState(alreadyPlayed);
  return (
    <figure className={cn('overflow-hidden rounded-3xl border border-card-border bg-[hsl(238_45%_10%)]', className)}>
      <CinemaFrame
        className="aspect-[16/10] w-full"
        eager
        startAtEnd={alreadyPlayed}
        skippable
        loadBudgetMs={2500}
        onDone={() => {
          setIgnited(true);
          onDone?.();
        }}
        scene={{ shot: 'seatClose', seatCount: seats, litCount: lit, igniteCount: party }}
        poster={({ reducedMotion }) => <TablePoster focus="seat" ignite={!alreadyPlayed && !reducedMotion} />}
      />
      <figcaption className="flex items-center gap-2.5 px-4 py-3 text-sm text-[hsl(40_50%_92%)]">
        <span className={cn('cinema-dot', ignited && 'cinema-dot-lit')} aria-hidden="true" />
        <span>{caption ?? 'Your lantern is lit. Your seat is confirmed.'}</span>
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* 3. Virtual table: each seat slides on at the far end (0.4 s each).  */
/* ------------------------------------------------------------------ */

export interface GrowingTableProps {
  /** Number of virtual seats (place settings) at the table. */
  seats: number;
  /** Of those, how many have been served (lit lanterns). Default 0. */
  litCount?: number;
  className?: string;
  /** Visible text equivalent; pass false to render your own nearby. */
  caption?: ReactNode | false;
}

export function GrowingTable({ seats, litCount = 0, className, caption }: GrowingTableProps) {
  const n = Math.max(0, Math.min(400, Math.round(seats)));
  return (
    <figure className={cn('overflow-hidden rounded-3xl border border-card-border bg-[hsl(238_45%_10%)]', className)}>
      <CinemaFrame
        className="aspect-[16/9] w-full"
        skippable
        startAtEnd
        scene={{ shot: 'pullBack', seatCount: n, litCount: Math.min(n, Math.max(0, litCount)) }}
        poster={() => <TablePoster />}
      />
      {caption !== false && (
        <figcaption className="px-4 py-3 text-sm text-[hsl(40_50%_92%)]" aria-live="polite">
          {caption ?? `${n} ${n === 1 ? 'place' : 'places'} set${litCount ? ` · ${litCount} served` : ''}`}
        </figcaption>
      )}
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* 4. Light across the world (≤ 4 s, tap to skip).                     */
/* ------------------------------------------------------------------ */

export interface LightAcrossWorldProps {
  from: GeoPoint;
  to: GeoPoint;
  /** Lanterns that light at the destination (seats sponsored). */
  litCount: number;
  onDone?: () => void;
  className?: string;
  caption?: ReactNode | false;
}

export function LightAcrossWorld({ from, to, litCount, onDone, className, caption }: LightAcrossWorldProps) {
  const scene = useMemo(
    () => ({ shot: 'globe' as const, seatCount: litCount, litCount, from, to }),
    [from, to, litCount],
  );
  return (
    <figure className={cn('overflow-hidden rounded-3xl border border-card-border bg-[hsl(236_60%_5%)]', className)}>
      <CinemaFrame
        className="aspect-[4/3] w-full sm:aspect-[16/10]"
        eager
        skippable
        onDone={onDone}
        scene={scene}
        poster={() => <GlobePoster fromLabel={from.label} toLabel={to.label} />}
      />
      {caption !== false && (
        <figcaption className="px-4 py-3 text-sm text-[hsl(40_50%_92%)]">
          {caption ?? `A thread of light from ${from.label} to ${to.label}: ${litCount} ${litCount === 1 ? 'lantern' : 'lanterns'} lit.`}
        </figcaption>
      )}
    </figure>
  );
}
