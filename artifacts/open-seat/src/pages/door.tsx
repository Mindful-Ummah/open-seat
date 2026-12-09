import { useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, DoorOpen, ScanLine, Undo2, Users } from 'lucide-react';
import {
  useGetCurrentUser, useGetDoor, getGetDoorQueryKey, checkInGuest, undoCheckIn, getGetHomeSummaryQueryKey,
  type DoorCheckInResult, type DoorTable, type DoorGuest,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, TypeBadge, btnPrimary, btnGhost, errorText } from '@/components/shell';
import { formatCheckInTime } from '@/components/seat-pass';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

/** "eavfxn" → "EAV-FXN" while typing; ignores spaces and dashes. */
function tidyCode(v: string) {
  const c = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return c.length > 3 ? `${c.slice(0, 3)}-${c.slice(3)}` : c;
}

export default function DoorPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: session, isLoading: sessionLoading } = useGetCurrentUser();
  const user = session?.user;
  const door = useGetDoor({ query: { queryKey: getGetDoorQueryKey(), enabled: !!user, refetchInterval: 15_000 } });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [last, setLast] = useState<DoorCheckInResult | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: getGetDoorQueryKey() });
    qc.invalidateQueries({ queryKey: getGetHomeSummaryQueryKey() });
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const r = await checkInGuest({ code });
      setLast(r);
      setCode('');
      refresh();
    } catch (e2) {
      setErr(errorText(e2));
    } finally {
      setBusy(false);
    }
  };
  const arrive = async (g: DoorGuest) => {
    try {
      const r = await checkInGuest({ claimId: g.claimId });
      setLast(r);
      refresh();
    } catch (e2) {
      toast({ title: 'Could not check in', description: errorText(e2), variant: 'destructive' });
    }
  };
  const undo = async (claimId: string) => {
    try {
      await undoCheckIn({ claimId });
      if (last?.guest.claimId === claimId) setLast(null);
      refresh();
    } catch (e2) {
      toast({ title: 'Could not undo', description: errorText(e2), variant: 'destructive' });
    }
  };

  if (sessionLoading) return <div className="p-4"><SkeletonBlock className="h-40" /></div>;
  if (!user) {
    return (
      <div>
        <PageHeader eyebrow="Host" title="At the door" compact />
        <div className="px-4 md:px-0"><Panel className="max-w-lg space-y-3 text-[15px]"><p>Sign in as the host or masjid to check guests in.</p><Link href="/auth" className={btnPrimary}>Sign in</Link></Panel></div>
      </div>
    );
  }

  const tables = door.data ?? [];
  const withGuests = tables.filter((t) => t.guests.length > 0).sort((a, b) => b.date.localeCompare(a.date));
  const empty = tables.filter((t) => t.guests.length === 0);
  return (
    <div>
      <PageHeader eyebrow="Host" title="At the door" compact>
        Check guests in as they arrive. Only seats checked in here count as meals shared.
      </PageHeader>

      <div className="grid grid-cols-1 gap-4 px-4 md:px-0 lg:grid-cols-12 lg:gap-6">
        <div className="space-y-3 lg:col-span-5">
          <Panel className="lg:sticky lg:top-20">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-secondary text-primary"><ScanLine className="h-5 w-5" /></span>
            <h2 className="font-display mt-4 text-[1.4rem]">Check a guest in</h2>
            <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">Point your phone camera at their seat pass, or type the code under it.</p>
            <form className="mt-4 space-y-3" onSubmit={submit}>
              <label htmlFor="door-code" className="sr-only">Seat pass code</label>
              <input
                id="door-code" value={code} onChange={(e) => setCode(tidyCode(e.target.value))}
                placeholder="K7M-4QX" autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode="text"
                className="font-mono-ui h-16 w-full rounded-xl border border-input bg-card text-center text-[1.9rem] tracking-[0.2em] outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15"
                data-testid="input-door-code"
              />
              {err && <p className="text-sm text-destructive" role="alert">{err}</p>}
              <button className={btnPrimary} disabled={busy || code.replace('-', '').length !== 6} data-testid="button-door-check-in">
                {busy ? 'Checking…' : 'Check in'}
              </button>
            </form>
            {last && (
              <div className="pass-arrived mt-4 flex items-center gap-3 rounded-2xl bg-[hsl(var(--sun)/0.22)] p-4" role="status" data-testid="door-last">
                <span className="pass-check grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[hsl(var(--sun))] text-[hsl(187_69%_12%)]"><CheckCircle2 className="h-6 w-6" /></span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{last.guest.firstName} · party of {last.guest.partySize}</p>
                  <p className="text-[13px] text-muted-foreground">
                    {last.alreadyCheckedIn ? `Already checked in at ${formatCheckInTime(last.guest.checkedInAt!)}` : `Checked in at ${last.placeName}`}
                    {last.guest.allergyNote ? ` · ${last.guest.allergyNote}` : ''}
                  </p>
                </div>
                {!last.alreadyCheckedIn && (
                  <button className="rounded-lg px-2 py-1 text-[13px] font-semibold text-muted-foreground hover:bg-background/60" onClick={() => undo(last.guest.claimId)}>Undo</button>
                )}
              </div>
            )}
          </Panel>
        </div>

        <div className="space-y-3 lg:col-span-7">
          {door.isLoading ? <SkeletonBlock className="h-48" /> : tables.length === 0 ? (
            <Panel className="text-center">
              <DoorOpen className="mx-auto h-8 w-8 text-muted-foreground" />
              <p className="mt-3 text-[15px] text-muted-foreground">No tables of yours from yesterday to tomorrow. Tables you post on the Host page appear here on the day.</p>
              <Link href="/host" className={cn(btnGhost, 'mx-auto mt-4 w-auto px-5')}>Go to Host</Link>
            </Panel>
          ) : (
            <>
              {withGuests.map((t) => <DoorTableCard key={t.id} t={t} onArrive={arrive} onUndo={undo} />)}
              {empty.length > 0 && (
                <Panel className="py-4">
                  <p className="text-[14px] text-muted-foreground">
                    {withGuests.length ? 'Also yours, no seats claimed yet: ' : 'No seats claimed yet at '}
                    {empty.map((t) => `${t.placeName} (${t.type}, ${t.date})`).join(' · ')}
                  </p>
                </Panel>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function DoorTableCard({ t, onArrive, onUndo }: { t: DoorTable; onArrive: (g: DoorGuest) => void; onUndo: (id: string) => void }) {
  const pct = t.expected ? Math.round((t.arrived / t.expected) * 100) : 0;
  const guests = [...t.guests].sort((a, b) => Number(Boolean(a.checkedInAt)) - Number(Boolean(b.checkedInAt)));
  return (
    <Panel className="space-y-4" data-testid={`door-table-${t.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><TypeBadge type={t.type} /><span className="text-[13px] text-muted-foreground">{t.date} · iftar {t.iftarTime}</span></div>
          <p className="font-display mt-1.5 text-[1.25rem]">{t.placeName}</p>
        </div>
        <p className="font-mono-ui text-right text-[1.35rem] text-primary">{t.arrived}<span className="text-[15px] text-muted-foreground">/{t.expected}</span><span className="block font-sans text-[12px] font-medium text-muted-foreground">arrived</span></p>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-secondary" aria-hidden>
        <div className="h-full rounded-full bg-[hsl(var(--sun))] transition-[width] duration-700" style={{ width: `${pct}%` }} />
      </div>
      {guests.length === 0 ? (
        <p className="text-[14px] text-muted-foreground">No seats claimed yet. {t.seatsLeft} of {t.seatsTotal} open.</p>
      ) : (
        <ul className="-mx-1 divide-y divide-border">
          {guests.map((g) => (
            <li key={g.claimId} className="flex items-center gap-3 px-1 py-2.5" data-testid={`door-guest-${g.claimId}`}>
              <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-full text-[14px] font-semibold', g.checkedInAt ? 'bg-[hsl(var(--sun))] text-[hsl(187_69%_12%)]' : 'bg-secondary text-primary')}>
                {g.checkedInAt ? <CheckCircle2 className="h-[18px] w-[18px]" /> : g.firstName.slice(0, 1)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold">{g.firstName}<span className="ml-2 inline-flex items-center gap-1 text-[13px] font-medium text-muted-foreground"><Users className="h-3.5 w-3.5" />{g.partySize}{g.partyKind === 'family' ? ' · family' : ''}</span></p>
                {g.allergyNote && <p className="truncate text-[13px] text-muted-foreground">{g.allergyNote}</p>}
              </div>
              {g.status === 'no_show' ? (
                <span className="text-[13px] font-medium text-muted-foreground">No-show</span>
              ) : g.checkedInAt ? (
                <span className="flex items-center gap-1">
                  <span className="text-[13px] font-semibold text-foreground">Arrived {formatCheckInTime(g.checkedInAt)}</span>
                  <button className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary" onClick={() => onUndo(g.claimId)} aria-label={`Undo check-in for ${g.firstName}`}><Undo2 className="h-4 w-4" /></button>
                </span>
              ) : (
                <button className="h-9 rounded-lg border border-border bg-card px-3 text-[13px] font-semibold hover:border-primary/40" onClick={() => onArrive(g)} data-testid={`button-arrived-${g.claimId}`}>Arrived</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
