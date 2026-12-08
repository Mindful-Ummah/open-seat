/**
 * Shot list for the Open Seat table scene.
 *
 * Every scene is the same world (one long, low iftar table at dusk) with a
 * different camera path and timing. Tune the feel here; nothing else in the
 * cinema code hard-codes timing.
 *
 * This file must stay free of three.js imports: it is read by the light
 * (non-lazy) wrapper code too.
 */

export type ShotName = 'drift' | 'seatClose' | 'pullBack' | 'globe';

export interface GeoPoint {
  lat: number;
  lng: number;
  label: string;
}

export interface TableSceneProps {
  /** Place settings on the table (each has one small brass lantern). */
  seatCount: number;
  /** Lanterns that are lit (claimed / served). The rest are open or pledged. */
  litCount: number;
  shot: ShotName;
  /** 1 in the morning, 0 at maghrib. Drives the sky; <= 0 plays the maghrib moment once. */
  maghribFraction?: number;
  /** Seat index the seatClose shot settles on. */
  highlightSeat?: number;
  /** Number of lanterns that catch flame in seatClose (party size). Default 1. */
  igniteCount?: number;
  /** For the hero: how many unlit lanterns glow faintly as "open seats". Defaults to all unlit. */
  openCount?: number;
  /** Globe shot endpoints. */
  from?: GeoPoint;
  to?: GeoPoint;
  /** Called once when a finite shot has played (or was skipped). */
  onDone?: () => void;
}

export const SHOTS = {
  /** Ambient hero loop: slow, low dolly along the table. */
  drift: {
    fps: 30,
    durationSec: 0, // loops forever
    dof: false,
    camera: {
      fov: 34,
      fovPortrait: 52,
      height: 0.7,
      side: -1.35, // metres off the table centre line (arcade side)
      lookHeight: 0.6,
      lookAhead: 6,
      lookSide: -0.35,
      /** Portrait screens: the page text covers the lower half, so look down and lift the table into the top third. */
      portrait: { height: 1.05, lookHeight: -0.55, side: -1.2, lookAhead: 6.5 },
      periodSec: 70, // one full there-and-back
      travel: 2.4, // metres travelled along the table
    },
  },
  /** Confirmation: ease to one place setting, its lantern catches flame. */
  seatClose: {
    fps: 60,
    durationSec: 2.0,
    approachSec: 1.35,
    igniteAt: 0.85,
    igniteSec: 0.7,
    dof: true,
    camera: {
      fov: 30,
      fovPortrait: 44,
      start: { back: 1.25, height: 0.92, side: 1.35 },
      end: { back: 0.5, height: 0.6, side: 0.86 },
    },
  },
  /** Virtual table: each new seat slides on at the far end while the camera pulls back. */
  pullBack: {
    fps: 60,
    perSeatSec: 0.4,
    maxSec: 4,
    slideMetres: 1.6,
    dof: false,
    camera: {
      fov: 34,
      fovPortrait: 50,
      damping: 2.6, // higher = snappier camera follow
    },
  },
  /** Dark globe, dusk terminator, a thread of light, lanterns lighting in sequence. */
  globe: {
    fps: 60,
    durationSec: 3.9,
    threadStart: 0.3,
    threadEnd: 2.1,
    lanternsStart: 2.15,
    lanternsEnd: 3.5,
    dof: false,
    camera: { fov: 30, fovPortrait: 42, startDistance: 4.6, endDistance: 3.9 },
  },
  /** Maghrib moment: sky finishes its shift to night, stars appear, lanterns brighten once. */
  maghrib: { durationSec: 3.2 },
  /** Frame rate once a finite shot has finished (lantern flicker only). */
  settledFps: 24,
} as const;

export function shotDuration(shot: ShotName, extra?: { seatsAdded?: number }): number {
  switch (shot) {
    case 'drift':
      return 0;
    case 'seatClose':
      return SHOTS.seatClose.durationSec;
    case 'globe':
      return SHOTS.globe.durationSec;
    case 'pullBack':
      return Math.min(SHOTS.pullBack.maxSec, SHOTS.pullBack.perSeatSec * Math.max(1, extra?.seatsAdded ?? 1));
  }
}
