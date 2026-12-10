import { LaunchGoodLogo } from '@/components/launchgood-logo';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, RefreshCw, Receipt, Check, HandHeart, Loader2, UtensilsCrossed } from 'lucide-react';
import {
  useGetPledge,
  getGetPledgeQueryKey,
  getListMyPledgesQueryKey,
  getListVirtualSeatPartnersQueryKey,
  syncPledge,
  attestLaunchGoodDonation,
  cancelPendingPledge,
  useListDemoCities,
  getListDemoCitiesQueryKey,
  type CityItem,
  type PledgeItem,
} from '@workspace/api-client-react';
import { LightAcrossWorld, GrowingTable } from '@/cinema';
import { Panel, SkeletonBlock, btnAmber, btnGhost, btnPrimary, errorText } from '@/components/shell';
import { PledgeStatusBadge, TestPaymentLabel, formatMoney, pledgeStatusInfo, PROVIDER_LABEL } from '@/components/payments';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

const STEPS = ['Pledged', 'Paid', 'Served'] as const;

/** Approximate "you" from the browser's timezone (never asks for location); falls back to Toronto. */
function youAre(cities: CityItem[]) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const c = cities.find((x) => x.timeZone === tz) ?? cities.find((x) => x.key === 'toronto');
  return c ? { lat: c.lat, lng: c.lng, label: 'You' } : { lat: 43.65, lng: -79.38, label: 'You' };
}
const PARTNER_FALLBACK: Record<string, { lat: number; lng: number }> = { kampala: { lat: 0.3476, lng: 32.5825 }, 'santa clara': { lat: 37.3541, lng: -121.9552 } };
/** Where the partner is, or null when we don't know (then the globe moment is skipped, never guessed). */
function partnerPoint(cities: CityItem[], cityAndCountry: string) {
  const city = cityAndCountry.split(',')[0]!.trim();
  const c = cities.find((x) => x.city.toLowerCase() === city.toLowerCase());
  const pt = c ?? PARTNER_FALLBACK[city.toLowerCase()];
  return pt ? { lat: pt.lat, lng: pt.lng, label: city } : null;
}

/** "6:52 PM" in the partner's own time zone. */
function timeThere(iso: string, timeZone?: string | null) {
  try {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: timeZone || undefined }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
}

function stepIndex(p: PledgeItem): number {
  if (p.status === 'served') return 3;
  if (p.status === 'partly_served') return 2.5;
  if (p.status === 'pledged') return p.verified === false ? 1.5 : 2;
  if (p.status === 'failed' || p.status === 'expired') return 0;
  return 1;
}

export default function PledgePage() {
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState<'sync' | 'attest' | 'cancel' | null>(null);

  const pending = (p?: PledgeItem) => !!p && (p.status === 'pending_payment' || p.status === 'awaiting_donation' || (p.status === 'pledged' && p.verified === false));
  const q = useGetPledge(id, {
    query: {
      queryKey: getGetPledgeQueryKey(id),
      // While waiting on a provider, re-check through the server (which polls PayGood / LaunchGood).
      // Once paid, keep watching until the partner confirms the meals served.
      refetchInterval: (query) => {
        const d = query.state.data as PledgeItem | undefined;
        if (pending(d)) return 6000;
        return d && (d.status === 'pledged' || d.status === 'partly_served') ? 5000 : false;
      },
    },
  });
  const p = q.data;

  // Light across the world: plays once, the first time this pledge is seen paid (e.g. right after checkout).
  const cities = useListDemoCities({ query: { queryKey: getListDemoCitiesQueryKey(), staleTime: 300_000 } }).data ?? [];
  const [celebrate, setCelebrate] = useState(false);
  const sawUnpaid = useRef(false);
  const isPaidNow = !!p && (p.status === 'pledged' || p.status === 'partly_served' || p.status === 'served') && p.verified !== false;
  useEffect(() => {
    if (!p) return;
    const key = `os-lit-${p.id}`;
    if (!isPaidNow) { sawUnpaid.current = true; return; }
    const fresh = p.paidAt && Date.now() - new Date(p.paidAt).getTime() < 2 * 60_000;
    if ((sawUnpaid.current || fresh) && !sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      setCelebrate(true);
    }
  }, [p?.id, isPaidNow]); // eslint-disable-line react-hooks/exhaustive-deps

  // The served moment: when the partner confirms meals, the lanterns at this table light one by one.
  // Plays when it happens while the page is open, or once on the first visit after it happened.
  const served = p?.seatsServed ?? 0;
  const [litNow, setLitNow] = useState(0);
  const [servedMoment, setServedMoment] = useState(false);
  const lastServed = useRef<number | null>(null);
  useEffect(() => {
    if (!p) return;
    const prev = lastServed.current;
    lastServed.current = served;
    if (served <= 0) { setLitNow(0); setServedMoment(false); return; }
    const key = `os-served-${p.id}-${served}`;
    const happenedLive = prev !== null && served > prev;
    if (!happenedLive && sessionStorage.getItem(key)) { setLitNow(served); return; }
    sessionStorage.setItem(key, '1');
    setServedMoment(true);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setLitNow(served); return; }
    let n = happenedLive ? prev! : 0;
    setLitNow(n);
    const t = window.setInterval(() => {
      n += 1;
      setLitNow(n);
      if (n >= served) window.clearInterval(t);
    }, 650);
    return () => window.clearInterval(t);
  }, [p?.id, served]); // eslint-disable-line react-hooks/exhaustive-deps

  // Server-side sync on an interval AND immediately when returning from PayGood's checkout tab
  useEffect(() => {
    if (!pending(p)) return;
    const poll = () => {
      syncPledge(id)
        .then((fresh) => {
          qc.setQueryData(getGetPledgeQueryKey(id), fresh);
          if (!pending(fresh)) {
            qc.invalidateQueries({ queryKey: getListMyPledgesQueryKey() });
            qc.invalidateQueries({ queryKey: getListVirtualSeatPartnersQueryKey() });
          }
        })
        .catch(() => undefined);
    };
    const onReturn = () => {
      if (document.visibilityState === 'visible') poll();
    };
    window.addEventListener('focus', poll);
    document.addEventListener('visibilitychange', onReturn);
    const t = window.setInterval(poll, p?.status === 'awaiting_donation' || p?.verified === false ? 15000 : 4000);
    return () => {
      window.removeEventListener('focus', poll);
      document.removeEventListener('visibilitychange', onReturn);
      window.clearInterval(t);
    };
  }, [id, p?.status, p?.verified]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshEverything = (fresh: PledgeItem) => {
    qc.setQueryData(getGetPledgeQueryKey(id), fresh);
    qc.invalidateQueries({ queryKey: getListMyPledgesQueryKey() });
    qc.invalidateQueries({ queryKey: getListVirtualSeatPartnersQueryKey() });
  };

  const run = async (kind: 'sync' | 'attest' | 'cancel') => {
    setBusy(kind);
    try {
      const fresh = kind === 'sync' ? await syncPledge(id) : kind === 'attest' ? await attestLaunchGoodDonation(id) : await cancelPendingPledge(id);
      refreshEverything(fresh);
      if (kind === 'sync') toast({ title: pledgeStatusInfo(fresh).label, description: pledgeStatusInfo(fresh).detail });
    } catch (e) {
      toast({ title: 'Something went wrong', description: errorText(e), variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  if (q.isLoading) return <div className="space-y-4 px-4 pt-8 md:px-0"><SkeletonBlock className="h-10 w-48" /><SkeletonBlock className="h-80" /></div>;
  if (q.isError || !p) {
    return (
      <div className="px-4 pt-8 md:px-0">
        <Panel className="text-center">
          <p className="text-sm">{errorText(q.error)}</p>
          <Link href="/virtual-seats" className={cn(btnGhost, 'mt-3')}>Back to Give</Link>
        </Panel>
      </div>
    );
  }

  const info = pledgeStatusInfo(p);
  const step = stepIndex(p);
  const isLaunchGood = p.paymentProvider === 'launchgood_link';
  const internalCheckout = p.checkoutUrl?.startsWith('/');
  const paid = p.status === 'pledged' || p.status === 'partly_served' || p.status === 'served';
  const closed = p.status === 'failed' || p.status === 'expired';
  // Who said so, and when: only a meal confirmation can mark a seat served.
  const confirmedLine = p.servedConfirmedAt
    ? `confirmed ${p.servedConfirmedBy === 'partner' ? `by ${p.partnerMasjidName}` : p.servedConfirmedBy === 'admin' ? `by an Open Seat admin for ${p.partnerMasjidName}` : ''} at ${timeThere(p.servedConfirmedAt, p.partnerTimeZone)} ${p.partnerCity.split(',')[0]} time`.replace('  ', ' ')
    : '';

  return (
    <div className="mx-auto max-w-2xl px-4 pb-10 pt-6 md:px-0 md:pt-8">
      <Link href="/virtual-seats" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" />Give
      </Link>

      {celebrate && p && served === 0 && partnerPoint(cities, p.partnerCity) && (
        <LightAcrossWorld
          className="mt-4"
          from={youAre(cities)}
          to={partnerPoint(cities, p.partnerCity)!}
          litCount={p.seats}
          caption={`${p.seats} place${p.seats === 1 ? '' : 's'} set for iftar in ${p.partnerCity}.`}
        />
      )}

      {served > 0 && (
        <div className={cn('mt-4 overflow-hidden rounded-3xl', servedMoment && 'served-rise')} data-testid="served-moment">
          <GrowingTable
            seats={p.seats}
            litCount={litNow}
            caption={
              litNow < served
                ? `Lighting ${litNow + 1} of ${served}…`
                : `${served} of ${p.seats} meal${p.seats === 1 ? '' : 's'} served at ${p.partnerMasjidName}${confirmedLine ? ` · ${confirmedLine}` : ''}`
            }
          />
        </div>
      )}

      <Panel className="relative mt-4 overflow-hidden p-0" data-testid="panel-pledge">
        <div className="lantern-glow px-6 pb-6 pt-7">
          <div className="flex flex-wrap items-center gap-2">
            <PledgeStatusBadge pledge={p} />
            {p.isTest && <TestPaymentLabel>{isLaunchGood ? 'Sample campaign' : 'Test payment'}</TestPaymentLabel>}
          </div>
          <p className="font-display mt-4 text-[2.4rem] leading-none">
            {p.seats} iftar seat{p.seats === 1 ? '' : 's'}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            at {p.partnerMasjidName}, {p.partnerCity} · for iftar on {p.mealDate}
          </p>
          <p className="mt-4 text-sm" aria-live="polite">
            {served > 0 && p.servedConfirmedBy === 'admin'
              ? `An Open Seat admin confirmed ${served === p.seats ? 'these meals were' : `${served} of these meals were`} served, on behalf of ${p.partnerMasjidName}.`
              : info.detail}
          </p>

          {/* Progress rail */}
          {!closed && (
            <ol className="mt-6 grid grid-cols-3 gap-2" aria-label="Progress">
              {STEPS.map((s, i) => {
                const done = step >= i + 1;
                const half = !done && step > i;
                return (
                  <li key={s}>
                    <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                      <div className={cn('h-full rounded-full bg-accent transition-all duration-700', done ? 'w-full' : half ? 'w-1/2' : 'w-0')} />
                    </div>
                    <p className={cn('mt-1.5 flex items-center gap-1 text-[13px] font-semibold', done ? 'text-foreground' : 'text-muted-foreground')}>
                      {done && <Check className="h-3 w-3 text-accent" />}{s}
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {/* Actions for the current state */}
        {!paid && !closed && (
          <div className="space-y-3 border-t border-border px-6 py-5">
            {p.status === 'pending_payment' && p.checkoutUrl && (
              internalCheckout ? (
                <button onClick={() => navigate(p.checkoutUrl!)} className={btnAmber} data-testid="button-continue-checkout">
                  Continue to test checkout · {formatMoney(p.amountMinor, p.currency)}
                </button>
              ) : (
                <a href={p.checkoutUrl} target="_blank" rel="noopener noreferrer" className={btnAmber} data-testid="link-paygood-checkout">
                  Pay {formatMoney(p.amountMinor, p.currency)} on PayGood <ExternalLink className="h-4 w-4" />
                </a>
              )
            )}
            {p.status === 'awaiting_donation' && (
              <>
                {p.checkoutUrl && (
                  <a href={p.checkoutUrl} target="_blank" rel="noopener noreferrer" className={btnAmber} data-testid="link-launchgood-give">
                    Give {formatMoney(p.amountMinor, p.currency)} on <LaunchGoodLogo className="h-4" /> <ExternalLink className="h-4 w-4" />
                  </a>
                )}
                <p className="text-xs text-muted-foreground">
                  On LaunchGood, give as <span className="font-semibold text-foreground">“{p.donorDisplayName}”</span> (not anonymous) so we can match it.
                </p>
                <button onClick={() => run('attest')} disabled={busy !== null} className={btnGhost + ' w-full'} data-testid="button-attest">
                  {busy === 'attest' ? <Loader2 className="h-4 w-4 animate-spin" /> : <HandHeart className="h-4 w-4" />}I’ve donated
                </button>
              </>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button onClick={() => run('sync')} disabled={busy !== null} className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary disabled:opacity-50" data-testid="button-sync">
                <RefreshCw className={cn('h-3.5 w-3.5', busy === 'sync' && 'animate-spin')} />Check payment status
              </button>
              {(p.status === 'pending_payment' || p.status === 'awaiting_donation') && (
                <button onClick={() => run('cancel')} disabled={busy !== null} className="text-xs text-muted-foreground underline-offset-2 hover:underline" data-testid="button-cancel-pledge">
                  Cancel this pledge
                </button>
              )}
            </div>
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
              {p.status === 'pending_payment' && !internalCheckout
                ? 'PayGood opens in a new tab and won’t redirect back — switch back here once you’ve paid and this page updates automatically.'
                : 'This page updates on its own.'}
            </p>
          </div>
        )}
        {p.status === 'pledged' && p.verified === false && (
          <div className="flex items-center justify-between gap-2 border-t border-border px-6 py-4">
            <p className="text-xs text-muted-foreground">Looking for “{p.donorDisplayName}” on LaunchGood…</p>
            <button onClick={() => run('sync')} disabled={busy !== null} className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary" data-testid="button-sync">
              <RefreshCw className={cn('h-3.5 w-3.5', busy === 'sync' && 'animate-spin')} />Check now
            </button>
          </div>
        )}

        {/* Receipt */}
        <div className="border-t border-dashed border-border bg-secondary/40 px-6 py-5" data-testid="section-receipt">
          <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-muted-foreground">
            <Receipt className="h-3.5 w-3.5" />{paid ? 'Receipt' : 'Details'}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">Amount</dt>
            <dd className="text-right font-mono-ui">{formatMoney(p.amountMinor, p.currency, true)} {p.currency}</dd>
            <dt className="text-muted-foreground">Kind</dt>
            <dd className="text-right">Sadaqah (voluntary charity)</dd>
            <dt className="text-muted-foreground">Paid with</dt>
            <dd className="text-right">{isLaunchGood ? <LaunchGoodLogo className="h-3.5" /> : PROVIDER_LABEL[p.paymentProvider] ?? p.paymentProvider}{p.isTest ? (isLaunchGood ? ' (sample)' : ' (test)') : ''}</dd>
            {p.receiptNumber && (<><dt className="text-muted-foreground">Receipt no.</dt><dd className="text-right font-mono-ui" data-testid="text-receipt-number">{p.receiptNumber}</dd></>)}
            {p.paymentReference && (<><dt className="text-muted-foreground">Reference</dt><dd className="truncate text-right font-mono-ui text-xs leading-5">{p.paymentReference}</dd></>)}
            {p.paidAt && (<><dt className="text-muted-foreground">Paid</dt><dd className="text-right">{new Date(p.paidAt).toLocaleString()}</dd></>)}
            {paid && (
              <>
                <dt className="flex items-center gap-1.5 text-muted-foreground"><UtensilsCrossed className="h-3.5 w-3.5" />Served</dt>
                <dd className="text-right" data-testid="text-served-line">
                  {served > 0
                    ? <><span className="font-semibold">{served} of {p.seats}</span>{confirmedLine && <span className="block text-xs text-muted-foreground">{confirmedLine}</span>}</>
                    : <span className="text-muted-foreground">Not yet. Only {p.partnerMasjidName} can confirm this.</span>}
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">Pledged</dt>
            <dd className="text-right">{new Date(p.createdAt).toLocaleString()}</dd>
          </dl>
          {p.isTest && !isLaunchGood && (
            <p className="mt-3 text-[11px] text-muted-foreground">Sandbox only. No real card was charged and no money moved.</p>
          )}
          {p.isTest && isLaunchGood && (
            <p className="mt-3 text-[11px] text-muted-foreground">
              This partner uses a sample LaunchGood campaign, so a real gift can’t be matched to it. Link a live campaign as a partner to match real donations.
            </p>
          )}
          {isLaunchGood && paid && (
            <p className="mt-3 text-[11px] text-muted-foreground">Your official donation receipt comes from LaunchGood by email.</p>
          )}
        </div>
      </Panel>

      {closed && (
        <Link href="/virtual-seats" className={cn(btnPrimary, 'mt-4')}>Try again</Link>
      )}
    </div>
  );
}
