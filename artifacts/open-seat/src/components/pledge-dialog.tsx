import { LaunchGoodLogo } from '@/components/launchgood-logo';
import { useEffect, useState } from 'react';
import { CreditCard, HandHeart, Loader2, Minus, Plus, Info } from 'lucide-react';
import { useCreateVirtualSeatPledge, useGetCurrentUser, type PledgeItem, type VirtualSeatPartner } from '@workspace/api-client-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { btnAmber, inputCls, labelCls, errorText } from '@/components/shell';
import { TestPaymentLabel, formatMoney, isSampleCampaign } from '@/components/payments';
import { cn } from '@/lib/utils';

export type PledgePartner = VirtualSeatPartner & { initialSeats?: number };

/** Mirror of the server's rule: after 18:30 in the partner's city, a new seat is for tomorrow's iftar. */
function forTomorrow(timeZone: string) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    return h * 60 + m >= 18 * 60 + 30;
  } catch {
    return false;
  }
}

export function PledgeDialog({
  partner,
  onClose,
  onCreated,
}: {
  partner: PledgePartner | null;
  onClose: () => void;
  onCreated: (p: PledgeItem) => void;
}) {
  const { data: session } = useGetCurrentUser();
  const user = session?.user ?? null;
  const [seats, setSeats] = useState(2);
  const [method, setMethod] = useState<'paygood' | 'launchgood'>('paygood');
  const [donorName, setDonorName] = useState('');
  const [err, setErr] = useState('');
  const create = useCreateVirtualSeatPledge();

  useEffect(() => {
    if (!partner) return;
    setSeats(partner.initialSeats ?? 2);
    setErr('');
    if (!isSampleCampaign(partner.launchgoodCampaignId) && partner.donationMode !== 'paygood_live') setMethod('launchgood');
    setDonorName((n) => n || (user?.firstName ? `${user.firstName}` : ''));
  }, [partner?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!partner) return <Dialog open={false} />;
  const total = seats * partner.costPerMealMinor;
  const tomorrow = forTomorrow(partner.timeZone);
  const live = partner.donationMode === 'paygood_live';
  // A real organisation's campaign: sandbox test payments are not offered against it.
  const realCampaign = !isSampleCampaign(partner.launchgoodCampaignId);
  const showPayGood = live || !realCampaign;

  const submit = () => {
    setErr('');
    if (method === 'launchgood' && donorName.trim().length < 2) {
      setErr('Enter the name you will show on LaunchGood, so we can match your gift.');
      return;
    }
    create.mutate(
      {
        data: {
          partnerMasjidId: partner.id,
          seats,
          method,
          ...(method === 'launchgood' ? { donorDisplayName: donorName.trim() } : {}),
        },
      },
      { onSuccess: onCreated, onError: (e) => setErr(errorText(e)) },
    );
  };

  const option = (on: boolean) =>
    cn('flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition', on ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border hover:border-accent/60');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md rounded-3xl border-card-border bg-card p-0 sm:rounded-3xl">
        <div className="lantern-glow space-y-1 px-6 pb-4 pt-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">{partner.city}, {partner.country}</p>
          <DialogTitle className="font-display text-2xl font-normal leading-tight">Set a place at {partner.name}</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            {realCampaign
              ? `A live LaunchGood campaign run by ${partner.campaignOrganisation}. Your gift goes straight to them on LaunchGood.`
              : tomorrow ? 'Iftar there is over for today, so these seats are for tomorrow’s iftar.' : 'For tonight’s iftar, served by the masjid’s own volunteers.'}
          </DialogDescription>
        </div>

        <div className="space-y-5 px-6 pb-6">
          {/* Seats */}
          <div className="flex items-center justify-between rounded-2xl bg-secondary/60 p-3">
            <button type="button" aria-label="One seat fewer" onClick={() => setSeats(Math.max(1, seats - 1))}
              className="grid h-10 w-10 place-items-center rounded-xl border border-border bg-card disabled:opacity-40" disabled={seats <= 1}>
              <Minus className="h-4 w-4" />
            </button>
            <div className="text-center" aria-live="polite">
              <p className="font-mono-ui text-3xl leading-none text-primary" data-testid="text-dialog-seats">{seats}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">seat{seats === 1 ? '' : 's'} · {formatMoney(partner.costPerMealMinor, partner.currency)} each</p>
            </div>
            <button type="button" aria-label="One seat more" onClick={() => setSeats(Math.min(50, seats + 1))}
              className="grid h-10 w-10 place-items-center rounded-xl border border-border bg-card disabled:opacity-40" disabled={seats >= 50}>
              <Plus className="h-4 w-4" />
            </button>
          </div>

          {/* Method */}
          <fieldset className="space-y-2">
            <legend className={labelCls}>How would you like to give?</legend>
            {showPayGood && <button type="button" role="radio" aria-checked={method === 'paygood'} onClick={() => setMethod('paygood')} className={option(method === 'paygood')} data-testid="option-method-paygood">
              <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">Pay here with PayGood {!live && <TestPaymentLabel />}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">Card checkout. Seats are added the moment PayGood confirms payment, with a receipt.</span>
              </span>
            </button>}
            <button type="button" role="radio" aria-checked={method === 'launchgood'} onClick={() => setMethod('launchgood')} className={option(method === 'launchgood')} data-testid="option-method-launchgood">
              <LaunchGoodLogo markOnly className="mt-0.5 h-5 text-foreground" />
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">Give directly on LaunchGood {isSampleCampaign(partner.launchgoodCampaignId) && <TestPaymentLabel>Sample campaign</TestPaymentLabel>}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">Donate on the campaign page. When your name shows on its public supporter list, your seats appear here automatically.</span>
              </span>
            </button>
          </fieldset>

          {realCampaign && (
            <p className="rounded-2xl border border-accent/40 bg-accent/5 px-3.5 py-2.5 text-xs leading-relaxed" data-testid="note-real-campaign">
              <span className="font-semibold">This is real.</span> The next step opens the campaign on LaunchGood, where a donation moves real money. Nothing is charged inside Open Seat.
            </p>
          )}
          {method === 'launchgood' && (
            <div>
              <label htmlFor="donor-name" className={labelCls}>Name you’ll give under on LaunchGood</label>
              <input id="donor-name" value={donorName} maxLength={60} onChange={(e) => setDonorName(e.target.value)} className={inputCls} placeholder="e.g. Bilal A." data-testid="input-donor-name" />
              <p className="mt-1.5 flex gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
                <Info className="mt-px h-3.5 w-3.5 shrink-0" />Don’t give anonymously, or we can’t match it. Give at least {formatMoney(total, partner.currency)} in {partner.currency}.
              </p>
            </div>
          )}

          {err && <p className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">{err}</p>}

          <button type="button" onClick={submit} disabled={create.isPending} className={btnAmber} data-testid="button-dialog-pledge">
            {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {method === 'paygood' ? `Continue to payment · ${formatMoney(total, partner.currency)}` : `Continue to LaunchGood · ${formatMoney(total, partner.currency)}`}
          </button>
          <p className="text-center text-[11px] text-muted-foreground">Sadaqah (voluntary charity). Nothing is counted until it is paid.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
