import crypto from "node:crypto";
import { Router, type IRouter, type Request } from "express";
import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db, pledgesTable, partnerMasjidsTable, paymentEventsTable, usersTable, lookupCacheTable, masjidsTable, tablesTable } from "@workspace/db";
import { RegisterPaygoodWebhookBody, SendTestWebhookBody } from "@workspace/api-zod";
import { launchgood, paygood } from "../integrations";
import { OSM_ATTRIBUTION } from "../integrations/osm";
import { isDemoLoginEnabled } from "./auth";
import {
  PAID_STATUSES,
  PENDING_STATUSES,
  getLastReconcileAt,
  getPaygoodWebhookSettings,
  getTestSigningSecret,
  reconcileAllPending,
  savePaygoodWebhookSettings,
  reconcilePledge,
} from "../lib/payments";

/** Open Seat admin — Payments console: every pledge with its receipt, plus the webhook log. */
const router: IRouter = Router();

function originOf(req: Request): string {
  const proto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0] || req.protocol || "https";
  const host = (req.headers["x-forwarded-host"] as string | undefined) || req.headers["host"] || "localhost";
  return `${proto}://${host}`;
}

async function paygoodStatus(req: Request, message: string | null = null) {
  const stored = await getPaygoodWebhookSettings();
  return {
    configured: paygood.isPayGoodConfigured(),
    merchantIdSet: paygood.getPayGoodMerchantId() !== null,
    mode: paygood.getDonationMode(),
    apiBase: paygood.getApiBase(),
    webhookUrl: stored.url ?? `${originOf(req)}/api/webhooks/paygood`,
    webhookEndpointId: stored.webhookEndpointId ?? null,
    webhookEvents: stored.eventTypes ?? [],
    webhookSecretSet: Boolean(process.env["PAYGOOD_WEBHOOK_SECRET"]?.trim() || stored.signingSecret),
    message,
  };
}

function requireAdmin(req: Request, res: import("express").Response, next: import("express").NextFunction) {
  if (!req.currentUser?.isAdmin) {
    res.status(403).json({ error: "Open Seat admin access required." });
    return;
  }
  next();
}

/** Admin → Settings: what is configured. Secrets are never returned, only whether they are set. */
router.get("/admin/settings", requireAdmin, async (req, res, next) => {
  try {
    const stored = await getPaygoodWebhookSettings();
    const mid = paygood.getPayGoodMerchantId();
    const day = 24 * 60 * 60 * 1000;
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const [partners, lastEvent, cache, demoMasjids, demoTables] = await Promise.all([
      db.select().from(partnerMasjidsTable).orderBy(partnerMasjidsTable.name),
      db.select({ at: paymentEventsTable.createdAt }).from(paymentEventsTable).where(eq(paymentEventsTable.provider, "paygood")).orderBy(desc(paymentEventsTable.createdAt)).limit(1),
      db.select({ n: sql<number>`count(*)::int`, last: sql<Date | null>`max(${lookupCacheTable.fetchedAt})` }).from(lookupCacheTable),
      db.select({ n: sql<number>`count(*)::int` }).from(masjidsTable).where(eq(masjidsTable.isDemo, true)),
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(tablesTable)
        .where(and(gte(tablesTable.date, iso(new Date(Date.now() - day))), lte(tablesTable.date, iso(new Date(Date.now() + day))))),
    ]);
    const lastFetched = cache[0]?.last ? new Date(cache[0].last) : null;
    res.json({
      donationMode: paygood.getDonationMode(),
      demoLogin: isDemoLoginEnabled(),
      paygood: {
        mode: paygood.getDonationMode(),
        apiKeySet: paygood.isPayGoodConfigured(),
        merchantIdSet: mid !== null,
        merchantIdHint: mid ? `${mid.slice(0, 8)}…${mid.slice(-4)}` : null,
        apiBase: paygood.getApiBase(),
        webhookUrl: stored.url ?? `${originOf(req)}/api/webhooks/paygood`,
        webhookRegistered: Boolean(stored.webhookEndpointId),
        webhookRegisteredAt: stored.registeredAt ?? null,
        webhookSecretSet: Boolean(process.env["PAYGOOD_WEBHOOK_SECRET"]?.trim() || stored.signingSecret),
        webhookEvents: stored.eventTypes ?? [...paygood.PAYGOOD_WEBHOOK_EVENTS],
        currencies: [...paygood.SUPPORTED_CURRENCIES],
        lastEventAt: lastEvent[0]?.at ? lastEvent[0].at.toISOString() : null,
      },
      launchgood: {
        configured: launchgood.isLaunchGoodConfigured(),
        lastCheckedAt: getLastReconcileAt()?.toISOString() ?? null,
        partners: partners.map((p) => ({
          id: p.id,
          name: p.name,
          city: p.city,
          campaignId: p.launchgoodCampaignId,
          campaignUrl: p.campaignUrl,
          live: !launchgood.isMockCampaign(p.launchgoodCampaignId),
          active: p.active,
        })),
      },
      openstreetmap: {
        cachedLookups: cache[0]?.n ?? 0,
        lastFetchedAt: lastFetched && !Number.isNaN(lastFetched.getTime()) ? lastFetched.toISOString() : null,
        attribution: OSM_ATTRIBUTION,
      },
      environment: {
        nodeEnv: process.env["NODE_ENV"] ?? "development",
        demoMasjids: demoMasjids[0]?.n ?? 0,
        demoTablesTonight: demoTables[0]?.n ?? 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.use("/admin/payments", (req, res, next) => {
  if (!req.currentUser?.isAdmin) {
    res.status(403).json({ error: "Open Seat admin access required." });
    return;
  }
  next();
});

router.get("/admin/payments", async (req, res, next) => {
  try {
    const rows = await db
      .select({ pledge: pledgesTable, partner: partnerMasjidsTable, sponsorFirstName: usersTable.firstName })
      .from(pledgesTable)
      .innerJoin(partnerMasjidsTable, eq(pledgesTable.partnerMasjidId, partnerMasjidsTable.id))
      .leftJoin(usersTable, eq(usersTable.id, pledgesTable.sponsorUserId))
      .orderBy(desc(pledgesTable.createdAt))
      .limit(200);
    const events = await db.select().from(paymentEventsTable).orderBy(desc(paymentEventsTable.createdAt)).limit(200);

    const paidAmountByCurrency: Record<string, number> = {};
    let paidCount = 0;
    let pendingCount = 0;
    let failedCount = 0;
    for (const r of rows) {
      if ((PAID_STATUSES as readonly string[]).includes(r.pledge.status)) {
        paidCount++;
        paidAmountByCurrency[r.pledge.currency] = (paidAmountByCurrency[r.pledge.currency] ?? 0) + r.pledge.amountMinor;
      } else if ((PENDING_STATUSES as readonly string[]).includes(r.pledge.status)) pendingCount++;
      else failedCount++;
    }

    res.json({
      totals: { paidCount, pendingCount, failedCount, paidAmountByCurrency },
      pledges: rows.map((r) => ({
        id: r.pledge.id,
        sponsorFirstName: r.sponsorFirstName ?? null,
        partnerMasjidName: r.partner.name,
        seats: r.pledge.seats,
        seatsServed: r.pledge.seatsServed,
        amountMinor: r.pledge.amountMinor,
        currency: r.pledge.currency,
        mealDate: r.pledge.mealDate,
        status: r.pledge.status,
        paymentProvider: r.pledge.paymentProvider,
        paymentReference: r.pledge.paymentReference,
        receiptNumber: r.pledge.receiptNumber,
        donorDisplayName: r.pledge.donorDisplayName,
        checkoutUrl: r.pledge.checkoutUrl,
        isTest: r.pledge.isTest,
        verified: r.pledge.verified,
        paidAt: r.pledge.paidAt ? r.pledge.paidAt.toISOString() : null,
        createdAt: r.pledge.createdAt.toISOString(),
      })),
      events: events.map((e) => ({
        id: e.id,
        provider: e.provider,
        eventType: e.eventType,
        externalId: e.externalId,
        signatureValid: e.signatureValid,
        status: e.status,
        pledgeId: e.pledgeId,
        amountMinor: e.amountMinor,
        currency: e.currency,
        message: e.message,
        payload: e.payload,
        createdAt: e.createdAt.toISOString(),
      })),
      paygood: await paygoodStatus(req),
      launchgood: {
        configured: launchgood.isLaunchGoodConfigured(),
        awaitingCount: rows.filter((r) => r.pledge.status === "awaiting_donation").length,
        lastCheckedAt: getLastReconcileAt()?.toISOString() ?? null,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/admin/payments/sync", async (_req, res, next) => {
  try {
    res.json(await reconcileAllPending());
  } catch (err) {
    next(err);
  }
});

router.post("/admin/payments/paygood-webhook", async (req, res, next) => {
  try {
    const parsed = RegisterPaygoodWebhookBody.safeParse(req.body ?? {});
    const url = (parsed.success && parsed.data.url?.trim()) || `${originOf(req)}/api/webhooks/paygood`;
    try {
      const endpoint = await paygood.registerWebhookEndpoint(url);
      await savePaygoodWebhookSettings({
        webhookEndpointId: endpoint.webhookEndpointId,
        url: endpoint.url ?? url,
        eventTypes: endpoint.eventTypes ?? [...paygood.PAYGOOD_WEBHOOK_EVENTS],
        signingSecret: endpoint.signingSecret,
        registeredAt: new Date().toISOString(),
      });
      res.json(await paygoodStatus(req, `Registered ${url} with PayGood and stored its signing secret.`));
    } catch (err) {
      res.status(400).json(await paygoodStatus(req, err instanceof Error ? err.message : "Could not register the webhook."));
    }
  } catch (err) {
    next(err);
  }
});

/**
 * Sandbox helper: signs a realistic PayGood delivery with the test secret and POSTs it to our own
 * webhook route over HTTP, so the full verify → process path runs even where PayGood can't reach us
 * (localhost). Refused in live mode.
 */
router.post("/admin/payments/test-webhook", async (req, res, next) => {
  try {
    if (paygood.getDonationMode() === "paygood_live") {
      res.status(400).json({ error: "Test webhooks are disabled in live mode." });
      return;
    }
    const parsed = SendTestWebhookBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "pledgeId is required." });
      return;
    }
    if (parsed.data.eventType === "launchgood.SampleDonation") {
      // LaunchGood has no webhooks and no sandbox. For the sample campaign only, add a sample public
      // donor under the name the sponsor entered, then run the same matching used for live campaigns.
      const [row] = await db
        .select({ pledge: pledgesTable, partner: partnerMasjidsTable })
        .from(pledgesTable)
        .innerJoin(partnerMasjidsTable, eq(pledgesTable.partnerMasjidId, partnerMasjidsTable.id))
        .where(and(eq(pledgesTable.id, parsed.data.pledgeId), eq(pledgesTable.paymentProvider, "launchgood_link")))
        .limit(1);
      const waiting = row && (row.pledge.status === "awaiting_donation" || (row.pledge.status === "pledged" && !row.pledge.verified));
      if (!row || !waiting || !launchgood.isMockCampaign(row.partner.launchgoodCampaignId)) {
        res.status(404).json({ error: "Only a waiting pledge on the sample campaign can be simulated. Live campaigns are matched from LaunchGood itself." });
        return;
      }
      launchgood.addSampleDonor(row.partner.launchgoodCampaignId, {
        name: row.pledge.donorDisplayName || "Sample donor",
        amountMinor: row.pledge.amountMinor,
        currency: row.pledge.currency,
        createdAt: new Date().toISOString(),
        isAnonymous: false,
      });
      const outcome = await reconcilePledge(row.pledge);
      res.json({ delivered: true, statusCode: 200, pledgeStatus: outcome.after, message: `Sample gift added to the sample campaign's supporter list. ${outcome.message}` });
      return;
    }
    const [pledge] = await db
      .select()
      .from(pledgesTable)
      .where(and(eq(pledgesTable.id, parsed.data.pledgeId), inArray(pledgesTable.status, [...PENDING_STATUSES])))
      .limit(1);
    if (!pledge || !pledge.paymentReference) {
      res.status(404).json({ error: "No pending checkout pledge with that id." });
      return;
    }
    const type = parsed.data.eventType === "payments.PaymentDeclined" ? "payments.PaymentDeclined" : "invoices.InvoicePaid";
    const deliveryId = `whkdel_test_${crypto.randomBytes(8).toString("hex")}`;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({
      id: deliveryId,
      type,
      createdAt: new Date().toISOString(),
      data:
        type === "invoices.InvoicePaid"
          ? {
              invoiceId: pledge.paymentReference,
              merchantId: paygood.getPayGoodMerchantId() ?? "mer_test",
              customerId: "cust_test",
              invoiceNumber: pledge.receiptNumber?.replace(/^PG-/, "") ?? `TEST-${pledge.id.slice(0, 6).toUpperCase()}`,
              amount: pledge.amountMinor,
              currency: pledge.currency,
              paidAt: new Date().toISOString(),
            }
          : {
              invoiceId: pledge.paymentReference,
              paymentId: "pay_test",
              merchantId: paygood.getPayGoodMerchantId() ?? "mer_test",
              processor: "test",
              declineCode: "insufficient_funds",
              declineMessage: "Test decline",
              occurredAt: new Date().toISOString(),
            },
    });
    const secret = await getTestSigningSecret();
    const port = process.env["PORT"] ?? "8080";
    const r = await fetch(`http://127.0.0.1:${port}/api/webhooks/paygood`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Merchant-Webhook-Id": deliveryId,
        "Merchant-Webhook-Timestamp": timestamp,
        "Merchant-Webhook-Signature": paygood.signWebhook(body, deliveryId, timestamp, secret),
      },
      body,
    });
    const [after] = await db.select({ status: pledgesTable.status }).from(pledgesTable).where(eq(pledgesTable.id, pledge.id)).limit(1);
    res.json({
      delivered: r.ok,
      statusCode: r.status,
      pledgeStatus: after?.status ?? pledge.status,
      message: r.ok ? `Signed ${type} delivered to /api/webhooks/paygood.` : await r.text(),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
