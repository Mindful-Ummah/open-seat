import { Link } from 'wouter';
import { ArrowRight, CalendarDays } from 'lucide-react';
import { useListIftarCalendars, getListIftarCalendarsQueryKey } from '@workspace/api-client-react';
import { formatMoney } from '@/components/payments';

/** Masjids asking the community to sponsor their iftar nights. Hidden while no masjid has a calendar. */
export function IftarCalendars() {
  const q = useListIftarCalendars({ query: { queryKey: getListIftarCalendarsQueryKey(), staleTime: 30_000 } });
  const list = q.data ?? [];
  if (!list.length) return <div id="give-nights" className="px-4 text-[15px] text-muted-foreground md:px-0">No masjid has opened a Ramadan calendar yet.</div>;
  return (
    <section id="give-nights" className="space-y-4 px-4 md:px-0" data-testid="section-iftar-calendars">
      <div>
        <p className="text-[13px] font-semibold text-accent">At your masjid</p>
        <h2 className="font-display mt-1 text-2xl md:text-3xl">Sponsor an iftar night</h2>
        <p className="mt-1 text-sm text-muted-foreground">Take a whole night, or contribute a share. See which nights are taken and which are still open.</p>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {list.map((c) => {
          const pct = c.nightsTotal ? Math.round((c.nightsSponsored / c.nightsTotal) * 100) : 0;
          return (
            <Link key={c.masjidId} href={`/masjids/${c.masjidId}`} className="block rounded-3xl border border-card-border bg-card p-5 transition hover:border-accent/70" data-testid={`card-calendar-${c.masjidId}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-accent">{c.city}, {c.country}</p>
                  <p className="font-display mt-1 truncate text-xl">{c.name}</p>
                </div>
                <CalendarDays className="h-5 w-5 shrink-0 text-accent" />
              </div>
              <p className="mt-3 text-sm"><span className="font-semibold">{c.nightsOpen} night{c.nightsOpen === 1 ? '' : 's'}</span> still open · {formatMoney(c.costMinor, c.currency)} a night</p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
              <p className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                <span>{c.nightsSponsored} of {c.nightsTotal} sponsored</span>
                <span className="inline-flex items-center gap-1 font-semibold text-primary">See the calendar <ArrowRight className="h-3.5 w-3.5" /></span>
              </p>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
