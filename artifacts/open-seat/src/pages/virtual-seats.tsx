import { GiveNearby } from '@/components/give-nearby';
import { IftarCalendars } from '@/components/iftar-calendars';
import { LaunchGoodLogo } from '@/components/launchgood-logo';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { HeartHandshake, ExternalLink, Sparkles, ShieldCheck, Search, Plus, Radio, ChevronRight, MapPin, CalendarDays, Globe2, LayoutGrid } from 'lucide-react';
import {
  useGetCurrentUser,
  useListVirtualSeatPartners,
  getListVirtualSeatPartnersQueryKey,
  useListMyPledges,
  getListMyPledgesQueryKey,
  useConfirmVirtualSeatMeals,
  useSearchLaunchGoodCampaigns,
  getSearchLaunchGoodCampaignsQueryKey,
  useLinkLaunchGoodPartner,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, btnAmber, btnPrimary, btnGhost, inputCls, labelCls, errorText } from '@/components/shell';
import { useToast } from '@/hooks/use-toast';
import { PledgeStatusBadge, TestPaymentLabel, formatMoney, isSampleCampaign } from '@/components/payments';
import { PledgeDialog, type PledgePartner } from '@/components/pledge-dialog';
import { GrowingTable } from '@/cinema';
import { cn } from '@/lib/utils';

const GIVE_TABS = [
  { id: 'near', label: 'Near you', icon: MapPin },
  { id: 'masjid', label: 'Your masjid', icon: CalendarDays },
  { id: 'abroad', label: 'Abroad', icon: Globe2 },
  { id: 'directory', label: 'All campaigns', icon: LayoutGrid },
] as const;
type GiveTab = (typeof GIVE_TABS)[number]['id'];
/** The tab named in the address (#near, #masjid, #abroad, #directory); "Near you" by default. */
function readGiveTab(): GiveTab {
  const h = window.location.hash.replace('#', '').replace(/^give-/, '');
  const alias: Record<string, GiveTab> = { nights: 'masjid', pledges: 'abroad' };
  const id = alias[h] ?? h;
  return (GIVE_TABS.some((t) => t.id === id) ? id : 'near') as GiveTab;
}

/** The date a partner masjid is serving iftar "today" in its own timezone (for meal confirmations). */
function localDate(timeZone: string) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export default function VirtualSeatsPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: session } = useGetCurrentUser();
  const user = session?.user ?? null;
  const canConfirm = !!user && (user.isAdmin || user.masjidAdminForIds.length > 0);

  const partners = useListVirtualSeatPartners({ query: { queryKey: getListVirtualSeatPartnersQueryKey() } });
  const myPledges = useListMyPledges({ query: { enabled: !!user, queryKey: getListMyPledgesQueryKey() } });
  const confirmMutation = useConfirmVirtualSeatMeals();
  const linkPartnerMutation = useLinkLaunchGoodPartner();

  const [selectedSeats, setSelectedSeats] = useState<Record<string, number>>({});
  const [confirmCounts, setConfirmCounts] = useState<Record<string, string>>({});
  const [pledgeFor, setPledgeFor] = useState<PledgePartner | null>(null);
  const [, navigate] = useLocation();
  const [lgInput, setLgInput] = useState('iftar');
  const [lgQuery, setLgQuery] = useState('iftar');

  const [lgSort, setLgSort] = useState<'' | 'needs_love' | 'almost_funded' | 'ending_soon' | 'newest'>('');
  const lgSearchParams = { q: lgQuery, limit: 8, ...(lgSort ? { sort: lgSort } : {}) };
  const lgCampaigns = useSearchLaunchGoodCampaigns(lgSearchParams, {
    query: { queryKey: getSearchLaunchGoodCampaignsQueryKey(lgSearchParams) },
  });
  const linkedCampaignIds = new Set((partners.data ?? []).map((p) => p.launchgoodCampaignId));


  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: getListVirtualSeatPartnersQueryKey() });
    qc.invalidateQueries({ queryKey: getListMyPledgesQueryKey() });
  };

  const handleConfirm = (partnerId: string, timeZone: string) => {
    const count = Number(confirmCounts[partnerId] ?? '0');
    if (Number.isNaN(count) || count < 0) return;
    confirmMutation.mutate(
      { data: { partnerMasjidId: partnerId, mealDate: localDate(timeZone), mealsServed: count } },
      {
        onSuccess: (r) => {
          refreshAll();
          toast({
            title: 'Meals confirmed',
            description: `${r.mealsServed} meals recorded; ${r.totalAllocated} pledged seat${r.totalAllocated === 1 ? '' : 's'} updated to served.`,
          });
        },
        onError: (e) => toast({ title: 'Could not confirm meals', description: errorText(e), variant: 'destructive' }),
      },
    );
  };

  const [tab, setTab] = useState<GiveTab>(readGiveTab);
  useEffect(() => {
    const onHash = () => setTab(readGiveTab());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const chooseTab = (t: GiveTab) => {
    setTab(t);
    history.replaceState(null, '', `#${t}`);
  };

  return (
    <div>
      <PageHeader eyebrow={<span className="inline-flex items-center gap-2">Virtual seats · with <LaunchGoodLogo className="h-3.5 text-foreground" /></span>} title="Give, near and far" compact>
        Help close to home, sponsor a night at your masjid, or set a place at an iftar table abroad.
      </PageHeader>

      <div className="sticky top-0 z-30 mb-4 bg-background/95 px-4 py-1.5 backdrop-blur-md md:top-16 md:px-0">
        <div role="tablist" aria-label="Ways to give" className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1" data-testid="nav-give-sections">
          {GIVE_TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} aria-controls={`give-panel-${t.id}`} data-testid={`tab-give-${t.id}`}
              onClick={() => chooseTab(t.id)}
              className={cn('flex min-h-[42px] shrink-0 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-[14px] font-semibold transition-colors md:text-[15px]',
                tab === t.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary hover:text-foreground')}>
              <t.icon className="h-4 w-4" />{t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'near' && <div id="give-panel-near" role="tabpanel"><GiveNearby /></div>}

      {tab === 'masjid' && <div id="give-panel-masjid" role="tabpanel"><IftarCalendars /></div>}

      {tab === 'abroad' && (<div id="give-panel-abroad" role="tabpanel">
      <div id="give-abroad" className="mb-5 px-4 md:px-0">
        <h2 className="font-display text-[1.7rem] md:text-[2.2rem]">Set a place abroad</h2>
        <p className="mt-1 text-sm text-muted-foreground">Sponsor iftar seats at partner masjids. Every seat stays marked as pledged until the partner confirms meals were served.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 px-4 md:px-0 lg:grid-cols-12 lg:gap-6">
        <div className="space-y-4 lg:col-span-7">
          {partners.isLoading ? (
            <SkeletonBlock className="h-64" />
          ) : partners.isError ? (
            <Panel className="text-center">
              <p className="text-sm">{errorText(partners.error)}</p>
              <button onClick={() => partners.refetch()} className={cn(btnGhost, 'mt-3')}>Try again</button>
            </Panel>
          ) : !partners.data?.length ? (
            <Panel className="text-sm text-muted-foreground">No active partner masjids right now.</Panel>
          ) : (
            partners.data.map((p) => {
              const seats = selectedSeats[p.id] ?? 2;
              const totalMinor = seats * p.costPerMealMinor;
              const pct = p.goalMinor > 0 ? Math.min(100, Math.round((p.raisedMinor / p.goalMinor) * 100)) : 0;

              return (
                <Panel key={p.id} className="space-y-4" data-testid={`card-partner-${p.id}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-accent">
                        {p.city}, {p.country}
                        {isSampleCampaign(p.launchgoodCampaignId)
                          ? <TestPaymentLabel>Sample campaign</TestPaymentLabel>
                          : <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/10 px-2 py-0.5 text-[10px] tracking-[0.12em] text-emerald-700" data-testid={`badge-live-${p.id}`}><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Live on <LaunchGoodLogo className="h-2.5" /></span>}
                      </p>
                      <h2 className="font-display mt-1 text-2xl">{p.name}</h2>
                      <p className="text-xs text-muted-foreground">{p.campaignTitle} · {p.campaignOrganisation}</p>
                    </div>
                    <a
                      href={p.campaignUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
                    >
                      <LaunchGoodLogo className="h-3.5" /> <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold">{formatMoney(p.raisedMinor, p.currency)} raised</span>
                      <span className="text-muted-foreground">Goal {formatMoney(p.goalMinor, p.currency)} ({pct}%)</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-secondary">
                      <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>

                  <GrowingTable
                    seats={p.pledgedTonight}
                    litCount={p.servedTonight}
                    caption={
                      p.pledgedTonight === 0
                        ? 'No paid seats at this table yet tonight. Be the first place set.'
                        : `${p.pledgedTonight} paid place${p.pledgedTonight === 1 ? '' : 's'} set · ${p.servedTonight} confirmed served`
                    }
                  />

                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-2xl bg-secondary/70 p-3">
                      <p className="font-mono-ui text-2xl text-primary" data-testid={`text-pledged-${p.id}`}>{p.pledgedTonight}</p>
                      <p className="text-xs text-muted-foreground">seats pledged tonight</p>
                    </div>
                    <div className="rounded-2xl bg-secondary/70 p-3">
                      <p className="font-mono-ui text-2xl text-accent" data-testid={`text-served-${p.id}`}>{p.servedTonight}</p>
                      <p className="text-xs text-muted-foreground">confirmed served tonight</p>
                    </div>
                  </div>

                  <div className="border-t border-border pt-4">
                    <p className={labelCls}>Choose virtual seats ({formatMoney(p.costPerMealMinor, p.currency)} per meal)</p>
                    <div className="grid grid-cols-4 gap-2">
                      {[1, 2, 5, 10].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setSelectedSeats({ ...selectedSeats, [p.id]: n })}
                          className={cn(
                            'h-11 rounded-xl border text-sm font-semibold transition',
                            seats === n ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background',
                          )}
                          data-testid={`button-pledge-qty-${n}`}
                        >
                          {n} seat{n === 1 ? '' : 's'}
                        </button>
                      ))}
                    </div>

                    {user ? (
                      <button
                        type="button"
                        onClick={() => setPledgeFor({ ...p, initialSeats: seats })}
                        className={cn(btnAmber, 'mt-3')}
                        data-testid={`button-pledge-${p.id}`}
                      >
                        <HeartHandshake className="h-4 w-4" />
                        {`Sponsor ${seats} seat${seats === 1 ? '' : 's'} · ${formatMoney(totalMinor, p.currency)}`}
                      </button>
                    ) : (
                      <Link href="/auth" className={cn(btnPrimary, 'mt-3')} data-testid="link-pledge-signin">
                        Log in to pledge virtual seats
                      </Link>
                    )}
                    <p className="mt-2 text-xs text-muted-foreground">
                      {isSampleCampaign(p.launchgoodCampaignId) || p.donationMode === 'paygood_live'
                        ? <>Sadaqah, paid with PayGood{p.donationMode !== 'paygood_live' ? ' (test payment, no real card charged)' : ''} or given directly on LaunchGood. Seats count only once payment clears.</>
                        : <>Sadaqah, given on this campaign’s own LaunchGood page (real money, straight to {p.campaignOrganisation}). Seats count once your name shows on its public supporter list.</>}
                    </p>
                  </div>

                  {!isSampleCampaign(p.launchgoodCampaignId) && (
                    <p className="text-xs text-muted-foreground" data-testid={`note-live-campaign-${p.id}`}>
                      Linked from LaunchGood: the amount raised and supporter list above are live. {p.campaignOrganisation} does not report meals to Open Seat, so nothing here is marked served.
                    </p>
                  )}
                  {canConfirm && isSampleCampaign(p.launchgoodCampaignId) && (
                    <div className="rounded-2xl border border-accent/40 bg-accent/5 p-4 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-accent">
                        <ShieldCheck className="h-4 w-4" />Partner meal confirmation
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Confirm how many meals {p.name} served tonight ({localDate(p.timeZone)}, local time). Pledges move from Pledged to Served in oldest-first order.
                      </p>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min={0}
                          max={5000}
                          placeholder={String(p.pledgedTonight || 5)}
                          value={confirmCounts[p.id] ?? ''}
                          onChange={(e) => setConfirmCounts({ ...confirmCounts, [p.id]: e.target.value })}
                          className={cn(inputCls, 'h-11 flex-1')}
                          data-testid={`input-confirm-meals-${p.id}`}
                        />
                        <button
                          type="button"
                          onClick={() => handleConfirm(p.id, p.timeZone)}
                          disabled={confirmMutation.isPending || !confirmCounts[p.id]}
                          className="h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                          data-testid={`button-confirm-meals-${p.id}`}
                        >
                          {confirmMutation.isPending ? 'Saving...' : 'Confirm served'}
                        </button>
                      </div>
                    </div>
                  )}
                </Panel>
              );
            })
          )}
        </div>

        <div id="give-pledges" className="scroll-mt-28 space-y-4 lg:col-span-5">
          <Panel className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl">Your pledges</h2>
              <Sparkles className="h-4 w-4 text-accent" />
            </div>
            {!user ? (
              <p className="text-sm text-muted-foreground">Log in to track your pledged seats and see when partner masjids confirm them served.</p>
            ) : myPledges.isLoading ? (
              <SkeletonBlock className="h-24" />
            ) : !myPledges.data?.length ? (
              <p className="text-sm text-muted-foreground">You haven't pledged any virtual seats yet.</p>
            ) : (
              <ul className="-mx-2 divide-y divide-border" data-testid="list-my-pledges">
                {myPledges.data.map((pl) => (
                  <li key={pl.id} data-testid={`row-pledge-${pl.id}`}>
                    <Link href={`/pledges/${pl.id}`} className="flex items-center gap-3 rounded-2xl px-2 py-3 transition hover:bg-secondary/60">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="truncate text-sm font-semibold">{pl.partnerMasjidName}</p>
                          <PledgeStatusBadge pledge={pl} className="shrink-0" />
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {pl.mealDate} · {pl.seats} seat{pl.seats === 1 ? '' : 's'} · {formatMoney(pl.amountMinor, pl.currency)}
                          {pl.receiptNumber ? ` · ${pl.receiptNumber}` : ''}{pl.isTest ? ' · test' : ''}
                        </p>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {(partners.data ?? []).filter((sp) => sp.recentDonors?.length).map((sp) => (
            <Panel key={sp.id} className="bg-secondary/60 space-y-2.5" data-testid={`panel-supporters-${sp.id}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[13px] font-semibold text-accent">
                  {isSampleCampaign(sp.launchgoodCampaignId) ? 'Sample supporter list' : 'Live supporters'}
                </p>
                {!isSampleCampaign(sp.launchgoodCampaignId) && <LaunchGoodLogo className="h-3.5 text-foreground" />}
              </div>
              <p className="text-xs text-muted-foreground">{sp.campaignTitle}{isSampleCampaign(sp.launchgoodCampaignId) ? '' : ' · public supporters, as LaunchGood shows them'}</p>
              <ul className="space-y-2">
                {sp.recentDonors.map((d, idx) => (
                  <li key={idx} className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate">{d.name}</span>
                    {d.amountMinor != null && <span className="font-mono-ui shrink-0 text-xs text-muted-foreground">{formatMoney(d.amountMinor, sp.currency)}</span>}
                  </li>
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      </div>

      </div>)}

      <PledgeDialog
        partner={pledgeFor}
        onClose={() => setPledgeFor(null)}
        onCreated={(pl) => {
          refreshAll();
          setPledgeFor(null);
          navigate(pl.checkoutUrl?.startsWith('/') ? pl.checkoutUrl : `/pledges/${pl.id}`);
        }}
      />

      {tab === 'directory' && (<section id="give-panel-directory" role="tabpanel" className="space-y-4 px-4 md:px-0" data-testid="section-live-launchgood">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <LaunchGoodLogo className="mb-2 h-5 text-foreground" />
              <p className="text-[13px] font-semibold text-accent">Campaign directory</p>
              {lgCampaigns.data?.live && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                  <Radio className="h-3 w-3" />Live from LaunchGood
                </span>
              )}
            </div>
            <h2 className="font-display mt-1 text-2xl md:text-3xl">Live iftar &amp; food campaigns</h2>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setLgQuery(lgInput.trim() || 'iftar');
            }}
            className="flex w-full gap-2 sm:w-auto"
          >
            <div className="relative flex-1 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={lgInput}
                onChange={(e) => setLgInput(e.target.value)}
                placeholder="Search LaunchGood (e.g. iftar, ramadan)..."
                className={cn(inputCls, 'h-10 pl-9 text-sm')}
                data-testid="input-launchgood-search"
              />
            </div>
            <button type="submit" className="h-10 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground">
              Search
            </button>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select value={lgSort} onChange={(e) => setLgSort(e.target.value as typeof lgSort)} aria-label="Sort campaigns" data-testid="select-lg-sort"
            className="h-8 rounded-full border border-border bg-card px-3 text-xs font-medium">
            <option value="">Best match</option>
            <option value="needs_love">Needs love</option>
            <option value="almost_funded">Almost funded</option>
            <option value="ending_soon">Ending soon</option>
            <option value="newest">Newest</option>
          </select>
          {['iftar', 'ramadan', 'masjid', 'food'].map((topic) => (
            <button
              key={topic}
              type="button"
              onClick={() => {
                setLgInput(topic);
                setLgQuery(topic);
              }}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium capitalize transition',
                lgQuery === topic ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-secondary',
              )}
            >
              {topic}
            </button>
          ))}
        </div>

        {lgCampaigns.isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <SkeletonBlock className="h-44" />
            <SkeletonBlock className="h-44" />
            <SkeletonBlock className="h-44" />
          </div>
        ) : lgCampaigns.isError ? (
          <Panel className="text-sm text-muted-foreground">
            Could not reach LaunchGood right now ({errorText(lgCampaigns.error)}).
          </Panel>
        ) : !lgCampaigns.data?.campaigns?.length ? (
          <Panel className="text-sm text-muted-foreground">
            No live LaunchGood campaigns matched &ldquo;{lgQuery}&rdquo;. Try another keyword.
          </Panel>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {lgCampaigns.data.campaigns.map((c) => {
              const pct = c.goalMinor > 0 ? Math.min(100, Math.round((c.raisedMinor / c.goalMinor) * 100)) : 0;
              const isLinked = linkedCampaignIds.has(c.launchgoodCampaignId);
              return (
                <Panel key={c.launchgoodCampaignId} className="flex flex-col justify-between gap-4" data-testid={`card-lg-campaign-${c.launchgoodCampaignId}`}>
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {c.location && (
                        <span className="text-[11px] font-medium text-muted-foreground">{c.location}</span>
                      )}
                    </div>
                    <h3 className="font-display text-lg leading-snug">{c.title}</h3>
                    <p className="text-xs text-muted-foreground">{c.organisation}</p>
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold">{formatMoney(c.raisedMinor, c.currency)} raised</span>
                        <span className="text-muted-foreground">
                          {c.goalMinor > 0 ? `Goal ${formatMoney(c.goalMinor, c.currency)}` : `${pct}%`}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                      </div>
                      {(c.donationCount ?? 0) > 0 && (
                        <p className="text-[11px] text-muted-foreground">{c.donationCount} supporters</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95"
                      >
                        Give on <LaunchGoodLogo className="h-3.5" /> <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      {user?.isAdmin && (
                        <button
                          type="button"
                          disabled={isLinked || linkPartnerMutation.isPending}
                          onClick={() => {
                            linkPartnerMutation.mutate(
                              { data: { launchgoodCampaignId: c.launchgoodCampaignId, costPerMealMinor: 500 } },
                              {
                                onSuccess: () => {
                                  refreshAll();
                                  toast({
                                    title: 'Linked as Open Seat partner',
                                    description: `${c.title} is now available for virtual seat pledges above.`,
                                  });
                                },
                                onError: (e) => toast({ title: 'Could not link campaign', description: errorText(e), variant: 'destructive' }),
                              },
                            );
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50"
                          data-testid={`button-link-lg-${c.launchgoodCampaignId}`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {isLinked ? 'Linked' : 'Add partner'}
                        </button>
                      )}
                    </div>
                  </div>
                </Panel>
              );
            })}
          </div>
        )}
      </section>)}
    </div>
  );
}
