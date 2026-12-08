import { eq } from "drizzle-orm";
import { db, partnerMasjidsTable, type PartnerMasjidRecord } from "@workspace/db";
import { launchgood } from "../integrations";
import type { LaunchGoodCampaign } from "../integrations/launchgood";
import { logger } from "./logger";

const COUNTRY_TZ: Record<string, string> = {
  GB: "Europe/London", UG: "Africa/Kampala", KE: "Africa/Nairobi", SD: "Africa/Khartoum", EG: "Africa/Cairo",
  PS: "Asia/Gaza", SY: "Asia/Damascus", YE: "Asia/Aden", PK: "Asia/Karachi", BD: "Asia/Dhaka", IN: "Asia/Kolkata",
  ID: "Asia/Jakarta", MY: "Asia/Kuala_Lumpur", TR: "Europe/Istanbul", SO: "Africa/Mogadishu", ET: "Africa/Addis_Ababa",
  MW: "Africa/Blantyre", NG: "Africa/Lagos", ZA: "Africa/Johannesburg", LB: "Asia/Beirut", JO: "Asia/Amman",
  SA: "Asia/Riyadh", AE: "Asia/Dubai", CA: "America/Toronto", US: "America/New_York",
};
const US_STATE_TZ: Record<string, string> = {
  CA: "America/Los_Angeles", WA: "America/Los_Angeles", OR: "America/Los_Angeles", NV: "America/Los_Angeles",
  AZ: "America/Phoenix", CO: "America/Denver", UT: "America/Denver", NM: "America/Denver",
  TX: "America/Chicago", IL: "America/Chicago", MN: "America/Chicago", WI: "America/Chicago", MO: "America/Chicago", TN: "America/Chicago",
};

/** Best guess at a campaign's time zone from the location LaunchGood publishes ("Santa Clara, CA, United States"). */
export function timeZoneForCampaign(c: Pick<LaunchGoodCampaign, "location" | "country">): string {
  const parts = (c.location || "").split(",").map((s) => s.trim());
  const country = (c.country || "").toUpperCase();
  if (country === "US" || /united states/i.test(c.location || "")) {
    const state = parts.find((p) => /^[A-Z]{2}$/.test(p));
    return (state && US_STATE_TZ[state]) || "America/New_York";
  }
  return COUNTRY_TZ[country] || "UTC";
}

/** Adds (or re-activates) a partner backed by a LaunchGood campaign. Returns null if the campaign is not found. */
export async function linkLaunchGoodCampaign(
  campaignId: string,
  costPerMealMinor = 500,
): Promise<{ partner: PartnerMasjidRecord; campaign: LaunchGoodCampaign } | null> {
  const campaign = await launchgood.getCampaign(campaignId);
  if (!campaign) return null;
  const [existing] = await db
    .select()
    .from(partnerMasjidsTable)
    .where(eq(partnerMasjidsTable.launchgoodCampaignId, campaign.launchgoodCampaignId))
    .limit(1);
  if (existing) {
    if (existing.active) return { partner: existing, campaign };
    const [updated] = await db.update(partnerMasjidsTable).set({ active: true }).where(eq(partnerMasjidsTable.id, existing.id)).returning();
    return { partner: updated!, campaign };
  }
  const parts = (campaign.location || "").split(",").map((s) => s.trim()).filter(Boolean);
  const [created] = await db
    .insert(partnerMasjidsTable)
    .values({
      name: campaign.organisation || campaign.title,
      city: parts[0] || campaign.country || "Global",
      country: parts[parts.length - 1] && parts.length > 1 ? parts[parts.length - 1]! : campaign.country || "International",
      timeZone: timeZoneForCampaign(campaign),
      launchgoodCampaignId: campaign.launchgoodCampaignId,
      campaignUrl: campaign.url,
      costPerMealMinor,
      currency: campaign.currency || "USD",
      active: true,
    })
    .returning();
  return { partner: created!, campaign };
}

/**
 * With LaunchGood credentials set, make sure one live campaign is linked so the Give page shows
 * real progress and real public donors. Override with LAUNCHGOOD_FEATURED_CAMPAIGN_ID ("" turns it off).
 */
export async function ensureFeaturedCampaign(): Promise<void> {
  const id = process.env["LAUNCHGOOD_FEATURED_CAMPAIGN_ID"] ?? "386381";
  if (!id || !/^\d+$/.test(id) || !launchgood.isLaunchGoodConfigured()) return;
  try {
    const linked = await linkLaunchGoodCampaign(id);
    if (!linked) logger.warn({ campaignId: id }, "Featured LaunchGood campaign not found");
  } catch (err) {
    logger.warn({ err, campaignId: id }, "Could not link the featured LaunchGood campaign");
  }
}
