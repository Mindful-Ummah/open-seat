import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'wouter';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ExternalLink, Loader2, Moon, Share2, UtensilsCrossed, Users, X } from 'lucide-react';
import {
  useGetCurrentUser, useGetMasjidCalendar, getGetMasjidCalendarQueryKey, useListMyNightGifts, getListMyNightGiftsQueryKey,
  createNightGift, getNightGift, cancelNightGift, testPayNightGift, setMasjidCalendar, confirmNightServed,
  type IftarNight, type MasjidCalendar, type NightGift,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, btnAmber, btnGhost, btnPrimary, inputCls, labelCls, errorText } from '@/components/shell';
import { TestPaymentLabel, formatMoney } from '@/components/payments';
import { useToast } from '@/hooks/use-toast';
import { LaunchGoodCampaignCard } from '@/components/launchgood-draft';
import { cn } from '@/lib/utils';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const asDate = (d: string) => new Date(`${d}T12:00:00Z`);
const longDate = (d: string) => asDate(d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortDate = (d: string) => asDate(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Who a night is sponsored by, in the sponsors' own chosen words. */
function sponsorLine(n: IftarNight): string {
  const names = n.sponsors.map((s) => s.name).filter((x): x is string => !!x);
  const anon = n.sponsors.length - names.length;
  const parts = [...names];
  if (anon > 0) parts.push(names.length ? `${anon} anonymous` : anon === 1 ? 'Anonymous' : `${anon} anonymous sponsors`);
  return parts.join(', ');
}

/**
 * A masjid's Ramadan calendar. Each night is open, partly covered or sponsored, from confirmed
 * payments only. People take a whole night or contribute a share and pay through PayGood.
 */
export default function MasjidCalendarPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: session } = useGetCurrentUser();
  const user = session?.user ?? null;
  const cal = useGetMasjidCalendar(id, { query: { queryKey: getGetMasjidCalendarQueryKey(id), refetchInterval: 20_000 } });
  const mine = useListMyNightGifts({ query: { enabled: !!user, queryKey: getListMyNightGiftsQueryKey() } });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement | null>(null);
  const data = cal.data;
  const nights = data?.nights ?? [];
  const upcoming = nights.filter((n) => n.date >= (data?.today ?? ''));
  const selected = nights.find((n) => n.id === selectedId) ?? upcoming.find((n) => n.status === 'open' || n.status === 'partly') ?? upcoming[0] ?? nights[0] ?? null;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: getGetMasjidCalendarQueryKey(id) });
    qc.invalidateQueries({ queryKey: getListMyNightGiftsQueryKey() });
  };

  // Lay the nights out on a week grid
  const cells = useMemo(() => {
    if (!nights.length) return [] as (IftarNight | null)[];
    const lead = asDate(nights[0]!.date).getUTCDay();
    return [...Array<null>(lead).fill(null), ...nights];
  }, [nights]);
  const sponsored = upcoming.filter((n) => n.status === 'sponsored').length;

  const share = async () => {
    const url = window.location.href;
    const text = `${data?.masjid.name}: ${upcoming.length - sponsored} iftar nights still need a sponsor.`;
    try {
      if (navigator.share) await navigator.share({ title: 'Sponsor an iftar night', text, url });
      else { await navigator.clipboard.writeText(url); toast({ title: 'Link copied' }); }
    } catch { /* closed the share sheet */ }
  };

  if (cal.isLoading) return <div className="p-4 md:p-0 md:pt-8"><SkeletonBlock className="h-96" /></div>;
  if (cal.isError || !data) return (
    <div><PageHeader eyebrow="Ramadan calendar" title="Calendar not found" />
      <div className="px-4 md:px-0"><Panel className="text-sm"><p>{cal.error ? errorText(cal.error) : 'This masjid has no calendar yet.'}</p><Link href="/virtual-seats" className={cn(btnGhost, 'mt-3')}>Back to Give</Link></Panel></div></div>
  );

  return (
    <div>
      <PageHeader eyebrow={`Ramadan calendar · ${data.masjid.city}, ${data.masjid.country}`} title={data.masjid.name}>
        Take a whole iftar night, or contribute a share. A night shows as sponsored only once payment is confirmed.
      </PageHeader>

      <div className="grid grid-cols-1 gap-4 px-4 md:px-0 lg:grid-cols-12 lg:gap-6">
        <div className="space-y-4 lg:col-span-7">
          {!nights.length ? (
            <Panel className="text-sm text-muted-foreground">This masjid hasn’t listed its iftar nights yet.</Panel>
          ) : (
            <Panel className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm"><span className="font-display text-2xl">{sponsored}</span> of {upcoming.length} upcoming nights sponsored</p>
                <button onClick={share} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold hover:bg-secondary" data-testid="button-share-calendar"><Share2 className="h-3.5 w-3.5" />Share</button>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground" aria-hidden>
                <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded border border-dashed border-accent" />Open</span>
                <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-accent/40" />Partly covered</span>
                <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-primary" />Sponsored</span>
                <span className="inline-flex items-center gap-1.5"><Check className="h-3 w-3" />Served</span>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center text-[12px] font-semibold tracking-wider text-muted-foreground md:gap-2">
                {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
              </div>
              <div className="grid grid-cols-7 gap-1 md:gap-2" data-testid="grid-nights">
                {cells.map((n, i) => {
                  if (!n) return <span key={`b${i}`} />;
                  const past = n.date < data.today;
                  const pct = Math.min(100, Math.round((n.paidMinor / n.costMinor) * 100));
                  const taken = n.status === 'sponsored' || n.status === 'served';
                  const d = asDate(n.date);
                  return (
                    <button key={n.id} type="button" onClick={() => { setSelectedId(n.id); if (window.innerWidth < 1024) setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }}
                      aria-pressed={selected?.id === n.id} data-testid={`night-${n.date}`}
                      aria-label={`${longDate(n.date)}: ${n.status === 'open' ? 'open' : n.status === 'partly' ? `${pct}% covered` : n.status}`}
                      className={cn('relative flex aspect-square flex-col items-center justify-center overflow-hidden rounded-xl border text-center transition md:rounded-2xl',
                        taken ? 'border-primary bg-primary text-primary-foreground' : n.status === 'partly' ? 'border-accent/60 bg-card' : 'border-dashed border-accent/70 bg-card hover:bg-accent/10',
                        past && !taken && 'opacity-40',
                        selected?.id === n.id && 'ring-2 ring-accent ring-offset-2 ring-offset-background')}>
                      {n.status === 'partly' && <span className="absolute inset-x-0 bottom-0 bg-accent/35" style={{ height: `${pct}%` }} />}
                      <span className="relative font-display text-lg leading-none md:text-2xl">{d.getUTCDate()}</span>
                      <span className="relative mt-0.5 text-[11px] tracking-wider opacity-75 md:text-[12px]">
                        {n.status === 'served' ? <Check className="mx-auto h-3 w-3" /> : taken ? <Moon className="mx-auto h-3 w-3" /> : n.status === 'partly' ? `${pct}%` : d.toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' })}
                      </span>
                      {taken && <span className="relative mt-0.5 hidden max-w-full truncate px-1 text-[10px] opacity-90 md:block">{sponsorLine(n) || 'Sponsored'}</span>}
                    </button>
                  );
                })}
              </div>
            </Panel>
          )}
          {data.canManage && <Manage data={data} onDone={refresh} />}
          <LaunchGoodCampaignCard masjidId={data.masjid.id} />
        </div>

        <div ref={detailRef} className="scroll-mt-20 space-y-4 lg:col-span-5">
          {selected && <NightPanel key={selected.id} night={selected} data={data} signedIn={!!user} myGifts={mine.data ?? []} onChanged={refresh} />}
          <p className="px-1 text-[11px] leading-relaxed text-muted-foreground">
            Gifts here are sadaqah, not zakat. They go towards this masjid’s community iftar on the chosen night. The masjid confirms afterwards that the iftar was served.
          </p>
        </div>
      </div>
    </div>
  );
}

function NightPanel({ night, data, signedIn, myGifts, onChanged }: { night: IftarNight; data: MasjidCalendar; signedIn: boolean; myGifts: NightGift[]; onChanged: () => void }) {
  const { toast } = useToast();
  const [whole, setWhole] = useState(night.paidMinor + night.heldMinor === 0);
  const [amount, setAmount] = useState<number>(Math.min(5000, night.remainingMinor));
  const [custom, setCustom] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [giftId, setGiftId] = useState<string | null>(null);
  const existing = myGifts.find((g) => g.nightId === night.id && g.status === 'pending_payment');
  const activeId = giftId ?? existing?.id ?? null;
  // Keep following a resumed checkout after it is paid, so the thank-you shows
  useEffect(() => { if (!giftId && existing) setGiftId(existing.id); }, [existing?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const gift = useQuery({
    queryKey: ['night-gift', activeId],
    queryFn: () => getNightGift(activeId!),
    enabled: !!activeId,
    refetchInterval: (q) => (q.state.data?.status === 'pending_payment' ? 4000 : false),
  });
  const g = gift.data;
  const status = g?.status;
  useEffect(() => { if (status && status !== 'pending_payment') onChanged(); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  const past = night.date < data.today;
  const canWhole = night.paidMinor + night.heldMinor === 0;
  const open = !past && night.status !== 'served' && night.remainingMinor > 0;
  const pct = Math.min(100, Math.round((night.paidMinor / night.costMinor) * 100));
  const chips = [2500, 5000, 10000].filter((a) => a < night.remainingMinor);
  const shareAmount = custom ? Math.round(Number(custom) * 100) : amount;

  const give = async () => {
    // Open the tab during the click so the browser doesn't block it
    const tab = data.paymentMode === 'paygood' ? window.open('', '_blank') : null;
    setBusy(true);
    try {
      const created = await createNightGift(night.id, whole && canWhole ? { wholeNight: true, displayName: name.trim() || null } : { amountMinor: shareAmount, displayName: name.trim() || null });
      setGiftId(created.id);
      onChanged();
      if (created.checkoutUrl && tab) tab.location.href = created.checkoutUrl;
      else tab?.close();
    } catch (e) {
      tab?.close();
      toast({ title: 'Could not start checkout', description: errorText(e), variant: 'destructive' });
    } finally { setBusy(false); }
  };
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); await gift.refetch(); onChanged(); }
    catch (e) { toast({ title: 'That didn’t work', description: errorText(e), variant: 'destructive' }); }
    finally { setBusy(false); }
  };

  return (
    <Panel className="space-y-4" >
      <div>
        <p className="text-[13px] font-semibold text-accent">{night.date === data.today ? 'Tonight' : past ? 'Past night' : 'Iftar night'}</p>
        <h2 className="font-display mt-1 text-2xl" data-testid="text-night-date">{longDate(night.date)}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          One iftar costs {formatMoney(night.costMinor, night.currency)}{night.mealsPlanned ? ` and feeds about ${night.mealsPlanned} people` : ''}.
        </p>
      </div>

      <div>
        <div className="flex items-baseline justify-between text-sm">
          <span><span className="font-semibold">{formatMoney(night.paidMinor, night.currency)}</span> covered</span>
          <span className="text-muted-foreground">{night.status === 'sponsored' || night.status === 'served' ? 'Fully sponsored' : `${formatMoney(night.costMinor - night.paidMinor, night.currency)} to go`}</span>
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-accent transition-all duration-700" style={{ width: `${pct}%` }} /></div>
        {night.heldMinor > 0 && <p className="mt-1.5 text-[11px] text-muted-foreground">{formatMoney(night.heldMinor, night.currency)} is at checkout right now and is held for up to 30 minutes.</p>}
      </div>

      {night.sponsors.length > 0 && (
        <ul className="space-y-1.5 rounded-2xl bg-secondary/60 p-3 text-sm" data-testid="list-sponsors">
          {night.sponsors.map((s, i) => (
            <li key={i} className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate">{s.name ?? 'Anonymous'}{s.wholeNight ? ' · whole night' : ''}</span>
              <span className="shrink-0 text-muted-foreground">{formatMoney(s.amountMinor, night.currency)}</span>
            </li>
          ))}
        </ul>
      )}
      {night.status === 'served' && <p className="flex items-center gap-2 rounded-2xl bg-primary/10 px-3 py-2 text-sm text-primary"><Check className="h-4 w-4" />The masjid confirmed this iftar was served.</p>}

      {night.seatsLeft != null && night.tableId && !past && (
        <Link href={`/tables/${night.tableId}`} className="flex items-center gap-2 rounded-2xl border border-border px-3 py-2.5 text-sm hover:bg-secondary" data-testid="link-night-seats">
          <Users className="h-4 w-4 text-accent" /><span className="flex-1">{night.seatsLeft} open seat{night.seatsLeft === 1 ? '' : 's'} at this iftar</span><span className="text-xs font-semibold text-primary">Get a seat</span>
        </Link>
      )}

      {g && g.status === 'pending_payment' ? (
        <div className="space-y-3 rounded-2xl border border-accent/50 bg-accent/5 p-4" data-testid="panel-gift-pending">
          <div className="flex items-center gap-2 text-sm font-semibold"><Loader2 className="h-4 w-4 animate-spin text-accent" />Waiting for your payment{g.isTest && <TestPaymentLabel className="ml-auto" />}</div>
          <p className="text-sm text-muted-foreground">{formatMoney(g.amountMinor, g.currency)} for {g.wholeNight ? 'the whole night' : 'a share of the night'}. This page updates by itself once PayGood confirms it.</p>
          <div className="flex flex-wrap gap-2">
            {g.checkoutUrl && <a href={g.checkoutUrl} target="_blank" rel="noopener noreferrer" className={btnAmber} data-testid="link-gift-checkout">Open PayGood checkout <ExternalLink className="ml-1.5 h-4 w-4" /></a>}
            {g.paymentProvider === 'mock' && (
              <>
                <button disabled={busy} onClick={() => act(() => testPayNightGift(g.id, { outcome: 'succeed' }))} className={btnAmber} data-testid="button-test-pay">Test payment succeeds</button>
                <button disabled={busy} onClick={() => act(() => testPayNightGift(g.id, { outcome: 'fail' }))} className={btnGhost}>Test payment declines</button>
              </>
            )}
            {g.paymentProvider === 'paygood' && g.isTest && data.canManage && (
              <button disabled={busy} onClick={() => act(() => testPayNightGift(g.id, { outcome: 'succeed' }))} className={btnGhost} data-testid="button-simulate-paid">Simulate paid (signed test webhook)</button>
            )}
            <button disabled={busy} onClick={() => act(async () => { await cancelNightGift(g.id); setGiftId(null); })} className="inline-flex items-center gap-1 px-2 text-sm text-muted-foreground hover:text-foreground"><X className="h-4 w-4" />Cancel</button>
          </div>
        </div>
      ) : g && g.status === 'paid' ? (
        <div className="served-rise rounded-2xl bg-primary p-4 text-primary-foreground" data-testid="panel-gift-paid">
          <p className="flex items-center gap-2 font-display text-xl"><Moon className="h-5 w-5 text-accent" />{g.wholeNight ? 'This night is sponsored.' : 'Your share is in.'}</p>
          <p className="mt-1 text-sm opacity-85">Thank you{g.displayName ? `, ${g.displayName}` : ''}. {formatMoney(g.amountMinor, g.currency)} confirmed for {shortDate(g.date)}. Receipt {g.receiptNumber}{g.isTest ? ' · test payment' : ''}.</p>
        </div>
      ) : g && (g.status === 'failed' || g.status === 'expired') ? (
        <p className="rounded-2xl bg-destructive/10 px-3 py-2 text-sm text-destructive">That payment didn’t go through, so nothing was added to this night. You can try again below.</p>
      ) : null}

      {open && (!g || g.status === 'failed' || g.status === 'expired') && (
        !signedIn ? (
          <Link href="/auth" className={cn(btnPrimary, 'w-full')} data-testid="link-signin-to-sponsor">Sign in to sponsor this night</Link>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="How much of the night">
              <button type="button" disabled={!canWhole} aria-pressed={whole && canWhole} onClick={() => setWhole(true)} data-testid="option-whole-night"
                className={cn('rounded-2xl border p-3 text-left transition disabled:opacity-40', whole && canWhole ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border')}>
                <span className="flex items-center gap-1.5 text-sm font-semibold"><UtensilsCrossed className="h-4 w-4 text-accent" />Whole night</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{canWhole ? formatMoney(night.costMinor, night.currency) : 'Already partly covered'}</span>
              </button>
              <button type="button" aria-pressed={!whole || !canWhole} onClick={() => setWhole(false)} data-testid="option-share"
                className={cn('rounded-2xl border p-3 text-left transition', !whole || !canWhole ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border')}>
                <span className="flex items-center gap-1.5 text-sm font-semibold"><Users className="h-4 w-4 text-accent" />Contribute a share</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">Up to {formatMoney(night.remainingMinor, night.currency)}</span>
              </button>
            </div>
            {(!whole || !canWhole) && (
              <div className="flex flex-wrap items-center gap-2">
                {[...chips, night.remainingMinor].map((a) => (
                  <button key={a} type="button" onClick={() => { setAmount(a); setCustom(''); }} aria-pressed={!custom && amount === a} data-testid={`amount-${a}`}
                    className={cn('rounded-full border px-3.5 py-1.5 text-sm font-semibold', !custom && amount === a ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card')}>
                    {a === night.remainingMinor ? `The rest · ${formatMoney(a, night.currency)}` : formatMoney(a, night.currency)}
                  </button>
                ))}
                <input inputMode="decimal" value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d.]/g, ''))} placeholder="Other" aria-label="Other amount" className={cn(inputCls, 'h-9 w-24 text-sm')} data-testid="input-amount" />
              </div>
            )}
            <div>
              <label className={labelCls} htmlFor="gift-name">Show on the calendar as</label>
              <input id="gift-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Leave empty to give anonymously" className={inputCls} data-testid="input-gift-name" />
            </div>
            <button disabled={busy || (!(whole && canWhole) && !(shareAmount > 0))} onClick={give} className={cn(btnAmber, 'w-full')} data-testid="button-sponsor">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <>Give {formatMoney(whole && canWhole ? night.costMinor : shareAmount || 0, night.currency)} {data.paymentMode === 'paygood' ? 'with PayGood' : 'in test checkout'}</>}
            </button>
            {data.isTest && <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><TestPaymentLabel />Sandbox: no real money moves.</p>}
          </div>
        )
      )}
      {!open && !g && night.status === 'sponsored' && <p className="text-sm text-muted-foreground">This night is covered. Pick another night that is still open.</p>}

      {data.canManage && !night.servedAt && night.date <= data.today && (
        <button disabled={busy} onClick={() => act(() => confirmNightServed(night.id))} className={cn(btnGhost, 'w-full')} data-testid="button-confirm-served">Masjid: confirm this iftar was served</button>
      )}
    </Panel>
  );
}

function Manage({ data, onDone }: { data: MasjidCalendar; onDone: () => void }) {
  const { toast } = useToast();
  const [start, setStart] = useState(data.today);
  const [count, setCount] = useState('30');
  const [cost, setCost] = useState(data.nights[0] ? String(data.nights[0].costMinor / 100) : '450');
  const [meals, setMeals] = useState(data.nights[0]?.mealsPlanned ? String(data.nights[0].mealsPlanned) : '');
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await setMasjidCalendar(data.masjid.id, { startDate: start, nights: Number(count), costMinor: Math.round(Number(cost) * 100), mealsPlanned: meals ? Number(meals) : null });
      toast({ title: 'Calendar saved', description: `${r.added} added, ${r.updated} updated${r.kept ? `, ${r.kept} left as they were because people have already given` : ''}.` });
      onDone();
    } catch (err) { toast({ title: 'Could not save', description: errorText(err), variant: 'destructive' }); }
    finally { setBusy(false); }
  };
  return (
    <Panel>
      <p className="text-[13px] font-semibold text-accent">Masjid admin</p>
      <h2 className="font-display mt-1 text-xl">Set your iftar nights</h2>
      <form onSubmit={save} className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div><label className={labelCls} htmlFor="cal-start">First night</label><input id="cal-start" type="date" min={data.today} value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} required /></div>
        <div><label className={labelCls} htmlFor="cal-count">Nights</label><input id="cal-count" type="number" min={1} max={30} value={count} onChange={(e) => setCount(e.target.value)} className={inputCls} required /></div>
        <div><label className={labelCls} htmlFor="cal-cost">Cost of one iftar</label><input id="cal-cost" type="number" min={10} step="1" value={cost} onChange={(e) => setCost(e.target.value)} className={inputCls} required data-testid="input-night-cost" /></div>
        <div><label className={labelCls} htmlFor="cal-meals">People fed</label><input id="cal-meals" type="number" min={1} value={meals} onChange={(e) => setMeals(e.target.value)} className={inputCls} placeholder="Optional" /></div>
        <button disabled={busy} className={cn(btnPrimary, 'col-span-2 md:col-span-4')} data-testid="button-save-calendar">{busy ? 'Saving…' : 'Save calendar'}</button>
      </form>
      <p className="mt-2 text-[11px] text-muted-foreground">Nights people have already given to keep the cost they were shown.</p>
    </Panel>
  );
}
