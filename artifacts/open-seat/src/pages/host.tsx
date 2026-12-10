import { useState } from 'react';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { Landmark, Plus, X, MapPin, KeyRound, Compass, Clock3, CheckCircle2, ShieldCheck, LockKeyhole, Users, ScanLine } from 'lucide-react';
import {
  useGetCurrentUser, useGetHostStatus, getGetHostStatusQueryKey, useRedeemInviteCode,
  useListHostTables, getListHostTablesQueryKey, useCreateTable, getListTablesQueryKey,
  getGetHomeSummaryQueryKey, getGetCurrentUserQueryKey, useUpdateTableStatus,
  useCancelClaim, useMarkClaimNoShow, type TableInputType,
} from '@workspace/api-client-react';
import { PageHeader, Panel, SkeletonBlock, TypeBadge, TYPE_LABEL, btnPrimary, btnGhost, inputCls, labelCls, errorText } from '@/components/shell';
import { useToast } from '@/hooks/use-toast';
import { PlaceSuggest } from '@/components/place-suggest';
import { cn } from '@/lib/utils';
import { SeatLitMoment } from '@/cinema';
import {
  useGetMyHostRequest, getGetMyHostRequestQueryKey, createHostRequest, redeemInviteCode, type PlaceSuggestion,
} from '@workspace/api-client-react';

export default function HostPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: session, isLoading: loadingUser } = useGetCurrentUser();
  const user = session?.user ?? null;
  const enabled = !!user;
  const status = useGetHostStatus({ query: { enabled, queryKey: getGetHostStatusQueryKey() } });
  const isHost = !!status.data?.isHost;
  // Guests claim and cancel from their phones: keep the host's list fresh while the page is open
  const tables = useListHostTables({ query: { enabled: enabled && isHost, queryKey: getListHostTablesQueryKey(), refetchInterval: 20_000, refetchOnWindowFocus: true } });
  const updateStatus = useUpdateTableStatus();
  const cancelClaim = useCancelClaim();
  const markNoShow = useMarkClaimNoShow();
  const [showForm, setShowForm] = useState(false);

  const refreshHost = () => {
    qc.invalidateQueries({ queryKey: getListHostTablesQueryKey() });
    qc.invalidateQueries({ queryKey: getListTablesQueryKey() });
    qc.invalidateQueries({ queryKey: getGetHomeSummaryQueryKey() });
  };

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

  if (!status.isLoading && !status.isError && !isHost) return <BecomeHost />;

  return (
    <div>
      <PageHeader eyebrow="Host" title={isHost ? 'Your table' : 'Become a host'}>
        {isHost && status.data?.masjidName && <span className="inline-flex items-center gap-1.5" data-testid="text-vouching-masjid"><Landmark className="h-4 w-4 text-accent" />Vouched for by {status.data.masjidName}</span>}
      </PageHeader>
      <div className="space-y-4 px-4 md:px-0">
        {status.isLoading ? <SkeletonBlock className="h-40" /> : status.isError ? (
          <Panel><p className="text-sm">{errorText(status.error)}</p><button className={btnGhost + ' mt-3'} onClick={() => status.refetch()} data-testid="button-retry">Try again</button></Panel>
        ) : !isHost ? null : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
            <div className="lg:col-span-5">
              {showForm ? <CreateTableForm allowed={status.data?.allowedTableTypes ?? []} onDone={() => setShowForm(false)} /> : (
                <Panel className="lantern-glow space-y-3">
                  <p className="font-display text-xl">Ready for tonight?</p>
                  <p className="text-sm text-muted-foreground">Share how many spare seats you have and what's on the table. Your street address stays private until a seat is confirmed.</p>
                  <button className={btnPrimary} onClick={() => setShowForm(true)} data-testid="button-post-table"><Plus className="h-4 w-4" />Post a table</button>
                  <Link href="/door" className={btnGhost + ' h-12 w-full'} data-testid="link-door"><ScanLine className="h-4 w-4" />At the door: check guests in</Link>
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
                      <ul className="space-y-2">{t.claims.map((c) => (
                        <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-sm" data-testid={`row-claim-${c.id}`}>
                          <span>{c.guestFirstName}{c.checkedInAt ? <span className="ml-2 rounded-md bg-[hsl(var(--sun)/0.25)] px-1.5 py-0.5 text-[12px] font-semibold">Arrived</span> : null}{c.allergyNote ? <span className="text-xs text-muted-foreground"> · {c.allergyNote}</span> : null}</span>
                          <div className="flex items-center gap-2">
                            <span className="text-muted-foreground">party of {c.partySize}{c.status !== 'confirmed' ? ` · ${c.status.replace('_', ' ')}` : ''}</span>
                            {c.status === 'confirmed' && !c.checkedInAt && (
                              <>
                                <button
                                  type="button"
                                  disabled={markNoShow.isPending}
                                  onClick={() => markNoShow.mutate({ id: c.id }, { onSuccess: () => { refreshHost(); toast({ title: 'Marked no-show' }); }, onError: (e) => toast({ title: 'Error', description: errorText(e), variant: 'destructive' }) })}
                                  className="rounded-lg border border-border px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground"
                                  data-testid={`button-noshow-${c.id}`}
                                >
                                  No-show
                                </button>
                                <button
                                  type="button"
                                  disabled={cancelClaim.isPending}
                                  onClick={() => cancelClaim.mutate({ id: c.id }, { onSuccess: () => { refreshHost(); toast({ title: 'Claim cancelled', description: 'Seats returned to the table.' }); }, onError: (e) => toast({ title: 'Error', description: errorText(e), variant: 'destructive' }) })}
                                  className="rounded-lg border border-border px-2 py-0.5 text-xs text-destructive hover:bg-destructive/5"
                                  data-testid={`button-host-cancel-claim-${c.id}`}
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                          </div>
                        </li>
                      ))}</ul>
                    )}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                      <Link href="/virtual-seats" className="text-xs font-medium text-accent hover:underline">
                        Virtual seats: {t.virtualSeatsPledged} pledged · {t.virtualSeatsServed} served
                      </Link>
                      <div className="flex gap-1.5">
                        {t.status === 'open' || t.status === 'full' ? (
                          <>
                            <button
                              type="button"
                              disabled={updateStatus.isPending}
                              onClick={() => updateStatus.mutate({ id: t.id, data: { status: 'closed' } }, { onSuccess: () => { refreshHost(); toast({ title: 'Table closed' }); } })}
                              className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-secondary"
                              data-testid={`button-close-table-${t.id}`}
                            >
                              Close
                            </button>
                            <button
                              type="button"
                              disabled={updateStatus.isPending}
                              onClick={() => updateStatus.mutate({ id: t.id, data: { status: 'cancelled' } }, { onSuccess: () => { refreshHost(); toast({ title: 'Table cancelled' }); } })}
                              className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/5"
                              data-testid={`button-cancel-table-${t.id}`}
                            >
                              Cancel
                            </button>
                          </>
                        ) : t.status === 'closed' ? (
                          <button
                            type="button"
                            disabled={updateStatus.isPending}
                            onClick={() => updateStatus.mutate({ id: t.id, data: { status: 'open' } }, { onSuccess: () => { refreshHost(); toast({ title: 'Table reopened' }); } })}
                            className="rounded-lg border border-primary px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/5"
                            data-testid={`button-reopen-table-${t.id}`}
                          >
                            Reopen
                          </button>
                        ) : null}
                      </div>
                    </div>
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
    <Panel className="h-full">
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-secondary text-primary"><KeyRound className="h-5 w-5" /></span>
      <h2 className="font-display mt-4 text-[1.4rem]">I have a code from my masjid</h2>
      <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">Ask your masjid for a single-use invite code. It's how guests know a real community stands behind your door.</p>
      <form className="mt-4 space-y-3" onSubmit={(e) => {
        e.preventDefault(); setErr('');
        redeem.mutate({ data: { code: code.trim() } }, {
          onSuccess: () => { qc.invalidateQueries({ queryKey: getGetHostStatusQueryKey() }); qc.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() }); qc.invalidateQueries({ queryKey: getListHostTablesQueryKey() }); },
          onError: (e2) => setErr(errorText(e2)),
        });
      }}>
        <label className={labelCls} htmlFor="ic">Masjid invite code</label>
        <input id="ic" className={cn(inputCls, 'font-mono-ui')} minLength={4} maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} data-testid="input-invite-code" />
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
  // The host's own calendar day (toISOString is UTC: tomorrow's date in the American evening)
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const [f, setF] = useState({ type: (allowed[0] ?? '') as TableInputType | '', date: today, iftarTime: '', seatsTotal: '4', foodNote: '', rulesNote: '', householdNote: '', neighbourhood: '', address: '', contactName: '', contactValue: '' });
  const [err, setErr] = useState('');
  // Centre of the area picked from the suggestions: this, not the home, is what the public map pin uses.
  const [area, setArea] = useState<{ name: string; context: string; lat: number; lng: number } | null>(null);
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
          neighbourhood: f.neighbourhood, address: f.address,
          ...(area && area.name === f.neighbourhood ? { latitude: area.lat, longitude: area.lng } : {}), contactName: f.contactName, contactValue: f.contactValue,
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
          <p className="col-span-2 -mt-1.5 text-[11px] text-muted-foreground">Leave the time empty to use maghrib for your area on that date.</p>
        </div>
        <div><label className={labelCls}>Seats</label><input type="number" min={1} max={200} required className={inputCls} value={f.seatsTotal} onChange={set('seatsTotal')} data-testid="input-seats" /></div>
        <div><label className={labelCls}>What's on the table</label><textarea required maxLength={300} rows={2} className={cn(inputCls, 'h-auto py-3')} value={f.foodNote} onChange={set('foodNote')} placeholder="Lentil soup, rice, dates, chai" data-testid="input-food" /></div>
        <div>
          <label className={labelCls}>Neighbourhood (public)</label>
          <PlaceSuggest
            forHost
            required
            maxLength={120}
            value={f.neighbourhood}
            onChange={(text) => { setF({ ...f, neighbourhood: text }); if (area && text !== area.name) setArea(null); }}
            onPick={(p) => { setArea(p); setF({ ...f, neighbourhood: p.name }); }}
            inputClassName={inputCls}
            placeholder="Start typing your area, e.g. Scarborough"
            testId="input-neighbourhood"
          />
          <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground" data-testid="text-area-hint">
            <MapPin className={cn('mt-0.5 h-3 w-3 shrink-0', area ? 'text-accent' : '')} />
            {area
              ? <span><span className="font-semibold text-foreground">{area.name}{area.context ? `, ${area.context}` : ''}.</span> Guests see this area on the map, about 1 km wide. Never your home.</span>
              : <span>Pick your area from the list. Guests see the area on the map, never your home.</span>}
          </p>
        </div>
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

const HOW = [
  { icon: KeyRound, title: 'Get vouched for', line: 'A single-use code from your masjid, or from the Open Seat team if there is no masjid near you.' },
  { icon: Users, title: 'Post tonight’s seats', line: 'Brothers, Sisters or Family. Say how many seats and what’s on the table.' },
  { icon: LockKeyhole, title: 'Your address stays private', line: 'Guests see your area on the map. Your street appears only once their seat is confirmed.' },
];

/** Not a host yet: what hosting is, the code box, and the way in for people with no masjid nearby. */
function BecomeHost() {
  return (
    <div>
      <section className="grid grid-cols-1 items-center gap-8 px-5 pt-7 md:px-0 md:pt-12 lg:grid-cols-12 lg:gap-12" data-enter>
        <div className="lg:col-span-6">
          <p className="rise flex items-center gap-2 text-[14px] font-semibold text-accent"><span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--sun))]" aria-hidden />Host</p>
          <h1 className="rise rise-1 font-display mt-3 text-[2.5rem] leading-[1.03] md:text-[3.4rem]">Set a place at your iftar table.</h1>
          <p className="rise rise-2 mt-4 max-w-xl text-[16px] leading-relaxed text-muted-foreground md:text-[17px]">
            Most iftars have room for one more. Open a seat or two to someone who would otherwise break their fast alone.
          </p>
          <ol className="rise rise-3 mt-7 space-y-4">
            {HOW.map((h, i) => (
              <li key={h.title} className="flex gap-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><h.icon className="h-[18px] w-[18px]" /></span>
                <span>
                  <span className="block text-[15px] font-semibold"><span className="font-mono-ui mr-2 text-muted-foreground">0{i + 1}</span>{h.title}</span>
                  <span className="mt-0.5 block text-[15px] leading-relaxed text-muted-foreground">{h.line}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className="rise rise-2 lg:col-span-6">
          <SeatLitMoment seatCount={8} litCount={3} partySize={1} playKey="host-hero" className="lg:[&_.aspect-\[16\/10\]]:aspect-[4/4.2]" caption="One lantern lights for each seat you open." />
        </div>
      </section>

      <section className="mt-10 grid grid-cols-1 gap-4 px-5 md:mt-14 md:px-0 lg:grid-cols-2">
        <RedeemForm />
        <NoMasjidRequest />
      </section>
    </div>
  );
}

function placeParts(p: PlaceSuggestion) {
  const ctx = p.context.split(',').map((x) => x.trim()).filter(Boolean);
  const city = p.kind === 'city' ? p.name : ctx[0] ?? p.name;
  const country = ctx[ctx.length - 1] ?? '';
  return { city, country };
}

/** No masjid nearby: ask the Open Seat team to vouch. Approval gives a single-use Open Seat code. */
function NoMasjidRequest() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const mine = useGetMyHostRequest({ query: { queryKey: getGetMyHostRequestQueryKey(), refetchInterval: 30_000 } });
  const req = mine.data?.request ?? null;
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<PlaceSuggestion | null>(null);
  const [placeText, setPlaceText] = useState('');
  const [masjid, setMasjid] = useState('');
  const [connection, setConnection] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!place || placeText !== place.name) { setErr('Pick your area from the suggestions.'); return; }
    setBusy(true);
    try {
      const { city, country } = placeParts(place);
      await createHostRequest({
        placeName: place.name, city, country, latitude: place.lat, longitude: place.lng,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        nearestMasjid: masjid.trim() || null, connection: connection.trim(),
      });
      await qc.invalidateQueries({ queryKey: getGetMyHostRequestQueryKey() });
      setOpen(false);
    } catch (e2) { setErr(errorText(e2)); } finally { setBusy(false); }
  };
  const useCode = async (code: string) => {
    setBusy(true);
    try {
      await redeemInviteCode({ code });
      qc.invalidateQueries({ queryKey: getGetHostStatusQueryKey() });
      qc.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
      toast({ title: 'You are a host now', description: 'Vouched for by the Open Seat team.' });
    } catch (e2) { toast({ title: 'Could not use the code', description: errorText(e2), variant: 'destructive' }); }
    finally { setBusy(false); }
  };

  return (
    <Panel className="h-full" >
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-secondary text-primary"><Compass className="h-5 w-5" /></span>
      <h2 className="font-display mt-4 text-[1.4rem]">No masjid near me</h2>
      {mine.isLoading ? <SkeletonBlock className="mt-4 h-24" /> : req?.status === 'pending' ? (
        <div className="mt-3 space-y-3" data-testid="host-request-pending">
          <p className="flex items-center gap-2 text-[15px] font-semibold"><Clock3 className="h-4 w-4 text-accent" />Your request is with the Open Seat team</p>
          <p className="text-[15px] leading-relaxed text-muted-foreground">We read every request by hand. This page updates when we have answered.</p>
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1.5 rounded-xl bg-secondary/60 p-4 text-[14px]">
            <dt className="text-muted-foreground">Area</dt><dd>{req.placeName}, {req.city}</dd>
            {req.nearestMasjid && <><dt className="text-muted-foreground">Nearest masjid</dt><dd>{req.nearestMasjid}</dd></>}
          </dl>
        </div>
      ) : req?.status === 'approved' && req.code && !req.codeUsed ? (
        <div className="mt-3 space-y-3" data-testid="host-request-approved">
          <p className="flex items-center gap-2 text-[15px] font-semibold"><CheckCircle2 className="h-4 w-4 text-accent" />Approved. Your code is ready.</p>
          <p className="font-mono-ui rounded-xl bg-secondary px-4 py-3 text-center text-xl tracking-wider" data-testid="text-open-seat-code">{req.code}</p>
          <p className="text-[14px] text-muted-foreground">Guests will see your table as vouched for by the Open Seat team.</p>
          <button className={btnPrimary} disabled={busy} onClick={() => useCode(req.code!)} data-testid="button-use-open-code">{busy ? 'Checking…' : 'Use this code'}</button>
        </div>
      ) : !open ? (
        <div className="mt-1.5 space-y-4">
          {req?.status === 'declined' && (
            <p className="rounded-xl bg-destructive/10 px-4 py-3 text-[14px] text-destructive" data-testid="host-request-declined">
              We couldn’t approve your last request{req.decisionNote ? `: ${req.decisionNote}` : '.'} You can ask again with more detail.
            </p>
          )}
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            No masjid nearby, or yours isn’t on Open Seat yet? Tell us about yourself and the Open Seat team will vouch for you instead.
          </p>
          <button className={btnGhost + ' w-full h-12'} onClick={() => setOpen(true)} data-testid="button-open-host-request">Ask the Open Seat team</button>
        </div>
      ) : (
        <form className="mt-3 space-y-3" onSubmit={submit} data-testid="form-host-request">
          <div>
            <label className={labelCls} htmlFor="hr-area">Your area</label>
            <PlaceSuggest value={placeText} onChange={(v) => { setPlaceText(v); }} onPick={(p) => { setPlace(p); setPlaceText(p.name); }}
              placeholder="Neighbourhood or town" inputClassName={inputCls} ariaLabel="Your area" testId="input-host-request-area" required />
            <p className="mt-1 text-[13px] text-muted-foreground">Area only. Never your street.</p>
          </div>
          <div>
            <label className={labelCls} htmlFor="hr-masjid">Nearest masjid you go to <span className="font-normal text-muted-foreground">(optional)</span></label>
            <input id="hr-masjid" className={inputCls} maxLength={120} value={masjid} onChange={(e) => setMasjid(e.target.value)} placeholder="We may ask them to join Open Seat" />
          </div>
          <div>
            <label className={labelCls} htmlFor="hr-connection">How are you connected to your community?</label>
            <textarea id="hr-connection" required minLength={20} maxLength={600} rows={4} value={connection} onChange={(e) => setConnection(e.target.value)}
              className={cn(inputCls, 'h-auto py-3')} placeholder="For example: I help run the student Islamic society, or I organise a Friday halaqa at home." data-testid="input-host-request-connection" />
          </div>
          {err && <p className="text-sm text-destructive">{err}</p>}
          <div className="flex gap-2">
            <button className={btnPrimary} disabled={busy} data-testid="button-send-host-request">{busy ? 'Sending…' : 'Send to the Open Seat team'}</button>
            <button type="button" className={btnGhost + ' h-12'} onClick={() => setOpen(false)}>Cancel</button>
          </div>
          <p className="flex items-center gap-2 text-[13px] text-muted-foreground"><ShieldCheck className="h-4 w-4" />Only the Open Seat team reads this.</p>
        </form>
      )}
    </Panel>
  );
}
