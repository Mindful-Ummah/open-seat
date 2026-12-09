import crypto from "node:crypto";
import { Router, type IRouter, type Request } from "express";
import { and, desc, eq } from "drizzle-orm";
import { db, hostRequestsTable, inviteCodesTable, masjidsTable, usersTable, hostsTable, type HostRequestRecord } from "@workspace/db";

/**
 * Hosts with no masjid nearby. They ask the Open Seat team to vouch for them; an admin reads how
 * they are connected to the community and approves or declines. Approval issues a single-use invite
 * code under an "Open Seat · <city>" vouching record (source "open_seat_direct"), so a guest always
 * sees who stands behind a table: a named masjid, or the Open Seat team.
 */
const router: IRouter = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clean(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

async function sendRequest(r: HostRequestRecord, showCode: boolean) {
  let code: string | null = null;
  let codeUsed = false;
  if (r.inviteCodeId) {
    const [c] = await db.select().from(inviteCodesTable).where(eq(inviteCodesTable.id, r.inviteCodeId)).limit(1);
    codeUsed = Boolean(c?.usedByUserId);
    code = showCode && c && !c.revoked ? c.code : null;
  }
  return {
    id: r.id,
    placeName: r.placeName,
    city: r.city,
    country: r.country,
    nearestMasjid: r.nearestMasjid,
    connection: r.connection,
    status: r.status,
    code,
    codeUsed,
    decisionNote: r.decisionNote,
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
  };
}

function requireAdmin(req: Request) {
  return Boolean(req.currentUser?.isAdmin);
}

router.get("/host/requests/mine", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const [r] = await db.select().from(hostRequestsTable).where(eq(hostRequestsTable.userId, req.currentUser.id)).orderBy(desc(hostRequestsTable.createdAt)).limit(1);
    res.json({ request: r ? await sendRequest(r, true) : null });
  } catch (err) {
    next(err);
  }
});

router.post("/host/requests", async (req, res, next) => {
  try {
    const u = req.currentUser;
    if (!u) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    if (!u.isAdult || !u.gender) {
      res.status(400).json({ error: "Complete your profile (name, Brother or Sister, 18+) first." });
      return;
    }
    const [host] = await db.select({ id: hostsTable.id }).from(hostsTable).where(eq(hostsTable.userId, u.id)).limit(1);
    if (host) {
      res.status(400).json({ error: "You are already a host." });
      return;
    }
    const [open] = await db.select().from(hostRequestsTable).where(and(eq(hostRequestsTable.userId, u.id), eq(hostRequestsTable.status, "pending"))).limit(1);
    if (open) {
      res.status(409).json({ error: "Your request is already with the Open Seat team." });
      return;
    }
    const b = (req.body ?? {}) as Record<string, unknown>;
    const placeName = clean(b["placeName"], 120);
    const city = clean(b["city"], 80);
    const country = clean(b["country"], 80);
    const nearestMasjid = clean(b["nearestMasjid"], 120) || null;
    const connection = clean(b["connection"], 600);
    const lat = Number(b["latitude"]);
    const lng = Number(b["longitude"]);
    let timeZone = clean(b["timeZone"], 64);
    try {
      new Intl.DateTimeFormat("en", { timeZone });
    } catch {
      timeZone = "";
    }
    if (!placeName || !city || !country || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      res.status(400).json({ error: "Pick your area from the suggestions." });
      return;
    }
    if (connection.length < 20) {
      res.status(400).json({ error: "Tell us a little more about how you're connected to your community (a sentence or two)." });
      return;
    }
    const [created] = await db
      .insert(hostRequestsTable)
      .values({ userId: u.id, placeName, city, country, latitude: lat, longitude: lng, timeZone: timeZone || "UTC", nearestMasjid, connection })
      .returning();
    res.status(201).json({ request: await sendRequest(created!, true) });
  } catch (err) {
    next(err);
  }
});

router.get("/admin/host-requests", async (req, res, next) => {
  try {
    if (!requireAdmin(req)) {
      res.status(403).json({ error: "Open Seat admin access required." });
      return;
    }
    const rows = await db
      .select({ r: hostRequestsTable, firstName: usersTable.firstName, gender: usersTable.gender, email: usersTable.email })
      .from(hostRequestsTable)
      .innerJoin(usersTable, eq(hostRequestsTable.userId, usersTable.id))
      .orderBy(desc(hostRequestsTable.createdAt))
      .limit(200);
    res.json(await Promise.all(rows.map(async (x) => ({ ...(await sendRequest(x.r, true)), firstName: x.firstName, gender: x.gender, email: x.email }))));
  } catch (err) {
    next(err);
  }
});

router.post("/admin/host-requests/:id/:decision", async (req, res, next) => {
  try {
    if (!requireAdmin(req)) {
      res.status(403).json({ error: "Open Seat admin access required." });
      return;
    }
    const id = String(req.params["id"]);
    const decision = String(req.params["decision"]);
    if (!UUID.test(id) || (decision !== "approve" && decision !== "decline")) {
      res.status(404).json({ error: "Request not found." });
      return;
    }
    const [r] = await db.select().from(hostRequestsTable).where(eq(hostRequestsTable.id, id)).limit(1);
    if (!r) {
      res.status(404).json({ error: "Request not found." });
      return;
    }
    if (r.status !== "pending") {
      res.status(409).json({ error: `This request was already ${r.status}.` });
      return;
    }
    const note = clean((req.body as Record<string, unknown> | undefined)?.["note"], 300) || null;
    if (decision === "decline") {
      const [u] = await db.update(hostRequestsTable).set({ status: "declined", decisionNote: note, decidedByUserId: req.currentUser!.id, decidedAt: new Date() }).where(eq(hostRequestsTable.id, id)).returning();
      res.json(await sendRequest(u!, true));
      return;
    }
    const updated = await db.transaction(async (tx) => {
      // One "Open Seat · <city>" vouching record per city, so tables keep a local pin and time zone
      const name = `Open Seat · ${r.city}`;
      let [vouch] = await tx.select().from(masjidsTable).where(and(eq(masjidsTable.name, name), eq(masjidsTable.source, "open_seat_direct"))).limit(1);
      if (!vouch) {
        [vouch] = await tx
          .insert(masjidsTable)
          .values({
            name,
            city: r.city,
            country: r.country,
            address: "",
            latitude: Number(r.latitude.toFixed(2)),
            longitude: Number(r.longitude.toFixed(2)),
            verified: true,
            publicContact: "The Open Seat team (no masjid nearby)",
            timeZone: r.timeZone,
            source: "open_seat_direct",
          })
          .returning();
      }
      const code = `OPEN-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      const [invite] = await tx.insert(inviteCodesTable).values({ masjidId: vouch!.id, code }).returning();
      const [u] = await tx
        .update(hostRequestsTable)
        .set({ status: "approved", inviteCodeId: invite!.id, decisionNote: note, decidedByUserId: req.currentUser!.id, decidedAt: new Date() })
        .where(eq(hostRequestsTable.id, id))
        .returning();
      return u!;
    });
    res.json(await sendRequest(updated, true));
  } catch (err) {
    next(err);
  }
});

export default router;
