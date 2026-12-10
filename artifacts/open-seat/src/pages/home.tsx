import { startJudgeTour } from '@/components/judge-tour';
import { Link } from 'wouter';
import { Compass, ArrowRight, MoonStar, UtensilsCrossed, DoorOpen, HeartHandshake, ShieldCheck, LockKeyhole, ScanLine } from 'lucide-react';
import { useGetCurrentUser, useGetHomeSummary, getGetHomeSummaryQueryKey } from '@workspace/api-client-react';
import { Panel, SkeletonBlock, LogoMark, btnPrimary, btnGhost } from '@/components/shell';
import { DuskTableHero } from '@/cinema';
import { GetTheApp } from '@/components/get-the-app';
import { cn } from '@/lib/utils';

const WAYS = [
  { href: '/tables', icon: UtensilsCrossed, title: 'Take a seat', line: 'Open iftar tables near you tonight, at homes and at the masjid.', testId: 'card-way-seat' },
  { href: '/host', icon: DoorOpen, title: 'Set a table', line: 'Open a few seats at your own iftar, with a code from your masjid.', testId: 'card-way-host' },
  { href: '/virtual-seats', icon: HeartHandshake, title: 'Give', line: 'Sponsor a night at your masjid, help nearby, or feed someone abroad.', testId: 'card-way-give' },
];

export default function HomePage() {
  const { data: session } = useGetCurrentUser();
  const user = session?.user ?? null;
  const params = user?.gender ? { guestGender: user.gender } : undefined;
  const { data, isLoading, isError, refetch } = useGetHomeSummary(params, { query: { queryKey: getGetHomeSummaryQueryKey(params) } });
  const dateLabel = data?.date
    ? new Date(data.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
    : '';
  const fraction = Math.min(1, Math.max(0, data?.fractionUntilMaghrib ?? 0));

  return (
    <div>
      {/* Phone header (the desktop nav is in the shell) */}
      <div className="flex items-center justify-between px-5 pt-5 md:hidden">
        <span className="flex items-center gap-2 text-lg font-semibold tracking-[-0.03em]"><LogoMark className="h-7 w-7" />Open Seat</span>
        {user
          ? <span className="text-sm text-muted-foreground" data-testid="text-user">Salaam, {user.firstName}</span>
          : <Link href="/auth" className="inline-flex h-10 items-center rounded-lg px-3 text-sm font-semibold text-primary" data-testid="link-signin">Sign in</Link>}
      </div>

      <section className="grid grid-cols-1 items-center gap-8 px-5 pt-6 md:px-0 md:pt-12 lg:grid-cols-12 lg:gap-12 lg:pt-16" data-enter>
        <div className="lg:col-span-6">
          {isLoading ? (
            <div className="space-y-3"><SkeletonBlock className="h-4 w-48" /><SkeletonBlock className="h-24 w-full" /></div>
          ) : isError ? (
            <button onClick={() => refetch()} className="text-sm font-semibold text-primary underline" data-testid="button-retry-summary">Couldn't load tonight. Tap to retry.</button>
          ) : data ? (
            <p className="rise flex items-center gap-2 text-[14px] font-semibold text-accent" data-testid="text-date">
              <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--sun))]" aria-hidden />{dateLabel} · {data.city}
            </p>
          ) : null}
          <h1 className="rise rise-1 font-display mt-3 text-[2.6rem] leading-[1.02] md:text-[3.6rem] lg:text-[4.1rem]">
            Iftar seats near you, vouched for by your masjid.
          </h1>
          <p className="rise rise-2 mt-4 max-w-xl text-[16px] leading-relaxed text-muted-foreground md:text-[17px]">
            Take a seat at someone's table or open one at yours. Every host has a code from their masjid, and the address stays private until your seat is confirmed.
          </p>

          {data && (
            <div className="rise rise-3 mt-7 grid grid-cols-3 divide-x divide-border rounded-2xl border border-border bg-card">
              <div className="px-4 py-3.5">
                <p className="text-[12px] font-medium text-muted-foreground">Maghrib</p>
                <p className="font-mono-ui mt-0.5 whitespace-nowrap text-[1.15rem] sm:text-[1.35rem] md:text-2xl" data-testid="text-maghrib">{data.maghribTime}</p>
              </div>
              <div className="px-4 py-3.5">
                <p className="text-[12px] font-medium text-muted-foreground">Open seats</p>
                <p className="font-mono-ui mt-0.5 whitespace-nowrap text-[1.15rem] sm:text-[1.35rem] text-primary md:text-2xl" data-testid="text-open-seats">{data.openSeatsNearby}</p>
              </div>
              <div className="px-4 py-3.5">
                <p className="text-[12px] font-medium text-muted-foreground">Tables</p>
                <p className="font-mono-ui mt-0.5 whitespace-nowrap text-[1.15rem] sm:text-[1.35rem] md:text-2xl" data-testid="text-open-tables">{data.openTablesCount}</p>
              </div>
              <div className="col-span-3 border-t border-border px-4 py-2.5" style={{ borderLeftWidth: 0 }}>
                <div className="flex items-center gap-3 text-[12px] text-muted-foreground">
                  <span className="shrink-0">Day</span>
                  <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                    <span className="absolute inset-y-0 left-0 rounded-full bg-[hsl(var(--sun))]" style={{ width: `${fraction * 100}%` }} />
                  </span>
                  <span className="shrink-0">Maghrib</span>
                </div>
              </div>
            </div>
          )}

          <div className="rise rise-4 mt-6 flex flex-col gap-2.5 sm:flex-row">
            <Link href="/tables" className={cn(btnPrimary, 'sm:w-auto sm:px-7')} data-testid="button-find-seat">
              Find a seat <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/host" className={cn(btnGhost, 'h-12 sm:px-7')} data-testid="button-set-table">Set a table</Link>
          </div>
          <button type="button" onClick={startJudgeTour} className="mt-4 inline-flex h-11 items-center gap-2 text-[15px] font-semibold text-primary underline-offset-4 hover:underline" data-testid="button-start-tour">
            <Compass className="h-4 w-4" />New here? Take the 2-minute tour
          </button>
        </div>

        <div className="lg:col-span-6">
          <div className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-[hsl(188_60%_8%)] lg:aspect-[4/5]" data-testid="img-hero">
            <DuskTableHero className="absolute inset-0" openSeats={data?.openSeatsNearby} maghribFraction={data?.fractionUntilMaghrib} />
            {data && (
              <div className="pointer-events-none absolute inset-x-4 bottom-4 flex items-center justify-between gap-3 rounded-xl bg-[hsl(188_60%_8%/0.6)] px-4 py-3 text-[hsl(150_14%_97%)] backdrop-blur-md">
                <span className="hidden text-[13px] font-medium sm:inline">Tonight in {data.city}</span>
                <span className="font-mono-ui text-[13px]">{data.openSeatsNearby} lanterns lit for open seats</span>
              </div>
            )}
          </div>
        </div>
      </section>

      <GetTheApp />

      <section className="mt-14 px-5 md:mt-20 md:px-0" aria-labelledby="ways">
        <h2 id="ways" className="font-display text-[1.7rem] md:text-[2.2rem]">Three ways to share iftar</h2>
        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4">
          {WAYS.map((w) => (
            <Link key={w.href} href={w.href} className="lift group flex flex-col rounded-2xl border border-border bg-card p-5 hover:border-primary/30 md:p-6" data-testid={w.testId}>
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-secondary text-primary"><w.icon className="h-5 w-5" /></span>
              <span className="font-display mt-5 text-[1.35rem]">{w.title}</span>
              <span className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">{w.line}</span>
              <span className="mt-4 inline-flex items-center gap-1 text-[14px] font-semibold text-primary">
                Open <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-6 grid grid-cols-1 gap-3 px-5 md:mt-8 md:gap-4 md:px-0 lg:grid-cols-12">
        {data?.approvedVerse && (
          <Panel className="flex flex-col justify-center lg:col-span-7">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-accent"><MoonStar className="h-4 w-4" />At maghrib</div>
            {data.approvedVerse.textArabic && (
              <p dir="rtl" lang="ar" className="mt-4 text-right text-2xl leading-loose text-primary md:text-3xl md:leading-loose" data-testid="text-verse-arabic">{data.approvedVerse.textArabic}</p>
            )}
            <p className="font-display mt-3 text-[1.25rem] leading-snug md:text-[1.4rem]" data-testid="text-verse">"{data.approvedVerse.textTranslation}"</p>
            <p className="mt-3 text-[13px] text-muted-foreground" data-testid="text-verse-source">
              {data.approvedVerse.sourceName} · {data.approvedVerse.reference}{data.approvedVerse.grading ? ` · ${data.approvedVerse.grading}` : ''}
            </p>
          </Panel>
        )}
        <div className={cn('grid grid-cols-1 gap-3 md:gap-4', data?.approvedVerse ? 'lg:col-span-5' : 'lg:col-span-12 lg:grid-cols-2')}>
          <Panel className="bg-primary text-primary-foreground border-primary">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/10"><ShieldCheck className="h-5 w-5" /></span>
              <p className="font-display text-[1.3rem]">Every host is vouched for</p>
            </div>
            <p className="mt-3 text-[15px] leading-relaxed text-primary-foreground/80">
              A host can only set a table with a single-use code from their masjid.
              {data ? <> <span className="font-mono-ui text-primary-foreground" data-testid="text-masjids">{data.vouchingMasjidsCount}</span> masjids vouch for hosts today.</> : null}
            </p>
            <p className="mt-3 flex items-center gap-2 text-[14px] text-primary-foreground/80"><LockKeyhole className="h-4 w-4" />Addresses stay private until a seat is confirmed.</p>
            {data && (
              <p className="mt-2 flex items-center gap-2 text-[14px] text-primary-foreground/80" data-testid="text-guests-welcomed">
                <ScanLine className="h-4 w-4" />
                {data.guestsWelcomed
                  ? <span><span className="font-mono-ui text-primary-foreground">{data.guestsWelcomed}</span> {data.guestsWelcomed === 1 ? 'guest' : 'guests'} checked in at the door so far.</span>
                  : 'A meal counts only when the host checks the guest in at the door.'}
              </p>
            )}
          </Panel>
          <Panel>
            <p className="font-display text-[1.3rem]">Give, near and far</p>
            <div className="mt-3 flex flex-col gap-2">
              <Link href="/virtual-seats" className="inline-flex min-h-[44px] items-center justify-between gap-2 rounded-xl bg-secondary/60 px-4 text-[15px] font-semibold text-primary hover:bg-secondary" data-testid="link-home-give-near">
                See what’s needed near you <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/virtual-seats" className="inline-flex min-h-[44px] items-center justify-between gap-2 rounded-xl bg-secondary/60 px-4 text-[15px] font-semibold text-primary hover:bg-secondary" data-testid="link-home-virtual-seats">
                Sponsor a seat abroad <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </Panel>
          {user && (user.masjidAdminForIds.length > 0 || user.isAdmin) && (
            <div className="flex gap-2">
              <Link href="/masjid-admin" className={cn(btnGhost, 'flex-1')} data-testid="link-masjid-admin">Masjid console</Link>
              {user.isAdmin && <Link href="/admin" className={cn(btnGhost, 'flex-1')} data-testid="link-admin">Admin</Link>}
            </div>
          )}
        </div>
      </section>
      <p className="sr-only" data-testid="text-user-desktop">{user ? `Salaam, ${user.firstName}` : ''}</p>
    </div>
  );
}
