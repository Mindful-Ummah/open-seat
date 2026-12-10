import {
  CompleteOnboardingBody,
  DemoLoginBody,
  ExchangeMobileAuthorizationCodeBody,
  ExchangeMobileAuthorizationCodeResponse,
  GetCurrentAuthUserResponse,
  LogoutMobileSessionResponse,
} from "@workspace/api-zod";
import { claimsTable, db, tablesTable, userPasswordsTable, usersTable } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import * as oidc from "openid-client";
import {
  clearSession,
  createSession,
  deleteSession,
  getOidcConfig,
  getSessionId,
  ISSUER_URL,
  SESSION_COOKIE,
  SESSION_TTL,
  type SessionData,
} from "../lib/auth";
import { loadCurrentUser, serializeUser } from "../lib/authMiddleware";
import { DEMO_USERS, seedDemoData } from "../lib/seed";
import {
  clearSignInFailures,
  decoyPasswordHash,
  hashPassword,
  isSignInLocked,
  PASSWORD_MAX,
  PASSWORD_MIN,
  recordSignInFailure,
  verifyPassword,
} from "../lib/passwords";

const OIDC_COOKIE_TTL = 10 * 60 * 1000;

const router: IRouter = Router();

function getOrigin(req: Request): string {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host =
    req.headers["x-forwarded-host"] || req.headers["host"] || "localhost";
  return `${proto}://${host}`;
}

function setSessionCookie(res: Response, sid: string) {
  res.cookie(SESSION_COOKIE, sid, {
    httpOnly: true,
    secure: process.env["NODE_ENV"] === "production" || true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL,
  });
}

function setOidcCookie(res: Response, name: string, value: string) {
  res.cookie(name, value, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: OIDC_COOKIE_TTL,
  });
}

function getSafeReturnTo(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//")
  ) {
    return "/";
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getErrorStatus(
  value: Record<string, unknown>,
): number | string | undefined {
  if (typeof value.status === "number" || typeof value.status === "string") {
    return value.status;
  }
  if (
    typeof value.statusCode === "number" ||
    typeof value.statusCode === "string"
  ) {
    return value.statusCode;
  }
  return undefined;
}

function getSafeErrorMetadata(error: unknown) {
  if (!isRecord(error)) {
    return { errorName: typeof error };
  }

  const errorStatus = getErrorStatus(error);
  const causeStatus = isRecord(error.cause)
    ? getErrorStatus(error.cause)
    : undefined;

  return {
    errorName: error instanceof Error ? error.name : "Error",
    errorStatus: errorStatus ?? causeStatus,
  };
}

/**
 * Upsert an Open Seat user from Replit Auth OIDC claims.
 * Note: Rule #1 (no faces/avatars) — we never store or surface profile photos.
 */
async function upsertUser(claims: Record<string, unknown>) {
  const sub = String(claims["sub"]);
  const rawEmail = typeof claims["email"] === "string" ? claims["email"].trim().toLowerCase() : null;
  const email = rawEmail || `${sub}@users.openseat.app`;
  const firstName =
    typeof claims["first_name"] === "string" && claims["first_name"].trim()
      ? claims["first_name"].trim()
      : "";
  const lastName =
    typeof claims["last_name"] === "string" && claims["last_name"].trim()
      ? claims["last_name"].trim()
      : null;

  // 1. Match by replit_sub first
  const [bySub] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.replitSub, sub))
    .limit(1);

  if (bySub) {
    const [updated] = await db
      .update(usersTable)
      .set({
        email: rawEmail ?? bySub.email,
        firstName: bySub.firstName || firstName,
        lastName: lastName ?? bySub.lastName,
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, bySub.id))
      .returning();
    return updated!;
  }

  // 2. Match by email if user already exists (e.g. seeded or invited)
  const [byEmail] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, email))
    .limit(1);

  if (byEmail) {
    const [updated] = await db
      .update(usersTable)
      .set({
        replitSub: sub,
        firstName: byEmail.firstName || firstName,
        lastName: lastName ?? byEmail.lastName,
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, byEmail.id))
      .returning();
    return updated!;
  }

  // 3. Create new Open Seat user (gender & isAdult collected in onboarding)
  const [created] = await db
    .insert(usersTable)
    .values({
      replitSub: sub,
      email,
      firstName,
      lastName,
      gender: null,
      isAdult: false,
      isAdmin: false,
      blocked: false,
    })
    .returning();
  return created!;
}

/** Phone sign-ins: their OIDC state starts with this, and /callback sends them back to the app. */
const MOBILE_STATE_PREFIX = "mobile.";
const MOBILE_RETURN_URL = "open-seat-mobile://auth";

// Replit Auth standard endpoints
router.get("/auth/user", (req: Request, res: Response) => {
  res.json(
    GetCurrentAuthUserResponse.parse({
      user: req.isAuthenticated() ? req.user : null,
    }),
  );
});

router.get("/login", async (req: Request, res: Response) => {
  const config = await getOidcConfig();
  const callbackUrl = `${getOrigin(req)}/api/callback`;

  const returnTo = getSafeReturnTo(req.query["returnTo"]);

  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const codeVerifier = oidc.randomPKCECodeVerifier();
  const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);

  const redirectTo = oidc.buildAuthorizationUrl(config, {
    redirect_uri: callbackUrl,
    scope: "openid email profile offline_access",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    prompt: "login consent",
    state,
    nonce,
  });

  setOidcCookie(res, "code_verifier", codeVerifier);
  setOidcCookie(res, "nonce", nonce);
  setOidcCookie(res, "state", state);
  setOidcCookie(res, "return_to", returnTo);

  res.redirect(redirectTo.href);
});

// Query params are not validated because the OIDC provider may include
// parameters not expressed in the schema.
router.get("/callback", async (req: Request, res: Response) => {
  // A phone sign-in uses this same callback (Replit only returns to the app's own domain).
  // Its state starts with "mobile." (never in a web state, which is base64url): hand the result
  // back to the app, which holds the PKCE verifier and finishes at /mobile-auth/token-exchange.
  const queryState = typeof req.query["state"] === "string" ? req.query["state"] : "";
  if (queryState.startsWith(MOBILE_STATE_PREFIX)) {
    const back = new URLSearchParams();
    for (const key of ["code", "state", "error", "error_description"]) {
      const value = req.query[key];
      if (typeof value === "string") back.set(key, value);
    }
    res.redirect(`${MOBILE_RETURN_URL}?${back.toString()}`);
    return;
  }

  const config = await getOidcConfig();
  const callbackUrl = `${getOrigin(req)}/api/callback`;

  const codeVerifier = req.cookies?.code_verifier;
  const nonce = req.cookies?.nonce;
  const expectedState = req.cookies?.state;

  if (!codeVerifier || !expectedState) {
    res.redirect("/api/login");
    return;
  }

  const currentUrl = new URL(
    `${callbackUrl}?${new URL(req.url, `http://${req.headers.host}`).searchParams}`,
  );

  let tokens: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers;
  try {
    tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
      pkceCodeVerifier: codeVerifier,
      expectedNonce: nonce,
      expectedState,
      idTokenExpected: true,
    });
  } catch {
    res.redirect("/api/login");
    return;
  }

  const returnTo = getSafeReturnTo(req.cookies?.return_to);

  res.clearCookie("code_verifier", { path: "/" });
  res.clearCookie("nonce", { path: "/" });
  res.clearCookie("state", { path: "/" });
  res.clearCookie("return_to", { path: "/" });

  const claims = tokens.claims();
  if (!claims) {
    res.redirect("/api/login");
    return;
  }

  const dbUser = await upsertUser(claims as unknown as Record<string, unknown>);

  const now = Math.floor(Date.now() / 1000);
  const sessionData: SessionData = {
    user: {
      id: dbUser.id,
      email: dbUser.email,
      firstName: dbUser.firstName || null,
      lastName: dbUser.lastName ?? null,
      profileImageUrl: null, // Rule #1: never surface profile photos
    },
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: tokens.expiresIn() ? now + tokens.expiresIn()! : claims.exp,
  };

  const sid = await createSession(sessionData);
  setSessionCookie(res, sid);

  const needsOnboarding = !dbUser.firstName || !dbUser.gender || !dbUser.isAdult;
  res.redirect(needsOnboarding ? "/auth" : returnTo);
});

router.get("/logout", async (req: Request, res: Response) => {
  const origin = getOrigin(req);
  const returnTo = getSafeReturnTo(req.query["returnTo"]);
  const postLogoutRedirectUrl = new URL(returnTo, `${origin}/`).href;

  const sid = getSessionId(req);
  const wasDemo = Boolean(req.isDemoSession);
  await clearSession(res, sid);

  if (wasDemo) {
    res.redirect(returnTo);
    return;
  }

  const config = await getOidcConfig();
  const endSessionUrl = oidc.buildEndSessionUrl(config, {
    client_id: process.env["REPL_ID"]!,
    post_logout_redirect_uri: postLogoutRedirectUrl,
  });

  res.redirect(endSessionUrl.href);
});

router.get("/mobile-auth/config", (_req: Request, res: Response) => {
  res.json({
    clientId: process.env["REPL_ID"]?.trim() || null,
    issuer: ISSUER_URL,
    demoLoginEnabled: isDemoLoginEnabled(),
  });
});

router.post(
  "/mobile-auth/token-exchange",
  async (req: Request, res: Response) => {
    const parsed = ExchangeMobileAuthorizationCodeBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Missing or invalid required parameters" });
      return;
    }

    const { code, code_verifier, redirect_uri, state, nonce } = parsed.data;

    try {
      const config = await getOidcConfig();

      const callbackUrl = new URL(redirect_uri);
      callbackUrl.searchParams.set("code", code);
      callbackUrl.searchParams.set("state", state);
      callbackUrl.searchParams.set("iss", ISSUER_URL);

      const tokens = await oidc.authorizationCodeGrant(config, callbackUrl, {
        pkceCodeVerifier: code_verifier,
        expectedNonce: nonce ?? undefined,
        expectedState: state,
        idTokenExpected: true,
      });

      const claims = tokens.claims();
      if (!claims) {
        res.status(401).json({ error: "No claims in ID token" });
        return;
      }

      const dbUser = await upsertUser(
        claims as unknown as Record<string, unknown>,
      );

      const now = Math.floor(Date.now() / 1000);
      const sessionData: SessionData = {
        user: {
          id: dbUser.id,
          email: dbUser.email,
          firstName: dbUser.firstName || null,
          lastName: dbUser.lastName ?? null,
          profileImageUrl: null,
        },
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_at: tokens.expiresIn() ? now + tokens.expiresIn()! : claims.exp,
      };

      const sid = await createSession(sessionData);
      res.json(ExchangeMobileAuthorizationCodeResponse.parse({ token: sid }));
    } catch (err) {
      req.log.error(getSafeErrorMetadata(err), "Mobile token exchange error");
      res.status(500).json({ error: "Token exchange failed" });
    }
  },
);

router.post("/mobile-auth/logout", async (req: Request, res: Response) => {
  const sid = getSessionId(req);
  if (sid) {
    await deleteSession(sid);
  }
  res.json(LogoutMobileSessionResponse.parse({ success: true }));
});

// Open Seat profile, onboarding, and demo persona routes
router.get("/auth/me", (req, res) => {
  const user = req.currentUser;
  const needsOnboarding = Boolean(
    user && (!user.firstName || !user.gender || !user.isAdult),
  );
  res.json({ user: serializeUser(user), needsOnboarding });
});

router.post("/auth/onboarding", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const parsed = CompleteOnboardingBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error:
          "Please enter your first name, choose Brother or Sister, and confirm you are 18+.",
      });
      return;
    }
    if (!parsed.data.isAdult) {
      res.status(400).json({
        error:
          "Open Seat is for adults 18 and older. Children attend only inside a parent's claim.",
      });
      return;
    }

    // Rule 2: Brother/Sister is chosen once at first sign-in and cannot be switched afterwards,
    // otherwise an account could flip to see the other side's tables and contacts.
    if (req.currentUser.gender && req.currentUser.gender !== parsed.data.gender) {
      res.status(409).json({
        error:
          "Brother or Sister is set once at sign-up and can't be changed here. Contact an Open Seat admin if it was chosen by mistake.",
      });
      return;
    }

    await db
      .update(usersTable)
      .set({
        firstName: parsed.data.firstName.trim(),
        gender: parsed.data.gender,
        isAdult: true,
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, req.currentUser.id));

    const updated = await loadCurrentUser(req.currentUser.id);
    res.json({ user: serializeUser(updated), needsOnboarding: false });
  } catch (err) {
    next(err);
  }
});

/**
 * Quick Demo Accounts let judges try every role without an inbox. They are on by default for the
 * hackathon deployment; set DEMO_LOGIN=off in Secrets to switch them off after the event.
 */
export function isDemoLoginEnabled(): boolean {
  return (process.env["DEMO_LOGIN"] ?? "on").toLowerCase() !== "off";
}

router.post("/auth/demo-login", async (req, res, next) => {
  try {
    if (!isDemoLoginEnabled()) {
      res.status(403).json({ error: "Demo accounts are switched off on this deployment." });
      return;
    }
    const parsed = DemoLoginBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid demo persona." });
      return;
    }

    await seedDemoData();
    const target = DEMO_USERS[parsed.data.persona];
    const [userRow] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, target.email))
      .limit(1);

    if (!userRow) {
      res.status(404).json({ error: "Demo account not found." });
      return;
    }

    const oldSid = getSessionId(req);
    if (oldSid) await deleteSession(oldSid);

    const sid = await createSession({
      user: {
        id: userRow.id,
        email: userRow.email,
        firstName: userRow.firstName || null,
        lastName: userRow.lastName ?? null,
        profileImageUrl: null,
      },
      access_token: "demo-session",
      isDemoSession: true,
    });
    setSessionCookie(res, sid);

    const loaded = await loadCurrentUser(userRow.id);
    res.json({ user: serializeUser(loaded), needsOnboarding: false, token: sid });
  } catch (err) {
    next(err);
  }
});

// Email + password accounts, next to Replit sign-in. Both answer like demo-login: a cookie for the
// website and a token for the app.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

function clientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  return first || req.ip || "unknown";
}

async function startPasswordSession(req: Request, res: Response, user: typeof usersTable.$inferSelect) {
  const oldSid = getSessionId(req);
  if (oldSid) await deleteSession(oldSid);
  const sid = await createSession({
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName || null,
      lastName: user.lastName ?? null,
      profileImageUrl: null,
    },
    access_token: "password-session",
  });
  setSessionCookie(res, sid);
  const loaded = await loadCurrentUser(user.id);
  const needsOnboarding = Boolean(loaded && (!loaded.firstName || !loaded.gender || !loaded.isAdult));
  res.json({ user: serializeUser(loaded), needsOnboarding, token: sid });
}

router.post("/auth/register", async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = readEmail(body["email"]);
    const password = typeof body["password"] === "string" ? body["password"] : "";
    const firstName = typeof body["firstName"] === "string" ? body["firstName"].trim().slice(0, 60) : "";
    const lastName = typeof body["lastName"] === "string" ? body["lastName"].trim().slice(0, 60) || null : null;
    if (!firstName) {
      res.status(400).json({ error: "Please enter your first name." });
      return;
    }
    if (!email) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
      res.status(400).json({ error: `Use a password of at least ${PASSWORD_MIN} characters.` });
      return;
    }

    // An email that already has an account (a password, Replit or a demo account) is never taken
    // over by setting a new password on it.
    const [existing] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.email, email)).limit(1);
    if (existing) {
      res.status(409).json({ error: "An account with this email already exists. Log in instead." });
      return;
    }

    const passwordHash = await hashPassword(password);
    const created = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(usersTable)
        .values({ email, firstName, lastName, gender: null, isAdult: false, isAdmin: false, blocked: false })
        .returning();
      await tx.insert(userPasswordsTable).values({ userId: user!.id, passwordHash });
      return user!;
    });
    await startPasswordSession(req, res, created);
  } catch (err) {
    // Two sign-ups racing for one email: the unique index decides
    if ((err as { code?: string })?.code === "23505") {
      res.status(409).json({ error: "An account with this email already exists. Log in instead." });
      return;
    }
    next(err);
  }
});

router.post("/auth/password-login", async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = readEmail(body["email"]);
    const password = typeof body["password"] === "string" ? body["password"] : "";
    const ip = clientIp(req);
    if (!email || !password || password.length > PASSWORD_MAX) {
      res.status(400).json({ error: "Enter your email and password." });
      return;
    }
    if (isSignInLocked(email, ip)) {
      res.status(429).json({ error: "Too many tries. Wait 15 minutes, then try again." });
      return;
    }

    const [row] = await db
      .select({ user: usersTable, passwordHash: userPasswordsTable.passwordHash })
      .from(usersTable)
      .innerJoin(userPasswordsTable, eq(userPasswordsTable.userId, usersTable.id))
      .where(eq(usersTable.email, email))
      .limit(1);

    const ok = await verifyPassword(password, row?.passwordHash ?? (await decoyPasswordHash()));
    if (!row || !ok) {
      recordSignInFailure(email, ip);
      res.status(401).json({ error: "Email or password is incorrect." });
      return;
    }
    if (row.user.blocked) {
      res.status(403).json({ error: "This account has been blocked. Contact the Open Seat team." });
      return;
    }
    clearSignInFailures(email);
    await startPasswordSession(req, res, row.user);
  } catch (err) {
    next(err);
  }
});

router.post("/auth/logout", async (req, res, next) => {
  try {
    const sid = getSessionId(req);
    await clearSession(res, sid);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete("/auth/account", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const demoEmails = new Set(Object.values(DEMO_USERS).map((u) => u.email.toLowerCase()));
    if (req.currentUser.email && demoEmails.has(req.currentUser.email.toLowerCase())) {
      res.status(403).json({ error: "Demo accounts can't be deleted. Log out instead." });
      return;
    }
    const userId = req.currentUser.id;
    await db.transaction(async (tx) => {
      // Return any confirmed seats held by this account back to their tables before deleting the user
      const activeClaims = await tx
        .select({ id: claimsTable.id, tableId: claimsTable.tableId, partySize: claimsTable.partySize })
        .from(claimsTable)
        .where(and(eq(claimsTable.guestUserId, userId), eq(claimsTable.status, "confirmed")));

      for (const cl of activeClaims) {
        await tx
          .update(claimsTable)
          .set({ status: "cancelled", guestUserId: null })
          .where(eq(claimsTable.id, cl.id));
        await tx
          .update(tablesTable)
          .set({ seatsLeft: sql`least(${tablesTable.seatsTotal}, ${tablesTable.seatsLeft} + ${cl.partySize})` })
          .where(eq(tablesTable.id, cl.tableId));
      }

      await tx.delete(usersTable).where(eq(usersTable.id, userId));
    });

    const sid = getSessionId(req);
    await clearSession(res, sid);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
