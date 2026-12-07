import { lazy, Suspense, useCallback, useState } from 'react';
import { Link } from 'wouter';
import { MapPin, LocateFixed, Search, Clock, Landmark, ChevronRight, CheckCircle2, List, Map as MapIcon } from 'lucide-react';
import {
  useGetCurrentUser,
  useListTables,
  getListTablesQueryKey,
  useListMapTables,
  getListMapTablesQueryKey,
  useListMyClaims,
  getListMyClaimsQueryKey,
  type ListTablesParams,
  type ListMapTablesParams,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, TypeBadge, btnGhost, inputCls, errorText } from '@/components/shell';
import { cn } from '@/lib/utils';

const LazyTablesMap = lazy(() => import('@/components/tables-map'));

export default function TablesPage() {
  const { data: session } = useGetCurrentUser();
  const user = session?.user ?? null;
  const myClaims = useListMyClaims({ query: { enabled: !!user, queryKey: getListMyClaimsQueryKey() } });
  const activeClaim = myClaims.data?.find((c) => c.status === 'confirmed') ?? null;
  const [view, setView] = useState<'list' | 'map'>('list');
  const [mapFailed, setMapFailed] = useState(false);
  const [gender, setGender] = useState<'brother' | 'sister'>('brother');
  const [family, setFamily] = useState(false);
  const [cityInput, setCityInput] = useState('');
  const [city, setCity] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [masjidOnly, setMasjidOnly] = useState(false);
  const [geoMsg, setGeoMsg] = useState('');

  const params: ListTablesParams = {};
  if (!user?.gender) params.guestGender = gender;
  if (family) params.partyKind = 'family';
  if (city) params.city = city;
  if (coords) { params.lat = coords.lat; params.lng = coords.lng; }
  if (masjidOnly) params.masjidOnly = true;

  const mapParams: ListMapTablesParams = {
    ...params,
    radius: 10,
  };

  const { data: tables, isLoading, isError, error, refetch } = useListTables(params, {
    query: { queryKey: getListTablesQueryKey(params) },
  });
  const mapQuery = useListMapTables(mapParams, {
    query: { enabled: view === 'map' && !mapFailed, queryKey: getListMapTablesQueryKey(mapParams) },
  });

  const handleFallbackToList = useCallback(() => {
    setMapFailed(true);
    setView('list');
  }, []);

  const totalMapTables = (mapQuery.data ?? []).reduce((sum, m) => sum + m.table_count, 0);
  const notEnoughForMap = view === 'map' && !mapFailed && !mapQuery.isLoading && totalMapTables < 5;
  const showMapCanvas = view === 'map' && !mapFailed && !notEnoughForMap;
  const mapCenter = coords
    ? coords
    : mapQuery.data?.[0]
      ? { lat: mapQuery.data[0].lat, lng: mapQuery.data[0].lng }
      : { lat: 43.6532, lng: -79.3832 };

  const locate = () => {
    if (!navigator.geolocation) { setGeoMsg('Location is not available on this device.'); return; }
    setGeoMsg('Finding you...');
    navigator.geolocation.getCurrentPosition(
      (p) => { setCoords({ lat: p.coords.latitude, lng: p.coords.longitude }); setCity(''); setCityInput(''); setGeoMsg('Sorted by distance from you.'); },
      () => setGeoMsg('Location permission was declined. Try a city or postcode.'),
    );
  };

  const chip = (on: boolean) => cn('h-10 rounded-full px-4 text-sm font-medium border transition', on ? 'bg-primary text-primary-foreground border-primary' : 'bg-card border-border text-foreground');

  return (
    <div>
      <PageHeader eyebrow="Tonight" title="Open seats near you">
        {user?.gender ? <>Showing tables open to {user.gender === 'sister' ? 'sisters' : 'brothers'}{family ? ' and families' : ''}.</> : 'No account needed to look around.'}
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
        <Panel className="space-y-3 p-4 md:flex md:flex-wrap md:items-center md:justify-between md:gap-3 md:space-y-0">
          <div className="flex flex-wrap items-center gap-2">
            {!mapFailed && (
              <div className="inline-flex rounded-full border border-border bg-secondary/70 p-0.5" role="group" aria-label="View mode">
                <button
                  type="button"
                  onClick={() => setView('list')}
                  className={cn('inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition', view === 'list' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
                  data-testid="button-view-list"
                >
                  <List className="h-3.5 w-3.5" />List
                </button>
                <button
                  type="button"
                  onClick={() => setView('map')}
                  className={cn('inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition', view === 'map' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
                  data-testid="button-view-map"
                >
                  <MapIcon className="h-3.5 w-3.5" />Map
                </button>
              </div>
            )}
            {!user?.gender && (
              <div className="flex gap-2" role="radiogroup" aria-label="I am a">
                <button className={chip(gender === 'brother')} onClick={() => setGender('brother')} data-testid="button-gender-brother">Brother</button>
                <button className={chip(gender === 'sister')} onClick={() => setGender('sister')} data-testid="button-gender-sister">Sister</button>
              </div>
            )}
            <button className={chip(family)} onClick={() => setFamily(!family)} data-testid="toggle-family">My family</button>
            <button className={chip(masjidOnly)} onClick={() => setMasjidOnly(!masjidOnly)} data-testid="toggle-masjid-only">Masjid iftars only</button>
          </div>
          <form className="flex gap-2 md:w-80" onSubmit={(e) => { e.preventDefault(); setCity(cityInput.trim()); setCoords(null); setGeoMsg(''); }}>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input value={cityInput} onChange={(e) => setCityInput(e.target.value)} placeholder="City or postcode" className={cn(inputCls, 'pl-9')} data-testid="input-city" />
            </div>
            <button type="button" onClick={locate} className={cn(btnGhost, 'h-12 w-12 px-0')} aria-label="Use my location" data-testid="button-locate">
              <LocateFixed className="h-5 w-5" />
            </button>
          </form>
          {geoMsg && <p className="w-full text-xs text-muted-foreground" data-testid="text-geo">{geoMsg}</p>}
        </Panel>

        {notEnoughForMap && (
          <Panel className="flex flex-wrap items-center justify-between gap-3 border-accent/40 bg-secondary/70 p-4" data-testid="banner-map-minimum">
            <p className="text-sm font-medium">Not enough tables nearby for a map yet.</p>
            <Link href="/host" className="inline-flex h-9 items-center justify-center rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground" data-testid="link-map-minimum-host">
              Set a table
            </Link>
          </Panel>
        )}

        {showMapCanvas ? (
          mapQuery.isLoading ? (
            <SkeletonBlock className="h-[460px] rounded-3xl" />
          ) : (
            <Suspense fallback={<SkeletonBlock className="h-[460px] rounded-3xl" />}>
              <LazyTablesMap
                markers={mapQuery.data ?? []}
                center={mapCenter}
                onFallbackToList={handleFallbackToList}
              />
            </Suspense>
          )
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
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 lg:grid-cols-3">
            {tables.map((t, i) => (
              <Link key={t.id} href={`/tables/${t.id}`} className="rise block h-full" style={{ animationDelay: `${i * 60}ms` }} data-testid={`card-table-${t.id}`}>
                <Panel className="flex h-full flex-col justify-between p-4 transition-all hover:border-accent/50 active:scale-[0.99]">
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2"><TypeBadge type={t.type} />{t.isMasjidIftar && <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">Masjid iftar</span>}</div>
                        <p className="font-display mt-2 truncate text-xl">{t.neighbourhood}</p>
                        <p className="flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{t.city}{t.distanceKm != null && ` · ${t.distanceKm.toFixed(1)} km`}</p>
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
        )}
      </div>
    </div>
  );
}
