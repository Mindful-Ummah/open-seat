import { startJudgeTour } from '@/components/judge-tour';
import { Link } from 'wouter';
import { Compass, ArrowRight, MoonStar } from 'lucide-react';
import { useGetCurrentUser, useGetHomeSummary, getGetHomeSummaryQueryKey } from '@workspace/api-client-react';
import { Panel, SkeletonBlock, btnAmber } from '@/components/shell';
import { DuskTableHero } from '@/cinema';

export default function HomePage() {
  const { data: session } = useGetCurrentUser();
  const user = session?.user ?? null;
  const params = user?.gender ? { guestGender: user.gender } : undefined;
  const { data, isLoading, isError, refetch } = useGetHomeSummary(params, { query: { queryKey: getGetHomeSummaryQueryKey(params) } });
  const dateLabel = data?.date
    ? new Date(data.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
    : '';

  return (
    <div>
      <section className="relative overflow-hidden md:mt-6 md:rounded-[2rem]">
        <DuskTableHero
          className="absolute inset-0"
          openSeats={data?.openSeatsNearby}
          maghribFraction={data?.fractionUntilMaghrib}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[hsl(238_50%_8%/0.5)] via-[hsl(238_45%_12%/0.0)] to-[hsl(238_50%_7%/0.9)] md:via-[hsl(238_45%_12%/0.05)]" data-testid="img-hero" />
        <div className="relative flex min-h-[78dvh] flex-col justify-between px-5 pb-6 pt-8 text-[hsl(40_50%_95%)] md:min-h-[540px] md:px-10 md:py-10 lg:min-h-[580px] lg:px-12">
          <div className="rise flex items-center justify-between md:hidden">
            <span className="font-display text-xl">Open Seat</span>
            {user ? <span className="text-xs opacity-80" data-testid="text-user">Salaam, {user.firstName}</span> : <Link href="/auth" className="text-xs underline-offset-4 hover:underline" data-testid="link-signin">Sign in</Link>}
          </div>
          <div className="hidden md:flex md:items-center md:justify-between">
            <span className="text-xs font-semibold uppercase tracking-[0.22em] text-[hsl(36_85%_70%)]">Open Seat</span>
            {user ? <span className="text-xs opacity-85" data-testid="text-user-desktop">Salaam, {user.firstName}</span> : <Link href="/auth" className="text-xs underline-offset-4 hover:underline">Log in</Link>}
          </div>
          <div className="lg:flex lg:items-end lg:justify-between lg:gap-12">
            <div className="lg:max-w-2xl lg:flex-1">
              {isLoading ? (
                <div className="space-y-3">
                  <SkeletonBlock className="h-4 w-40 bg-white/15" />
                  <SkeletonBlock className="h-14 w-64 bg-white/15" />
                </div>
              ) : isError ? (
                <button onClick={() => refetch()} className="text-sm underline" data-testid="button-retry-summary">Couldn't load tonight. Tap to retry.</button>
              ) : data ? (
                <>
                  <p className="rise text-[11px] font-semibold uppercase tracking-[0.22em] text-[hsl(36_85%_70%)]" data-testid="text-date">
                    {dateLabel} · {data.city}
                  </p>
                  <h1 className="rise rise-1 font-display mt-2 text-[2.6rem] leading-[1.02] md:text-6xl lg:text-7xl">
                    There's room<br />at the table.
                  </h1>
                  <div className="rise rise-2 mt-5 flex items-end gap-6 md:gap-8">
                    <div>
                      <p className="text-[11px] uppercase tracking-[0.18em] opacity-70">Maghrib</p>
                      <p className="font-mono-ui text-2xl md:text-3xl" data-testid="text-maghrib">{data.maghribTime}</p>
                    </div>
                    <div className="h-10 w-px bg-white/25" />
                    <div>
                      <p className="text-[11px] uppercase tracking-[0.18em] opacity-70">Open seats nearby</p>
                      <p className="font-mono-ui text-2xl text-[hsl(36_90%_66%)] md:text-3xl" data-testid="text-open-seats">{data.openSeatsNearby}</p>
                    </div>
                  </div>
                  <div className="rise rise-3 mt-4 h-1 max-w-md overflow-hidden rounded-full bg-white/15">
                    <div className="h-full origin-left rounded-full bg-[hsl(36_90%_62%)]" style={{ transform: `scaleX(${Math.min(1, Math.max(0, data.fractionUntilMaghrib))})` }} />
                  </div>
                </>
              ) : null}
            </div>
            <div className="rise rise-4 mt-6 grid gap-2.5 sm:grid-cols-2 lg:mt-0 lg:w-80 lg:shrink-0 lg:grid-cols-1">
              <Link href="/tables" className={btnAmber} data-testid="button-find-seat">
                Find a seat <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/host" className="inline-flex h-12 items-center justify-center rounded-2xl border border-white/30 text-[15px] font-semibold backdrop-blur-sm transition-colors hover:bg-white/10" data-testid="button-set-table">
                Set a table
              </Link>
              <button type="button" onClick={startJudgeTour} className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl text-sm font-semibold text-white/85 underline-offset-4 transition hover:text-white hover:underline sm:col-span-2 lg:col-span-1" data-testid="button-start-tour">
                <Compass className="h-4 w-4 text-[hsl(36_90%_62%)]" />New here? Take the 2-minute tour
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 px-4 pt-5 md:px-0 md:pt-8 lg:grid-cols-12 lg:gap-6">
        <div className="lg:col-span-7">
          {data?.approvedVerse && (
            <Panel className="rise lantern-glow h-full">
              <div className="flex items-center gap-2 text-accent"><MoonStar className="h-4 w-4" /><span className="text-[11px] font-semibold uppercase tracking-[0.2em]">At maghrib</span></div>
              {data.approvedVerse.textArabic && (
                <p dir="rtl" lang="ar" className="mt-4 text-right text-2xl leading-loose text-primary md:text-3xl md:leading-loose" data-testid="text-verse-arabic">{data.approvedVerse.textArabic}</p>
              )}
              <p className="font-display mt-3 text-lg leading-snug md:text-xl" data-testid="text-verse">"{data.approvedVerse.textTranslation}"</p>
              <p className="mt-3 text-xs text-muted-foreground" data-testid="text-verse-source">
                {data.approvedVerse.sourceName} · {data.approvedVerse.reference}{data.approvedVerse.grading ? ` · ${data.approvedVerse.grading}` : ''}
              </p>
            </Panel>
          )}
        </div>
        <div className="space-y-4 lg:col-span-5">
          {data && (
            <div className="grid grid-cols-2 gap-3">
              <Panel className="p-4"><p className="font-mono-ui text-2xl text-primary md:text-3xl" data-testid="text-open-tables">{data.openTablesCount}</p><p className="text-xs text-muted-foreground">tables open tonight</p></Panel>
              <Panel className="p-4"><p className="font-mono-ui text-2xl text-primary md:text-3xl" data-testid="text-masjids">{data.vouchingMasjidsCount}</p><p className="text-xs text-muted-foreground">masjids vouching for hosts</p></Panel>
            </div>
          )}
          <Panel className="bg-secondary/60">
            <p className="font-display text-lg">Every host is vouched for.</p>
            <p className="mt-1 text-sm text-muted-foreground">A host can only set a table with a single-use code from their masjid. Addresses stay private until a seat is confirmed.</p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
              <Link href="/virtual-seats" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline" data-testid="link-home-give-near">
                See what’s needed near you <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link href="/virtual-seats" className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline" data-testid="link-home-virtual-seats">
                Sponsor a seat abroad <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </Panel>
          {user && (user.masjidAdminForIds.length > 0 || user.isAdmin) && (
            <div className="flex gap-2">
              <Link href="/masjid-admin" className="flex-1 rounded-2xl border border-border bg-card p-3 text-center text-sm font-medium transition-colors hover:bg-secondary/60" data-testid="link-masjid-admin">Masjid console</Link>
              {user.isAdmin && <Link href="/admin" className="flex-1 rounded-2xl border border-border bg-card p-3 text-center text-sm font-medium transition-colors hover:bg-secondary/60" data-testid="link-admin">Admin</Link>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
