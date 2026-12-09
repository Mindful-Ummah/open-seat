import { SeatPass } from '@/components/seat-pass';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Lock, MapPin, Phone, Clock, Landmark, Users, CheckCircle2, Flag, MoonStar, XCircle, Share2 } from 'lucide-react';
import {
  useGetCurrentUser,
  useGetTableDetail,
  getGetTableDetailQueryKey,
  useClaimSeat,
  useCancelClaim,
  useCreateReport,
  getListTablesQueryKey,
  getGetHomeSummaryQueryKey,
  getListMyClaimsQueryKey,
  useGetSeatPass, getGetSeatPassQueryKey,
} from '@workspace/api-client-react';
import { Panel, SkeletonBlock, TypeBadge, btnPrimary, btnAmber, btnGhost, inputCls, labelCls, errorText } from '@/components/shell';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { SeatLitMoment, preloadCinema } from '@/cinema';

const REPORT_REASONS = [
  'Safety concern',
  'Mixing policy concern',
  'Host unresponsive',
  'Inaccurate table details',
];

export default function TableDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id ?? '';
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: session } = useGetCurrentUser();
  const user = session?.user ?? null;
  const { data: t, isLoading, isError, error, refetch } = useGetTableDetail(id, {
    query: { enabled: !!id, queryKey: getGetTableDetailQueryKey(id) },
  });

  const claimMutation = useClaimSeat();
  const cancelMutation = useCancelClaim();
  const reportMutation = useCreateReport();

  const isFamily = t?.type === 'family';
  const minSeats = isFamily ? 2 : 1;
  const maxSeats = Math.min(4, Math.max(minSeats, t?.seatsLeft ?? minSeats));
  const [partySize, setPartySize] = useState<number>(1);
  const [allergyNote, setAllergyNote] = useState('');
  const [claimErr, setClaimErr] = useState('');

  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportNote, setReportNote] = useState('');
  const [reportSent, setReportSent] = useState(false);

  const effectiveSize = Math.max(minSeats, Math.min(maxSeats, isFamily && partySize < 2 ? 2 : partySize));
  const seatChoices: number[] = [];
  for (let n = minSeats; n <= maxSeats; n++) seatChoices.push(n);

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: getGetTableDetailQueryKey(id) });
    qc.invalidateQueries({ queryKey: getListTablesQueryKey() });
    qc.invalidateQueries({ queryKey: getGetHomeSummaryQueryKey() });
    qc.invalidateQueries({ queryKey: getListMyClaimsQueryKey() });
  };

  const handleClaim = () => {
    if (!t) return;
    setClaimErr('');
    claimMutation.mutate(
      {
        id: t.id,
        data: {
          partySize: effectiveSize,
          partyKind: isFamily ? 'family' : 'group',
          allergyNote: allergyNote.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          invalidateAll();
          toast({ title: 'Seat confirmed', description: 'The street address and host contact are now revealed.' });
        },
        onError: (e) => setClaimErr(errorText(e)),
      },
    );
  };

  const handleCancel = () => {
    if (!t?.myClaim) return;
    cancelMutation.mutate(
      { id: t.myClaim.id },
      {
        onSuccess: () => {
          invalidateAll();
          toast({ title: 'Seat cancelled', description: 'Your seat has been returned to the table.' });
        },
        onError: (e) => toast({ title: 'Could not cancel', description: errorText(e), variant: 'destructive' }),
      },
    );
  };

  const handleReport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!t) return;
    reportMutation.mutate(
      { data: { tableId: t.id, reason: reportReason, note: reportNote.trim() || undefined } },
      {
        onSuccess: () => {
          setReportSent(true);
          setShowReport(false);
          setReportNote('');
          toast({ title: 'Report submitted', description: 'The masjid and Open Seat team have been notified.' });
        },
        onError: (err2) => toast({ title: 'Could not submit report', description: errorText(err2), variant: 'destructive' }),
      },
    );
  };

  const handleShare = async () => {
    // The /api/share page carries the link-preview tags, then sends people on to this table.
    const url = `${window.location.origin}/api/share/t/${id}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Open Seat',
          text: 'A seat is open at iftar. Have a look at this table on Open Seat.',
          url,
        });
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return; // share sheet dismissed
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: 'Link copied', description: 'Paste it into a message to share this table.' });
    } catch {
      toast({ title: 'Could not copy the link', description: url, variant: 'destructive' });
    }
  };

  const hasConfirmedClaim = t?.myClaim?.status === 'confirmed';
  const passClaimId = hasConfirmedClaim ? t!.myClaim!.id : '';
  const pass = useGetSeatPass(passClaimId, { query: { queryKey: getGetSeatPassQueryKey(passClaimId), enabled: !!passClaimId } });
  const checkedIn = Boolean(pass.data?.checkedInAt);
  // Warm the 3D chunk while the user reads, so the "seat is taken" moment is instant.
  const canClaimNow = !!user && t?.status === 'open';
  useEffect(() => {
    if (!canClaimNow) return;
    const id = setTimeout(() => preloadCinema().catch(() => undefined), 1500);
    return () => clearTimeout(id);
  }, [canClaimNow]);

  return (
    <div className="px-4 pt-5 md:px-0 md:pt-8">
      <Link href="/tables" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="link-back">
        <ArrowLeft className="h-4 w-4" />Tonight's tables
      </Link>
      {isLoading ? (
        <div className="mt-4 space-y-3"><SkeletonBlock className="h-40" /><SkeletonBlock className="h-28" /></div>
      ) : isError || !t ? (
        <Panel className="mt-4 text-center">
          <p className="text-sm">{errorText(error)}</p>
          <button onClick={() => refetch()} className={btnGhost + ' mt-3'} data-testid="button-retry">Try again</button>
        </Panel>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-12 lg:gap-6">
          <div className="space-y-3 lg:col-span-7">
            <Panel className="dusk-sky rise border-0 text-[hsl(40_50%_95%)]">
              <div className="flex items-center gap-2">
                <TypeBadge type={t.type} />
                {t.isMasjidIftar && <span className="text-[13px] font-semibold tracking-wider text-[hsl(36_90%_66%)]">Masjid iftar</span>}
                {t.status !== 'open' && <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[13px] font-semibold tracking-wider">{t.status}</span>}
              </div>
              <h1 className="font-display mt-3 text-[2rem] leading-tight md:text-[2.5rem]" data-testid="text-neighbourhood">{t.neighbourhood}</h1>
              <p className="text-sm opacity-80">{t.city}{t.distanceKm != null && ` · ${t.distanceKm.toFixed(1)} km away`}</p>
              <div className="mt-5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-2xl bg-white/10 p-2.5"><p className="font-mono-ui text-xl">{t.iftarTime}</p><p className="text-[12px] tracking-wider opacity-70">Iftar</p></div>
                <div className="rounded-2xl bg-white/10 p-2.5"><p className="font-mono-ui text-xl text-[hsl(36_90%_66%)]" data-testid="text-seats-left">{t.seatsLeft}/{t.seatsTotal}</p><p className="text-[12px] tracking-wider opacity-70">Seats left</p></div>
                <div className="rounded-2xl bg-white/10 p-2.5"><p className="font-mono-ui text-sm leading-7">{new Date(t.date + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</p><p className="text-[12px] tracking-wider opacity-70">Date</p></div>
              </div>
            </Panel>

            <Panel className="space-y-4">
              <Row icon={<Landmark className="h-4 w-4" />} label="Vouched for by" value={t.vouchingMasjidName} />
              {t.foodNote && <Row icon={<Clock className="h-4 w-4" />} label="On the table" value={t.foodNote} />}
              {t.householdNote && <Row icon={<Users className="h-4 w-4" />} label="The household" value={t.householdNote} />}
              {t.rulesNote && <Row icon={<Lock className="h-4 w-4" />} label="House notes" value={t.rulesNote} />}
            </Panel>

            {hasConfirmedClaim && t.confirmationCard && (
              <Panel className="lantern-glow">
                <div className="flex items-center gap-2 text-accent">
                  <MoonStar className="h-4 w-4" />
                  <span className="text-[13px] font-semibold">Ramadan reminder</span>
                </div>
                {t.confirmationCard.textArabic && (
                  <p dir="rtl" lang="ar" className="mt-3 text-right text-xl leading-loose text-primary">{t.confirmationCard.textArabic}</p>
                )}
                <p className="font-display mt-2 text-base leading-snug">"{t.confirmationCard.textTranslation}"</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t.confirmationCard.sourceName} · {t.confirmationCard.reference}{t.confirmationCard.grading ? ` · ${t.confirmationCard.grading}` : ''}
                </p>
              </Panel>
            )}
          </div>

          <div className="space-y-3 lg:col-span-5">
            {hasConfirmedClaim && (
              <SeatLitMoment
                playKey={t.myClaim!.id}
                seatCount={t.seatsTotal}
                litCount={t.seatsTotal - t.seatsLeft}
                partySize={t.myClaim!.partySize}
                caption={`Your lantern is lit: seat confirmed for a party of ${t.myClaim!.partySize}. ${t.seatsLeft} of ${t.seatsTotal} seats still open.`}
              />
            )}
            {hasConfirmedClaim && <SeatPass claimId={t.myClaim!.id} />}
            {t.canRevealPrivateDetails && t.address ? (
              <Panel className="border-accent/50 space-y-4" data-testid="panel-private-details">
                <div className="flex items-center gap-2 text-accent">
                  <CheckCircle2 className="h-4 w-4" />
                  <p className="text-[13px] font-semibold">
                    {hasConfirmedClaim ? `Your seat is confirmed · party of ${t.myClaim!.partySize}` : t.isMasjidIftar ? 'Public masjid location' : 'Host details'}
                  </p>
                </div>
                <Row icon={<MapPin className="h-4 w-4" />} label="Address" value={t.address} testId="text-address" />
                {t.contactValue && <Row icon={<Phone className="h-4 w-4" />} label={t.contactName ? `Contact · ${t.contactName}` : 'Contact'} value={t.contactValue} testId="text-contact" />}
                {hasConfirmedClaim && !checkedIn && (
                  <div className="border-t border-border pt-3">
                    <button
                      type="button"
                      onClick={handleCancel}
                      disabled={cancelMutation.isPending}
                      className={cn(btnGhost, 'w-full text-destructive hover:bg-destructive/5')}
                      data-testid="button-cancel-claim"
                    >
                      <XCircle className="h-4 w-4" />
                      {cancelMutation.isPending ? 'Cancelling...' : 'Plans changed — cancel my seat'}
                    </button>
                  </div>
                )}
              </Panel>
            ) : (
              <Panel className="bg-secondary/60">
                <div className="flex gap-3">
                  <Lock className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
                  <p className="text-sm">The street address and host contact are shared only after you confirm a seat. Until then, you see the neighbourhood and the masjid that vouches for this host.</p>
                </div>
              </Panel>
            )}

            {!hasConfirmedClaim && (
              <Panel className="space-y-4">
                {!user ? (
                  <>
                    <p className="text-sm text-muted-foreground">Log in to claim a seat in two taps and reveal the exact address.</p>
                    <Link href="/auth" className={btnPrimary} data-testid="button-signin-claim">Log in to claim a seat</Link>
                  </>
                ) : t.status !== 'open' || t.seatsLeft < minSeats ? (
                  <p className="text-sm text-muted-foreground">
                    {t.seatsLeft === 0 ? 'All seats at this table have been claimed.' : 'This table is not currently accepting new claims.'}
                  </p>
                ) : (
                  <>
                    <div>
                      <p className={labelCls}>{isFamily ? 'Family seats needed (2–4)' : 'Seats needed'}</p>
                      <div className="flex gap-2">
                        {seatChoices.map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setPartySize(n)}
                            className={cn(
                              'h-11 flex-1 rounded-xl border text-sm font-semibold transition',
                              effectiveSize === n ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background',
                            )}
                            data-testid={`button-seats-${n}`}
                          >
                            {n} {n === 1 ? 'seat' : 'seats'}
                          </button>
                        ))}
                      </div>
                      {isFamily && <p className="mt-1.5 text-xs text-muted-foreground">Family tables are for married couples or parents with children (2+ seats).</p>}
                    </div>
                    <div>
                      <label className={labelCls} htmlFor="allergy-note">Allergy or dietary note (optional)</label>
                      <input
                        id="allergy-note"
                        maxLength={200}
                        placeholder="e.g. Nut allergy, arriving 5 mins before maghrib"
                        className={inputCls}
                        value={allergyNote}
                        onChange={(e) => setAllergyNote(e.target.value)}
                        data-testid="input-allergy-note"
                      />
                    </div>
                    {claimErr && <p className="text-sm text-destructive" data-testid="text-claim-error">{claimErr}</p>}
                    <button
                      type="button"
                      onClick={handleClaim}
                      disabled={claimMutation.isPending}
                      className={btnAmber}
                      data-testid="button-claim"
                    >
                      {claimMutation.isPending ? 'Confirming...' : isFamily ? `Claim ${effectiveSize} family seats` : `Claim ${effectiveSize} seat${effectiveSize === 1 ? '' : 's'}`}
                    </button>
                  </>
                )}
              </Panel>
            )}

            <button type="button" onClick={handleShare} className={cn(btnGhost, 'w-full')} data-testid="button-share">
              <Share2 className="h-4 w-4" />Share this table
            </button>

            {user && (
              <div className="pt-1">
                {reportSent ? (
                  <p className="text-center text-xs text-muted-foreground">Safety report submitted. Thank you for looking out for the community.</p>
                ) : !showReport ? (
                  <button
                    type="button"
                    onClick={() => setShowReport(true)}
                    className="inline-flex w-full items-center justify-center gap-1.5 py-2 text-xs font-medium text-muted-foreground hover:text-destructive"
                    data-testid="button-open-report"
                  >
                    <Flag className="h-3.5 w-3.5" />Report a safety issue
                  </button>
                ) : (
                  <Panel className="space-y-3 border-destructive/30">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold">Report a safety issue</p>
                      <button type="button" onClick={() => setShowReport(false)} className="text-xs text-muted-foreground">Cancel</button>
                    </div>
                    <form className="space-y-3" onSubmit={handleReport}>
                      <div className="flex flex-wrap gap-1.5">
                        {REPORT_REASONS.map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setReportReason(r)}
                            className={cn(
                              'rounded-full border px-3 py-1 text-xs font-medium transition',
                              reportReason === r ? 'border-destructive bg-destructive text-destructive-foreground' : 'border-border bg-background',
                            )}
                            data-testid={`button-reason-${r.toLowerCase().replace(/\s+/g, '-')}`}
                          >
                            {r}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        maxLength={500}
                        placeholder="Optional details for the masjid and Open Seat team"
                        className={cn(inputCls, 'h-auto py-2.5 text-sm')}
                        value={reportNote}
                        onChange={(e) => setReportNote(e.target.value)}
                        data-testid="input-report-note"
                      />
                      <button type="submit" disabled={reportMutation.isPending} className={btnPrimary} data-testid="button-submit-report">
                        {reportMutation.isPending ? 'Submitting...' : 'Submit report'}
                      </button>
                    </form>
                  </Panel>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ icon, label, value, testId }: { icon: React.ReactNode; label: string; value: string; testId?: string }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 text-accent">{icon}</span>
      <div><p className="text-[13px] font-semibold text-muted-foreground">{label}</p><p className="text-[15px]" data-testid={testId}>{value}</p></div>
    </div>
  );
}
