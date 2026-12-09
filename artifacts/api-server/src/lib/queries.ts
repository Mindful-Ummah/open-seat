import { freeCheckInCode } from "./checkin";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import {
  db,
  tablesTable,
  hostsTable,
  masjidsTable,
  claimsTable,
  pledgesTable,
  mealConfirmationsTable,
} from "@workspace/db";
import {
  allowedListingTypes,
  can,
  type PartyKind,
  type PermissionUser,
  type TableType,
  type UserGender,
} from "./permissions";
import { getLocalDateString, haversineKm } from "./prayerTime";


/**
 * "Tonight" is local: a table in Karachi is tonight's when its date is today's date in Karachi.
 * When no explicit date is requested we fetch a three-day window and keep rows whose date equals
 * the local date of their masjid's time zone.
 */
export function candidateDates(date: string | undefined): string[] | null {
  if (date) return null;
  const now = Date.now();
  const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return [fmt(now - 86_400_000), fmt(now), fmt(now + 86_400_000)];
}

export function isTonightFor(rowDate: string, requested: string | undefined, timeZone: string | null | undefined): boolean {
  if (requested) return rowDate === requested;
  return rowDate === getLocalDateString(timeZone || "America/Toronto");
}

export interface PublicTableSummary {
  id: string;
  type: TableType;
  date: string;
  iftarTime: string;
  seatsTotal: number;
  seatsLeft: number;
  foodNote: string | null;
  rulesNote: string | null;
  neighbourhood: string;
  city: string;
  distanceKm: number | null;
  vouchingMasjidName: string;
  isMasjidIftar: boolean;
  status: "open" | "full" | "closed" | "cancelled" | "hidden";
}

/**
 * Critical Query #2: List tables.
 * Filters by date, status open, distance, and the table types this user may claim.
 * NEVER selects address or contactValue in this query.
 */
export async function listPermittedTables(params: {
  /** Omit for each table's own local "tonight". */
  date?: string;
  user: PermissionUser | null;
  guestGender?: UserGender | null;
  partyKind?: PartyKind;
  masjidOnly?: boolean;
  lat?: number;
  lng?: number;
  city?: string;
}): Promise<PublicTableSummary[]> {
  const effectiveGender = params.user?.gender ?? params.guestGender ?? null;
  const permittedTypes = allowedListingTypes(effectiveGender, params.partyKind);
  if (permittedTypes.length === 0) {
    return [];
  }

  // Strictly project ONLY public fields — never select tablesTable.contactValue or hostsTable.address
  const rows = await db
    .select({
      id: tablesTable.id,
      type: tablesTable.type,
      date: tablesTable.date,
      iftarTime: tablesTable.iftarTime,
      seatsTotal: tablesTable.seatsTotal,
      seatsLeft: tablesTable.seatsLeft,
      foodNote: tablesTable.foodNote,
      rulesNote: tablesTable.rulesNote,
      status: tablesTable.status,
      hostId: tablesTable.hostId,
      masjidId: tablesTable.masjidId,
      hostNeighbourhood: hostsTable.neighbourhood,
      hostLat: hostsTable.latitude,
      hostLng: hostsTable.longitude,
      hostStatus: hostsTable.status,
      hostMasjidId: hostsTable.masjidId,
      directMasjidName: masjidsTable.name,
      directMasjidCity: masjidsTable.city,
      directMasjidLat: masjidsTable.latitude,
      directMasjidLng: masjidsTable.longitude,
      directMasjidTz: masjidsTable.timeZone,
    })
    .from(tablesTable)
    .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
    .leftJoin(masjidsTable, eq(tablesTable.masjidId, masjidsTable.id))
    .where(
      and(
        params.date ? eq(tablesTable.date, params.date) : inArray(tablesTable.date, candidateDates(undefined)!),
        eq(tablesTable.status, "open"),
        gt(tablesTable.seatsLeft, 0),
        inArray(tablesTable.type, permittedTypes),
      ),
    );

  // Load vouching masjid names for home hosts
  const hostMasjidIds = Array.from(
    new Set(rows.map((r) => r.hostMasjidId).filter((v): v is string => Boolean(v))),
  );
  const vouchingMap = new Map<string, { name: string; city: string; timeZone: string }>();
  if (hostMasjidIds.length > 0) {
    const mRows = await db
      .select({ id: masjidsTable.id, name: masjidsTable.name, city: masjidsTable.city, timeZone: masjidsTable.timeZone })
      .from(masjidsTable)
      .where(inArray(masjidsTable.id, hostMasjidIds));
    for (const m of mRows) {
      vouchingMap.set(m.id, { name: m.name, city: m.city, timeZone: m.timeZone });
    }
  }

  const results: PublicTableSummary[] = [];
  for (const row of rows) {
    const isMasjidIftar = !row.hostId && Boolean(row.masjidId);
    if (params.masjidOnly && !isMasjidIftar) continue;
    if (row.hostId && row.hostStatus !== "active") continue;
    const rowTz = isMasjidIftar
      ? row.directMasjidTz
      : row.hostMasjidId
        ? vouchingMap.get(row.hostMasjidId)?.timeZone
        : null;
    if (!isTonightFor(row.date, params.date, rowTz)) continue;

    const vouching = isMasjidIftar
      ? { name: row.directMasjidName ?? "Verified Masjid", city: row.directMasjidCity ?? "" }
      : row.hostMasjidId
        ? vouchingMap.get(row.hostMasjidId) ?? { name: "Verified Masjid", city: "" }
        : { name: "Verified Masjid", city: "" };

    const city = vouching.city || "Toronto";
    if (params.city && !city.toLowerCase().includes(params.city.trim().toLowerCase()) && !(row.hostNeighbourhood ?? "").toLowerCase().includes(params.city.trim().toLowerCase())) {
      continue;
    }

    const tLat = isMasjidIftar ? row.directMasjidLat : row.hostLat;
    const tLng = isMasjidIftar ? row.directMasjidLng : row.hostLng;
    const distanceKm =
      params.lat !== undefined &&
      params.lng !== undefined &&
      tLat !== null &&
      tLng !== null &&
      tLat !== undefined &&
      tLng !== undefined
        ? haversineKm(params.lat, params.lng, tLat, tLng)
        : null;

    results.push({
      id: row.id,
      type: row.type as TableType,
      date: row.date,
      iftarTime: row.iftarTime,
      seatsTotal: row.seatsTotal,
      seatsLeft: row.seatsLeft,
      foodNote: row.foodNote,
      rulesNote: row.rulesNote,
      neighbourhood: isMasjidIftar ? row.directMasjidName ?? "Masjid" : row.hostNeighbourhood || "Local neighbourhood",
      city,
      distanceKm,
      vouchingMasjidName: vouching.name,
      isMasjidIftar,
      status: row.status as PublicTableSummary["status"],
    });
  }

  results.sort((a, b) => {
    if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
    if (a.distanceKm !== null) return -1;
    if (b.distanceKm !== null) return 1;
    return b.seatsLeft - a.seatsLeft;
  });

  return results;
}

export interface MapMarkerTable {
  id: string;
  type: TableType;
  seatsLeft: number;
  seatsTotal: number;
  iftarTime: string;
  neighbourhood: string;
  vouchingMasjidName: string;
  isMasjidIftar: boolean;
}

export interface MapMarker {
  id: string;
  kind: "home_area" | "masjid";
  lat: number;
  lng: number;
  seats_left: number;
  table_count: number;
  table_types: TableType[];
  neighbourhood: string;
  masjid_name: string | null;
  tables: MapMarkerTable[];
}

/**
 * Snaps a home table's coordinates to the center of a ~1 km grid cell.
 * Real home coordinates NEVER leave the server.
 */
export function snapToGridCell(
  lat: number,
  lng: number,
  gridKm = 1.0,
): { cellKey: string; lat: number; lng: number } {
  const latStep = gridKm / 111.32;
  const latCell = Math.floor(lat / latStep);
  const snappedLat = Number(((latCell + 0.5) * latStep).toFixed(5));
  const cosLat = Math.max(0.2, Math.cos((snappedLat * Math.PI) / 180));
  const lngStep = gridKm / (111.32 * cosLat);
  const lngCell = Math.floor(lng / lngStep);
  const snappedLng = Number(((lngCell + 0.5) * lngStep).toFixed(5));
  return {
    cellKey: `${latCell}:${lngCell}`,
    lat: snappedLat,
    lng: snappedLng,
  };
}

/**
 * Privacy-preserving map markers for tonight's tables.
 * - Enforces Rule #2 (no free mixing) on the server via allowedListingTypes.
 * - Snaps every home table to a ~1 km grid cell center and merges cells.
 * - Shows verified masjid iftars at their exact public coordinates.
 * - NEVER selects or returns street addresses, host names, or contact details.
 */
export async function listMapMarkers(params: {
  /** Omit for each table's own local "tonight". */
  date?: string;
  user: PermissionUser | null;
  guestGender?: UserGender | null;
  partyKind?: PartyKind;
  masjidOnly?: boolean;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  city?: string;
}): Promise<MapMarker[]> {
  const effectiveGender = params.user?.gender ?? params.guestGender ?? null;
  const permittedTypes = allowedListingTypes(effectiveGender, params.partyKind);
  if (permittedTypes.length === 0) {
    return [];
  }

  const radiusKm = params.radiusKm ?? 10;

  // Strictly project ONLY public fields — never select address, contactName, or contactValue
  const rows = await db
    .select({
      id: tablesTable.id,
      type: tablesTable.type,
      date: tablesTable.date,
      iftarTime: tablesTable.iftarTime,
      seatsTotal: tablesTable.seatsTotal,
      seatsLeft: tablesTable.seatsLeft,
      status: tablesTable.status,
      hostId: tablesTable.hostId,
      masjidId: tablesTable.masjidId,
      hostNeighbourhood: hostsTable.neighbourhood,
      hostLat: hostsTable.latitude,
      hostLng: hostsTable.longitude,
      hostStatus: hostsTable.status,
      hostMasjidId: hostsTable.masjidId,
      directMasjidName: masjidsTable.name,
      directMasjidCity: masjidsTable.city,
      directMasjidLat: masjidsTable.latitude,
      directMasjidLng: masjidsTable.longitude,
      directMasjidVerified: masjidsTable.verified,
      directMasjidTz: masjidsTable.timeZone,
    })
    .from(tablesTable)
    .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
    .leftJoin(masjidsTable, eq(tablesTable.masjidId, masjidsTable.id))
    .where(
      and(
        params.date ? eq(tablesTable.date, params.date) : inArray(tablesTable.date, candidateDates(undefined)!),
        inArray(tablesTable.status, ["open", "full"]),
        inArray(tablesTable.type, permittedTypes),
      ),
    );

  const hostMasjidIds = Array.from(
    new Set(rows.map((r) => r.hostMasjidId).filter((v): v is string => Boolean(v))),
  );
  const vouchingMap = new Map<string, { name: string; city: string; timeZone: string }>();
  if (hostMasjidIds.length > 0) {
    const mRows = await db
      .select({ id: masjidsTable.id, name: masjidsTable.name, city: masjidsTable.city, timeZone: masjidsTable.timeZone })
      .from(masjidsTable)
      .where(inArray(masjidsTable.id, hostMasjidIds));
    for (const m of mRows) {
      vouchingMap.set(m.id, { name: m.name, city: m.city, timeZone: m.timeZone });
    }
  }

  const homeCells = new Map<string, MapMarker>();
  const masjidPins = new Map<string, MapMarker>();

  for (const row of rows) {
    const isMasjidIftar = !row.hostId && Boolean(row.masjidId);
    if (params.masjidOnly && !isMasjidIftar) continue;
    if (row.hostId && row.hostStatus !== "active") continue;
    const rowTz = isMasjidIftar
      ? row.directMasjidTz
      : row.hostMasjidId
        ? vouchingMap.get(row.hostMasjidId)?.timeZone
        : null;
    if (!isTonightFor(row.date, params.date, rowTz)) continue;
    if (isMasjidIftar && !row.directMasjidVerified) continue;

    const vouching = isMasjidIftar
      ? { name: row.directMasjidName ?? "Verified Masjid", city: row.directMasjidCity ?? "Toronto" }
      : row.hostMasjidId
        ? vouchingMap.get(row.hostMasjidId) ?? { name: "Verified Masjid", city: "Toronto" }
        : { name: "Verified Masjid", city: "Toronto" };

    const city = vouching.city || "Toronto";
    if (
      params.city &&
      !city.toLowerCase().includes(params.city.trim().toLowerCase()) &&
      !(row.hostNeighbourhood ?? "").toLowerCase().includes(params.city.trim().toLowerCase())
    ) {
      continue;
    }

    const rawLat = isMasjidIftar ? row.directMasjidLat : row.hostLat;
    const rawLng = isMasjidIftar ? row.directMasjidLng : row.hostLng;
    if (rawLat === null || rawLat === undefined || rawLng === null || rawLng === undefined) {
      continue;
    }

    if (params.lat !== undefined && params.lng !== undefined) {
      const dist = haversineKm(params.lat, params.lng, rawLat, rawLng);
      if (dist > radiusKm) continue;
    }

    const tableType = row.type as TableType;
    const neighbourhood = isMasjidIftar
      ? vouching.name
      : row.hostNeighbourhood || "Local neighbourhood";

    const tableItem: MapMarkerTable = {
      id: row.id,
      type: tableType,
      seatsLeft: row.seatsLeft,
      seatsTotal: row.seatsTotal,
      iftarTime: row.iftarTime,
      neighbourhood,
      vouchingMasjidName: vouching.name,
      isMasjidIftar,
    };

    if (isMasjidIftar && row.masjidId) {
      const existing = masjidPins.get(row.masjidId);
      if (existing) {
        existing.seats_left += row.seatsLeft;
        existing.table_count += 1;
        if (!existing.table_types.includes(tableType)) existing.table_types.push(tableType);
        existing.tables.push(tableItem);
      } else {
        masjidPins.set(row.masjidId, {
          id: `masjid:${row.masjidId}`,
          kind: "masjid",
          lat: rawLat,
          lng: rawLng,
          seats_left: row.seatsLeft,
          table_count: 1,
          table_types: [tableType],
          neighbourhood: vouching.name,
          masjid_name: vouching.name,
          tables: [tableItem],
        });
      }
    } else {
      // Snap home table to ~1 km grid cell center — exact coordinates are discarded
      const snapped = snapToGridCell(rawLat, rawLng, 1.0);
      const existing = homeCells.get(snapped.cellKey);
      if (existing) {
        existing.seats_left += row.seatsLeft;
        existing.table_count += 1;
        if (!existing.table_types.includes(tableType)) existing.table_types.push(tableType);
        existing.tables.push(tableItem);
      } else {
        homeCells.set(snapped.cellKey, {
          id: `cell:${snapped.cellKey}`,
          kind: "home_area",
          lat: snapped.lat,
          lng: snapped.lng,
          seats_left: row.seatsLeft,
          table_count: 1,
          table_types: [tableType],
          neighbourhood,
          masjid_name: null,
          tables: [tableItem],
        });
      }
    }
  }

  return [...masjidPins.values(), ...homeCells.values()];
}

/**
 * Critical Query #1: Claim a seat in a single serializable/locked transaction.
 * Locks the table row (FOR UPDATE), checks table-type rules via can(),
 * checks seats_left >= party_size, checks one active claim per guest per date,
 * inserts the claim, and decrements seats_left.
 */
export async function claimSeatTransactional(params: {
  user: PermissionUser;
  guestFirstName: string;
  tableId: string;
  partySize: number;
  partyKind: PartyKind;
  allergyNote?: string | null;
}): Promise<{ ok: true; claimId: string; seatsLeft: number } | { ok: false; error: string }> {
  return await db.transaction(async (tx) => {
    // 1. Lock table row FOR UPDATE
    const locked = await tx.execute<{
      id: string;
      type: string;
      date: string;
      status: string;
      host_id: string | null;
      masjid_id: string | null;
      seats_left: number;
      host_user_id: string | null;
    }>(
      sql`SELECT t.id, t.type, t.date, t.status, t.host_id, t.masjid_id, t.seats_left, h.user_id AS host_user_id
          FROM tables t
          LEFT JOIN hosts h ON h.id = t.host_id
          WHERE t.id = ${params.tableId}
          FOR UPDATE OF t`,
    );

    const tableRow = locked.rows[0];
    if (!tableRow) {
      return { ok: false as const, error: "Table not found." };
    }

    // 2. Enforce centralized permission rules
    const perm = can(
      params.user,
      "claim",
      {
        id: tableRow.id,
        type: tableRow.type as TableType,
        status: tableRow.status,
        hostId: tableRow.host_id,
        masjidId: tableRow.masjid_id,
        seatsLeft: tableRow.seats_left,
        hostUserId: tableRow.host_user_id,
      },
      {
        partyKind: params.partyKind,
        partySize: params.partySize,
      },
    );
    if (!perm.allowed) {
      return { ok: false as const, error: perm.reason ?? "Not permitted to claim this table." };
    }

    // 3. Ensure one active claim per guest per date
    const existingClaim = await tx.execute<{ id: string }>(
      sql`SELECT c.id
          FROM claims c
          INNER JOIN tables t ON t.id = c.table_id
          WHERE c.guest_user_id = ${params.user.id}
            AND c.status = 'confirmed'
            AND t.date = ${tableRow.date}
          LIMIT 1`,
    );
    if (existingClaim.rows.length > 0) {
      return { ok: false as const, error: "You already have a confirmed seat for this date." };
    }

    // 4. Re-check seats_left >= party_size (never goes below zero)
    const nextSeatsLeft = tableRow.seats_left - params.partySize;
    if (nextSeatsLeft < 0) {
      return { ok: false as const, error: "This table was just filled." };
    }

    // 5. Insert claim
    const [inserted] = await tx
      .insert(claimsTable)
      .values({
        tableId: tableRow.id,
        guestUserId: params.user.id,
        partySize: params.partySize,
        partyKind: params.partyKind,
        guestFirstName: params.guestFirstName || "Guest",
        claimedForGender: params.user.gender!,
        allergyNote: params.allergyNote ?? null,
        status: "confirmed",
        checkInCode: await freeCheckInCode(),
      })
      .returning({ id: claimsTable.id });

    // 6. Decrement seats_left and mark full if 0
    await tx
      .update(tablesTable)
      .set({
        seatsLeft: nextSeatsLeft,
        status: nextSeatsLeft === 0 ? "full" : "open",
      })
      .where(eq(tablesTable.id, tableRow.id));

    return { ok: true as const, claimId: inserted!.id, seatsLeft: nextSeatsLeft };
  });
}

/**
 * Critical Query #3: Confirm meals served by partner masjid in one transaction.
 * Walks that date's pledges for that partner in order of creation (oldest first),
 * adding to seats_served until the confirmed number is used up.
 */
export async function confirmMealsTransactional(params: {
  partnerMasjidId: string;
  mealDate: string;
  mealsServed: number;
  confirmedByUserId: string | null;
  photoUrl?: string | null;
}): Promise<{ confirmationId: string; totalAllocated: number }> {
  return await db.transaction(async (tx) => {
    const [confirmation] = await tx
      .insert(mealConfirmationsTable)
      .values({
        partnerMasjidId: params.partnerMasjidId,
        mealDate: params.mealDate,
        mealsServed: params.mealsServed,
        photoUrl: params.photoUrl ?? null,
        photoApproved: false,
        confirmedByUserId: params.confirmedByUserId,
      })
      .onConflictDoUpdate({
        target: [mealConfirmationsTable.partnerMasjidId, mealConfirmationsTable.mealDate],
        set: {
          mealsServed: params.mealsServed,
          photoUrl: params.photoUrl ?? null,
          confirmedByUserId: params.confirmedByUserId,
          createdAt: new Date(), // the time of the latest confirmation
        },
      })
      .returning({ id: mealConfirmationsTable.id });

    // Fetch pledges for this partner and mealDate ordered oldest-first, verified before unverified
    const datePledges = await tx
      .select()
      .from(pledgesTable)
      .where(
        and(
          eq(pledgesTable.partnerMasjidId, params.partnerMasjidId),
          eq(pledgesTable.mealDate, params.mealDate),
        ),
      )
      .orderBy(asc(pledgesTable.createdAt));

    // Verified pledges first, preserving oldest-first within each group
    // Only paid pledges can be served: a pending checkout, an unseen LaunchGood donation,
    // a failed or an expired payment never holds a seat (Rule 5 / B5).
    const PAID = new Set(["pledged", "partly_served", "served"]);
    const eligible = datePledges.filter((p) => PAID.has(p.status));
    const ordered = [
      ...eligible.filter((p) => p.verified),
      ...eligible.filter((p) => !p.verified),
    ];

    let remaining = Math.max(0, params.mealsServed);
    let totalAllocated = 0;

    for (const pledge of ordered) {
      const allocate = Math.min(pledge.seats, remaining);
      remaining -= allocate;
      totalAllocated += allocate;

      const nextStatus =
        allocate >= pledge.seats ? "served" : allocate > 0 ? "partly_served" : "pledged";

      await tx
        .update(pledgesTable)
        .set({
          seatsServed: allocate,
          status: nextStatus,
        })
        .where(eq(pledgesTable.id, pledge.id));
    }

    return { confirmationId: confirmation!.id, totalAllocated };
  });
}
