import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ArrowLeft, Compass, Loader2, X } from 'lucide-react';
import { demoLogin, listTables, listMyClaims, type DemoLoginInputPersona } from '@workspace/api-client-react';
import { cn } from '@/lib/utils';

/**
 * A guided walk through the product for someone seeing it for the first time (hackathon judges).
 * Each step moves to the right page and, where needed, signs in as a demo account. Nothing is
 * faked: every step uses the same pages, data and rules as normal use.
 */
interface Step {
  title: string;
  body: string;
  /** What the visitor should try on this page. */
  tryIt: string;
  persona?: DemoLoginInputPersona;
  personaLabel?: string;
  go: () => Promise<string> | string;
}

const KEY = 'os-judge-tour';
const listeners = new Set<() => void>();
const read = () => {
  const v = sessionStorage.getItem(KEY);
  return v === null ? null : Number(v);
};
/** True only right after the visitor moves to a step, so a page reload mid-tour doesn't yank them back. */
let entering = false;
const write = (v: number | null) => {
  entering = v !== null;
  if (v === null) sessionStorage.removeItem(KEY);
  else sessionStorage.setItem(KEY, String(v));
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function startJudgeTour() {
  write(0);
}

/** A home table the demo guest can claim (or the one they already hold), so the privacy rule is visible. */
async function guestTablePath(): Promise<string> {
  try {
    const claims = await listMyClaims();
    const held = claims.find((c) => c.status === 'confirmed');
    if (held) return `/tables/${held.tableId}`;
    const tables = await listTables({ city: 'Toronto' });
    const open = tables.filter((t) => t.seatsLeft > 0 && t.status === 'open');
    const pick = open.find((t) => !t.isMasjidIftar) ?? open[0];
    return pick ? `/tables/${pick.id}` : '/tables';
  } catch {
    return '/tables';
  }
}

const STEPS: Step[] = [
  {
    title: 'Find a seat, anywhere the sun is setting',
    body: 'The globe shows tonight’s spare iftar seats. The gold line is where it is maghrib right now, worked out from the clock.',
    tryIt: 'Press “Follow the sunset”, or drag the time slider.',
    go: () => '/tables',
  },
  {
    title: 'Claim a seat in two taps',
    body: 'You are now a demo guest. Tables are Brothers, Sisters or Family only, and a home address stays hidden until the seat is confirmed.',
    tryIt: 'Tap Claim, then look for the address that appears. If this guest already holds a seat, it is shown.',
    persona: 'brother_guest',
    personaLabel: 'Bilal, a guest',
    go: guestTablePath,
  },
  {
    title: 'Sponsor a seat abroad',
    body: 'Two ways to give: PayGood checkout inside the app (sandbox, labelled as a test payment) or a real LaunchGood campaign with live totals.',
    tryIt: 'On the Kampala table press “Sponsor 2 seats”, pick PayGood, and pay with the sandbox test card.',
    go: () => '/virtual-seats',
  },
  {
    title: 'Follow the money',
    body: 'You are now the admin. Every pledge, receipt and signed PayGood webhook is listed here. A forged webhook is rejected.',
    tryIt: 'Open a pledge, or press “Send test webhook” to watch one arrive.',
    persona: 'admin',
    personaLabel: 'the Open Seat admin',
    go: () => '/settings#payments',
  },
  {
    title: 'Served means served',
    body: 'A seat is only marked served when the partner masjid confirms the meals. The sponsor’s page lights up the moment that happens.',
    tryIt: 'Under “Partner meal confirmation”, enter a number and press Confirm served. Then open one of your pledges.',
    persona: 'admin',
    personaLabel: 'the Open Seat admin',
    go: () => '/virtual-seats',
  },
];

export function JudgeTour() {
  const step = useSyncExternalStore(subscribe, read, () => null);
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [min, setMin] = useState(false);

  // Entering a step: switch account if needed, then go to its page.
  useEffect(() => {
    if (step === null) return;
    const s = STEPS[step];
    if (!s || !entering) return;
    entering = false;
    let cancelled = false;
    (async () => {
      setBusy(true);
      setNote('');
      if (s.persona) {
        try {
          await demoLogin({ persona: s.persona });
          await qc.invalidateQueries();
        } catch {
          if (!cancelled) setNote('Demo accounts are switched off here, so sign in yourself for this step.');
        }
      }
      const path = await s.go();
      if (cancelled) return;
      navigate(path);
      setBusy(false);
      setMin(false);
    })();
    return () => { cancelled = true; };
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  if (step === null) return null;
  const s = STEPS[step];
  if (!s) return null;
  const last = step === STEPS.length - 1;

  if (min) {
    return (
      <button
        onClick={() => setMin(false)}
        className="fixed bottom-[84px] right-3 z-50 inline-flex items-center gap-2 rounded-full bg-[#14142b] px-4 py-2.5 text-sm font-semibold text-[#fdf4e3] shadow-xl ring-1 ring-white/15 md:bottom-5 md:right-5"
        data-testid="tour-reopen"
      >
        <Compass className="h-4 w-4 text-[#f4a940]" />Tour · {step + 1}/{STEPS.length}
      </button>
    );
  }

  return (
    <aside
      role="dialog"
      aria-label="Guided tour"
      className="fixed inset-x-3 bottom-[84px] z-50 mx-auto max-w-md rounded-3xl bg-[#14142b] p-4 text-[#fdf4e3] shadow-2xl ring-1 ring-white/15 md:inset-x-auto md:bottom-5 md:right-5 md:w-[380px]"
      data-testid="judge-tour"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#f4a940]">
          <Compass className="h-3.5 w-3.5" />Tour · {step + 1} of {STEPS.length}
        </p>
        <div className="flex items-center gap-1">
          <button onClick={() => setMin(true)} className="rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#c9c6e4] hover:bg-white/10" data-testid="tour-hide">Hide</button>
          <button onClick={() => write(null)} aria-label="End tour" className="grid h-7 w-7 place-items-center rounded-full text-[#c9c6e4] hover:bg-white/10" data-testid="tour-end">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <h2 className="font-display mt-2 text-lg leading-tight sm:text-xl">{s.title}</h2>
      <p className="mt-1.5 hidden text-[13px] leading-relaxed text-[#c9c6e4] sm:block">{s.body}</p>
      <p className="mt-2 rounded-2xl bg-white/[0.07] px-3 py-2 text-[13px] leading-relaxed"><span className="font-semibold text-[#f4a940]">Try it: </span>{s.tryIt}</p>
      {s.personaLabel && !note && <p className="mt-2 text-[11px] text-[#9d99c4]">Signed in as {s.personaLabel} (demo account).</p>}
      {note && <p className="mt-2 text-[11px] text-[#f7b6c2]">{note}</p>}
      <div className="mt-3 flex items-center gap-2">
        <div className="flex flex-1 gap-1" aria-hidden>
          {STEPS.map((_, i) => <span key={i} className={cn('h-1 flex-1 rounded-full', i <= step ? 'bg-[#f4a940]' : 'bg-white/15')} />)}
        </div>
        {step > 0 && (
          <button onClick={() => write(step - 1)} disabled={busy} className="grid h-9 w-9 place-items-center rounded-full border border-white/20 disabled:opacity-50" aria-label="Previous step" data-testid="tour-back">
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}
        <button
          onClick={() => write(last ? null : step + 1)}
          disabled={busy}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#f4a940] px-4 text-sm font-semibold text-[#14142b] disabled:opacity-60"
          data-testid="tour-next"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : last ? 'Finish' : <>Next <ArrowRight className="h-4 w-4" /></>}
        </button>
      </div>
    </aside>
  );
}
