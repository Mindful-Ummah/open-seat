import crypto from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db, claimsTable } from "@workspace/db";

/** Letters and digits that can't be misread at a door (no 0/O, 1/I/L, 2/Z, 5/S, 8/B). */
const ALPHABET = "ACDEFGHJKMNPQRTUVWXY34679";

export function newCheckInCode(): string {
  const bytes = crypto.randomBytes(6);
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

/** "K7M-4QX" for display; accepts any spacing or dash when typed back. */
export function formatCheckInCode(code: string): string {
  return `${code.slice(0, 3)}-${code.slice(3)}`;
}

export function normaliseCheckInCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const c = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return c.length === 6 && [...c].every((ch) => ALPHABET.includes(ch)) ? c : null;
}

/** Claims made before seat passes existed get their code the first time the pass is opened. */
export async function ensureCheckInCode(claimId: string, current: string | null): Promise<string> {
  if (current) return current;
  const code = await freeCheckInCode();
  // Only fill an empty code, so two tabs opening the pass at once agree on one code
  await db.update(claimsTable).set({ checkInCode: code }).where(and(eq(claimsTable.id, claimId), isNull(claimsTable.checkInCode)));
  const [r] = await db.select({ code: claimsTable.checkInCode }).from(claimsTable).where(eq(claimsTable.id, claimId)).limit(1);
  return r?.code ?? code;
}

/** A code no other seat has (25^6 ≈ 244 million codes, so a clash is rare; checked anyway). */
export async function freeCheckInCode(): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const code = newCheckInCode();
    const [taken] = await db.select({ id: claimsTable.id }).from(claimsTable).where(eq(claimsTable.checkInCode, code)).limit(1);
    if (!taken) return code;
  }
  throw new Error("Could not create a check-in code.");
}

/** Check-in is open from the day before the table's date to the day after (covers every time zone). */
export function checkInWindowOpen(tableDate: string, now = new Date()): boolean {
  const d = Date.parse(`${tableDate}T12:00:00Z`);
  return Math.abs(now.getTime() - d) <= 36 * 3600 * 1000;
}
