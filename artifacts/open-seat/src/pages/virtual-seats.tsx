import { useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { HeartHandshake, ExternalLink, CheckCircle2, Clock, Sparkles, ShieldCheck, Search, Plus, Radio } from 'lucide-react';
import {
  useGetCurrentUser,
  useListVirtualSeatPartners,
  getListVirtualSeatPartnersQueryKey,
  useListMyPledges,
  getListMyPledgesQueryKey,
  useCreateVirtualSeatPledge,
  useConfirmVirtualSeatMeals,
  useSearchLaunchGoodCampaigns,
  getSearchLaunchGoodCampaignsQueryKey,
  useLinkLaunchGoodPartner,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, btnAmber, btnPrimary, btnGhost, inputCls, labelCls, errorText } from '@/components/shell';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

function formatMoney(minor: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'CAD', maximumFractionDigits: 0 }).format(minor / 100);
}

export default function VirtualSeatsPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: session } = useGetCurrentUser();
  const user = session?.user ?? null;
  const canConfirm = !!user && (user.isAdmin || user.masjidAdminForIds.length > 0);

  const partners = useListVirtualSeatPartners({ query: { queryKey: getListVirtualSeatPartnersQueryKey() } });
  const myPledges = useListMyPledges({ query: { enabled: !!user, queryKey: getListMyPledgesQueryKey() } });
  const pledgeMutation = useCreateVirtualSeatPledge();
  const confirmMutation = useConfirmVirtualSeatMeals();
  const linkPartnerMutation = useLinkLaunchGoodPartner();

  const [selectedSeats, setSelectedSeats] = useState<Record<string, number>>({});
  const [confirmCounts, setConfirmCounts] = useState<Record<string, string>>({});
  const [lgInput, setLgInput] = useState('iftar');
  const [lgQuery, setLgQuery] = useState('iftar');

  const lgSearchParams = { q: lgQuery, limit: 8 };
  const lgCampaigns = useSearchLaunchGoodCampaigns(lgSearchParams, {
    query: { queryKey: getSearchLaunchGoodCampaignsQueryKey(lgSearchParams) },
  });
  const linkedCampaignIds = new Set((partners.data ?? []).map((p) => p.launchgoodCampaignId));

  const today = new Date().toISOString().slice(0, 10);

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: getListVirtualSeatPartnersQueryKey() });
    qc.invalidateQueries({ queryKey: getListMyPledgesQueryKey() });
  };

  const handlePledge = (partnerId: string) => {
    const seats = selectedSeats[partnerId] ?? 2;
    pledgeMutation.mutate(
      { data: { partnerMasjidId: partnerId, seats, mealDate: today } },
      {
        onSuccess: (p) => {
          refreshAll();
          toast({
            title: `${p.seats} virtual seat${p.seats === 1 ? '' : 's'} pledged`,
            description: 'Status starts as Pledged and moves to Served once the partner masjid confirms meals served.',
          });
        },
        onError: (e) => toast({ title: 'Could not pledge seats', description: errorText(e), variant: 'destructive' }),
      },
    );
  };

  const handleConfirm = (partnerId: string) => {
    const count = Number(confirmCounts[partnerId] ?? '0');
    if (Number.isNaN(count) || count < 0) return;
    confirmMutation.mutate(
      { data: { partnerMasjidId: partnerId, mealDate: today, mealsServed: count } },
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

  return (
    <div>
      <PageHeader eyebrow="LaunchGood · Virtual Seats" title="Set a place abroad">
        Sponsor iftar seats at verified partner masjids. Every seat stays marked as pledged until the partner confirms meals were served.
      </PageHeader>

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
                      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">{p.city}, {p.country}</p>
                      <h2 className="font-display mt-1 text-2xl">{p.name}</h2>
                      <p className="text-xs text-muted-foreground">{p.campaignTitle} · {p.campaignOrganisation}</p>
                    </div>
                    <a
                      href={p.campaignUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
                    >
                      LaunchGood <ExternalLink className="h-3.5 w-3.5" />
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
                        onClick={() => handlePledge(p.id)}
                        disabled={pledgeMutation.isPending}
                        className={cn(btnAmber, 'mt-3')}
                        data-testid={`button-pledge-${p.id}`}
                      >
                        <HeartHandshake className="h-4 w-4" />
                        {pledgeMutation.isPending
                          ? 'Pledging...'
                          : `Pledge ${seats} seat${seats === 1 ? '' : 's'} · ${formatMoney(totalMinor, p.currency)}`}
                      </button>
                    ) : (
                      <Link href="/auth" className={cn(btnPrimary, 'mt-3')} data-testid="link-pledge-signin">
                        Log in to pledge virtual seats
                      </Link>
                    )}
                    <p className="mt-2 text-xs text-muted-foreground">
                      Donation mode: {p.donationMode}. {p.donationMode !== 'paygood_live' ? 'Test/sandbox pledge — no real card charged.' : 'Processed securely via PayGood / LaunchGood.'}
                    </p>
                  </div>

                  {canConfirm && (
                    <div className="rounded-2xl border border-accent/40 bg-accent/5 p-4 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-accent">
                        <ShieldCheck className="h-4 w-4" />Partner meal confirmation
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Confirm how many meals {p.name} served tonight ({today}). Pledges move from Pledged to Served in oldest-first order.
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
                          onClick={() => handleConfirm(p.id)}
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

        <div className="space-y-4 lg:col-span-5">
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
              <ul className="divide-y divide-border" data-testid="list-my-pledges">
                {myPledges.data.map((pl) => (
                  <li key={pl.id} className="py-3 first:pt-0 last:pb-0" data-testid={`row-pledge-${pl.id}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold">{pl.partnerMasjidName}</p>
                        <p className="text-xs text-muted-foreground">{pl.mealDate} · {pl.seats} seat{pl.seats === 1 ? '' : 's'} ({formatMoney(pl.amountMinor, pl.currency)})</p>
                      </div>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider',
                          pl.status === 'served'
                            ? 'bg-primary text-primary-foreground'
                            : pl.status === 'partly_served'
                              ? 'bg-accent/25 text-foreground'
                              : 'bg-secondary text-muted-foreground',
                        )}
                        data-testid={`status-pledge-${pl.id}`}
                      >
                        {pl.status === 'served' ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                        {pl.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {pl.seatsServed} of {pl.seats} served{pl.isTest ? ' · test mode' : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {partners.data?.[0]?.recentDonors?.length ? (
            <Panel className="bg-secondary/60 space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">Recent LaunchGood supporters</p>
              <ul className="space-y-2">
                {partners.data[0].recentDonors.map((d, idx) => (
                  <li key={idx} className="flex items-center justify-between text-sm">
                    <span>{d.name}</span>
                    {d.amountMinor != null && <span className="font-mono-ui text-xs text-muted-foreground">{formatMoney(d.amountMinor, partners.data![0]!.currency)}</span>}
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>
      </div>

      <section className="mt-8 px-4 md:px-0 space-y-4" data-testid="section-live-launchgood">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">LaunchGood Directory</p>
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

        <div className="flex flex-wrap gap-2">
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
                      {c.zakatVerified && (
                        <span className="rounded-full bg-accent/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-foreground">
                          Zakat verified
                        </span>
                      )}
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
                        Give on LaunchGood <ExternalLink className="h-3.5 w-3.5" />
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
      </section>
    </div>
  );
}
