import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  db,
  tablesTable,
  hostsTable,
  masjidsTable,
  claimsTable,
  usersTable,
  contentCardsTable,
} from "@workspace/db";
import {
  ClaimSeatParams,
  ClaimSeatBody,
  CancelClaimParams,
  MarkClaimNoShowParams,
  UpdateTableStatusParams,
  UpdateTableStatusBody,
} from "@workspace/api-zod";
import { can, type PartyKind, type TableType } from "../lib/permissions";
import { claimSeatTransactional } from "../lib/queries";

const router: IRouter = Router();

router.post("/tables/:id/claim", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required to claim a seat." });
      return;
    }

    const p = ClaimSeatParams.safeParse(req.params);
    const b = ClaimSeatBody.safeParse(req.body);
    if (!p.success || !b.success) {
      const issue = !b.success ? b.error.issues[0] : undefined;
      const field = issue?.path?.[0];
      const message =
        field === "partyKind"
          ? 'Choose who the seat is for: "group" (just me or my group) or "family".'
          : field === "allergyNote"
            ? "Keep the allergy note under 200 characters."
            : !p.success
              ? "That table link is not valid."
              : "Please choose a valid number of seats (1 to 4).";
      res.status(400).json({ error: message });
      return;
    }

    const result = await claimSeatTransactional({
      user: req.currentUser,
      guestFirstName: req.currentUser.firstName || "Guest",
      tableId: p.data.id,
      partySize: b.data.partySize,
      partyKind: b.data.partyKind as PartyKind,
      allergyNote: b.data.allergyNote?.trim() || null,
    });

    if (!result.ok) {
      const statusCode =
        result.error.includes("only be claimed") ||
        result.error.includes("18 or older") ||
        result.error.includes("complete your profile") ||
        result.error.includes("single person") ||
        result.error.includes("You are hosting")
          ? 403
          : 400;
      res.status(statusCode).json({ error: result.error });
      return;
    }

    // Load revealed private details now that claim is confirmed
    const [row] = await db
      .select({
        table: tablesTable,
        host: hostsTable,
        masjid: masjidsTable,
      })
      .from(tablesTable)
      .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
      .leftJoin(masjidsTable, eq(tablesTable.masjidId, masjidsTable.id))
      .where(eq(tablesTable.id, p.data.id))
      .limit(1);

    const [confirmationCard] = await db
      .select()
      .from(contentCardsTable)
      .where(and(eq(contentCardsTable.approved, true), eq(contentCardsTable.placement, "confirmation")))
      .limit(1);

    const isMasjidIftar = Boolean(row && !row.table.hostId && row.table.masjidId);
    const fullAddress = isMasjidIftar
      ? row?.masjid?.address ?? null
      : row?.host?.address ?? null;

    res.status(201).json({
      claimId: result.claimId,
      seatsLeft: result.seatsLeft,
      address: fullAddress,
      contactName: row?.table.contactName ?? null,
      contactValue: row?.table.contactValue ?? null,
      confirmationCard: confirmationCard
        ? {
            id: confirmationCard.id,
            kind: confirmationCard.kind,
            textArabic: confirmationCard.textArabic,
            textTranslation: confirmationCard.textTranslation,
            sourceName: confirmationCard.sourceName,
            reference: confirmationCard.reference,
            grading: confirmationCard.grading,
            placement: confirmationCard.placement,
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/claims/mine", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }

    const rows = await db
      .select({
        claim: claimsTable,
        table: tablesTable,
        host: hostsTable,
        directMasjid: masjidsTable,
      })
      .from(claimsTable)
      .innerJoin(tablesTable, eq(claimsTable.tableId, tablesTable.id))
      .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
      .leftJoin(masjidsTable, eq(tablesTable.masjidId, masjidsTable.id))
      .where(eq(claimsTable.guestUserId, req.currentUser.id))
      .orderBy(desc(claimsTable.createdAt));

    const hostMasjidIds = Array.from(
      new Set(rows.map((r) => r.host?.masjidId).filter((v): v is string => Boolean(v))),
    );
    const masjidMap = new Map<string, { name: string; city: string }>();
    if (hostMasjidIds.length > 0) {
      const mRows = await db
        .select({ id: masjidsTable.id, name: masjidsTable.name, city: masjidsTable.city })
        .from(masjidsTable)
        .where(inArray(masjidsTable.id, hostMasjidIds));
      for (const m of mRows) {
        masjidMap.set(m.id, { name: m.name, city: m.city });
      }
    }

    res.json(
      rows.map((r) => {
        const isMasjidIftar = !r.table.hostId && Boolean(r.table.masjidId);
        const vouching = isMasjidIftar
          ? { name: r.directMasjid?.name ?? "Verified Masjid", city: r.directMasjid?.city ?? "Toronto" }
          : r.host?.masjidId
            ? masjidMap.get(r.host.masjidId) ?? { name: "Verified Masjid", city: "Toronto" }
            : { name: "Verified Masjid", city: "Toronto" };

        const reveal = r.claim.status === "confirmed" || isMasjidIftar;
        const fullAddress = isMasjidIftar ? r.directMasjid?.address ?? null : r.host?.address ?? null;

        return {
          id: r.claim.id,
          tableId: r.table.id,
          tableType: r.table.type,
          date: r.table.date,
          iftarTime: r.table.iftarTime,
          neighbourhood: isMasjidIftar
            ? vouching.name
            : r.host?.neighbourhood || "Local neighbourhood",
          city: vouching.city,
          vouchingMasjidName: vouching.name,
          foodNote: r.table.foodNote,
          partySize: r.claim.partySize,
          partyKind: r.claim.partyKind,
          allergyNote: r.claim.allergyNote,
          status: r.claim.status,
          address: reveal ? fullAddress : null,
          contactName: reveal ? r.table.contactName : null,
          contactValue: reveal ? r.table.contactValue : null,
        };
      }),
    );
  } catch (err) {
    next(err);
  }
});

router.post("/claims/:id/cancel", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const p = CancelClaimParams.safeParse(req.params);
    if (!p.success) {
      res.status(400).json({ error: "Invalid claim id." });
      return;
    }

    const [row] = await db
      .select({
        claim: claimsTable,
        table: tablesTable,
        host: hostsTable,
      })
      .from(claimsTable)
      .innerJoin(tablesTable, eq(claimsTable.tableId, tablesTable.id))
      .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
      .where(eq(claimsTable.id, p.data.id))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: "Claim not found." });
      return;
    }

    const isGuest = row.claim.guestUserId === req.currentUser.id;
    const managePerm = can(req.currentUser, "manage_table", {
      id: row.table.id,
      type: row.table.type as TableType,
      status: row.table.status,
      hostId: row.table.hostId,
      hostUserId: row.host?.userId ?? null,
      masjidId: row.table.masjidId,
      seatsLeft: row.table.seatsLeft,
    });

    if (!isGuest && !managePerm.allowed) {
      res.status(403).json({ error: "You are not permitted to cancel this claim." });
      return;
    }

    if (row.claim.status !== "confirmed") {
      res.status(400).json({ error: "This claim is no longer active." });
      return;
    }
    if (row.claim.checkedInAt) {
      res.status(409).json({ error: "This guest was already checked in at the door." });
      return;
    }

    await db.transaction(async (tx) => {
      await tx
        .update(claimsTable)
        .set({ status: "cancelled" })
        .where(eq(claimsTable.id, row.claim.id));

      const locked = await tx.execute<{ seats_left: number; seats_total: number; status: string }>(
        sql`SELECT seats_left, seats_total, status FROM tables WHERE id = ${row.table.id} FOR UPDATE`,
      );
      const t = locked.rows[0];
      if (t) {
        const restored = Math.min(t.seats_total, t.seats_left + row.claim.partySize);
        await tx
          .update(tablesTable)
          .set({
            seatsLeft: restored,
            status: t.status === "full" && restored > 0 ? "open" : t.status,
          })
          .where(eq(tablesTable.id, row.table.id));
      }
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post("/claims/:id/no-show", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const p = MarkClaimNoShowParams.safeParse(req.params);
    if (!p.success) {
      res.status(400).json({ error: "Invalid claim id." });
      return;
    }

    const [row] = await db
      .select({
        claim: claimsTable,
        table: tablesTable,
        host: hostsTable,
      })
      .from(claimsTable)
      .innerJoin(tablesTable, eq(claimsTable.tableId, tablesTable.id))
      .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
      .where(eq(claimsTable.id, p.data.id))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: "Claim not found." });
      return;
    }

    const managePerm = can(req.currentUser, "manage_table", {
      id: row.table.id,
      type: row.table.type as TableType,
      status: row.table.status,
      hostId: row.table.hostId,
      hostUserId: row.host?.userId ?? null,
      masjidId: row.table.masjidId,
      seatsLeft: row.table.seatsLeft,
    });

    if (!managePerm.allowed) {
      res.status(403).json({ error: "Only the host or admin can mark a no-show." });
      return;
    }

    if (row.claim.status !== "confirmed") {
      res.status(400).json({ error: "Claim is not in confirmed state." });
      return;
    }
    if (row.claim.checkedInAt) {
      res.status(409).json({ error: "This guest was checked in at the door, so they came. Undo the check-in first." });
      return;
    }

    await db.transaction(async (tx) => {
      await tx
        .update(claimsTable)
        .set({ status: "no_show" })
        .where(eq(claimsTable.id, row.claim.id));

      if (row.claim.guestUserId) {
        await tx
          .update(usersTable)
          .set({ noShowCount: sql`${usersTable.noShowCount} + 1` })
          .where(eq(usersTable.id, row.claim.guestUserId));
      }
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post("/tables/:id/status", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const p = UpdateTableStatusParams.safeParse(req.params);
    const b = UpdateTableStatusBody.safeParse(req.body);
    if (!p.success || !b.success) {
      res.status(400).json({ error: "Invalid table status request." });
      return;
    }

    const [row] = await db
      .select({
        table: tablesTable,
        host: hostsTable,
      })
      .from(tablesTable)
      .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
      .where(eq(tablesTable.id, p.data.id))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: "Table not found." });
      return;
    }

    const perm = can(req.currentUser, "manage_table", {
      id: row.table.id,
      type: row.table.type as TableType,
      status: row.table.status,
      hostId: row.table.hostId,
      hostUserId: row.host?.userId ?? null,
      masjidId: row.table.masjidId,
      seatsLeft: row.table.seatsLeft,
    });

    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason ?? "Not permitted to manage this table." });
      return;
    }

    const nextStatus =
      b.data.status === "open" && row.table.seatsLeft <= 0 ? "full" : b.data.status;

    await db
      .update(tablesTable)
      .set({ status: nextStatus })
      .where(eq(tablesTable.id, row.table.id));

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
