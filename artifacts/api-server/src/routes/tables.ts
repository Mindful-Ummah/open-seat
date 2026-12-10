import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  db,
  tablesTable,
  hostsTable,
  masjidsTable,
  inviteCodesTable,
  claimsTable,
  contentCardsTable,
  pledgesTable,
} from "@workspace/db";
import {
  GetHomeSummaryQueryParams,
  ListTablesQueryParams,
  ListMapTablesQueryParams,
  CreateTableBody,
  GetTableDetailParams,
  RedeemInviteCodeBody,
} from "@workspace/api-zod";
import {
  allowedHostTableTypes,
  can,
  type PartyKind,
  type TableType,
  type UserGender,
} from "../lib/permissions";
import { calculateMaghrib, calculateMaghribInZone, getLocalDateString, getTodayDateString, haversineKm, maghribFromInstant } from "../lib/prayerTime";
import { maghribFromAladhan } from "../integrations/aladhan";
import { listPermittedTables, listMapMarkers } from "../lib/queries";
import { geocode } from "../integrations/osm";
import { paygood } from "../integrations";

const router: IRouter = Router();

router.get("/summary", async (req, res, next) => {
  try {
    const parsed = GetHomeSummaryQueryParams.safeParse(req.query);
    const hasCoords =
      parsed.success &&
      parsed.data.lat !== undefined &&
      parsed.data.lng !== undefined;
    let lat = hasCoords ? parsed.data.lat! : 43.6532;
    let lng = hasCoords ? parsed.data.lng! : -79.3832;
    let city = (parsed.success && parsed.data.city) || "Toronto";
    const guestGender = (parsed.success ? parsed.data.guestGender : undefined) as UserGender | undefined;

    let cityTz: string | null = null;
    if (!hasCoords) {
      const [cityMasjid] = await db
        .select({
          latitude: masjidsTable.latitude,
          longitude: masjidsTable.longitude,
          timeZone: masjidsTable.timeZone,
        })
        .from(masjidsTable)
        .where(and(eq(masjidsTable.verified, true), sql`lower(${masjidsTable.city}) = lower(${city})`))
        .limit(1);
      if (cityMasjid) {
        if (cityMasjid.latitude !== null && cityMasjid.longitude !== null) {
          lat = cityMasjid.latitude;
          lng = cityMasjid.longitude;
        }
        if (cityMasjid.timeZone) cityTz = cityMasjid.timeZone;
      }
    }

    if (hasCoords) {
      // Name the place from the nearest Open Seat city (within 80 km), never a default far away
      const masjids = await db
        .select({ city: masjidsTable.city, latitude: masjidsTable.latitude, longitude: masjidsTable.longitude })
        .from(masjidsTable)
        .where(eq(masjidsTable.verified, true));
      let best: { city: string; km: number } | null = null;
      for (const m of masjids) {
        if (m.latitude === null || m.longitude === null || !m.city) continue;
        const km = haversineKm(lat, lng, m.latitude, m.longitude);
        if (km <= 80 && (!best || km < best.km)) best = { city: m.city, km };
      }
      city = best?.city ?? "Near you";
    }

    const tzRaw = typeof req.query["tz"] === "string" ? req.query["tz"] : "";
    const isUtcFallback = !tzRaw || tzRaw === "UTC" || tzRaw === "Etc/UTC" || tzRaw === "GMT";
    const candidateTz = cityTz && (!hasCoords || isUtcFallback)
      ? cityTz
      : isUtcFallback
        ? "America/Toronto"
        : tzRaw;

    let tz = "America/Toronto";
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: candidateTz });
      tz = candidateTz;
    } catch {
      /* keep default */
    }
    const today = getLocalDateString(tz);
    // Maghrib from AlAdhan (the authority local masjids follow); the server's own sunset maths if it's unreachable
    const adhanAt = await maghribFromAladhan(today, lat, lng, tz);
    const { maghribTime, fractionUntilMaghrib } = adhanAt
      ? maghribFromInstant(adhanAt, tz)
      : calculateMaghribInZone(today, lat, lng, tz);

    const [masjidCount, verseRows] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(masjidsTable)
        .where(eq(masjidsTable.verified, true)),
      db
        .select()
        .from(contentCardsTable)
        .where(and(eq(contentCardsTable.approved, true), eq(contentCardsTable.placement, "maghrib")))
        .limit(1),
    ]);

    // Seats open tonight (each table's own local tonight). With a known gender, only seats this
    // person may claim; otherwise the whole community (brothers ∪ sisters ∪ families).
    const genderKnown = (req.currentUser?.gender ?? guestGender) as UserGender | undefined;
    const lists = genderKnown
      ? [await listPermittedTables({ user: req.currentUser, guestGender: genderKnown, lat, lng })]
      : await Promise.all(
          (["brother", "sister"] as const).map((g) => listPermittedTables({ user: null, guestGender: g, lat, lng })),
        );
    const byId = new Map(lists.flat().map((t) => [t.id, t]));
    const all = Array.from(byId.values());
    const nearby = all.filter((t) => t.distanceKm !== null && t.distanceKm <= 50);
    const scope = nearby.length > 0 ? nearby : all;
    const openSeatsNearby = scope.reduce((acc, t) => acc + t.seatsLeft, 0);
    const openTablesCount = scope.length;

    // Meals shared: only seats a host or masjid checked in at the door
    const [welcomed] = await db
      .select({ n: sql<number>`coalesce(sum(${claimsTable.partySize}), 0)::int` })
      .from(claimsTable)
      .where(and(eq(claimsTable.status, "confirmed"), isNotNull(claimsTable.checkedInAt)));

    const v = verseRows[0];
    res.json({
      guestsWelcomed: welcomed?.n ?? 0,
      date: today,
      city,
      maghribTime,
      fractionUntilMaghrib,
      openSeatsNearby,
      openTablesCount,
      vouchingMasjidsCount: masjidCount[0]?.count ?? 0,
      donationMode: paygood.getDonationMode(),
      approvedVerse: v
        ? {
            id: v.id,
            kind: v.kind,
            textArabic: v.textArabic,
            textTranslation: v.textTranslation,
            sourceName: v.sourceName,
            reference: v.reference,
            grading: v.grading,
            placement: v.placement,
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/tables", async (req, res, next) => {
  try {
    const parsed = ListTablesQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid query parameters." });
      return;
    }
    const q = parsed.data;
    const date = q.date || undefined;
    const tables = await listPermittedTables({
      date,
      user: req.currentUser,
      guestGender: (q.guestGender as UserGender | undefined) ?? null,
      partyKind: q.partyKind as PartyKind | undefined,
      masjidOnly: q.masjidOnly,
      lat: q.lat,
      lng: q.lng,
      city: q.city,
    });
    res.json(tables);
  } catch (err) {
    next(err);
  }
});

router.get("/tables/map", async (req, res, next) => {
  try {
    const parsed = ListMapTablesQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid map query parameters." });
      return;
    }
    const q = parsed.data;
    const date = q.date || undefined;
    const markers = await listMapMarkers({
      date,
      user: req.currentUser,
      guestGender: (q.guestGender as UserGender | undefined) ?? null,
      partyKind: q.partyKind as PartyKind | undefined,
      masjidOnly: q.masjidOnly,
      lat: q.lat,
      lng: q.lng,
      radiusKm: q.radius ?? 25,
      city: q.city,
    });
    res.setHeader("Cache-Control", "private, max-age=60");
    res.json(markers);
  } catch (err) {
    next(err);
  }
});

router.get("/tables/:id", async (req, res, next) => {
  try {
    const parsed = GetTableDetailParams.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid table id." });
      return;
    }

    const [row] = await db
      .select({
        table: tablesTable,
        host: hostsTable,
        directMasjid: masjidsTable,
      })
      .from(tablesTable)
      .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
      .leftJoin(masjidsTable, eq(tablesTable.masjidId, masjidsTable.id))
      .where(eq(tablesTable.id, parsed.data.id))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: "Table not found." });
      return;
    }

    // Check if signed-in user has a confirmed claim on this table
    let myClaim: {
      id: string;
      partySize: number;
      partyKind: string;
      allergyNote: string | null;
      status: string;
    } | null = null;
    if (req.currentUser) {
      const [claim] = await db
        .select({
          id: claimsTable.id,
          partySize: claimsTable.partySize,
          partyKind: claimsTable.partyKind,
          allergyNote: claimsTable.allergyNote,
          status: claimsTable.status,
        })
        .from(claimsTable)
        .where(
          and(
            eq(claimsTable.tableId, row.table.id),
            eq(claimsTable.guestUserId, req.currentUser.id),
            eq(claimsTable.status, "confirmed"),
          ),
        )
        .limit(1);
      if (claim) {
        myClaim = claim;
      }
    }
    const hasConfirmedClaim = Boolean(myClaim);

    const permTable = {
      id: row.table.id,
      type: row.table.type as TableType,
      status: row.table.status,
      hostId: row.table.hostId,
      hostUserId: row.host?.userId ?? null,
      masjidId: row.table.masjidId,
      seatsLeft: row.table.seatsLeft,
    };

    // If signed in, enforce strict gender/table-type visibility (pasting a link cannot bypass Rule 2)
    if (req.currentUser) {
      const viewPerm = can(req.currentUser, "view", permTable, { hasConfirmedClaim });
      if (!viewPerm.allowed) {
        res.status(403).json({ error: viewPerm.reason ?? "You are not permitted to view this table." });
        return;
      }
    }

    const revealPerm = can(req.currentUser, "reveal_private_details", permTable, {
      hasConfirmedClaim,
    });

    const isMasjidIftar = !row.table.hostId && Boolean(row.table.masjidId);
    let vouchingMasjidName = row.directMasjid?.name ?? "Verified Masjid";
    let city = row.directMasjid?.city ?? "Toronto";
    if (!isMasjidIftar && row.host?.masjidId) {
      const [vm] = await db
        .select({ name: masjidsTable.name, city: masjidsTable.city })
        .from(masjidsTable)
        .where(eq(masjidsTable.id, row.host.masjidId))
        .limit(1);
      if (vm) {
        vouchingMasjidName = vm.name;
        city = vm.city;
      }
    }

    const fullAddress = isMasjidIftar ? row.directMasjid?.address ?? null : row.host?.address ?? null;

    let confirmationCard = null;
    if (hasConfirmedClaim) {
      const [card] = await db
        .select()
        .from(contentCardsTable)
        .where(and(eq(contentCardsTable.approved, true), eq(contentCardsTable.placement, "confirmation")))
        .limit(1);
      if (card) {
        confirmationCard = {
          id: card.id,
          kind: card.kind,
          textArabic: card.textArabic,
          textTranslation: card.textTranslation,
          sourceName: card.sourceName,
          reference: card.reference,
          grading: card.grading,
          placement: card.placement,
        };
      }
    }

    res.json({
      id: row.table.id,
      type: row.table.type,
      date: row.table.date,
      iftarTime: row.table.iftarTime,
      seatsTotal: row.table.seatsTotal,
      seatsLeft: row.table.seatsLeft,
      foodNote: row.table.foodNote,
      rulesNote: row.table.rulesNote,
      householdNote: row.host?.householdNote ?? null,
      neighbourhood: isMasjidIftar
        ? vouchingMasjidName
        : row.host?.neighbourhood || "Local neighbourhood",
      city,
      distanceKm: null,
      vouchingMasjidName,
      isMasjidIftar,
      status: row.table.status,
      canRevealPrivateDetails: revealPerm.allowed,
      address: revealPerm.allowed ? fullAddress : null,
      contactName: revealPerm.allowed ? row.table.contactName : null,
      contactValue: revealPerm.allowed ? row.table.contactValue : null,
      myClaim,
      confirmationCard,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/host/status", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }

    const [hostRow] = await db
      .select({
        host: hostsTable,
        masjid: masjidsTable,
      })
      .from(hostsTable)
      .innerJoin(masjidsTable, eq(hostsTable.masjidId, masjidsTable.id))
      .where(eq(hostsTable.userId, req.currentUser.id))
      .limit(1);

    const allowedTypes = allowedHostTableTypes(req.currentUser.gender);

    if (!hostRow) {
      res.json({
        isHost: false,
        hostId: null,
        masjidId: null,
        masjidName: null,
        neighbourhood: null,
        address: null,
        householdNote: null,
        status: null,
        allowedTableTypes: allowedTypes,
      });
      return;
    }

    res.json({
      isHost: hostRow.host.status === "active",
      hostId: hostRow.host.id,
      masjidId: hostRow.masjid.id,
      masjidName: hostRow.masjid.name,
      neighbourhood: hostRow.host.neighbourhood,
      address: hostRow.host.address,
      householdNote: hostRow.host.householdNote,
      status: hostRow.host.status,
      allowedTableTypes: allowedTypes,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/host/redeem-code", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    if (!req.currentUser.isAdult || !req.currentUser.gender) {
      res.status(400).json({ error: "Complete your profile (name, Brother or Sister, 18+) before redeeming an invite code." });
      return;
    }

    const parsed = RedeemInviteCodeBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please enter a valid invite code." });
      return;
    }

    const codeText = parsed.data.code.trim().toUpperCase();

    const [invite] = await db
      .select({
        code: inviteCodesTable,
        masjid: masjidsTable,
      })
      .from(inviteCodesTable)
      .innerJoin(masjidsTable, eq(inviteCodesTable.masjidId, masjidsTable.id))
      .where(eq(inviteCodesTable.code, codeText))
      .limit(1);

    if (!invite) {
      res.status(400).json({ error: "Invite code not found. Check the code from your masjid." });
      return;
    }
    if (!invite.masjid.verified) {
      res.status(400).json({ error: "This masjid is not yet verified on Open Seat." });
      return;
    }
    if (invite.code.revoked) {
      res.status(400).json({ error: "This invite code has been revoked." });
      return;
    }
    if (invite.code.usedByUserId) {
      res.status(400).json({ error: "This invite code has already been used." });
      return;
    }

    const [existingHost] = await db
      .select()
      .from(hostsTable)
      .where(eq(hostsTable.userId, req.currentUser.id))
      .limit(1);

    if (existingHost) {
      res.status(400).json({ error: "Your account is already registered as a host." });
      return;
    }

    const [host] = await db.transaction(async (tx) => {
      await tx
        .update(inviteCodesTable)
        .set({
          usedByUserId: req.currentUser!.id,
          usedAt: new Date(),
        })
        .where(eq(inviteCodesTable.id, invite.code.id));

      return await tx
        .insert(hostsTable)
        .values({
          userId: req.currentUser!.id,
          masjidId: invite.masjid.id,
          neighbourhood: "",
          address: "",
          latitude: invite.masjid.latitude,
          longitude: invite.masjid.longitude,
          status: "active",
        })
        .returning();
    });

    res.json({
      isHost: true,
      hostId: host!.id,
      masjidId: invite.masjid.id,
      masjidName: invite.masjid.name,
      neighbourhood: host!.neighbourhood,
      address: host!.address,
      householdNote: host!.householdNote,
      status: host!.status,
      allowedTableTypes: allowedHostTableTypes(req.currentUser.gender),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/tables", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const parsed = CreateTableBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please fill in all required table details." });
      return;
    }

    const input = parsed.data;
    const perm = can(req.currentUser, "post_table", null, {
      targetTableType: input.type as TableType,
    });
    if (!perm.allowed) {
      res.status(403).json({ error: perm.reason ?? "You are not permitted to post this table." });
      return;
    }

    const [hostRow] = await db
      .select({ host: hostsTable, masjid: masjidsTable })
      .from(hostsTable)
      .innerJoin(masjidsTable, eq(hostsTable.masjidId, masjidsTable.id))
      .where(eq(hostsTable.id, req.currentUser.activeHostId!))
      .limit(1);

    if (!hostRow || hostRow.host.status !== "active") {
      res.status(403).json({ error: "Active masjid-vouched host status is required." });
      return;
    }

    // Update host address/neighbourhood/note if provided
    // Locate the home privately on the server (never sent to browsers; the map snaps it to ~1 km).
    // The map pin is the centre of the public neighbourhood the host picked, never the home itself.
    // The street address stays on this server and is not sent to any map service.
    const m = hostRow.masjid;
    const nearMasjid = (p: { lat: number; lng: number }) =>
      m.latitude == null || m.longitude == null || haversineKm(m.latitude, m.longitude, p.lat, p.lng) <= 60;
    let picked = input.latitude != null && input.longitude != null ? { lat: input.latitude, lng: input.longitude } : null;
    if (picked && !nearMasjid(picked)) picked = null;
    let geo: { lat: number; lng: number } | null = null;
    const areaChanged = input.neighbourhood.trim() !== hostRow.host.neighbourhood;
    if (!picked && (areaChanged || hostRow.host.latitude == null)) {
      geo = await geocode(`${input.neighbourhood.trim()}, ${m.city}, ${m.country}`).catch(() => null);
      if (geo && !nearMasjid(geo)) geo = null;
    }
    const lat = picked?.lat ?? geo?.lat ?? (areaChanged ? null : hostRow.host.latitude) ?? m.latitude ?? 43.6532;
    const lng = picked?.lng ?? geo?.lng ?? (areaChanged ? null : hostRow.host.longitude) ?? m.longitude ?? -79.3832;
    await db
      .update(hostsTable)
      .set({
        address: input.address.trim(),
        neighbourhood: input.neighbourhood.trim(),
        householdNote: input.householdNote?.trim() || hostRow.host.householdNote,
        latitude: lat,
        longitude: lng,
      })
      .where(eq(hostsTable.id, hostRow.host.id));

    let iftarTime = input.iftarTime?.trim() || "";
    if (!iftarTime) {
      const adhanAt = await maghribFromAladhan(input.date, lat, lng, hostRow.masjid.timeZone);
      iftarTime = adhanAt
        ? maghribFromInstant(adhanAt, hostRow.masjid.timeZone).maghribTime
        : calculateMaghribInZone(input.date, lat, lng, hostRow.masjid.timeZone).maghribTime;
    }

    const [created] = await db
      .insert(tablesTable)
      .values({
        hostId: hostRow.host.id,
        masjidId: null,
        type: input.type,
        date: input.date,
        iftarTime,
        seatsTotal: input.seatsTotal,
        seatsLeft: input.seatsTotal,
        foodNote: input.foodNote.trim(),
        rulesNote: input.rulesNote?.trim() || null,
        contactName: input.contactName.trim(),
        contactValue: input.contactValue.trim(),
        status: "open",
      })
      .returning();

    res.status(201).json({
      id: created!.id,
      type: created!.type,
      date: created!.date,
      iftarTime: created!.iftarTime,
      seatsTotal: created!.seatsTotal,
      seatsLeft: created!.seatsLeft,
      foodNote: created!.foodNote,
      rulesNote: created!.rulesNote,
      householdNote: input.householdNote?.trim() || hostRow.host.householdNote || null,
      neighbourhood: input.neighbourhood.trim(),
      city: hostRow.masjid.city,
      distanceKm: null,
      vouchingMasjidName: hostRow.masjid.name,
      isMasjidIftar: false,
      status: created!.status,
      canRevealPrivateDetails: true,
      address: input.address.trim(),
      contactName: created!.contactName,
      contactValue: created!.contactValue,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/host/tables", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    if (!req.currentUser.activeHostId) {
      res.json([]);
      return;
    }

    const [host] = await db
      .select()
      .from(hostsTable)
      .where(eq(hostsTable.id, req.currentUser.activeHostId))
      .limit(1);
    if (!host) {
      res.json([]);
      return;
    }

    const hostTables = await db
      .select()
      .from(tablesTable)
      .where(eq(tablesTable.hostId, host.id))
      .orderBy(desc(tablesTable.date), desc(tablesTable.createdAt));

    const tableIds = hostTables.map((t) => t.id);
    const claimsByTable = new Map<string, Array<{
      id: string;
      guestFirstName: string;
      partySize: number;
      partyKind: string;
      allergyNote: string | null;
      claimedByMasjidName: string | null;
      status: string;
      checkedInAt: string | null;
    }>>();

    if (tableIds.length > 0) {
      const claimRows = await db
        .select({
          claim: claimsTable,
          masjidName: masjidsTable.name,
        })
        .from(claimsTable)
        .leftJoin(masjidsTable, eq(claimsTable.claimedByMasjidId, masjidsTable.id))
        .where(inArray(claimsTable.tableId, tableIds));

      for (const r of claimRows) {
        const list = claimsByTable.get(r.claim.tableId) ?? [];
        list.push({
          id: r.claim.id,
          guestFirstName: r.claim.guestFirstName,
          partySize: r.claim.partySize,
          partyKind: r.claim.partyKind,
          allergyNote: r.claim.allergyNote,
          claimedByMasjidName: r.masjidName ?? null,
          status: r.claim.status,
          checkedInAt: r.claim.checkedInAt ? r.claim.checkedInAt.toISOString() : null,
        });
        claimsByTable.set(r.claim.tableId, list);
      }
    }

    // Virtual seats pledged by this sponsor
    const pledgeStats = await db
      .select({
        pledged: sql<number>`coalesce(sum(${pledgesTable.seats}), 0)::int`,
        served: sql<number>`coalesce(sum(${pledgesTable.seatsServed}), 0)::int`,
      })
      .from(pledgesTable)
      .where(eq(pledgesTable.sponsorUserId, req.currentUser.id));

    const virtualSeatsPledged = pledgeStats[0]?.pledged ?? 0;
    const virtualSeatsServed = pledgeStats[0]?.served ?? 0;

    res.json(
      hostTables.map((t) => ({
        id: t.id,
        type: t.type,
        date: t.date,
        iftarTime: t.iftarTime,
        seatsTotal: t.seatsTotal,
        seatsLeft: t.seatsLeft,
        foodNote: t.foodNote,
        neighbourhood: host.neighbourhood || "Local neighbourhood",
        status: t.status,
        claims: claimsByTable.get(t.id) ?? [],
        virtualSeatsPledged,
        virtualSeatsServed,
      })),
    );
  } catch (err) {
    next(err);
  }
});

export default router;
