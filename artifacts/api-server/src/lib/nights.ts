import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db, iftarNightsTable, nightGiftsTable, type IftarNightRecord, type NightGiftRecord } from "@workspace/db";
import { paygood } from "../integrations";
import { recordPaymentEvent } from "./payments";

/**
 * Sponsoring a masjid's iftar night.
 *
 *   pending_payment ──(PayGood InvoicePaid webhook | invoice polled as paid | test checkout ok)──▶ paid
 *   pending_payment ──(declined | voided | 30 min without payment)──────────────────────────────▶ failed / expired
 *
 * A night is "covered" only by paid gifts. A gift still at checkout holds its share for 30 minutes
 * so two people cannot both pay for the same whole night; a hold is never shown as sponsored.
 */
export const GIFT_HOLD_MS = 30 * 60 * 1000;
export const MIN_GIFT_MINOR = 500;

export interface NightTotals {
  paidMinor: number;
  heldMinor: number;
}

export function nightStatus(night: Pick<IftarNightRecord, "costMinor" | "servedAt">, t: NightTotals): "open" | "partly" | "sponsored" | "served" {
  if (night.servedAt) return "served";
  if (t.paidMinor >= night.costMinor) return "sponsored";
  return t.paidMinor > 0 ? "partly" : "open";
}

/** Paid and held totals for a set of nights, in one query. */
export async function totalsForNights(nightIds: string[]): Promise<Map<string, NightTotals>> {
  const out = new Map<string, NightTotals>();
  if (!nightIds.length) return out;
  const holdSince = new Date(Date.now() - GIFT_HOLD_MS);
  const rows = await db
    .select({
      nightId: nightGiftsTable.nightId,
      paid: sql<number>`coalesce(sum(${nightGiftsTable.amountMinor}) filter (where ${nightGiftsTable.status} = 'paid'), 0)::int`,
      held: sql<number>`coalesce(sum(${nightGiftsTable.amountMinor}) filter (where ${nightGiftsTable.status} = 'pending_payment' and ${nightGiftsTable.createdAt} >= ${holdSince}), 0)::int`,
    })
    .from(nightGiftsTable)
    .where(inArray(nightGiftsTable.nightId, nightIds))
    .groupBy(nightGiftsTable.nightId);
  for (const r of rows) out.set(r.nightId, { paidMinor: Number(r.paid), heldMinor: Number(r.held) });
  return out;
}

export function giftReceiptNumber(gift: Pick<NightGiftRecord, "id" | "createdAt">): string {
  const d = gift.createdAt.toISOString().slice(0, 10).replace(/-/g, "");
  return `OS-N-${d}-${gift.id.slice(0, 6).toUpperCase()}`;
}

/** pending → paid. Idempotent. */
export async function markGiftPaid(giftId: string, info: { reference?: string | null; receiptNumber?: string | null; paidAt?: Date }): Promise<NightGiftRecord | null> {
  const [row] = await db
    .update(nightGiftsTable)
    .set({
      status: "paid",
      paidAt: info.paidAt ?? new Date(),
      paymentReference: info.reference ?? undefined,
      receiptNumber: info.receiptNumber ?? undefined,
    })
    .where(and(eq(nightGiftsTable.id, giftId), inArray(nightGiftsTable.status, ["pending_payment", "failed", "expired"])))
    .returning();
  if (row && !row.receiptNumber) {
    const [r] = await db.update(nightGiftsTable).set({ receiptNumber: giftReceiptNumber(row) }).where(eq(nightGiftsTable.id, row.id)).returning();
    return r ?? row;
  }
  return row ?? null;
}

export async function markGiftFailed(giftId: string, status: "failed" | "expired" = "failed"): Promise<NightGiftRecord | null> {
  const [row] = await db
    .update(nightGiftsTable)
    .set({ status })
    .where(and(eq(nightGiftsTable.id, giftId), eq(nightGiftsTable.status, "pending_payment")))
    .returning();
  return row ?? null;
}

export async function findGiftByInvoice(invoiceId: string): Promise<NightGiftRecord | null> {
  const [row] = await db.select().from(nightGiftsTable).where(eq(nightGiftsTable.paymentReference, invoiceId)).limit(1);
  return row ?? null;
}

/** Ask PayGood about one pending gift (the webhook is primary; this is the safety net). */
export async function reconcileGift(gift: NightGiftRecord): Promise<NightGiftRecord> {
  if (gift.status !== "pending_payment") return gift;
  if (gift.paymentProvider === "paygood" && gift.paymentReference) {
    try {
      const inv = await paygood.getInvoice(gift.paymentReference);
      if (inv.status === "paid") {
        await recordPaymentEvent({
          provider: "paygood",
          eventType: "reconcile.InvoicePaid",
          externalId: `reconcile:${inv.invoiceId}`,
          status: "processed",
          amountMinor: inv.amountPaidMinor,
          currency: inv.currency,
          message: `Iftar night gift ${gift.id.slice(0, 8)}: invoice ${inv.invoiceNumber ?? inv.invoiceId} is paid (found by polling).`,
          payload: { ...inv, openSeatNightGiftId: gift.id },
        });
        return (await markGiftPaid(gift.id, {
          reference: inv.invoiceId,
          receiptNumber: inv.invoiceNumber ? `PG-${inv.invoiceNumber}` : null,
          paidAt: inv.paidAt ? new Date(inv.paidAt) : new Date(),
        })) ?? gift;
      }
      if (inv.status === "void") return (await markGiftFailed(gift.id)) ?? gift;
    } catch {
      /* try again on the next pass */
    }
  }
  if (Date.now() - gift.createdAt.getTime() > GIFT_HOLD_MS) {
    const expired = await markGiftFailed(gift.id, "expired");
    if (expired && gift.paymentProvider === "paygood" && gift.paymentReference) paygood.voidInvoice(gift.paymentReference).catch(() => undefined);
    return expired ?? gift;
  }
  return gift;
}

export async function reconcilePendingGifts(): Promise<void> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const pending = await db
    .select()
    .from(nightGiftsTable)
    .where(and(eq(nightGiftsTable.status, "pending_payment"), gte(nightGiftsTable.createdAt, since)));
  for (const g of pending) await reconcileGift(g);
  await db.update(nightGiftsTable).set({ status: "expired" }).where(and(eq(nightGiftsTable.status, "pending_payment"), lt(nightGiftsTable.createdAt, since)));
}

/** PayGood checkout supports USD and CAD; a masjid in Canada is asked in CAD, everywhere else in USD. */
export function currencyForCountry(country: string): "CAD" | "USD" {
  return /^(canada|ca)$/i.test(country.trim()) ? "CAD" : "USD";
}

export { iftarNightsTable, nightGiftsTable };
