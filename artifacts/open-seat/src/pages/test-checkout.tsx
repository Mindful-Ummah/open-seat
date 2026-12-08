import { useState } from 'react';
import { useLocation, useParams } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { Lock, Loader2, FlaskConical } from 'lucide-react';
import { useGetPledge, getGetPledgeQueryKey, getListMyPledgesQueryKey, completeMockPayment } from '@workspace/api-client-react';
import { Panel, SkeletonBlock, btnAmber, btnGhost, errorText } from '@/components/shell';
import { TestPaymentLabel, formatMoney } from '@/components/payments';
import { useToast } from '@/hooks/use-toast';

/**
 * Open Seat test checkout. Used when PayGood isn't fully configured (e.g. no merchant id yet) so the
 * whole pledge → paid → served journey can still be demoed honestly. It never asks for card details.
 */
export default function TestCheckoutPage() {
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState<'succeed' | 'fail' | null>(null);
  const q = useGetPledge(id, { query: { queryKey: getGetPledgeQueryKey(id) } });
  const p = q.data;

  const pay = async (outcome: 'succeed' | 'fail') => {
    setBusy(outcome);
    try {
      const fresh = await completeMockPayment(id, { outcome });
      qc.setQueryData(getGetPledgeQueryKey(id), fresh);
      qc.invalidateQueries({ queryKey: getListMyPledgesQueryKey() });
      navigate(`/pledges/${id}`);
    } catch (e) {
      toast({ title: 'Test payment failed', description: errorText(e), variant: 'destructive' });
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 pb-10 pt-8 md:px-0">
      {q.isLoading ? (
        <SkeletonBlock className="h-96" />
      ) : !p ? (
        <Panel className="text-center text-sm">{errorText(q.error)}</Panel>
      ) : (
        <Panel className="overflow-hidden p-0" data-testid="panel-test-checkout">
          <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-5 py-3">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><Lock className="h-3.5 w-3.5" />Open Seat checkout</span>
            <TestPaymentLabel />
          </div>
          <div className="space-y-5 px-5 py-6">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">Sadaqah · {p.partnerMasjidName}</p>
              <p className="font-display mt-1 text-4xl">{formatMoney(p.amountMinor, p.currency, true)}</p>
              <p className="mt-1 text-sm text-muted-foreground">{p.seats} iftar seat{p.seats === 1 ? '' : 's'} for {p.mealDate}</p>
            </div>
            <div className="flex gap-3 rounded-2xl border border-dashed border-accent/60 bg-accent/5 p-3.5 text-[13px] leading-relaxed">
              <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <p>
                This is a <strong>test payment</strong>. No card is needed and no money moves. Live PayGood checkout takes over once the
                merchant account is connected.
              </p>
            </div>
            {p.status !== 'pending_payment' ? (
              <button className={btnGhost + ' w-full'} onClick={() => navigate(`/pledges/${id}`)}>This pledge is already {p.status.replace(/_/g, ' ')} · view it</button>
            ) : (
              <div className="space-y-2">
                <button className={btnAmber} disabled={busy !== null} onClick={() => pay('succeed')} data-testid="button-test-pay-success">
                  {busy === 'succeed' && <Loader2 className="h-4 w-4 animate-spin" />}Complete test payment
                </button>
                <button className={btnGhost + ' w-full'} disabled={busy !== null} onClick={() => pay('fail')} data-testid="button-test-pay-fail">
                  {busy === 'fail' && <Loader2 className="h-4 w-4 animate-spin" />}Simulate a declined card
                </button>
              </div>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}
