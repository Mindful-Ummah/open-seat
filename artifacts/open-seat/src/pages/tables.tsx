import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import {
  MapPin, LocateFixed, Search, Clock, Landmark, ChevronRight, CheckCircle2, List, Globe2, X, Loader2, BookOpen, Users,
  Play, Pause, SkipForward, Sunset, Waypoints,
} from 'lucide-react';
import {
  useGetCurrentUser,
  useListTables,
  getListTablesQueryKey,
  useListMapTables,
  getListMapTablesQueryKey,
  useListMyClaims,
  getListMyClaimsQueryKey,
  useListDemoCities,
  useListMyPledges,
  getListMyPledgesQueryKey,
  getListDemoCitiesQueryKey,
  geocodePlace,
  type CityItem,
  type ListTablesParams,
  type ListMapTablesParams,
  type MapMarker,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, TypeBadge, btnGhost, inputCls, errorText } from '@/components/shell';
import { PlaceSuggest } from '@/components/place-suggest';
import type { MapFocus, CityBeacon, MapThreads } from '@/components/tables-map';
import { maghribAround, phaseOf, waveGeometry, formatCountdown, formatLocalTime, chainPath, greatCircle, type MaghribPhase } from '@/lib/sun';
import { cn } from '@/lib/utils';

const LazyTablesMap = lazy(() => import('@/components/tables-map'));

const REGION_OF: Record<string, string> = {
  Canada: 'North America', USA: 'North America',
  UAE: 'Middle East', 'Saudi Arabia': 'Middle East', Qatar: 'Middle East', Jordan: 'Middle East', Türkiye: 'Middle East', Turkey: 'Middle East',
  Egypt: 'Africa', Morocco: 'Africa', Nigeria: 'Africa', Senegal: 'Africa', Kenya: 'Africa', Somalia: 'Africa', Uganda: 'Africa', Ethiopia: 'Africa', 'South Africa': 'Africa',
  India: 'South Asia', Pakistan: 'South Asia', Bangladesh: 'South Asia',
  Malaysia: 'Asia', Singapore: 'Asia', Indonesia: 'Asia', Japan: 'Asia',
  UK: 'Europe', 'United Kingdom': 'Europe',
};
const REGIONS = ['North America', 'Middle East', 'Africa', 'South Asia', 'Asia', 'Europe'] as const;
const regionOf = (c: CityItem) => REGION_OF[c.country] ?? 'Elsewhere';

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export default function TablesPage() {
  const { data: session } = useGetCurrentUser();
  const user = session?.user ?? null;
  const myClaims = useListMyClaims({ query: { enabled: !!user, queryKey: getListMyClaimsQueryKey() } });
  const activeClaim = myClaims.data?.find((c) => c.status === 'confirmed') ?? null;
  const [view, setView] = useState<'list' | 'map'>('map');
  const [mapFailed, setMapFailed] = useState(false);
  const [gender, setGender] = useState<'brother' | 'sister'>('brother');
  const [family, setFamily] = useState(false);
  const [query, setQuery] = useState('');
  const [place, setPlace] = useState<{ label: string; lat: number; lng: number } | null>(null);
  const [masjidOnly, setMasjidOnly] = useState(false);
  const [geoMsg, setGeoMsg] = useState('');
  const [searching, setSearching] = useState(false);
  // Open on the maghrib line itself: the place on Earth where the sun is setting right now.
  const [focus, setFocus] = useState<MapFocus | null>(() => ({ lat: 16, lng: waveGeometry(Date.now()).maghribLng, zoom: 1.25, key: 'open' }));
  // Maghrib Wave clock: live, or scrubbed up to 24 h ahead
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [aheadMin, setAheadMin] = useState(0);
  const [tour, setTour] = useState<{ index: number; playing: boolean } | null>(null);
  const tourRef = useRef(tour);
  tourRef.current = tour;
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const simNow = nowMs + aheadMin * 60_000;
  const [selected, setSelected] = useState<MapMarker | null>(null);
  const [region, setRegion] = useState<string>('North America');
  const [showDirectory, setShowDirectory] = useState(false);
  const [dirStatus, setDirStatus] = useState<{ loading: boolean; count: number; note: string | null }>({ loading: false, count: 0, note: null });
  const [viewport, setViewport] = useState<{ lat: number; lng: number; zoom: number } | null>(null);

  const base: ListTablesParams = {};
  if (!user?.gender) base.guestGender = gender;
  if (family) base.partyKind = 'family';
  if (masjidOnly) base.masjidOnly = true;

  const listParams: ListTablesParams = { ...base, ...(place ? { lat: place.lat, lng: place.lng } : {}) };
  // World view: no lat/lng, so the server returns every permitted table tonight (each in its own timezone).
  const mapParams: ListMapTablesParams = { ...base };

  const { data: tables, isLoading, isError, error, refetch } = useListTables(listParams, {
    query: { enabled: view === 'list' || mapFailed, queryKey: getListTablesQueryKey(listParams) },
  });
  const mapQuery = useListMapTables(mapParams, {
    query: { enabled: view === 'map' && !mapFailed, queryKey: getListMapTablesQueryKey(mapParams), refetchInterval: 60_000 },
  });
  const citiesQuery = useListDemoCities({ query: { queryKey: getListDemoCitiesQueryKey(), staleTime: 60_000 } });
  const cities = citiesQuery.data ?? [];
  const regionCities = cities.filter((c) => regionOf(c) === region).sort((a, b) => b.openSeats - a.openSeats);

  const nearestCity = useMemo(() => {
    if (!viewport || viewport.zoom < 7 || !cities.length) return null;
    let best: CityItem | null = null, bestD = Infinity;
    for (const c of cities) {
      const d = haversineKm(viewport, c);
      if (d < bestD) { best = c; bestD = d; }
    }
    return bestD < 80 ? best : null;
  }, [viewport, cities]);

  // Where each city is in its evening: iftar now, soon, or later.
  const cityWave = useMemo(
    () =>
      cities
        .filter((c) => c.tableCount > 0)
        .map((c) => {
          const times = maghribAround(simNow, c.lat, c.lng);
          return { city: c, times, phase: phaseOf(simNow, times) as MaghribPhase };
        }),
    [cities, simNow],
  );
  const beacons: CityBeacon[] = useMemo(() => cityWave.map((w) => ({ key: w.city.key, lat: w.city.lat, lng: w.city.lng, phase: w.phase })), [cityWave]);
  const iftarNow = cityWave.filter((w) => w.phase === 'iftar').sort((a, b) => (b.times.last ?? 0) - (a.times.last ?? 0));
  const upcoming = cityWave.filter((w) => w.phase !== 'iftar' && w.times.next !== null).sort((a, b) => a.times.next! - b.times.next!);
  // The tour follows the sunset: cities at iftar now, then each city in the order maghrib reaches it.
  // Neighbouring cities (Fremont right after San Francisco) are skipped so every stop is a new place.
  const tourStops = useMemo(() => {
    const stops: typeof cityWave = [];
    for (const w of [...iftarNow, ...upcoming]) {
      if (stops.some((s2) => haversineKm(s2.city, w.city) < 120)) continue;
      stops.push(w);
      if (stops.length === 12) break;
    }
    return stops;
  }, [cityWave]); // eslint-disable-line react-hooks/exhaustive-deps
  const tourStopsRef = useRef(tourStops);
  tourStopsRef.current = tourStops;
  // Threads: every line is real. Sunset order from the clock, vouching from table data, giving from paid pledges.
  const [showThreads, setShowThreads] = useState(true);
  const myPledges = useListMyPledges({ query: { enabled: !!user, queryKey: getListMyPledgesQueryKey() } });
  const chainOrderKey = cityWave.slice().sort((a, b) => (a.times.next ?? Infinity) - (b.times.next ?? Infinity)).map((w) => w.city.key).join(',');
  const threads: MapThreads | null = useMemo(() => {
    if (!showThreads) return null;
    const order = cityWave.slice().sort((a, b) => (a.times.next ?? Infinity) - (b.times.next ?? Infinity)).map((w) => w.city);
    const markers = mapQuery.data ?? [];
    const masjids = markers.filter((m) => m.kind === 'masjid' && m.masjid_name);
    const vouch: [number, number][][] = [];
    for (const home of markers) {
      if (home.kind !== 'home_area') continue;
      for (const name of new Set(home.tables.map((t) => t.vouchingMasjidName))) {
        const m = masjids.find((x) => x.masjid_name === name && haversineKm(x, home) < 80);
        if (m) vouch.push([[m.lng, m.lat], [home.lng, home.lat]]);
      }
    }
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const me = cities.find((c) => c.timeZone === tz);
    const paidCities = new Set((myPledges.data ?? []).filter((p) => ['pledged', 'partly_served', 'served'].includes(p.status) && p.verified !== false).map((p) => p.partnerCity.toLowerCase()));
    const giving = me
      ? cities.filter((c) => paidCities.has(c.city.toLowerCase()) && c.key !== me.key).map((c) => greatCircle(me, c))
      : [];
    return { chain: order.length > 1 ? chainPath(order) : [], vouch, giving };
  }, [showThreads, chainOrderKey, mapQuery.data, myPledges.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const givingCount = threads?.giving.length ?? 0;

  // When the clock is scrubbed ahead, never claim it is happening "now".
  const iftarWord = aheadMin === 0 ? 'Iftar now' : 'At iftar';
  const reduceMotion = typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

  const shootStop = useCallback((index: number) => {
    const stop = tourStopsRef.current[index];
    if (!stop) return;
    setSelected(null);
    setFocus({
      lat: stop.city.lat, lng: stop.city.lng, zoom: 11.2, pitch: 56, bearing: ((index * 47) % 120) - 60,
      orbit: 28, dwellMs: 7500, durationMs: index === 0 ? 4200 : 5200, key: `tour-${index}-${Date.now()}`,
    });
  }, []);

  const startTour = () => {
    if (!tourStopsRef.current.length) return;
    setView('map');
    setTour({ index: 0, playing: true });
    shootStop(0);
  };
  const endTour = useCallback(() => {
    setTour(null);
    setFocus({ lat: 16, lng: waveGeometry(Date.now() + aheadMin * 60_000).maghribLng, zoom: 1.25, key: `world-${Date.now()}` });
  }, [aheadMin]);
  const tourGo = useCallback((index: number) => {
    if (index >= tourStopsRef.current.length) { endTour(); return; }
    setTour({ index, playing: true });
    shootStop(index);
  }, [endTour, shootStop]);

  // Advance the tour on a timer while it is playing
  useEffect(() => {
    if (!tour?.playing) return;
    const t = window.setTimeout(() => tourGo(tour.index + 1), reduceMotion ? 6000 : 12_500);
    return () => window.clearTimeout(t);
  }, [tour?.index, tour?.playing, tourGo, reduceMotion]);
  // Escape leaves the tour
  useEffect(() => {
    if (!tour) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') endTour(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [!!tour, endTour]); // eslint-disable-line react-hooks/exhaustive-deps
  const handleUserInteract = useCallback(() => {
    if (tourRef.current?.playing) setTour({ index: tourRef.current.index, playing: false });
  }, []);

  // Scrubbing time turns the globe so the sunset line stays in view (only from the world view).
  const scrub = (minutes: number) => {
    setAheadMin(minutes);
    if (tour || selected || (viewport?.zoom ?? 0) > 3.5) return;
    setFocus({ lat: 16, lng: waveGeometry(nowMs + minutes * 60_000).maghribLng, zoom: 1.25, ease: true, durationMs: 220, key: `scrub-${minutes}` });
  };

  const handleFallbackToList = useCallback(() => {
    setMapFailed(true);
    setView('list');
  }, []);

  const flyToCity = (c: CityItem) => {
    setSelected(null);
    setTour(null);
    setFocus({ lat: c.lat, lng: c.lng, zoom: 10.8, pitch: 48, bearing: -12, orbit: 14, dwellMs: 9000, key: `${c.key}-${Date.now()}` });
  };
  const flyWorld = () => {
    setSelected(null);
    setTour(null);
    setFocus({ lat: 16, lng: waveGeometry(simNow).maghribLng, zoom: 1.25, key: `world-${Date.now()}` });
  };

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setGeoMsg('');
    try {
      const r = await geocodePlace({ q });
      if (r.found && r.lat != null && r.lng != null) {
        setPlace({ label: r.label ?? q, lat: r.lat, lng: r.lng });
        setSelected(null);
        setFocus({ lat: r.lat, lng: r.lng, zoom: 11, key: `q-${Date.now()}` });
        setGeoMsg(`Showing tables near ${r.label ?? q}.`);
      } else {
        setGeoMsg(`We couldn't find "${q}". Try a city name or a postcode.`);
      }
    } catch {
      setGeoMsg('Search is unavailable right now. Pick a city below.');
    } finally {
      setSearching(false);
    }
  };

  const locate = () => {
    if (!navigator.geolocation) { setGeoMsg('Location is not available on this device.'); return; }
    setGeoMsg('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const pt = { label: 'your location', lat: p.coords.latitude, lng: p.coords.longitude };
        setPlace(pt);
        setQuery('');
        setFocus({ lat: pt.lat, lng: pt.lng, zoom: 11.5, key: `me-${Date.now()}` });
        setGeoMsg('Sorted by distance from you.');
      },
      () => setGeoMsg('Location permission was declined. Try a city or postcode.'),
    );
  };

  const chip = (on: boolean) => cn('h-9 rounded-full px-3.5 text-[13px] font-medium border transition', on ? 'bg-primary text-primary-foreground border-primary' : 'bg-card border-border text-foreground hover:border-accent/50');
  const showMap = view === 'map' && !mapFailed;
  const worldSeats = (mapQuery.data ?? []).reduce((s, m) => s + m.seats_left, 0);
  const worldPlaces = (mapQuery.data ?? []).length;

  return (
    <div>
      <PageHeader eyebrow="Tonight, around the world" title="Open seats at iftar">
        {user?.gender
          ? <>Showing tables open to {user.gender === 'sister' ? 'sisters' : 'brothers'}{family ? ' and families' : ''}. Each city counts its own tonight.</>
          : 'No account needed to look around. Each city counts its own tonight.'}
      </PageHeader>
      <div className="space-y-4 px-4 md:px-0">
        {activeClaim && (
          <Link href={`/tables/${activeClaim.tableId}`} className="block" data-testid="banner-active-claim">
            <Panel className="border-accent/50 bg-accent/5 p-4 transition-colors hover:bg-accent/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-accent">
                  <CheckCircle2 className="h-4 w-4" />
                  <span className="text-[11px] font-semibold uppercase tracking-[0.2em]">Your confirmed seat · party of {activeClaim.partySize}</span>
                </div>
                <span className="text-xs font-medium text-primary">View details & address →</span>
              </div>
              <p className="font-display mt-1 text-lg">{activeClaim.neighbourhood} · Iftar {activeClaim.iftarTime}</p>
              {activeClaim.address && <p className="text-xs text-muted-foreground">{activeClaim.address}{activeClaim.contactValue ? ` · ${activeClaim.contactValue}` : ''}</p>}
            </Panel>
          </Link>
        )}

        {/* Controls */}
        <Panel className="space-y-3 p-3.5 md:p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {!mapFailed && (
                <div className="inline-flex rounded-full border border-border bg-secondary/70 p-0.5" role="group" aria-label="View mode">
                  <button type="button" onClick={() => setView('map')} aria-pressed={view === 'map'}
                    className={cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition', view === 'map' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
                    data-testid="button-view-map">
                    <Globe2 className="h-3.5 w-3.5" />World
                  </button>
                  <button type="button" onClick={() => setView('list')} aria-pressed={view === 'list'}
                    className={cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition', view === 'list' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
                    data-testid="button-view-list">
                    <List className="h-3.5 w-3.5" />List
                  </button>
                </div>
              )}
              {!user?.gender && (
                <div className="flex gap-1.5" role="radiogroup" aria-label="I am a">
                  <button role="radio" aria-checked={gender === 'brother'} className={chip(gender === 'brother')} onClick={() => setGender('brother')} data-testid="button-gender-brother">Brother</button>
                  <button role="radio" aria-checked={gender === 'sister'} className={chip(gender === 'sister')} onClick={() => setGender('sister')} data-testid="button-gender-sister">Sister</button>
                </div>
              )}
              <button aria-pressed={family} className={chip(family)} onClick={() => setFamily(!family)} data-testid="toggle-family">My family</button>
              <button aria-pressed={masjidOnly} className={chip(masjidOnly)} onClick={() => setMasjidOnly(!masjidOnly)} data-testid="toggle-masjid-only">Masjid iftars</button>
            </div>
            <form className="flex gap-2 md:w-96" onSubmit={search} role="search">
              <PlaceSuggest
                className="flex-1"
                value={query}
                onChange={setQuery}
                onPick={(p) => {
                  const label = p.context ? `${p.name}, ${p.context.split(', ').slice(-1)[0]}` : p.name;
                  setQuery(p.name);
                  setPlace({ label, lat: p.lat, lng: p.lng });
                  setSelected(null);
                  setTour(null);
                  setFocus({ lat: p.lat, lng: p.lng, zoom: p.kind === 'city' ? 10.5 : 12, pitch: 40, key: `s-${Date.now()}` });
                  setGeoMsg(`Showing tables near ${label}.`);
                }}
                near={viewport && viewport.zoom > 4 ? { lat: viewport.lat, lng: viewport.lng } : null}
                placeholder="City, area or postcode"
                ariaLabel="Search a place"
                inputClassName={cn(inputCls, 'h-11 pl-9 pr-9')}
                testId="input-city"
                leading={<Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" />}
                trailing={searching
                  ? <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
                  : place ? (
                    <button type="button" aria-label="Clear place" onClick={() => { setPlace(null); setQuery(''); setGeoMsg(''); }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:text-foreground">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
              />
              <button type="button" onClick={locate} className={cn(btnGhost, 'h-11 w-11 px-0')} aria-label="Use my location" data-testid="button-locate">
                <LocateFixed className="h-5 w-5" />
              </button>
            </form>
          </div>
          {geoMsg && <p className="text-xs text-muted-foreground" data-testid="text-geo" aria-live="polite">{geoMsg}</p>}
        </Panel>

        {showMap ? (
          <div className="relative overflow-hidden rounded-[28px] border border-[#2a2a52] bg-[#14142b] shadow-[0_30px_60px_-30px_hsl(238_50%_10%/0.7)]" data-testid="world-map">
            <div className="relative h-[68dvh] min-h-[460px] md:h-[640px]">
              {mapQuery.isLoading ? (
                <div className="absolute inset-0 animate-pulse bg-[#17172f]" />
              ) : (
                <Suspense fallback={<div className="absolute inset-0 animate-pulse bg-[#17172f]" />}>
                  <LazyTablesMap
                    markers={mapQuery.data ?? []}
                    focus={focus}
                    selectedId={selected?.id ?? null}
                    onSelect={setSelected}
                    onViewportChange={setViewport}
                    showDirectory={showDirectory}
                    onDirectoryStatus={setDirStatus}
                    waveTime={aheadMin === 0 ? null : simNow}
                    beacons={beacons}
                    onUserInteract={handleUserInteract}
                    threads={threads}
                    onFallbackToList={handleFallbackToList}
                    className="absolute inset-0"
                  />
                </Suspense>
              )}

              {/* Top overlay: breadcrumb + live count */}
              <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 bg-gradient-to-b from-[#14142b]/90 via-[#14142b]/40 to-transparent p-3 pr-14 md:p-4 md:pr-16">
                <nav aria-label="Map breadcrumb" className="pointer-events-auto flex min-w-0 flex-wrap items-center gap-1 text-[12px] text-[#c9c6e4]">
                  <button onClick={flyWorld} className="rounded-full px-2 py-1 font-semibold text-[#fdf4e3] hover:bg-white/10" data-testid="crumb-world">World</button>
                  {nearestCity && (
                    <>
                      <ChevronRight className="h-3.5 w-3.5 opacity-50" />
                      <button onClick={() => flyToCity(nearestCity)} className="truncate rounded-full px-2 py-1 hover:bg-white/10">{nearestCity.city}</button>
                    </>
                  )}
                  {selected && (
                    <>
                      <ChevronRight className="h-3.5 w-3.5 opacity-50" />
                      <span className="truncate px-2 py-1 text-[#f4a940]">{selected.masjid_name ?? selected.neighbourhood}</span>
                    </>
                  )}
                </nav>
                <div className="shrink-0 rounded-full border border-white/10 bg-[#1d1c3c]/85 px-3 py-1.5 text-right backdrop-blur" aria-live="polite">
                  <p className="font-mono-ui text-[15px] leading-none text-[#f4a940]">{worldSeats.toLocaleString()}</p>
                  <p className="text-[10px] uppercase tracking-[0.16em] text-[#a9abd0]">seats · {worldPlaces} places</p>
                </div>
              </div>

              {/* Follow-the-sunset tour: letterbox + caption */}
              {tour && tourStops[tour.index] && (() => {
                const stop = tourStops[tour.index]!;
                const c = stop.city;
                const atIftar = stop.phase === 'iftar';
                return (
                  <>
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[46%] bg-gradient-to-t from-black/95 via-black/75 to-transparent" />
                    <div key={`${c.key}-${tour.index}`} className="absolute inset-x-0 bottom-0 z-20 px-5 pb-5 md:px-8 md:pb-7 tour-caption" role="status" aria-live="polite" data-testid="tour-caption">
                      <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-[#f4a940]">
                        <Sunset className="h-3.5 w-3.5" />
                        {atIftar ? iftarWord : `Maghrib in ${formatCountdown(stop.times.next! - simNow)}`}{aheadMin !== 0 && ` · ${formatCountdown(aheadMin * 60_000)} from now`}
                      </p>
                      <p className="font-display mt-1 text-[2.2rem] leading-none text-[#fdf4e3] md:text-[3.2rem]">{c.city}<span className="text-[#a9abd0]">, {c.country}</span></p>
                      <p className="mt-2 text-sm text-[#e6e3f7] md:text-base">
                        Maghrib {formatLocalTime(atIftar ? stop.times.last! : stop.times.next!, c.timeZone)} local ·{' '}
                        <span className="font-mono-ui text-[#f4a940]">{c.openSeats}</span> seat{c.openSeats === 1 ? '' : 's'} open at {c.tableCount} table{c.tableCount === 1 ? '' : 's'} tonight
                      </p>
                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <button onClick={() => setTour({ index: tour.index, playing: !tour.playing })} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#fdf4e3] px-4 text-xs font-semibold text-[#14142b]" data-testid="tour-toggle">
                          {tour.playing ? <><Pause className="h-3.5 w-3.5" />Pause</> : <><Play className="h-3.5 w-3.5" />Resume</>}
                        </button>
                        <button onClick={() => tourGo(tour.index + 1)} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/25 px-4 text-xs font-semibold text-[#fdf4e3] hover:bg-white/10" data-testid="tour-next">
                          <SkipForward className="h-3.5 w-3.5" />Next city
                        </button>
                        <button onClick={() => { setTour(null); setFocus({ lat: c.lat, lng: c.lng, zoom: 11.2, key: `stay-${Date.now()}` }); }} className="inline-flex h-9 items-center rounded-full border border-white/25 px-4 text-xs font-semibold text-[#fdf4e3] hover:bg-white/10">
                          See these tables
                        </button>
                        <button onClick={endTour} className="ml-auto text-xs text-[#a9abd0] underline-offset-2 hover:underline" data-testid="tour-exit">End tour</button>
                      </div>
                      <div className="mt-3 flex gap-1" aria-hidden>
                        {tourStops.map((_, i) => (
                          <span key={i} className={cn('h-0.5 flex-1 rounded-full', i < tour.index ? 'bg-[#f4a940]' : i === tour.index ? 'bg-[#fdf4e3]' : 'bg-white/20')} />
                        ))}
                      </div>
                    </div>
                  </>
                );
              })()}

              {/* Directory toggle */}
              <div className={cn('absolute bottom-3 left-3 z-10 flex max-w-[70%] flex-col items-start gap-1.5 md:bottom-4 md:left-4', tour && 'hidden')}>
                <button
                  onClick={() => setShowThreads((v) => !v)}
                  aria-pressed={showThreads}
                  className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold backdrop-blur transition',
                    showThreads ? 'border-[#f4a940] bg-[#f4a940] text-[#14142b]' : 'border-white/15 bg-[#1d1c3c]/85 text-[#fdf4e3] hover:border-white/30')}
                  data-testid="toggle-threads"
                >
                  <Waypoints className="h-3.5 w-3.5" />Threads
                </button>
                {showThreads && (
                  <p className="hidden rounded-xl bg-[#1d1c3c]/90 px-2.5 py-1.5 text-[11px] leading-snug text-[#c9c6e4] sm:block" data-testid="threads-legend">
                    {(viewport?.zoom ?? 0) >= 8
                      ? <>Dotted lines: each home table and the masjid that vouches for it.</>
                      : <>The thread links {cityWave.length} cities in the order maghrib reaches them tonight.{givingCount > 0 && <> White: your sponsored seats.</>}</>}
                  </p>
                )}
                <button
                  onClick={() => setShowDirectory((v) => !v)}
                  aria-pressed={showDirectory}
                  className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold backdrop-blur transition',
                    showDirectory ? 'border-[#c9bfa8] bg-[#c9bfa8] text-[#14142b]' : 'border-white/15 bg-[#1d1c3c]/85 text-[#fdf4e3] hover:border-white/30')}
                  data-testid="toggle-directory"
                >
                  {dirStatus.loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BookOpen className="h-3.5 w-3.5" />}
                  Masjid directory{showDirectory && dirStatus.count > 0 ? ` · ${dirStatus.count}` : ''}
                </button>
                {showDirectory && dirStatus.note && (
                  <p className="rounded-xl bg-[#1d1c3c]/90 px-2.5 py-1.5 text-[11px] leading-snug text-[#c9c6e4]">{dirStatus.note}</p>
                )}
                {showDirectory && !dirStatus.note && (
                  <p className="rounded-xl bg-[#1d1c3c]/90 px-2.5 py-1.5 text-[11px] leading-snug text-[#c9c6e4]">
                    Grey dots: masjids from OpenStreetMap. Listing ≠ vouching.
                  </p>
                )}
              </div>

              {/* Selected place sheet */}
              {selected && (
                <div className="absolute inset-x-2 bottom-2 z-20 max-h-[62%] overflow-hidden rounded-3xl border border-white/10 bg-[#fbf6ec] shadow-2xl md:inset-x-auto md:bottom-auto md:right-4 md:top-16 md:max-h-[calc(100%-5.5rem)] md:w-[360px]"
                  role="dialog" aria-label={`Tables at ${selected.masjid_name ?? selected.neighbourhood}`} data-testid="sheet-place">
                  <div className="flex items-start justify-between gap-3 border-b border-border/70 px-4 pb-3 pt-4">
                    <div className="min-w-0">
                      <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-accent">
                        {selected.kind === 'masjid' ? 'Masjid iftar · exact location' : 'Home tables · approximate area'}
                      </p>
                      <p className="font-display mt-1 truncate text-xl leading-tight">{selected.masjid_name ?? selected.neighbourhood}</p>
                      <p className="text-xs text-muted-foreground">
                        {selected.seats_left} seat{selected.seats_left === 1 ? '' : 's'} left · {selected.table_count} table{selected.table_count === 1 ? '' : 's'}
                      </p>
                    </div>
                    <button onClick={() => setSelected(null)} aria-label="Close" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="max-h-[calc(62dvh-90px)] space-y-2 overflow-y-auto p-3 md:max-h-[460px]">
                    {selected.tables.map((t) => (
                      <Link key={t.id} href={`/tables/${t.id}`} className="block rounded-2xl border border-card-border bg-card p-3 transition hover:border-accent/60" data-testid={`sheet-table-${t.id}`}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <TypeBadge type={t.type} />
                            <span className="truncate text-[13px] font-medium">{t.neighbourhood}</span>
                          </div>
                          <span className="font-mono-ui text-lg leading-none text-primary">{t.seatsLeft}<span className="text-[11px] text-muted-foreground">/{t.seatsTotal}</span></span>
                        </div>
                        <div className="mt-2 flex items-center justify-between text-[11.5px] text-muted-foreground">
                          <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />Iftar {t.iftarTime} local</span>
                          <span className="flex min-w-0 items-center gap-1"><Landmark className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{t.vouchingMasjidName}</span><ChevronRight className="h-3.5 w-3.5 shrink-0" /></span>
                        </div>
                      </Link>
                    ))}
                    {selected.kind === 'home_area' && (
                      <p className="px-1 pt-1 text-[11px] leading-relaxed text-muted-foreground">
                        Home addresses stay private. The host shares theirs only after your seat is confirmed.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Maghrib Wave: follow the sunset, or scrub the next 24 hours */}
            <div className="flex flex-col gap-3 border-t border-white/10 bg-[#101024] px-3 py-3 md:flex-row md:items-center md:gap-4 md:px-4" data-testid="wave-bar">
              <button onClick={tour ? endTour : startTour} disabled={!tourStops.length}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-[#f4a940] px-4 text-[13px] font-semibold text-[#14142b] transition active:scale-[0.98] disabled:opacity-40" data-testid="button-follow-sunset">
                {tour ? <><X className="h-4 w-4" />End tour</> : <><Play className="h-4 w-4" />Follow the sunset</>}
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3 text-[11px] text-[#a9abd0]">
                  <span className="truncate" aria-live="polite" data-testid="wave-status">
                    {iftarNow.length > 0
                      ? <><span className="font-semibold text-[#f4a940]">{iftarWord}</span> · {iftarNow.slice(0, 3).map((w) => w.city.city).join(', ')}{iftarNow.length > 3 ? ` +${iftarNow.length - 3}` : ''}</>
                      : upcoming[0]
                        ? <><span className="font-semibold text-[#fdf4e3]">Next maghrib</span> · {upcoming[0].city.city} in {formatCountdown(upcoming[0].times.next! - simNow)}</>
                        : 'The gold line is where the sun is setting right now.'}
                    {iftarNow.length > 0 && upcoming[0] && <span className="hidden sm:inline"> · next {upcoming[0].city.city} in {formatCountdown(upcoming[0].times.next! - simNow)}</span>}
                  </span>
                  <span className="shrink-0 font-mono-ui text-[#fdf4e3]">
                    {aheadMin === 0 ? 'Live' : `+${formatCountdown(aheadMin * 60_000)}`}
                    {aheadMin !== 0 && <button onClick={() => scrub(0)} className="ml-2 text-[#f4a940] underline-offset-2 hover:underline">back to live</button>}
                  </span>
                </div>
                <input type="range" min={0} max={1440} step={10} value={aheadMin} onChange={(e) => scrub(Number(e.target.value))}
                  aria-label="Move the sunset line up to 24 hours ahead" aria-valuetext={aheadMin === 0 ? 'Live' : `${formatCountdown(aheadMin * 60_000)} from now`}
                  className="wave-range mt-1.5 w-full" data-testid="wave-scrubber" />
              </div>
            </div>

            {/* City jump bar */}
            <div className="border-t border-white/10 bg-[#17172f] px-3 pb-3 pt-2.5 md:px-4">
              <div className="flex gap-1 overflow-x-auto pb-2 [scrollbar-width:none]" role="tablist" aria-label="Regions">
                {REGIONS.map((r) => (
                  <button key={r} role="tab" aria-selected={region === r} onClick={() => setRegion(r)}
                    className={cn('shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] transition',
                      region === r ? 'bg-[#f4a940] text-[#14142b]' : 'text-[#a9abd0] hover:text-[#fdf4e3]')}
                    data-testid={`region-${r.toLowerCase().replace(/\s+/g, '-')}`}>
                    {r}
                  </button>
                ))}
              </div>
              <div className="flex gap-2 overflow-x-auto [scrollbar-width:thin]">
                {citiesQuery.isLoading && [0, 1, 2, 3].map((i) => <div key={i} className="h-12 w-28 shrink-0 animate-pulse rounded-2xl bg-white/5" />)}
                {regionCities.map((c) => (
                  <button key={c.key} onClick={() => flyToCity(c)}
                    className={cn('group shrink-0 rounded-2xl border px-3 py-2 text-left transition',
                      nearestCity?.key === c.key ? 'border-[#f4a940]/70 bg-[#f4a940]/10' : 'border-white/10 bg-white/[0.03] hover:border-white/25')}
                    data-testid={`city-${c.key}`}>
                    <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[#fdf4e3]">
                      {c.city}
                      {(() => {
                        const w = cityWave.find((x) => x.city.key === c.key);
                        return w?.phase === 'iftar' ? <span className="rounded-full bg-[#f4a940] px-1.5 py-px text-[9px] font-bold uppercase tracking-wider text-[#14142b]">{iftarWord}</span>
                          : w?.phase === 'soon' ? <span className="rounded-full border border-[#f4a940]/60 px-1.5 py-px text-[9px] font-semibold uppercase tracking-wider text-[#f4a940]">{formatCountdown(w.times.next! - simNow)}</span>
                          : null;
                      })()}
                    </p>
                    <p className="flex items-center gap-1 text-[11px] text-[#a9abd0]">
                      <Users className="h-3 w-3" />{c.openSeats} seats · {c.tableCount} tables
                    </p>
                  </button>
                ))}
                {!citiesQuery.isLoading && regionCities.length === 0 && (
                  <p className="py-3 text-xs text-[#a9abd0]">No open tables in this region tonight yet.</p>
                )}
              </div>
            </div>
          </div>
        ) : isLoading ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 lg:grid-cols-3">
            {[0, 1, 2].map((i) => <SkeletonBlock key={i} className="h-44" />)}
          </div>
        ) : isError ? (
          <Panel className="text-center">
            <p className="text-sm">{errorText(error)}</p>
            <button onClick={() => refetch()} className={cn(btnGhost, 'mt-3')} data-testid="button-retry">Try again</button>
          </Panel>
        ) : !tables || tables.length === 0 ? (
          <Panel className="lantern-glow py-8 text-center">
            <p className="font-display text-2xl">No seats yet tonight.</p>
            <p className="mx-auto mt-2 max-w-xs text-sm text-muted-foreground">Tables usually open a few hours before maghrib. Check back soon, or be the one who sets a place.</p>
            <div className="mx-auto mt-5 flex max-w-sm flex-col gap-2 px-4 sm:flex-row">
              <Link href="/host" className="inline-flex h-12 flex-1 items-center justify-center rounded-2xl bg-primary px-5 text-sm font-semibold text-primary-foreground" data-testid="link-empty-host">Set a table</Link>
              <Link href="/virtual-seats" className={cn(btnGhost, 'flex-1')} data-testid="link-empty-sponsor">Sponsor a seat abroad</Link>
            </div>
          </Panel>
        ) : (
          <>
            {place && <p className="px-1 text-xs text-muted-foreground">Nearest first, from {place.label}.</p>}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 lg:grid-cols-3">
              {tables.slice(0, 60).map((t, i) => (
                <Link key={t.id} href={`/tables/${t.id}`} className="rise block h-full" style={{ animationDelay: `${Math.min(i, 12) * 50}ms` }} data-testid={`card-table-${t.id}`}>
                  <Panel className="flex h-full flex-col justify-between p-4 transition-all hover:border-accent/50 active:scale-[0.99]">
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2"><TypeBadge type={t.type} />{t.isMasjidIftar && <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">Masjid iftar</span>}</div>
                          <p className="font-display mt-2 truncate text-xl">{t.neighbourhood}</p>
                          <p className="flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{t.city}{t.distanceKm != null && ` · ${t.distanceKm < 100 ? t.distanceKm.toFixed(1) : Math.round(t.distanceKm).toLocaleString()} km`}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-mono-ui text-3xl leading-none text-primary" data-testid={`text-seats-${t.id}`}>{t.seatsLeft}</p>
                          <p className="text-[11px] text-muted-foreground">seat{t.seatsLeft === 1 ? '' : 's'} left</p>
                        </div>
                      </div>
                      {t.foodNote && <p className="mt-3 line-clamp-2 text-sm">{t.foodNote}</p>}
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />Iftar {t.iftarTime}</span>
                      <span className="flex min-w-0 items-center gap-1"><Landmark className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{t.vouchingMasjidName}</span><ChevronRight className="h-4 w-4 shrink-0" /></span>
                    </div>
                  </Panel>
                </Link>
              ))}
            </div>
            {tables.length > 60 && <p className="text-center text-xs text-muted-foreground">Showing the 60 nearest of {tables.length}. Search a city to narrow it down.</p>}
          </>
        )}
      </div>
    </div>
  );
}
