/** Country names as masjids store them ("Canada") to ISO 3166-1 alpha-2 codes ("CA"). */
let regionCodes: Map<string, string> | null = null;
/** "Canada" → "CA", using the runtime's own region names. */
export function countryCode(name: string): string | null {
  if (/^[A-Za-z]{2}$/.test(name.trim())) return name.trim().toUpperCase();
  if (!regionCodes) {
    regionCodes = new Map();
    const dn = new Intl.DisplayNames(["en"], { type: "region" });
    const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (const a of A) for (const b of A) {
      const code = a + b;
      try {
        const n = dn.of(code);
        if (n && n !== code && !regionCodes.has(n.toLowerCase())) regionCodes.set(n.toLowerCase(), code); // first wins: GB, not the reserved UK
      } catch {
        /* not a region */
      }
    }
    for (const [alias, code] of [["usa", "US"], ["united states of america", "US"], ["uk", "GB"], ["england", "GB"], ["uae", "AE"]] as const) regionCodes.set(alias, code);
  }
  return regionCodes.get(name.trim().toLowerCase()) ?? null;
}
