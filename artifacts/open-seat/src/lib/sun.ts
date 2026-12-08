/**
 * Sun geometry for the Maghrib Wave: where the day/night line is right now, and when the sun
 * next sets over a city. Same NOAA formulas as the server (api-server/src/lib/prayerTime.ts),
 * so the times shown on the map agree with each table's iftar time to within a minute.
 */

const RAD = Math.PI / 180;
const DAY = 86_400_000;

function solar(ms: number) {
  const jd = ms / DAY + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const mAnom = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c =
    Math.sin(RAD * mAnom) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(RAD * 2 * mAnom) * (0.019993 - 0.000101 * t) +
    Math.sin(RAD * 3 * mAnom) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const lambda = l0 + c - 0.00569 - 0.00478 * Math.sin(RAD * omega);
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(RAD * omega);
  const decl = Math.asin(Math.sin(RAD * eps) * Math.sin(RAD * lambda)) / RAD;
  const y = Math.tan((RAD * eps) / 2) ** 2;
  const l0r = RAD * l0;
  const mr = RAD * mAnom;
  const eqTime =
    (4 / RAD) *
    (y * Math.sin(2 * l0r) - 2 * e * Math.sin(mr) + 4 * e * y * Math.sin(mr) * Math.cos(2 * l0r) - 0.5 * y * y * Math.sin(4 * l0r) - 1.25 * e * e * Math.sin(2 * mr));
  return { decl, eqTime };
}

const wrap180 = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;

/** The point on Earth where the sun is directly overhead. */
export function subsolarPoint(ms: number): { lat: number; lng: number } {
  const { decl, eqTime } = solar(ms);
  const d = new Date(ms);
  const utcMinutes = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
  return { lat: decl, lng: wrap180(-(utcMinutes + eqTime - 720) / 4) };
}

/** Latitude of the day/night line at a longitude (sun on the horizon). */
function terminatorLat(lng: number, sun: { lat: number; lng: number }): number {
  const decl = Math.abs(sun.lat) < 0.05 ? (sun.lat < 0 ? -0.05 : 0.05) : sun.lat; // avoid tan(0) at the equinox
  const lat = Math.atan(-Math.cos(RAD * (lng - sun.lng)) / Math.tan(RAD * decl)) / RAD;
  return Math.max(-85, Math.min(85, lat));
}

type Position = [number, number];

export interface WaveGeometry {
  /** Polygon over the half of the planet where the sun is down. */
  night: { type: 'Feature'; properties: Record<string, never>; geometry: { type: 'Polygon'; coordinates: Position[][] } };
  /** The half of the day/night line where the sun is setting: maghrib, right now. */
  maghribLine: { type: 'Feature'; properties: Record<string, never>; geometry: { type: 'LineString'; coordinates: Position[] } };
  sun: { lat: number; lng: number };
  /** Longitude where the maghrib line crosses the equator (a good place to point the camera). */
  maghribLng: number;
}

export function waveGeometry(ms: number): WaveGeometry {
  const sun = subsolarPoint(ms);
  const ring: Position[] = [];
  for (let lng = -180; lng <= 180; lng += 2) ring.push([lng, terminatorLat(lng, sun)]);
  // Close the polygon through whichever pole is in darkness.
  const darkPole = sun.lat > 0 ? -85 : 85;
  ring.push([180, darkPole], [-180, darkPole], ring[0]!);

  // Sunset is the edge east of the sun (local solar time ≈ 18:00): hour angle 0°…180°.
  const line: Position[] = [];
  for (let h = 2; h <= 178; h += 2) {
    const lng = sun.lng + h; // may run past 180; the map wraps it
    line.push([lng, terminatorLat(lng, sun)]);
  }
  return {
    night: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } },
    maghribLine: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } },
    sun,
    maghribLng: wrap180(sun.lng + 90),
  };
}

/** Sunset (maghrib) for the UTC calendar day containing `dayMs`, at a place. Null in polar day/night. */
function sunsetOnUtcDay(dayMs: number, lat: number, lng: number): number | null {
  const day0 = Math.floor(dayMs / DAY) * DAY;
  const compute = (minutes: number): number | null => {
    const { decl, eqTime } = solar(day0 + minutes * 60_000);
    const cosH = (Math.cos(RAD * 90.833) - Math.sin(RAD * lat) * Math.sin(RAD * decl)) / (Math.cos(RAD * lat) * Math.cos(RAD * decl));
    if (cosH < -1 || cosH > 1) return null;
    const ha = Math.acos(cosH) / RAD;
    return 720 - 4 * (lng - ha) - eqTime;
  };
  let minutes = compute(720 - 4 * lng);
  if (minutes === null) return null;
  minutes = compute(minutes) ?? minutes;
  return day0 + minutes * 60_000;
}

export interface MaghribTimes {
  /** Most recent sunset at or before `now` (ms), if any. */
  last: number | null;
  /** Next sunset after `now` (ms), if any. */
  next: number | null;
}

export function maghribAround(now: number, lat: number, lng: number): MaghribTimes {
  let last: number | null = null;
  let next: number | null = null;
  for (let d = -2; d <= 2; d++) {
    const s = sunsetOnUtcDay(now + d * DAY, lat, lng);
    if (s === null) continue;
    if (s <= now && (last === null || s > last)) last = s;
    if (s > now && (next === null || s < next)) next = s;
  }
  return { last, next };
}

export type MaghribPhase = 'iftar' | 'soon' | 'later';

/** Iftar is "now" for the 75 minutes after sunset; "soon" for the 90 minutes before. */
export function phaseOf(now: number, t: MaghribTimes): MaghribPhase {
  if (t.last !== null && now - t.last <= 75 * 60_000) return 'iftar';
  if (t.next !== null && t.next - now <= 90 * 60_000) return 'soon';
  return 'later';
}

export function formatCountdown(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 1) return 'now';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

export function formatLocalTime(ms: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
  } catch {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(ms)) + ' UTC';
  }
}

/**
 * Great-circle path between two places, as map coordinates. Longitudes continue on from `from`
 * (they may run past ±180) so a path over the Pacific doesn't jump across the whole map.
 */
export function greatCircle(from: { lat: number; lng: number }, to: { lat: number; lng: number }, startLng = from.lng): [number, number][] {
  const p1 = [RAD * from.lat, RAD * from.lng] as const;
  const p2 = [RAD * to.lat, RAD * to.lng] as const;
  const d = 2 * Math.asin(Math.sqrt(Math.sin((p2[0] - p1[0]) / 2) ** 2 + Math.cos(p1[0]) * Math.cos(p2[0]) * Math.sin((p2[1] - p1[1]) / 2) ** 2));
  const steps = Math.max(2, Math.ceil((d / RAD) / 3)); // a point every ~3°
  const out: [number, number][] = [];
  let prev = startLng;
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    let lat: number, lng: number;
    if (d < 1e-6) {
      lat = from.lat; lng = from.lng;
    } else {
      const a = Math.sin((1 - f) * d) / Math.sin(d);
      const b = Math.sin(f * d) / Math.sin(d);
      const x = a * Math.cos(p1[0]) * Math.cos(p1[1]) + b * Math.cos(p2[0]) * Math.cos(p2[1]);
      const y = a * Math.cos(p1[0]) * Math.sin(p1[1]) + b * Math.cos(p2[0]) * Math.sin(p2[1]);
      const z = a * Math.sin(p1[0]) + b * Math.sin(p2[0]);
      lat = Math.atan2(z, Math.sqrt(x * x + y * y)) / RAD;
      lng = Math.atan2(y, x) / RAD;
    }
    while (lng - prev > 180) lng -= 360;
    while (lng - prev < -180) lng += 360;
    prev = lng;
    out.push([lng, lat]);
  }
  return out;
}

/** One continuous path through places in order (used for the sunset thread). */
export function chainPath(places: { lat: number; lng: number }[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < places.length - 1; i++) {
    const seg = greatCircle(places[i]!, places[i + 1]!, out.length ? out[out.length - 1]![0] : places[i]!.lng);
    out.push(...(out.length ? seg.slice(1) : seg));
  }
  return out;
}
