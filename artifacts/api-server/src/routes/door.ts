import { Router, type IRouter, type Request } from "express";
import { and, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db, claimsTable, tablesTable, hostsTable, masjidsTable } from "@workspace/db";
import { can, type TableType } from "../lib/permissions";
import { checkInWindowOpen, ensureCheckInCode, formatCheckInCode, normaliseCheckInCode } from "../lib/checkin";

/**
 * Check-in at the door. A guest with a confirmed seat carries a seat pass (QR + short code);
 * the host or the masjid checks them in. A seat counts as a meal shared only once it is
 * checked in: nothing here is estimated.
 */
const router: IRouter = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = {
  claim: typeof claimsTable.$inferSelect;
  table: typeof tablesTable.$inferSelect;
  host: typeof hostsTable.$inferSelect | null;
  masjid: typeof masjidsTable.$inferSelect | null;
};

function canManage(req: Request, r: Pick<Row, "table" | "host">) {
  return can(req.currentUser!, "manage_table", {
    id: r.table.id,
    type: r.table.type as TableType,
    status: r.table.status,
    hostId: r.table.hostId,
    hostUserId: r.host?.userId ?? null,
    masjidId: r.table.masjidId,
    seatsLeft: r.table.seatsLeft,
  }).allowed;
}

function placeName(r: Pick<Row, "table" | "host" | "masjid">) {
  return !r.table.hostId && r.masjid ? r.masjid.name : r.host?.neighbourhood || "Home table";
}

function guestOut(c: typeof claimsTable.$inferSelect) {
  return {
    claimId: c.id,
    firstName: c.guestFirstName,
    partySize: c.partySize,
    partyKind: c.partyKind,
    allergyNote: c.allergyNote,
    status: c.status,
    checkedInAt: c.checkedInAt ? c.checkedInAt.toISOString() : null,
  };
}

async function loadClaim(where: ReturnType<typeof eq>): Promise<Row | null> {
  const [r] = await db
    .select({ claim: claimsTable, table: tablesTable, host: hostsTable, masjid: masjidsTable })
    .from(claimsTable)
    .innerJoin(tablesTable, eq(claimsTable.tableId, tablesTable.id))
    .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
    .leftJoin(masjidsTable, eq(tablesTable.masjidId, masjidsTable.id))
    .where(where)
    .limit(1);
  return r ?? null;
}

function utcDate(offsetDays: number) {
  return new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);
}

// The guest's own seat pass
router.get("/claims/:id/pass", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const id = String(req.params["id"]);
    const r = UUID.test(id) ? await loadClaim(eq(claimsTable.id, id)) : null;
    if (!r || (r.claim.guestUserId !== req.currentUser.id && !canManage(req, r))) {
      res.status(404).json({ error: "Seat pass not found." });
      return;
    }
    const code = await ensureCheckInCode(r.claim.id, r.claim.checkInCode);
    const city = r.masjid?.city ?? null;
    res.json({
      claimId: r.claim.id,
      code: formatCheckInCode(code),
      guestFirstName: r.claim.guestFirstName,
      partySize: r.claim.partySize,
      partyKind: r.claim.partyKind,
      status: r.claim.status,
      checkedInAt: r.claim.checkedInAt ? r.claim.checkedInAt.toISOString() : null,
      tableId: r.table.id,
      tableType: r.table.type,
      date: r.table.date,
      iftarTime: r.table.iftarTime,
      placeName: placeName(r),
      city,
    });
  } catch (err) {
    next(err);
  }
});

// Tables this person runs, from yesterday to tomorrow, with their guest lists
router.get("/door", async (req, res, next) => {
  try {
    const u = req.currentUser;
    if (!u) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const masjidIds = u.masjidAdminForIds ?? [];
    const mine = masjidIds.length
      ? or(eq(hostsTable.userId, u.id), and(isNull(tablesTable.hostId), inArray(tablesTable.masjidId, masjidIds)))
      : eq(hostsTable.userId, u.id);
    const tables = await db
      .select({ table: tablesTable, host: hostsTable, masjid: masjidsTable })
      .from(tablesTable)
      .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
      .leftJoin(masjidsTable, eq(tablesTable.masjidId, masjidsTable.id))
      .where(and(mine, gte(tablesTable.date, utcDate(-1)), lte(tablesTable.date, utcDate(1))))
      .orderBy(tablesTable.date, tablesTable.iftarTime)
      .limit(50);
    const ids = tables.map((t) => t.table.id);
    const claims = ids.length
      ? await db.select().from(claimsTable).where(and(inArray(claimsTable.tableId, ids), sql`${claimsTable.status} <> 'cancelled'`)).orderBy(claimsTable.createdAt)
      : [];
    res.json(
      tables.map((t) => {
        const guests = claims.filter((c) => c.tableId === t.table.id);
        const live = guests.filter((c) => c.status === "confirmed");
        return {
          id: t.table.id,
          placeName: placeName(t),
          type: t.table.type,
          date: t.table.date,
          iftarTime: t.table.iftarTime,
          seatsTotal: t.table.seatsTotal,
          seatsLeft: t.table.seatsLeft,
          expected: live.reduce((a, c) => a + c.partySize, 0),
          arrived: live.filter((c) => c.checkedInAt).reduce((a, c) => a + c.partySize, 0),
          guests: guests.map(guestOut),
        };
      }),
    );
  } catch (err) {
    next(err);
  }
});

// What a scanned pass or a typed code points to (host or masjid only)
router.get("/door/lookup/:code", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in to check guests in." });
      return;
    }
    const code = normaliseCheckInCode(req.params["code"]);
    const r = code ? await loadClaim(eq(claimsTable.checkInCode, code)) : null;
    if (!r || !canManage(req, r)) {
      res.status(404).json({ error: "No seat at your tables has that code." });
      return;
    }
    res.json({ guest: guestOut(r.claim), tableId: r.table.id, placeName: placeName(r), date: r.table.date, iftarTime: r.table.iftarTime, tableType: r.table.type });
  } catch (err) {
    next(err);
  }
});

router.post("/door/check-in", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in to check guests in." });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const code = normaliseCheckInCode(body["code"]);
    const claimId = typeof body["claimId"] === "string" && UUID.test(body["claimId"]) ? body["claimId"] : null;
    const r = code ? await loadClaim(eq(claimsTable.checkInCode, code)) : claimId ? await loadClaim(eq(claimsTable.id, claimId)) : null;
    if (!r || !canManage(req, r)) {
      res.status(404).json({ error: code || !claimId ? "No seat at your tables has that code. Check the letters with your guest." : "Seat not found." });
      return;
    }
    const where = { guest: undefined, tableId: r.table.id, placeName: placeName(r), date: r.table.date, iftarTime: r.table.iftarTime, tableType: r.table.type };
    if (r.claim.status !== "confirmed") {
      res.status(409).json({ error: r.claim.status === "cancelled" ? "This seat was cancelled." : "This seat was marked as a no-show. Undo that first." });
      return;
    }
    if (r.claim.checkedInAt) {
      res.json({ ...where, guest: guestOut(r.claim), alreadyCheckedIn: true });
      return;
    }
    if (!checkInWindowOpen(r.table.date)) {
      res.status(409).json({ error: `This seat is for ${r.table.date}. Check-in opens on the day.` });
      return;
    }
    const [u] = await db
      .update(claimsTable)
      .set({ checkedInAt: new Date(), checkedInByUserId: req.currentUser.id })
      .where(and(eq(claimsTable.id, r.claim.id), isNull(claimsTable.checkedInAt), eq(claimsTable.status, "confirmed")))
      .returning();
    const fresh = u ?? (await loadClaim(eq(claimsTable.id, r.claim.id)))!.claim;
    res.json({ ...where, guest: guestOut(fresh), alreadyCheckedIn: !u });
  } catch (err) {
    next(err);
  }
});

router.post("/door/undo", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const claimId = (req.body as Record<string, unknown> | undefined)?.["claimId"];
    const r = typeof claimId === "string" && UUID.test(claimId) ? await loadClaim(eq(claimsTable.id, claimId)) : null;
    if (!r || !canManage(req, r)) {
      res.status(404).json({ error: "Seat not found." });
      return;
    }
    const [u] = await db.update(claimsTable).set({ checkedInAt: null, checkedInByUserId: null }).where(eq(claimsTable.id, r.claim.id)).returning();
    res.json(guestOut(u!));
  } catch (err) {
    next(err);
  }
});

export default router;
