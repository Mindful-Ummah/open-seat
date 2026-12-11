import { LaunchGoodLogo } from '@/components/launchgood-logo';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@workspace/replit-auth-web';
import {
  User as UserIcon, Receipt, Armchair, Plug, Wallet, Lock, LogOut, ExternalLink, CircleCheck, CircleDashed, Copy, Webhook,
  ChevronRight, Loader2, MapPinned, ShieldCheck, Database,
} from 'lucide-react';
import {
  useGetCurrentUser,
  getGetCurrentUserQueryKey,
  useCompleteOnboarding,
  useListMyPledges,
  getListMyPledgesQueryKey,
  useListMyNightGifts,
  getListMyNightGiftsQueryKey,
  useListMyClaims,
  getListMyClaimsQueryKey,
  useGetAdminSettings,
  getGetAdminSettingsQueryKey,
  registerPaygoodWebhook,
  useSeedDemoData,
  type NightGift,
  type PledgeItem,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, TypeBadge, btnGhost, btnPrimary, inputCls, labelCls, errorText } from '@/components/shell';
import { PledgeStatusBadge, TestPaymentLabel, formatMoney } from '@/components/payments';
import AdminPaymentsPage from '@/pages/admin-payments';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

type Tab = 'profile' | 'giving' | 'seats' | 'integrations' | 'payments';

const PAID = ['pledged', 'partly_served', 'served'];

export default function SettingsPage() {
  const [, navigate] = useLocation();
  const { data: session, isLoading } = useGetCurrentUser();
  const user = session?.user ?? null;
  const isAdmin = !!user?.isAdmin;
  const initial = (typeof window !== 'undefined' ? window.location.hash.replace('#', '') : '') as Tab;
  const [tab, setTab] = useState<Tab>(['profile', 'giving', 'seats', 'integrations', 'payments'].includes(initial) ? initial : 'profile');

  useEffect(() => {
    if (!isLoading && (!user || session?.needsOnboarding)) navigate('/auth');
  }, [isLoading, user, session?.needsOnboarding, navigate]);

  const go = (t: Tab) => {
    setTab(t);
    window.history.replaceState(null, '', `#${t}`);
  };

  if (isLoading || !user) return <div className="space-y-4 px-4 pt-8 md:px-0"><SkeletonBlock className="h-12 w-60" /><SkeletonBlock className="h-80" /></div>;

  const tabs: { id: Tab; label: string; icon: typeof UserIcon; show: boolean }[] = [
    { id: 'profile', label: 'Profile', icon: UserIcon, show: true },
    { id: 'giving', label: 'Giving & receipts', icon: Receipt, show: true },
    { id: 'seats', label: 'My seats', icon: Armchair, show: true },
    { id: 'integrations', label: 'Integrations', icon: Plug, show: isAdmin },
    { id: 'payments', label: 'Payments & webhooks', icon: Wallet, show: isAdmin },
  ];

  return (
    <div>
      <PageHeader eyebrow="Settings" title={`Salaam, ${user.firstName}`}>
        Your profile, your giving and receipts{isAdmin ? ', plus Open Seat’s payment integrations and webhooks' : ''}.
      </PageHeader>
      <div className="grid grid-cols-1 gap-5 px-4 md:grid-cols-[220px_1fr] md:px-0">
        <nav aria-label="Settings sections" className="-mx-4 flex gap-1 overflow-x-auto px-4 md:sticky md:top-20 md:mx-0 md:flex-col md:self-start md:overflow-visible md:px-0">
          {tabs.filter((t) => t.show).map((t) => (
            <button
              key={t.id}
              onClick={() => go(t.id)}
              aria-current={tab === t.id ? 'page' : undefined}
              className={cn(
                'flex shrink-0 items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-sm font-medium transition',
                tab === t.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
              )}
              data-testid={`settings-tab-${t.id}`}
            >
              <t.icon className="h-4 w-4" />{t.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0">
          {tab === 'profile' && <ProfileSection />}
          {tab === 'giving' && <GivingSection />}
          {tab === 'seats' && <SeatsSection />}
          {tab === 'integrations' && isAdmin && <IntegrationsSection />}
          {tab === 'payments' && isAdmin && <AdminPaymentsPage embedded />}
        </div>
      </div>
    </div>
  );
}

function Section({ title, description, children, action }: { title: ReactNode; description?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <Panel className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </Panel>
  );
}

/* ---------------- Profile ---------------- */

function ProfileSection() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { logout } = useAuth();
  const { data: session } = useGetCurrentUser();
  const user = session!.user!;
  const [firstName, setFirstName] = useState(user.firstName);
  const onboard = useCompleteOnboarding();

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !user.gender) return;
    onboard.mutate(
      { data: { firstName: firstName.trim(), gender: user.gender, isAdult: true } },
      {
        onSuccess: (s) => {
          qc.setQueryData(getGetCurrentUserQueryKey(), s);
          toast({ title: 'Saved', description: 'Your first name is updated.' });
        },
        onError: (e2) => toast({ title: 'Could not save', description: errorText(e2), variant: 'destructive' }),
      },
    );
  };

  const roles = [
    user.isAdmin && 'Open Seat admin',
    user.masjidAdminForIds.length > 0 && `Masjid admin (${user.masjidAdminForIds.length})`,
    user.isVouchedHost && 'Vouched host',
    'Guest',
  ].filter(Boolean) as string[];

  return (
    <div className="space-y-4">
      <Section title="Profile" description="Open Seat keeps only what it needs. No profile photos, ever.">
        <form onSubmit={save} className="space-y-4">
          <div>
            <label htmlFor="settings-fn" className={labelCls}>First name</label>
            <input id="settings-fn" className={inputCls} maxLength={60} value={firstName} onChange={(e) => setFirstName(e.target.value)} data-testid="input-settings-first-name" />
            <p className="mt-1.5 text-xs text-muted-foreground">Hosts see only your first name and party size.</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ReadOnly label="Email" value={user.email} />
            <ReadOnly
              label="Brother or Sister"
              value={user.gender === 'sister' ? 'Sister' : user.gender === 'brother' ? 'Brother' : 'Not set'}
              locked="Set once at sign-up so tables stay brothers-only or sisters-only. Ask an Open Seat admin if it was chosen by mistake."
            />
            <ReadOnly label="Age" value={user.isAdult ? '18+ confirmed' : 'Not confirmed'} />
            <ReadOnly label="Roles" value={roles.join(' · ')} />
          </div>
          <button type="submit" className={cn(btnPrimary, 'sm:w-auto')} disabled={onboard.isPending || firstName.trim() === user.firstName} data-testid="button-save-profile">
            {onboard.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Save
          </button>
        </form>
      </Section>
      <Section title="Privacy" description="How Open Seat treats your details.">
        <ul className="space-y-2 text-sm">
          <li className="flex gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />A host’s address is shown only to guests with a confirmed seat, and only for that table.</li>
          <li className="flex gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />On the map, home tables are blurred to a ~1 km area. Masjid iftars show their public address.</li>
          <li className="flex gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />Card details go straight to PayGood. Open Seat never sees or stores them.</li>
        </ul>
      </Section>
      <button onClick={logout} className={cn(btnGhost, 'w-full sm:w-auto')} data-testid="button-settings-logout"><LogOut className="h-4 w-4" />Sign out</button>
    </div>
  );
}

function ReadOnly({ label, value, locked }: { label: string; value: string; locked?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-secondary/40 p-3">
      <p className="flex items-center gap-1 text-[13px] font-semibold text-muted-foreground">{label}{locked && <Lock className="h-3 w-3" />}</p>
      <p className="mt-1 text-sm font-medium">{value}</p>
      {locked && <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{locked}</p>}
    </div>
  );
}

/* ---------------- Giving & receipts ---------------- */

type GivingEntry =
  | { kind: 'pledge'; id: string; createdAt: string; isPaid: boolean; item: PledgeItem }
  | { kind: 'night'; id: string; createdAt: string; isPaid: boolean; item: NightGift };

function GivingSection() {
  const pledges = useListMyPledges({ query: { queryKey: getListMyPledgesQueryKey() } });
  const nights = useListMyNightGifts({ query: { queryKey: getListMyNightGiftsQueryKey() } });
  const [filter, setFilter] = useState<'all' | 'paid' | 'open'>('all');

  const allEntries: GivingEntry[] = [
    ...(pledges.data ?? []).map((p): GivingEntry => ({
      kind: 'pledge',
      id: `p-${p.id}`,
      createdAt: p.createdAt,
      isPaid: PAID.includes(p.status) && p.verified !== false,
      item: p,
    })),
    ...(nights.data ?? []).map((g): GivingEntry => ({
      kind: 'night',
      id: `n-${g.id}`,
      createdAt: g.createdAt,
      isPaid: g.status === 'paid',
      item: g,
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const list = allEntries.filter((e) => (filter === 'all' ? true : filter === 'paid' ? e.isPaid : !e.isPaid));
  const paidPledges = (pledges.data ?? []).filter((p) => PAID.includes(p.status) && p.verified !== false);
  const paidNights = (nights.data ?? []).filter((g) => g.status === 'paid');

  const byCurrency: Record<string, number> = {};
  for (const p of paidPledges) byCurrency[p.currency] = (byCurrency[p.currency] ?? 0) + p.amountMinor;
  for (const g of paidNights) byCurrency[g.currency] = (byCurrency[g.currency] ?? 0) + g.amountMinor;

  const seats = paidPledges.reduce((s, p) => s + p.seats, 0);
  const nightsSponsored = paidNights.length;
  const servedSeats = paidPledges.reduce((s, p) => s + p.seatsServed, 0);
  const servedNights = paidNights.filter((g) => g.served).length;
  const sponsoredSummary =
    seats > 0 && nightsSponsored > 0
      ? `${seats} seat${seats === 1 ? '' : 's'} · ${nightsSponsored} night${nightsSponsored === 1 ? '' : 's'}`
      : nightsSponsored > 0
        ? `${nightsSponsored} night${nightsSponsored === 1 ? '' : 's'}`
        : String(seats);
  const servedSummary =
    servedSeats > 0 && servedNights > 0
      ? `${servedSeats} seat${servedSeats === 1 ? '' : 's'} · ${servedNights} night${servedNights === 1 ? '' : 's'}`
      : servedNights > 0
        ? `${servedNights} night${servedNights === 1 ? '' : 's'}`
        : String(servedSeats);

  const loading = pledges.isLoading || nights.isLoading;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Given (paid)" value={Object.entries(byCurrency).map(([c, m]) => formatMoney(m, c)).join(' · ') || formatMoney(0, 'CAD')} tone="text-accent" />
        <Stat label={nightsSponsored > 0 && seats === 0 ? 'Iftar nights sponsored' : 'Seats & nights sponsored'} value={sponsoredSummary} tone="text-primary" />
        <Stat label="Confirmed served" value={servedSummary} tone="text-foreground" />
      </div>
      <Section
        title="Giving & receipts"
        description="Every sadaqah pledge and masjid iftar night you’ve sponsored. Open one for its details or receipt."
        action={
          <div className="inline-flex rounded-full border border-border bg-secondary/70 p-0.5">
            {(['all', 'paid', 'open'] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f}
                className={cn('h-8 rounded-full px-3 text-xs font-semibold capitalize', filter === f ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}>
                {f === 'open' ? 'In progress' : f}
              </button>
            ))}
          </div>
        }
      >
        {loading ? <SkeletonBlock className="h-32" /> : list.length === 0 ? (
          <div className="rounded-2xl bg-secondary/50 p-6 text-center">
            <p className="text-sm text-muted-foreground">Nothing here yet.</p>
            <Link href="/virtual-seats" className={cn(btnPrimary, 'mx-auto mt-3 sm:w-auto')}>Set a place abroad</Link>
          </div>
        ) : (
          <ul className="-mx-2 divide-y divide-border" data-testid="settings-pledges">
            {list.map((entry) => {
              if (entry.kind === 'pledge') {
                const p = entry.item;
                return (
                  <li key={entry.id}>
                    <Link href={`/pledges/${p.id}`} className="flex items-center gap-3 rounded-2xl px-2 py-3 hover:bg-secondary/60">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-semibold">{p.partnerMasjidName}</p>
                          <PledgeStatusBadge pledge={p} />
                          {p.isTest && <TestPaymentLabel>{p.paymentProvider === 'launchgood_link' ? 'Sample' : 'Test'}</TestPaymentLabel>}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {p.seats} seat{p.seats === 1 ? '' : 's'} · iftar {p.mealDate} · {p.paidAt ? `paid ${new Date(p.paidAt).toLocaleDateString()}` : `pledged ${new Date(p.createdAt).toLocaleDateString()}`}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono-ui text-sm">{formatMoney(p.amountMinor, p.currency, true)}</p>
                        <p className="font-mono-ui text-[11px] text-muted-foreground">{p.receiptNumber ?? '—'}</p>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </Link>
                  </li>
                );
              }
              const g = entry.item;
              const statusLabel = g.served ? 'Served' : g.status === 'paid' ? 'Paid' : 'Awaiting payment';
              const statusCls =
                g.served || g.status === 'paid'
                  ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                  : 'bg-amber-500/15 text-amber-900 dark:text-amber-300';
              return (
                <li key={entry.id}>
                  <Link href={`/masjids/${g.masjidId}`} className="flex items-center gap-3 rounded-2xl px-2 py-3 hover:bg-secondary/60">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold">{g.masjidName}</p>
                        <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold', statusCls)}>
                          {statusLabel}
                        </span>
                        {g.isTest && <TestPaymentLabel>Test</TestPaymentLabel>}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {g.wholeNight ? 'Whole iftar night' : 'Share of iftar night'} · iftar {g.date} · {g.paidAt ? `paid ${new Date(g.paidAt).toLocaleDateString()}` : `started ${new Date(g.createdAt).toLocaleDateString()}`}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono-ui text-sm">{formatMoney(g.amountMinor, g.currency, true)}</p>
                      <p className="font-mono-ui text-[11px] text-muted-foreground">{g.receiptNumber ?? '—'}</p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <Panel className="p-4">
      <p className={cn('font-mono-ui text-xl leading-none md:text-2xl', tone)}>{value}</p>
      <p className="mt-1.5 text-xs text-muted-foreground">{label}</p>
    </Panel>
  );
}

/* ---------------- My seats ---------------- */

function SeatsSection() {
  const claims = useListMyClaims({ query: { queryKey: getListMyClaimsQueryKey() } });
  return (
    <Section title="My seats" description="Seats you’ve claimed at iftar tables.">
      {claims.isLoading ? <SkeletonBlock className="h-32" /> : !claims.data?.length ? (
        <div className="rounded-2xl bg-secondary/50 p-6 text-center">
          <p className="text-sm text-muted-foreground">You haven’t claimed a seat yet.</p>
          <Link href="/tables" className={cn(btnPrimary, 'mx-auto mt-3 sm:w-auto')}>Find a seat tonight</Link>
        </div>
      ) : (
        <ul className="-mx-2 divide-y divide-border">
          {claims.data.map((c) => (
            <li key={c.id}>
              <Link href={`/tables/${c.tableId}`} className="flex items-center gap-3 rounded-2xl px-2 py-3 hover:bg-secondary/60">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <TypeBadge type={c.tableType} />
                    <p className="truncate text-sm font-semibold">{c.neighbourhood}, {c.city}</p>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{c.date} · iftar {c.iftarTime} · party of {c.partySize} · vouched by {c.vouchingMasjidName}</p>
                </div>
                <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-semibold tracking-wider',
                  c.status === 'confirmed' ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground')}>
                  {c.status === 'confirmed' ? 'Seat pass' : c.status.replace('_', ' ')}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/* ---------------- Integrations (admin) ---------------- */

function IntegrationsSection() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const s = useGetAdminSettings({ query: { queryKey: getGetAdminSettingsQueryKey() } });
  const seed = useSeedDemoData();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);

  if (s.isLoading) return <SkeletonBlock className="h-96" />;
  if (!s.data) return <Panel className="text-sm">{errorText(s.error)}</Panel>;
  const d = s.data;
  const pg = d.paygood;
  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => toast({ title: 'Copied' }));

  const register = async () => {
    setBusy(true);
    try {
      const r = await registerPaygoodWebhook({ url: url.trim() || undefined });
      toast({ title: 'PayGood webhook', description: r.message ?? 'Registered.' });
    } catch (e) {
      toast({ title: 'Could not register', description: errorText(e), variant: 'destructive' });
    } finally {
      setBusy(false);
      qc.invalidateQueries({ queryKey: getGetAdminSettingsQueryKey() });
    }
  };

  return (
    <div className="space-y-4">
      <Section
        title="PayGood"
        description="Card checkout for virtual seats. Keys live in Replit Secrets (or .env.local), never in the database."
        action={<ModeBadge mode={pg.mode} />}
      >
        <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          <Row ok={pg.apiKeySet} label="API key" value={pg.apiKeySet ? 'Set (hidden)' : 'Missing: PAYGOOD_API_KEY'} />
          <Row ok={pg.merchantIdSet} label="Merchant id" value={pg.merchantIdHint ?? 'Missing: PAYGOOD_MERCHANT_ID'} mono />
          <Row ok label="API" value={pg.apiBase} mono />
          <Row ok label="Currencies" value={pg.currencies.join(', ')} />
          <Row ok={pg.webhookRegistered} label="Webhook endpoint" value={pg.webhookRegistered ? `Registered${pg.webhookRegisteredAt ? ` ${new Date(pg.webhookRegisteredAt).toLocaleString()}` : ''}` : 'Not registered yet'} />
          <Row ok={pg.webhookSecretSet} label="Signing secret" value={pg.webhookSecretSet ? 'Stored (hidden)' : 'Saved when you register'} />
        </div>
        <div className="rounded-2xl border border-border bg-secondary/40 p-4">
          <p className="flex items-center gap-1.5 text-sm font-semibold"><Webhook className="h-4 w-4" />Webhook</p>
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-xl bg-card px-3 py-2 font-mono-ui text-xs">{pg.webhookUrl}</code>
            <button onClick={() => copy(pg.webhookUrl)} className={cn(btnGhost, 'h-9 px-3')} aria-label="Copy webhook URL"><Copy className="h-3.5 w-3.5" /></button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Events: {pg.webhookEvents.join(', ')}. Each delivery is checked with HMAC-SHA256 and recorded in Payments &amp; webhooks.
            {pg.webhookUrl.startsWith('http://') && ' PayGood can only reach a public https URL, like the deployed Replit app. Until then, pending payments are checked every 90 seconds instead.'}
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input className={cn(inputCls, 'h-10 flex-1 font-mono-ui text-xs')} placeholder="https://your-app.replit.app/api/webhooks/paygood" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Webhook URL to register" />
            <button onClick={register} disabled={busy} className={cn(btnPrimary, 'h-10 sm:w-auto')} data-testid="button-settings-register-webhook">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}Register with PayGood
            </button>
          </div>
          {pg.lastEventAt && <p className="mt-2 text-[11px] text-muted-foreground">Last PayGood event: {new Date(pg.lastEventAt).toLocaleString()}</p>}
        </div>
      </Section>

      <Section
        title={<LaunchGoodLogo className="h-5" />}
        description="Live campaigns and public supporter lists. LaunchGood has no webhooks, so gifts are matched by checking supporter lists every 90 seconds."
        action={<span className={cn('rounded-full px-2.5 py-0.5 text-[13px] font-semibold tracking-wider', d.launchgood.configured ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>{d.launchgood.configured ? 'Live API' : 'Sample data'}</span>}
      >
        <Row ok={d.launchgood.configured} label="Client credentials" value={d.launchgood.configured ? 'Set (hidden)' : 'Missing: LAUNCHGOOD_CLIENT_ID / SECRET'} />
        <div>
          <p className="mb-2 text-[13px] font-semibold text-muted-foreground">Partner campaigns</p>
          <ul className="space-y-2">
            {d.launchgood.partners.map((p) => (
              <li key={p.id} className="flex items-center gap-3 rounded-2xl border border-border p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{p.name} <span className="font-normal text-muted-foreground">· {p.city}</span></p>
                  <p className="truncate font-mono-ui text-[11px] text-muted-foreground">{p.campaignId}</p>
                </div>
                {p.live ? <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[12px] font-semibold tracking-wider text-primary">Live</span> : <TestPaymentLabel>Sample</TestPaymentLabel>}
                <a href={p.campaignUrl} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-foreground" aria-label={`Open ${p.name} on LaunchGood`}><ExternalLink className="h-4 w-4" /></a>
              </li>
            ))}
          </ul>
          <Link href="/virtual-seats" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary">Link a live LaunchGood campaign <ChevronRight className="h-3.5 w-3.5" /></Link>
        </div>
        {d.launchgood.lastCheckedAt && <p className="text-[11px] text-muted-foreground">Last supporter check: {new Date(d.launchgood.lastCheckedAt).toLocaleString()}</p>}
      </Section>

      <Section title="Maps & directory" description="Free, keyless services, cached in the database.">
        <Row ok icon={<MapPinned className="h-4 w-4 text-primary" />} label="Map tiles" value="OpenFreeMap (OpenStreetMap data)" />
        <Row ok icon={<MapPinned className="h-4 w-4 text-primary" />} label="Masjid directory & search" value={`OpenStreetMap Overpass + Nominatim · ${d.openstreetmap.cachedLookups} cached lookups`} />
        <p className="text-[11px] text-muted-foreground">{d.openstreetmap.attribution}</p>
      </Section>

      <Section title="Demo" description="For judges and testing.">
        <Row ok={d.demoLogin} label="One-tap demo accounts" value={d.demoLogin ? 'On (set DEMO_LOGIN=off to hide them)' : 'Off'} />
        <Row ok label="Demo world data" value={`${d.environment.demoMasjids} demo masjids · ${d.environment.demoTablesTonight} tables around tonight`} />
        <button className={cn(btnGhost, 'w-full sm:w-auto')} disabled={seed.isPending}
          onClick={() => seed.mutate(undefined, { onSuccess: (r) => { qc.invalidateQueries(); toast({ title: 'Demo data refreshed', description: `${r.masjidsCreated} masjids, ${r.tablesCreated} tables.` }); } })}>
          {seed.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />}Refresh demo data for tonight
        </button>
      </Section>
    </div>
  );
}

function ModeBadge({ mode }: { mode: string }) {
  const live = mode === 'paygood_live';
  return (
    <span className={cn('rounded-full px-2.5 py-0.5 text-[13px] font-semibold tracking-wider', live ? 'bg-primary text-primary-foreground' : 'bg-accent/25')}>
      {mode.replace('paygood_', '').replace('_', ' ')}
    </span>
  );
}

function Row({ ok, label, value, mono, icon }: { ok: boolean; label: string; value: string; mono?: boolean; icon?: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 py-1">
      {icon ?? (ok ? <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />)}
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-muted-foreground">{label}</p>
        <p className={cn('truncate text-sm', mono && 'font-mono-ui text-xs leading-5', !ok && 'text-muted-foreground')}>{value}</p>
      </div>
    </div>
  );
}
