export type UserGender = "brother" | "sister";
export type TableType = "brothers" | "sisters" | "family";
export type PartyKind = "group" | "family";

export interface PermissionUser {
  id: string;
  gender: UserGender | null;
  isAdult: boolean;
  isAdmin: boolean;
  blocked: boolean;
  masjidAdminForIds?: string[];
  activeHostId?: string | null;
  activeHostStatus?: "active" | "withdrawn" | null;
}

export interface PermissionTable {
  id: string;
  type: TableType;
  status: string;
  hostId: string | null;
  hostUserId?: string | null;
  masjidId: string | null;
  seatsLeft: number;
}

export type PermissionAction =
  | "list"
  | "view"
  | "claim"
  | "reveal_private_details"
  | "post_table"
  | "manage_table"
  | "manage_masjid";

export interface PermissionContext {
  /** For anonymous browsing on /tables or /tables/:id */
  guestGender?: UserGender | null;
  /** Party kind when claiming ("group" or "family") */
  partyKind?: PartyKind;
  /** Party size when claiming (1 to 4) */
  partySize?: number;
  /** Whether the user has a confirmed claim on this table */
  hasConfirmedClaim?: boolean;
  /** Masjid ID when checking manage_masjid */
  targetMasjidId?: string;
  /** Table type when checking post_table */
  targetTableType?: TableType;
}

export interface PermissionResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Returns the table types a user (or anonymous visitor with a selected gender)
 * is allowed to browse on the listing screen.
 * Rule 2 (No free mixing):
 * - Brothers may see Brothers and Family tables (never Sisters).
 * - Sisters may see Sisters and Family tables (never Brothers).
 * - Without a gender selected, only Family tables are shown until they pick Brother or Sister.
 */
export function allowedListingTypes(
  gender: UserGender | null | undefined,
  partyKind?: PartyKind,
): TableType[] {
  if (partyKind === "family") {
    return ["family"];
  }
  if (gender === "brother") {
    return ["brothers", "family"];
  }
  if (gender === "sister") {
    return ["sisters", "family"];
  }
  return [];
}

/**
 * Returns the table types a vouched host is permitted to post.
 * Rule 2:
 * - A Brothers table is hosted by a man and shows a man's contact.
 * - A Sisters table is hosted by a woman and shows a woman's contact.
 * - Either may host a Family table.
 */
export function allowedHostTableTypes(gender: UserGender | null | undefined): TableType[] {
  if (gender === "brother") return ["brothers", "family"];
  if (gender === "sister") return ["sisters", "family"];
  return [];
}

/**
 * Centralized permission check called from every route.
 * Enforces:
 * - Rule 2: No free mixing (Brothers / Sisters / Family isolation)
 * - Rule 3: Addresses and host contacts stay private until a confirmed claim
 * - Rule 4: No unvouched home tables
 * - Rule 6: Adults only (18+)
 */
export function can(
  user: PermissionUser | null,
  action: PermissionAction,
  table?: PermissionTable | null,
  ctx: PermissionContext = {},
): PermissionResult {
  if (user?.blocked) {
    return { allowed: false, reason: "Account is blocked." };
  }

  switch (action) {
    case "list": {
      if (!table) return { allowed: false, reason: "Missing table." };
      if (table.status !== "open" || table.seatsLeft <= 0) {
        return { allowed: false, reason: "Table is not open." };
      }
      const effectiveGender = user?.gender ?? ctx.guestGender ?? null;
      const permitted = allowedListingTypes(effectiveGender, ctx.partyKind);
      if (!permitted.includes(table.type)) {
        return { allowed: false, reason: "Table type does not match your account." };
      }
      return { allowed: true };
    }

    case "view": {
      if (!table) return { allowed: false, reason: "Missing table." };
      // Host of the table or Open Seat admin or masjid admin can always view their table
      if (user) {
        if (user.isAdmin) return { allowed: true };
        if (table.hostUserId && table.hostUserId === user.id) return { allowed: true };
        if (table.hostId && user.activeHostId && table.hostId === user.activeHostId) {
          return { allowed: true };
        }
        if (table.masjidId && user.masjidAdminForIds?.includes(table.masjidId)) {
          return { allowed: true };
        }
        if (ctx.hasConfirmedClaim) return { allowed: true };
      }
      if (table.status === "hidden" || table.status === "cancelled") {
        return { allowed: false, reason: "Table is unavailable." };
      }
      const effectiveGender = user?.gender ?? ctx.guestGender ?? null;
      const permitted = allowedListingTypes(effectiveGender);
      if (!permitted.includes(table.type)) {
        return { allowed: false, reason: "You are not permitted to view this table." };
      }
      return { allowed: true };
    }

    case "claim": {
      if (!user) return { allowed: false, reason: "Sign in required to claim a seat." };
      if (!user.isAdult) return { allowed: false, reason: "Guests must be 18 or older." };
      if (!user.gender) {
        return { allowed: false, reason: "Please complete your profile (Brother or Sister) first." };
      }
      if (!table) return { allowed: false, reason: "Missing table." };
      if (table.status !== "open") {
        return { allowed: false, reason: "This table is no longer open." };
      }
      // A host never claims a seat at their own table (it would hide real open seats).
      if (
        (table.hostUserId && table.hostUserId === user.id) ||
        (table.hostId && user.activeHostId && table.hostId === user.activeHostId)
      ) {
        return { allowed: false, reason: "You are hosting this table, so you can't claim a seat at it." };
      }
      const size = ctx.partySize ?? 1;
      if (size < 1 || size > 4) {
        return { allowed: false, reason: "You can claim between 1 and 4 seats." };
      }
      if (table.seatsLeft < size) {
        return { allowed: false, reason: "This table was just filled." };
      }
      if (table.type === "brothers") {
        if (user.gender !== "brother") {
          return { allowed: false, reason: "Brothers tables can only be claimed by brothers." };
        }
        if (ctx.partyKind === "family") {
          return { allowed: false, reason: "A Brothers table is for brothers only, not a mixed family party." };
        }
      } else if (table.type === "sisters") {
        if (user.gender !== "sister") {
          return { allowed: false, reason: "Sisters tables can only be claimed by sisters." };
        }
        if (ctx.partyKind === "family") {
          return { allowed: false, reason: "A Sisters table is for sisters only, not a mixed family party." };
        }
      } else if (table.type === "family") {
        if (ctx.partyKind !== "family") {
          return { allowed: false, reason: "Family tables can only be claimed by a family party." };
        }
        if (size < 2) {
          return { allowed: false, reason: "A single person cannot claim a Family table." };
        }
      }
      return { allowed: true };
    }

    case "reveal_private_details": {
      if (!table) return { allowed: false, reason: "Missing table." };
      // A masjid's own public iftar address is public (hostId is null, masjidId is set)
      if (!table.hostId && table.masjidId) {
        return { allowed: true };
      }
      if (!user) return { allowed: false, reason: "Address stays private until a confirmed claim." };
      if (user.isAdmin) return { allowed: true };
      if (table.hostUserId && table.hostUserId === user.id) return { allowed: true };
      if (table.hostId && user.activeHostId && table.hostId === user.activeHostId) {
        return { allowed: true };
      }
      if (ctx.hasConfirmedClaim) return { allowed: true };
      return { allowed: false, reason: "Address stays private until a confirmed claim." };
    }

    case "post_table": {
      if (!user) return { allowed: false, reason: "Sign in required." };
      if (!user.isAdult) return { allowed: false, reason: "Hosts must be 18 or older." };
      if (!user.gender) return { allowed: false, reason: "Complete your profile first." };
      if (!user.activeHostId || user.activeHostStatus !== "active") {
        return { allowed: false, reason: "You need a verified masjid invite code to post a home table." };
      }
      if (ctx.targetTableType) {
        const allowedTypes = allowedHostTableTypes(user.gender);
        if (!allowedTypes.includes(ctx.targetTableType)) {
          return {
            allowed: false,
            reason:
              ctx.targetTableType === "brothers"
                ? "A Brothers table must be hosted by a brother."
                : "A Sisters table must be hosted by a sister.",
          };
        }
      }
      return { allowed: true };
    }

    case "manage_table": {
      if (!user || !table) return { allowed: false, reason: "Not permitted." };
      if (user.isAdmin) return { allowed: true };
      if (table.hostUserId && table.hostUserId === user.id) return { allowed: true };
      if (table.hostId && user.activeHostId && table.hostId === user.activeHostId) {
        return { allowed: true };
      }
      if (table.masjidId && user.masjidAdminForIds?.includes(table.masjidId)) {
        return { allowed: true };
      }
      return { allowed: false, reason: "Not permitted to manage this table." };
    }

    case "manage_masjid": {
      if (!user) return { allowed: false, reason: "Sign in required." };
      if (user.isAdmin) return { allowed: true };
      if (ctx.targetMasjidId && user.masjidAdminForIds?.includes(ctx.targetMasjidId)) {
        return { allowed: true };
      }
      return { allowed: false, reason: "Masjid admin access required." };
    }

    default:
      return { allowed: false, reason: "Unknown action." };
  }
}
