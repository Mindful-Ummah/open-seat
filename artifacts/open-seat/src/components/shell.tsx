import { type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { Home, UtensilsCrossed, DoorOpen, HeartHandshake, KeyRound, ShieldCheck, LogIn, Settings } from 'lucide-react';
import { SiApple } from 'react-icons/si';
import { useGetCurrentUser } from '@workspace/api-client-react';
import { cn } from '@/lib/utils';

export function errorText(e: unknown): string {
  const anyE = e as { data?: { error?: string } | null; message?: string } | null;
  return anyE?.data?.error ?? anyE?.message ?? 'Something went wrong.';
}

export const TYPE_LABEL: Record<string, string> = {
  brothers: 'Brothers',
  sisters: 'Sisters',
  family: 'Family',
};

export function TypeBadge({ type }: { type: string }) {
  const tone =
    type === 'sisters'
      ? 'bg-[hsl(345_45%_94%)] text-[hsl(345_45%_32%)]'
      : type === 'brothers'
        ? 'bg-[hsl(205_50%_93%)] text-[hsl(205_55%_28%)]'
        : 'bg-[hsl(40_70%_91%)] text-[hsl(30_60%_28%)]';
  return (
    <span
      data-testid={`badge-type-${type}`}
      className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-[12px] font-semibold', tone)}
    >
      {TYPE_LABEL[type] ?? type}
    </span>
  );
}

export function PageHeader({ eyebrow, title, children, compact = false }: { eyebrow?: ReactNode; title: string; children?: ReactNode; compact?: boolean }) {
  return (
    <header className={cn('rise px-5 md:px-0', compact ? 'pt-4 pb-3 md:pt-6 md:pb-4' : 'pt-7 pb-5 md:pt-12 md:pb-8')}>
      {eyebrow && <p className="flex items-center gap-2 text-[13px] font-semibold text-accent">{eyebrow}</p>}
      <h1 className={cn('font-display text-foreground', compact ? 'mt-1 text-[1.8rem] leading-[1.1] md:text-[2.25rem]' : 'mt-2 text-[2.1rem] leading-[1.05] md:text-[3rem]')}>{title}</h1>
      {children && <div className={cn('max-w-2xl text-[15px] leading-relaxed text-muted-foreground', compact ? 'mt-1.5' : 'mt-3 md:text-base')}>{children}</div>}
    </header>
  );
}

/** The Open Seat mark: the app icon (a lantern lit in an arched doorway) as a small rounded tile. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}images/app/app-icon.webp`}
      alt=""
      aria-hidden
      width={32}
      height={32}
      decoding="async"
      className={cn('h-8 w-8 shrink-0', className)}
    />
  );
}

export function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-2xl bg-muted', className)} />;
}

/** "Get the app": lantern gold, so it is the brightest thing in the bar. */
const getAppPill =
  'inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-[hsl(var(--sun))] px-4 text-[15px] font-semibold text-[hsl(188_60%_10%)] shadow-[0_6px_18px_-6px_hsl(var(--sun)/0.75)] transition-[transform,background-color,box-shadow] duration-150 hover:-translate-y-px hover:bg-[hsl(36_88%_55%)] hover:shadow-[0_10px_24px_-8px_hsl(var(--sun)/0.85)] active:translate-y-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--sun))] focus-visible:ring-offset-2 focus-visible:ring-offset-background';

export function Shell({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  const { data: session } = useGetCurrentUser();
  const user = session?.user ?? null;
  const items = [
    { href: '/', label: 'Tonight', icon: Home, show: true },
    { href: '/tables', label: 'Seats', icon: UtensilsCrossed, show: true },
    { href: '/virtual-seats', label: 'Give', icon: HeartHandshake, show: true },
    { href: '/host', label: 'Host', icon: DoorOpen, show: true },
    { href: '/masjid-admin', label: 'Masjid', icon: KeyRound, show: !!user && (user.masjidAdminForIds.length > 0 || user.isAdmin) },
    { href: '/admin', label: 'Admin', icon: ShieldCheck, show: !!user?.isAdmin },
    { href: user ? '/settings' : '/auth', label: user ? user.firstName || 'Settings' : 'Sign in', icon: user ? Settings : LogIn, show: true },
  ].filter((i) => i.show);
  const isActive = (h: string) => (h === '/' ? loc === '/' : loc.startsWith(h));
  const account = items[items.length - 1]!;
  const main = items.slice(0, -1);
  return (
    <div className="min-h-[100dvh] bg-background">
      <nav className="sticky top-0 z-40 hidden border-b border-border bg-background/90 backdrop-blur-md md:block">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-6">
          <Link href="/" className="flex items-center gap-2.5 text-[19px] font-semibold tracking-[-0.03em] text-foreground" data-testid="link-logo">
            <LogoMark />
            Open Seat
          </Link>
          <div className="flex flex-1 items-center gap-1">
            {main.map((i) => (
              <Link
                key={i.href}
                href={i.href}
                data-testid={`link-nav-${i.label.toLowerCase()}`}
                aria-current={isActive(i.href) ? 'page' : undefined}
                className={cn('rounded-lg px-3 py-2 text-[15px] font-medium transition-colors', isActive(i.href) ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-secondary/70 hover:text-foreground')}
              >
                {i.label}
              </Link>
            ))}
          </div>
          <a
            href={`${import.meta.env.BASE_URL}#app`}
            data-testid="link-nav-get-app"
            className={getAppPill}
          >
            <span aria-hidden className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[hsl(188_60%_10%)] opacity-40 motion-reduce:hidden" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[hsl(188_60%_10%)]" />
            </span>
            <SiApple className="h-4 w-4" />
            Get the app
          </a>
          <Link
            href={account.href}
            data-testid={`link-nav-${account.label.toLowerCase()}`}
            aria-current={isActive(account.href) ? 'page' : undefined}
            className={cn('inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[15px] font-semibold transition-colors',
              user ? (isActive(account.href) ? 'bg-secondary text-foreground' : 'text-foreground hover:bg-secondary') : 'bg-primary text-primary-foreground hover:bg-primary/90')}
          >
            {user ? <span className="grid h-7 w-7 place-items-center rounded-full bg-secondary text-[13px] font-semibold text-primary">{(user.firstName || '?').slice(0, 1).toUpperCase()}</span> : <LogIn className="h-4 w-4" />}
            {account.label}
          </Link>
        </div>
      </nav>
      {/* Phones: the top nav is hidden, so the app gets its own strip above the page */}
      <div className="border-b border-border bg-[hsl(188_60%_8%)] md:hidden">
        <div className="mx-auto flex max-w-xl items-center gap-3 px-5 py-2.5">
          <img src={`${import.meta.env.BASE_URL}images/app/app-icon.webp`} alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-[22%]" />
          <p className="min-w-0 flex-1 leading-tight">
            <span className="block text-[14px] font-semibold text-white">Open Seat for iPhone</span>
            <span className="block text-[12px] text-white/65">Free beta on TestFlight</span>
          </p>
          <a href={`${import.meta.env.BASE_URL}#app`} data-testid="link-mobile-get-app" className={cn(getAppPill, 'h-9 px-3.5 text-[14px]')}>
            <SiApple className="h-3.5 w-3.5" />
            Get the app
          </a>
        </div>
      </div>
      <main className="mx-auto max-w-xl pb-10 md:max-w-6xl md:px-6 md:pb-12">{children}</main>
      <footer className="mx-auto max-w-xl border-t border-border/70 px-5 pb-28 pt-6 text-xs text-muted-foreground md:max-w-6xl md:px-6 md:pb-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>Open Seat · Mindful Ummah</span>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/privacy" className="hover:text-foreground hover:underline">Privacy</Link>
            <Link href="/terms" className="hover:text-foreground hover:underline">Terms</Link>
            <Link href="/support" className="hover:text-foreground hover:underline">Support</Link>
            <Link href="/delete-account" className="hover:text-foreground hover:underline">Delete account</Link>
          </div>
        </div>
      </footer>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur-md md:hidden">
        <div className="mx-auto flex max-w-xl justify-around px-1 pb-[max(env(safe-area-inset-bottom),6px)] pt-1.5">
          {items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              data-testid={`tab-${i.label.toLowerCase()}`}
              aria-current={isActive(i.href) ? 'page' : undefined}
              className={cn('flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold', isActive(i.href) ? 'text-primary' : 'text-muted-foreground')}
            >
              <span className={cn('grid h-7 w-12 place-items-center rounded-full transition-colors', isActive(i.href) && 'bg-secondary')}>
                <i.icon className="h-[19px] w-[19px]" strokeWidth={isActive(i.href) ? 2.3 : 1.8} />
              </span>
              <span className="max-w-full truncate">{i.label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn('rounded-2xl border border-card-border bg-card p-5 md:p-6', className)}>{children}</section>;
}

const btnBase = 'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-[transform,background-color,border-color] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50';
export const btnPrimary = `${btnBase} h-12 w-full bg-primary px-5 text-[15px] text-primary-foreground hover:bg-primary/90`;
/** The main action on a screen. Same style as btnPrimary: one button pair across the app. */
export const btnAmber = btnPrimary;
export const btnGhost = `${btnBase} h-11 border border-border bg-card px-4 text-[15px] text-foreground hover:border-primary/40 hover:bg-secondary/50`;
export const inputCls =
  'h-12 w-full rounded-xl border border-input bg-card px-3.5 text-[15px] outline-none transition placeholder:text-muted-foreground/70 focus:border-primary focus:ring-4 focus:ring-primary/10';
export const labelCls = 'mb-1.5 block text-[14px] font-semibold text-foreground';
