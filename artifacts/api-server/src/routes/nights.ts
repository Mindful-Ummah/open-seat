import crypto from "node:crypto";
import { Router, type IRouter, type Request, type Response } from "express";
import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { db, masjidsTable, tablesTable, iftarNightsTable, nightGiftsTable, type IftarNightRecord, type MasjidRecord, type NightGiftRecord } from "@workspace/db";
import { paygood } from "../integrations";
import { getLocalDateString } from "../lib/prayerTime";
import { getTestSigningSecret, recordPaymentEvent } from "../lib/payments";
import {
  GIFT_HOLD_MS,
  MIN_GIFT_MINOR,
  currencyForCountry,
  giftReceiptNumber,
  markGiftFailed,
  markGiftPaid,
  nightStatus,
  reconcileGift,
  totalsForNights,
} from "../lib/nights";
import { logger } from "../lib/logger";

/**
 * A masjid's Ramadan calendar: the masjid lists its iftar nights and what one night costs; people
 * take a whole night or contribute a share, paying through PayGood. A night shows as sponsored only
 * from confirmed payments, and as served only when the masjid says so. Sadaqah, never zakat.
 */
const router: IRouter = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function canManage(req: Request, masjidId: string): boolean {
  const u = req.currentUser;
  return Boolean(u && (u.isAdmin || u.masjidAdminForIds.includes(masjidId)));
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function buildCalendar(req: Request, masjid: MasjidRecord) {
  const today = getLocalDateString(masjid.timeZone);
  const nights = await db
    .select()
    .from(iftarNightsTable)
    .where(and(eq(iftarNightsTable.masjidId, masjid.id), gte(iftarNightsTable.date, addDays(today, -3))))
    .orderBy(asc(iftarNightsTable.date));
  const ids = nights.map((n) => n.id);
  const totals = await totalsForNights(ids);
  const gifts = ids.length
    ? await db
        .select()
        .from(nightGiftsTable)
        .where(and(inArray(nightGiftsTable.nightId, ids), eq(nightGiftsTable.status, "paid")))
        .orderBy(asc(nightGiftsTable.paidAt))
    : [];
  // Seats at the masjid's own iftar on each night (public masjid tables only)
  const seatRows = nights.length
    ? await db
        .select({ date: tablesTable.date, id: tablesTable.id, seatsLeft: tablesTable.seatsLeft })
        .from(tablesTable)
        .where(and(eq(tablesTable.masjidId, masjid.id), isNull(tablesTable.hostId), eq(tablesTable.status, "open"), inArray(tablesTable.date, nights.map((n) => n.date))))
    : [];
  const manage = canManage(req, masjid.id);
  const mode = paygood.getDonationMode();
  return {
    masjid: { id: masjid.id, name: masjid.name, city: masjid.city, country: masjid.country, timeZone: masjid.timeZone, lat: masjid.latitude, lng: masjid.longitude, verified: masjid.verified },
    today,
    canManage: manage,
    isTest: mode !== "paygood_live",
    paymentMode: (mode === "paygood_sandbox" || mode === "paygood_live") && paygood.isPayGoodReady() ? "paygood" : "test",
    nights: nights.map((n) => {
      const t = totals.get(n.id) ?? { paidMinor: 0, heldMinor: 0 };
      const seats = seatRows.filter((s) => s.date === n.date);
      return {
        id: n.id,
        date: n.date,
        costMinor: n.costMinor,
        currency: n.currency,
        paidMinor: t.paidMinor,
        heldMinor: t.heldMinor,
        remainingMinor: Math.max(0, n.costMinor - t.paidMinor - t.heldMinor),
        status: nightStatus(n, t),
        mealsPlanned: n.mealsPlanned,
        note: n.note,
        servedAt: n.servedAt ? n.servedAt.toISOString() : null,
        // Only what each sponsor chose to show: a display name, or nothing (anonymous)
        sponsors: gifts.filter((g) => g.nightId === n.id).map((g) => ({ name: g.displayName, amountMinor: g.amountMinor, wholeNight: g.wholeNight })),
        seatsLeft: seats.length ? seats.reduce((a, s) => a + s.seatsLeft, 0) : null,
        tableId: seats[0]?.id ?? null,
      };
    }),
  };
}

async function loadMasjid(id: string, req: Request): Promise<MasjidRecord | null> {
  if (!UUID.test(id)) return null;
  const [m] = await db.select().from(masjidsTable).where(eq(masjidsTable.id, id)).limit(1);
  if (!m) return null;
  // Unverified masjids are visible only to the people who manage them
  if (!m.verified && !canManage(req, m.id)) return null;
  return m;
}

function sendGift(g: NightGiftRecord, night: IftarNightRecord, masjid: Pick<MasjidRecord, "id" | "name" | "city">) {
  return {
    id: g.id,
    nightId: g.nightId,
    masjidId: masjid.id,
    masjidName: masjid.name,
    masjidCity: masjid.city,
    date: night.date,
    amountMinor: g.amountMinor,
    currency: g.currency,
    wholeNight: g.wholeNight,
    displayName: g.displayName,
    status: g.status,
    paymentProvider: g.paymentProvider,
    checkoutUrl: g.status === "pending_payment" ? g.checkoutUrl : null,
    receiptNumber: g.receiptNumber,
    isTest: g.isTest,
    served: Boolean(night.servedAt),
    paidAt: g.paidAt ? g.paidAt.toISOString() : null,
    createdAt: g.createdAt.toISOString(),
  };
}

async function loadGift(id: string) {
  if (!UUID.test(id)) return null;
  const [row] = await db
    .select({ gift: nightGiftsTable, night: iftarNightsTable, masjid: masjidsTable })
    .from(nightGiftsTable)
    .innerJoin(iftarNightsTable, eq(nightGiftsTable.nightId, iftarNightsTable.id))
    .innerJoin(masjidsTable, eq(iftarNightsTable.masjidId, masjidsTable.id))
    .where(eq(nightGiftsTable.id, id))
    .limit(1);
  return row ?? null;
}

// ---------------------------------------------------------------- Public: calendars

/** Verified masjids that have a calendar, with how many upcoming nights still need a sponsor. */
router.get("/iftar-calendars", async (_req, res, next) => {
  try {
    const rows = await db
      .select({ night: iftarNightsTable, masjid: masjidsTable })
      .from(iftarNightsTable)
      .innerJoin(masjidsTable, eq(iftarNightsTable.masjidId, masjidsTable.id))
      .where(eq(masjidsTable.verified, true))
      .orderBy(asc(iftarNightsTable.date));
    const totals = await totalsForNights(rows.map((r) => r.night.id));
    const byMasjid = new Map<string, { masjidId: string; name: string; city: string; country: string; lat: number | null; lng: number | null; currency: string; nightsTotal: number; nightsOpen: number; nightsSponsored: number; nextOpenDate: string | null; costMinor: number }>();
    for (const { night, masjid } of rows) {
      if (night.date < getLocalDateString(masjid.timeZone)) continue;
      const t = totals.get(night.id) ?? { paidMinor: 0, heldMinor: 0 };
      const e = byMasjid.get(masjid.id) ?? { masjidId: masjid.id, name: masjid.name, city: masjid.city, country: masjid.country, lat: masjid.latitude, lng: masjid.longitude, currency: night.currency, nightsTotal: 0, nightsOpen: 0, nightsSponsored: 0, nextOpenDate: null, costMinor: night.costMinor };
      e.nightsTotal += 1;
      if (t.paidMinor >= night.costMinor) e.nightsSponsored += 1;
      else {
        e.nightsOpen += 1;
        e.nextOpenDate ??= night.date;
      }
      byMasjid.set(masjid.id, e);
    }
    res.json([...byMasjid.values()]);
  } catch (err) {
    next(err);
  }
});

router.get("/masjids/:id/calendar", async (req, res, next) => {
  try {
    const masjid = await loadMasjid(String(req.params["id"]), req);
    if (!masjid) {
      res.status(404).json({ error: "Masjid not found." });
      return;
    }
    res.json(await buildCalendar(req, masjid));
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------- Masjid admin: set nights, confirm served

router.post("/masjids/:id/calendar", async (req, res, next) => {
  try {
    const masjid = await loadMasjid(String(req.params["id"]), req);
    if (!masjid || !canManage(req, masjid.id)) {
      res.status(403).json({ error: "Only this masjid's admin can set its calendar." });
      return;
    }
    const b = (req.body ?? {}) as { startDate?: unknown; nights?: unknown; costMinor?: unknown; mealsPlanned?: unknown };
    const today = getLocalDateString(masjid.timeZone);
    const startDate = typeof b.startDate === "string" && DATE.test(b.startDate) ? b.startDate : today;
    const count = Number(b.nights);
    const costMinor = Number(b.costMinor);
    const mealsPlanned = b.mealsPlanned == null || b.mealsPlanned === "" ? null : Number(b.mealsPlanned);
    if (!Number.isInteger(count) || count < 1 || count > 30) {
      res.status(400).json({ error: "Choose between 1 and 30 nights." });
      return;
    }
    if (!Number.isInteger(costMinor) || costMinor < 1000 || costMinor > 2_000_000) {
      res.status(400).json({ error: "The cost of one iftar must be between 10 and 20,000." });
      return;
    }
    if (mealsPlanned !== null && (!Number.isInteger(mealsPlanned) || mealsPlanned < 1 || mealsPlanned > 5000)) {
      res.status(400).json({ error: "Meals planned must be a whole number." });
      return;
    }
    if (startDate < today) {
      res.status(400).json({ error: "The first night can't be in the past." });
      return;
    }
    const currency = currencyForCountry(masjid.country);
    const dates = Array.from({ length: count }, (_, i) => addDays(startDate, i));
    const existing = await db.select().from(iftarNightsTable).where(and(eq(iftarNightsTable.masjidId, masjid.id), inArray(iftarNightsTable.date, dates)));
    const totals = await totalsForNights(existing.map((n) => n.id));
    let added = 0;
    let updated = 0;
    let kept = 0;
    for (const date of dates) {
      const n = existing.find((x) => x.date === date);
      if (!n) {
        await db.insert(iftarNightsTable).values({ masjidId: masjid.id, date, costMinor, currency, mealsPlanned }).onConflictDoNothing();
        added++;
        continue;
      }
      const t = totals.get(n.id);
      // A night people have already given to keeps the cost they were shown
      if (t && (t.paidMinor > 0 || t.heldMinor > 0)) {
        kept++;
        continue;
      }
      await db.update(iftarNightsTable).set({ costMinor, mealsPlanned }).where(eq(iftarNightsTable.id, n.id));
      updated++;
    }
    res.status(201).json({ added, updated, kept, calendar: await buildCalendar(req, masjid) });
  } catch (err) {
    next(err);
  }
});

router.post("/iftar-nights/:id/served", async (req, res, next) => {
  try {
    const id = String(req.params["id"]);
    const [row] = UUID.test(id)
      ? await db.select({ night: iftarNightsTable, masjid: masjidsTable }).from(iftarNightsTable).innerJoin(masjidsTable, eq(iftarNightsTable.masjidId, masjidsTable.id)).where(eq(iftarNightsTable.id, id)).limit(1)
      : [];
    if (!row || !req.currentUser || !canManage(req, row.masjid.id)) {
      res.status(403).json({ error: "Only this masjid's admin can confirm an iftar was served." });
      return;
    }
    if (row.night.date > getLocalDateString(row.masjid.timeZone)) {
      res.status(400).json({ error: "This iftar hasn't happened yet." });
      return;
    }
    if (!row.night.servedAt) {
      await db.update(iftarNightsTable).set({ servedAt: new Date(), servedByUserId: req.currentUser.id }).where(eq(iftarNightsTable.id, id));
    }
    res.json(await buildCalendar(req, row.masjid));
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------- Giving

router.post("/iftar-nights/:id/gifts", async (req, res, next) => {
  try {
    const user = req.currentUser;
    if (!user) {
      res.status(401).json({ error: "Sign in to sponsor an iftar." });
      return;
    }
    if (!user.isAdult) {
      res.status(403).json({ error: "Open Seat is for adults (18+)." });
      return;
    }
    const id = String(req.params["id"]);
    const b = (req.body ?? {}) as { amountMinor?: unknown; wholeNight?: unknown; displayName?: unknown };
    const wholeNight = b.wholeNight === true;
    const displayName = typeof b.displayName === "string" && b.displayName.trim() ? b.displayName.trim().slice(0, 60) : null;
    if (!UUID.test(id)) {
      res.status(404).json({ error: "Night not found." });
      return;
    }
    const mode = paygood.getDonationMode();

    const result = await db.transaction(async (tx) => {
      // Lock the night so two people can't both take the last share
      const locked = await tx.execute(sql`select id from iftar_nights where id = ${id} for update`);
      if (!locked.rows.length) return { error: "Night not found.", code: 404 as const };
      const [row] = await tx.select({ night: iftarNightsTable, masjid: masjidsTable }).from(iftarNightsTable).innerJoin(masjidsTable, eq(iftarNightsTable.masjidId, masjidsTable.id)).where(eq(iftarNightsTable.id, id)).limit(1);
      if (!row || !row.masjid.verified) return { error: "Night not found.", code: 404 as const };
      if (row.night.servedAt || row.night.date < getLocalDateString(row.masjid.timeZone)) return { error: "This iftar has already happened.", code: 409 as const };
      const holdSince = new Date(Date.now() - GIFT_HOLD_MS);
      const [t] = await tx
        .select({
          paid: sql<number>`coalesce(sum(${nightGiftsTable.amountMinor}) filter (where ${nightGiftsTable.status} = 'paid'), 0)::int`,
          held: sql<number>`coalesce(sum(${nightGiftsTable.amountMinor}) filter (where ${nightGiftsTable.status} = 'pending_payment' and ${nightGiftsTable.createdAt} >= ${holdSince}), 0)::int`,
        })
        .from(nightGiftsTable)
        .where(eq(nightGiftsTable.nightId, id));
      const paid = Number(t?.paid ?? 0);
      const held = Number(t?.held ?? 0);
      const remaining = row.night.costMinor - paid - held;
      if (remaining <= 0) {
        return { error: paid >= row.night.costMinor ? "This night is already fully sponsored. Please pick another night." : "Someone is at checkout for the rest of this night. Try again in a few minutes, or pick another night.", code: 409 as const };
      }
      let amountMinor: number;
      if (wholeNight) {
        if (paid + held > 0) return { error: "Part of this night is already covered, so it can't be taken whole. You can cover the rest.", code: 409 as const };
        amountMinor = row.night.costMinor;
      } else {
        amountMinor = Number(b.amountMinor);
        if (!Number.isInteger(amountMinor) || amountMinor <= 0) return { error: "Choose an amount.", code: 400 as const };
        if (amountMinor > remaining) return { error: "That is more than this night still needs.", code: 400 as const };
        // The last share may be smaller than the minimum so a night can always be completed
        if (amountMinor < Math.min(MIN_GIFT_MINOR, remaining)) return { error: "The smallest contribution is 5.", code: 400 as const };
      }
      const [gift] = await tx
        .insert(nightGiftsTable)
        .values({ nightId: id, sponsorUserId: user.id, amountMinor, currency: row.night.currency, wholeNight, displayName, status: "pending_payment", paymentProvider: "mock", isTest: mode !== "paygood_live" })
        .returning();
      return { gift: gift!, night: row.night, masjid: row.masjid };
    });
    if ("error" in result) {
      res.status(result.code ?? 400).json({ error: result.error });
      return;
    }

    let gift = result.gift;
    const { night, masjid } = result;
    if ((mode === "paygood_sandbox" || mode === "paygood_live") && paygood.isPayGoodReady()) {
      try {
        const email = user.email;
        const isDemoEmail = !email || /@(openseat\.app|seed\.openseat\.app|users\.openseat\.app|masjidalnoor\.org)$/i.test(email);
        const what = gift.wholeNight ? "A whole iftar night" : "A share of an iftar night";
        const checkout = await paygood.createInvoiceCheckout({
          pledgeId: gift.id,
          seats: 1,
          amountMinor: gift.amountMinor,
          currency: gift.currency,
          partnerName: masjid.name,
          partnerCity: masjid.city,
          mealDate: night.date,
          sponsorFirstName: user.firstName || "Sponsor",
          sponsorLastName: user.lastName,
          // Demo personas get a reserved example.org address so PayGood never emails a stranger
          customerEmail: isDemoEmail ? `sponsor+${gift.id.slice(0, 8)}@example.org` : email,
          description: `Open Seat · ${what} at ${masjid.name}, ${masjid.city} (${night.date}) · sadaqah`,
          notes: "This sponsors the masjid's community iftar on that night. It is sadaqah, not zakat. The night shows as served only after the masjid confirms it.",
          metadata: { openSeatNightGiftId: gift.id, nightDate: night.date },
        });
        const [u] = await db
          .update(nightGiftsTable)
          .set({ paymentProvider: "paygood", paymentReference: checkout.invoiceId, checkoutUrl: checkout.checkoutUrl, receiptNumber: checkout.invoiceNumber ? `PG-${checkout.invoiceNumber}` : null })
          .where(eq(nightGiftsTable.id, gift.id))
          .returning();
        gift = u!;
        await recordPaymentEvent({
          provider: "paygood",
          eventType: "checkout.invoice_issued",
          externalId: `issued:${checkout.invoiceId}`,
          status: "processed",
          amountMinor: gift.amountMinor,
          currency: gift.currency,
          message: `Iftar night gift ${gift.id.slice(0, 8)}: invoice ${checkout.invoiceNumber ?? checkout.invoiceId} issued for ${masjid.name}, ${night.date}.`,
          payload: { invoiceId: checkout.invoiceId, invoiceNumber: checkout.invoiceNumber, openSeatNightGiftId: gift.id },
        });
      } catch (err) {
        logger.warn({ err: err instanceof Error ? err.message : String(err), giftId: gift.id }, "PayGood checkout failed for night gift");
        if (mode === "paygood_live") {
          await markGiftFailed(gift.id);
          res.status(502).json({ error: "PayGood checkout could not be started. Nothing was charged." });
          return;
        }
      }
    } else if (mode === "paygood_live") {
      await markGiftFailed(gift.id);
      res.status(503).json({ error: "Payments are not set up yet." });
      return;
    }
    res.status(201).json(sendGift(gift, night, masjid));
  } catch (err) {
    next(err);
  }
});

router.get("/night-gifts/mine", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.json([]);
      return;
    }
    const rows = await db
      .select({ gift: nightGiftsTable, night: iftarNightsTable, masjid: masjidsTable })
      .from(nightGiftsTable)
      .innerJoin(iftarNightsTable, eq(nightGiftsTable.nightId, iftarNightsTable.id))
      .innerJoin(masjidsTable, eq(iftarNightsTable.masjidId, masjidsTable.id))
      .where(and(eq(nightGiftsTable.sponsorUserId, req.currentUser.id), inArray(nightGiftsTable.status, ["paid", "pending_payment"])))
      .orderBy(desc(nightGiftsTable.createdAt))
      .limit(50);
    res.json(rows.map((r) => sendGift(r.gift, r.night, r.masjid)));
  } catch (err) {
    next(err);
  }
});

async function ownGift(req: Request, res: Response, allowManager = false) {
  const row = await loadGift(String(req.params["id"]));
  const u = req.currentUser;
  const ok = row && u && (row.gift.sponsorUserId === u.id || u.isAdmin || (allowManager && canManage(req, row.masjid.id)));
  if (!row || !ok) {
    res.status(404).json({ error: "Gift not found." });
    return null;
  }
  return row;
}

/** The sponsor's view of one gift. While it is pending, PayGood is asked directly so the page updates without the webhook. */
router.get("/night-gifts/:id", async (req, res, next) => {
  try {
    const row = await ownGift(req, res);
    if (!row) return;
    const gift = await reconcileGift(row.gift);
    res.json(sendGift(gift, row.night, row.masjid));
  } catch (err) {
    next(err);
  }
});

router.post("/night-gifts/:id/cancel", async (req, res, next) => {
  try {
    const row = await ownGift(req, res);
    if (!row) return;
    // The sponsor may have paid a moment ago: ask PayGood first, so a paid gift is never cancelled
    const latest = await reconcileGift(row.gift);
    if (latest.status !== "pending_payment") {
      res.json(sendGift(latest, row.night, row.masjid));
      return;
    }
    const failed = await markGiftFailed(row.gift.id);
    if (failed && row.gift.paymentProvider === "paygood" && row.gift.paymentReference) paygood.voidInvoice(row.gift.paymentReference).catch(() => undefined);
    res.json(sendGift(failed ?? row.gift, row.night, row.masjid));
  } catch (err) {
    next(err);
  }
});

/**
 * Sandbox only. Test checkout gifts: the sponsor chooses the outcome (no money moves). PayGood
 * sandbox gifts: an admin or the masjid's admin sends a signed test InvoicePaid through the real
 * webhook route, for demos where nobody can type a test card. Refused in live mode.
 */
router.post("/night-gifts/:id/test-pay", async (req, res, next) => {
  try {
    if (paygood.getDonationMode() === "paygood_live") {
      res.status(400).json({ error: "Test payments are disabled in live mode." });
      return;
    }
    const row = await ownGift(req, res, true);
    if (!row) return;
    const outcome = (req.body as { outcome?: unknown } | undefined)?.outcome === "fail" ? "fail" : "succeed";
    const { gift } = row;
    if (gift.status !== "pending_payment") {
      res.json(sendGift(gift, row.night, row.masjid));
      return;
    }
    if (gift.paymentProvider === "mock") {
      if (outcome === "succeed") await markGiftPaid(gift.id, { receiptNumber: giftReceiptNumber(gift) });
      else await markGiftFailed(gift.id);
      await recordPaymentEvent({
        provider: "mock",
        eventType: outcome === "succeed" ? "test.payment_succeeded" : "test.payment_declined",
        externalId: `test-pay:${gift.id}`,
        status: "processed",
        amountMinor: gift.amountMinor,
        currency: gift.currency,
        message: `Iftar night gift ${gift.id.slice(0, 8)}: test payment ${outcome === "succeed" ? "succeeded" : "declined"} (no money moved).`,
      });
    } else {
      if (!req.currentUser?.isAdmin && !canManage(req, row.masjid.id)) {
        res.status(403).json({ error: "Pay this one on the PayGood sandbox page with a test card, or ask an admin to simulate it." });
        return;
      }
      const type = outcome === "succeed" ? "invoices.InvoicePaid" : "payments.PaymentDeclined";
      const deliveryId = `whkdel_test_${crypto.randomBytes(8).toString("hex")}`;
      const timestamp = String(Math.floor(Date.now() / 1000));
      const body = JSON.stringify({
        id: deliveryId,
        type,
        createdAt: new Date().toISOString(),
        data: {
          invoiceId: gift.paymentReference,
          merchantId: paygood.getPayGoodMerchantId() ?? "mer_test",
          invoiceNumber: gift.receiptNumber?.replace(/^PG-/, "") ?? `TEST-${gift.id.slice(0, 6).toUpperCase()}`,
          amount: gift.amountMinor,
          currency: gift.currency,
          ...(outcome === "succeed" ? { paidAt: new Date().toISOString() } : { declineMessage: "Test decline" }),
        },
      });
      const port = process.env["PORT"] ?? "8080";
      await fetch(`http://127.0.0.1:${port}/api/webhooks/paygood`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Merchant-Webhook-Id": deliveryId,
          "Merchant-Webhook-Timestamp": timestamp,
          "Merchant-Webhook-Signature": paygood.signWebhook(body, deliveryId, timestamp, await getTestSigningSecret()),
        },
        body,
      });
    }
    const fresh = await loadGift(gift.id);
    res.json(sendGift(fresh!.gift, fresh!.night, fresh!.masjid));
  } catch (err) {
    next(err);
  }
});

export default router;
