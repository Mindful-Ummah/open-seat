import crypto from "node:crypto";

export type DonationMode = "paygood_sandbox" | "launchgood_link" | "paygood_live" | "mock";

const PAYGOOD_SANDBOX_BASE = "https://api-sandbox.paygood.co";
const PAYGOOD_LIVE_BASE = "https://api.paygood.co";

export function isPayGoodConfigured(): boolean {
  return Boolean(process.env["PAYGOOD_API_KEY"]);
}

export function getPayGoodMerchantId(): string | null {
  const mid = process.env["PAYGOOD_MERCHANT_ID"]?.trim();
  const key = process.env["PAYGOOD_API_KEY"]?.trim();
  if (!mid || mid === key) return null;
  return mid;
}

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
  return isPayGoodConfigured() ? "paygood_sandbox" : "mock";
}

function getBaseUrl(mode: DonationMode): string {
  return mode === "paygood_live" ? PAYGOOD_LIVE_BASE : PAYGOOD_SANDBOX_BASE;
}

export async function createCheckout(params: {
  seats: number;
  amountMinor: number;
  currency: string;
  partnerId: string;
  returnUrl: string;
  sponsorName?: string;
  sponsorEmail?: string;
}): Promise<{ checkoutUrl: string; reference: string; isTest: boolean }> {
  const mode = getDonationMode();
  const isTest = mode !== "paygood_live";
  const apiKey = process.env["PAYGOOD_API_KEY"];
  const merchantId = getPayGoodMerchantId();

  // If both PAYGOOD_API_KEY and a valid PAYGOOD_MERCHANT_ID (mer_...) are configured,
  // create a real PayGood customer + invoice in Sandbox/Live.
  if (apiKey && merchantId && (mode === "paygood_sandbox" || mode === "paygood_live")) {
    const base = getBaseUrl(mode);
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    };

    try {
      const custIdem = `os-cust-${crypto.randomUUID()}`;
      const custRes = await fetch(`${base}/merchants/${encodeURIComponent(merchantId)}/customers`, {
        method: "POST",
        headers: { ...headers, "Idempotency-Key": custIdem },
        body: JSON.stringify({
          entityType: "individual",
          firstName: params.sponsorName || "Open Seat",
          lastName: "Supporter",
          email: params.sponsorEmail || "supporter@openseat.local",
        }),
      });

      if (custRes.ok) {
        const custJson = (await custRes.json()) as { customerId?: string; id?: string };
        const customerId = custJson.customerId || custJson.id;

        if (customerId) {
          const invIdem = `os-inv-${crypto.randomUUID()}`;
          const invRes = await fetch(`${base}/invoices`, {
            method: "POST",
            headers: { ...headers, "Idempotency-Key": invIdem },
            body: JSON.stringify({
              merchantId,
              customerId,
              currency: (params.currency || "USD").toUpperCase(),
              lineItems: [
                {
                  type: "manual_adjustment",
                  description: `Open Seat virtual iftar (${params.seats} seat${params.seats === 1 ? "" : "s"})`,
                  amount: params.amountMinor,
                },
              ],
            }),
          });

          if (invRes.ok) {
            const invJson = (await invRes.json()) as { invoiceId?: string; id?: string; hostedUrl?: string };
            const ref = invJson.invoiceId || invJson.id || `pg_sbx_${Date.now()}`;
            return {
              checkoutUrl: invJson.hostedUrl || `${params.returnUrl}?ref=${encodeURIComponent(ref)}&seats=${params.seats}`,
              reference: ref,
              isTest,
            };
          }
        }
      }
    } catch {
      // Fall through cleanly to sandbox reference below if PayGood Sandbox is unreachable
    }
  }

  const ref = isPayGoodConfigured() ? `pg_sbx_${Date.now()}` : `pg_mock_${Date.now()}`;
  return {
    checkoutUrl: `${params.returnUrl}?ref=${ref}&seats=${params.seats}`,
    reference: ref,
    isTest,
  };
}

export async function createSubscription(params: {
  seatsPerNight: number;
  endDate: string;
}): Promise<{ subscriptionId: string; isTest: boolean }> {
  const prefix = isPayGoodConfigured() ? "pg_sub_sbx" : "pg_sub_mock";
  return {
    subscriptionId: `${prefix}_${Date.now()}_${params.seatsPerNight}`,
    isTest: getDonationMode() !== "paygood_live",
  };
}

export async function cancelSubscription(_subscriptionId: string): Promise<{ cancelled: boolean }> {
  return { cancelled: true };
}
