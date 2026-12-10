import {
  CompleteOnboardingBody,
  DemoLoginBody,
  ExchangeMobileAuthorizationCodeBody,
  ExchangeMobileAuthorizationCodeResponse,
  GetCurrentAuthUserResponse,
  LogoutMobileSessionResponse,
} from "@workspace/api-zod";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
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

router.post("/auth/logout", async (req, res, next) => {
  try {
    const sid = getSessionId(req);
    await clearSession(res, sid);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
