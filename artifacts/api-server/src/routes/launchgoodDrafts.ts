import crypto from "node:crypto";
import { Router, type IRouter, type Request } from "express";
import { and, asc, desc, eq, gte } from "drizzle-orm";
import { db, masjidsTable, iftarNightsTable, launchgoodDraftsTable, type LaunchGoodDraftRecord, type MasjidRecord } from "@workspace/db";
import { launchgood } from "../integrations";
import { getLocalDateString } from "../lib/prayerTime";
import { totalsForNights } from "../lib/nights";
import { logger } from "../lib/logger";
import { countryCode } from "../lib/countries";

/**
 * Raise a masjid's Ramadan calendar on LaunchGood. Open Seat fills in a campaign draft from the
 * calendar (the nights still to be covered and what they cost) and creates it through the
 * LaunchGood API. LaunchGood creates API drafts in the account that owns the API app, unpublished;
 * they are finished and submitted on launchgood.com. Its status and totals are read back from
 * LaunchGood, never estimated here.
 */
const router: IRouter = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIVE = new Set(["active", "completed", "complete_unpaid"]);
const CLOSED = new Set(["rejected", "failed", "died", "suspended"]);

function canManage(req: Request, masjidId: string): boolean {
  const u = req.currentUser;
  return Boolean(u && (u.isAdmin || u.masjidAdminForIds.includes(masjidId)));
}

function money(minor: number, currency: string) {
  return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 }).format(minor / 100);
}

function longDate(d: string) {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
}

/** What Open Seat would put in the draft, from the nights still to be covered. */
async function suggestion(m: MasjidRecord) {
  const today = getLocalDateString(m.timeZone);
  const nights = await db.select().from(iftarNightsTable).where(and(eq(iftarNightsTable.masjidId, m.id), gte(iftarNightsTable.date, today))).orderBy(asc(iftarNightsTable.date));
  const totals = await totalsForNights(nights.map((n) => n.id));
  const open = nights.filter((n) => {
    const t = totals.get(n.id) ?? { paidMinor: 0, heldMinor: 0 };
    return n.costMinor - t.paidMinor > 0;
  });
  if (!open.length) return null;
  const currency = open[0]!.currency;
  const needed = open.reduce((a, n) => a + Math.max(0, n.costMinor - (totals.get(n.id)?.paidMinor ?? 0)), 0);
  const goalMinor = Math.ceil(needed / 100) * 100; // LaunchGood goals are whole units
  const perNight = open[0]!.costMinor;
  const meals = open[0]!.mealsPlanned;
  const first = open[0]!.date, last = open[open.length - 1]!.date;
  const place = m.name.replace(/\s*\(demo\)\s*$/i, "");
  const title = `Iftar for ${open.length} night${open.length === 1 ? "" : "s"} at ${place}`.slice(0, 100);
  const tagline = `${money(perNight, currency)} feeds our iftar for one night in ${m.city}. Sponsor a night or give a share.`.slice(0, 255);
  const description = [
    `${place} in ${m.city} opens its doors for iftar every night of Ramadan. Anyone fasting is welcome at the table: neighbours, students, travellers, and people who would otherwise break their fast alone.`,
    `We still need to cover ${open.length} night${open.length === 1 ? "" : "s"}, from ${longDate(first)} to ${longDate(last)}. One night costs about ${money(perNight, currency)}${meals ? ` and serves around ${meals} people` : ""}.`,
    `Your gift pays for the food on those nights. Every gift is sadaqah.`,
    `Anyone fasting can also claim a seat at our iftar on Open Seat, and see which nights are already covered.`,
  ].join("\n\n");
  const endDate = new Date(`${last}T23:59:59Z`).getTime() > Date.now() ? `${last}T23:59:59.000Z` : null;
  return { title, tagline, description, goalMinor, currency, nights: open.length, firstDate: first, lastDate: last, impactCountry: countryCode(m.country), endDate };
}

async function refresh(d: LaunchGoodDraftRecord): Promise<LaunchGoodDraftRecord> {
  if (d.isSample || (d.checkedAt && Date.now() - d.checkedAt.getTime() < 60_000)) return d;
  try {
    const live = await launchgood.getMyCampaign(d.campaignId);
    const [u] = await db
      .update(launchgoodDraftsTable)
      .set(live
        ? { status: live.status, url: live.url ?? d.url, raisedMinor: live.raisedMinor, donationCount: live.donationCount, checkedAt: new Date() }
        : { checkedAt: new Date() })
      .where(eq(launchgoodDraftsTable.id, d.id))
      .returning();
    return u ?? d;
  } catch (err) {
    logger.warn({ err }, "LaunchGood draft status check failed");
    return d;
  }
}

function out(d: LaunchGoodDraftRecord) {
  return {
    campaignId: d.campaignId,
    url: d.url,
    title: d.title,
    tagline: d.tagline,
    goalMinor: d.goalMinor,
    currency: d.currency,
    nights: d.nights,
    status: d.status,
    live: LIVE.has(d.status),
    raisedMinor: d.raisedMinor,
    donationCount: d.donationCount,
    isSample: d.isSample,
    createdAt: d.createdAt.toISOString(),
    checkedAt: d.checkedAt ? d.checkedAt.toISOString() : null,
  };
}

async function loadMasjid(id: string): Promise<MasjidRecord | null> {
  if (!UUID.test(id)) return null;
  const [m] = await db.select().from(masjidsTable).where(eq(masjidsTable.id, id)).limit(1);
  return m ?? null;
}

router.get("/masjids/:id/launchgood-draft", async (req, res, next) => {
  try {
    const m = await loadMasjid(String(req.params["id"]));
    const manage = m ? canManage(req, m.id) : false;
    if (!m || (!m.verified && !manage)) {
      res.status(404).json({ error: "Masjid not found." });
      return;
    }
    const [latest] = await db.select().from(launchgoodDraftsTable).where(eq(launchgoodDraftsTable.masjidId, m.id)).orderBy(desc(launchgoodDraftsTable.createdAt)).limit(1);
    const draft = latest ? await refresh(latest) : null;
    res.json({
      configured: launchgood.isLaunchGoodConfigured(),
      canManage: manage,
      // The public sees the campaign only once it is live on LaunchGood
      draft: draft && (manage || LIVE.has(draft.status)) ? out(draft) : null,
      suggestion: manage ? await suggestion(m) : null,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/masjids/:id/launchgood-draft", async (req, res, next) => {
  try {
    const m = await loadMasjid(String(req.params["id"]));
    if (!m || !canManage(req, m.id)) {
      res.status(403).json({ error: "Only this masjid's admins can raise its calendar on LaunchGood." });
      return;
    }
    const [latest] = await db.select().from(launchgoodDraftsTable).where(eq(launchgoodDraftsTable.masjidId, m.id)).orderBy(desc(launchgoodDraftsTable.createdAt)).limit(1);
    if (latest && !CLOSED.has(latest.status)) {
      res.status(409).json({ error: "This calendar already has a LaunchGood campaign. Finish that one on LaunchGood." });
      return;
    }
    const s = await suggestion(m);
    if (!s) {
      res.status(400).json({ error: "Every upcoming night is already covered, or the calendar has no nights yet." });
      return;
    }
    if (!s.impactCountry) {
      res.status(400).json({ error: `LaunchGood needs a country code, and "${m.country}" isn't one we recognise.` });
      return;
    }
    if (!(launchgood.DRAFT_CURRENCIES as readonly string[]).includes(s.currency)) {
      res.status(400).json({ error: `LaunchGood doesn't take goals in ${s.currency}.` });
      return;
    }
    const b = (req.body ?? {}) as Record<string, unknown>;
    const text = (v: unknown, fallback: string, max: number) => (typeof v === "string" && v.trim() ? v.trim() : fallback).slice(0, max);
    const title = text(b["title"], s.title, 100);
    const tagline = text(b["tagline"], s.tagline, 255).replace(/\s+/g, " ");
    const description = text(b["description"], s.description, 6000);
    const key = crypto.randomUUID();
    let created;
    try {
      created = await launchgood.createCampaignDraft({ title, tagline, description, goalMinor: s.goalMinor, currency: s.currency, impactCountry: s.impactCountry, endDate: s.endDate, idempotencyKey: key });
    } catch (err) {
      if (err instanceof launchgood.LaunchGoodRateLimited) {
        res.status(429).json({ error: "LaunchGood's daily limit for new campaigns is reached. Try again tomorrow." });
        return;
      }
      if (err instanceof launchgood.LaunchGoodRequestError) {
        res.status(502).json({ error: `LaunchGood didn't create the draft: ${err.message}` });
        return;
      }
      throw err;
    }
    const [row] = await db
      .insert(launchgoodDraftsTable)
      .values({
        masjidId: m.id,
        campaignId: created.id,
        url: created.url,
        title,
        tagline,
        goalMinor: s.goalMinor,
        currency: s.currency,
        nights: s.nights,
        status: created.status,
        isSample: created.sample,
        idempotencyKey: key,
        createdByUserId: req.currentUser!.id,
        checkedAt: new Date(),
      })
      .returning();
    res.status(201).json(out(row!));
  } catch (err) {
    next(err);
  }
});

export default router;
