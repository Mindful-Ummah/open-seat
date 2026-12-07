import crypto from "node:crypto";
import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import { db, masjidsTable, inviteCodesTable, usersTable } from "@workspace/db";
import {
  CreateMasjidBody,
  VerifyMasjidParams,
  VerifyMasjidBody,
  ListInviteCodesParams,
  CreateInviteCodeParams,
  RevokeInviteCodeParams,
} from "@workspace/api-zod";
import { can } from "../lib/permissions";

const router: IRouter = Router();

router.get("/masjids", async (req, res, next) => {
  try {
    const isAdmin = Boolean(req.currentUser?.isAdmin);
    const rows = isAdmin
      ? await db.select().from(masjidsTable).orderBy(desc(masjidsTable.createdAt))
      : await db
          .select()
          .from(masjidsTable)
          .where(eq(masjidsTable.verified, true))
          .orderBy(desc(masjidsTable.createdAt));

    res.json(
      rows.map((m) => ({
        id: m.id,
        name: m.name,
        city: m.city,
        country: m.country,
        address: m.address,
        latitude: m.latitude,
        longitude: m.longitude,
        verified: m.verified,
        adminUserId: m.adminUserId,
        publicContact: m.publicContact,
      })),
    );
  } catch (err) {
    next(err);
  }
});

router.post("/masjids", async (req, res, next) => {
  try {
    if (!req.currentUser?.isAdmin) {
      res.status(403).json({ error: "Open Seat admin access required." });
      return;
    }
    const parsed = CreateMasjidBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please fill in all required masjid fields." });
      return;
    }

    const d = parsed.data;
    const [created] = await db
      .insert(masjidsTable)
      .values({
        name: d.name.trim(),
        city: d.city.trim(),
        country: d.country.trim(),
        address: d.address.trim(),
        latitude: d.latitude ?? null,
        longitude: d.longitude ?? null,
        verified: d.verified ?? true,
        adminUserId: req.currentUser.id,
        publicContact: d.publicContact.trim(),
      })
      .returning();

    res.status(201).json({
      id: created!.id,
      name: created!.name,
      city: created!.city,
      country: created!.country,
      address: created!.address,
      latitude: created!.latitude,
      longitude: created!.longitude,
      verified: created!.verified,
      adminUserId: created!.adminUserId,
      publicContact: created!.publicContact,
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/masjids/:id/verify", async (req, res, next) => {
  try {
    if (!req.currentUser?.isAdmin) {
      res.status(403).json({ error: "Open Seat admin access required." });
      return;
    }
    const params = VerifyMasjidParams.safeParse(req.params);
    const body = VerifyMasjidBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid verification request." });
      return;
    }

    const [updated] = await db
      .update(masjidsTable)
      .set({ verified: body.data.verified })
      .where(eq(masjidsTable.id, params.data.id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Masjid not found." });
      return;
    }

    res.json({
      id: updated.id,
      name: updated.name,
      city: updated.city,
      country: updated.country,
      address: updated.address,
      latitude: updated.latitude,
      longitude: updated.longitude,
      verified: updated.verified,
      adminUserId: updated.adminUserId,
      publicContact: updated.publicContact,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/masjids/:id/invite-codes", async (req, res, next) => {
  try {
    const params = ListInviteCodesParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid masjid id." });
      return;
    }

    const perm = can(req.currentUser, "manage_masjid", null, {
      targetMasjidId: params.data.id,
    });
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason ?? "Masjid admin access required." });
      return;
    }

    const rows = await db
      .select({
        code: inviteCodesTable,
        usedByFirstName: usersTable.firstName,
      })
      .from(inviteCodesTable)
      .leftJoin(usersTable, eq(inviteCodesTable.usedByUserId, usersTable.id))
      .where(eq(inviteCodesTable.masjidId, params.data.id))
      .orderBy(desc(inviteCodesTable.createdAt));

    res.json(
      rows.map((r) => ({
        id: r.code.id,
        masjidId: r.code.masjidId,
        code: r.code.code,
        usedByFirstName: r.usedByFirstName || null,
        usedAt: r.code.usedAt ? r.code.usedAt.toISOString() : null,
        revoked: r.code.revoked,
        createdAt: r.code.createdAt.toISOString(),
      })),
    );
  } catch (err) {
    next(err);
  }
});

router.post("/masjids/:id/invite-codes", async (req, res, next) => {
  try {
    const params = CreateInviteCodeParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid masjid id." });
      return;
    }

    const perm = can(req.currentUser, "manage_masjid", null, {
      targetMasjidId: params.data.id,
    });
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason ?? "Masjid admin access required." });
      return;
    }

    const [masjid] = await db
      .select()
      .from(masjidsTable)
      .where(eq(masjidsTable.id, params.data.id))
      .limit(1);
    if (!masjid) {
      res.status(404).json({ error: "Masjid not found." });
      return;
    }

    const prefix = masjid.name
      .replace(/[^A-Za-z]/g, "")
      .slice(0, 4)
      .toUpperCase() || "MSJD";
    const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
    const code = `${prefix}-${suffix}`;

    const [created] = await db
      .insert(inviteCodesTable)
      .values({
        masjidId: masjid.id,
        code,
      })
      .returning();

    res.status(201).json({
      id: created!.id,
      masjidId: created!.masjidId,
      code: created!.code,
      usedByFirstName: null,
      usedAt: null,
      revoked: created!.revoked,
      createdAt: created!.createdAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/masjids/:id/invite-codes/:codeId/revoke", async (req, res, next) => {
  try {
    const params = RevokeInviteCodeParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid parameters." });
      return;
    }

    const perm = can(req.currentUser, "manage_masjid", null, {
      targetMasjidId: params.data.id,
    });
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason ?? "Masjid admin access required." });
      return;
    }

    const [updated] = await db
      .update(inviteCodesTable)
      .set({ revoked: true })
      .where(
        and(
          eq(inviteCodesTable.id, params.data.codeId),
          eq(inviteCodesTable.masjidId, params.data.id),
        ),
      )
      .returning();

    if (!updated) {
      res.status(404).json({ error: "Invite code not found." });
      return;
    }

    res.json({
      id: updated.id,
      masjidId: updated.masjidId,
      code: updated.code,
      usedByFirstName: null,
      usedAt: updated.usedAt ? updated.usedAt.toISOString() : null,
      revoked: updated.revoked,
      createdAt: updated.createdAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
