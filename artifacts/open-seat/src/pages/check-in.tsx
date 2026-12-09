import { useState } from 'react';
import { Link, useParams } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ShieldAlert, Users } from 'lucide-react';
import {
  useGetCurrentUser, useLookupDoorCode, getLookupDoorCodeQueryKey, checkInGuest, getGetDoorQueryKey, getGetHomeSummaryQueryKey,
  type DoorCheckInResult,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, TypeBadge, btnPrimary, btnGhost, errorText } from '@/components/shell';
import { formatCheckInTime } from '@/components/seat-pass';
import { cn } from '@/lib/utils';

/** Where a scanned seat pass lands: the host or masjid confirms the guest in one tap. */
export default function CheckInPage() {
  const { code = '' } = useParams<{ code: string }>();
  const qc = useQueryClient();
  const { data: session, isLoading: sessionLoading } = useGetCurrentUser();
  const user = session?.user;
  const lookup = useLookupDoorCode(code, { query: { queryKey: getLookupDoorCodeQueryKey(code), enabled: !!user, retry: false } });
  const [done, setDone] = useState<DoorCheckInResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pretty = code.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{3})(.+)$/, '$1-$2');

  const go = async () => {
    setBusy(true);
    setErr('');
    try {
      const r = await checkInGuest({ code });
      setDone(r);
      qc.invalidateQueries({ queryKey: getGetDoorQueryKey() });
      qc.invalidateQueries({ queryKey: getGetHomeSummaryQueryKey() });
      qc.invalidateQueries({ queryKey: getLookupDoorCodeQueryKey(code) });
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const body = () => {
    if (sessionLoading || (user && lookup.isLoading)) return <SkeletonBlock className="h-64" />;
    if (!user) {
      return (
        <Panel className="space-y-3">
          <p className="text-[15px]">This is a guest's seat pass for iftar. Sign in as the host or masjid to check them in.</p>
          <p className="text-[13px] text-muted-foreground">Guests: show this pass to your host at the door.</p>
          <Link href="/auth" className={btnPrimary}>Sign in</Link>
        </Panel>
      );
    }
    if (lookup.isError || !lookup.data) {
      return (
        <Panel className="space-y-3" data-testid="check-in-not-yours">
          <ShieldAlert className="h-7 w-7 text-muted-foreground" />
          <p className="text-[15px] font-semibold">This pass isn't for one of your tables</p>
          <p className="text-[14px] text-muted-foreground">Only the host or the masjid running the table can check this guest in. Ask the guest to show it at their own table.</p>
          <Link href="/door" className={btnGhost}>Open the door list</Link>
        </Panel>
      );
    }
    const l = lookup.data;
    const g = done?.guest ?? l.guest;
    const inside = Boolean(g.checkedInAt);
    return (
      <Panel className={cn('space-y-5 text-center', done && !done.alreadyCheckedIn && 'pass-arrived')} data-testid="check-in-card">
        <div className="flex items-center justify-center gap-2"><TypeBadge type={l.tableType} /><span className="text-[13px] text-muted-foreground">{l.placeName} · {l.date} · iftar {l.iftarTime}</span></div>
        <span className={cn('mx-auto grid h-20 w-20 place-items-center rounded-full text-[2rem] font-semibold', inside ? 'pass-check bg-[hsl(var(--sun))] text-[hsl(187_69%_12%)]' : 'bg-secondary text-primary')}>
          {inside ? <CheckCircle2 className="h-10 w-10" /> : g.firstName.slice(0, 1)}
        </span>
        <div>
          <p className="font-display text-[2rem] leading-tight">{g.firstName}</p>
          <p className="mt-1 flex items-center justify-center gap-1.5 text-[15px] text-muted-foreground"><Users className="h-4 w-4" />Party of {g.partySize}{g.partyKind === 'family' ? ' · family' : ''}</p>
          {g.allergyNote && <p className="mt-2 rounded-xl bg-secondary px-3 py-2 text-[14px]">{g.allergyNote}</p>}
        </div>
        {g.status !== 'confirmed' ? (
          <p className="text-[15px] text-muted-foreground">{g.status === 'cancelled' ? 'This seat was cancelled.' : 'This seat was marked as a no-show.'}</p>
        ) : inside ? (
          <p className="text-[15px] font-semibold" role="status">Checked in at {formatCheckInTime(g.checkedInAt!)}. Welcome them in.</p>
        ) : (
          <button className={cn(btnPrimary, 'h-14 text-[1.05rem]')} onClick={go} disabled={busy} data-testid="button-confirm-check-in">
            {busy ? 'Checking in…' : `Check in ${g.firstName}`}
          </button>
        )}
        {err && <p className="text-sm text-destructive" role="alert">{err}</p>}
        <Link href="/door" className="inline-block text-[14px] font-semibold text-accent hover:underline">Open the door list</Link>
      </Panel>
    );
  };

  return (
    <div>
      <PageHeader eyebrow={<span className="font-mono-ui">Seat pass {pretty}</span>} title="Check in" compact />
      <div className="mx-auto max-w-md px-4 md:px-0">{body()}</div>
    </div>
  );
}
