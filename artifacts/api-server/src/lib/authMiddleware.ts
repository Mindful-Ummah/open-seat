import type { Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable, masjidsTable, hostsTable } from "@workspace/db";
import { getSessionUserId } from "./session";
import type { PermissionUser, UserGender } from "./permissions";

export interface AuthenticatedUser extends PermissionUser {
  firstName: string;
  email: string;
  masjidAdminForIds: string[];
  isVouchedHost: boolean;
}

declare global {
  namespace Express {
    interface Request {
      currentUser: AuthenticatedUser | null;
    }
  }
}

export async function loadCurrentUser(userId: string): Promise<AuthenticatedUser | null> {
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  if (!user) return null;

  const [adminMasjids, hostRows] = await Promise.all([
    db
      .select({ id: masjidsTable.id })
      .from(masjidsTable)
      .where(eq(masjidsTable.adminUserId, user.id)),
    db
      .select({ id: hostsTable.id, status: hostsTable.status })
      .from(hostsTable)
      .where(eq(hostsTable.userId, user.id))
      .limit(1),
  ]);

  const host = hostRows[0];

  return {
    id: user.id,
    firstName: user.firstName,
    email: user.email,
    gender: (user.gender as UserGender | null) ?? null,
    isAdult: user.isAdult,
    isAdmin: user.isAdmin,
    blocked: user.blocked,
    masjidAdminForIds: adminMasjids.map((m) => m.id),
    activeHostId: host?.id ?? null,
    activeHostStatus: (host?.status as "active" | "withdrawn" | null) ?? null,
    isVouchedHost: Boolean(host && host.status === "active"),
  };
}

export async function attachCurrentUser(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = getSessionUserId(req);
    req.currentUser = userId ? await loadCurrentUser(userId) : null;
    next();
  } catch (err) {
    next(err);
  }
}

export function serializeUser(user: AuthenticatedUser | null) {
  if (!user) return null;
  return {
    id: user.id,
    firstName: user.firstName,
    email: user.email,
    gender: user.gender,
    isAdult: user.isAdult,
    isAdmin: user.isAdmin,
    blocked: user.blocked,
    masjidAdminForIds: user.masjidAdminForIds,
    isVouchedHost: user.isVouchedHost,
  };
}
