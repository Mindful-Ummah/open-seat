import { useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { Landmark, Plus, X } from 'lucide-react';
import {
  useGetCurrentUser, useGetHostStatus, getGetHostStatusQueryKey, useRedeemInviteCode,
  useListHostTables, getListHostTablesQueryKey, useCreateTable, getListTablesQueryKey,
  getGetHomeSummaryQueryKey, getGetCurrentUserQueryKey, type TableInputType,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, TypeBadge, TYPE_LABEL, btnPrimary, btnGhost, inputCls, labelCls, errorText } from '@/components/shell';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

export default function HostPage() {
  const { data: session, isLoading: loadingUser } = useGetCurrentUser();
  const user = session?.user ?? null;
  const enabled = !!user;
  const status = useGetHostStatus({ query: { enabled, queryKey: getGetHostStatusQueryKey() } });
  const isHost = !!status.data?.isHost;
  const tables = useListHostTables({ query: { enabled: enabled && isHost, queryKey: getListHostTablesQueryKey() } });
  const [showForm, setShowForm] = useState(false);

  if (loadingUser) return <div className="p-4"><SkeletonBlock className="h-48" /></div>;
  if (!user) {
    return (
      <div>
        <PageHeader eyebrow="Host" title="Set a place for someone" />
        <div className="px-4"><Panel className="lantern-glow text-center">
          <p className="text-sm text-muted-foreground">Sign in first. Then your masjid's invite code makes you a vouched host.</p>
          <Link href="/auth" className={btnPrimary + ' mt-4'} data-testid="link-host-signin">Sign in to host</Link>
        </Panel></div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader eyebrow="Host" title={isHost ? 'Your table' : 'Become a host'}>
        {isHost && status.data?.masjidName && <span className="inline-flex items-center gap-1.5" data-testid="text-vouching-masjid"><Landmark className="h-4 w-4 text-accent" />Vouched for by {status.data.masjidName}</span>}
      </PageHeader>
      <div className="space-y-4 px-4 md:px-0">
        {status.isLoading ? <SkeletonBlock className="h-40" /> : status.isError ? (
          <Panel><p className="text-sm">{errorText(status.error)}</p><button className={btnGhost + ' mt-3'} onClick={() => status.refetch()} data-testid="button-retry">Try again</button></Panel>
        ) : !isHost ? <div className="max-w-lg"><RedeemForm /></div> : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
            <div className="lg:col-span-5">
              {showForm ? <CreateTableForm allowed={status.data?.allowedTableTypes ?? []} onDone={() => setShowForm(false)} /> : (
                <Panel className="lantern-glow space-y-3">
                  <p className="font-display text-xl">Ready for tonight?</p>
                  <p className="text-sm text-muted-foreground">Share how many spare seats you have and what's on the table. Your street address stays private until a seat is confirmed.</p>
                  <button className={btnPrimary} onClick={() => setShowForm(true)} data-testid="button-post-table"><Plus className="h-4 w-4" />Post a table</button>
                </Panel>
              )}
            </div>
            <div className="space-y-3 lg:col-span-7">
              <h2 className="font-display pt-1 text-xl lg:pt-0">Posted tables</h2>
              {tables.isLoading ? <SkeletonBlock className="h-32" /> : !tables.data?.length ? (
                <Panel className="text-center text-sm text-muted-foreground">Nothing posted yet. One table, even two seats, can change someone's Ramadan.</Panel>
              ) : tables.data.map((t) => (
                <Panel key={t.id} className="p-4" data-testid={`card-host-table-${t.id}`}>
                  <div className="flex items-start justify-between">
                    <div><TypeBadge type={t.type} /><p className="font-display mt-2 text-lg">{t.neighbourhood}</p><p className="text-xs text-muted-foreground">{t.date} · iftar {t.iftarTime} · {t.status}</p></div>
                    <div className="text-right"><p className="font-mono-ui text-2xl text-primary">{t.seatsLeft}<span className="text-sm text-muted-foreground">/{t.seatsTotal}</span></p><p className="text-[11px] text-muted-foreground">seats left</p></div>
                  </div>
                  <div className="mt-3 border-t border-border pt-3">
                    {t.claims.length === 0 ? <p className="text-xs text-muted-foreground">No claims yet.</p> : (
                      <ul className="space-y-1.5">{t.claims.map((c) => (
                        <li key={c.id} className="flex justify-between text-sm" data-testid={`row-claim-${c.id}`}>
                          <span>{c.guestFirstName}{c.allergyNote ? <span className="text-xs text-muted-foreground"> · {c.allergyNote}</span> : null}</span>
                          <span className="text-muted-foreground">party of {c.partySize}{c.status !== 'confirmed' ? ` · ${c.status.replace('_', ' ')}` : ''}</span>
                        </li>
                      ))}</ul>
                    )}
                    <p className="mt-2 text-xs text-accent">Virtual seats: {t.virtualSeatsPledged} pledged · {t.virtualSeatsServed} served</p>
                  </div>
                </Panel>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function RedeemForm() {
  const qc = useQueryClient();
  const redeem = useRedeemInviteCode();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  return (
    <Panel className="lantern-glow">
      <p className="text-sm text-muted-foreground">Ask your masjid for a single-use invite code. It's how guests know a real community stands behind your door.</p>
      <form className="mt-4 space-y-3" onSubmit={(e) => {
        e.preventDefault(); setErr('');
        redeem.mutate({ data: { code: code.trim() } }, {
          onSuccess: () => { qc.invalidateQueries({ queryKey: getGetHostStatusQueryKey() }); qc.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() }); qc.invalidateQueries({ queryKey: getListHostTablesQueryKey() }); },
          onError: (e2) => setErr(errorText(e2)),
        });
      }}>
        <label className={labelCls} htmlFor="ic">Masjid invite code</label>
        <input id="ic" className={cn(inputCls, 'font-mono-ui uppercase tracking-[0.2em]')} minLength={4} maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} data-testid="input-invite-code" />
        {err && <p className="text-sm text-destructive">{err}</p>}
        <button className={btnPrimary} disabled={redeem.isPending || code.trim().length < 4} data-testid="button-redeem">{redeem.isPending ? 'Checking...' : 'Redeem code'}</button>
      </form>
    </Panel>
  );
}

function CreateTableForm({ allowed, onDone }: { allowed: string[]; onDone: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const create = useCreateTable();
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ type: (allowed[0] ?? '') as TableInputType | '', date: today, iftarTime: '', seatsTotal: '4', foodNote: '', rulesNote: '', householdNote: '', neighbourhood: '', address: '', contactName: '', contactValue: '' });
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <Panel>
      <div className="flex items-center justify-between"><h2 className="font-display text-xl">Post a table</h2><button onClick={onDone} aria-label="Close" data-testid="button-close-form"><X className="h-5 w-5" /></button></div>
      <form className="mt-4 space-y-4" onSubmit={(e) => {
        e.preventDefault(); setErr('');
        if (!f.type) { setErr('Choose a table type.'); return; }
        create.mutate({ data: {
          type: f.type, date: f.date, iftarTime: f.iftarTime || undefined, seatsTotal: Number(f.seatsTotal),
          foodNote: f.foodNote, rulesNote: f.rulesNote || undefined, householdNote: f.householdNote || undefined,
          neighbourhood: f.neighbourhood, address: f.address, contactName: f.contactName, contactValue: f.contactValue,
        } }, {
          onSuccess: () => {
            qc.invalidateQueries({ queryKey: getListHostTablesQueryKey() });
            qc.invalidateQueries({ queryKey: getListTablesQueryKey() });
            qc.invalidateQueries({ queryKey: getGetHomeSummaryQueryKey() });
            toast({ title: 'Your table is up', description: 'Guests can see it now.' });
            onDone();
          },
          onError: (e2) => setErr(errorText(e2)),
        });
      }}>
        <fieldset>
          <legend className={labelCls}>Table type</legend>
          <div className="flex gap-2">{allowed.map((t) => (
            <button type="button" key={t} onClick={() => setF({ ...f, type: t as TableInputType })} className={cn('h-11 flex-1 rounded-xl border text-sm font-semibold', f.type === t ? 'border-primary bg-primary text-primary-foreground' : 'border-input')} data-testid={`button-type-${t}`}>{TYPE_LABEL[t]}</button>
          ))}</div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={labelCls}>Date</label><input type="date" required className={inputCls} value={f.date} onChange={set('date')} data-testid="input-date" /></div>
          <div><label className={labelCls}>Iftar time</label><input type="time" className={inputCls} value={f.iftarTime} onChange={set('iftarTime')} data-testid="input-iftar-time" /></div>
        </div>
        <div><label className={labelCls}>Seats</label><input type="number" min={1} max={200} required className={inputCls} value={f.seatsTotal} onChange={set('seatsTotal')} data-testid="input-seats" /></div>
        <div><label className={labelCls}>What's on the table</label><textarea required maxLength={300} rows={2} className={cn(inputCls, 'h-auto py-3')} value={f.foodNote} onChange={set('foodNote')} placeholder="Lentil soup, rice, dates, chai" data-testid="input-food" /></div>
        <div><label className={labelCls}>Neighbourhood (public)</label><input required maxLength={120} className={inputCls} value={f.neighbourhood} onChange={set('neighbourhood')} data-testid="input-neighbourhood" /></div>
        <div><label className={labelCls}>Street address (private)</label><input required minLength={3} maxLength={250} className={inputCls} value={f.address} onChange={set('address')} data-testid="input-address" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={labelCls}>Contact name</label><input required maxLength={80} className={inputCls} value={f.contactName} onChange={set('contactName')} data-testid="input-contact-name" /></div>
          <div><label className={labelCls}>Phone or email</label><input required minLength={3} maxLength={120} className={inputCls} value={f.contactValue} onChange={set('contactValue')} data-testid="input-contact-value" /></div>
        </div>
        <div><label className={labelCls}>Household note (optional)</label><input maxLength={300} className={inputCls} value={f.householdNote} onChange={set('householdNote')} data-testid="input-household" /></div>
        <div><label className={labelCls}>House notes (optional)</label><input maxLength={300} className={inputCls} value={f.rulesNote} onChange={set('rulesNote')} placeholder="Shoes off, stairs to second floor" data-testid="input-rules" /></div>
        <p className="text-xs text-muted-foreground">Address and contact are shown only to guests with a confirmed seat.</p>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <button className={btnPrimary} disabled={create.isPending} data-testid="button-submit-table">{create.isPending ? 'Posting...' : 'Post table'}</button>
      </form>
    </Panel>
  );
}
