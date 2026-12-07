import { Link, useParams } from 'wouter';
import { ArrowLeft, Lock, MapPin, Phone, Clock, Landmark, Users } from 'lucide-react';
import { useGetCurrentUser, useGetTableDetail, getGetTableDetailQueryKey } from '@workspace/api-client-react';
import { Panel, SkeletonBlock, TypeBadge, btnPrimary, btnGhost, errorText } from '@/components/shell';

export default function TableDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id ?? '';
  const { data: session } = useGetCurrentUser();
  const user = session?.user ?? null;
  const { data: t, isLoading, isError, error, refetch } = useGetTableDetail(id, { query: { enabled: !!id, queryKey: getGetTableDetailQueryKey(id) } });

  return (
    <div className="px-4 pt-5 md:px-0 md:pt-8">
      <Link href="/tables" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="link-back"><ArrowLeft className="h-4 w-4" />Tonight's tables</Link>
      {isLoading ? (
        <div className="mt-4 space-y-3"><SkeletonBlock className="h-40" /><SkeletonBlock className="h-28" /></div>
      ) : isError || !t ? (
        <Panel className="mt-4 text-center">
          <p className="text-sm">{errorText(error)}</p>
          <button onClick={() => refetch()} className={btnGhost + ' mt-3'} data-testid="button-retry">Try again</button>
        </Panel>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-12 lg:gap-6">
          <div className="space-y-3 lg:col-span-7">
            <Panel className="dusk-sky rise border-0 text-[hsl(40_50%_95%)]">
              <div className="flex items-center gap-2"><TypeBadge type={t.type} />{t.isMasjidIftar && <span className="text-[11px] font-semibold uppercase tracking-wider text-[hsl(36_90%_66%)]">Masjid iftar</span>}</div>
              <h1 className="font-display mt-3 text-[2rem] leading-tight md:text-[2.5rem]" data-testid="text-neighbourhood">{t.neighbourhood}</h1>
              <p className="text-sm opacity-80">{t.city}{t.distanceKm != null && ` · ${t.distanceKm.toFixed(1)} km away`}</p>
              <div className="mt-5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-2xl bg-white/10 p-2.5"><p className="font-mono-ui text-xl">{t.iftarTime}</p><p className="text-[10px] uppercase tracking-wider opacity-70">Iftar</p></div>
                <div className="rounded-2xl bg-white/10 p-2.5"><p className="font-mono-ui text-xl text-[hsl(36_90%_66%)]" data-testid="text-seats-left">{t.seatsLeft}/{t.seatsTotal}</p><p className="text-[10px] uppercase tracking-wider opacity-70">Seats left</p></div>
                <div className="rounded-2xl bg-white/10 p-2.5"><p className="font-mono-ui text-sm leading-7">{new Date(t.date + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</p><p className="text-[10px] uppercase tracking-wider opacity-70">Date</p></div>
              </div>
            </Panel>
            <Panel className="space-y-4">
              <Row icon={<Landmark className="h-4 w-4" />} label="Vouched for by" value={t.vouchingMasjidName} />
              {t.foodNote && <Row icon={<Clock className="h-4 w-4" />} label="On the table" value={t.foodNote} />}
              {t.householdNote && <Row icon={<Users className="h-4 w-4" />} label="The household" value={t.householdNote} />}
              {t.rulesNote && <Row icon={<Lock className="h-4 w-4" />} label="House notes" value={t.rulesNote} />}
            </Panel>
          </div>
          <div className="space-y-3 lg:col-span-5">
            {t.canRevealPrivateDetails && t.address ? (
              <Panel className="border-accent/50 space-y-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">Your seat is confirmed</p>
                <Row icon={<MapPin className="h-4 w-4" />} label="Address" value={t.address} testId="text-address" />
                {t.contactValue && <Row icon={<Phone className="h-4 w-4" />} label={t.contactName ? `Contact · ${t.contactName}` : 'Contact'} value={t.contactValue} testId="text-contact" />}
              </Panel>
            ) : (
              <Panel className="bg-secondary/60">
                <div className="flex gap-3">
                  <Lock className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
                  <p className="text-sm">The street address and host contact are shared only after you confirm a seat. Until then, you see the neighbourhood and the masjid that vouches for this host.</p>
                </div>
              </Panel>
            )}
            <div className="sticky bottom-20 pt-2 md:static md:pt-0">
              {user ? (
                <button disabled className={btnPrimary} data-testid="button-claim">Seat claiming coming soon</button>
              ) : (
                <Link href="/auth" className={btnPrimary} data-testid="button-signin-claim">Log in to claim a seat</Link>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ icon, label, value, testId }: { icon: React.ReactNode; label: string; value: string; testId?: string }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 text-accent">{icon}</span>
      <div><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{label}</p><p className="text-[15px]" data-testid={testId}>{value}</p></div>
    </div>
  );
}
