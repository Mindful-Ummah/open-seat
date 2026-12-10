/**
 * Lightweight astronomical sunset (Maghrib) calculation from date and coordinates,
 * plus Haversine distance calculation in kilometres.
 */

export function getTodayDateString(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Calculates approximate local sunset (Maghrib) time using NOAA solar equation.
 * Returns formatted 12-hour string (e.g. "4:43 PM") and fractionUntilMaghrib (0..1).
 */
export function calculateMaghrib(
  dateStr: string,
  lat: number = 43.6532, // Toronto default demo city
  lng: number = -79.3832,
  now: Date = new Date(),
): { maghribTime: string; maghrib24h: string; fractionUntilMaghrib: number } {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y || now.getFullYear(), (m || 1) - 1, d || 1, 12, 0, 0));
  const startOfYear = new Date(Date.UTC(date.getUTCFullYear(), 0, 0));
  const dayOfYear = Math.floor((date.getTime() - startOfYear.getTime()) / (1000 * 60 * 60 * 24));

  const rad = Math.PI / 180;
  const declination = -23.44 * Math.cos(rad * ((360 / 365) * (dayOfYear + 10)));
  const latRad = lat * rad;
  const decRad = declination * rad;

  // Sunset zenith ~90.833 deg
  const cosH =
    (Math.cos(90.833 * rad) - Math.sin(latRad) * Math.sin(decRad)) /
    (Math.cos(latRad) * Math.cos(decRad));

  const clampedCosH = Math.max(-1, Math.min(1, cosH));
  const hourAngleDeg = Math.acos(clampedCosH) / rad;

  // Approximate local solar noon + hour angle (in local time relative to longitude timezone)
  const tzOffsetHours = Math.round(lng / 15);
  const solarNoonLocal = 12 - (lng - tzOffsetHours * 15) / 15;
  const sunsetLocalHours = solarNoonLocal + hourAngleDeg / 15;

  const totalMinutes = Math.round(sunsetLocalHours * 60);
  const hours24 = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;

  const maghrib24h = `${String(hours24).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const maghribTime = `${hours12}:${String(minutes).padStart(2, "0")} ${period}`;

  // Fraction of the day left until maghrib (1.0 at morning, 0.0 at/after maghrib)
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const dawnMinutes = 6 * 60;
  const span = Math.max(60, totalMinutes - dawnMinutes);
  const remaining = Math.max(0, totalMinutes - nowMinutes);
  const fractionUntilMaghrib = Math.min(1, Math.max(0, Number((remaining / span).toFixed(3))));

  return { maghribTime, maghrib24h, fractionUntilMaghrib };
}

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(1));
}

/**
 * Today's calendar date (YYYY-MM-DD) in an IANA time zone, e.g. "Asia/Karachi".
 * Tables are dated in their own local time zone so "tonight" is correct worldwide.
 */
export function getLocalDateString(timeZone: string, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    return getTodayDateString(now);
  }
}

/**
 * NOAA solar position: UTC instant of sunset (Maghrib, zenith 90.833°) for a date at a location.
 */
export function sunsetUtc(dateStr: string, lat: number, lng: number): Date | null {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return null;
  const rad = Math.PI / 180;
  // Julian day at 0h UTC
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  const jdn =
    d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
  const compute = (utcMinutesGuess: number): number | null => {
    const jd = jdn - 0.5 + utcMinutesGuess / 1440;
    const t = (jd - 2451545) / 36525;
    const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
    const mAnom = 357.52911 + t * (35999.05029 - 0.0001537 * t);
    const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
    const c =
      Math.sin(rad * mAnom) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
      Math.sin(rad * 2 * mAnom) * (0.019993 - 0.000101 * t) +
      Math.sin(rad * 3 * mAnom) * 0.000289;
    const trueLong = l0 + c;
    const omega = 125.04 - 1934.136 * t;
    const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(rad * omega);
    const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
    const eps = eps0 + 0.00256 * Math.cos(rad * omega);
    const decl = Math.asin(Math.sin(rad * eps) * Math.sin(rad * lambda)) / rad;
    const yv = Math.tan((rad * eps) / 2) ** 2;
    const l0r = rad * l0;
    const mr = rad * mAnom;
    const eqTime =
      4 / rad *
      (yv * Math.sin(2 * l0r) -
        2 * e * Math.sin(mr) +
        4 * e * yv * Math.sin(mr) * Math.cos(2 * l0r) -
        0.5 * yv * yv * Math.sin(4 * l0r) -
        1.25 * e * e * Math.sin(2 * mr));
    const cosH =
      (Math.cos(rad * 90.833) - Math.sin(rad * lat) * Math.sin(rad * decl)) /
      (Math.cos(rad * lat) * Math.cos(rad * decl));
    if (cosH < -1 || cosH > 1) return null;
    const ha = Math.acos(cosH) / rad;
    return 720 - 4 * (lng - ha) - eqTime;
  };
  let minutes = compute(720 - 4 * lng);
  if (minutes === null) return null;
  minutes = compute(minutes) ?? minutes; // refine once
  return new Date(Date.UTC(y, m - 1, d) + minutes * 60_000);
}

/**
 * Time-zone aware Maghrib for a date, formatted in the location's own clock.
 */
export function calculateMaghribInZone(
  dateStr: string,
  lat: number,
  lng: number,
  timeZone: string,
  now: Date = new Date(),
): { maghribTime: string; maghrib24h: string; fractionUntilMaghrib: number; maghribAt: Date | null } {
  const at = sunsetUtc(dateStr, lat, lng);
  if (!at) {
    const fallback = calculateMaghrib(dateStr, lat, lng, now);
    return { ...fallback, maghribAt: null };
  }
  return maghribFromInstant(at, timeZone, now);
}

/** Formats a known Maghrib instant (e.g. from AlAdhan) in the place's own clock. */
export function maghribFromInstant(
  at: Date,
  timeZone: string,
  now: Date = new Date(),
): { maghribTime: string; maghrib24h: string; fractionUntilMaghrib: number; maghribAt: Date | null } {
  const fmt = (opts: Intl.DateTimeFormatOptions) => {
    try {
      return new Intl.DateTimeFormat("en-US", { timeZone, ...opts }).format(at);
    } catch {
      return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...opts }).format(at);
    }
  };
  const maghribTime = fmt({ hour: "numeric", minute: "2-digit", hour12: true });
  const maghrib24h = fmt({ hour: "2-digit", minute: "2-digit", hour12: false }).replace(/^24/, "00");
  // Fraction of the fasting day left (dawn ≈ sunset − 12h, simple and monotonic)
  const span = 12 * 60 * 60 * 1000;
  const remaining = at.getTime() - now.getTime();
  const fractionUntilMaghrib = Math.min(1, Math.max(0, Number((remaining / span).toFixed(3))));
  return { maghribTime, maghrib24h, fractionUntilMaghrib, maghribAt: at };
}
