import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  doublePrecision,
  timestamp,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const usersTable = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  replitSub: text("replit_sub").unique(),
  firstName: text("first_name").notNull().default(""),
  lastName: text("last_name"),
  email: text("email").notNull().unique(),
  gender: text("gender"), // "brother" | "sister" (required on onboarding)
  isAdult: boolean("is_adult").notNull().default(false),
  isAdmin: boolean("is_admin").notNull().default(false),
  blocked: boolean("blocked").notNull().default(false),
  noShowCount: integer("no_show_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

// Email + password sign-in. Kept apart from users so a password hash can never ride along in a user row.
export const userPasswordsTable = pgTable("user_passwords", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  passwordHash: text("password_hash").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});


export const masjidsTable = pgTable("masjids", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  country: text("country").notNull(),
  address: text("address").notNull(),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  verified: boolean("verified").notNull().default(false),
  adminUserId: uuid("admin_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  publicContact: text("public_contact").notNull(),
  timeZone: text("time_zone").notNull().default("America/Toronto"),
  // "open_seat" (added by an admin) | "osm" (imported from the OpenStreetMap masjid directory)
  source: text("source").notNull().default("open_seat"),
  osmRef: text("osm_ref"),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const inviteCodesTable = pgTable("invite_codes", {
  id: uuid("id").defaultRandom().primaryKey(),
  masjidId: uuid("masjid_id")
    .notNull()
    .references(() => masjidsTable.id, { onDelete: "cascade" }),
  code: text("code").notNull().unique(),
  usedByUserId: uuid("used_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  usedAt: timestamp("used_at", { withTimezone: true }),
  revoked: boolean("revoked").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Someone with no masjid nearby asks the Open Seat team to vouch for them as a host.
 * Approval creates a single-use invite code under an "Open Seat · <city>" vouching record,
 * so guests can see the table is vouched for by the Open Seat team, not by a masjid.
 */
export const hostRequestsTable = pgTable("host_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  placeName: text("place_name").notNull(),
  city: text("city").notNull(),
  country: text("country").notNull(),
  latitude: doublePrecision("latitude").notNull(),
  longitude: doublePrecision("longitude").notNull(),
  timeZone: text("time_zone").notNull(),
  nearestMasjid: text("nearest_masjid"),
  connection: text("connection").notNull(),
  status: text("status").notNull().default("pending"), // "pending" | "approved" | "declined"
  inviteCodeId: uuid("invite_code_id").references(() => inviteCodesTable.id, { onDelete: "set null" }),
  decisionNote: text("decision_note"),
  decidedByUserId: uuid("decided_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const hostsTable = pgTable("hosts", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  masjidId: uuid("masjid_id")
    .notNull()
    .references(() => masjidsTable.id, { onDelete: "cascade" }),
  householdNote: text("household_note"),
  address: text("address").notNull().default(""),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  neighbourhood: text("neighbourhood").notNull().default(""),
  status: text("status").notNull().default("active"), // "active" | "withdrawn"
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const tablesTable = pgTable("tables", {
  id: uuid("id").defaultRandom().primaryKey(),
  hostId: uuid("host_id").references(() => hostsTable.id, { onDelete: "set null" }),
  masjidId: uuid("masjid_id").references(() => masjidsTable.id, { onDelete: "set null" }),
  type: text("type").notNull(), // "brothers" | "sisters" | "family"
  date: text("date").notNull(), // YYYY-MM-DD
  iftarTime: text("iftar_time").notNull(), // e.g. "17:42" or "5:42 PM"
  seatsTotal: integer("seats_total").notNull(),
  seatsLeft: integer("seats_left").notNull(),
  foodNote: text("food_note"),
  rulesNote: text("rules_note"),
  contactName: text("contact_name").notNull(),
  contactValue: text("contact_value").notNull(),
  status: text("status").notNull().default("open"), // "open" | "full" | "closed" | "cancelled" | "hidden"
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const claimsTable = pgTable("claims", {
  id: uuid("id").defaultRandom().primaryKey(),
  tableId: uuid("table_id")
    .notNull()
    .references(() => tablesTable.id, { onDelete: "cascade" }),
  guestUserId: uuid("guest_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  partySize: integer("party_size").notNull(),
  partyKind: text("party_kind").notNull(), // "group" | "family"
  guestFirstName: text("guest_first_name").notNull(),
  claimedForGender: text("claimed_for_gender").notNull(), // "brother" | "sister"
  claimedByMasjidId: uuid("claimed_by_masjid_id").references(() => masjidsTable.id, { onDelete: "set null" }),
  allergyNote: text("allergy_note"),
  status: text("status").notNull().default("confirmed"), // "confirmed" | "cancelled" | "no_show"
  // Seat pass: a short code the guest shows at the door (also inside the pass QR). Set when the
  // host or masjid checks the guest in; only checked-in seats count as meals shared.
  // Not a DB unique constraint (drizzle push would stop to ask on a non-empty table); the server
  // checks for clashes before saving a code.
  checkInCode: text("check_in_code"),
  checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
  checkedInByUserId: uuid("checked_in_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const partnerMasjidsTable = pgTable("partner_masjids", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  country: text("country").notNull(),
  timeZone: text("time_zone").notNull(),
  launchgoodCampaignId: text("launchgood_campaign_id").notNull(),
  campaignUrl: text("campaign_url").notNull(),
  costPerMealMinor: integer("cost_per_meal_minor").notNull(),
  currency: text("currency").notNull().default("CAD"),
  contactUserId: uuid("contact_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const sponsorshipPlansTable = pgTable("sponsorship_plans", {
  id: uuid("id").defaultRandom().primaryKey(),
  sponsorUserId: uuid("sponsor_user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  partnerMasjidId: uuid("partner_masjid_id")
    .notNull()
    .references(() => partnerMasjidsTable.id, { onDelete: "cascade" }),
  seatsPerNight: integer("seats_per_night").notNull(),
  endDate: text("end_date").notNull(),
  paygoodSubscriptionId: text("paygood_subscription_id"),
  status: text("status").notNull().default("active"), // "active" | "cancelled" | "ended"
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const pledgesTable = pgTable("pledges", {
  id: uuid("id").defaultRandom().primaryKey(),
  sponsorUserId: uuid("sponsor_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  partnerMasjidId: uuid("partner_masjid_id")
    .notNull()
    .references(() => partnerMasjidsTable.id, { onDelete: "cascade" }),
  seats: integer("seats").notNull(),
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency").notNull().default("CAD"),
  mealDate: text("meal_date").notNull(), // YYYY-MM-DD in partner's time zone
  launchgoodReference: text("launchgood_reference"),
  verified: boolean("verified").notNull().default(false),
  seatsServed: integer("seats_served").notNull().default(0),
  // "pending_payment" (PayGood checkout open) | "awaiting_donation" (LaunchGood link, waiting to see the donor)
  // | "pledged" | "partly_served" | "served" | "failed" | "expired"
  status: text("status").notNull().default("pledged"),
  paymentProvider: text("payment_provider").notNull().default("mock"), // "paygood" | "launchgood_link" | "mock"
  paymentReference: text("payment_reference"),
  sponsorshipPlanId: uuid("sponsorship_plan_id").references(() => sponsorshipPlansTable.id, { onDelete: "set null" }),
  isTest: boolean("is_test").notNull().default(true),
  matchedSeats: integer("matched_seats").notNull().default(0),
  checkoutUrl: text("checkout_url"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  // LaunchGood link mode: the display name the sponsor said they would give on LaunchGood
  donorDisplayName: text("donor_display_name"),
  receiptNumber: text("receipt_number"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const mealConfirmationsTable = pgTable(
  "meal_confirmations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    partnerMasjidId: uuid("partner_masjid_id")
      .notNull()
      .references(() => partnerMasjidsTable.id, { onDelete: "cascade" }),
    mealDate: text("meal_date").notNull(),
    mealsServed: integer("meals_served").notNull(),
    photoUrl: text("photo_url"),
    photoApproved: boolean("photo_approved").notNull().default(false),
    confirmedByUserId: uuid("confirmed_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("meal_confirmations_partner_date_idx").on(table.partnerMasjidId, table.mealDate),
  ],
);

/**
 * A masjid's Ramadan calendar: one row per iftar night it asks the community to sponsor.
 * How much is covered is never stored here; it is always the sum of confirmed-paid gifts.
 */
// A LaunchGood campaign draft made from a masjid's Ramadan calendar. LaunchGood creates API drafts in
// the account that owns the API app; the status is read back from LaunchGood (GET /me/campaigns).
export const launchgoodDraftsTable = pgTable("launchgood_drafts", {
  id: uuid("id").defaultRandom().primaryKey(),
  masjidId: uuid("masjid_id")
    .notNull()
    .references(() => masjidsTable.id, { onDelete: "cascade" }),
  campaignId: text("campaign_id").notNull(),
  url: text("url"),
  title: text("title").notNull(),
  tagline: text("tagline").notNull(),
  goalMinor: integer("goal_minor").notNull(),
  currency: text("currency").notNull(),
  nights: integer("nights").notNull(),
  status: text("status").notNull().default("not_submitted"),
  raisedMinor: integer("raised_minor").notNull().default(0),
  donationCount: integer("donation_count").notNull().default(0),
  isSample: boolean("is_sample").notNull().default(false),
  idempotencyKey: text("idempotency_key").notNull(),
  createdByUserId: uuid("created_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type LaunchGoodDraftRecord = typeof launchgoodDraftsTable.$inferSelect;

export const iftarNightsTable = pgTable(
  "iftar_nights",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    masjidId: uuid("masjid_id")
      .notNull()
      .references(() => masjidsTable.id, { onDelete: "cascade" }),
    date: text("date").notNull(), // YYYY-MM-DD in the masjid's time zone
    costMinor: integer("cost_minor").notNull(),
    currency: text("currency").notNull().default("CAD"),
    mealsPlanned: integer("meals_planned"),
    note: text("note"),
    servedAt: timestamp("served_at", { withTimezone: true }),
    servedByUserId: uuid("served_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("iftar_nights_masjid_date_idx").on(table.masjidId, table.date)],
);

/** A contribution towards one iftar night. Counts only once its status is "paid". */
export const nightGiftsTable = pgTable("night_gifts", {
  id: uuid("id").defaultRandom().primaryKey(),
  nightId: uuid("night_id")
    .notNull()
    .references(() => iftarNightsTable.id, { onDelete: "cascade" }),
  sponsorUserId: uuid("sponsor_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  amountMinor: integer("amount_minor").notNull(),
  currency: text("currency").notNull(),
  wholeNight: boolean("whole_night").notNull().default(false),
  // The name the sponsor chose to show on the calendar; null = anonymous
  displayName: text("display_name"),
  status: text("status").notNull().default("pending_payment"), // "pending_payment" | "paid" | "failed" | "expired"
  paymentProvider: text("payment_provider").notNull().default("mock"), // "paygood" | "mock"
  paymentReference: text("payment_reference"),
  checkoutUrl: text("checkout_url"),
  receiptNumber: text("receipt_number"),
  isTest: boolean("is_test").notNull().default(true),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const reportsTable = pgTable("reports", {
  id: uuid("id").defaultRandom().primaryKey(),
  reporterUserId: uuid("reporter_user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  tableId: uuid("table_id").references(() => tablesTable.id, { onDelete: "set null" }),
  reportedUserId: uuid("reported_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  reason: text("reason").notNull(),
  note: text("note"),
  status: text("status").notNull().default("open"), // "open" | "resolved"
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const campaignCacheTable = pgTable("campaign_cache", {
  id: uuid("id").defaultRandom().primaryKey(),
  launchgoodCampaignId: text("launchgood_campaign_id").notNull().unique(),
  title: text("title").notNull(),
  organisation: text("organisation").notNull(),
  currency: text("currency").notNull().default("CAD"),
  raisedMinor: integer("raised_minor").notNull().default(0),
  goalMinor: integer("goal_minor").notNull().default(0),
  url: text("url").notNull(),
  publicDonors: jsonb("public_donors").$type<Array<{ name: string; amountMinor?: number; createdAt?: string }>>().notNull().default([]),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const contentCardsTable = pgTable("content_cards", {
  id: uuid("id").defaultRandom().primaryKey(),
  kind: text("kind").notNull(), // "verse" | "hadith" | "passage"
  textArabic: text("text_arabic"),
  textTranslation: text("text_translation").notNull(),
  sourceName: text("source_name").notNull(),
  reference: text("reference").notNull(),
  grading: text("grading"),
  provider: text("provider").notNull(), // "qaf" | "quran_foundation"
  approved: boolean("approved").notNull().default(false),
  approvedByUserId: uuid("approved_by_user_id").references(() => usersTable.id, { onDelete: "set null" }),
  placement: text("placement").notNull(), // "maghrib" | "confirmation" | "virtual_table"
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Every inbound webhook delivery and every reconciliation event, kept for the admin
 * Payments screen (receipts, webhook logs). Payloads never contain card data.
 */
export const paymentEventsTable = pgTable(
  "payment_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: text("provider").notNull(), // "paygood" | "launchgood" | "mock"
    eventType: text("event_type").notNull(),
    externalId: text("external_id").notNull(),
    signatureValid: boolean("signature_valid"),
    status: text("status").notNull().default("received"), // "processed" | "ignored" | "rejected" | "error" | "received"
    pledgeId: uuid("pledge_id").references(() => pledgesTable.id, { onDelete: "set null" }),
    amountMinor: integer("amount_minor"),
    currency: text("currency"),
    message: text("message"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("payment_events_provider_external_idx").on(table.provider, table.externalId)],
);

/** Small key/value store for integration state (e.g. the PayGood webhook endpoint id and signing secret). */
export const integrationSettingsTable = pgTable("integration_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Cache for free public lookups: OpenStreetMap masjid directory tiles and Nominatim geocoding. */
export const lookupCacheTable = pgTable("lookup_cache", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
});

export type UserRecord = typeof usersTable.$inferSelect;
export type MasjidRecord = typeof masjidsTable.$inferSelect;
export type InviteCodeRecord = typeof inviteCodesTable.$inferSelect;
export type HostRecord = typeof hostsTable.$inferSelect;
export type TableRecord = typeof tablesTable.$inferSelect;
export type ClaimRecord = typeof claimsTable.$inferSelect;
export type PartnerMasjidRecord = typeof partnerMasjidsTable.$inferSelect;
export type PledgeRecord = typeof pledgesTable.$inferSelect;
export type MealConfirmationRecord = typeof mealConfirmationsTable.$inferSelect;
export type ReportRecord = typeof reportsTable.$inferSelect;
export type CampaignCacheRecord = typeof campaignCacheTable.$inferSelect;
export type SponsorshipPlanRecord = typeof sponsorshipPlansTable.$inferSelect;
export type ContentCardRecord = typeof contentCardsTable.$inferSelect;
export type IftarNightRecord = typeof iftarNightsTable.$inferSelect;
export type NightGiftRecord = typeof nightGiftsTable.$inferSelect;
export type HostRequestRecord = typeof hostRequestsTable.$inferSelect;
export type PaymentEventRecord = typeof paymentEventsTable.$inferSelect;
