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
