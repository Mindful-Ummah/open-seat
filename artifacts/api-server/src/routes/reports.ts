import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import {
  db,
  reportsTable,
  tablesTable,
  hostsTable,
  usersTable,
} from "@workspace/db";
import {
  CreateReportBody,
  ResolveReportParams,
  ResolveReportBody,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.post("/reports", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required to submit a safety report." });
      return;
    }

    const parsed = CreateReportBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please select a reason for your report." });
      return;
    }

    const [tableRow] = await db
      .select({
        table: tablesTable,
        host: hostsTable,
      })
      .from(tablesTable)
      .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
      .where(eq(tablesTable.id, parsed.data.tableId))
      .limit(1);

    if (!tableRow) {
      res.status(404).json({ error: "Table not found." });
      return;
    }

    const [created] = await db
      .insert(reportsTable)
      .values({
        reporterUserId: req.currentUser.id,
        tableId: tableRow.table.id,
        reportedUserId: tableRow.host?.userId ?? null,
        reason: parsed.data.reason.trim(),
        note: parsed.data.note?.trim() || null,
        status: "open",
      })
      .returning();

    res.status(201).json({
      id: created!.id,
      tableId: created!.tableId,
      tableNeighbourhood: tableRow.host?.neighbourhood || null,
      tableType: tableRow.table.type,
      tableStatus: tableRow.table.status,
      reporterFirstName: req.currentUser.firstName || "Guest",
      reason: created!.reason,
      note: created!.note,
      status: created!.status,
      createdAt: created!.createdAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/reports", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const isAdmin = req.currentUser.isAdmin;
    const masjidIds = req.currentUser.masjidAdminForIds ?? [];
    if (!isAdmin && masjidIds.length === 0) {
      res.status(403).json({ error: "Admin or masjid admin access required." });
      return;
    }

    const rows = await db
      .select({
        report: reportsTable,
        table: tablesTable,
        host: hostsTable,
        reporter: usersTable,
      })
      .from(reportsTable)
      .leftJoin(tablesTable, eq(reportsTable.tableId, tablesTable.id))
      .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
      .leftJoin(usersTable, eq(reportsTable.reporterUserId, usersTable.id))
      .orderBy(desc(reportsTable.createdAt));

    const filtered = isAdmin
      ? rows
      : rows.filter((r) => {
          const tMasjidId = r.table?.masjidId ?? r.host?.masjidId ?? null;
          return tMasjidId !== null && masjidIds.includes(tMasjidId);
        });

    res.json(
      filtered.map((r) => ({
        id: r.report.id,
        tableId: r.report.tableId,
        tableNeighbourhood: r.host?.neighbourhood || null,
        tableType: r.table?.type ?? null,
        tableStatus: r.table?.status ?? null,
        reporterFirstName: r.reporter?.firstName || "Member",
        reason: r.report.reason,
        note: r.report.note,
        status: r.report.status,
        createdAt: r.report.createdAt.toISOString(),
      })),
    );
  } catch (err) {
    next(err);
  }
});

router.post("/reports/:id/resolve", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const p = ResolveReportParams.safeParse(req.params);
    const b = ResolveReportBody.safeParse(req.body ?? {});
    if (!p.success || !b.success) {
      res.status(400).json({ error: "Invalid resolve request." });
      return;
    }

    const [row] = await db
      .select({
        report: reportsTable,
        table: tablesTable,
        host: hostsTable,
        reporter: usersTable,
      })
      .from(reportsTable)
      .leftJoin(tablesTable, eq(reportsTable.tableId, tablesTable.id))
      .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
      .leftJoin(usersTable, eq(reportsTable.reporterUserId, usersTable.id))
      .where(eq(reportsTable.id, p.data.id))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: "Report not found." });
      return;
    }

    const tMasjidId = row.table?.masjidId ?? row.host?.masjidId ?? null;
    const canModerate =
      req.currentUser.isAdmin ||
      (tMasjidId !== null && (req.currentUser.masjidAdminForIds ?? []).includes(tMasjidId));

    if (!canModerate) {
      res.status(403).json({ error: "Admin or masjid admin access required." });
      return;
    }

    const hideTable = Boolean(b.data.hideTable);
    let nextTableStatus = row.table?.status ?? null;

    await db.transaction(async (tx) => {
      await tx
        .update(reportsTable)
        .set({ status: "resolved" })
        .where(eq(reportsTable.id, row.report.id));

      if (hideTable && row.report.tableId) {
        await tx
          .update(tablesTable)
          .set({ status: "hidden" })
          .where(eq(tablesTable.id, row.report.tableId));
        nextTableStatus = "hidden";
      }
    });

    res.json({
      id: row.report.id,
      tableId: row.report.tableId,
      tableNeighbourhood: row.host?.neighbourhood || null,
      tableType: row.table?.type ?? null,
      tableStatus: nextTableStatus,
      reporterFirstName: row.reporter?.firstName || "Member",
      reason: row.report.reason,
      note: row.report.note,
      status: "resolved",
      createdAt: row.report.createdAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
