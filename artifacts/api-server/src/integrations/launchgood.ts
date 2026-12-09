import { eq } from "drizzle-orm";
import { db, campaignCacheTable } from "@workspace/db";

const LAUNCHGOOD_API_BASE = "https://api2.launchgood.com";
const TOKEN_URL = `${LAUNCHGOOD_API_BASE}/oauth/token`;
const CAMPAIGN_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export interface LaunchGoodCampaign {
  launchgoodCampaignId: string;
  title: string;
  organisation: string;
  currency: string;
  raisedMinor: number;
  goalMinor: number;
  url: string;
  location?: string | null;
  country?: string | null;
  donationCount?: number;
  fundedPercentage?: number;
  zakatEligible?: boolean;
  zakatVerified?: boolean;
  status?: string;
  /** LaunchGood category slugs, e.g. "food-water", "mosque-community". */
  categories?: string[];
  latitude?: number | null;
  longitude?: number | null;
  daysLeft?: number | null;
}

/** LaunchGood asked us to slow down (HTTP 429). */
export class LaunchGoodRateLimited extends Error {
  constructor(public retryAfterSeconds: number) {
    super(`LaunchGood rate limit reached; retry in ${retryAfterSeconds}s`);
  }
}

export const CAMPAIGN_SORTS = ["almost_funded", "newest", "needs_love", "ending_soon"] as const;
export type CampaignSort = (typeof CAMPAIGN_SORTS)[number];

export interface LaunchGoodDonor {
  name: string;
  amountMinor?: number;
  currency?: string;
  createdAt?: string;
  isAnonymous?: boolean;
}

const MOCK_CAMPAIGNS: LaunchGoodCampaign[] = [
  {
    launchgoodCampaignId: "lg-kampala-iftar-2026",
    title: "Daily Community Iftar — Masjid Noor Kampala",
    organisation: "Masjid Noor Relief Uganda",
    currency: "CAD",
    raisedMinor: 842500,
    goalMinor: 1500000,
    url: "https://www.launchgood.com/campaign/daily_community_iftar_kampala",
    location: "Kampala, Uganda",
    country: "UG",
    donationCount: 142,
    fundedPercentage: 56,
    zakatEligible: true,
    zakatVerified: true,
    status: "active",
  },
  {
    launchgoodCampaignId: "lg-nairobi-iftar-2026",
    title: "Feed Fasting Students & Elders in Nairobi",
    organisation: "East Africa Iftar Initiative",
    currency: "CAD",
    raisedMinor: 512000,
    goalMinor: 1000000,
    url: "https://www.launchgood.com/campaign/feed_fasting_nairobi",
    location: "Nairobi, Kenya",
    country: "KE",
    donationCount: 89,
    fundedPercentage: 51,
    zakatEligible: true,
    zakatVerified: false,
    status: "active",
  },
];

// Mock mode only: clearly labelled sample rows, never presented as real people (Rule 5).
const MOCK_DONORS: LaunchGoodDonor[] = [
  { name: "Sample donor (mock data)", amountMinor: 2000, createdAt: "2026-12-07T15:10:00Z" },
  { name: "Sample donor (mock data)", amountMinor: 4000, createdAt: "2026-12-07T14:25:00Z" },
  { name: "An Anonymous kind soul", amountMinor: null as unknown as number, createdAt: "2026-12-07T12:40:00Z" },
];

// Sample campaigns only: gifts simulated from the admin console, so the matching flow can be shown
// without real money. Kept in memory and always listed under the sample campaign, never a live one.
const simulatedDonors = new Map<string, LaunchGoodDonor[]>();
export function addSampleDonor(campaignId: string, donor: LaunchGoodDonor): void {
  if (!isMockCampaign(campaignId)) throw new Error("Sample donations can only be added to a sample campaign.");
  simulatedDonors.set(campaignId, [donor, ...(simulatedDonors.get(campaignId) ?? [])].slice(0, 20));
}

let cachedToken: { accessToken: string; expiresAtMs: number } | null = null;
const searchCache = new Map<string, { expiresAtMs: number; campaigns: LaunchGoodCampaign[] }>();

export function isLaunchGoodConfigured(): boolean {
  return Boolean(
    process.env["LAUNCHGOOD_CLIENT_ID"] && process.env["LAUNCHGOOD_CLIENT_SECRET"],
  );
}

async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAtMs) {
    return cachedToken.accessToken;
  }

  const clientId = process.env["LAUNCHGOOD_CLIENT_ID"];
  const clientSecret = process.env["LAUNCHGOOD_CLIENT_SECRET"];
  if (!clientId || !clientSecret) {
    throw new Error("LaunchGood client credentials are not configured.");
  }

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
    }).toString(),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`LaunchGood OAuth token request failed (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error("LaunchGood OAuth response did not contain access_token.");
  }

  const ttlMs = Math.max(60, (data.expires_in ?? 900) - 60) * 1000;
  cachedToken = {
    accessToken: data.access_token,
    expiresAtMs: Date.now() + ttlMs,
  };
  return data.access_token;
}

interface RawLaunchGoodCampaign {
  id?: string | number;
  name?: string;
  url?: string;
  status?: string;
  goal?: { amountMinor?: number; currency?: string } | null;
  raised?: { amountMinor?: number; currency?: string } | null;
  donationCount?: number;
  fundedPercentage?: number;
  zakatEligible?: boolean;
  zakatVerified?: boolean;
  country?: string | null;
  location?: string | null;
  creatorName?: string | null;
  categories?: string[];
  latitude?: number | null;
  longitude?: number | null;
  daysLeft?: number | null;
  organization?: { name?: string | null } | string | null;
}

// Note: imageUrl from LaunchGood is intentionally omitted to uphold Rule #1 (no faces, people, or animals).
function mapApiCampaign(raw: RawLaunchGoodCampaign): LaunchGoodCampaign {
  const orgName =
    typeof raw.organization === "string"
      ? raw.organization
      : raw.organization?.name || raw.creatorName || "LaunchGood Campaign";

  const currency = raw.raised?.currency || raw.goal?.currency || "USD";
  return {
    launchgoodCampaignId: String(raw.id ?? ""),
    title: raw.name || "Untitled Campaign",
    organisation: orgName,
    currency,
    raisedMinor: Number(raw.raised?.amountMinor ?? 0),
    goalMinor: Number(raw.goal?.amountMinor ?? 0),
    url: raw.url || "https://www.launchgood.com",
    location: raw.location ?? null,
    country: raw.country ?? null,
    donationCount: Number(raw.donationCount ?? 0),
    fundedPercentage: Number(raw.fundedPercentage ?? 0),
    zakatEligible: Boolean(raw.zakatEligible),
    zakatVerified: Boolean(raw.zakatVerified),
    status: raw.status || "active",
    categories: Array.isArray(raw.categories) ? raw.categories : [],
    latitude: raw.latitude ?? null,
    longitude: raw.longitude ?? null,
    daysLeft: raw.daysLeft ?? null,
  };
}

// --- Campaigns near a point (GET /campaigns?nearMe=lat,lng,km) ---
const nearCache = new Map<string, { expiresAtMs: number; value: { campaigns: LaunchGoodCampaign[]; truncated: boolean } }>();
const NEAR_CACHE_TTL_MS = 5 * 60 * 1000;
const NEAR_MAX_PAGES = 2; // 200 campaigns is plenty for a "near you" list and keeps within the hourly limit

/** Sample rows for when no LaunchGood credentials are set. Every title says it is sample data. */
function sampleNear(lat: number, lng: number): LaunchGoodCampaign[] {
  const mk = (i: number, title: string, cats: string[], dLat: number, dLng: number, raised: number, goal: number): LaunchGoodCampaign => ({
    launchgoodCampaignId: `sample-near-${i}`,
    title: `${title} (sample data)`,
    organisation: "Sample organisation",
    currency: "USD",
    raisedMinor: raised,
    goalMinor: goal,
    url: "https://www.launchgood.com",
    location: "Near you",
    country: null,
    donationCount: 0,
    fundedPercentage: Math.round((raised / goal) * 100),
    zakatEligible: false,
    zakatVerified: false,
    status: "active",
    categories: cats,
    latitude: lat + dLat,
    longitude: lng + dLng,
    daysLeft: 20,
  });
  return [
    mk(1, "Community iftar nights", ["food-water"], 0.02, 0.03, 420000, 900000),
    mk(2, "Masjid roof repair", ["mosque-community"], -0.04, 0.01, 1250000, 4000000),
    mk(3, "Rent support for a local family", ["emergency-relief"], 0.03, -0.05, 180000, 350000),
  ];
}

/**
 * Public campaigns within `km` of a point, nearest data LaunchGood has. The point is rounded to
 * about 1 km before it leaves this server, and is never written to the database or the logs.
 */
export async function campaignsNear(lat: number, lng: number, km: number): Promise<{ live: boolean; campaigns: LaunchGoodCampaign[]; truncated: boolean }> {
  const rLat = Number(lat.toFixed(2));
  const rLng = Number(lng.toFixed(2));
  const rKm = Math.min(500, Math.max(1, Math.round(km)));
  if (!isLaunchGoodConfigured()) return { live: false, campaigns: sampleNear(rLat, rLng), truncated: false };

  const key = `${rLat},${rLng},${rKm}`;
  const cached = nearCache.get(key);
  if (cached && Date.now() < cached.expiresAtMs) return { live: true, ...cached.value };

  const token = await getAccessToken();
  const campaigns: LaunchGoodCampaign[] = [];
  let offset = 0;
  let hasMore = true;
  for (let page = 0; page < NEAR_MAX_PAGES && hasMore; page++) {
    const params = new URLSearchParams({ nearMe: key, limit: "100", offset: String(offset) });
    const res = await fetch(`${LAUNCHGOOD_API_BASE}/campaigns?${params}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
    });
    if (res.status === 429) throw new LaunchGoodRateLimited(Number(res.headers.get("Retry-After")) || 60);
    if (!res.ok) throw new Error(`LaunchGood nearby search failed (${res.status})`);
    const json = (await res.json()) as { data?: RawLaunchGoodCampaign[]; meta?: { hasMore?: boolean; limit?: number } };
    for (const raw of json.data ?? []) {
      if (raw.status && raw.status !== "active") continue; // only campaigns that can still be given to
      campaigns.push(mapApiCampaign(raw));
    }
    hasMore = Boolean(json.meta?.hasMore);
    offset += json.meta?.limit ?? 100;
  }
  const value = { campaigns, truncated: hasMore };
  nearCache.set(key, { expiresAtMs: Date.now() + NEAR_CACHE_TTL_MS, value });
  if (nearCache.size > 200) nearCache.delete(nearCache.keys().next().value!);
  return { live: true, ...value };
}

export async function searchCampaigns(query: string, limit = 12, sort?: CampaignSort): Promise<LaunchGoodCampaign[]> {
  const trimmed = query.trim();

  if (!isLaunchGoodConfigured()) {
    const q = trimmed.toLowerCase();
    if (!q) return MOCK_CAMPAIGNS;
    return MOCK_CAMPAIGNS.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.organisation.toLowerCase().includes(q) ||
        c.launchgoodCampaignId.toLowerCase().includes(q),
    );
  }

  const cacheKey = `${trimmed.toLowerCase()}::${limit}::${sort ?? ''}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAtMs) {
    return cached.campaigns;
  }

  const token = await getAccessToken();
  const params = new URLSearchParams({ limit: String(Math.min(Math.max(limit, 1), 25)) });
  if (trimmed) params.set("q", trimmed);
  if (sort) params.set("sort", sort);

  const res = await fetch(`${LAUNCHGOOD_API_BASE}/campaigns?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });

  if (res.status === 429) throw new LaunchGoodRateLimited(Number(res.headers.get("Retry-After")) || 60);
  if (!res.ok) {
    throw new Error(`LaunchGood campaigns search failed (${res.status})`);
  }

  const json = (await res.json()) as { data?: RawLaunchGoodCampaign[] };
  const campaigns = (json.data ?? []).map(mapApiCampaign);
  searchCache.set(cacheKey, { expiresAtMs: Date.now() + SEARCH_CACHE_TTL_MS, campaigns });
  return campaigns;
}

export async function getCampaign(campaignId: string): Promise<LaunchGoodCampaign | null> {
  // Check mock campaigns first for demo slugs (non-numeric IDs)
  const isNumericId = /^\d+$/.test(campaignId);
  if (!isLaunchGoodConfigured() || !isNumericId) {
    return MOCK_CAMPAIGNS.find((c) => c.launchgoodCampaignId === campaignId) ?? MOCK_CAMPAIGNS[0] ?? null;
  }

  // Check 10-minute PostgreSQL campaign_cache
  const [cached] = await db
    .select()
    .from(campaignCacheTable)
    .where(eq(campaignCacheTable.launchgoodCampaignId, campaignId))
    .limit(1);

  if (cached && Date.now() - cached.fetchedAt.getTime() < CAMPAIGN_CACHE_TTL_MS) {
    return {
      launchgoodCampaignId: cached.launchgoodCampaignId,
      title: cached.title,
      organisation: cached.organisation,
      currency: cached.currency,
      raisedMinor: cached.raisedMinor,
      goalMinor: cached.goalMinor,
      url: cached.url,
    };
  }

  try {
    const token = await getAccessToken();
    const res = await fetch(`${LAUNCHGOOD_API_BASE}/campaigns/${encodeURIComponent(campaignId)}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    });

    if (!res.ok) {
      if (cached) {
        return {
          launchgoodCampaignId: cached.launchgoodCampaignId,
          title: cached.title,
          organisation: cached.organisation,
          currency: cached.currency,
          raisedMinor: cached.raisedMinor,
          goalMinor: cached.goalMinor,
          url: cached.url,
        };
      }
      return null;
    }

    const raw = (await res.json()) as RawLaunchGoodCampaign;
    const mapped = mapApiCampaign(raw);

    await db
      .insert(campaignCacheTable)
      .values({
        launchgoodCampaignId: mapped.launchgoodCampaignId,
        title: mapped.title,
        organisation: mapped.organisation,
        currency: mapped.currency,
        raisedMinor: mapped.raisedMinor,
        goalMinor: mapped.goalMinor,
        url: mapped.url,
        publicDonors: [],
        fetchedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: campaignCacheTable.launchgoodCampaignId,
        set: {
          title: mapped.title,
          organisation: mapped.organisation,
          currency: mapped.currency,
          raisedMinor: mapped.raisedMinor,
          goalMinor: mapped.goalMinor,
          url: mapped.url,
          fetchedAt: new Date(),
        },
      });

    return mapped;
  } catch {
    if (cached) {
      return {
        launchgoodCampaignId: cached.launchgoodCampaignId,
        title: cached.title,
        organisation: cached.organisation,
        currency: cached.currency,
        raisedMinor: cached.raisedMinor,
        goalMinor: cached.goalMinor,
        url: cached.url,
      };
    }
    return null;
  }
}

const donorCache = new Map<string, { expiresAtMs: number; donors: LaunchGoodDonor[] }>();
const DONOR_CACHE_TTL_MS = 60 * 1000; // short: also used to spot a sponsor's donation after they give

/**
 * Public donors of a campaign, newest first, exactly as LaunchGood publishes them (name as text,
 * anonymous stays anonymous, hidden amounts stay null). thumbnailUrl is never read (Rule 1).
 */
export async function getPublicDonors(campaignId: string, opts: { fresh?: boolean; limit?: number } = {}): Promise<LaunchGoodDonor[]> {
  if (!(/^\d+$/.test(campaignId) && isLaunchGoodConfigured())) {
    return [...(simulatedDonors.get(campaignId) ?? []), ...MOCK_DONORS];
  }
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100);
  const key = `${campaignId}:${limit}`;
  const cached = donorCache.get(key);
  if (!opts.fresh && cached && Date.now() < cached.expiresAtMs) return cached.donors;
  try {
    const token = await getAccessToken();
    const res = await fetch(
      `${LAUNCHGOOD_API_BASE}/campaigns/${encodeURIComponent(campaignId)}/donors?limit=${limit}`,
      { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(10_000) },
    );
    if (!res.ok) throw new Error(`LaunchGood donors ${res.status}`);
    const json = (await res.json()) as {
      data?: { name: string; amount: { amountMinor: number; currency: string } | null; donatedAt: string | null; isAnonymous: boolean }[];
    };
    const donors: LaunchGoodDonor[] = (json.data ?? []).map((d) => ({
      name: d.name,
      amountMinor: d.amount?.amountMinor ?? undefined,
      currency: d.amount?.currency ?? undefined,
      createdAt: d.donatedAt ?? undefined,
      isAnonymous: d.isAnonymous,
    }));
    donorCache.set(key, { expiresAtMs: Date.now() + DONOR_CACHE_TTL_MS, donors });
    return donors;
  } catch {
    return cached?.donors ?? [];
  }
}

export function isMockCampaign(campaignId: string): boolean {
  return !(/^\d+$/.test(campaignId) && isLaunchGoodConfigured());
}

// --- Campaign drafts (POST /campaigns, GET /me/campaigns) ---
// LaunchGood creates API drafts in the account of the person who owns the API app (the Open Seat
// team), never published: the owner finishes and submits them on launchgood.com.

export const DRAFT_CURRENCIES = ["AUD", "CAD", "CHF", "DKK", "EUR", "GBP", "INR", "MYR", "NOK", "NZD", "SEK", "SGD", "USD", "ZAR"] as const;
/** LaunchGood only accepts its own category images as a cover. */
export const DRAFT_COVER_FOOD = "https://launchgood.s3.amazonaws.com/static/aya-campaign-categories/FoodWater.png";

export interface CampaignDraftInput {
  title: string;
  tagline: string;
  description: string;
  goalMinor: number; // whole major units only (LaunchGood refuses fractions)
  currency: string;
  impactCountry: string; // ISO 3166-1 alpha-2
  endDate: string | null; // ISO date-time in the future, or null for none
  idempotencyKey: string;
}

export interface CampaignDraftResult {
  id: string;
  url: string | null;
  status: string;
  sample: boolean;
}

export interface MyCampaignStatus {
  id: string;
  url: string | null;
  status: string;
  raisedMinor: number;
  goalMinor: number;
  currency: string;
  donationCount: number;
}

export class LaunchGoodRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function problemText(body: unknown, status: number): string {
  const b = (body ?? {}) as { title?: string; detail?: string; errors?: Array<{ name?: string; field?: string; message?: string; reason?: string }> };
  const fields = (b.errors ?? []).map((e) => [e.name ?? e.field, e.message ?? e.reason].filter(Boolean).join(": ")).filter(Boolean);
  return [b.detail || b.title || `LaunchGood answered ${status}`, ...fields].join(" · ").slice(0, 400);
}

export async function createCampaignDraft(input: CampaignDraftInput): Promise<CampaignDraftResult> {
  if (!isLaunchGoodConfigured()) {
    // Without credentials nothing is sent anywhere: a clearly marked sample draft
    return { id: `sample-${input.idempotencyKey.slice(0, 8)}`, url: null, status: "not_submitted", sample: true };
  }
  const orgId = process.env["LAUNCHGOOD_ORGANIZATION_ID"]?.trim();
  const accountCountry = (process.env["LAUNCHGOOD_ACCOUNT_COUNTRY"] || "CA").trim().toUpperCase();
  const body: Record<string, unknown> = {
    title: input.title,
    tagline: input.tagline,
    description: input.description,
    goal: { amountMinor: input.goalMinor, currency: input.currency },
    category: "food-water",
    impactCountry: input.impactCountry,
    imageUrl: DRAFT_COVER_FOOD,
    saveAsDraft: true,
    ...(input.endDate ? { endDate: input.endDate } : {}),
    ...(orgId ? { organizationId: orgId } : { accountCountry }),
  };
  const token = await getAccessToken();
  const res = await fetch(`${LAUNCHGOOD_API_BASE}/campaigns`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      "Idempotency-Key": input.idempotencyKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const json = (await res.json().catch(() => null)) as (RawLaunchGoodCampaign & Record<string, unknown>) | null;
  if (res.status === 429) throw new LaunchGoodRateLimited(Number(res.headers.get("Retry-After")) || 3600);
  if (res.status === 403) throw new LaunchGoodRequestError(`LaunchGood refused: ${problemText(json, 403)}. The app needs the "Create campaigns as you" scope.`, 403);
  if (!res.ok || !json?.id) throw new LaunchGoodRequestError(problemText(json, res.status), res.status >= 400 ? res.status : 502);
  return { id: String(json.id), url: json.url ?? null, status: json.status ?? "not_submitted", sample: false };
}

const myCampaignsCache: { expiresAtMs: number; rows: MyCampaignStatus[] } = { expiresAtMs: 0, rows: [] };

/** The app owner's own campaigns, drafts included (one call a minute at most). */
export async function getMyCampaign(id: string): Promise<MyCampaignStatus | null> {
  if (!isLaunchGoodConfigured() || id.startsWith("sample-")) return null;
  if (Date.now() >= myCampaignsCache.expiresAtMs) {
    const token = await getAccessToken();
    const rows: MyCampaignStatus[] = [];
    let offset = 0;
    for (let page = 0; page < 3; page++) {
      const res = await fetch(`${LAUNCHGOOD_API_BASE}/me/campaigns?limit=100&offset=${offset}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        signal: AbortSignal.timeout(12_000),
      });
      if (res.status === 429) throw new LaunchGoodRateLimited(Number(res.headers.get("Retry-After")) || 60);
      if (!res.ok) throw new Error(`LaunchGood /me/campaigns failed (${res.status})`);
      const j = (await res.json()) as { data?: RawLaunchGoodCampaign[]; meta?: { hasMore?: boolean; limit?: number } };
      for (const raw of j.data ?? []) {
        const m = mapApiCampaign(raw);
        rows.push({ id: m.launchgoodCampaignId, url: raw.url ?? null, status: raw.status ?? "not_submitted", raisedMinor: m.raisedMinor ?? 0, goalMinor: m.goalMinor ?? 0, currency: m.currency, donationCount: m.donationCount ?? 0 });
      }
      if (!j.meta?.hasMore) break;
      offset += j.meta?.limit ?? 100;
    }
    myCampaignsCache.rows = rows;
    myCampaignsCache.expiresAtMs = Date.now() + 60_000;
  }
  return myCampaignsCache.rows.find((r) => r.id === id) ?? null;
}
