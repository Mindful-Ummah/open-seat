import { LaunchGoodLogo } from '@/components/launchgood-logo';
import { Fragment, useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, RefreshCw, Webhook, Send, ShieldCheck, ShieldAlert, ChevronDown, CircleCheck, CircleDashed, CircleX, Radio,
} from 'lucide-react';
import {
  useGetCurrentUser,
  useGetPaymentsOverview,
  getGetPaymentsOverviewQueryKey,
  syncAllPayments,
  registerPaygoodWebhook,
  sendTestWebhook,
  type AdminPledgeItem,
  type PaymentEventItem,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, btnGhost, btnPrimary, inputCls, errorText } from '@/components/shell';
import { PledgeStatusBadge, TestPaymentLabel, formatMoney, PROVIDER_LABEL } from '@/components/payments';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

type Filter = 'all' | 'paid' | 'pending' | 'failed';
const PAID = ['pledged', 'partly_served', 'served'];
const PENDING = ['pending_payment', 'awaiting_donation'];

function when(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

export default function AdminPaymentsPage({ embedded = false }: { embedded?: boolean }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: session, isLoading: sessionLoading } = useGetCurrentUser();
  const isAdmin = !!session?.user?.isAdmin;
  const overview = useGetPaymentsOverview({ query: { enabled: isAdmin, queryKey: getGetPaymentsOverviewQueryKey(), refetchInterval: 10_000 } });
  const [filter, setFilter] = useState<Filter>('all');
  const [openEvent, setOpenEvent] = useState<string | null>(null);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: getGetPaymentsOverviewQueryKey() });
  const act = async (key: string, fn: () => Promise<unknown>, ok: (r: never) => { title: string; description?: string }) => {
    setBusy(key);
    try {
      const r = await fn();
      toast(ok(r as never));
      refresh();
    } catch (e) {
      toast({ title: 'That didn’t work', description: errorText(e), variant: 'destructive' });
      refresh();
    } finally {
      setBusy(null);
    }
  };

  if (sessionLoading) return <div className="p-4"><SkeletonBlock className="h-40" /></div>;
  if (!isAdmin) {
    return (
      <div>
        <PageHeader eyebrow="Admin" title="Payments" />
        <div className="px-4"><Panel className="text-center text-sm text-muted-foreground">Admins only.<Link href="/auth" className={btnPrimary + ' mt-4'}>Sign in</Link></Panel></div>
      </div>
    );
  }

  const d = overview.data;
  const pledges = (d?.pledges ?? []).filter((p) =>
    filter === 'all' ? true : filter === 'paid' ? PAID.includes(p.status) : filter === 'pending' ? PENDING.includes(p.status) : !PAID.includes(p.status) && !PENDING.includes(p.status),
  );
  const pg = d?.paygood;

  return (
    <div>
      {!embedded && (
        <>
          <div className="px-4 pt-6 md:px-0">
            <Link href="/settings#payments" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Settings</Link>
          </div>
          <PageHeader eyebrow="Open Seat admin" title="Payments & receipts">
            Every pledge, its receipt and every webhook PayGood or LaunchGood sent us. Refreshes every 10 seconds.
          </PageHeader>
        </>
      )}

      {overview.isLoading || !d ? (
        <div className="space-y-4 px-4 md:px-0"><SkeletonBlock className="h-28" /><SkeletonBlock className="h-80" /></div>
      ) : (
        <div className="space-y-5 px-4 md:px-0">
          {/* Totals */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { label: 'Paid pledges', value: d.totals.paidCount, tone: 'text-primary' },
              { label: 'Raised (paid)', value: Object.entries(d.totals.paidAmountByCurrency).map(([c, m]) => formatMoney(m as number, c)).join(' · ') || '0', tone: 'text-accent' },
              { label: 'Awaiting payment', value: d.totals.pendingCount, tone: 'text-foreground' },
              { label: 'Failed / expired', value: d.totals.failedCount, tone: 'text-muted-foreground' },
            ].map((t) => (
              <Panel key={t.label} className="p-4">
                <p className={cn('font-mono-ui text-2xl leading-none', t.tone)} data-testid={`stat-${t.label.toLowerCase().replace(/\W+/g, '-')}`}>{t.value}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">{t.label}</p>
              </Panel>
            ))}
          </div>

          <div className={cn('grid grid-cols-1 gap-5', !embedded && 'lg:grid-cols-12')}>
            {/* Providers */}
            <div className={embedded ? 'grid grid-cols-1 gap-4 md:grid-cols-2 [&>*]:h-full' : 'space-y-4 lg:col-span-4'}>
              <Panel className="space-y-3" data-testid="panel-paygood">
                <div className="flex items-center justify-between">
                  <p className="font-display text-xl">PayGood</p>
                  <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider', pg?.mode === 'paygood_live' ? 'bg-primary text-primary-foreground' : 'bg-accent/25')}>{pg?.mode?.replace('paygood_', '') ?? '—'}</span>
                </div>
                <ul className="space-y-1.5 text-sm">
                  <Check ok={!!pg?.configured} label="API key set" />
                  <Check ok={!!pg?.merchantIdSet} label="Merchant id (mer_…) set" hint={!pg?.merchantIdSet ? 'Until it is, pledges use the Open Seat test checkout.' : undefined} />
                  <Check ok={!!pg?.webhookSecretSet} label="Webhook signing secret stored" />
                  <Check ok={!!pg?.webhookEndpointId} label="Webhook endpoint registered" />
                </ul>
                <div className="space-y-2 border-t border-border pt-3">
                  <label className="text-[12px] font-semibold" htmlFor="wh-url">Webhook URL</label>
                  <input id="wh-url" className={cn(inputCls, 'h-10 font-mono-ui text-xs')} placeholder={pg?.webhookUrl ?? ''} value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} />
                  <p className="text-[11px] text-muted-foreground">PayGood needs a public https URL, such as the deployed Replit app. Localhost can’t receive webhooks, so use “Send test webhook” below.</p>
                  <button className={btnGhost + ' w-full'} disabled={busy !== null} data-testid="button-register-webhook"
                    onClick={() => act('reg', () => registerPaygoodWebhook({ url: webhookUrl.trim() || undefined }), (r: { message?: string | null }) => ({ title: 'PayGood webhook', description: r.message ?? 'Registered.' }))}>
                    <Webhook className={cn('h-4 w-4', busy === 'reg' && 'animate-pulse')} />Register with PayGood
                  </button>
                </div>
              </Panel>

              <Panel className="space-y-2" data-testid="panel-launchgood">
                <div className="flex items-center justify-between">
                  <LaunchGoodLogo className="h-5" />
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary"><Radio className="h-3 w-3" />{d.launchgood.configured ? 'live API' : 'sample data'}</span>
                </div>
                <p className="text-sm text-muted-foreground">
                  LaunchGood has no webhooks, so Open Seat checks each campaign’s public supporter list every 90 seconds and matches name, amount and time.
                </p>
                <p className="text-sm"><span className="font-mono-ui">{d.launchgood.awaitingCount}</span> awaiting a match · last check {d.launchgood.lastCheckedAt ? when(d.launchgood.lastCheckedAt) : 'not yet'}</p>
                <button className={btnGhost + ' w-full'} disabled={busy !== null} data-testid="button-sync-all"
                  onClick={() => act('sync', () => syncAllPayments(), (r: { checked: number; paid: number; failed: number; stillPending: number }) => ({ title: `Checked ${r.checked} pending`, description: `${r.paid} paid · ${r.failed} failed · ${r.stillPending} still pending` }))}>
                  <RefreshCw className={cn('h-4 w-4', busy === 'sync' && 'animate-spin')} />Check PayGood & LaunchGood now
                </button>
              </Panel>
            </div>

            {/* Pledges */}
            <Panel className={cn('p-0', !embedded && 'lg:col-span-8')}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
                <p className="font-display text-xl">Pledges</p>
                <div className="inline-flex rounded-full border border-border bg-secondary/70 p-0.5" role="tablist">
                  {(['all', 'paid', 'pending', 'failed'] as Filter[]).map((f) => (
                    <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
                      className={cn('h-8 rounded-full px-3 text-xs font-semibold capitalize transition', filter === f ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
                      {f}
                    </button>
                  ))}
                </div>
              </div>
              <div className="max-h-[560px] overflow-auto">
                <table className="w-full min-w-[640px] text-left text-sm" data-testid="table-pledges">
                  <thead className="sticky top-0 bg-card text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr><th className="px-5 py-2.5 font-semibold">Sponsor</th><th className="px-2 py-2.5 font-semibold">Seats</th><th className="px-2 py-2.5 font-semibold">Amount</th><th className="px-2 py-2.5 font-semibold">Status</th><th className="px-2 py-2.5 font-semibold">Receipt</th><th className="px-5 py-2.5" /></tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pledges.length === 0 && <tr><td colSpan={6} className="px-5 py-8 text-center text-sm text-muted-foreground">Nothing here yet.</td></tr>}
                    {pledges.map((p) => <PledgeRow key={p.id} p={p} busy={busy} onTest={(type) => act(`t-${p.id}`, () => sendTestWebhook({ pledgeId: p.id, eventType: type }), (r: { pledgeStatus: string; message?: string | null }) => ({ title: `Pledge is now ${r.pledgeStatus.replace(/_/g, ' ')}`, description: r.message ?? undefined }))} sandbox={pg?.mode !== 'paygood_live'} />)}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>

          {/* Webhook / event log */}
          <Panel className="p-0" data-testid="panel-events">
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <p className="font-display text-xl">Webhook & payment log</p>
              <p className="text-xs text-muted-foreground">Last {d.events.length} events</p>
            </div>
            <ul className="divide-y divide-border">
              {d.events.length === 0 && <li className="px-5 py-8 text-center text-sm text-muted-foreground">No events yet.</li>}
              {d.events.map((e) => <EventRow key={e.id} e={e} open={openEvent === e.id} onToggle={() => setOpenEvent(openEvent === e.id ? null : e.id)} />)}
            </ul>
          </Panel>
        </div>
      )}
    </div>
  );
}

function Check({ ok, label, hint }: { ok: boolean; label: string; hint?: string }) {
  return (
    <li className="flex items-start gap-2">
      {ok ? <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
      <span><span className={ok ? '' : 'text-muted-foreground'}>{label}</span>{hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}</span>
    </li>
  );
}

function PledgeRow({ p, onTest, busy, sandbox }: { p: AdminPledgeItem; onTest: (type: 'invoices.InvoicePaid' | 'payments.PaymentDeclined' | 'launchgood.SampleDonation') => void; busy: string | null; sandbox: boolean }) {
  const checkoutPending = p.status === 'pending_payment' && !!p.paymentReference;
  return (
    <tr className="align-top" data-testid={`row-admin-pledge-${p.id}`}>
      <td className="min-w-[200px] px-5 py-3">
        <p className="font-medium">{p.sponsorFirstName ?? '—'}{p.donorDisplayName && p.donorDisplayName !== p.sponsorFirstName ? <span className="text-muted-foreground"> as “{p.donorDisplayName}”</span> : null}</p>
        <p className="text-xs text-muted-foreground">{p.partnerMasjidName} · {p.mealDate}</p>
        <p className="text-[11px] text-muted-foreground">{when(p.createdAt)} · {PROVIDER_LABEL[p.paymentProvider] ?? p.paymentProvider}</p>
      </td>
      <td className="px-2 py-3 font-mono-ui">{p.seatsServed}/{p.seats}</td>
      <td className="px-2 py-3 font-mono-ui whitespace-nowrap">{formatMoney(p.amountMinor, p.currency, true)}</td>
      <td className="px-2 py-3">
        <div className="flex flex-col items-start gap-1">
          <PledgeStatusBadge pledge={{ status: p.status as never, verified: p.verified, paymentProvider: p.paymentProvider, seats: p.seats, seatsServed: p.seatsServed }} />
          {p.isTest && <TestPaymentLabel>{p.paymentProvider === 'launchgood_link' ? 'Sample' : 'Test'}</TestPaymentLabel>}
        </div>
      </td>
      <td className="px-2 py-3">
        <p className="font-mono-ui text-xs">{p.receiptNumber ?? '—'}</p>
        {p.paymentReference && <p className="max-w-[160px] truncate font-mono-ui text-[10.5px] text-muted-foreground" title={p.paymentReference}>{p.paymentReference}</p>}
      </td>
      <td className="px-5 py-3 text-right">
        {p.paymentProvider === 'launchgood_link' && p.isTest && (p.status === 'awaiting_donation' || (p.status === 'pledged' && !p.verified)) && (
          <button className="inline-flex items-center gap-1 text-xs font-semibold text-primary disabled:opacity-50" disabled={busy !== null} onClick={() => onTest('launchgood.SampleDonation')} data-testid={`button-sim-launchgood-${p.id}`}
            title="Sample campaign only. Adds a sample gift under this sponsor's name, then runs the normal matching.">
            <Send className="h-3 w-3" />Simulate LaunchGood gift
          </button>
        )}
        {checkoutPending && sandbox && (
          <div className="flex flex-col items-end gap-1">
            <button className="inline-flex items-center gap-1 text-xs font-semibold text-primary disabled:opacity-50" disabled={busy !== null} onClick={() => onTest('invoices.InvoicePaid')} data-testid={`button-test-paid-${p.id}`}>
              <Send className="h-3 w-3" />Send test “paid” webhook
            </button>
            <button className="text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50" disabled={busy !== null} onClick={() => onTest('payments.PaymentDeclined')}>
              test decline
            </button>
          </div>
        )}
      </td>
    </tr>
  );
}

function EventRow({ e, open, onToggle }: { e: PaymentEventItem; open: boolean; onToggle: () => void }) {
  const icon = e.status === 'rejected' || e.status === 'error' ? <CircleX className="h-4 w-4 text-destructive" /> : e.status === 'processed' ? <CircleCheck className="h-4 w-4 text-primary" /> : <CircleDashed className="h-4 w-4 text-muted-foreground" />;
  return (
    <li>
      <button onClick={onToggle} className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-secondary/40" aria-expanded={open}>
        <span className="mt-0.5">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono-ui text-[13px]">{e.eventType}</span>
            <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{e.provider}</span>
            {e.signatureValid === true && <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-primary"><ShieldCheck className="h-3 w-3" />signed</span>}
            {e.signatureValid === false && <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-destructive"><ShieldAlert className="h-3 w-3" />bad signature</span>}
            {e.amountMinor != null && e.currency && <span className="font-mono-ui text-xs text-muted-foreground">{formatMoney(e.amountMinor, e.currency, true)}</span>}
          </span>
          {e.message && <span className="mt-0.5 block text-xs text-muted-foreground">{e.message}</span>}
        </span>
        <span className="shrink-0 text-[11px] text-muted-foreground">{when(e.createdAt)}</span>
        <ChevronDown className={cn('mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition', open && 'rotate-180')} />
      </button>
      {open && (
        <Fragment>
          <pre className="mx-5 mb-3 max-h-72 overflow-auto rounded-2xl bg-[#14142b] p-3 text-[11px] leading-relaxed text-[#e6e3f7]">
{JSON.stringify({ id: e.externalId, status: e.status, pledgeId: e.pledgeId, payload: e.payload }, null, 2)}
          </pre>
        </Fragment>
      )}
    </li>
  );
}
