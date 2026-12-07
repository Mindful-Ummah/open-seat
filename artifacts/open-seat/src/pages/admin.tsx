import { useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { Database, BadgeCheck, Flag } from 'lucide-react';
import {
  useGetCurrentUser, useListMasjids, getListMasjidsQueryKey, useCreateMasjid, useVerifyMasjid,
  useSeedDemoData, useGetIntegrationsStatus, getGetIntegrationsStatusQueryKey,
  useListReports, getListReportsQueryKey, useResolveReport,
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
  const create = useCreateMasjid();
  const verify = useVerifyMasjid();
  const seed = useSeedDemoData();
  const [f, setF] = useState({ name: '', city: '', country: '', address: '', publicContact: '' });
  const [err, setErr] = useState('');

  if (isLoading) return <div className="p-4"><SkeletonBlock className="h-40" /></div>;
  if (!isAdmin) return (
    <div><PageHeader eyebrow="Admin" title="Open Seat admin" />
      <div className="px-4"><Panel className="text-center text-sm text-muted-foreground">Admins only.<Link href="/auth" className={btnPrimary + ' mt-4'} data-testid="link-signin">Sign in</Link></Panel></div></div>
  );

  return (
    <div>
      <PageHeader eyebrow="Open Seat admin" title="Masjids & modules" />
      <div className="grid grid-cols-1 gap-4 px-4 md:px-0 lg:grid-cols-12 lg:gap-6">
        <div className="space-y-4 lg:col-span-5">
          <button className={btnGhost + ' w-full'} disabled={seed.isPending} data-testid="button-seed"
            onClick={() => seed.mutate(undefined, { onSuccess: (r) => { qc.invalidateQueries(); toast({ title: 'Demo data loaded', description: `${r.masjidsCreated} masjids, ${r.tablesCreated} tables. ${r.message}` }); }, onError: (e) => toast({ title: 'Seed failed', description: errorText(e), variant: 'destructive' }) })}>
            <Database className="h-4 w-4" />{seed.isPending ? 'Loading...' : 'Load Demo Data'}
          </button>

          <Panel>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">Builder APIs</p>
            {integrations.isLoading ? <SkeletonBlock className="mt-3 h-24" /> : integrations.data ? (
              <div className="mt-3 space-y-2.5">
                <p className="text-xs text-muted-foreground">Donation mode: {integrations.data.donationMode}</p>
                {integrations.data.modules.map((m) => (
                  <div key={m.name} className="flex items-start justify-between gap-3" data-testid={`row-module-${m.name}`}>
                    <div><p className="text-sm font-semibold capitalize">{m.name}</p><p className="text-xs text-muted-foreground">{m.description}</p></div>
                    <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider', m.mode === 'live' ? 'bg-primary text-primary-foreground' : m.mode === 'sandbox' ? 'bg-accent/25 text-foreground' : 'bg-muted text-muted-foreground')}>{m.mode}{m.configured ? '' : ' · unset'}</span>
                  </div>
                ))}
              </div>
            ) : <p className="mt-2 text-sm">{errorText(integrations.error)}</p>}
          </Panel>

          <Panel className="space-y-3">
            <div className="flex items-center gap-2 text-accent">
              <Flag className="h-4 w-4" />
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em]">Safety reports</p>
            </div>
            {reports.isLoading ? <SkeletonBlock className="h-20" /> : !reports.data?.length ? (
              <p className="text-xs text-muted-foreground">No safety reports.</p>
            ) : (
              <ul className="divide-y divide-border" data-testid="list-admin-reports">
                {reports.data.map((r) => (
                  <li key={r.id} className="space-y-1.5 py-2.5 first:pt-0 last:pb-0" data-testid={`row-report-${r.id}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold">{r.reason}</p>
                        <p className="text-xs text-muted-foreground">
                          {r.tableNeighbourhood ?? 'Table'}{r.tableType ? ` (${r.tableType})` : ''} · reported by {r.reporterFirstName ?? 'Member'}
                        </p>
                      </div>
                      <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase', r.status === 'open' ? 'bg-destructive/15 text-destructive' : 'bg-muted text-muted-foreground')}>{r.status}</span>
                    </div>
                    {r.note && <p className="text-xs text-foreground">{r.note}</p>}
                    {r.status === 'open' && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          disabled={resolveReport.isPending}
                          onClick={() => resolveReport.mutate({ id: r.id, data: { hideTable: false } }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getListReportsQueryKey() }); toast({ title: 'Report resolved' }); } })}
                          className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-secondary"
                          data-testid={`button-resolve-${r.id}`}
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          disabled={resolveReport.isPending}
                          onClick={() => resolveReport.mutate({ id: r.id, data: { hideTable: true } }, { onSuccess: () => { qc.invalidateQueries(); toast({ title: 'Report resolved & table hidden' }); } })}
                          className="rounded-lg border border-destructive/40 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/5"
                          data-testid={`button-resolve-hide-${r.id}`}
                        >
                          Resolve & hide table
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="space-y-4 lg:col-span-7">
          <Panel>
            <h2 className="font-display text-xl">Add & verify a masjid</h2>
            <form className="mt-3 space-y-3" onSubmit={(e) => {
              e.preventDefault(); setErr('');
              create.mutate({ data: { ...f, verified: true } }, {
                onSuccess: () => { qc.invalidateQueries({ queryKey: getListMasjidsQueryKey() }); setF({ name: '', city: '', country: '', address: '', publicContact: '' }); toast({ title: 'Masjid added' }); },
                onError: (e2) => setErr(errorText(e2)),
              });
            }}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {([['name', 'Name'], ['city', 'City'], ['country', 'Country'], ['address', 'Address'], ['publicContact', 'Public contact']] as const).map(([k, l]) => (
                  <div key={k} className={k === 'publicContact' ? 'sm:col-span-2' : undefined}><label className={labelCls}>{l}</label><input required minLength={2} className={inputCls} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-testid={`input-masjid-${k}`} /></div>
                ))}
              </div>
              {err && <p className="text-sm text-destructive">{err}</p>}
              <button className={btnPrimary} disabled={create.isPending} data-testid="button-create-masjid">{create.isPending ? 'Saving...' : 'Create verified masjid'}</button>
            </form>
          </Panel>

          <h2 className="font-display pt-1 text-xl">All masjids</h2>
          {masjids.isLoading ? <SkeletonBlock className="h-32" /> : !masjids.data?.length ? <Panel className="text-sm text-muted-foreground">No masjids yet. Load demo data or add one above.</Panel> : (
            <Panel className="divide-y divide-border p-0">
              {masjids.data.map((m) => (
                <div key={m.id} className="flex items-center gap-3 px-4 py-3" data-testid={`row-masjid-${m.id}`}>
                  <div className="min-w-0 flex-1"><p className="flex items-center gap-1.5 text-sm font-semibold">{m.name}{m.verified && <BadgeCheck className="h-4 w-4 text-accent" />}</p><p className="truncate text-xs text-muted-foreground">{m.city}, {m.country}</p></div>
                  <button disabled={verify.isPending} onClick={() => verify.mutate({ id: m.id, data: { verified: !m.verified } }, { onSuccess: () => qc.invalidateQueries({ queryKey: getListMasjidsQueryKey() }) })}
                    className={cn('h-9 rounded-full border px-3 text-xs font-semibold', m.verified ? 'border-border' : 'border-primary bg-primary text-primary-foreground')} data-testid={`button-verify-${m.id}`}>{m.verified ? 'Unverify' : 'Verify'}</button>
                </div>
              ))}
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
