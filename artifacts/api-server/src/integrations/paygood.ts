export type DonationMode = "paygood_sandbox" | "launchgood_link" | "paygood_live" | "mock";

export function getDonationMode(): DonationMode {
  const raw = process.env["DONATION_MODE"];
  if (
    raw === "paygood_sandbox" ||
    raw === "launchgood_link" ||
    raw === "paygood_live" ||
    raw === "mock"
  ) {
    return raw;
  }
  return "mock";
}

export function isPayGoodConfigured(): boolean {
  return Boolean(process.env["PAYGOOD_API_KEY"]);
}

export async function createCheckout(params: {
  seats: number;
  amountMinor: number;
  currency: string;
  partnerId: string;
  returnUrl: string;
}): Promise<{ checkoutUrl: string; reference: string; isTest: boolean }> {
  const mode = getDonationMode();
  const ref = `pg_mock_${Date.now()}`;
  return {
    checkoutUrl: `${params.returnUrl}?ref=${ref}&seats=${params.seats}`,
    reference: ref,
    isTest: mode !== "paygood_live",
  };
}

export async function createSubscription(params: {
  seatsPerNight: number;
  endDate: string;
}): Promise<{ subscriptionId: string; isTest: boolean }> {
  return {
    subscriptionId: `pg_sub_mock_${Date.now()}_${params.seatsPerNight}`,
    isTest: getDonationMode() !== "paygood_live",
  };
}

export async function cancelSubscription(_subscriptionId: string): Promise<{ cancelled: boolean }> {
  return { cancelled: true };
}
