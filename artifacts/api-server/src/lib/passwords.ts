import crypto from "node:crypto";

/**
 * Password hashing with Node's built-in scrypt (no extra dependency).
 * Stored as "scrypt$N$r$p$salt$hash" (salt and hash base64) so the cost can be raised later.
 */
const N = 16384;
const R = 8;
const P = 1;
const KEY_LEN = 64;

function scrypt(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password.normalize("NFKC"), salt, KEY_LEN, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, N, R, P);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, saltB64, hashB64] = stored.split("$");
  if (scheme !== "scrypt" || !n || !r || !p || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const key = await scrypt(password, Buffer.from(saltB64, "base64"), Number(n), Number(r), Number(p));
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

/** A fixed hash to compare against when the email is unknown, so a miss takes as long as a wrong password. */
let decoyHash: Promise<string> | null = null;
export function decoyPasswordHash(): Promise<string> {
  decoyHash ??= hashPassword(crypto.randomBytes(18).toString("base64"));
  return decoyHash;
}

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;

/**
 * Failed sign-ins: at most 10 per email and 30 per IP address in 15 minutes.
 * In memory, so it resets on restart; enough to stop guessing at a hackathon scale.
 */
const WINDOW_MS = 15 * 60 * 1000;
const failures = new Map<string, number[]>();

function recent(key: string, now: number): number[] {
  const list = (failures.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length) failures.set(key, list);
  else failures.delete(key);
  return list;
}

export function isSignInLocked(email: string, ip: string): boolean {
  const now = Date.now();
  return recent(`e:${email}`, now).length >= 10 || recent(`i:${ip}`, now).length >= 30;
}

export function recordSignInFailure(email: string, ip: string): void {
  const now = Date.now();
  for (const key of [`e:${email}`, `i:${ip}`]) failures.set(key, [...recent(key, now), now]);
  if (failures.size > 10_000) failures.clear();
}

export function clearSignInFailures(email: string): void {
  failures.delete(`e:${email}`);
}
