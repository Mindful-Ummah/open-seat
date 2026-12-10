/**
 * Maghrib from the AlAdhan prayer-times API (https://aladhan.com/prayer-times-api): free, no key.
 * Without a method, AlAdhan picks the authority nearest the location (ISNA in North America, MWL,
 * Umm al-Qura, …), so the time matches what local masjids announce.
 *
 * Coordinates are rounded to 0.1° (about 10 km) before they leave the server: enough for a prayer
 * time, and the cache key. One lookup per place per day; if AlAdhan is slow or down the caller
 * falls back to the server's own sunset calculation.
 */
const BASE = "https://api.aladhan.com/v1";
const TIMEOUT_MS = 3500;
const TTL_MS = 12 * 60 * 60 * 1000;
const FAIL_PAUSE_MS = 2 * 60 * 1000;

const cache = new Map<string, { at: number; value: Date | null }>();
let pausedUntil = 0;

/** The Maghrib instant for a date (YYYY-MM-DD, the place's local date) at a place, or null. */
export async function maghribFromAladhan(dateStr: string, lat: number, lng: number, timeZone: string): Promise<Date | null> {
  const [y, m, d] = dateStr.split("-");
  if (!y || !m || !d) return null;
  const rLat = Math.round(lat * 10) / 10;
  const rLng = Math.round(lng * 10) / 10;
  const key = `${dateStr}|${rLat}|${rLng}|${timeZone}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  if (Date.now() < pausedUntil) return null;

  const url =
    `${BASE}/timings/${d}-${m}-${y}?latitude=${rLat}&longitude=${rLng}` +
    `&timezonestring=${encodeURIComponent(timeZone)}&iso8601=true`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`AlAdhan ${res.status}`);
    const body = (await res.json()) as { data?: { timings?: { Maghrib?: string } } };
    const iso = body.data?.timings?.Maghrib;
    const at = iso ? new Date(iso) : null;
    const value = at && !Number.isNaN(at.getTime()) ? at : null;
    cache.set(key, { at: Date.now(), value });
    if (cache.size > 5000) cache.clear();
    return value;
  } catch {
    pausedUntil = Date.now() + FAIL_PAUSE_MS;
    return null;
  }
}
