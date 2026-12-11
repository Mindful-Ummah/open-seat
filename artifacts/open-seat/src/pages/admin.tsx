import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { Database, BadgeCheck, Flag, Receipt, ChevronRight, Landmark, Plug, Plus, Search, X, Settings2, UserCheck } from 'lucide-react';
import { PlaceSuggest } from '@/components/place-suggest';
import { LaunchGoodLogo } from '@/components/launchgood-logo';
import {
  useGetCurrentUser, useListMasjids, getListMasjidsQueryKey, useCreateMasjid, useVerifyMasjid,
  useSeedDemoData, useGetIntegrationsStatus, getGetIntegrationsStatusQueryKey,
  useListReports, getListReportsQueryKey, useResolveReport, useListHostRequests, getListHostRequestsQueryKey, decideHostRequest,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, btnPrimary, btnGhost, inputCls, labelCls, errorText } from '@/components/shell';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

export default function AdminPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: session, isLoading } = useGetCurrentUser();
  const isAdmin = !!session?.user?.isAdmin;
  const masjids = useListMasjids({ query: { enabled: isAdmin, queryKey: getListMasjidsQueryKey() } });
  const integrations = useGetIntegrationsStatus({ query: { enabled: isAdmin, queryKey: getGetIntegrationsStatusQueryKey() } });
  const reports = useListReports({ query: { enabled: isAdmin, queryKey: getListReportsQueryKey() } });
  const resolveReport = useResolveReport();
  const hostReqs = useListHostRequests({ query: { enabled: isAdmin, queryKey: getListHostRequestsQueryKey() } });
  const pendingHosts = (hostReqs.data ?? []).filter((h) => h.status === 'pending').length;
  const create = useCreateMasjid();
  const verify = useVerifyMasjid();
  const seed = useSeedDemoData();
  const [f, setF] = useState({ name: '', city: '', country: '', address: '', publicContact: '' });
  const [err, setErr] = useState('');
  type Tab = 'masjids' | 'hosts' | 'reports' | 'integrations' | 'demo';
  const hash = (typeof window !== 'undefined' ? window.location.hash.replace('#', '') : '') as Tab;
  const [tab, setTab] = useState<Tab>(['masjids', 'hosts', 'reports', 'integrations', 'demo'].includes(hash) ? hash : 'masjids');
  const go = (t: Tab) => { setTab(t); window.history.replaceState(null, '', `#${t}`); };
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'all' | 'verified' | 'unverified'>('all');

  const all = masjids.data ?? [];
  const verifiedCount = all.filter((m) => m.verified).length;
  const openReports = (reports.data ?? []).filter((r) => r.status === 'open').length;
  const liveModules = (integrations.data?.modules ?? []).filter((m) => m.configured).length;
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all
      .filter((m) => (show === 'all' ? true : show === 'verified' ? m.verified : !m.verified))
      .filter((m) => !needle || `${m.name} ${m.city} ${m.country}`.toLowerCase().includes(needle))
      .sort((a, b) => Number(a.verified) - Number(b.verified) || a.country.localeCompare(b.country) || a.city.localeCompare(b.city));
  }, [all, q, show]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <div className="p-4"><SkeletonBlock className="h-40" /></div>;
  if (!isAdmin) return (
    <div><PageHeader eyebrow="Admin" title="Open Seat admin" />
      <div className="px-4"><Panel className="text-center text-sm text-muted-foreground">Admins only.<Link href="/auth" className={btnPrimary + ' mt-4'} data-testid="link-signin">Sign in</Link></Panel></div></div>
  );

  const tabs: { id: Tab; label: string; icon: typeof Landmark; count?: number; alert?: boolean }[] = [
    { id: 'masjids', label: 'Masjids', icon: Landmark, count: all.length },
    { id: 'hosts', label: 'Host requests', icon: UserCheck, count: pendingHosts, alert: pendingHosts > 0 },
    { id: 'reports', label: 'Safety reports', icon: Flag, count: openReports, alert: openReports > 0 },
    { id: 'integrations', label: 'Integrations', icon: Plug },
    { id: 'demo', label: 'Demo data', icon: Database },
  ];
  const stat = 'rounded-2xl border border-card-border bg-card p-4 text-left transition hover:border-accent/60';

  return (
    <div>
      <PageHeader eyebrow="Open Seat admin" title="Admin">
        Verify the masjids that vouch for hosts, answer safety reports, and check the services behind the app.
      </PageHeader>

      <div className="space-y-5 px-4 md:px-0">
        {/* At a glance: each tile opens its section */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <button className={stat} onClick={() => go('masjids')} data-testid="stat-masjids">
            <p className="font-mono-ui text-2xl text-primary">{verifiedCount}<span className="text-sm text-muted-foreground">/{all.length}</span></p>
            <p className="text-xs text-muted-foreground">masjids verified</p>
          </button>
          <button className={cn(stat, openReports > 0 && 'border-destructive/40 bg-destructive/5')} onClick={() => go('reports')} data-testid="stat-reports">
            <p className={cn('font-mono-ui text-2xl', openReports > 0 ? 'text-destructive' : 'text-primary')}>{openReports}</p>
            <p className="text-xs text-muted-foreground">open safety report{openReports === 1 ? '' : 's'}</p>
          </button>
          <button className={stat} onClick={() => go('integrations')} data-testid="stat-integrations">
            <p className="font-mono-ui text-2xl text-primary">{liveModules}<span className="text-sm text-muted-foreground">/{integrations.data?.modules.length ?? 0}</span></p>
            <p className="text-xs text-muted-foreground">services connected</p>
          </button>
          <Link href="/admin/payments" className={cn(stat, 'flex items-center gap-3 border-accent/50 bg-accent/5')} data-testid="link-admin-payments">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground"><Receipt className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Payments & receipts</span><span className="block truncate text-xs text-muted-foreground">Pledges and webhooks</span></span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </Link>
        </div>

        {/* Sections */}
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:px-0" role="tablist" aria-label="Admin sections">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => go(t.id)} data-testid={`tab-admin-${t.id}`}
              className={cn('inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition', tab === t.id ? 'bg-primary text-primary-foreground' : 'bg-secondary/70 text-muted-foreground hover:text-foreground')}>
              <t.icon className="h-4 w-4" />{t.label}
              {t.count !== undefined && (t.count > 0 || t.id === 'masjids') && (
                <span className={cn('rounded-full px-1.5 text-[11px]', t.alert ? 'bg-destructive text-white' : tab === t.id ? 'bg-white/20' : 'bg-background')}>{t.count}</span>
              )}
            </button>
          ))}
        </div>

        {tab === 'masjids' && (
          <div className="space-y-4" role="tabpanel">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, city or country" aria-label="Search masjids" className={cn(inputCls, 'h-11 pl-9')} data-testid="input-masjid-search" />
              </div>
              <div className="flex rounded-full bg-secondary/70 p-1">
                {(['all', 'verified', 'unverified'] as const).map((k) => (
                  <button key={k} onClick={() => setShow(k)} aria-pressed={show === k} data-testid={`filter-masjids-${k}`}
                    className={cn('rounded-full px-3 py-1.5 text-xs font-semibold capitalize', show === k ? 'bg-card shadow-sm' : 'text-muted-foreground')}>
                    {k}{k === 'unverified' && all.length - verifiedCount > 0 ? ` · ${all.length - verifiedCount}` : ''}
                  </button>
                ))}
              </div>
              <button onClick={() => setAdding((v) => !v)} className={cn(adding ? btnGhost : btnPrimary, 'h-11 w-auto px-4')} data-testid="button-add-masjid">
                {adding ? <><X className="h-4 w-4" />Close</> : <><Plus className="h-4 w-4" />Add a masjid</>}
              </button>
            </div>

            {adding && (
              <Panel className="lantern-glow">
                <h2 className="font-display text-xl">Add a verified masjid</h2>
                <p className="mt-0.5 text-sm text-muted-foreground">A verified masjid can hand out invite codes, which is how a household becomes a vouched host.</p>
                <form className="mt-4 space-y-3" onSubmit={(e) => {
                  e.preventDefault(); setErr('');
                  create.mutate({ data: { ...f, verified: true } }, {
                    onSuccess: () => { qc.invalidateQueries({ queryKey: getListMasjidsQueryKey() }); setF({ name: '', city: '', country: '', address: '', publicContact: '' }); setAdding(false); toast({ title: 'Masjid added' }); },
                    onError: (e2) => setErr(errorText(e2)),
                  });
                }}>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2"><label className={labelCls}>Name</label><input required minLength={2} className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="input-masjid-name" /></div>
                    <div>
                      <label className={labelCls}>City</label>
                      <PlaceSuggest
                        required
                        value={f.city}
                        onChange={(text) => setF({ ...f, city: text })}
                        onPick={(p) => setF({ ...f, city: p.name, country: p.context.split(', ').slice(-1)[0] || f.country })}
                        inputClassName={inputCls}
                        placeholder="Start typing a city"
                        testId="input-masjid-city"
                      />
                    </div>
                    <div><label className={labelCls}>Country</label><input required minLength={2} className={inputCls} value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} data-testid="input-masjid-country" /></div>
                    <div><label className={labelCls}>Address</label><input required minLength={2} className={inputCls} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} data-testid="input-masjid-address" /></div>
                    <div><label className={labelCls}>Public contact</label><input required minLength={2} className={inputCls} value={f.publicContact} onChange={(e) => setF({ ...f, publicContact: e.target.value })} placeholder="Office phone or email" data-testid="input-masjid-publicContact" /></div>
                  </div>
                  {err && <p className="text-sm text-destructive">{err}</p>}
                  <button className={cn(btnPrimary, 'sm:w-auto sm:px-8')} disabled={create.isPending} data-testid="button-create-masjid">{create.isPending ? 'Saving...' : 'Create verified masjid'}</button>
                </form>
              </Panel>
            )}

            {masjids.isLoading ? <SkeletonBlock className="h-32" /> : !all.length ? (
              <Panel className="text-sm text-muted-foreground">No masjids yet. Add one, or load the demo data from the Demo data tab.</Panel>
            ) : !visible.length ? (
              <Panel className="text-sm text-muted-foreground">No masjid matches that search.</Panel>
            ) : (
              <>
                <p className="text-xs text-muted-foreground" aria-live="polite">Showing {visible.length} of {all.length}{show === 'all' && !q ? ' · unverified first' : ''}</p>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3" data-testid="list-masjids">
                  {visible.map((m) => (
                    <div key={m.id} className="flex items-center gap-3 rounded-2xl border border-card-border bg-card px-4 py-3" data-testid={`row-masjid-${m.id}`}>
                      <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl', m.verified ? 'bg-accent/15 text-accent' : 'bg-muted text-muted-foreground')}>
                        {m.verified ? <BadgeCheck className="h-4 w-4" /> : <Landmark className="h-4 w-4" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold" title={m.name}>{m.name}</p>
                        <p className="truncate text-xs text-muted-foreground">{m.city}, {m.country}</p>
                      </div>
                      <button disabled={verify.isPending} onClick={() => verify.mutate({ id: m.id, data: { verified: !m.verified } }, { onSuccess: () => qc.invalidateQueries({ queryKey: getListMasjidsQueryKey() }) })}
                        className={cn('h-8 shrink-0 rounded-full border px-3 text-xs font-semibold', m.verified ? 'border-border text-muted-foreground hover:text-foreground' : 'border-primary bg-primary text-primary-foreground')} data-testid={`button-verify-${m.id}`}>{m.verified ? 'Unverify' : 'Verify'}</button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'hosts' && (
          <div className="space-y-3" role="tabpanel" data-testid="panel-host-requests">
            <Panel className="bg-secondary/50">
              <p className="text-[15px] text-muted-foreground">People with no masjid nearby ask the Open Seat team to vouch for them. Approving gives them a single-use code under “Open Seat · their city”, and guests see their table as vouched for by the Open Seat team.</p>
            </Panel>
            {hostReqs.isLoading ? <SkeletonBlock className="h-24" /> : !hostReqs.data?.length ? (
              <Panel className="text-sm text-muted-foreground">No requests yet.</Panel>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {hostReqs.data.map((h) => (
                  <Panel key={h.id} className="space-y-3" data-testid={`card-host-request-${h.id}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-display text-[1.2rem]">{h.firstName}{h.gender ? <span className="ml-2 text-[13px] font-medium text-muted-foreground">{h.gender === 'sister' ? 'Sister' : 'Brother'}</span> : null}</p>
                        <p className="truncate text-[13px] text-muted-foreground">{h.placeName}, {h.city}, {h.country} · {h.email}</p>
                      </div>
                      <span className={cn('shrink-0 rounded-md px-2 py-0.5 text-[12px] font-semibold', h.status === 'pending' ? 'bg-[hsl(40_70%_91%)] text-[hsl(30_60%_28%)]' : h.status === 'approved' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
                        {h.status === 'pending' ? 'Waiting' : h.status === 'approved' ? (h.codeUsed ? 'Hosting' : 'Approved') : 'Declined'}
                      </span>
                    </div>
                    <p className="rounded-xl bg-secondary/60 p-3 text-[14px] leading-relaxed">{h.connection}</p>
                    {h.nearestMasjid && <p className="text-[13px] text-muted-foreground">Nearest masjid: {h.nearestMasjid}</p>}
                    {h.status === 'approved' && h.code && <p className="text-[13px] text-muted-foreground">Code <span className="font-mono-ui text-foreground">{h.code}</span>{h.codeUsed ? ' · used' : ''}</p>}
                    {h.status === 'pending' && (
                      <form className="space-y-2" onSubmit={async (e) => {
                        e.preventDefault();
                        const form = e.currentTarget;
                        const decision = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'decline' ? 'decline' : 'approve';
                        const note = (form.elements.namedItem('note') as HTMLInputElement).value.trim();
                        try {
                          await decideHostRequest(h.id, decision, { note: note || null });
                          toast({ title: decision === 'approve' ? `${h.firstName} approved` : 'Request declined', description: decision === 'approve' ? 'Their single-use code is on their Host page.' : undefined });
                        } catch (err2) { toast({ title: 'That didn’t work', description: errorText(err2), variant: 'destructive' }); }
                        qc.invalidateQueries({ queryKey: getListHostRequestsQueryKey() });
                        qc.invalidateQueries({ queryKey: getListMasjidsQueryKey() });
                      }}>
                        <input name="note" maxLength={300} placeholder="Note to them (optional)" aria-label="Note to them" className={cn(inputCls, 'h-11 text-sm')} />
                        <div className="flex gap-2">
                          <button value="approve" className={cn(btnPrimary, 'h-11')} data-testid={`button-approve-${h.id}`}>Approve and issue code</button>
                          <button value="decline" className={btnGhost} data-testid={`button-decline-${h.id}`}>Decline</button>
                        </div>
                      </form>
                    )}
                  </Panel>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'reports' && (
          <Panel className="max-w-3xl space-y-3">
            <h2 className="font-display text-xl">Safety reports</h2>
            {reports.isLoading ? <SkeletonBlock className="h-20" /> : !reports.data?.length ? (
              <p className="text-sm text-muted-foreground">No safety reports. When a guest reports a table, it appears here with the option to hide that table.</p>
            ) : (
              <ul className="divide-y divide-border" data-testid="list-admin-reports">
                {reports.data.map((r) => (
                  <li key={r.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0" data-testid={`row-report-${r.id}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold">{r.reason}</p>
                        <p className="text-xs text-muted-foreground">
                          {r.tableNeighbourhood ?? 'Table'}{r.tableType ? ` (${r.tableType})` : ''} · reported by {r.reporterFirstName ?? 'Member'}
                        </p>
                      </div>
                      <span className={cn('rounded-full px-2 py-0.5 text-[12px] font-semibold', r.status === 'open' ? 'bg-destructive/15 text-destructive' : 'bg-muted text-muted-foreground')}>{r.status}</span>
                    </div>
                    {r.note && <p className="text-sm text-foreground">{r.note}</p>}
                    {r.status === 'open' && (
                      <div className="flex gap-2 pt-1">
                        <button type="button" disabled={resolveReport.isPending}
                          onClick={() => resolveReport.mutate({ id: r.id, data: { hideTable: false } }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getListReportsQueryKey() }); toast({ title: 'Report resolved' }); } })}
                          className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-secondary" data-testid={`button-resolve-${r.id}`}>
                          Resolve
                        </button>
                        <button type="button" disabled={resolveReport.isPending}
                          onClick={() => resolveReport.mutate({ id: r.id, data: { hideTable: true } }, { onSuccess: () => { qc.invalidateQueries(); toast({ title: 'Report resolved & table hidden' }); } })}
                          className="rounded-lg border border-destructive/40 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/5" data-testid={`button-resolve-hide-${r.id}`}>
                          Resolve & hide table
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}

        {tab === 'integrations' && (
          <div className="space-y-3" role="tabpanel">
            {integrations.isLoading ? <SkeletonBlock className="h-24" /> : integrations.data ? (
              <>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {integrations.data.modules.map((m) => (
                    <Panel key={m.name} className="flex items-start justify-between gap-3 p-4" data-testid={`row-module-${m.name}`}>
                      <div className="min-w-0">
                        {m.name === 'launchgood' ? <LaunchGoodLogo className="h-4" /> : <p className="text-sm font-semibold">{m.name === 'paygood' ? 'PayGood' : m.name === 'qaf' ? 'Qaf' : m.name === 'quran' ? 'Quran' : m.name}</p>}
                        <p className="mt-1 text-xs text-muted-foreground">{m.description}</p>
                      </div>
                      <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-semibold tracking-wider', m.mode === 'live' ? 'bg-primary text-primary-foreground' : m.mode === 'sandbox' ? 'bg-accent/25 text-foreground' : 'bg-muted text-muted-foreground')}>
                        {m.mode === 'mock' ? 'Sample data' : m.mode}{m.configured ? '' : ' · no key'}
                      </span>
                    </Panel>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>Giving mode: <span className="font-mono-ui text-foreground">{integrations.data.donationMode}</span></span>
                  <Link href="/settings#integrations" className="inline-flex items-center gap-1.5 font-semibold text-primary" data-testid="link-admin-settings"><Settings2 className="h-3.5 w-3.5" />Keys, webhook and details in Settings</Link>
                </div>
              </>
            ) : <Panel><p className="text-sm">{errorText(integrations.error)}</p></Panel>}
          </div>
        )}

        {tab === 'demo' && (
          <Panel className="max-w-xl space-y-3">
            <h2 className="font-display text-xl">Demo data</h2>
            <p className="text-sm text-muted-foreground">Adds sample masjids, hosts and tonight’s tables in 45 cities, all flagged as demo data. Safe to run again: it only adds what is missing and never touches real entries.</p>
            <button className={btnGhost + ' w-full sm:w-auto sm:px-6'} disabled={seed.isPending} data-testid="button-seed"
              onClick={() => seed.mutate(undefined, { onSuccess: (r) => { qc.invalidateQueries(); toast({ title: 'Demo data loaded', description: `${r.masjidsCreated} masjids, ${r.tablesCreated} tables. ${r.message}` }); }, onError: (e) => toast({ title: 'Seed failed', description: errorText(e), variant: 'destructive' }) })}>
              <Database className="h-4 w-4" />{seed.isPending ? 'Loading...' : 'Load demo data'}
            </button>
          </Panel>
        )}
      </div>
    </div>
  );
}
