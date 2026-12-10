import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  db,
  partnerMasjidsTable,
  pledgesTable,
  mealConfirmationsTable,
  type PledgeRecord,
  type PartnerMasjidRecord,
} from "@workspace/db";
import {
  CreateVirtualSeatPledgeBody,
  ConfirmVirtualSeatMealsBody,
  LinkLaunchGoodPartnerBody,
  CompleteMockPaymentBody,
} from "@workspace/api-zod";
import { launchgood, paygood } from "../integrations";
import { confirmMealsTransactional } from "../lib/queries";
import { getLocalDateString } from "../lib/prayerTime";
import {
  PAID_STATUSES,
  markPledgeFailed,
  markPledgePaid,
  receiptNumberFor,
  reconcilePledge,
  recordPaymentEvent,
} from "../lib/payments";
import { logger } from "../lib/logger";
import { linkLaunchGoodCampaign } from "../lib/partners";
import { CAMPAIGN_SORTS, LaunchGoodRateLimited, type CampaignSort } from "../integrations/launchgood";
import { haversineKm } from "../lib/prayerTime";
import { ListCampaignsNearbyQueryParams } from "@workspace/api-zod";
import { usersTable } from "@workspace/db";

const router: IRouter = Router();

/**
 * The meal date is in the partner's time zone: a pledge made before the partner's iftar counts for
 * today's iftar there, after it for tomorrow's (East Africa is ~8 h ahead of the US East Coast).
 * Without the partner's coordinates we treat 18:30 local time as "iftar is over".
 */
export function mealDateForPartner(timeZone: string, now = new Date()): { mealDate: string; forTomorrow: boolean } {
  let hour = 0;
  let minute = 0;
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
    hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
    minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  } catch {
    /* fall back to UTC */
  }
  const afterIftar = hour * 60 + minute >= 18 * 60 + 30;
  const date = afterIftar ? new Date(now.getTime() + 24 * 60 * 60 * 1000) : now;
  return { mealDate: getLocalDateString(timeZone, date), forTomorrow: afterIftar };
}

function serializePledge(p: PledgeRecord, partner: PartnerMasjidRecord) {
  return {
    id: p.id,
    partnerMasjidId: p.partnerMasjidId,
    partnerMasjidName: partner.name,
    partnerCity: `${partner.city}, ${partner.country}`,
    partnerTimeZone: partner.timeZone,
    seats: p.seats,
    seatsServed: p.seatsServed,
    amountMinor: p.amountMinor,
    currency: p.currency,
    mealDate: p.mealDate,
    status: p.status,
    paymentProvider: p.paymentProvider,
    paymentReference: p.paymentReference,
    checkoutUrl: PENDING.has(p.status) ? p.checkoutUrl : null,
    isTest: p.isTest,
    verified: p.verified,
    paidAt: p.paidAt ? p.paidAt.toISOString() : null,
    receiptNumber: p.receiptNumber,
    donorDisplayName: p.donorDisplayName,
    servedConfirmedAt: null as string | null,
    servedConfirmedBy: null as "partner" | "admin" | null,
    createdAt: p.createdAt.toISOString(),
  };
}

/**
 * Adds who said the meals were served, and when. "Served" is only ever set by a meal confirmation
 * from the partner's contact or an Open Seat admin (Rule 5), so the sponsor can see exactly that.
 */
async function sendPledge(p: PledgeRecord, partner: PartnerMasjidRecord) {
  const base = serializePledge(p, partner);
  if (p.seatsServed <= 0) return base;
  const [c] = await db
    .select({ at: mealConfirmationsTable.createdAt, by: mealConfirmationsTable.confirmedByUserId, admin: usersTable.isAdmin })
    .from(mealConfirmationsTable)
    .leftJoin(usersTable, eq(usersTable.id, mealConfirmationsTable.confirmedByUserId))
    .where(and(eq(mealConfirmationsTable.partnerMasjidId, p.partnerMasjidId), eq(mealConfirmationsTable.mealDate, p.mealDate)))
    .limit(1);
  if (!c) return base;
  const byPartner = !!c.by && c.by === partner.contactUserId;
  return { ...base, servedConfirmedAt: c.at.toISOString(), servedConfirmedBy: byPartner ? ("partner" as const) : c.admin ? ("admin" as const) : null };
}

const PENDING = new Set(["pending_payment", "awaiting_donation"]);

async function loadOwnPledge(id: string, userId: string) {
  const [row] = await db
    .select({ pledge: pledgesTable, partner: partnerMasjidsTable })
    .from(pledgesTable)
    .innerJoin(partnerMasjidsTable, eq(pledgesTable.partnerMasjidId, partnerMasjidsTable.id))
    .where(and(eq(pledgesTable.id, id), eq(pledgesTable.sponsorUserId, userId)))
    .limit(1);
  return row ?? null;
}

router.get("/virtual-seats/partners", async (_req, res, next) => {
  try {
    const donationMode = paygood.getDonationMode();
    const partners = await db.select().from(partnerMasjidsTable).where(eq(partnerMasjidsTable.active, true));

    const results = await Promise.all(
      partners.map(async (p) => {
        const today = getLocalDateString(p.timeZone);
        const [pledgeAgg, confirmationRows, campaign, donors] = await Promise.all([
          db
            .select({
              pledged: sql<number>`coalesce(sum(${pledgesTable.seats}), 0)::int`,
              served: sql<number>`coalesce(sum(${pledgesTable.seatsServed}), 0)::int`,
            })
            .from(pledgesTable)
            .where(
              and(
                eq(pledgesTable.partnerMasjidId, p.id),
                eq(pledgesTable.mealDate, today),
                inArray(pledgesTable.status, [...PAID_STATUSES]),
                eq(pledgesTable.verified, true), // self-attested gifts count once LaunchGood shows them
              ),
            ),
          db
            .select({ mealsServed: mealConfirmationsTable.mealsServed })
            .from(mealConfirmationsTable)
            .where(and(eq(mealConfirmationsTable.partnerMasjidId, p.id), eq(mealConfirmationsTable.mealDate, today)))
            .limit(1),
          launchgood.getCampaign(p.launchgoodCampaignId),
          launchgood.getPublicDonors(p.launchgoodCampaignId),
        ]);

        return {
          id: p.id,
          name: p.name,
          city: p.city,
          country: p.country,
          timeZone: p.timeZone,
          launchgoodCampaignId: p.launchgoodCampaignId,
          campaignUrl: campaign?.url ?? p.campaignUrl,
          costPerMealMinor: p.costPerMealMinor,
          currency: p.currency,
          pledgedTonight: pledgeAgg[0]?.pledged ?? 0,
          servedTonight: pledgeAgg[0]?.served ?? 0,
          confirmedMealsTonight: confirmationRows[0]?.mealsServed ?? null,
          campaignTitle: campaign?.title ?? `Daily Community Iftar — ${p.name}`,
          campaignOrganisation: campaign?.organisation ?? p.name,
          raisedMinor: campaign?.raisedMinor ?? 0,
          goalMinor: campaign?.goalMinor ?? 1000000,
          donationMode,
          recentDonors: donors.slice(0, 8).map((d) => ({
            name: d.name,
            amountMinor: d.amountMinor ?? null,
            createdAt: d.createdAt ?? null,
          })),
        };
      }),
    );

    res.json(results);
  } catch (err) {
    next(err);
  }
});

router.get("/virtual-seats/launchgood-campaigns", async (req, res, next) => {
  try {
    const q = typeof req.query["q"] === "string" ? req.query["q"] : "iftar";
    const limitRaw = typeof req.query["limit"] === "string" ? Number(req.query["limit"]) : 12;
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.round(limitRaw), 1), 25) : 12;
    const sortRaw = typeof req.query["sort"] === "string" ? req.query["sort"] : "";
    const sort = (CAMPAIGN_SORTS as readonly string[]).includes(sortRaw) ? (sortRaw as CampaignSort) : undefined;
    const campaigns = await launchgood.searchCampaigns(q, limit, sort);
    res.json({ live: launchgood.isLaunchGoodConfigured(), campaigns });
  } catch (err) {
    next(err);
  }
});

/**
 * "Give local": LaunchGood campaigns near a point the visitor chose or allowed. The point is used
 * for this one answer and is not stored (the request log drops query strings).
 */
router.get("/give/nearby", async (req, res, next) => {
  try {
    const parsed = ListCampaignsNearbyQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "lat, lng and km are required." });
      return;
    }
    const { lat, lng } = parsed.data;
    const km = parsed.data.km ?? 50;
    const result = await launchgood.campaignsNear(lat, lng, km);
    const campaigns = result.campaigns
      .map((c) => ({
        id: c.launchgoodCampaignId,
        title: c.title,
        organisation: c.organisation,
        url: c.url,
        categories: c.categories ?? [],
        location: c.location ?? null,
        lat: c.latitude ?? null,
        lng: c.longitude ?? null,
        distanceKm: c.latitude != null && c.longitude != null ? Math.round(haversineKm(lat, lng, c.latitude, c.longitude) * 10) / 10 : null,
        raisedMinor: c.raisedMinor,
        goalMinor: c.goalMinor,
        currency: c.currency,
        donationCount: c.donationCount ?? 0,
        daysLeft: c.daysLeft ?? null,
        zakatVerified: Boolean(c.zakatVerified),
      }))
      .sort((a, b) => (a.distanceKm ?? 9e9) - (b.distanceKm ?? 9e9));
    res.setHeader("Cache-Control", "no-store");
    res.json({ live: result.live, truncated: result.truncated, campaigns });
  } catch (err) {
    if (err instanceof LaunchGoodRateLimited) {
      res.setHeader("Retry-After", String(err.retryAfterSeconds));
      res.status(429).json({ error: `LaunchGood is busy. Try again in ${err.retryAfterSeconds} seconds.` });
      return;
    }
    next(err);
  }
});

router.post("/virtual-seats/partners/from-launchgood", async (req, res, next) => {
  try {
    if (!req.currentUser?.isAdmin) {
      res.status(403).json({ error: "Open Seat admin access required to link LaunchGood campaigns." });
      return;
    }
    const parsed = LinkLaunchGoodPartnerBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please provide a valid LaunchGood campaign ID." });
      return;
    }
    const linked = await linkLaunchGoodCampaign(parsed.data.launchgoodCampaignId, parsed.data.costPerMealMinor ?? 500);
    if (!linked) {
      res.status(404).json({ error: "LaunchGood campaign not found." });
      return;
    }
    const { partner, campaign } = linked;
    res.status(201).json({
      id: partner.id,
      name: partner.name,
      city: partner.city,
      country: partner.country,
      timeZone: partner.timeZone,
      launchgoodCampaignId: partner.launchgoodCampaignId,
      campaignUrl: partner.campaignUrl,
      costPerMealMinor: partner.costPerMealMinor,
      currency: partner.currency,
      pledgedTonight: 0,
      servedTonight: 0,
      confirmedMealsTonight: null,
      campaignTitle: campaign.title,
      campaignOrganisation: campaign.organisation,
      raisedMinor: campaign.raisedMinor,
      goalMinor: campaign.goalMinor,
      donationMode: paygood.getDonationMode(),
      recentDonors: [],
    });
  } catch (err) {
    next(err);
  }
});

router.get("/virtual-seats/pledges", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const rows = await db
      .select({ pledge: pledgesTable, partner: partnerMasjidsTable })
      .from(pledgesTable)
      .innerJoin(partnerMasjidsTable, eq(pledgesTable.partnerMasjidId, partnerMasjidsTable.id))
      .where(eq(pledgesTable.sponsorUserId, req.currentUser.id))
      .orderBy(desc(pledgesTable.createdAt));
    res.json(await Promise.all(rows.map((r) => sendPledge(r.pledge, r.partner))));
  } catch (err) {
    next(err);
  }
});

router.get("/virtual-seats/pledges/:id", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    let row = await loadOwnPledge(String(req.params["id"]), req.currentUser.id);
    if (!row) {
      res.status(404).json({ error: "Pledge not found." });
      return;
    }
    // While pending, ask PayGood / LaunchGood directly (cached 3 s) so web and mobile auto-update even without webhooks
    const needsCheck =
      PENDING.has(row.pledge.status) ||
      (row.pledge.paymentProvider === "launchgood_link" && row.pledge.status === "pledged" && !row.pledge.verified);
    if (needsCheck) {
      await reconcilePledge(row.pledge).catch(() => undefined);
      row = (await loadOwnPledge(row.pledge.id, req.currentUser.id)) ?? row;
    }
    res.json(await sendPledge(row.pledge, row.partner));
  } catch (err) {
    next(err);
  }
});

/**
 * Creates the pledge in a pending state and returns where to pay:
 *  - method "paygood" (default): PayGood hosted invoice checkout (sandbox), or the Open Seat test
 *    checkout in mock mode / when PayGood is not fully configured — always labelled "test payment".
 *  - method "launchgood": the partner campaign's own LaunchGood page; we watch its public donors.
 * No seat exists until the payment is confirmed.
 */
router.post("/virtual-seats/pledge", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required to sponsor virtual seats." });
      return;
    }
    const parsed = CreateVirtualSeatPledgeBody.safeParse(req.body);
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path?.[0];
      res.status(400).json({
        error: field === "donorDisplayName" ? "Keep the LaunchGood display name under 60 characters." : "Please choose between 1 and 50 seats.",
      });
      return;
    }

    const [partner] = await db
      .select()
      .from(partnerMasjidsTable)
      .where(and(eq(partnerMasjidsTable.id, parsed.data.partnerMasjidId), eq(partnerMasjidsTable.active, true)))
      .limit(1);
    if (!partner) {
      res.status(404).json({ error: "Partner masjid not found." });
      return;
    }

    const mode = paygood.getDonationMode();
    const method = parsed.data.method ?? (mode === "launchgood_link" ? "launchgood" : "paygood");
    const mealDate = parsed.data.mealDate || mealDateForPartner(partner.timeZone).mealDate;
    const amountMinor = parsed.data.seats * partner.costPerMealMinor;

    // A sandbox "payment" must never be recorded against a real organisation's live campaign.
    const liveCampaign = !launchgood.isMockCampaign(partner.launchgoodCampaignId);
    if (liveCampaign && method !== "launchgood" && mode !== "paygood_live") {
      res.status(400).json({ error: "This is a live LaunchGood campaign. Give on its LaunchGood page; test payments are only for the sample partner." });
      return;
    }

    if (method === "launchgood") {
      const displayName = parsed.data.donorDisplayName?.trim() || req.currentUser.firstName || "";
      const [created] = await db
        .insert(pledgesTable)
        .values({
          sponsorUserId: req.currentUser.id,
          partnerMasjidId: partner.id,
          seats: parsed.data.seats,
          amountMinor,
          currency: partner.currency,
          mealDate,
          launchgoodReference: partner.launchgoodCampaignId,
          verified: false,
          status: "awaiting_donation",
          paymentProvider: "launchgood_link",
          isTest: launchgood.isMockCampaign(partner.launchgoodCampaignId),
          donorDisplayName: displayName,
          checkoutUrl: partner.campaignUrl,
        })
        .returning();
      await recordPaymentEvent({
        provider: "launchgood",
        eventType: "donation.link_opened",
        externalId: `link:${created!.id}`,
        status: "received",
        pledgeId: created!.id,
        amountMinor,
        currency: partner.currency,
        message: `Sponsor sent to LaunchGood campaign ${partner.launchgoodCampaignId}; watching public donors for "${displayName}".`,
      });
      res.status(201).json(await sendPledge(created!, partner));
      return;
    }

    // In-app checkout (PayGood sandbox, or Open Seat test checkout)
    const [created] = await db
      .insert(pledgesTable)
      .values({
        sponsorUserId: req.currentUser.id,
        partnerMasjidId: partner.id,
        seats: parsed.data.seats,
        amountMinor,
        currency: partner.currency,
        mealDate,
        launchgoodReference: partner.launchgoodCampaignId,
        verified: false,
        status: "pending_payment",
        paymentProvider: "mock",
        isTest: mode !== "paygood_live",
      })
      .returning();
    let pledge = created!;

    let fallbackReason: string | null = null;
    if ((mode === "paygood_sandbox" || mode === "paygood_live") && paygood.isPayGoodReady()) {
      try {
        const email = req.currentUser.email;
        const isDemoEmail = !email || /@(openseat\.app|seed\.openseat\.app|users\.openseat\.app)$/i.test(email);
        const checkout = await paygood.createInvoiceCheckout({
          pledgeId: pledge.id,
          seats: pledge.seats,
          amountMinor,
          currency: partner.currency,
          partnerName: partner.name,
          partnerCity: `${partner.city}, ${partner.country}`,
          mealDate,
          sponsorFirstName: req.currentUser.firstName || "Sponsor",
          sponsorLastName: req.currentUser.lastName,
          // Demo personas get a reserved example.org address so PayGood never emails a stranger
          customerEmail: isDemoEmail ? `sponsor+${pledge.id.slice(0, 8)}@example.org` : email,
        });
        const [updated] = await db
          .update(pledgesTable)
          .set({
            paymentProvider: "paygood",
            paymentReference: checkout.invoiceId,
            checkoutUrl: checkout.checkoutUrl,
            receiptNumber: checkout.invoiceNumber ? `PG-${checkout.invoiceNumber}` : null,
          })
          .where(eq(pledgesTable.id, pledge.id))
          .returning();
        pledge = updated!;
        await recordPaymentEvent({
          provider: "paygood",
          eventType: "checkout.invoice_issued",
          externalId: `issued:${checkout.invoiceId}`,
          status: "processed",
          pledgeId: pledge.id,
          amountMinor,
          currency: partner.currency,
          message: `Invoice ${checkout.invoiceNumber ?? checkout.invoiceId} issued; donor sent to PayGood checkout.`,
          payload: { invoiceId: checkout.invoiceId, invoiceNumber: checkout.invoiceNumber, customerId: checkout.customerId },
        });
      } catch (err) {
        fallbackReason = err instanceof Error ? err.message : "PayGood checkout failed.";
        logger.warn({ err: fallbackReason, pledgeId: pledge.id }, "PayGood checkout failed; using test checkout");
      }
    } else if (mode === "paygood_sandbox" || mode === "paygood_live") {
      fallbackReason = paygood.isPayGoodConfigured()
        ? "PAYGOOD_MERCHANT_ID (mer_…) is not set, so the Open Seat test checkout is used."
        : "PAYGOOD_API_KEY is not set, so the Open Seat test checkout is used.";
    }

    if (pledge.paymentProvider === "mock") {
      if (mode === "paygood_live") {
        // Never fake a live payment
        await markPledgeFailed(pledge.id);
        res.status(502).json({ error: `PayGood checkout is unavailable right now. ${fallbackReason ?? ""}`.trim() });
        return;
      }
      const ref = `test_inv_${pledge.id.slice(0, 8)}`;
      const [updated] = await db
        .update(pledgesTable)
        .set({ paymentReference: ref, checkoutUrl: `/checkout/test/${pledge.id}`, isTest: true })
        .where(eq(pledgesTable.id, pledge.id))
        .returning();
      pledge = updated!;
      await recordPaymentEvent({
        provider: "mock",
        eventType: "checkout.test_opened",
        externalId: `test-open:${pledge.id}`,
        status: fallbackReason ? "error" : "received",
        pledgeId: pledge.id,
        amountMinor,
        currency: partner.currency,
        message: fallbackReason ?? "Mock mode: Open Seat test checkout (no money moves).",
      });
    }

    res.status(201).json(await sendPledge(pledge, partner));
  } catch (err) {
    next(err);
  }
});

router.post("/virtual-seats/pledges/:id/sync", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const row = await loadOwnPledge(String(req.params["id"]), req.currentUser.id);
    if (!row) {
      res.status(404).json({ error: "Pledge not found." });
      return;
    }
    await reconcilePledge(row.pledge, { fresh: true });
    const fresh = await loadOwnPledge(row.pledge.id, req.currentUser.id);
    res.json(await sendPledge(fresh!.pledge, fresh!.partner));
  } catch (err) {
    next(err);
  }
});

router.post("/virtual-seats/pledges/:id/mock-pay", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const parsed = CompleteMockPaymentBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "outcome must be succeed or fail." });
      return;
    }
    const row = await loadOwnPledge(String(req.params["id"]), req.currentUser.id);
    if (!row) {
      res.status(404).json({ error: "Pledge not found." });
      return;
    }
    if (row.pledge.paymentProvider !== "mock" || paygood.getDonationMode() === "paygood_live") {
      res.status(400).json({ error: "This pledge is paid through PayGood, not the test checkout." });
      return;
    }
    if (row.pledge.status !== "pending_payment") {
      res.json(await sendPledge(row.pledge, row.partner));
      return;
    }
    if (parsed.data.outcome === "succeed") {
      await markPledgePaid(row.pledge.id, {
        provider: "mock",
        reference: row.pledge.paymentReference,
        receiptNumber: receiptNumberFor(row.pledge),
        verified: true,
      });
    } else {
      await markPledgeFailed(row.pledge.id);
    }
    await recordPaymentEvent({
      provider: "mock",
      eventType: parsed.data.outcome === "succeed" ? "test.payment_succeeded" : "test.payment_declined",
      externalId: `test-pay:${row.pledge.id}`,
      status: "processed",
      pledgeId: row.pledge.id,
      amountMinor: row.pledge.amountMinor,
      currency: row.pledge.currency,
      message: parsed.data.outcome === "succeed" ? "Test payment succeeded (no money moved)." : "Test payment declined; no seats were added.",
    });
    const fresh = await loadOwnPledge(row.pledge.id, req.currentUser.id);
    res.json(await sendPledge(fresh!.pledge, fresh!.partner));
  } catch (err) {
    next(err);
  }
});

router.post("/virtual-seats/pledges/:id/attest", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const row = await loadOwnPledge(String(req.params["id"]), req.currentUser.id);
    if (!row) {
      res.status(404).json({ error: "Pledge not found." });
      return;
    }
    if (row.pledge.paymentProvider !== "launchgood_link") {
      res.status(400).json({ error: "Only LaunchGood donations can be confirmed this way." });
      return;
    }
    // First try to see the donation for real
    await reconcilePledge(row.pledge);
    let fresh = (await loadOwnPledge(row.pledge.id, req.currentUser.id))!;
    if (fresh.pledge.status === "awaiting_donation") {
      // Brief: "pledged (unverified)" — never served ahead of verified pledges
      await markPledgePaid(row.pledge.id, { provider: "launchgood_link", verified: false });
      await recordPaymentEvent({
        provider: "launchgood",
        eventType: "donation.self_attested",
        externalId: `attest:${row.pledge.id}`,
        status: "processed",
        pledgeId: row.pledge.id,
        amountMinor: row.pledge.amountMinor,
        currency: row.pledge.currency,
        message: "Sponsor tapped “I've donated”. Stored as pledged (unverified) until the public donor appears.",
      });
      fresh = (await loadOwnPledge(row.pledge.id, req.currentUser.id))!;
    }
    res.json(await sendPledge(fresh.pledge, fresh.partner));
  } catch (err) {
    next(err);
  }
});

router.post("/virtual-seats/pledges/:id/cancel", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const row = await loadOwnPledge(String(req.params["id"]), req.currentUser.id);
    if (!row) {
      res.status(404).json({ error: "Pledge not found." });
      return;
    }
    // Paid a moment ago? Ask PayGood first, so a paid pledge is never cancelled
    const outcome = PENDING.has(row.pledge.status) ? await reconcilePledge(row.pledge) : null;
    if (outcome && PENDING.has(outcome.after)) {
      await markPledgeFailed(row.pledge.id, "expired");
      if (row.pledge.paymentProvider === "paygood" && row.pledge.paymentReference?.startsWith("inv")) {
        paygood.voidInvoice(row.pledge.paymentReference).catch(() => undefined);
      }
      await recordPaymentEvent({
        provider: row.pledge.paymentProvider === "launchgood_link" ? "launchgood" : row.pledge.paymentProvider === "paygood" ? "paygood" : "mock",
        eventType: "checkout.abandoned",
        externalId: `abandon:${row.pledge.id}`,
        status: "processed",
        pledgeId: row.pledge.id,
        message: "Sponsor left the checkout; no seats were added.",
      });
    }
    const fresh = await loadOwnPledge(row.pledge.id, req.currentUser.id);
    res.json(await sendPledge(fresh!.pledge, fresh!.partner));
  } catch (err) {
    next(err);
  }
});

router.post("/virtual-seats/confirm-meals", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const parsed = ConfirmVirtualSeatMealsBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please provide partner masjid, meal date, and meals served." });
      return;
    }
    const [partner] = await db.select().from(partnerMasjidsTable).where(eq(partnerMasjidsTable.id, parsed.data.partnerMasjidId)).limit(1);
    if (!partner) {
      res.status(404).json({ error: "Partner masjid not found." });
      return;
    }
    // Rule 5: only the partner's own contact (or an Open Seat admin) may say meals were served.
    const isAllowed = req.currentUser.isAdmin || (partner.contactUserId && partner.contactUserId === req.currentUser.id);
    if (!isAllowed) {
      res.status(403).json({ error: "Only the partner masjid's contact or an Open Seat admin can confirm meals served." });
      return;
    }
    const result = await confirmMealsTransactional({
      partnerMasjidId: partner.id,
      mealDate: parsed.data.mealDate,
      mealsServed: parsed.data.mealsServed,
      confirmedByUserId: req.currentUser.id,
    });
    res.json({ confirmationId: result.confirmationId, totalAllocated: result.totalAllocated, mealsServed: parsed.data.mealsServed });
  } catch (err) {
    next(err);
  }
});

export default router;
