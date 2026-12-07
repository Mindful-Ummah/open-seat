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
}

export interface LaunchGoodDonor {
  name: string;
  amountMinor?: number;
  createdAt?: string;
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

const MOCK_DONORS: LaunchGoodDonor[] = [
  { name: "Amina K.", amountMinor: 2000, createdAt: "2026-12-07T15:10:00Z" },
  { name: "Tariq M.", amountMinor: 4000, createdAt: "2026-12-07T14:25:00Z" },
  { name: "Supporter", amountMinor: 1000, createdAt: "2026-12-07T12:40:00Z" },
  { name: "Yusuf H.", amountMinor: 2500, createdAt: "2026-12-07T10:15:00Z" },
];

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
  };
}

export async function searchCampaigns(query: string, limit = 12): Promise<LaunchGoodCampaign[]> {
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

  const cacheKey = `${trimmed.toLowerCase()}::${limit}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAtMs) {
    return cached.campaigns;
  }

  const token = await getAccessToken();
  const params = new URLSearchParams({ limit: String(Math.min(Math.max(limit, 1), 25)) });
  if (trimmed) params.set("q", trimmed);

  const res = await fetch(`${LAUNCHGOOD_API_BASE}/campaigns?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });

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

export async function getPublicDonors(campaignId: string): Promise<LaunchGoodDonor[]> {
  if (/^\d+$/.test(campaignId) && isLaunchGoodConfigured()) {
    return [];
  }
  return MOCK_DONORS;
}
