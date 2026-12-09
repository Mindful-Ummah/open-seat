import { useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, Check, Plus, Flag } from 'lucide-react';
import {
  useGetCurrentUser, useListMasjids, getListMasjidsQueryKey, useListInviteCodes, getListInviteCodesQueryKey,
  useCreateInviteCode, useRevokeInviteCode, useListReports, getListReportsQueryKey, useResolveReport, type Masjid,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, btnPrimary, btnGhost, errorText } from '@/components/shell';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

export default function MasjidAdminPage() {
  const { data: session, isLoading } = useGetCurrentUser();
  const user = session?.user ?? null;
  const allowed = !!user && (user.isAdmin || user.masjidAdminForIds.length > 0);
  const masjids = useListMasjids({ query: { enabled: allowed, queryKey: getListMasjidsQueryKey() } });
  const mine = (masjids.data ?? []).filter((m) => user?.isAdmin || user?.masjidAdminForIds.includes(m.id));
  const [selected, setSelected] = useState<string | null>(null);
  const current = mine.find((m) => m.id === selected) ?? mine[0];

  if (isLoading) return <div className="p-4"><SkeletonBlock className="h-40" /></div>;
  if (!allowed) return (
    <div><PageHeader eyebrow="Masjid" title="Masjid console" />
      <div className="px-4"><Panel className="text-center text-sm text-muted-foreground">This console is for masjid admins.<Link href="/auth" className={btnPrimary + ' mt-4'} data-testid="link-signin">Sign in</Link></Panel></div></div>
  );

  return (
    <div>
      <PageHeader eyebrow="Masjid console" title="Invite codes">Each code vouches for exactly one host.</PageHeader>
      <div className="space-y-4 px-4 md:px-0">
        {masjids.isLoading ? <SkeletonBlock className="h-24" /> : masjids.isError ? (
          <Panel><p className="text-sm">{errorText(masjids.error)}</p><button className={btnGhost + ' mt-3'} onClick={() => masjids.refetch()} data-testid="button-retry">Try again</button></Panel>
        ) : mine.length === 0 ? <Panel className="text-sm text-muted-foreground">No masjids linked to your account yet.</Panel> : (
          <>
            {mine.length > 1 && (
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">{mine.map((m) => (
                <button key={m.id} onClick={() => setSelected(m.id)} className={cn('h-10 shrink-0 rounded-full border px-4 text-sm', current?.id === m.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card')} data-testid={`button-masjid-${m.id}`}>{m.name}</button>
              ))}</div>
            )}
            {current && <Codes masjid={current} />}
            <MasjidReports />
          </>
        )}
      </div>
    </div>
  );
}

function Codes({ masjid }: { masjid: Masjid }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const codes = useListInviteCodes(masjid.id, { query: { enabled: !!masjid.id, queryKey: getListInviteCodesQueryKey(masjid.id) } });
  const create = useCreateInviteCode();
  const revoke = useRevokeInviteCode();
  const [copied, setCopied] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: getListInviteCodesQueryKey(masjid.id) });
  const copy = (c: string) => { navigator.clipboard?.writeText(c); setCopied(c); setTimeout(() => setCopied(null), 1500); };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
      <div className="lg:col-span-5">
        <Panel className="dusk-sky border-0 text-[hsl(40_50%_95%)]">
          <p className="font-display text-xl">{masjid.name}</p>
          <p className="text-xs opacity-75">{masjid.city}, {masjid.country}{masjid.verified ? ' · Verified' : ' · Awaiting verification'}</p>
          <button className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent font-semibold text-accent-foreground disabled:opacity-50" disabled={create.isPending}
            onClick={() => create.mutate({ id: masjid.id }, { onSuccess: (c) => { refresh(); copy(c.code); toast({ title: 'New code ready', description: `${c.code} copied.` }); }, onError: (e) => toast({ title: 'Could not create code', description: errorText(e), variant: 'destructive' }) })}
            data-testid="button-generate-code"><Plus className="h-4 w-4" />{create.isPending ? 'Generating...' : 'Generate invite code'}</button>
        </Panel>
        <Panel className="mt-4">
          <p className="text-[13px] font-semibold text-accent">Ramadan calendar</p>
          <p className="font-display mt-1 text-xl">Ask the community to sponsor your iftars</p>
          <p className="mt-1 text-sm text-muted-foreground">List your iftar nights and what one costs. People take a whole night or contribute a share through PayGood, and you can raise the rest on LaunchGood.</p>
          <Link href={`/masjids/${masjid.id}`} className={btnPrimary + ' mt-3 w-full'} data-testid="link-masjid-calendar">Open your calendar</Link>
        </Panel>
        <Panel className="mt-4">
          <p className="text-[13px] font-semibold text-accent">Iftar night</p>
          <p className="font-display mt-1 text-xl">Check guests in at the door</p>
          <p className="mt-1 text-sm text-muted-foreground">Scan each guest's seat pass or type its code. Only checked-in seats count as meals shared.</p>
          <Link href="/door" className={btnGhost + ' mt-3 w-full'} data-testid="link-masjid-door">Open the door list</Link>
        </Panel>
      </div>
      <div className="lg:col-span-7">
        {codes.isLoading ? <SkeletonBlock className="h-32" /> : !codes.data?.length ? <Panel className="text-center text-sm text-muted-foreground">No codes yet. Generate one when a family offers to host.</Panel> : (
          <Panel className="divide-y divide-border p-0">
            {codes.data.map((c) => {
              const state = c.revoked ? 'revoked' : c.usedAt ? 'redeemed' : 'unused';
              return (
                <div key={c.id} className="flex items-center gap-3 px-4 py-3" data-testid={`row-code-${c.id}`}>
                  <div className="min-w-0 flex-1">
                    <p className={cn('font-mono-ui text-base tracking-wider', state !== 'unused' && 'text-muted-foreground line-through decoration-1')}>{c.code}</p>
                    <p className="text-xs text-muted-foreground" data-testid={`status-code-${c.id}`}>
                      {state === 'unused' ? 'Unused' : state === 'revoked' ? 'Revoked' : `Redeemed by ${c.usedByFirstName ?? 'a host'} at ${new Date(c.usedAt!).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`}
                    </p>
                  </div>
                  {state === 'unused' && (
                    <>
                      <button onClick={() => copy(c.code)} className="flex h-10 w-10 items-center justify-center rounded-xl border border-border" aria-label="Copy code" data-testid={`button-copy-${c.id}`}>{copied === c.code ? <Check className="h-4 w-4 text-accent" /> : <Copy className="h-4 w-4" />}</button>
                      <button onClick={() => revoke.mutate({ id: masjid.id, codeId: c.id }, { onSuccess: refresh })} disabled={revoke.isPending} className="h-10 rounded-xl px-3 text-sm text-destructive" data-testid={`button-revoke-${c.id}`}>Revoke</button>
                    </>
                  )}
                </div>
              );
            })}
          </Panel>
        )}
      </div>
    </div>
  );
}

function MasjidReports() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const reports = useListReports({ query: { queryKey: getListReportsQueryKey() } });
  const resolveReport = useResolveReport();

  if (reports.isLoading || !reports.data?.length) return null;

  return (
    <Panel className="space-y-3">
      <div className="flex items-center gap-2 text-accent">
        <Flag className="h-4 w-4" />
        <p className="text-[13px] font-semibold">Safety reports for your masjid</p>
      </div>
      <ul className="divide-y divide-border">
        {reports.data.map((r) => (
          <li key={r.id} className="space-y-1.5 py-2.5 first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold">{r.reason}</p>
                <p className="text-xs text-muted-foreground">
                  {r.tableNeighbourhood ?? 'Table'}{r.tableType ? ` (${r.tableType})` : ''} · reported by {r.reporterFirstName ?? 'Member'}
                </p>
              </div>
              <span className={cn('rounded-full px-2 py-0.5 text-[12px] font-semibold', r.status === 'open' ? 'bg-destructive/15 text-destructive' : 'bg-muted text-muted-foreground')}>{r.status}</span>
            </div>
            {r.note && <p className="text-xs text-foreground">{r.note}</p>}
            {r.status === 'open' && (
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={resolveReport.isPending}
                  onClick={() => resolveReport.mutate({ id: r.id, data: { hideTable: false } }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getListReportsQueryKey() }); toast({ title: 'Report resolved' }); } })}
                  className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-secondary"
                >
                  Resolve
                </button>
                <button
                  type="button"
                  disabled={resolveReport.isPending}
                  onClick={() => resolveReport.mutate({ id: r.id, data: { hideTable: true } }, { onSuccess: () => { qc.invalidateQueries(); toast({ title: 'Report resolved & table hidden' }); } })}
                  className="rounded-lg border border-destructive/40 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/5"
                >
                  Resolve & hide table
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
