import { type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { Home, UtensilsCrossed, DoorOpen, HeartHandshake, KeyRound, ShieldCheck, LogIn, Settings } from 'lucide-react';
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
      ? 'bg-[hsl(345_40%_90%)] text-[hsl(345_45%_28%)]'
      : type === 'brothers'
        ? 'bg-[hsl(220_40%_88%)] text-[hsl(232_45%_24%)]'
        : 'bg-[hsl(38_70%_84%)] text-[hsl(28_60%_24%)]';
  return (
    <span
      data-testid={`badge-type-${type}`}
      className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em]', tone)}
    >
      {TYPE_LABEL[type] ?? type}
    </span>
  );
}

export function PageHeader({ eyebrow, title, children }: { eyebrow?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <header className="rise px-5 pt-6 pb-4 md:px-0 md:pt-8 md:pb-6">
      {eyebrow && <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">{eyebrow}</p>}
      <h1 className="font-display mt-1 text-[2rem] leading-[1.05] text-foreground md:text-[2.5rem]">{title}</h1>
      {children && <div className="mt-2 text-sm text-muted-foreground md:text-base">{children}</div>}
    </header>
  );
}

export function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-2xl bg-muted', className)} />;
}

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
  return (
    <div className="min-h-[100dvh] bg-background">
      <nav className="sticky top-0 z-40 hidden border-b border-border/70 bg-background/85 backdrop-blur md:block">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <Link href="/" className="font-display text-xl text-primary" data-testid="link-logo">
            Open Seat
          </Link>
          <div className="flex gap-1">
            {items.map((i) => (
              <Link
                key={i.href}
                href={i.href}
                data-testid={`link-nav-${i.label.toLowerCase()}`}
                className={cn('rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors', isActive(i.href) ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
              >
                {i.label}
              </Link>
            ))}
          </div>
        </div>
      </nav>
      <main className="mx-auto max-w-xl pb-28 md:max-w-6xl md:px-6 md:pb-16">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur md:hidden">
        <div className="mx-auto flex max-w-xl justify-around px-1 pb-[max(env(safe-area-inset-bottom),6px)] pt-1.5">
          {items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              data-testid={`tab-${i.label.toLowerCase()}`}
              className={cn('flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10.5px] font-medium', isActive(i.href) ? 'text-primary' : 'text-muted-foreground')}
            >
              <i.icon className={cn('h-5 w-5', isActive(i.href) && 'text-accent')} strokeWidth={isActive(i.href) ? 2.2 : 1.7} />
              <span className="max-w-full truncate">{i.label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn('rounded-3xl border border-card-border bg-card p-5 shadow-[0_1px_0_hsl(36_30%_80%),0_12px_30px_-18px_hsl(238_40%_20%/0.35)]', className)}>{children}</section>;
}

export const btnPrimary =
  'inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-transform active:scale-[0.98] disabled:opacity-50';
export const btnAmber =
  'inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-[15px] font-semibold text-accent-foreground transition-transform active:scale-[0.98] disabled:opacity-50';
export const btnGhost =
  'inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-transform active:scale-[0.98] disabled:opacity-50';
export const inputCls =
  'h-12 w-full rounded-xl border border-input bg-background px-3.5 text-[15px] outline-none transition focus:border-accent focus:ring-2 focus:ring-ring/30';
export const labelCls = 'mb-1.5 block text-[13px] font-semibold text-foreground';
