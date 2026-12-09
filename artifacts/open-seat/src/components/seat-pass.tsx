import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ScanLine } from 'lucide-react';
import { useGetSeatPass, getGetSeatPassQueryKey } from '@workspace/api-client-react';
import { SkeletonBlock, TypeBadge } from '@/components/shell';
import { qrSvgPath } from '@/lib/qr';
import { cn } from '@/lib/utils';

export function checkInUrl(code: string) {
  return `${window.location.origin}${import.meta.env.BASE_URL}check-in/${code.replace(/[^A-Za-z0-9]/g, '')}`;
}

export function formatCheckInTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function QrCode({ text, className, label }: { text: string; className?: string; label: string }) {
  const qr = useMemo(() => qrSvgPath(text), [text]);
  return (
    <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label={label} className={className} shapeRendering="crispEdges">
      <rect width={qr.size} height={qr.size} fill="#fff" />
      <path d={qr.path} fill="hsl(187 69% 12%)" />
    </svg>
  );
}

/**
 * The guest's seat pass: shown at the door, scanned (or its code typed) by the host or masjid.
 * It refreshes on its own and turns gold the moment the guest is checked in.
 */
export function SeatPass({ claimId, className }: { claimId: string; className?: string }) {
  const pass = useGetSeatPass(claimId, {
    query: {
      queryKey: getGetSeatPassQueryKey(claimId),
      refetchInterval: (q) => (q.state.data?.checkedInAt ? false : 10_000),
      refetchOnWindowFocus: true,
    },
  });
  const p = pass.data;
  const wasIn = useRef<boolean | null>(null);
  const [justArrived, setJustArrived] = useState(false);
  useEffect(() => {
    if (!p) return;
    const now = Boolean(p.checkedInAt);
    if (wasIn.current === false && now) setJustArrived(true);
    wasIn.current = now;
  }, [p]);

  if (pass.isLoading) return <SkeletonBlock className={cn('h-[420px]', className)} />;
  if (!p || p.status !== 'confirmed') return null;
  const inside = Boolean(p.checkedInAt);

  return (
    <section
      aria-label="Seat pass"
      data-testid="seat-pass"
      className={cn('overflow-hidden rounded-3xl border border-card-border bg-card shadow-[0_18px_40px_-28px_hsl(187_69%_15%/0.45)]', justArrived && 'pass-arrived', className)}
    >
      <div className={cn('px-5 pb-4 pt-5 transition-colors duration-700', inside ? 'bg-[hsl(var(--sun))] text-[hsl(187_69%_12%)]' : 'bg-primary text-primary-foreground')}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] font-semibold opacity-85">{inside ? 'Checked in' : 'Seat pass'}</p>
          <TypeBadge type={p.tableType} />
        </div>
        <p className="font-display mt-1.5 text-[1.45rem] leading-tight">{inside ? `Welcome, ${p.guestFirstName}.` : p.placeName}</p>
        <p className="mt-1 text-[14px] opacity-85">
          {inside ? `Checked in at ${formatCheckInTime(p.checkedInAt!)} · party of ${p.partySize}` : `${p.date} · iftar ${p.iftarTime} · party of ${p.partySize}`}
        </p>
      </div>

      <div className="relative">
        <span aria-hidden className="absolute -left-3 -top-3 h-6 w-6 rounded-full bg-background" />
        <span aria-hidden className="absolute -right-3 -top-3 h-6 w-6 rounded-full bg-background" />
        <div aria-hidden className="mx-5 border-t-2 border-dashed border-border" />
      </div>

      <div className="flex flex-col items-center px-5 pb-5 pt-4">
        <div className="relative">
          <QrCode text={checkInUrl(p.code)} label={`Seat pass code ${p.code}`} className={cn('h-52 w-52 rounded-xl transition duration-700', inside && 'opacity-15 blur-[1px]')} />
          {inside && (
            <span className="absolute inset-0 grid place-items-center">
              <span className="grid h-20 w-20 place-items-center rounded-full bg-[hsl(var(--sun))] text-[hsl(187_69%_12%)] shadow-lg pass-check"><CheckCircle2 className="h-10 w-10" /></span>
            </span>
          )}
        </div>
        <p className="font-mono-ui mt-3 text-[1.9rem] tracking-[0.18em] text-foreground" data-testid="text-pass-code">{p.code}</p>
        <p className="mt-1 flex items-center gap-1.5 text-center text-[13px] text-muted-foreground">
          {inside ? 'Enjoy your iftar. This pass has done its job.' : <><ScanLine className="h-3.5 w-3.5" />Show this at the door. Your host scans it or types the code.</>}
        </p>
      </div>
    </section>
  );
}
