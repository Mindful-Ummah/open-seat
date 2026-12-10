const FALLBACK_SITE_URL = "https://open-seat.replit.app";

/** The Open Seat website (same host as the API), for pages the app opens in the browser and for seat-pass links. */
export function siteBase(): string {
  const explicit = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const domain = process.env.EXPO_PUBLIC_DOMAIN?.trim();
  if (domain) return `https://${domain}`;
  return FALLBACK_SITE_URL;
}

export function siteUrl(path: string): string {
  return `${siteBase()}${path.startsWith("/") ? path : `/${path}`}`;
}

/** The link a seat pass QR holds, the same as on the website: /check-in/EAVFXN. */
export function checkInUrl(code: string): string {
  return siteUrl(`/check-in/${code.replace(/[^A-Za-z0-9]/g, "").toUpperCase()}`);
}

const CODE_ALPHABET = /^[ACDEFGHJKMNPQRTUVWXY34679]{6}$/;

/** Reads a check-in code from a scanned QR (a /check-in/ link or the bare code), or null. */
export function codeFromScan(data: string): string | null {
  const fromLink = data.match(/\/check-in\/([A-Za-z0-9-]{6,8})/);
  const raw = (fromLink ? fromLink[1] : data).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return CODE_ALPHABET.test(raw) ? raw : null;
}
