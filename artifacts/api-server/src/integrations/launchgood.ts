export interface LaunchGoodCampaign {
  launchgoodCampaignId: string;
  title: string;
  organisation: string;
  currency: string;
  raisedMinor: number;
  goalMinor: number;
  url: string;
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
  },
  {
    launchgoodCampaignId: "lg-nairobi-iftar-2026",
    title: "Feed Fasting Students & Elders in Nairobi",
    organisation: "East Africa Iftar Initiative",
    currency: "CAD",
    raisedMinor: 512000,
    goalMinor: 1000000,
    url: "https://www.launchgood.com/campaign/feed_fasting_nairobi",
  },
];

const MOCK_DONORS: LaunchGoodDonor[] = [
  { name: "Amina K.", amountMinor: 2000, createdAt: "2026-12-07T15:10:00Z" },
  { name: "Tariq M.", amountMinor: 4000, createdAt: "2026-12-07T14:25:00Z" },
  { name: "Supporter", amountMinor: 1000, createdAt: "2026-12-07T12:40:00Z" },
  { name: "Yusuf H.", amountMinor: 2500, createdAt: "2026-12-07T10:15:00Z" },
];

export function isLaunchGoodConfigured(): boolean {
  return Boolean(process.env["LAUNCHGOOD_API_KEY"]);
}

export async function searchCampaigns(query: string): Promise<LaunchGoodCampaign[]> {
  const q = query.trim().toLowerCase();
  if (!q) return MOCK_CAMPAIGNS;
  return MOCK_CAMPAIGNS.filter(
    (c) =>
      c.title.toLowerCase().includes(q) ||
      c.organisation.toLowerCase().includes(q) ||
      c.launchgoodCampaignId.toLowerCase().includes(q),
  );
}

export async function getCampaign(campaignId: string): Promise<LaunchGoodCampaign | null> {
  return MOCK_CAMPAIGNS.find((c) => c.launchgoodCampaignId === campaignId) ?? MOCK_CAMPAIGNS[0] ?? null;
}

export async function getPublicDonors(_campaignId: string): Promise<LaunchGoodDonor[]> {
  return MOCK_DONORS;
}
