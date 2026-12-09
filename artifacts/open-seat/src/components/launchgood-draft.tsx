import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ExternalLink, FileText, Info } from 'lucide-react';
import {
  useGetMasjidLaunchGood, getGetMasjidLaunchGoodQueryKey, createLaunchGoodDraft,
  type LaunchGoodDraft, type LaunchGoodDraftSuggestion,
} from '@workspace/api-client-react';
import { Panel, SkeletonBlock, btnPrimary, btnGhost, inputCls, labelCls, errorText } from '@/components/shell';
import { LaunchGoodLogo } from '@/components/launchgood-logo';
import { formatMoney } from '@/components/payments';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Where a LaunchGood campaign is, in LaunchGood's own words, as three steps. */
function stage(status: string): { step: 0 | 1 | 2 | 3; label: string; closed?: boolean } {
  switch (status) {
    case 'not_submitted': return { step: 1, label: 'Draft, not submitted yet' };
    case 'pending_approval':
    case 'in_review': return { step: 2, label: 'Submitted, in LaunchGood’s review' };
    case 'approved': return { step: 2, label: 'Approved, about to go live' };
    case 'active': return { step: 3, label: 'Live on LaunchGood' };
    case 'completed':
    case 'complete_unpaid': return { step: 3, label: 'Finished on LaunchGood' };
    default: return { step: 1, label: `Closed on LaunchGood (${status.replace(/_/g, ' ')})`, closed: true };
  }
}

/**
 * Raise a masjid's Ramadan calendar on LaunchGood. Admins get a draft filled in from the calendar;
 * everyone else sees the campaign only once it is live, with LaunchGood's own totals.
 */
export function LaunchGoodCampaignCard({ masjidId }: { masjidId: string }) {
  const q = useGetMasjidLaunchGood(masjidId, { query: { queryKey: getGetMasjidLaunchGoodQueryKey(masjidId), refetchInterval: 60_000 } });
  if (q.isLoading) return <SkeletonBlock className="h-40" />;
  const d = q.data;
  if (!d) return null;
  if (d.draft) return <DraftStatus draft={d.draft} manage={d.canManage} />;
  if (!d.canManage) return null;
  if (!d.suggestion) {
    return (
      <Panel className="space-y-2">
        <Heading />
        <p className="text-[15px] text-muted-foreground">Every upcoming night is already covered, or the calendar has no nights yet. Add nights above to raise them on LaunchGood.</p>
      </Panel>
    );
  }
  return <DraftForm masjidId={masjidId} s={d.suggestion} configured={d.configured} />;
}

function Heading({ label = 'Raise it on' }: { label?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="flex items-center gap-2 text-[13px] font-semibold text-accent">{label} <LaunchGoodLogo className="h-3.5 text-foreground" /></p>
    </div>
  );
}

function DraftForm({ masjidId, s, configured }: { masjidId: string; s: LaunchGoodDraftSuggestion; configured: boolean }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [title, setTitle] = useState(s.title);
  const [tagline, setTagline] = useState(s.tagline);
  const [story, setStory] = useState(s.description);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    // Open the LaunchGood tab inside the click, so the browser lets it through,
    // then send it to the draft once LaunchGood has made it.
    const tab = configured ? window.open('about:blank', '_blank') : null;
    try {
      const made = await createLaunchGoodDraft(masjidId, { title, tagline, description: story });
      if (tab && made.url && !made.isSample) {
        tab.opener = null;
        tab.location.href = made.url;
      } else {
        tab?.close();
      }
      toast(made.isSample
        ? { title: 'Sample draft made', description: 'LaunchGood isn’t connected here, so nothing was sent.' }
        : { title: 'Your draft is open on LaunchGood', description: 'Everything is filled in. Add the payout account there, then submit it for review.' });
      qc.invalidateQueries({ queryKey: getGetMasjidLaunchGoodQueryKey(masjidId) });
    } catch (e2) {
      tab?.close();
      setErr(errorText(e2));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel data-testid="launchgood-draft-form">
      <Heading />
      <h2 className="font-display mt-1.5 text-[1.35rem]">Ask the wider ummah to cover the rest</h2>
      <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">
        Open Seat fills in a LaunchGood campaign from this calendar: the {s.nights} night{s.nights === 1 ? '' : 's'} still to cover, {shortDate(s.firstDate)} to {shortDate(s.lastDate)}.
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-secondary/70 p-3"><dt className="text-[12px] text-muted-foreground">Goal</dt><dd className="font-mono-ui mt-0.5 text-[1.05rem]" data-testid="text-draft-goal">{formatMoney(s.goalMinor, s.currency)}</dd></div>
        <div className="rounded-xl bg-secondary/70 p-3"><dt className="text-[12px] text-muted-foreground">Nights</dt><dd className="font-mono-ui mt-0.5 text-[1.05rem]">{s.nights}</dd></div>
        <div className="rounded-xl bg-secondary/70 p-3"><dt className="text-[12px] text-muted-foreground">Category</dt><dd className="mt-0.5 text-[15px] font-semibold">Food &amp; water</dd></div>
      </dl>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <div>
          <label className={labelCls} htmlFor="lg-title">Title</label>
          <input id="lg-title" className={inputCls} maxLength={100} required value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label className={labelCls} htmlFor="lg-tagline">One line under the title</label>
          <input id="lg-tagline" className={inputCls} maxLength={255} required value={tagline} onChange={(e) => setTagline(e.target.value)} />
        </div>
        {open ? (
          <div>
            <label className={labelCls} htmlFor="lg-story">The story</label>
            <textarea id="lg-story" rows={9} maxLength={6000} value={story} onChange={(e) => setStory(e.target.value)} className={cn(inputCls, 'h-auto py-3 leading-relaxed')} />
          </div>
        ) : (
          <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-2 text-[14px] font-semibold text-accent hover:underline"><FileText className="h-4 w-4" />Read and edit the story</button>
        )}
        <p className="flex gap-2 rounded-xl bg-secondary/60 p-3 text-[13px] leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          {configured
            ? 'LaunchGood creates it as an unpublished draft in the Open Seat team’s LaunchGood account, with the title, story, goal, category, cover and end date filled in, and opens it in a new tab. Two steps stay on LaunchGood: add the payout account, then submit it for review. Nothing is published or collected before that.'
            : 'LaunchGood isn’t connected on this server, so this makes a sample draft only. Nothing is sent to LaunchGood.'}
        </p>
        {err && <p className="text-sm text-destructive" role="alert">{err}</p>}
        <button className={btnPrimary} disabled={busy} data-testid="button-create-launchgood-draft">{busy ? 'Creating the draft…' : configured ? 'Create it and open LaunchGood' : 'Create the LaunchGood draft'}</button>
      </form>
    </Panel>
  );
}

function DraftStatus({ draft, manage }: { draft: LaunchGoodDraft; manage: boolean }) {
  const st = stage(draft.status);
  const pct = draft.goalMinor ? Math.min(100, Math.round((draft.raisedMinor / draft.goalMinor) * 100)) : 0;
  const steps = ['Drafted', 'Submitted', 'Live'];
  return (
    <Panel className="space-y-4" data-testid="launchgood-draft-status">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading label={draft.live ? 'Also on' : 'Raise it on'} />
        {draft.isSample && <span className="rounded-md bg-[hsl(40_70%_91%)] px-2 py-0.5 text-[12px] font-semibold text-[hsl(30_60%_28%)]">Sample draft</span>}
      </div>
      <div>
        <p className="font-display text-[1.3rem] leading-snug">{draft.title}</p>
        <p className="mt-1 text-[14px] text-muted-foreground">{draft.tagline}</p>
      </div>

      {draft.live ? (
        <div>
          <div className="flex items-baseline justify-between text-[14px]">
            <span><span className="font-mono-ui text-[1.15rem] text-primary">{formatMoney(draft.raisedMinor, draft.currency)}</span> raised of {formatMoney(draft.goalMinor, draft.currency)}</span>
            <span className="text-muted-foreground">{draft.donationCount} supporter{draft.donationCount === 1 ? '' : 's'}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${pct}%` }} /></div>
          <p className="mt-1.5 text-[12px] text-muted-foreground">Totals from LaunchGood{draft.checkedAt ? `, checked ${new Date(draft.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}.</p>
        </div>
      ) : (
        <ol className="grid grid-cols-3 gap-2" aria-label="Campaign progress">
          {steps.map((label, i) => {
            const done = st.step > i + 1 || (st.step === i + 1 && i === 2);
            const current = st.step === i + 1 && !done;
            return (
              <li key={label} className={cn('rounded-xl border p-2.5 text-center text-[13px] font-semibold', done ? 'border-primary bg-primary text-primary-foreground' : current ? 'border-primary/50 bg-card text-foreground' : 'border-border bg-card text-muted-foreground')}>
                {done || (current && i === 0) ? <Check className="mx-auto mb-0.5 h-4 w-4" /> : <span className="mx-auto mb-0.5 block h-4 w-4 rounded-full border border-current opacity-50" />}
                {label}
              </li>
            );
          })}
        </ol>
      )}

      <p className={cn('text-[14px]', st.closed ? 'text-destructive' : 'text-foreground')}>
        <span className="font-semibold">{st.label}.</span>{' '}
        {manage && !draft.live && !st.closed && (draft.isSample
          ? 'LaunchGood isn’t connected here, so nothing was sent.'
          : 'It sits in the Open Seat team’s LaunchGood account. Finish it there (payout account, photos) and submit it for LaunchGood’s review. This card updates by itself.')}
      </p>
      <p className="text-[13px] text-muted-foreground">Goal {formatMoney(draft.goalMinor, draft.currency)} for {draft.nights} night{draft.nights === 1 ? '' : 's'}.</p>
      {draft.url && (draft.live || manage) && (
        <a href={draft.url} target="_blank" rel="noreferrer" className={cn(draft.live || !st.closed ? btnPrimary : btnGhost, 'h-12')} data-testid="link-launchgood-campaign">
          {draft.live ? 'Give on LaunchGood' : st.closed ? 'Open on LaunchGood' : 'Finish it on LaunchGood'}<ExternalLink className="h-4 w-4" />
        </a>
      )}
    </Panel>
  );
}
