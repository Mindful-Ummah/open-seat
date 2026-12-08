import { Router, type IRouter, type Request } from "express";
import { eq } from "drizzle-orm";
import { db, pledgesTable } from "@workspace/db";
import { paygood } from "../integrations";
import {
  getAcceptedWebhookSecrets,
  markPledgeFailed,
  markPledgePaid,
  recordPaymentEvent,
  updatePaymentEvent,
} from "../lib/payments";
import { logger } from "../lib/logger";
import { findGiftByInvoice, markGiftFailed, markGiftPaid } from "../lib/nights";

/**
 * POST /api/webhooks/paygood — PayGood merchant webhooks (https://docs.paygood.com/guides/webhooks).
 * Verifies the HMAC over the raw body, de-duplicates by Merchant-Webhook-Id, logs every delivery
 * (accepted or not) for the admin Payments screen, and answers 2xx quickly.
 */
const router: IRouter = Router();

type RawRequest = Request & { rawBody?: Buffer };

interface PayGoodDelivery {
  id?: string;
  type?: string;
  createdAt?: string;
  data?: Record<string, unknown> & {
    invoiceId?: string;
    invoiceNumber?: string;
    paymentId?: string;
    amount?: number;
    currency?: string;
    paidAt?: string;
    declineMessage?: string;
  };
}

router.post("/webhooks/paygood", async (req: RawRequest, res, next) => {
  try {
    const raw = req.rawBody ? req.rawBody.toString("utf8") : JSON.stringify(req.body ?? {});
    const deliveryId = req.header("Merchant-Webhook-Id") ?? undefined;
    const timestamp = req.header("Merchant-Webhook-Timestamp") ?? undefined;
    const signature = req.header("Merchant-Webhook-Signature") ?? undefined;
    const body = (req.body ?? {}) as PayGoodDelivery;
    const eventType = body.type ?? "unknown";
    const externalId = deliveryId || body.id || `unsigned:${Date.now()}`;

    const secrets = await getAcceptedWebhookSecrets();
    let verified: { valid: boolean; reason?: string; kind?: string } = { valid: false, reason: "no signing secret configured" };
    for (const s of secrets) {
      const v = paygood.verifyWebhookSignature({ rawBody: raw, deliveryId, timestamp, signatureHeader: signature, secret: s.secret });
      if (v.valid) {
        verified = { valid: true, kind: s.kind };
        break;
      }
      verified = v;
    }

    const evt = await recordPaymentEvent({
      provider: "paygood",
      eventType,
      externalId,
      signatureValid: verified.valid,
      status: verified.valid ? "received" : "rejected",
      amountMinor: typeof body.data?.amount === "number" ? body.data.amount : null,
      currency: typeof body.data?.currency === "string" ? body.data.currency : null,
      message: verified.valid ? (verified.kind === "test" ? "Signed with the sandbox test secret." : null) : `Rejected: ${verified.reason}`,
      payload: body as Record<string, unknown>,
    });

    if (!verified.valid) {
      res.status(401).json({ error: "Invalid webhook signature." });
      return;
    }
    if (evt.duplicate || !evt.id) {
      res.json({ ok: true, duplicate: true });
      return;
    }

    // Process (fast, no outbound calls)
    let status: "processed" | "ignored" = "ignored";
    let message = `No action for ${eventType}.`;
    let pledgeId: string | null = null;
    const invoiceId = body.data?.invoiceId;

    if (invoiceId && (eventType === "invoices.InvoicePaid" || eventType === "invoices.InvoiceSent")) {
      const [pledge] = await db.select().from(pledgesTable).where(eq(pledgesTable.paymentReference, invoiceId)).limit(1);
      const gift = pledge ? null : await findGiftByInvoice(invoiceId);
      if (gift) {
        // Sponsoring a masjid's iftar night
        if (eventType === "invoices.InvoicePaid") {
          const updated = await markGiftPaid(gift.id, {
            reference: invoiceId,
            receiptNumber: body.data?.invoiceNumber ? `PG-${body.data.invoiceNumber}` : gift.receiptNumber,
            paidAt: body.data?.paidAt ? new Date(body.data.paidAt) : new Date(),
          });
          message = updated ? `Iftar night gift ${gift.id.slice(0, 8)} marked paid.` : "Iftar night gift was already paid.";
        } else {
          message = `Invoice ${body.data?.invoiceNumber ?? invoiceId} sent to the sponsor (iftar night gift).`;
        }
        status = "processed";
      } else if (!pledge) {
        message = `No Open Seat pledge for invoice ${invoiceId}.`;
      } else {
        pledgeId = pledge.id;
        if (eventType === "invoices.InvoicePaid") {
          const updated = await markPledgePaid(pledge.id, {
            provider: pledge.paymentProvider,
            reference: invoiceId,
            receiptNumber: body.data?.invoiceNumber ? `PG-${body.data.invoiceNumber}` : pledge.receiptNumber,
            paidAt: body.data?.paidAt ? new Date(body.data.paidAt) : new Date(),
            verified: true,
          });
          status = "processed";
          message = updated ? `Pledge ${pledge.id.slice(0, 8)} marked paid (${pledge.seats} seat${pledge.seats === 1 ? "" : "s"}).` : "Pledge was already paid.";
        } else {
          status = "processed";
          message = `Invoice ${body.data?.invoiceNumber ?? invoiceId} sent to the sponsor.`;
        }
      }
    } else if (eventType === "payments.PaymentDeclined" && invoiceId) {
      const [pledge] = await db.select().from(pledgesTable).where(eq(pledgesTable.paymentReference, invoiceId)).limit(1);
      const gift = pledge ? null : await findGiftByInvoice(invoiceId);
      if (gift) {
        await markGiftFailed(gift.id);
        status = "processed";
        message = `Payment declined${body.data?.declineMessage ? `: ${body.data.declineMessage}` : ""}. The night was not marked sponsored.`;
      }
      if (pledge) {
        pledgeId = pledge.id;
        await markPledgeFailed(pledge.id);
        status = "processed";
        message = `Payment declined${body.data?.declineMessage ? `: ${body.data.declineMessage}` : ""}. No seats were added.`;
      }
    } else if (eventType.startsWith("payments.")) {
      status = "ignored";
      message = `${eventType} logged (payments map to pledges through their invoice).`;
    }

    await updatePaymentEvent(evt.id, { status, pledgeId, message });
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err: String(err) }, "paygood webhook failed");
    next(err);
  }
});

export default router;
