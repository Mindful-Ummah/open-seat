import { Router, type IRouter } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  db,
  partnerMasjidsTable,
  pledgesTable,
  mealConfirmationsTable,
} from "@workspace/db";
import {
  CreateVirtualSeatPledgeBody,
  ConfirmVirtualSeatMealsBody,
  LinkLaunchGoodPartnerBody,
} from "@workspace/api-zod";
import { launchgood, paygood } from "../integrations";
import { confirmMealsTransactional } from "../lib/queries";
import { getTodayDateString } from "../lib/prayerTime";

const router: IRouter = Router();

router.get("/virtual-seats/partners", async (_req, res, next) => {
  try {
    const today = getTodayDateString();
    const donationMode = paygood.getDonationMode();

    const partners = await db
      .select()
      .from(partnerMasjidsTable)
      .where(eq(partnerMasjidsTable.active, true));

    const results = await Promise.all(
      partners.map(async (p) => {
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
              ),
            ),
          db
            .select({ mealsServed: mealConfirmationsTable.mealsServed })
            .from(mealConfirmationsTable)
            .where(
              and(
                eq(mealConfirmationsTable.partnerMasjidId, p.id),
                eq(mealConfirmationsTable.mealDate, today),
              ),
            )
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
          campaignUrl: p.campaignUrl,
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
          recentDonors: donors.map((d) => ({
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

    const campaigns = await launchgood.searchCampaigns(q, limit);
    res.json({
      live: launchgood.isLaunchGoodConfigured(),
      campaigns,
    });
  } catch (err) {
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

    const campaign = await launchgood.getCampaign(parsed.data.launchgoodCampaignId);
    if (!campaign) {
      res.status(404).json({ error: "LaunchGood campaign not found." });
      return;
    }

    const [existing] = await db
      .select()
      .from(partnerMasjidsTable)
      .where(eq(partnerMasjidsTable.launchgoodCampaignId, campaign.launchgoodCampaignId))
      .limit(1);

    let partner = existing;
    if (partner) {
      if (!partner.active) {
        const [updated] = await db
          .update(partnerMasjidsTable)
          .set({ active: true })
          .where(eq(partnerMasjidsTable.id, partner.id))
          .returning();
        partner = updated!;
      }
    } else {
      const locationParts = (campaign.location || "").split(",").map((s) => s.trim()).filter(Boolean);
      const city = locationParts[0] || campaign.country || "Global";
      const country = locationParts[1] || campaign.country || "International";

      const [created] = await db
        .insert(partnerMasjidsTable)
        .values({
          name: campaign.organisation || campaign.title,
          city,
          country,
          timeZone: "UTC",
          launchgoodCampaignId: campaign.launchgoodCampaignId,
          campaignUrl: campaign.url,
          costPerMealMinor: parsed.data.costPerMealMinor ?? 500,
          currency: campaign.currency || "USD",
          active: true,
        })
        .returning();
      partner = created!;
    }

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
      .select({
        pledge: pledgesTable,
        partner: partnerMasjidsTable,
      })
      .from(pledgesTable)
      .innerJoin(partnerMasjidsTable, eq(pledgesTable.partnerMasjidId, partnerMasjidsTable.id))
      .where(eq(pledgesTable.sponsorUserId, req.currentUser.id))
      .orderBy(desc(pledgesTable.createdAt));

    res.json(
      rows.map((r) => ({
        id: r.pledge.id,
        partnerMasjidId: r.pledge.partnerMasjidId,
        partnerMasjidName: r.partner.name,
        partnerCity: `${r.partner.city}, ${r.partner.country}`,
        seats: r.pledge.seats,
        seatsServed: r.pledge.seatsServed,
        amountMinor: r.pledge.amountMinor,
        currency: r.pledge.currency,
        mealDate: r.pledge.mealDate,
        status: r.pledge.status,
        paymentProvider: r.pledge.paymentProvider,
        paymentReference: r.pledge.paymentReference,
        checkoutUrl: null,
        isTest: r.pledge.isTest,
        createdAt: r.pledge.createdAt.toISOString(),
      })),
    );
  } catch (err) {
    next(err);
  }
});

router.post("/virtual-seats/pledge", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required to pledge virtual seats." });
      return;
    }

    const parsed = CreateVirtualSeatPledgeBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please choose between 1 and 50 seats." });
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

    const mealDate = parsed.data.mealDate || getTodayDateString();
    const amountMinor = parsed.data.seats * partner.costPerMealMinor;
    const mode = paygood.getDonationMode();

    const checkout = await paygood.createCheckout({
      seats: parsed.data.seats,
      amountMinor,
      currency: partner.currency,
      partnerId: partner.id,
      returnUrl: "/virtual-seats",
      sponsorName: req.currentUser.firstName ?? undefined,
      sponsorEmail: req.currentUser.email ?? undefined,
    });

    const provider =
      mode === "launchgood_link"
        ? "launchgood_link"
        : mode === "paygood_live" || mode === "paygood_sandbox"
          ? "paygood"
          : "mock";

    // Rule #5: Virtual seats ALWAYS start as "pledged" with seatsServed = 0
    // and only move to "partly_served" / "served" upon partner confirmation.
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
        verified: provider !== "launchgood_link",
        seatsServed: 0,
        status: "pledged",
        paymentProvider: provider,
        paymentReference: checkout.reference,
        isTest: checkout.isTest,
      })
      .returning();

    res.status(201).json({
      id: created!.id,
      partnerMasjidId: partner.id,
      partnerMasjidName: partner.name,
      partnerCity: `${partner.city}, ${partner.country}`,
      seats: created!.seats,
      seatsServed: created!.seatsServed,
      amountMinor: created!.amountMinor,
      currency: created!.currency,
      mealDate: created!.mealDate,
      status: created!.status,
      paymentProvider: created!.paymentProvider,
      paymentReference: created!.paymentReference,
      checkoutUrl: provider === "launchgood_link" ? partner.campaignUrl : checkout.checkoutUrl,
      isTest: created!.isTest,
      createdAt: created!.createdAt.toISOString(),
    });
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

    const [partner] = await db
      .select()
      .from(partnerMasjidsTable)
      .where(eq(partnerMasjidsTable.id, parsed.data.partnerMasjidId))
      .limit(1);

    if (!partner) {
      res.status(404).json({ error: "Partner masjid not found." });
      return;
    }

    const isAllowed =
      req.currentUser.isAdmin ||
      (partner.contactUserId && partner.contactUserId === req.currentUser.id) ||
      (req.currentUser.masjidAdminForIds?.length ?? 0) > 0;

    if (!isAllowed) {
      res.status(403).json({ error: "Partner masjid contact or admin access required to confirm meals served." });
      return;
    }

    const result = await confirmMealsTransactional({
      partnerMasjidId: partner.id,
      mealDate: parsed.data.mealDate,
      mealsServed: parsed.data.mealsServed,
      confirmedByUserId: req.currentUser.id,
    });

    res.json({
      confirmationId: result.confirmationId,
      totalAllocated: result.totalAllocated,
      mealsServed: parsed.data.mealsServed,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
