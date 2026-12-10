import crypto from "node:crypto";
import { and, eq, gte, inArray, lt, or } from "drizzle-orm";
import {
  db,
  pledgesTable,
  partnerMasjidsTable,
  paymentEventsTable,
  integrationSettingsTable,
  type PledgeRecord,
} from "@workspace/db";
import { launchgood, paygood } from "../integrations";
import { logger } from "./logger";

/**
 * Payment lifecycle for virtual seats (Rule 5, B4/B5):
 *
 *   pending_payment ──(PayGood InvoicePaid webhook | invoice polled as paid | test checkout ok)──▶ pledged
 *   awaiting_donation ──(matching public donor seen on LaunchGood | sponsor attests)──────────────▶ pledged
 *   pending_* ──(declined | voided | abandoned | 24 h without payment)────────────────────────────▶ failed / expired
 *   pledged ──(partner confirms meals, oldest first)──▶ partly_served / served
 *
 * Only pledged/partly_served/served pledges count as seats anywhere in the app.
 */

export const PAID_STATUSES = ["pledged", "partly_served", "served"] as const;
export const PENDING_STATUSES = ["pending_payment", "awaiting_donation"] as const;
const PENDING_TTL_MS = 24 * 60 * 60 * 1000;

export function receiptNumberFor(pledge: Pick<PledgeRecord, "id" | "createdAt">): string {
  const d = pledge.createdAt.toISOString().slice(0, 10).replace(/-/g, "");
  return `OS-${d}-${pledge.id.slice(0, 6).toUpperCase()}`;
}

export async function recordPaymentEvent(e: {
  provider: "paygood" | "launchgood" | "mock";
  eventType: string;
  externalId: string;
  signatureValid?: boolean | null;
  status: "processed" | "ignored" | "rejected" | "error" | "received";
  pledgeId?: string | null;
  amountMinor?: number | null;
  currency?: string | null;
  message?: string | null;
  payload?: Record<string, unknown>;
}): Promise<{ duplicate: boolean; id: string | null }> {
  const rows = await db
    .insert(paymentEventsTable)
    .values({
      provider: e.provider,
      eventType: e.eventType,
      externalId: e.externalId,
      signatureValid: e.signatureValid ?? null,
      status: e.status,
      pledgeId: e.pledgeId ?? null,
      amountMinor: e.amountMinor ?? null,
      currency: e.currency ?? null,
      message: e.message ?? null,
      payload: e.payload ?? {},
    })
    .onConflictDoNothing({ target: [paymentEventsTable.provider, paymentEventsTable.externalId] })
    .returning({ id: paymentEventsTable.id });
  return { duplicate: rows.length === 0, id: rows[0]?.id ?? null };
}

export async function updatePaymentEvent(id: string, patch: { status: string; pledgeId?: string | null; message?: string | null }) {
  await db.update(paymentEventsTable).set(patch).where(eq(paymentEventsTable.id, id));
}

/** Pending → pledged. Idempotent: a pledge that is already paid (or served) is left alone. */
export async function markPledgePaid(
  pledgeId: string,
  info: { provider: string; reference?: string | null; receiptNumber?: string | null; paidAt?: Date; verified: boolean },
): Promise<PledgeRecord | null> {
  const [row] = await db
    .update(pledgesTable)
    .set({
      status: "pledged",
      paidAt: info.paidAt ?? new Date(),
      verified: info.verified,
      paymentReference: info.reference ?? undefined,
      receiptNumber: info.receiptNumber ?? undefined,
    })
    .where(and(eq(pledgesTable.id, pledgeId), inArray(pledgesTable.status, [...PENDING_STATUSES, "failed", "expired"])))
    .returning();
  if (row && !row.receiptNumber) {
    const [withReceipt] = await db
      .update(pledgesTable)
      .set({ receiptNumber: receiptNumberFor(row) })
      .where(eq(pledgesTable.id, row.id))
      .returning();
    return withReceipt ?? row;
  }
  return row ?? null;
}

export async function markPledgeFailed(pledgeId: string, status: "failed" | "expired" = "failed"): Promise<PledgeRecord | null> {
  const [row] = await db
    .update(pledgesTable)
    .set({ status })
    .where(and(eq(pledgesTable.id, pledgeId), inArray(pledgesTable.status, [...PENDING_STATUSES])))
    .returning();
  return row ?? null;
}

// ---------------------------------------------------------------- PayGood webhook secret

const WEBHOOK_SETTINGS_KEY = "paygood_webhook";
const TEST_SECRET_KEY = "paygood_test_signing_secret";

export async function getPaygoodWebhookSettings(): Promise<{
  webhookEndpointId?: string;
  url?: string;
  signingSecret?: string;
  eventTypes?: string[];
  registeredAt?: string;
}> {
  const [row] = await db.select().from(integrationSettingsTable).where(eq(integrationSettingsTable.key, WEBHOOK_SETTINGS_KEY)).limit(1);
  return (row?.value as Record<string, never>) ?? {};
}

export async function savePaygoodWebhookSettings(value: Record<string, unknown>) {
  await db
    .insert(integrationSettingsTable)
    .values({ key: WEBHOOK_SETTINGS_KEY, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: integrationSettingsTable.key, set: { value, updatedAt: new Date() } });
}

/** A random secret used only to sign admin "test webhook" deliveries outside live mode. */
export async function getTestSigningSecret(): Promise<string> {
  const [row] = await db.select().from(integrationSettingsTable).where(eq(integrationSettingsTable.key, TEST_SECRET_KEY)).limit(1);
  const existing = (row?.value as { secret?: string } | undefined)?.secret;
  if (existing) return existing;
  const secret = `whsec_test_${crypto.randomBytes(24).toString("hex")}`;
  await db
    .insert(integrationSettingsTable)
    .values({ key: TEST_SECRET_KEY, value: { secret }, updatedAt: new Date() })
    .onConflictDoNothing();
  return secret;
}

/** Secrets accepted for signature verification, strongest first. */
export async function getAcceptedWebhookSecrets(): Promise<{ secret: string; kind: "env" | "registered" | "test" }[]> {
  const out: { secret: string; kind: "env" | "registered" | "test" }[] = [];
  const env = process.env["PAYGOOD_WEBHOOK_SECRET"]?.trim();
  if (env) out.push({ secret: env, kind: "env" });
  const stored = await getPaygoodWebhookSettings();
  if (stored.signingSecret) out.push({ secret: stored.signingSecret, kind: "registered" });
  if (paygood.getDonationMode() !== "paygood_live") out.push({ secret: await getTestSigningSecret(), kind: "test" });
  return out;
}

// ---------------------------------------------------------------- Reconciliation

function normaliseName(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9؀-ۿ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function donorMatchesPledge(
  donor: { name: string; amountMinor?: number; currency?: string; createdAt?: string },
  pledge: Pick<PledgeRecord, "amountMinor" | "currency" | "createdAt" | "donorDisplayName">,
): boolean {
  if (!donor.createdAt) return false;
  const donatedAt = new Date(donor.createdAt).getTime();
  if (Number.isNaN(donatedAt) || donatedAt < pledge.createdAt.getTime() - 2 * 60 * 1000) return false;
  const wanted = normaliseName(pledge.donorDisplayName);
  const got = normaliseName(donor.name);
  if (!wanted || !got) return false;
  const nameOk = got === wanted || got.startsWith(`${wanted} `) || wanted.startsWith(`${got} `);
  if (!nameOk) return false;
  // Amount, when public, must cover the pledge in the same currency (donors may round up)
  if (donor.amountMinor != null) {
    if (donor.currency && donor.currency.toUpperCase() !== pledge.currency.toUpperCase()) return false;
    if (donor.amountMinor < pledge.amountMinor) return false;
  }
  return true;
}

export interface ReconcileOutcome {
  pledgeId: string;
  before: string;
  after: string;
  message: string;
}

export async function reconcilePledge(pledge: PledgeRecord, opts: { fresh?: boolean } = {}): Promise<ReconcileOutcome> {
  const before = pledge.status;
  const done = (after: string, message: string): ReconcileOutcome => ({ pledgeId: pledge.id, before, after, message });
  const attestedUnverified =
    pledge.paymentProvider === "launchgood_link" && pledge.status === "pledged" && !pledge.verified;
  if (!attestedUnverified && !PENDING_STATUSES.includes(pledge.status as (typeof PENDING_STATUSES)[number])) {
    return done(pledge.status, "Not pending.");
  }

  // PayGood invoice
  if (pledge.paymentProvider === "paygood" && pledge.paymentReference?.startsWith("inv")) {
    try {
      const inv = await paygood.getInvoice(pledge.paymentReference, opts);
      const isPaid = inv.status.toLowerCase() === "paid" || (inv.amountPaidMinor > 0 && inv.amountRemainingMinor === 0);
      if (isPaid) {
        const evt = await recordPaymentEvent({
          provider: "paygood",
          eventType: "reconcile.InvoicePaid",
          externalId: `reconcile:${inv.invoiceId}`,
          status: "processed",
          pledgeId: pledge.id,
          amountMinor: inv.amountPaidMinor,
          currency: inv.currency,
          message: `Invoice ${inv.invoiceNumber ?? inv.invoiceId} is paid (found by polling).`,
          payload: { ...inv },
        });
        void evt;
        await markPledgePaid(pledge.id, {
          provider: "paygood",
          reference: inv.invoiceId,
          receiptNumber: inv.invoiceNumber ? `PG-${inv.invoiceNumber}` : null,
          paidAt: inv.paidAt ? new Date(inv.paidAt) : new Date(),
          verified: true,
        });
        return done("pledged", `PayGood invoice ${inv.invoiceNumber ?? inv.invoiceId} paid.`);
      }
      if (inv.status === "void") {
        await markPledgeFailed(pledge.id);
        return done("failed", "PayGood invoice was voided.");
      }
    } catch (err) {
      return done(before, err instanceof Error ? err.message : "PayGood check failed.");
    }
  }

  // LaunchGood public donor match
  if (pledge.paymentProvider === "launchgood_link" && (pledge.status === "awaiting_donation" || attestedUnverified)) {
    const [partner] = await db.select().from(partnerMasjidsTable).where(eq(partnerMasjidsTable.id, pledge.partnerMasjidId)).limit(1);
    // Sample campaigns list only the built-in sample rows plus gifts simulated from the admin console.
    if (partner) {
      const donors = await launchgood.getPublicDonors(partner.launchgoodCampaignId, { fresh: true, limit: 100 });
      for (const d of donors) {
        if (!donorMatchesPledge(d, pledge)) continue;
        const donorKey = `donor:${partner.launchgoodCampaignId}:${d.createdAt}:${normaliseName(d.name)}:${d.amountMinor ?? "hidden"}`;
        // The unique (provider, externalId) index stops one donation being matched to two pledges
        const evt = await recordPaymentEvent({
          provider: "launchgood",
          eventType: "donor.matched",
          externalId: donorKey,
          status: "processed",
          pledgeId: pledge.id,
          amountMinor: d.amountMinor ?? null,
          currency: d.currency ?? pledge.currency,
          message: launchgood.isMockCampaign(partner.launchgoodCampaignId)
            ? `Matched simulated sample donor "${d.name}" on the sample campaign (no real money).`
            : `Matched public donor "${d.name}" on LaunchGood campaign ${partner.launchgoodCampaignId}.`,
          payload: { name: d.name, donatedAt: d.createdAt ?? null, amountMinor: d.amountMinor ?? null, currency: d.currency ?? null },
        });
        if (evt.duplicate) continue;
        if (attestedUnverified) {
          await db.update(pledgesTable).set({ verified: true, paidAt: d.createdAt ? new Date(d.createdAt) : new Date() }).where(eq(pledgesTable.id, pledge.id));
          return done("pledged", `Self-attested donation now verified: "${d.name}" seen on LaunchGood.`);
        }
        await markPledgePaid(pledge.id, {
          provider: "launchgood_link",
          reference: `launchgood:${partner.launchgoodCampaignId}:${d.createdAt}`,
          paidAt: d.createdAt ? new Date(d.createdAt) : new Date(),
          verified: true,
        });
        return done("pledged", `Donation by "${d.name}" seen on LaunchGood.`);
      }
    }
  }

  if (attestedUnverified) return done(before, "Still unverified: no matching public donor yet.");
  if (Date.now() - pledge.createdAt.getTime() > PENDING_TTL_MS) {
    await markPledgeFailed(pledge.id, "expired");
    if (pledge.paymentProvider === "paygood" && pledge.paymentReference?.startsWith("inv")) {
      paygood.voidInvoice(pledge.paymentReference).catch(() => undefined);
    }
    return done("expired", "No payment within 24 hours; no seats were held.");
  }
  return done(before, "Still waiting for payment.");
}

let lastReconcileAt: Date | null = null;
export function getLastReconcileAt() {
  return lastReconcileAt;
}

export async function reconcileAllPending(): Promise<{ checked: number; paid: number; failed: number; stillPending: number; messages: string[] }> {
  const since = new Date(Date.now() - 3 * PENDING_TTL_MS);
  const pending = await db
    .select()
    .from(pledgesTable)
    .where(
      and(
        gte(pledgesTable.createdAt, since),
        or(
          inArray(pledgesTable.status, [...PENDING_STATUSES]),
          and(eq(pledgesTable.paymentProvider, "launchgood_link"), eq(pledgesTable.status, "pledged"), eq(pledgesTable.verified, false)),
        ),
      ),
    );
  // Very old pendings simply expire
  await db
    .update(pledgesTable)
    .set({ status: "expired" })
    .where(and(inArray(pledgesTable.status, [...PENDING_STATUSES]), lt(pledgesTable.createdAt, since)));

  let paid = 0;
  let failed = 0;
  let stillPending = 0;
  const messages: string[] = [];
  for (const p of pending) {
    const r = await reconcilePledge(p);
    if (PAID_STATUSES.includes(r.after as (typeof PAID_STATUSES)[number])) paid++;
    else if (r.after === "failed" || r.after === "expired") failed++;
    else stillPending++;
    if (r.after !== r.before) messages.push(`${p.id.slice(0, 8)}: ${r.message}`);
  }
  lastReconcileAt = new Date();
  return { checked: pending.length, paid, failed, stillPending, messages };
}

/** Background safety net: webhooks are primary, but poll pending pledges every 90 s. */
export function startPaymentReconciler() {
  const timer = setInterval(() => {
    reconcileAllPending().catch((err) => logger.warn({ err: String(err) }, "payment reconcile failed"));
    import("./nights")
      .then((m) => m.reconcilePendingGifts())
      .catch((err) => logger.warn({ err: String(err) }, "night gift reconcile failed"));
  }, 90_000);
  timer.unref();
}
