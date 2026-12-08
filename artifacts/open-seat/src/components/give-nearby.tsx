import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, LocateFixed, Loader2, MapPin, Search, UtensilsCrossed, Landmark, HeartHandshake, Sparkles, ArrowRight } from 'lucide-react';
import {
  listCampaignsNearby, listTables, useGetCurrentUser, useListDemoCities, getListDemoCitiesQueryKey, type NearbyCampaign,
} from '@workspace/api-client-react';
import { Panel, SkeletonBlock, inputCls, errorText } from '@/components/shell';
import { PlaceSuggest } from '@/components/place-suggest';
import { LaunchGoodLogo } from '@/components/launchgood-logo';
import { formatMoney } from '@/components/payments';
import { isWebGLSupported } from '@/components/tables-map';
import { cn } from '@/lib/utils';

const CampaignMap = lazy(() => import('@/components/campaign-map'));

type GroupId = 'all' | 'food' | 'masjid' | 'people' | 'more';
const GROUPS: { id: GroupId; label: string; icon: typeof MapPin; cats: string[] }[] = [
  { id: 'all', label: 'All', icon: Sparkles, cats: [] },
  { id: 'food', label: 'Iftars & food', icon: UtensilsCrossed, cats: ['food-water'] },
  { id: 'masjid', label: 'Masjid projects', icon: Landmark, cats: ['mosque-community'] },
  { id: 'people', label: 'Families in need', icon: HeartHandshake, cats: ['emergency-relief', 'orphans', 'refugee', 'women', 'health'] },
  { id: 'more', label: 'Learning & more', icon: Sparkles, cats: ['education', 'creative', 'qurbani', 'other'] },
];
const groupOf = (c: NearbyCampaign): GroupId => GROUPS.slice(1).find((g) => c.categories.some((x) => g.cats.includes(x)))?.id ?? 'more';
const RADII = [10, 25, 50, 100];

interface Where { lat: number; lng: number; label: string; how: 'guess' | 'device' | 'typed' }

/**
 * "Give local": what is needed near you, live from LaunchGood, next to tonight's open seats.
 * Your position is only held in this page's memory. It is not saved, and it leaves the server
 * rounded to about 1 km. Until you choose, the nearest city is guessed from the clock's time zone.
 */
export function GiveNearby() {
  const { data: session } = useGetCurrentUser();
  const user = session?.user ?? null;
  const cities = useListDemoCities({ query: { queryKey: getListDemoCitiesQueryKey(), staleTime: 300_000 } }).data;
  const [where, setWhere] = useState<Where | null>(null);
  const [typed, setTyped] = useState('');
  const [km, setKm] = useState(50);
  const [group, setGroup] = useState<GroupId>('all');
  const [locating, setLocating] = useState(false);
  const [locMsg, setLocMsg] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [showAll, setShowAll] = useState(false);
  const listRef = useRef<HTMLUListElement | null>(null);

  // A starting point that needs no permission: the city matching the browser's time zone
  useEffect(() => {
    if (where || !cities?.length) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const c = cities.find((x) => x.timeZone === tz);
    if (c) setWhere({ lat: c.lat, lng: c.lng, label: c.city, how: 'guess' });
  }, [cities]); // eslint-disable-line react-hooks/exhaustive-deps

  const useDevice = () => {
    if (!navigator.geolocation) { setLocMsg('This browser can’t share a location. Type your city instead.'); return; }
    setLocating(true);
    setLocMsg('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setTyped('');
        setWhere({ lat: pos.coords.latitude, lng: pos.coords.longitude, label: 'your location', how: 'device' });
      },
      () => { setLocating(false); setLocMsg('Location wasn’t shared. That’s fine: type your city or area instead.'); },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  };

  const near = useQuery({
    queryKey: ['give-nearby', where?.lat.toFixed(2), where?.lng.toFixed(2), km],
    queryFn: () => listCampaignsNearby({ lat: where!.lat, lng: where!.lng, km }),
    enabled: !!where,
    staleTime: 5 * 60_000,
    gcTime: 5 * 60_000,
    retry: false,
  });
  // Tonight's open seats within the same distance (the server already applies who may see which table)
  const seats = useQuery({
    queryKey: ['give-nearby-seats', where?.lat.toFixed(2), where?.lng.toFixed(2), km, user?.id ?? 'anon'],
    queryFn: () => listTables({ lat: where!.lat, lng: where!.lng }),
    enabled: !!where,
    staleTime: 60_000,
    select: (rows) => {
      const inRange = rows.filter((t) => t.distanceKm != null && t.distanceKm <= km && t.seatsLeft > 0 && t.status === 'open');
      return { tables: inRange.length, seats: inRange.reduce((n, t) => n + t.seatsLeft, 0) };
    },
  });

  const all = near.data?.campaigns ?? [];
  const counts = useMemo(() => {
    const m: Record<GroupId, number> = { all: all.length, food: 0, masjid: 0, people: 0, more: 0 };
    for (const c of all) m[groupOf(c)] += 1;
    return m;
  }, [all]);
  const shown = useMemo(() => {
    const list = group === 'all' ? all : all.filter((c) => groupOf(c) === group);
    // A pin tapped on the map brings its campaigns to the top
    return picked.length ? [...list.filter((c) => picked.includes(c.id)), ...list.filter((c) => !picked.includes(c.id))] : list;
  }, [all, group, picked]);
  const pins = useMemo(() => shown.filter((c) => c.lat != null && c.lng != null).map((c) => ({ id: c.id, lat: c.lat!, lng: c.lng!, title: c.title })), [shown]);
  const visible = showAll ? shown : shown.slice(0, 6);
  useEffect(() => { setPicked([]); setShowAll(false); }, [group, where?.lat, where?.lng, km]);

  return (
    <section className="space-y-4 px-4 md:px-0" data-testid="section-give-nearby">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">Near you · live from <LaunchGoodLogo className="h-3 text-foreground" /></p>
          <h2 className="font-display mt-1 text-2xl md:text-3xl">What’s needed close to home</h2>
        </div>
      </div>

      {/* Where */}
      <Panel className="space-y-3 p-4">
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <button type="button" onClick={useDevice} disabled={locating} data-testid="button-use-location"
            className={cn('inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition', where?.how === 'device' ? 'bg-primary text-primary-foreground' : 'border border-primary text-primary hover:bg-primary/5')}>
            {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />}
            {where?.how === 'device' ? 'Using your location' : 'Use my location'}
          </button>
          <span className="hidden text-xs text-muted-foreground md:inline">or</span>
          <PlaceSuggest
            className="flex-1"
            value={typed}
            onChange={setTyped}
            onPick={(p) => { setTyped(p.name); setLocMsg(''); setWhere({ lat: p.lat, lng: p.lng, label: p.name, how: 'typed' }); }}
            placeholder="Type a city or area"
            ariaLabel="Search near a city or area"
            inputClassName={cn(inputCls, 'h-11 pl-9')}
            leading={<Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" />}
            testId="input-nearby-place"
          />
          <div className="flex shrink-0 rounded-full bg-secondary/70 p-1" role="group" aria-label="Distance">
            {RADII.map((r) => (
              <button key={r} type="button" onClick={() => setKm(r)} aria-pressed={km === r} data-testid={`radius-${r}`}
                className={cn('rounded-full px-3 py-1.5 text-xs font-semibold', km === r ? 'bg-card shadow-sm' : 'text-muted-foreground')}>{r} km</button>
            ))}
          </div>
        </div>
        <p className="text-[11px] leading-relaxed text-muted-foreground" aria-live="polite">
          {locMsg || (where?.how === 'guess'
            ? `Showing near ${where.label}, guessed from your clock’s time zone. Share your location or type a place for a closer search.`
            : where
              ? `Showing within ${km} km of ${where.label}.`
              : 'Choose a place to see what’s needed nearby.')}
          {' '}Your location is used for this search only and is never saved.
        </p>
      </Panel>

      {where && (
        <>
          {/* Tonight's seats nearby (Open Seat's own tables) */}
          {seats.data && (
            <Link href="/tables" className="flex items-center gap-3 rounded-2xl border border-accent/40 bg-accent/5 px-4 py-3 transition hover:bg-accent/10" data-testid="link-nearby-seats">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground"><UtensilsCrossed className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1 text-sm">
                {seats.data.seats > 0
                  ? <><span className="font-semibold">{seats.data.seats} open iftar seat{seats.data.seats === 1 ? '' : 's'}</span> at {seats.data.tables} table{seats.data.tables === 1 ? '' : 's'} within {km} km tonight{user ? '' : ' (sign in to claim one)'}.</>
                  : <>No open iftar seats within {km} km tonight. A host near you could change that.</>}
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          )}

          {/* Kinds of need */}
          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:px-0" role="tablist" aria-label="Kind of need">
            {GROUPS.map((g) => (
              <button key={g.id} role="tab" aria-selected={group === g.id} onClick={() => setGroup(g.id)} data-testid={`nearby-group-${g.id}`}
                className={cn('inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-sm font-semibold transition', group === g.id ? 'bg-primary text-primary-foreground' : 'bg-secondary/70 text-muted-foreground hover:text-foreground')}>
                <g.icon className="h-4 w-4" />{g.label}
                {near.data && <span className={cn('rounded-full px-1.5 text-[11px]', group === g.id ? 'bg-white/20' : 'bg-background')}>{counts[g.id]}</span>}
              </button>
            ))}
          </div>

          {near.isLoading ? <SkeletonBlock className="h-72" /> : near.isError ? (
            <Panel className="text-sm">
              <p>{errorText(near.error)}</p>
              <button onClick={() => near.refetch()} className="mt-2 text-sm font-semibold text-primary">Try again</button>
            </Panel>
          ) : !all.length ? (
            <Panel className="text-sm text-muted-foreground">LaunchGood lists no active campaigns within {km} km of {where.label}. Try a wider distance, or see the campaigns abroad below.</Panel>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="relative h-64 overflow-hidden rounded-3xl bg-[#14142b] lg:sticky lg:top-20 lg:col-span-5 lg:h-[460px]">
                {isWebGLSupported() ? (
                  <Suspense fallback={<div className="grid h-full place-items-center text-xs text-[#c9c6e4]">Loading map…</div>}>
                    <CampaignMap pins={pins} centre={where} radiusKm={km} selectedId={picked[0] ?? null}
                      onSelect={(ids) => { setPicked(ids); setShowAll(false); listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }} />
                  </Suspense>
                ) : <div className="grid h-full place-items-center px-6 text-center text-xs text-[#c9c6e4]">The map needs WebGL. The list has everything.</div>}
                {!near.data?.live && <span className="absolute left-3 top-3 rounded-full bg-[#f4a940] px-2.5 py-1 text-[11px] font-semibold text-[#14142b]">Sample data</span>}
              </div>
              <div className="lg:col-span-7">
                <ul ref={listRef} className="space-y-2.5" data-testid="list-nearby-campaigns">
                  {visible.map((c) => {
                    const pct = c.goalMinor > 0 ? Math.min(100, Math.round((c.raisedMinor / c.goalMinor) * 100)) : null;
                    const g = GROUPS.find((x) => x.id === groupOf(c))!;
                    return (
                      <li key={c.id}>
                        <a href={c.url} target="_blank" rel="noopener noreferrer" data-testid={`card-nearby-${c.id}`}
                          className={cn('block rounded-2xl border bg-card p-4 transition hover:border-accent/70', picked.includes(c.id) ? 'border-accent ring-1 ring-accent' : 'border-card-border')}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">
                                <span className="inline-flex items-center gap-1"><g.icon className="h-3 w-3" />{g.label}</span>
                                {c.distanceKm != null && <span className="text-muted-foreground">· {c.distanceKm < 1 ? 'under 1' : Math.round(c.distanceKm)} km</span>}
                              </p>
                              <p className="font-display mt-1 text-lg leading-snug">{c.title}</p>
                              <p className="mt-0.5 truncate text-xs text-muted-foreground">{c.organisation}{c.location ? ` · ${c.location}` : ''}</p>
                            </div>
                            <ExternalLink className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
                          </div>
                          <div className="mt-3 flex items-center justify-between gap-3 text-xs">
                            <span><span className="font-semibold">{formatMoney(c.raisedMinor, c.currency)}</span> raised{c.goalMinor > 0 ? ` of ${formatMoney(c.goalMinor, c.currency)}` : ''}</span>
                            <span className="shrink-0 text-muted-foreground">
                              {c.donationCount > 0 ? `${c.donationCount} supporter${c.donationCount === 1 ? '' : 's'}` : ''}
                              {c.daysLeft != null ? `${c.donationCount > 0 ? ' · ' : ''}${c.daysLeft} day${c.daysLeft === 1 ? '' : 's'} left` : ''}
                            </span>
                          </div>
                          {pct !== null && <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} /></div>}
                        </a>
                      </li>
                    );
                  })}
                </ul>
                {shown.length > visible.length && (
                  <button onClick={() => setShowAll(true)} className="mt-3 w-full rounded-2xl border border-border py-2.5 text-sm font-semibold hover:bg-secondary" data-testid="button-nearby-more">
                    Show all {shown.length}
                  </button>
                )}
                <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
                  {near.data?.live
                    ? <>Campaigns and totals come live from LaunchGood. Giving happens on LaunchGood; Open Seat takes no payment here and has not vetted these campaigns.{near.data.truncated ? ' Showing the first 200 in this area.' : ''}</>
                    : <>Sample data: add LaunchGood credentials to see real campaigns.</>}
                </p>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
