import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Link } from 'wouter';
import {
  ArrowDown, ArrowRight, BadgeCheck, Home, Check, ChevronLeft, Clock, DoorOpen, Hammer, HandHeart, HeartHandshake,
  Lock, MapPin, Minus, Package, QrCode, ScanLine, ShieldCheck, UserRound, Users, UtensilsCrossed, Map as MapIcon,
} from 'lucide-react';
import { TablePoster } from '@/cinema/Poster';
import { usePrefersReducedMotion } from '@/cinema/support';
import { LogoMark, btnPrimary } from '@/components/shell';
import { cn } from '@/lib/utils';
import './after-ramadan.css';

/**
 * After Ramadan: how Open Seat moves from iftar tables to masjid initiatives.
 * A demo story page. The numbers on the phone mocks are sample figures for one
 * masjid network in Toronto; nothing here reads or writes the API.
 */

const MASJID = 'Masjid Al-Noor';
const INK = 'hsl(188 60% 5%)';

/* ------------------------------------------------------------------ */
/* Small shared pieces                                                 */
/* ------------------------------------------------------------------ */

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/** Two states in one place: the active one shows, the other fades out. */
function Swap({ on, a, b, className }: { on: boolean; a: ReactNode; b: ReactNode; className?: string }) {
  return (
    <span className={cn('ar-swap', className)}>
      <span data-on={!on} aria-hidden={on}>{a}</span>
      <span data-on={on} aria-hidden={!on}>{b}</span>
    </span>
  );
}

/** The lit part of the moon for a lunar phase f (0 new, 0.5 full, 1 new). */
function moonPath(f: number, r = 50) {
  const waxing = f < 0.5;
  const k = Math.cos(2 * Math.PI * f);
  const rx = Math.max(0.5, Math.abs(k) * r);
  const limb = waxing ? 1 : 0;
  const term = waxing ? (k > 0 ? 0 : 1) : (k > 0 ? 1 : 0);
  return `M0 ${-r} A${r} ${r} 0 0 ${limb} 0 ${r} A${rx} ${r} 0 0 ${term} 0 ${-r}Z`;
}

function Moon({ phase, className }: { phase: number; className?: string }) {
  return (
    <svg viewBox="-56 -56 112 112" className={cn('ar-moon-glow', className)} aria-hidden>
      <circle r="50" fill="hsl(188 30% 14%)" />
      <path d={moonPath(phase)} fill="hsl(42 90% 82%)" />
    </svg>
  );
}

function Lantern({ lit, className }: { lit: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 12 22" className={cn('ar-lantern', lit && 'is-lit', className)} aria-hidden>
      <path d="M6 0v3" stroke="currentColor" strokeWidth="1.2" />
      <path d="M3.5 3h5l1.5 3.5v9L8.5 19h-5L2 15.5v-9z" fill="currentColor" />
      <path d="M4 21h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** An iPhone frame with live HTML inside, sized by its width. */
function Phone({ children, className, time = '9:41', dark = false }: { children: ReactNode; className?: string; time?: string; dark?: boolean }) {
  return (
    <div className={cn('relative rounded-[16%/7.4%] bg-[#1b2022] p-[3.2%] shadow-[0_50px_90px_-35px_rgba(0,0,0,.85),inset_0_0_0_1.5px_#58656a]', className)}>
      <div className={cn('ar-screen relative aspect-[1206/2622] overflow-hidden rounded-[13.5%/6.2%]', dark ? 'bg-[hsl(188_60%_7%)]' : 'bg-[hsl(150_14%_97%)]')}>
        <div className={cn('ar-ui absolute inset-0 flex flex-col', dark ? 'text-[hsl(150_14%_97%)]' : 'text-[hsl(187_69%_15%)]')}>
          <div className="flex h-[3.4em] shrink-0 items-center justify-between px-[1.9em] pt-[.5em] text-[.95em] font-semibold">
            <span className="font-mono-ui">{time}</span>
            <span className="flex items-end gap-[.18em]" aria-hidden>
              {[0.45, 0.65, 0.85, 1].map((h) => <span key={h} className="w-[.22em] rounded-sm bg-current" style={{ height: `${h * 0.75}em` }} />)}
              <span className="ml-[.35em] h-[.85em] w-[1.6em] rounded-[.25em] border border-current p-[.1em]"><span className="block h-full w-3/4 rounded-[.12em] bg-current" /></span>
            </span>
          </div>
          <div className="relative min-h-0 flex-1">{children}</div>
        </div>
        <span aria-hidden className="absolute left-1/2 top-[1.3%] h-[4.2%] w-[31%] -translate-x-1/2 rounded-full bg-black" />
      </div>
    </div>
  );
}

function AppBar({ right }: { right: ReactNode }) {
  return (
    <div className="flex items-center justify-between px-[1.2em]">
      <span className="flex items-center gap-[.45em] text-[1.15em] font-semibold tracking-[-0.03em]">
        <LogoMark className="h-[1.55em] w-[1.55em]" />Open Seat
      </span>
      <span className="text-[.85em] text-[hsl(186_20%_38%)]">{right}</span>
    </div>
  );
}

function Stat({ value, label, className }: { value: ReactNode; label: ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-[.7em] bg-white/10 px-[.5em] py-[.55em] text-center', className)}>
      <div className="font-mono-ui whitespace-nowrap text-[1.05em]">{value}</div>
      <div className="mt-[.1em] text-[.72em] opacity-70">{label}</div>
    </div>
  );
}

function Seats({ total, taken, mine = -1, className }: { total: number; taken: number; mine?: number; className?: string }) {
  return (
    <div className={cn('flex flex-wrap gap-[.32em]', className)} aria-label={`${taken} of ${total} taken`}>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cn('ar-dot h-[.75em] w-[.75em] rounded-full', i < taken ? 'is-on bg-[hsl(36_90%_62%)] shadow-[0_0_.45em_hsl(36_95%_60%/.7)]' : 'bg-white/20', i === mine && 'bg-white shadow-[0_0_.5em_white]')}
        />
      ))}
    </div>
  );
}

/** The app's floating tab bar. After Ramadan, Seats becomes Initiatives. */
function TabBar({ after, active = 0 }: { after: boolean; active?: number }) {
  const tabs: [ReactNode, ReactNode][] = [
    [<Home className="h-[1.9em] w-[1.9em]" />, 'Tonight'],
    [<Swap on={after} a={<UtensilsCrossed className="h-[1.9em] w-[1.9em]" />} b={<Users className="h-[1.9em] w-[1.9em]" />} />, <Swap on={after} a="Seats" b="Initiatives" />],
    [<HeartHandshake className="h-[1.9em] w-[1.9em]" />, 'Give'],
    [<UserRound className="h-[1.9em] w-[1.9em]" />, 'Account'],
  ];
  return (
    <div className="absolute inset-x-[.8em] bottom-[1em] flex justify-around rounded-[1.5em] bg-[hsl(188_60%_8%/.94)] px-[.4em] py-[.6em] text-white shadow-[0_.8em_1.6em_-.6em_rgba(0,0,0,.5)]" aria-hidden>
      {tabs.map(([icon, label], i) => (
        <span key={i} className={cn('flex flex-col items-center gap-[.2em] text-[.66em] font-medium', i === active ? 'text-[hsl(36_88%_66%)]' : 'text-white/65')}>{icon}{label}</span>
      ))}
    </div>
  );
}

function NearbyRow({ icon: Icon, title, meta }: { icon: ComponentType<{ className?: string }>; title: ReactNode; meta: ReactNode }) {
  return (
    <div className="flex items-center gap-[.65em] rounded-[.9em] border border-[hsl(160_14%_88%)] bg-white px-[.8em] py-[.6em]">
      <span className="grid h-[2em] w-[2em] shrink-0 place-items-center rounded-[.6em] bg-[hsl(156_14%_93%)] text-[hsl(187_88%_19%)]"><Icon className="h-[1.05em] w-[1.05em]" /></span>
      <span className="min-w-0 flex-1 text-[.86em] font-semibold leading-tight">{title}</span>
      <span className="shrink-0 font-mono-ui text-[.74em] text-[hsl(186_20%_38%)]">{meta}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 1. Hero                                                             */
/* ------------------------------------------------------------------ */

function Hero() {
  return (
    <section className="ar-bleed relative isolate flex min-h-[calc(100svh-5rem)] items-center overflow-hidden text-[hsl(150_14%_97%)] md:min-h-[calc(100svh-4rem)]" data-enter data-testid="section-hero" style={{ background: INK }}>
      <TablePoster className="opacity-90" />
      <div aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,hsl(188_60%_5%/.55)_0%,hsl(188_60%_5%/.82)_55%,hsl(188_60%_5%)_100%)] md:bg-[linear-gradient(90deg,hsl(188_60%_5%/.94)_0%,hsl(188_60%_5%/.75)_42%,hsl(188_60%_5%/.1)_78%),linear-gradient(180deg,transparent_70%,hsl(188_60%_5%)_100%)]" />
      <div className="relative mx-auto w-full max-w-6xl px-5 py-16 md:px-6">
        <div className="max-w-2xl">
          <p className="rise flex items-center gap-2 text-[14px] font-semibold text-[hsl(36_88%_66%)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--sun))]" aria-hidden />After Ramadan
          </p>
          <h1 className="rise rise-1 font-display mt-3 text-[2.7rem] leading-[1.02] md:text-[4rem] lg:text-[4.6rem]">
            Thirty nights at the table. Then a place in your masjid's work.
          </h1>
          <p className="rise rise-2 mt-5 max-w-xl text-[16px] leading-relaxed text-white/75 md:text-[18px]">
            For thirty nights Open Seat fills iftar tables. From day thirty-one, the same hosts, guests and vouches turn to what the masjid needs: shifts to cover, coats to collect, skills to lend and repairs to fund.
          </p>
          <ol className="rise rise-3 mt-7 grid max-w-xl grid-cols-3 divide-x divide-white/15 rounded-2xl border border-white/15 bg-white/5 backdrop-blur-sm">
            {[['Nights 1–30', 'Iftar tables'], ['Eid', 'The handover'], ['Day 31 on', 'Initiatives']].map(([k, v]) => (
              <li key={k} className="px-4 py-3">
                <p className="font-mono-ui text-[13px] text-[hsl(36_88%_66%)] md:text-[15px]">{k}</p>
                <p className="mt-0.5 text-[13px] text-white/75 md:text-[14px]">{v}</p>
              </li>
            ))}
          </ol>
          <div className="rise rise-4 mt-7 flex flex-col gap-2.5 sm:flex-row">
            <a href="#nights" className={cn(btnPrimary, 'bg-[hsl(var(--sun))] text-[hsl(188_60%_8%)] hover:-translate-y-0.5 hover:bg-[hsl(36_88%_66%)] sm:w-auto sm:px-7')} data-testid="button-watch-nights">
              Watch the thirty nights <ArrowDown className="h-4 w-4" />
            </a>
            <a href="#initiative" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/20 px-6 text-[15px] font-semibold text-white transition-[transform,background-color] duration-150 hover:-translate-y-0.5 hover:bg-white/10 active:scale-[0.98]" data-testid="button-try-initiative">
              Try the initiative screen
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 2. The thirty nights: a scroll-driven stage                         */
/* ------------------------------------------------------------------ */

const NIGHTS_END = 0.6;
const EID_END = 0.78;
type Beat = 'nights' | 'eid' | 'after';

const MARKS: { label: string; at: number }[] = [
  { label: 'Night 1', at: 0 },
  { label: 'Night 15', at: 0.29 },
  { label: 'Night 30', at: 0.585 },
  { label: 'Eid', at: 0.69 },
  { label: 'Day 31', at: 0.93 },
];

/** Iftar time in Toronto for night n of Ramadan 2027: 5:32 PM on night 1, 6:12 PM on night 30. */
function maghrib(n: number) {
  const mins = 17 * 60 + 32 + Math.round(((n - 1) * 40) / 29);
  const h = Math.floor(mins / 60) - 12;
  return `${h}:${String(mins % 60).padStart(2, '0')} PM`;
}
const nightDate = (n: number) => new Date(2027, 1, 7 + n).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function useStageProgress(section: React.RefObject<HTMLElement | null>, stage: React.RefObject<HTMLElement | null>, active: boolean) {
  const [p, setP] = useState(0);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      const el = section.current;
      const st = stage.current;
      if (!el || !st) return;
      const top = parseFloat(getComputedStyle(st).top) || 0;
      const r = el.getBoundingClientRect();
      const span = r.height - st.offsetHeight;
      setP(span > 0 ? clamp((top - r.top) / span) : 0);
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
    };
  }, [active, section, stage]);
  return p;
}

function ThirtyNights() {
  const reduced = usePrefersReducedMotion();
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const scrolled = useStageProgress(section, stage, !reduced);
  const [manual, setManual] = useState(0.585);
  const p = reduced ? manual : scrolled;

  const nf = clamp(p / NIGHTS_END) * 30; // 0..30, continuous
  const night = Math.min(30, Math.floor(nf) + 1);
  const beat: Beat = p < NIGHTS_END ? 'nights' : p < EID_END ? 'eid' : 'after';
  const within = beat === 'nights' ? nf - Math.floor(nf) : 1;
  const seatsTonight = beat === 'nights' ? Math.round(clamp(within * 1.25) * 12) : 12;
  const lit = beat === 'nights' ? Math.max(1, Math.floor(nf) + (within > 0.8 ? 1 : 0)) : 30;
  const done = Math.min(30, nf);
  const followed = p > 0.69;

  const jump = (at: number) => {
    if (reduced) { setManual(at); return; }
    const el = section.current;
    const st = stage.current;
    if (!el || !st) return;
    const top = parseFloat(getComputedStyle(st).top) || 0;
    const span = el.offsetHeight - st.offsetHeight;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - top + at * span + 2, behavior: 'smooth' });
  };

  const eyebrow = beat === 'nights' ? `Ramadan · night ${String(night).padStart(2, '0')} of 30` : beat === 'eid' ? 'Eid morning · March 10' : 'Day 31 onward';
  const heading = { nights: 'Every night, the tables fill.', eid: 'Ramadan ends. The masjid keeps its people.', after: 'The same seats, opened on the masjid’s work.' }[beat];
  const lede = {
    nights: 'Hosts open seats, their masjid vouches for them, and guests walk in with a pass. By the last night the city has eaten together thirty times.',
    eid: `Everyone who hosted, ate or gave hears from ${MASJID} once: what this Ramadan did together, and an invitation to follow what comes next.`,
    after: 'The iftar table becomes Saturday’s food bank. Seats become roles, the pass checks volunteers in, and vouching covers who can drive or teach.',
  }[beat];

  return (
    <section
      id="nights"
      ref={section}
      aria-labelledby="nights-heading"
      className="ar-bleed relative scroll-mt-0 text-[hsl(150_14%_97%)]"
      style={{ background: INK, height: reduced ? 'auto' : '430vh' }}
      data-testid="section-nights"
    >
      <div ref={stage} className={cn('top-0 flex h-[100svh] flex-col overflow-hidden md:top-16 md:h-[calc(100svh-4rem)]', reduced ? 'relative' : 'sticky')}>
        {/* Sky: night ink, warm dawn for Eid, deep teal for the days after. */}
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(1px_1px_at_12%_18%,hsl(0_0%_100%/.55),transparent),radial-gradient(1px_1px_at_32%_9%,hsl(0_0%_100%/.4),transparent),radial-gradient(1.5px_1.5px_at_58%_22%,hsl(0_0%_100%/.5),transparent),radial-gradient(1px_1px_at_76%_12%,hsl(0_0%_100%/.45),transparent),radial-gradient(1px_1px_at_88%_30%,hsl(0_0%_100%/.35),transparent),radial-gradient(1px_1px_at_22%_40%,hsl(0_0%_100%/.3),transparent)]" />
        <div aria-hidden className="ar-sky absolute inset-0 bg-[radial-gradient(ellipse_at_30%_100%,hsl(30_85%_55%/.35),transparent_60%),radial-gradient(ellipse_at_80%_0%,hsl(36_90%_70%/.18),transparent_55%)]" style={{ opacity: beat === 'eid' ? 1 : 0 }} />
        <div aria-hidden className="ar-sky absolute inset-0 bg-[radial-gradient(ellipse_at_70%_20%,hsl(187_60%_28%/.65),transparent_65%),linear-gradient(180deg,hsl(187_70%_12%),hsl(188_60%_6%))]" style={{ opacity: beat === 'after' ? 1 : 0 }} />

        <div className="relative mx-auto grid min-h-0 w-full max-w-6xl flex-1 grid-cols-1 items-center gap-4 px-5 pt-6 md:px-6 lg:grid-cols-12 lg:gap-10 lg:pt-0">
          <div className="lg:col-span-6">
            <div className="flex items-center gap-4">
              <Moon phase={beat === 'nights' ? (nf + 0.6) / 30.4 : 0.1} className="h-11 w-11 shrink-0 md:h-16 md:w-16" />
              <p className="font-mono-ui text-[13px] text-[hsl(36_88%_66%)] md:text-[15px]" data-testid="text-beat" aria-live="off">{eyebrow}</p>
            </div>
            <h2 id="nights-heading" className="font-display mt-4 text-[1.75rem] leading-[1.06] md:mt-6 md:text-[3rem]">{heading}</h2>
            <p className="mt-4 hidden max-w-lg text-[16px] leading-relaxed text-white/70 lg:block">{lede}</p>

            <div className="mt-4 grid grid-cols-4 gap-px overflow-hidden rounded-2xl border border-white/12 bg-white/10 md:mt-7">
              {[
                ['Tables set', fmt(done * 14)],
                ['Seats filled', fmt(done * 41.34)],
                ['Hosts', fmt(85 * (1 - (1 - done / 30) ** 2))],
                ['Seats given', fmt(done * 9)],
              ].map(([k, v]) => (
                <div key={k} className="bg-[hsl(188_60%_6%/.85)] px-3 py-2.5 md:px-4 md:py-3.5">
                  <p className="text-[11px] text-white/60 md:text-[12px]">{k}</p>
                  <p className="font-mono-ui mt-0.5 text-[1rem] md:text-[1.5rem]">{v}</p>
                </div>
              ))}
            </div>

            <div className={cn('ar-lanterns mt-5 hidden items-end gap-[5px] md:flex', beat !== 'nights' && 'is-eid')} aria-label={`${lit} of 30 nights lit`}>
              {Array.from({ length: 30 }, (_, i) => <Lantern key={i} lit={i < lit} className="h-6 w-3" />)}
            </div>
          </div>

          <div className="flex min-h-0 justify-center lg:col-span-6">
            <Phone className="h-auto w-[min(62vw,calc((100svh-24rem)*.47))] md:w-[min(42vw,calc((100svh-15rem)*.47),340px)] lg:w-[min(30vw,calc((100svh-11rem)*.47),360px)]" time={beat === 'after' ? '8:40' : beat === 'eid' ? '9:05' : maghrib(night).replace(' PM', '')}>
              <StoryScreen beat={beat} night={night} seats={seatsTonight} followed={followed} />
            </Phone>
          </div>
        </div>

        {/* Timeline: the presenter can jump to any beat. */}
        <div className="relative mx-auto w-full max-w-6xl px-5 pb-[calc(env(safe-area-inset-bottom)+5.5rem)] pt-3 md:px-6 md:pb-6">
          <div className="relative h-1 overflow-hidden rounded-full bg-white/12">
            <span className="absolute inset-y-0 left-0 rounded-full bg-[hsl(var(--sun))]" style={{ width: `${p * 100}%` }} />
          </div>
          <div className="mt-2 flex justify-between">
            {MARKS.map((m) => {
              const on = m.label.startsWith('Night') ? beat === 'nights' && Math.abs(m.at - p) < 0.15 : m.label === 'Eid' ? beat === 'eid' : beat === 'after';
              return (
                <button key={m.label} type="button" onClick={() => jump(m.at)} className={cn('h-11 rounded-lg px-1.5 text-[12px] font-semibold transition-colors md:px-3 md:text-[13px]', on ? 'text-[hsl(36_88%_66%)]' : 'text-white/55 hover:text-white')} data-testid={`button-jump-${m.label.toLowerCase().replace(' ', '-')}`}>
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

/** The phone during the story: the iftar table, the Eid message, then the initiative. */
function StoryScreen({ beat, night, seats, followed }: { beat: Beat; night: number; seats: number; followed: boolean }) {
  const after = beat === 'after';
  const rows: [ComponentType<{ className?: string }>, ReactNode, ReactNode][] = [
    [ShieldCheck, <Swap on={after} a="Vouched for by" b="Run by" />, <Swap on={after} a={MASJID} b={`${MASJID}, with a volunteer lead`} />],
    [UtensilsCrossed, <Swap on={after} a="On the table" b="The work" />, <Swap on={after} a="Dates, lentil soup, rice and chicken" b="Pack and hand out 200 food boxes" />],
    [Lock, <Swap on={after} a="House notes" b="Who can join" />, <Swap on={after} a="Sisters’ hall is upstairs" b="Drivers need a vouch" />],
  ];
  return (
    <>
      <div className="ar-layer absolute inset-0 flex flex-col" data-on={beat !== 'eid'}>
        <AppBar right={<Swap on={after} a={`Night ${night}`} b="Following 3" />} />
        <div className="mx-[1em] mt-[.9em] rounded-[1.1em] bg-[hsl(187_88%_19%)] p-[1em] text-white">
          <div className="flex items-center gap-[.5em] text-[.78em] font-semibold">
            <span className="rounded-[.4em] bg-white/15 px-[.5em] py-[.15em]"><Swap on={after} a="Masjid iftar" b="Show up" /></span>
            <span className="text-[hsl(36_88%_66%)]"><Swap on={after} a="Open table" b="Initiative" /></span>
          </div>
          <p className="mt-[.45em] text-[1.65em] font-medium leading-[1.05] tracking-[-0.03em]"><Swap on={after} a={`${MASJID} iftar`} b="Saturday food bank" /></p>
          <p className="mt-[.2em] flex items-center gap-[.3em] text-[.82em] opacity-70"><MapPin className="h-[1em] w-[1em]" />Scarborough</p>
          <div className="mt-[.8em] grid grid-cols-3 gap-[.4em]">
            <Stat value={<Swap on={after} a={maghrib(night)} b="9:00 AM" />} label={<Swap on={after} a="Iftar" b="Starts" />} />
            <Stat value={<Swap on={after} a={<span className="text-[hsl(36_88%_66%)]">{12 - seats}/12</span>} b={<span className="text-[hsl(36_88%_66%)]">5/12</span>} />} label={<Swap on={after} a="Seats left" b="Roles left" />} />
            <Stat value={<Swap on={after} a={nightDate(night)} b="Apr 10" />} label="Date" />
          </div>
          <Seats total={12} taken={after ? 7 : seats} className="mt-[.85em]" />
        </div>
        <div className="mx-[1em] mt-[.7em] space-y-[.75em] rounded-[1.1em] border border-[hsl(160_14%_88%)] bg-white p-[1em]">
          {rows.map(([Icon, k, v], i) => (
            <div key={i} className="flex gap-[.6em]">
              <Icon className="mt-[.15em] h-[1.05em] w-[1.05em] shrink-0 text-[hsl(186_20%_38%)]" />
              <div className="min-w-0">
                <p className="text-[.74em] text-[hsl(186_20%_38%)]">{k}</p>
                <p className="text-[.9em] leading-snug">{v}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="mx-[1em] mt-[.7em] flex items-center gap-[.7em] rounded-[1.1em] bg-[hsl(187_88%_19%)] p-[.9em] text-white">
          <div className="min-w-0 flex-1">
            <p className="text-[.74em] opacity-75"><Swap on={after} a="Seat pass · party of 2" b="Volunteer pass · Packers" /></p>
            <p className="truncate text-[1em] font-medium"><Swap on={after} a={`${MASJID} iftar`} b="Check in at 8:50 AM" /></p>
          </div>
          <span className="grid h-[2.6em] w-[2.6em] place-items-center rounded-[.6em] bg-white text-[hsl(187_88%_19%)]"><QrCode className="h-[1.6em] w-[1.6em]" /></span>
        </div>
        <p className="mx-[1.2em] mt-[1em] text-[.74em] font-semibold text-[hsl(186_20%_38%)]"><Swap on={after} a="Also tonight near you" b="More from your masjids" /></p>
        <div className="mx-[1em] mt-[.45em] space-y-[.45em]">
          <NearbyRow icon={after ? Package : UtensilsCrossed} title={<Swap on={after} a="Scarborough Islamic Centre" b="Winter coat drive" />} meta={<Swap on={after} a="18 seats" b="102/160" />} />
          <NearbyRow icon={after ? Hammer : DoorOpen} title={<Swap on={after} a="A family table in Malvern" b="The new hall" />} meta={<Swap on={after} a="3 seats" b="2 skills" />} />
        </div>
        <TabBar after={after} active={after ? 1 : 0} />
      </div>

      <div className="ar-layer absolute inset-0 flex flex-col" data-on={beat === 'eid'}>
        <AppBar right="Mar 10" />
        <div className="relative mx-[1em] mt-[.9em] overflow-hidden rounded-[1.2em] bg-[hsl(188_60%_8%)] p-[1.1em] text-white">
          <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_at_80%_0%,hsl(36_90%_62%/.35),transparent_60%)]" />
          <div className="relative">
            <Moon phase={0.1} className="h-[2.6em] w-[2.6em]" />
            <p className="mt-[.7em] flex items-center gap-[.3em] text-[.78em] text-white/70"><BadgeCheck className="h-[1.1em] w-[1.1em] text-[hsl(36_88%_66%)]" />From {MASJID}</p>
            <p className="mt-[.2em] text-[2em] font-medium leading-none tracking-[-0.03em]">Eid Mubarak</p>
            <p className="mt-[.6em] text-[.88em] leading-snug text-white/75">This Ramadan, our community shared iftar thirty times. Thank you for every seat.</p>
            <div className="mt-[.9em] grid grid-cols-3 gap-[.4em]">
              <Stat value="30" label="Iftars" />
              <Stat value="1,240" label="Seats" />
              <Stat value="85" label="Hosts" />
            </div>
          </div>
        </div>
        <div className={cn('mx-[1em] mt-[.8em] flex h-[3em] items-center justify-center gap-[.4em] rounded-[.8em] text-[.95em] font-semibold transition-colors duration-500', followed ? 'bg-[hsl(156_14%_90%)] text-[hsl(187_88%_19%)]' : 'bg-[hsl(187_88%_19%)] text-white')}>
          <Swap on={followed} a={`Follow ${MASJID}`} b={<span className="inline-flex items-center gap-[.3em]"><Check className="h-[1.1em] w-[1.1em]" />Following</span>} />
        </div>
        <div className="mx-[1em] mt-[.8em] rounded-[1.1em] border border-[hsl(160_14%_88%)] bg-white p-[1em]">
          <p className="text-[.74em] text-[hsl(186_20%_38%)]">Next from the masjid</p>
          <p className="mt-[.15em] text-[1.05em] font-medium">Saturday food bank</p>
          <p className="text-[.82em] text-[hsl(186_20%_38%)]">Apr 10 · 12 roles open</p>
        </div>
        <TabBar after={false} />
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 3. Same app, new work: the mapping                                  */
/* ------------------------------------------------------------------ */

const MAP_ROWS: { icon: ComponentType<{ className?: string }>; before: string; after: string }[] = [
  { icon: UtensilsCrossed, before: 'A table with 4 open seats', after: 'An initiative with 4 open roles' },
  { icon: DoorOpen, before: 'Host', after: 'The masjid, or a volunteer lead it names' },
  { icon: UserRound, before: 'Guest takes a seat', after: 'A member takes a role, shift or pledge' },
  { icon: ScanLine, before: 'Door scan of the pass', after: 'Check-in at the shift or event' },
  { icon: ShieldCheck, before: 'Vouching for hosts', after: 'Vouching for volunteers, for youth work, home visits and anything with money' },
  { icon: HeartHandshake, before: 'Give a seat', after: 'Fund an initiative' },
  { icon: MapIcon, before: 'Map of iftars', after: 'Map of initiatives near you' },
];

function Mapping() {
  return (
    <section aria-labelledby="map-heading" className="px-5 pt-20 md:px-0 md:pt-28" data-testid="section-mapping">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-4">
          <p className="text-[14px] font-semibold text-accent">Nothing new to learn</p>
          <h2 id="map-heading" className="font-display mt-2 text-[2rem] leading-[1.05] md:text-[2.8rem]">Every part of the iftar app has a job after Eid.</h2>
          <p className="mt-4 text-[16px] leading-relaxed text-muted-foreground">Hosts, guests and masjids already know how a seat works. An initiative works the same way, so the people who joined in Ramadan can help on day thirty-one without learning anything new.</p>
        </div>
        <div className="lg:col-span-8">
          <div className="overflow-hidden rounded-3xl border border-border bg-card">
            <div className="grid grid-cols-[1fr_auto_1.35fr] items-center gap-3 border-b border-border bg-secondary/60 px-4 py-3 text-[13px] font-semibold md:px-6">
              <span className="flex items-center gap-2"><Moon phase={0.25} className="h-4 w-4" />Ramadan</span>
              <span className="w-5" />
              <span className="text-primary">After Ramadan</span>
            </div>
            <ul>
              {MAP_ROWS.map(({ icon: Icon, before, after }) => (
                <li key={before} className="group grid grid-cols-[1fr_auto_1.35fr] items-center gap-3 border-b border-border px-4 py-3.5 transition-colors last:border-0 hover:bg-secondary/50 md:px-6 md:py-4">
                  <span className="flex items-center gap-3 text-[14px] text-muted-foreground md:text-[15px]">
                    <span className="hidden h-9 w-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary sm:grid"><Icon className="h-4 w-4" /></span>
                    {before}
                  </span>
                  <ArrowRight className="h-4 w-4 text-[hsl(var(--sun))] transition-transform duration-200 group-hover:translate-x-1" />
                  <span className="text-[14px] font-semibold leading-snug md:text-[15px]">{after}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 4. The masjid initiative screen: live and tappable                  */
/* ------------------------------------------------------------------ */

type Way = 'show' | 'bring' | 'skill' | 'give';

const WAYS: { id: Way; icon: ComponentType<{ className?: string }>; label: string; line: string; title: string }[] = [
  { id: 'show', icon: Users, label: 'Show up', line: 'Take a role on a shift. Your pass checks you in.', title: 'Saturday food bank' },
  { id: 'bring', icon: Package, label: 'Bring', line: 'Pledge the things on the list, then drop them off.', title: 'Winter coat drive' },
  { id: 'skill', icon: Hammer, label: 'Lend a skill', line: 'Offer what you do for a living, for a few hours.', title: 'The new hall' },
  { id: 'give', icon: HandHeart, label: 'Give', line: 'Fund the work, with the receipt from the masjid.', title: 'Wudu area repair' },
];

type Slot = { name: string; note: string; total: number; taken: number; vouch?: boolean };
type Item = { name: string; have: number; need: number };

const START = {
  show: [
    { name: 'Packers', note: 'In the hall, 9 to 12', total: 6, taken: 4 },
    { name: 'Drivers', note: 'Boxes to 40 homes', total: 4, taken: 2, vouch: true },
    { name: 'Interpreters', note: 'Somali or Arabic', total: 2, taken: 1 },
  ] as Slot[],
  bring: [
    { name: 'Adult coats', have: 52, need: 80 },
    { name: 'Children’s coats', have: 19, need: 40 },
    { name: 'Blankets', have: 31, need: 40 },
  ] as Item[],
  skill: [
    { name: 'Accountant', note: 'Budget and filings, 3 hours', total: 1, taken: 0 },
    { name: 'Electrician', note: 'Licensed, one weekend', total: 2, taken: 1, vouch: true },
    { name: 'Designer', note: 'Signs and the opening poster', total: 1, taken: 0 },
  ] as Slot[],
  give: { raised: 2860, goal: 4000, givers: 64 },
};

function Initiative() {
  const [way, setWay] = useState<Way>('show');
  const [show, setShow] = useState(START.show);
  const [skill, setSkill] = useState(START.skill);
  const [bring, setBring] = useState(START.bring);
  const [give, setGive] = useState(START.give);
  const [mine, setMine] = useState<{ show?: number; skill?: number; bring: Record<number, number>; gave?: number }>({ bring: {} });
  const [amount, setAmount] = useState(50);

  const reset = () => {
    setShow(START.show); setSkill(START.skill); setBring(START.bring); setGive(START.give); setMine({ bring: {} });
  };

  const take = (kind: 'show' | 'skill', i: number) => {
    const list = kind === 'show' ? show : skill;
    if (mine[kind] !== undefined || list[i]!.taken >= list[i]!.total) return;
    const next = list.map((s, j) => (j === i ? { ...s, taken: s.taken + 1 } : s));
    if (kind === 'show') setShow(next); else setSkill(next);
    setMine((m) => ({ ...m, [kind]: i }));
  };
  const pledge = (i: number, d: number) => {
    const cur = mine.bring[i] ?? 0;
    const n = Math.max(0, Math.min(5, cur + d));
    if (n === cur) return;
    setBring((b) => b.map((it, j) => (j === i ? { ...it, have: it.have + (n - cur) } : it)));
    setMine((m) => ({ ...m, bring: { ...m.bring, [i]: n } }));
  };
  const donate = () => {
    if (mine.gave) return;
    setGive((g) => ({ ...g, raised: g.raised + amount, givers: g.givers + 1 }));
    setMine((m) => ({ ...m, gave: amount }));
  };

  const w = WAYS.find((x) => x.id === way)!;
  const stats: Record<Way, [ReactNode, string][]> = {
    show: [['9:00 AM', 'Starts'], [`${show.reduce((a, s) => a + s.total - s.taken, 0)}/12`, 'Roles left'], ['Apr 10', 'Saturday']],
    bring: [[`${bring.reduce((a, b) => a + b.have, 0)}/160`, 'Items in'], ['Fri–Sun', 'Drop-off'], ['Nov 28', 'Until']],
    skill: [[`${skill.reduce((a, s) => a + s.taken, 0)}/4`, 'Offered'], ['3', 'Skills'], ['May', 'Opens']],
    give: [[`$${fmt(give.raised)}`, 'Raised'], [`${give.givers}`, 'Givers'], ['$4,000', 'Goal']],
  };

  return (
    <section id="initiative" aria-labelledby="initiative-heading" className="scroll-mt-20 px-5 pt-20 md:px-0 md:pt-28" data-testid="section-initiative">
      <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-14">
        <div className="lg:col-span-6">
          <p className="text-[14px] font-semibold text-accent">The masjid initiative screen</p>
          <h2 id="initiative-heading" className="font-display mt-2 text-[2rem] leading-[1.05] md:text-[2.8rem]">One screen for every kind of help.</h2>
          <p className="mt-4 max-w-lg text-[16px] leading-relaxed text-muted-foreground">
            A verified masjid posts what it needs. Members take a seat in it four ways. Tap one, then try it on the phone.
          </p>
          <div role="tablist" aria-label="Ways to contribute" className="mt-7 grid grid-cols-2 gap-2.5">
            {WAYS.map((x) => {
              const on = x.id === way;
              return (
                <button
                  key={x.id}
                  role="tab"
                  type="button"
                  aria-selected={on}
                  aria-controls="initiative-phone"
                  onClick={() => setWay(x.id)}
                  className={cn('lift flex items-center gap-3 rounded-2xl border p-3 text-left sm:items-start sm:p-4', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:border-primary/30')}
                  data-testid={`tab-way-${x.id}`}
                >
                  <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', on ? 'bg-white/15' : 'bg-secondary text-primary')}><x.icon className="h-5 w-5" /></span>
                  <span>
                    <span className="block text-[16px] font-semibold">{x.label}</span>
                    <span className={cn('mt-0.5 hidden text-[14px] leading-snug sm:block', on ? 'text-primary-foreground/80' : 'text-muted-foreground')}>{x.line}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-6 hidden items-start gap-2 text-[14px] leading-relaxed text-muted-foreground lg:flex">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            What each person gives stays between them and their masjid. The community sees totals, never names.
          </p>
          <button type="button" onClick={reset} className="mt-2 inline-flex h-11 items-center text-[14px] font-semibold text-primary underline-offset-4 hover:underline" data-testid="button-reset-initiative">
            Reset the demo
          </button>
        </div>

        <div className="flex justify-center lg:col-span-6">
          <Phone className="w-full max-w-[340px] lg:max-w-[370px]">
            <div id="initiative-phone" role="tabpanel" aria-label={w.title} className="absolute inset-0 flex flex-col overflow-y-auto pb-[6em] [scrollbar-width:none]" data-testid="initiative-phone">
              <div className="flex items-center justify-between px-[1.1em]">
                <span className="flex items-center gap-[.2em] text-[.95em] font-semibold"><ChevronLeft className="h-[1.2em] w-[1.2em]" />{MASJID}</span>
                <span className="flex items-center gap-[.25em] text-[.78em] text-[hsl(186_20%_38%)]"><BadgeCheck className="h-[1.1em] w-[1.1em] text-[hsl(187_88%_19%)]" />1,240 following</span>
              </div>

              <div key={way} className="ar-pop mx-[1em] mt-[.8em] rounded-[1.1em] bg-[hsl(187_88%_19%)] p-[1em] text-white">
                <div className="flex items-center gap-[.5em] text-[.78em] font-semibold">
                  <span className="rounded-[.4em] bg-white/15 px-[.5em] py-[.15em]">{w.label}</span>
                  <span className="text-[hsl(36_88%_66%)]">Initiative</span>
                </div>
                <p className="mt-[.45em] text-[1.6em] font-medium leading-[1.05] tracking-[-0.03em]">{w.title}</p>
                <p className="mt-[.2em] flex items-center gap-[.3em] text-[.82em] opacity-70"><MapPin className="h-[1em] w-[1em]" />Scarborough</p>
                <div className="mt-[.8em] grid grid-cols-3 gap-[.4em]">
                  {stats[way].map(([v, l]) => <Stat key={l} value={v} label={l} />)}
                </div>
                {way === 'give' && (
                  <div className="mt-[.85em] h-[.5em] overflow-hidden rounded-full bg-white/15">
                    <span className="ar-fill block h-full rounded-full bg-[hsl(36_90%_62%)]" style={{ width: `${(give.raised / give.goal) * 100}%` }} />
                  </div>
                )}
              </div>

              {(way === 'show' || way === 'skill') && (
                <SlotList
                  slots={way === 'show' ? show : skill}
                  mine={mine[way]}
                  verb={way === 'show' ? 'Take a seat' : 'Offer my skill'}
                  done={way === 'show' ? 'You’re in' : 'Offered'}
                  onTake={(i) => take(way, i)}
                />
              )}
              {way === 'bring' && (
                <div className="mx-[1em] mt-[.7em] space-y-[.9em] rounded-[1.1em] border border-[hsl(160_14%_88%)] bg-white p-[1em]">
                  {bring.map((it, i) => {
                    const n = mine.bring[i] ?? 0;
                    return (
                      <div key={it.name}>
                        <div className="flex items-baseline justify-between gap-[.5em]">
                          <p className="text-[.95em] font-semibold">{it.name}</p>
                          <p className="font-mono-ui text-[.8em] text-[hsl(186_20%_38%)]">{it.have}/{it.need}</p>
                        </div>
                        <div className="mt-[.35em] h-[.4em] overflow-hidden rounded-full bg-[hsl(156_14%_92%)]">
                          <span className="ar-fill block h-full rounded-full bg-[hsl(187_88%_19%)]" style={{ width: `${Math.min(100, (it.have / it.need) * 100)}%` }} />
                        </div>
                        <div className="mt-[.45em] flex items-center justify-between">
                          <span className="text-[.78em] text-[hsl(186_20%_38%)]">{n ? `You’re bringing ${n}` : 'Pledge, then drop off'}</span>
                          <span className="flex items-center gap-[.3em]">
                            <button type="button" aria-label={`One fewer ${it.name}`} onClick={() => pledge(i, -1)} disabled={!n} className="grid h-[2.2em] w-[2.2em] place-items-center rounded-full border border-[hsl(160_14%_88%)] transition-transform active:scale-90 disabled:opacity-35"><Minus className="h-[1em] w-[1em]" /></button>
                            <span className="font-mono-ui w-[1.4em] text-center text-[.95em]">{n}</span>
                            <button type="button" aria-label={`Bring one more ${it.name}`} onClick={() => pledge(i, 1)} className="grid h-[2.2em] w-[2.2em] place-items-center rounded-full bg-[hsl(187_88%_19%)] text-[1.05em] font-semibold text-white transition-transform active:scale-90" data-testid={`button-bring-${i}`}>+</button>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  <p className="flex items-center gap-[.4em] border-t border-[hsl(160_14%_88%)] pt-[.7em] text-[.78em] text-[hsl(186_20%_38%)]"><Clock className="h-[1em] w-[1em]" />Drop off at the masjid, Friday to Sunday</p>
                </div>
              )}
              {way === 'give' && (
                <div className="mx-[1em] mt-[.7em] rounded-[1.1em] border border-[hsl(160_14%_88%)] bg-white p-[1em]">
                  <p className="text-[.74em] text-[hsl(186_20%_38%)]">The work</p>
                  <p className="text-[.9em] leading-snug">New taps, drains and tiling for the brothers’ and sisters’ wudu areas.</p>
                  {mine.gave ? (
                    <div className="ar-pop mt-[.9em] flex items-center gap-[.6em] rounded-[.8em] bg-[hsl(156_14%_93%)] p-[.8em]">
                      <span className="grid h-[2em] w-[2em] place-items-center rounded-full bg-[hsl(187_88%_19%)] text-white"><Check className="h-[1.1em] w-[1.1em]" /></span>
                      <span className="text-[.85em] leading-snug"><b>${mine.gave} given.</b> Jazakum Allahu khayran. The masjid sends your receipt.</span>
                    </div>
                  ) : (
                    <>
                      <div className="mt-[.9em] grid grid-cols-3 gap-[.4em]">
                        {[25, 50, 100].map((a) => (
                          <button key={a} type="button" onClick={() => setAmount(a)} aria-pressed={amount === a} className={cn('h-[2.6em] rounded-[.7em] border font-mono-ui text-[.95em] transition-colors', amount === a ? 'border-[hsl(187_88%_19%)] bg-[hsl(187_88%_19%)] text-white' : 'border-[hsl(160_14%_88%)]')}>${a}</button>
                        ))}
                      </div>
                      <button type="button" onClick={donate} className="mt-[.6em] h-[2.9em] w-full rounded-[.8em] bg-[hsl(36_90%_62%)] text-[.95em] font-semibold text-[hsl(188_60%_10%)] transition-transform active:scale-[.98]" data-testid="button-give-demo">Give ${amount}</button>
                    </>
                  )}
                </div>
              )}

              {(mine.show !== undefined && way === 'show') && (
                <div className="ar-pop mx-[1em] mt-[.7em] flex items-center gap-[.7em] rounded-[1.1em] bg-[hsl(187_88%_19%)] p-[.9em] text-white" data-testid="volunteer-pass">
                  <div className="min-w-0 flex-1">
                    <p className="text-[.74em] opacity-75">Volunteer pass · {show[mine.show]!.name}</p>
                    <p className="text-[1em] font-medium">Sat, Apr 10 · check in 8:50 AM</p>
                  </div>
                  <span className="grid h-[2.6em] w-[2.6em] place-items-center rounded-[.6em] bg-white text-[hsl(187_88%_19%)]"><QrCode className="h-[1.6em] w-[1.6em]" /></span>
                </div>
              )}
              <p className="mx-[1.2em] mt-[.8em] flex items-start gap-[.4em] text-[.72em] leading-snug text-[hsl(186_20%_38%)]"><Lock className="mt-[.1em] h-[1em] w-[1em] shrink-0" />Only you and {MASJID} see what you give.</p>
            </div>
            <TabBar after active={1} />
          </Phone>
        </div>
      </div>
    </section>
  );
}

function SlotList({ slots, mine, verb, done, onTake }: { slots: Slot[]; mine?: number; verb: string; done: string; onTake: (i: number) => void }) {
  return (
    <div className="mx-[1em] mt-[.7em] divide-y divide-[hsl(160_14%_88%)] rounded-[1.1em] border border-[hsl(160_14%_88%)] bg-white">
      {slots.map((s, i) => {
        const isMine = mine === i;
        const full = s.taken >= s.total;
        return (
          <div key={s.name} className="p-[.9em]">
            <div className="flex items-start justify-between gap-[.5em]">
              <div className="min-w-0">
                <p className="text-[.95em] font-semibold">{s.name}</p>
                <p className="text-[.76em] text-[hsl(186_20%_38%)]">{s.note}</p>
              </div>
              {s.vouch && <span className="flex shrink-0 items-center gap-[.2em] rounded-[.4em] bg-[hsl(36_90%_92%)] px-[.45em] py-[.15em] text-[.68em] font-semibold text-[hsl(30_70%_30%)]"><ShieldCheck className="h-[1em] w-[1em]" />Vouched</span>}
            </div>
            <div className="mt-[.55em] flex items-center justify-between gap-[.5em]">
              <div className="flex gap-[.28em]">
                {Array.from({ length: s.total }, (_, j) => (
                  <span key={j} className={cn('ar-dot h-[.75em] w-[.75em] rounded-full', j < s.taken ? 'is-on bg-[hsl(187_88%_19%)]' : 'bg-[hsl(156_14%_88%)]', isMine && j === s.taken - 1 && 'bg-[hsl(36_90%_58%)] shadow-[0_0_.5em_hsl(36_95%_60%/.8)]')} />
                ))}
              </div>
              <button
                type="button"
                onClick={() => onTake(i)}
                disabled={isMine || full || mine !== undefined}
                className={cn('h-[2.3em] shrink-0 rounded-[.7em] px-[.85em] text-[.8em] font-semibold transition-[transform,background-color] active:scale-95', isMine ? 'bg-[hsl(156_14%_92%)] text-[hsl(187_88%_19%)]' : 'bg-[hsl(187_88%_19%)] text-white disabled:opacity-35')}
                data-testid={`button-take-${i}`}
              >
                {isMine ? <span className="inline-flex items-center gap-[.25em]"><Check className="h-[1em] w-[1em]" />{done}</span> : full ? 'Full' : verb}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 5. Across masjids: one drive, five masjids                          */
/* ------------------------------------------------------------------ */

const HUB = [
  { name: MASJID, n: 612, x: 17, y: 14 },
  { name: 'Scarborough Islamic Centre', n: 488, x: 83, y: 14 },
  { name: 'North York masjid', n: 301, x: 16, y: 72 },
  { name: 'Etobicoke musalla', n: 256, x: 84, y: 72 },
  { name: 'Downtown prayer room', n: 183, x: 50, y: 92 },
];
const HUB_TOTAL = HUB.reduce((a, h) => a + h.n, 0);

function Across() {
  return (
    <section aria-labelledby="across-heading" className="ar-bleed mt-20 bg-[hsl(188_60%_8%)] text-[hsl(150_14%_97%)] md:mt-28" data-testid="section-across">
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-5 py-20 md:px-6 md:py-28 lg:grid-cols-12 lg:gap-14">
        <div className="lg:col-span-5">
          <p className="text-[14px] font-semibold text-[hsl(36_88%_66%)]">Across the city</p>
          <h2 id="across-heading" className="font-display mt-2 text-[2rem] leading-[1.05] md:text-[2.8rem]">One coat drive, five masjids, one count.</h2>
          <p className="mt-4 text-[16px] leading-relaxed text-white/70">
            Anyone can help any masjid, not only the one they pray at. Masjids can run one initiative together: each keeps its own people, and the city sees one goal fill.
          </p>
          <div className="mt-7 rounded-2xl border border-white/12 bg-white/5 p-5">
            <div className="flex items-baseline justify-between">
              <p className="text-[14px] text-white/70">Toronto winter coat drive</p>
              <p className="font-mono-ui text-[15px]">{fmt(HUB_TOTAL)} / 2,500</p>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
              <span className="block h-full rounded-full bg-[hsl(var(--sun))]" style={{ width: `${(HUB_TOTAL / 2500) * 100}%` }} />
            </div>
          </div>
        </div>
        <div className="lg:col-span-7">
          <div className="ar-hub relative mx-auto hidden aspect-[16/11] w-full max-w-[640px] sm:block" aria-label={`Five masjids, ${fmt(HUB_TOTAL)} coats in`}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
              {HUB.map((h) => (
                <g key={h.name}>
                  <line x1={h.x} y1={h.y} x2="50" y2="50" stroke="hsl(187 40% 40% / .5)" strokeWidth=".35" vectorEffect="non-scaling-stroke" />
                  <line x1={h.x} y1={h.y} x2="50" y2="50" pathLength={100} className="ar-pulse" stroke="hsl(36 92% 64%)" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" style={{ animationDelay: `${(h.x + h.y) / -60}s` }} />
                </g>
              ))}
            </svg>
            <div className="absolute left-1/2 top-1/2 w-[38%] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-[hsl(var(--sun))] p-4 text-center text-[hsl(188_60%_8%)] shadow-[0_0_60px_hsl(36_90%_60%/.35)]">
              <Package className="mx-auto h-6 w-6" />
              <p className="mt-1.5 text-[15px] font-semibold leading-tight">Winter coat drive</p>
              <p className="font-mono-ui mt-1 text-[1.4rem]">{fmt(HUB_TOTAL)}</p>
              <p className="text-[12px] opacity-75">coats in</p>
            </div>
            {HUB.map((h) => (
              <div key={h.name} className="absolute w-[32%] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-white/12 bg-[hsl(188_50%_12%)] px-3 py-2.5 text-center" style={{ left: `${h.x}%`, top: `${h.y}%` }}>
                <p className="text-[13px] font-semibold leading-tight">{h.name}</p>
                <p className="font-mono-ui text-[13px] text-[hsl(36_88%_66%)]">{h.n}</p>
              </div>
            ))}
          </div>
          <ul className="space-y-2 sm:hidden">
            {HUB.map((h) => (
              <li key={h.name} className="rounded-xl border border-white/12 bg-white/5 px-4 py-3">
                <div className="flex items-baseline justify-between gap-3 text-[14px]"><span className="font-semibold">{h.name}</span><span className="font-mono-ui text-[hsl(36_88%_66%)]">{h.n}</span></div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-[hsl(var(--sun))]" style={{ width: `${(h.n / 612) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 6. The year after the thirty nights                                 */
/* ------------------------------------------------------------------ */

const YEAR = [
  { when: 'Ramadan', date: 'Feb–Mar 2027', what: 'Iftar tables. People meet their masjid.', ramadan: true },
  { when: 'Eid al-Fitr', date: 'Mar 10', what: 'One thank-you from the masjid, and a follow.' },
  { when: 'Shawwal', date: 'Mar–Apr', what: 'The first initiatives, and iftars for the six fasts.' },
  { when: 'Dhul Hijjah', date: 'May', what: 'Qurbani shares and Eid al-Adha tables.' },
  { when: 'All year', date: 'Every week', what: 'Monday and Thursday iftars, drives, the new hall.' },
  { when: 'Ramadan', date: 'Jan 2028', what: 'Starts with a community already at work.', ramadan: true },
];

function Year() {
  return (
    <section aria-labelledby="year-heading" className="px-5 pt-20 md:px-0 md:pt-28" data-testid="section-year">
      <p className="text-[14px] font-semibold text-accent">The year after</p>
      <h2 id="year-heading" className="font-display mt-2 max-w-3xl text-[2rem] leading-[1.05] md:text-[2.8rem]">Ramadan brings people in. The rest of the year keeps them.</h2>
      <ol className="relative mt-10 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:gap-4">
        <span aria-hidden className="absolute left-0 right-0 top-[7px] hidden h-px bg-border lg:block" />
        {YEAR.map((y, i) => (
          <li key={i} className="relative">
            <span aria-hidden className={cn('relative z-10 hidden h-[15px] w-[15px] rounded-full border-2 lg:block', y.ramadan ? 'border-[hsl(var(--sun))] bg-[hsl(var(--sun))] shadow-[0_0_12px_hsl(36_90%_60%/.6)]' : 'border-primary bg-background')} />
            <div className={cn('lift mt-0 h-full rounded-2xl border p-4 lg:mt-4', y.ramadan ? 'border-[hsl(188_60%_8%)] bg-[hsl(188_60%_8%)] text-[hsl(150_14%_97%)]' : 'border-border bg-card')}>
              <p className={cn('font-mono-ui text-[12px]', y.ramadan ? 'text-[hsl(36_88%_66%)]' : 'text-muted-foreground')}>{y.date}</p>
              <p className="font-display mt-1 text-[1.25rem]">{y.when}</p>
              <p className={cn('mt-1.5 text-[14px] leading-snug', y.ramadan ? 'text-white/75' : 'text-muted-foreground')}>{y.what}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 7. Close                                                            */
/* ------------------------------------------------------------------ */

function Close() {
  return (
    <section aria-labelledby="close-heading" className="px-5 pt-20 md:px-0 md:pt-28" data-testid="section-close">
      <div className="relative overflow-hidden rounded-3xl bg-primary px-6 py-14 text-primary-foreground md:px-14 md:py-20">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_at_85%_10%,hsl(36_88%_60%/.28),transparent_55%)]" />
        <div className="relative grid grid-cols-1 gap-10 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <h2 id="close-heading" className="font-display text-[2.2rem] leading-[1.03] md:text-[3.6rem]">A seat at iftar becomes a place in the masjid.</h2>
            <div className="mt-8 flex flex-col gap-2.5 sm:flex-row">
              <Link href="/tables" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[hsl(var(--sun))] px-7 text-[15px] font-semibold text-[hsl(188_60%_8%)] transition-[transform,background-color] duration-150 hover:-translate-y-0.5 hover:bg-[hsl(36_88%_66%)] active:scale-[0.98]" data-testid="button-close-tables">
                See tonight’s tables <ArrowRight className="h-4 w-4" />
              </Link>
              <a href="#nights" className="inline-flex h-12 items-center justify-center rounded-xl border border-white/25 px-7 text-[15px] font-semibold transition-[transform,background-color] duration-150 hover:-translate-y-0.5 hover:bg-white/10 active:scale-[0.98]" data-testid="button-close-replay">
                Replay the thirty nights
              </a>
            </div>
          </div>
          <ul className="space-y-3 lg:col-span-5">
            {[
              [BadgeCheck, 'Masjids decide what gets posted', 'Only a verified masjid admin can open an initiative, so no stranger’s fundraiser rides on the masjid’s name.'],
              [Lock, 'Your record stays yours', 'What you gave or did is seen by you and your masjid. The community sees totals.'],
            ].map(([Icon, t, d]) => {
              const I = Icon as ComponentType<{ className?: string }>;
              return (
                <li key={t as string} className="rounded-2xl bg-white/10 p-5">
                  <p className="flex items-center gap-2 text-[16px] font-semibold"><I className="h-5 w-5 text-[hsl(36_88%_66%)]" />{t as string}</p>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-primary-foreground/80">{d as string}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

export default function AfterRamadanPage() {
  // The full-bleed bands reach the window edges; clip the sideways overflow a
  // visible scrollbar would add, and put it back when leaving the page.
  useLayoutEffect(() => {
    const el = document.documentElement;
    const prev = el.style.overflowX;
    el.style.overflowX = 'clip';
    document.title = 'After Ramadan · Open Seat';
    return () => { el.style.overflowX = prev; };
  }, []);
  // A link straight to a section (#nights, #initiative) lands on it once the page has laid out.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    const t = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 400);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div data-testid="page-after-ramadan">
      <Hero />
      <ThirtyNights />
      <Mapping />
      <Initiative />
      <Across />
      <Year />
      <Close />
    </div>
  );
}
