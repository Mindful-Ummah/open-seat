import { Router, type IRouter } from "express";
import { and, eq, ilike, inArray, isNotNull } from "drizzle-orm";
import { db, masjidsTable, tablesTable, hostsTable } from "@workspace/db";
import { GeocodePlaceQueryParams, ListDirectoryMasjidsQueryParams, SuggestPlacesQueryParams } from "@workspace/api-zod";
import { DEMO_CITIES } from "../lib/seedWorld";
import { candidateDates, isTonightFor } from "../lib/queries";
import { haversineKm } from "../lib/prayerTime";
import { geocode, listDirectoryMasjids, suggestPlaces, OSM_ATTRIBUTION } from "../integrations/osm";

const router: IRouter = Router();

/**
 * Cities with tables tonight. Starts from the demo city list and adds any other city where a
 * real host or masjid has posted, so the city jump stays truthful as real tables appear.
 */
router.get("/places/cities", async (_req, res, next) => {
  try {
    const rows = await db
      .select({
        date: tablesTable.date,
        seatsLeft: tablesTable.seatsLeft,
        masjidCity: masjidsTable.city,
        masjidCountry: masjidsTable.country,
        masjidTz: masjidsTable.timeZone,
        masjidLat: masjidsTable.latitude,
        masjidLng: masjidsTable.longitude,
        hostMasjidId: hostsTable.masjidId,
      })
      .from(tablesTable)
      .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
      .leftJoin(masjidsTable, eq(masjidsTable.id, tablesTable.masjidId))
      .where(and(eq(tablesTable.status, "open"), inArray(tablesTable.date, candidateDates(undefined)!)));

    const hostMasjidIds = Array.from(new Set(rows.map((r) => r.hostMasjidId).filter((v): v is string => !!v)));
    const vouching = hostMasjidIds.length
      ? await db.select().from(masjidsTable).where(inArray(masjidsTable.id, hostMasjidIds))
      : [];
    const vMap = new Map(vouching.map((m) => [m.id, m]));

    type Agg = { city: string; country: string; lat: number; lng: number; timeZone: string; openSeats: number; tableCount: number; region: string | null; key: string };
    const byCity = new Map<string, Agg>();
    for (const c of DEMO_CITIES) {
      byCity.set(`${c.city}|${c.country}`, { ...c, openSeats: 0, tableCount: 0 });
    }
    // Toronto is the original demo city (seed.ts)
    if (!byCity.has("Toronto|Canada")) {
      byCity.set("Toronto|Canada", { key: "toronto", city: "Toronto", country: "Canada", region: "ON", lat: 43.6532, lng: -79.3832, timeZone: "America/Toronto", openSeats: 0, tableCount: 0 });
    }

    for (const r of rows) {
      const m = r.masjidCity ? { city: r.masjidCity, country: r.masjidCountry!, timeZone: r.masjidTz!, latitude: r.masjidLat, longitude: r.masjidLng } : r.hostMasjidId ? vMap.get(r.hostMasjidId) : undefined;
      if (!m) continue;
      if (!isTonightFor(r.date, undefined, m.timeZone)) continue;
      const k = `${m.city}|${m.country}`;
      let agg = byCity.get(k);
      if (!agg) {
        if (m.latitude == null || m.longitude == null) continue;
        agg = { key: k.toLowerCase().replace(/[^a-z]+/g, "-"), city: m.city, country: m.country, region: null, lat: m.latitude, lng: m.longitude, timeZone: m.timeZone, openSeats: 0, tableCount: 0 };
        byCity.set(k, agg);
      }
      agg.openSeats += r.seatsLeft;
      agg.tableCount += 1;
    }

    res.setHeader("Cache-Control", "private, max-age=60");
    res.json(Array.from(byCity.values()).filter((c) => c.tableCount > 0).sort((a, b) => b.openSeats - a.openSeats));
  } catch (err) {
    next(err);
  }
});

router.get("/places/geocode", async (req, res, next) => {
  try {
    const parsed = GeocodePlaceQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.json({ found: false });
      return;
    }
    const q = parsed.data.q.trim();
    // Demo cities resolve instantly without a network call
    const local = DEMO_CITIES.find((c) => c.city.toLowerCase() === q.toLowerCase() || c.key === q.toLowerCase());
    if (local) {
      res.json({ found: true, label: `${local.city}, ${local.country}`, lat: local.lat, lng: local.lng, source: "open_seat" });
      return;
    }
    const hit = await geocode(q);
    if (!hit) {
      res.json({ found: false });
      return;
    }
    res.json({ found: true, label: hit.label, lat: hit.lat, lng: hit.lng, source: "openstreetmap_nominatim" });
  } catch (err) {
    next(err);
  }
});

/** How far from the vouching masjid a host's public area may be. */
export const HOST_AREA_MAX_KM = 60;

router.get("/places/suggest", async (req, res, next) => {
  try {
    const parsed = SuggestPlacesQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.json([]);
      return;
    }
    const { q, lat, lng, forHost } = parsed.data;
    let near = lat != null && lng != null ? { lat, lng } : null;
    let hostMasjid: { lat: number; lng: number } | null = null;
    if (forHost && req.currentUser?.activeHostId) {
      const [row] = await db
        .select({ lat: masjidsTable.latitude, lng: masjidsTable.longitude })
        .from(hostsTable)
        .innerJoin(masjidsTable, eq(hostsTable.masjidId, masjidsTable.id))
        .where(eq(hostsTable.id, req.currentUser.activeHostId))
        .limit(1);
      if (row?.lat != null && row.lng != null) {
        hostMasjid = { lat: row.lat, lng: row.lng };
        near = hostMasjid;
      }
    }
    // Demo cities answer instantly and come first
    const ql = q.trim().toLowerCase();
    const local = DEMO_CITIES.filter((c) => c.city.toLowerCase().startsWith(ql))
      .slice(0, 3)
      .map((c) => ({ name: c.city, context: c.country, kind: "city" as const, lat: c.lat, lng: c.lng }));
    // Areas already on Open Seat (hosts' public neighbourhoods and masjid cities) answer instantly.
    // Coordinates are rounded to ~1 km, the same blur the public map uses.
    const known = await db
      .selectDistinct({ name: hostsTable.neighbourhood, city: masjidsTable.city, country: masjidsTable.country, lat: masjidsTable.latitude, lng: masjidsTable.longitude, hLat: hostsTable.latitude, hLng: hostsTable.longitude })
      .from(hostsTable)
      .innerJoin(masjidsTable, eq(hostsTable.masjidId, masjidsTable.id))
      .where(and(eq(hostsTable.status, "active"), ilike(hostsTable.neighbourhood, `%${ql.replace(/[%_]/g, "")}%`)))
      .limit(40);
    const seenArea = new Set<string>();
    const areas = known
      .filter((k) => k.name && (k.hLat ?? k.lat) != null)
      .map((k) => ({ name: k.name, context: `${k.city}, ${k.country}`, kind: "area" as const, lat: Number((k.hLat ?? k.lat)!.toFixed(2)), lng: Number((k.hLng ?? k.lng)!.toFixed(2)) }))
      .filter((a) => (seenArea.has(`${a.name}|${a.context}`) ? false : (seenArea.add(`${a.name}|${a.context}`), true)))
      .sort((a, b) => Number(b.name.toLowerCase().startsWith(ql)) - Number(a.name.toLowerCase().startsWith(ql)));
    // OpenStreetMap suggestions add everything else, but never hold the answer up for long.
    const remote: Awaited<ReturnType<typeof suggestPlaces>> = await Promise.race([
      suggestPlaces(q, near),
      new Promise<Awaited<ReturnType<typeof suggestPlaces>>>((resolve) => setTimeout(() => resolve([]), 2500)),
    ]);
    const key = (p: { name: string; context: string }) => `${p.name}|${p.context.split(",")[0]}`.toLowerCase();
    const first = [...(hostMasjid ? [] : local), ...areas];
    const taken = new Set(first.map(key));
    let list = [...first, ...remote.filter((r) => !taken.has(key(r)) && !local.some((l) => l.name === r.name && r.kind === "city"))];
    if (hostMasjid) list = list.filter((p) => haversineKm(hostMasjid!.lat, hostMasjid!.lng, p.lat, p.lng) <= HOST_AREA_MAX_KM);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.json(list.slice(0, 6));
  } catch (err) {
    next(err);
  }
});

router.get("/places/masjid-directory", async (req, res, next) => {
  try {
    const parsed = ListDirectoryMasjidsQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "south, west, north and east are required." });
      return;
    }
    const result = await listDirectoryMasjids(parsed.data);

    // Flag directory entries that are already on Open Seat (within ~150 m of one of our masjids)
    let ours: { lat: number; lng: number }[] = [];
    if (result.masjids.length) {
      const rows = await db
        .select({ lat: masjidsTable.latitude, lng: masjidsTable.longitude })
        .from(masjidsTable)
        .where(and(isNotNull(masjidsTable.latitude), isNotNull(masjidsTable.longitude)));
      ours = rows.map((r) => ({ lat: r.lat!, lng: r.lng! }));
    }
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.json({
      live: result.live,
      tooWide: result.tooWide,
      attribution: OSM_ATTRIBUTION,
      masjids: result.masjids.map((m) => ({
        ...m,
        onOpenSeat: ours.some((o) => haversineKm(o.lat, o.lng, m.lat, m.lng) <= 0.15),
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
