import crypto from "node:crypto";
import { Router, type IRouter } from "express";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db, usersTable, emailCodesTable } from "@workspace/db";
import {
  RequestEmailCodeBody,
  VerifyEmailCodeBody,
  CompleteOnboardingBody,
  DemoLoginBody,
} from "@workspace/api-zod";
import { clearSessionCookie, setSessionCookie } from "../lib/session";
import { loadCurrentUser, serializeUser } from "../lib/authMiddleware";
import { DEMO_USERS, seedDemoData } from "../lib/seed";

const router: IRouter = Router();

router.get("/auth/me", (req, res) => {
  const user = req.currentUser;
  const needsOnboarding = Boolean(user && (!user.firstName || !user.gender || !user.isAdult));
  res.json({ user: serializeUser(user), needsOnboarding });
});

router.post("/auth/request-code", async (req, res, next) => {
  try {
    const parsed = RequestEmailCodeBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const code = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await db.insert(emailCodesTable).values({
      email,
      code,
      expiresAt,
    });

    const hasEmailProvider = Boolean(process.env["EMAIL_API_KEY"]);
    req.log.info({ email, hasEmailProvider }, "Issued email one-time code");

    // In hackathon / no-email-provider mode, return devCode so testers & judges can sign in without a real inbox
    res.json({
      ok: true,
      message: hasEmailProvider
        ? "We sent a 6-digit code to your email."
        : "Your 6-digit sign-in code is ready below (demo mode — no external inbox required).",
      devCode: hasEmailProvider ? null : code,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/auth/verify-code", async (req, res, next) => {
  try {
    const parsed = VerifyEmailCodeBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter your email and 6-digit code." });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const code = parsed.data.code.trim();

    const [matching] = await db
      .select()
      .from(emailCodesTable)
      .where(
        and(
          eq(emailCodesTable.email, email),
          eq(emailCodesTable.code, code),
          isNull(emailCodesTable.usedAt),
          gt(emailCodesTable.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(emailCodesTable.createdAt))
      .limit(1);

    if (!matching) {
      res.status(400).json({ error: "That code is invalid or expired. Request a new code." });
      return;
    }

    await db
      .update(emailCodesTable)
      .set({ usedAt: new Date() })
      .where(eq(emailCodesTable.id, matching.id));

    let [userRow] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, email))
      .limit(1);

    if (!userRow) {
      [userRow] = await db
        .insert(usersTable)
        .values({
          email,
          firstName: "",
          gender: null,
          isAdult: false,
          isAdmin: false,
          blocked: false,
        })
        .returning();
    }

    if (userRow!.blocked) {
      res.status(403).json({ error: "This account has been blocked." });
      return;
    }

    setSessionCookie(res, userRow!.id);
    const loaded = await loadCurrentUser(userRow!.id);
    const needsOnboarding = Boolean(loaded && (!loaded.firstName || !loaded.gender || !loaded.isAdult));
    res.json({ user: serializeUser(loaded), needsOnboarding });
  } catch (err) {
    next(err);
  }
});

router.post("/auth/onboarding", async (req, res, next) => {
  try {
    if (!req.currentUser) {
      res.status(401).json({ error: "Sign in required." });
      return;
    }
    const parsed = CompleteOnboardingBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please enter your first name, choose Brother or Sister, and confirm you are 18+." });
      return;
    }
    if (!parsed.data.isAdult) {
      res.status(400).json({ error: "Open Seat is for adults 18 and older. Children attend only inside a parent's claim." });
      return;
    }

    await db
      .update(usersTable)
      .set({
        firstName: parsed.data.firstName.trim(),
        gender: parsed.data.gender,
        isAdult: true,
      })
      .where(eq(usersTable.id, req.currentUser.id));

    const updated = await loadCurrentUser(req.currentUser.id);
    res.json({ user: serializeUser(updated), needsOnboarding: false });
  } catch (err) {
    next(err);
  }
});

router.post("/auth/demo-login", async (req, res, next) => {
  try {
    const parsed = DemoLoginBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid demo persona." });
      return;
    }

    // Ensure demo accounts exist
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

    setSessionCookie(res, userRow.id);
    const loaded = await loadCurrentUser(userRow.id);
    res.json({ user: serializeUser(loaded), needsOnboarding: false });
  } catch (err) {
    next(err);
  }
});

router.post("/auth/logout", (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

export default router;
