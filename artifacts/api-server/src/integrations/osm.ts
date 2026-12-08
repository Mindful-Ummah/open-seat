import { eq } from "drizzle-orm";
import { db, lookupCacheTable } from "@workspace/db";
import { logger } from "../lib/logger";

/**
 * Free, key-less public data from OpenStreetMap:
 *  - Overpass API: places of worship tagged religion=muslim (the masjid directory layer on the map)
 *  - Nominatim: turning a typed city / neighbourhood / postcode into coordinates
 *
 * Both services ask for a descriptive User-Agent, light traffic and caching. Results are cached in
 * PostgreSQL (directory tiles 7 days, geocoding 30 days) and requests are de-duplicated in memory.
 * Data © OpenStreetMap contributors, ODbL — the attribution is shown on the map.
 */

const USER_AGENT = "OpenSeat/1.0 (BuildGood hackathon demo; iftar seat finder)";
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const DIRECTORY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const GEOCODE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TILE_DEG = 0.25; // ~25 km tiles, so nearby viewports share one cached request

export const OSM_ATTRIBUTION = "Masjid directory © OpenStreetMap contributors (ODbL)";

export interface DirectoryMasjid {
  id: string;
  name: string;
  lat: number;
  lng: number;
  address: string | null;
  website: string | null;
  source: "osm";
  osmUrl: string;
}

async function readCache<T>(key: string, ttlMs: number): Promise<T | null> {
  const [row] = await db.select().from(lookupCacheTable).where(eq(lookupCacheTable.key, key)).limit(1);
  if (!row) return null;
  if (Date.now() - row.fetchedAt.getTime() > ttlMs) return null;
  return row.value as T;
}

async function writeCache(key: string, value: unknown): Promise<void> {
  await db
    .insert(lookupCacheTable)
    .values({ key, value, fetchedAt: new Date() })
    .onConflictDoUpdate({ target: lookupCacheTable.key, set: { value, fetchedAt: new Date() } });
}

let lastNominatimAt = 0;

const inflight = new Map<string, Promise<unknown>>();
function once<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const p = fn().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

function toDirectoryMasjid(el: OverpassElement): DirectoryMasjid | null {
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (lat === undefined || lng === undefined) return null;
  const t = el.tags ?? {};
  const name = t["name:en"] || t["name"] || t["official_name"] || "Masjid (unnamed on OpenStreetMap)";
  const street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
  const address = [street, t["addr:city"]].filter(Boolean).join(", ") || null;
  return {
    id: `${el.type}/${el.id}`,
    name,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    address,
    website: t["website"] || t["contact:website"] || null,
    source: "osm",
    osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
  };
}

async function fetchTile(tileLat: number, tileLng: number): Promise<DirectoryMasjid[]> {
  const key = `osm:masjids:${tileLat.toFixed(2)}:${tileLng.toFixed(2)}`;
  const cached = await readCache<DirectoryMasjid[]>(key, DIRECTORY_TTL_MS);
  if (cached) return cached;

  return once(key, async () => {
    const s = tileLat;
    const w = tileLng;
    const n = tileLat + TILE_DEG;
    const e = tileLng + TILE_DEG;
    const query = `[out:json][timeout:20];
(
  nwr["amenity"="place_of_worship"]["religion"="muslim"](${s},${w},${n},${e});
);
out center tags 400;`;

    let lastErr: unknown = null;
    for (const endpoint of OVERPASS_ENDPOINTS) {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": USER_AGENT },
          body: new URLSearchParams({ data: query }).toString(),
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) throw new Error(`Overpass ${res.status}`);
        const json = (await res.json()) as { elements?: OverpassElement[]; remark?: string };
        if (!Array.isArray(json.elements)) throw new Error(`Overpass returned no elements ${json.remark ?? ""}`);
        const list = (json.elements ?? []).map(toDirectoryMasjid).filter((m): m is DirectoryMasjid => m !== null);
        await writeCache(key, list);
        return list;
      } catch (err) {
        lastErr = err;
      }
    }
    // Stale cache is better than nothing when Overpass is busy
    const [stale] = await db.select().from(lookupCacheTable).where(eq(lookupCacheTable.key, key)).limit(1);
    if (stale) return stale.value as DirectoryMasjid[];
    logger.warn({ err: String(lastErr) }, "Overpass directory lookup failed");
    throw lastErr instanceof Error ? lastErr : new Error("Overpass unavailable");
  });
}

interface NominatimPlace {
  osm_type: string;
  osm_id: number;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  category: string;
  type: string;
  extratags?: Record<string, string> | null;
}

async function nominatimThrottle() {
  const wait = Math.max(0, lastNominatimAt + 1100 - Date.now());
  if (wait) await new Promise((r) => setTimeout(r, wait));
  lastNominatimAt = Date.now();
}

/**
 * Fallback when every public Overpass server is busy: Nominatim name searches bounded to the
 * viewport, keeping only places OpenStreetMap tags as Muslim places of worship. Sparser than
 * Overpass, but real and free.
 */
async function nominatimDirectory(bbox: { south: number; west: number; north: number; east: number }): Promise<DirectoryMasjid[]> {
  const r = (n: number) => n.toFixed(2);
  const key = `nominatim:masjids:${r(bbox.south)}:${r(bbox.west)}:${r(bbox.north)}:${r(bbox.east)}`;
  const cached = await readCache<DirectoryMasjid[]>(key, DIRECTORY_TTL_MS);
  if (cached) return cached;
  return once(key, async () => {
    const out = new Map<string, DirectoryMasjid>();
    for (const term of ["mosque", "masjid", "islamic center", "islamic centre"]) {
      await nominatimThrottle();
      try {
        const url = `${NOMINATIM}?${new URLSearchParams({
          q: term,
          viewbox: `${bbox.west},${bbox.north},${bbox.east},${bbox.south}`,
          bounded: "1",
          format: "jsonv2",
          limit: "40",
          extratags: "1",
        })}`;
        const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, "Accept-Language": "en" }, signal: AbortSignal.timeout(10_000) });
        if (!res.ok) continue;
        for (const p of (await res.json()) as NominatimPlace[]) {
          const muslim = p.extratags?.["religion"] === "muslim";
          if (!muslim || p.category !== "amenity") continue;
          const type = p.osm_type === "N" || p.osm_type === "node" ? "node" : p.osm_type === "W" || p.osm_type === "way" ? "way" : "relation";
          const id = `${type}/${p.osm_id}`;
          out.set(id, {
            id,
            name: p.name || p.display_name.split(",")[0] || "Masjid",
            lat: Number(Number(p.lat).toFixed(6)),
            lng: Number(Number(p.lon).toFixed(6)),
            address: p.display_name.split(",").slice(1, 3).join(",").trim() || null,
            website: p.extratags?.["website"] ?? null,
            source: "osm",
            osmUrl: `https://www.openstreetmap.org/${id}`,
          });
        }
      } catch {
        /* try next term */
      }
    }
    const list = Array.from(out.values());
    if (list.length) await writeCache(key, list);
    return list;
  });
}

/**
 * Masjids inside a viewport. Refuses very wide viewports (the map only asks when zoomed in to a city)
 * so one request never fans out into hundreds of Overpass calls.
 */
export async function listDirectoryMasjids(bbox: {
  south: number;
  west: number;
  north: number;
  east: number;
}): Promise<{ live: boolean; tooWide: boolean; masjids: DirectoryMasjid[] }> {
  const { south, west, north, east } = bbox;
  if (north - south > 0.6 || east - west > 0.9) {
    return { live: true, tooWide: true, masjids: [] };
  }
  const tiles: [number, number][] = [];
  for (let la = Math.floor(south / TILE_DEG) * TILE_DEG; la < north; la += TILE_DEG) {
    for (let lo = Math.floor(west / TILE_DEG) * TILE_DEG; lo < east; lo += TILE_DEG) {
      tiles.push([Number(la.toFixed(4)), Number(lo.toFixed(4))]);
    }
  }
  try {
    const results = await Promise.all(tiles.slice(0, 9).map(([la, lo]) => fetchTile(la, lo)));
    const seen = new Set<string>();
    const masjids = results
      .flat()
      .filter((m) => m.lat >= south && m.lat <= north && m.lng >= west && m.lng <= east)
      .filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)))
      .slice(0, 400);
    return { live: true, tooWide: false, masjids };
  } catch {
    try {
      const masjids = await nominatimDirectory(bbox);
      return { live: masjids.length > 0, tooWide: false, masjids };
    } catch {
      return { live: false, tooWide: false, masjids: [] };
    }
  }
}

export async function geocode(q: string): Promise<{ label: string; lat: number; lng: number } | null> {
  const query = q.trim().replace(/\s+/g, " ").slice(0, 120);
  if (query.length < 2) return null;
  const key = `nominatim:${query.toLowerCase()}`;
  const cached = await readCache<{ label: string; lat: number; lng: number } | { none: true }>(key, GEOCODE_TTL_MS);
  if (cached) return "none" in cached ? null : cached;

  return once(key, async () => {
    // Nominatim policy: at most one request per second
    await nominatimThrottle();
    try {
      const url = `${NOMINATIM}?${new URLSearchParams({ q: query, format: "jsonv2", limit: "1", addressdetails: "0" })}`;
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, "Accept-Language": "en" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return null;
      const arr = (await res.json()) as { lat: string; lon: string; display_name: string }[];
      const hit = arr[0];
      if (!hit) {
        await writeCache(key, { none: true });
        return null;
      }
      const value = {
        label: hit.display_name.split(",").slice(0, 3).join(",").trim(),
        lat: Number(Number(hit.lat).toFixed(5)),
        lng: Number(Number(hit.lon).toFixed(5)),
      };
      await writeCache(key, value);
      return value;
    } catch {
      return null;
    }
  });
}

// --- Place suggestions while typing (Photon, by Komoot: OpenStreetMap data, built for search-as-you-type) ---
// Nominatim's public service does not allow autocomplete, so suggestions use Photon instead.
const PHOTON = "https://photon.komoot.io/api/";
const SUGGEST_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export interface PlaceSuggestion {
  /** The area's own name, e.g. "Scarborough". */
  name: string;
  /** Where it is, e.g. "Toronto, Ontario, Canada". */
  context: string;
  kind: "area" | "city";
  lat: number;
  lng: number;
}

/**
 * Areas and cities matching what was typed: never streets or buildings. Coordinates are the
 * area's centre, rounded to ~100 m. `near` only ranks nearby places first.
 */
export async function suggestPlaces(q: string, near?: { lat: number; lng: number } | null): Promise<PlaceSuggestion[]> {
  const query = q.trim().replace(/\s+/g, " ").slice(0, 80);
  if (query.length < 2) return [];
  const bias = near ? `${near.lat.toFixed(1)},${near.lng.toFixed(1)}` : "";
  const key = `photon:${query.toLowerCase()}:${bias}`;
  const cached = await readCache<PlaceSuggestion[]>(key, SUGGEST_TTL_MS);
  if (cached) return cached;

  return once(key, async () => {
    try {
      const params = new URLSearchParams({ q: query, limit: "8", lang: "en" });
      for (const layer of ["district", "locality", "city"]) params.append("layer", layer);
      if (near) {
        params.set("lat", near.lat.toFixed(2));
        params.set("lon", near.lng.toFixed(2));
      }
      const res = await fetch(`${PHOTON}?${params}`, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return [];
      const json = (await res.json()) as {
        features?: { geometry?: { coordinates?: [number, number] }; properties?: Record<string, string | undefined> }[];
      };
      const seen = new Set<string>();
      const list: PlaceSuggestion[] = [];
      for (const f of json.features ?? []) {
        const p = f.properties ?? {};
        const c = f.geometry?.coordinates;
        if (!p["name"] || !c) continue;
        const kind = p["type"] === "city" ? "city" : "area";
        const context = [kind === "area" ? p["city"] : undefined, p["state"], p["country"]].filter((x) => x && x !== p["name"]).join(", ");
        const id = `${p["name"]}|${context}`.toLowerCase();
        if (seen.has(id)) continue;
        seen.add(id);
        list.push({ name: p["name"], context, kind, lat: Number(c[1].toFixed(3)), lng: Number(c[0].toFixed(3)) });
        if (list.length === 6) break;
      }
      await writeCache(key, list);
      return list;
    } catch {
      return [];
    }
  });
}
