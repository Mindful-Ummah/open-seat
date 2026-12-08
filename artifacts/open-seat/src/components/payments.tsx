import { CheckCircle2, Clock, XCircle, Hourglass, CircleDashed, ShieldQuestion } from 'lucide-react';
import type { PledgeItem } from '@workspace/api-client-react';
import { cn } from '@/lib/utils';

export function formatMoney(minor: number, currency: string, exact = false) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: currency || 'CAD',
    minimumFractionDigits: exact ? 2 : 0,
    maximumFractionDigits: exact ? 2 : minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
}

type Tone = 'pending' | 'paid' | 'served' | 'bad' | 'unverified';

/** One truthful sentence per state: never call something served or paid before it is. */
export function pledgeStatusInfo(p: Pick<PledgeItem, 'status' | 'verified' | 'paymentProvider' | 'seats' | 'seatsServed'>): {
  label: string;
  detail: string;
  tone: Tone;
} {
  switch (p.status) {
    case 'pending_payment':
      return { label: 'Awaiting payment', detail: 'Finish checkout to hold these seats. Nothing is counted until payment clears.', tone: 'pending' };
    case 'awaiting_donation':
      return {
        label: 'Waiting for LaunchGood',
        detail: 'Give on the campaign page with the name you entered. We check LaunchGood’s public supporter list and match it automatically.',
        tone: 'pending',
      };
    case 'pledged':
      return p.verified === false
        ? {
            label: 'Donated · not yet seen',
            detail: 'You told us you gave. It counts once your gift shows on LaunchGood’s supporter list.',
            tone: 'unverified',
          }
        : { label: 'Paid · meals pending', detail: 'Your sadaqah is in. The partner masjid confirms meals after iftar is served.', tone: 'paid' };
    case 'partly_served':
      return { label: `${p.seatsServed} of ${p.seats} served`, detail: 'The partner masjid confirmed part of tonight’s meals.', tone: 'served' };
    case 'served':
      return { label: 'Served', detail: 'The partner masjid confirmed these meals were served.', tone: 'served' };
    case 'failed':
      return { label: 'Payment failed', detail: 'No money moved and no seats were added.', tone: 'bad' };
    case 'expired':
      return { label: 'Expired', detail: 'This pledge was never paid, so it was closed. No seats were added.', tone: 'bad' };
    default:
      return { label: String(p.status).replace(/_/g, ' '), detail: '', tone: 'pending' };
  }
}

const TONE_CLS: Record<Tone, string> = {
  pending: 'bg-secondary text-muted-foreground',
  unverified: 'bg-[hsl(38_70%_90%)] text-[hsl(28_60%_28%)]',
  paid: 'bg-accent/20 text-foreground',
  served: 'bg-primary text-primary-foreground',
  bad: 'bg-destructive/10 text-destructive',
};
const TONE_ICON = { pending: Hourglass, unverified: ShieldQuestion, paid: CircleDashed, served: CheckCircle2, bad: XCircle } as const;

export function PledgeStatusBadge({ pledge, className }: { pledge: Parameters<typeof pledgeStatusInfo>[0]; className?: string }) {
  const info = pledgeStatusInfo(pledge);
  const Icon = TONE_ICON[info.tone] ?? Clock;
  return (
    <span
      className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider', TONE_CLS[info.tone], className)}
      data-testid="badge-pledge-status"
    >
      <Icon className="h-3 w-3" />
      {info.label}
    </span>
  );
}

export function TestPaymentLabel({ className, children = 'Test payment' }: { className?: string; children?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-full border border-dashed border-accent/70 bg-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[hsl(28_60%_30%)]', className)}>
      {children}
    </span>
  );
}

/** Seeded partners carry a non-numeric campaign id: their LaunchGood data is sample data, not live. */
export const isSampleCampaign = (launchgoodCampaignId: string) => !/^\d+$/.test(launchgoodCampaignId);

export const PROVIDER_LABEL: Record<string, string> = {
  paygood: 'PayGood',
  paygood_sandbox: 'PayGood sandbox',
  mock: 'Open Seat test checkout',
  launchgood_link: 'LaunchGood',
  launchgood: 'LaunchGood',
};
