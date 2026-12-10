import crypto from "node:crypto";

/**
 * PayGood (https://docs.paygood.com) — server-side only; the browser never sees the key.
 *
 * Virtual seats are paid through a PayGood hosted invoice checkout:
 *   1. POST /merchants/{merchantId}/customers         → customerId
 *   2. POST /invoices  (manual_adjustment line)        → invoiceId (draft)
 *   3. POST /invoices/{id}/send                        → issued, returns checkoutUrl (hosted pay page)
 *   4. Donor pays on PayGood's checkout page
 *   5. PayGood POSTs `invoices.InvoicePaid` to /api/webhooks/paygood (HMAC signed), or we poll
 *      GET /invoices/{id} — only then does the pledge count as a seat.
 *
 * Secrets: PAYGOOD_API_KEY (Bearer), PAYGOOD_MERCHANT_ID (mer_…), optional PAYGOOD_WEBHOOK_SECRET
 * (otherwise the secret returned when an admin registers the webhook is stored in integration_settings).
 */

export type DonationMode = "paygood_sandbox" | "launchgood_link" | "paygood_live" | "mock";

const PAYGOOD_SANDBOX_BASE = "https://api-sandbox.paygood.co";
const PAYGOOD_LIVE_BASE = "https://api.paygood.co";

export const PAYGOOD_WEBHOOK_EVENTS = [
  "invoices.InvoicePaid",
  "invoices.InvoiceSent",
  "payments.PaymentCreated",
  "payments.PaymentDeclined",
  "payments.PaymentRefunded",
] as const;

export class PayGoodError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly code?: string,
  ) {
    super(message);
  }
}

export function isPayGoodConfigured(): boolean {
  return Boolean(process.env["PAYGOOD_API_KEY"]?.trim());
}

export function getPayGoodMerchantId(): string | null {
  const mid = process.env["PAYGOOD_MERCHANT_ID"]?.trim();
  if (!mid || !mid.startsWith("mer_")) return null;
  return mid;
}

/** Both pieces needed to talk to PayGood for real. */
export function isPayGoodReady(): boolean {
  return isPayGoodConfigured() && getPayGoodMerchantId() !== null;
}

export function getDonationMode(): DonationMode {
  const raw = process.env["DONATION_MODE"];
  if (raw === "paygood_sandbox" || raw === "launchgood_link" || raw === "paygood_live" || raw === "mock") {
    return raw;
  }
  return isPayGoodConfigured() ? "paygood_sandbox" : "mock";
}

export function getApiBase(mode: DonationMode = getDonationMode()): string {
  return mode === "paygood_live" ? PAYGOOD_LIVE_BASE : PAYGOOD_SANDBOX_BASE;
}

export const SUPPORTED_CURRENCIES = new Set(["USD", "CAD"]);

async function call<T>(path: string, init: { method?: string; body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
  const key = process.env["PAYGOOD_API_KEY"]?.trim();
  if (!key) throw new PayGoodError("PAYGOOD_API_KEY is not set.");
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    Accept: "application/json",
  };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(`${getApiBase()}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new PayGoodError(`PayGood is not reachable (${err instanceof Error ? err.message : "network error"}).`);
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const j = (json ?? {}) as { message?: unknown; code?: string };
    const msg = Array.isArray(j.message) ? j.message.join("; ") : typeof j.message === "string" ? j.message : text.slice(0, 200);
    throw new PayGoodError(`PayGood ${init.method ?? "GET"} ${path.split("?")[0]} failed (${res.status}): ${msg}`, res.status, j.code);
  }
  return json as T;
}

export interface InvoiceCheckout {
  invoiceId: string;
  invoiceNumber: string | null;
  customerId: string;
  checkoutUrl: string;
  status: string;
}

/**
 * Creates the customer and invoice for a pledge, issues it, and returns PayGood's hosted checkout URL.
 * The pledge id goes into invoice metadata so webhooks map straight back to it.
 */
export async function createInvoiceCheckout(params: {
  pledgeId: string;
  seats: number;
  amountMinor: number;
  currency: string;
  partnerName: string;
  partnerCity: string;
  mealDate: string;
  sponsorFirstName: string;
  /** The person's own last name when we have one (PayGood requires one, so "Sponsor" stands in). */
  sponsorLastName?: string | null;
  customerEmail: string;
  /** Overrides for things other than virtual seats (e.g. sponsoring a masjid's iftar night). */
  description?: string;
  notes?: string;
  metadata?: Record<string, string>;
}): Promise<InvoiceCheckout> {
  const merchantId = getPayGoodMerchantId();
  if (!merchantId) throw new PayGoodError("PAYGOOD_MERCHANT_ID (mer_…) is not set.");
  const currency = params.currency.toUpperCase();
  if (!SUPPORTED_CURRENCIES.has(currency)) {
    throw new PayGoodError(`PayGood checkout supports USD and CAD; this partner's campaign is in ${currency}.`);
  }

  const customer = await call<{ customerId?: string; id?: string }>(
    `/merchants/${encodeURIComponent(merchantId)}/customers`,
    {
      method: "POST",
      idempotencyKey: `os-cust-${params.pledgeId}`,
      body: {
        entityType: "individual",
        firstName: params.sponsorFirstName || "Open Seat",
        lastName: params.sponsorLastName?.trim() || "Sponsor",
        email: params.customerEmail,
      },
    },
  );
  const customerId = customer.customerId || customer.id;
  if (!customerId) throw new PayGoodError("PayGood did not return a customer id.");

  const seatsLabel = `${params.seats} iftar meal${params.seats === 1 ? "" : "s"}`;
  const invoice = await call<{ invoiceId: string; invoiceNumber?: string; status: string }>(`/invoices`, {
    method: "POST",
    idempotencyKey: `os-inv-${params.pledgeId}`,
    body: {
      merchantId,
      customerId,
      currency,
      lineItems: [
        {
          kind: "manual_adjustment",
          description: params.description ?? `Open Seat virtual seats · ${seatsLabel} at ${params.partnerName}, ${params.partnerCity} (${params.mealDate}) · sadaqah`,
          amount: params.amountMinor,
          quantity: 1,
        },
      ],
      // Card only: bank debits (ACH/EFT) settle in days and can be returned, and a US bank can't pay a CAD invoice.
      // A seat for tonight's iftar should be confirmed in seconds.
      acceptedPaymentMethods: ["card"],
      notes: params.notes ?? "Each virtual seat is one iftar meal. It shows as served only after the partner masjid confirms meals served.",
      metadata: params.metadata ?? { openSeatPledgeId: params.pledgeId, seats: String(params.seats) },
    },
  });

  const sent = await call<{ invoiceId: string; invoiceNumber?: string; status: string; checkoutUrl?: string }>(
    `/invoices/${encodeURIComponent(invoice.invoiceId)}/send`,
    {
      method: "POST",
      idempotencyKey: `os-send-${params.pledgeId}`,
      body: { merchantId },
    },
  );
  if (!sent.checkoutUrl) throw new PayGoodError("PayGood issued the invoice but returned no checkout URL.");

  return {
    invoiceId: invoice.invoiceId,
    invoiceNumber: sent.invoiceNumber ?? invoice.invoiceNumber ?? null,
    customerId,
    checkoutUrl: sent.checkoutUrl,
    status: sent.status,
  };
}

export interface InvoiceState {
  invoiceId: string;
  invoiceNumber: string | null;
  status: "draft" | "issued" | "partially_paid" | "paid" | "void" | string;
  amountPaidMinor: number;
  amountRemainingMinor: number;
  currency: string;
  paidAt: string | null;
}

/**
 * Status checks are polled (the app asks every few seconds while a checkout is open, and the
 * background reconciler runs too), so they are rationed: one call per invoice every few seconds,
 * and a pause after PayGood answers 429, so checks don't get throttled.
 */
const INVOICE_FRESH_MS = 3_000;
const RATE_LIMIT_PAUSE_MS = 30_000;
const invoiceCache = new Map<string, { at: number; value: InvoiceState }>();
let rateLimitedUntil = 0;

export async function getInvoice(invoiceId: string, opts: { fresh?: boolean } = {}): Promise<InvoiceState> {
  const cached = invoiceCache.get(invoiceId);
  if (!opts.fresh && cached && Date.now() - cached.at < INVOICE_FRESH_MS) return cached.value;
  if (Date.now() < rateLimitedUntil) {
    if (cached) return cached.value;
    throw new PayGoodError("PayGood asked us to slow down; trying again shortly.", 429, "too_many_requests");
  }
  try {
    const value = await fetchInvoice(invoiceId);
    invoiceCache.set(invoiceId, { at: Date.now(), value });
    if (invoiceCache.size > 500) invoiceCache.delete(invoiceCache.keys().next().value!);
    return value;
  } catch (err) {
    if (err instanceof PayGoodError && err.status === 429) rateLimitedUntil = Date.now() + RATE_LIMIT_PAUSE_MS;
    throw err;
  }
}

async function fetchInvoice(invoiceId: string): Promise<InvoiceState> {
  const merchantId = getPayGoodMerchantId();
  if (!merchantId) throw new PayGoodError("PAYGOOD_MERCHANT_ID (mer_…) is not set.");
  const q = `?merchantId=${encodeURIComponent(merchantId)}`;
  const inv = await call<{
    invoiceId: string;
    invoiceNumber?: string;
    status: string;
    currency: string;
    amountPaid?: { amount: number };
    amountRemaining?: { amount: number };
    paidAt?: string | null;
  }>(`/invoices/${encodeURIComponent(invoiceId)}${q}`);
  return {
    invoiceId: inv.invoiceId,
    invoiceNumber: inv.invoiceNumber ?? null,
    status: inv.status,
    amountPaidMinor: inv.amountPaid?.amount ?? 0,
    amountRemainingMinor: inv.amountRemaining?.amount ?? 0,
    currency: inv.currency,
    paidAt: inv.paidAt ?? null,
  };
}

export async function voidInvoice(invoiceId: string): Promise<void> {
  const merchantId = getPayGoodMerchantId();
  if (!merchantId) return;
  await call(`/invoices/${encodeURIComponent(invoiceId)}/void`, {
    method: "POST",
    idempotencyKey: `os-void-${invoiceId}`,
    body: { merchantId },
  });
}

export interface WebhookEndpoint {
  webhookEndpointId: string;
  url: string;
  status: string;
  eventTypes: string[];
  signingSecret?: string;
}

export async function listWebhookEndpoints(): Promise<WebhookEndpoint[]> {
  const merchantId = getPayGoodMerchantId();
  if (!merchantId) throw new PayGoodError("PAYGOOD_MERCHANT_ID (mer_…) is not set.");
  const res = await call<{ items?: WebhookEndpoint[]; data?: WebhookEndpoint[] } | WebhookEndpoint[]>(
    `/merchants/${encodeURIComponent(merchantId)}/webhook-endpoints`,
  );
  return Array.isArray(res) ? res : res.items ?? res.data ?? [];
}

/** Registers our endpoint; PayGood returns the signing secret only on creation (or rotation). */
export async function registerWebhookEndpoint(url: string): Promise<WebhookEndpoint> {
  const merchantId = getPayGoodMerchantId();
  if (!merchantId) throw new PayGoodError("PAYGOOD_MERCHANT_ID (mer_…) is not set.");
  if (!url.startsWith("https://")) {
    throw new PayGoodError("PayGood only delivers webhooks to public https:// URLs (use the deployed Replit URL).");
  }
  const existing = (await listWebhookEndpoints()).find((e) => e.url === url && e.status !== "deleted");
  if (existing) {
    // We cannot read an old secret back, so rotate to get a fresh one we can store.
    const rotated = await call<WebhookEndpoint>(
      `/merchants/${encodeURIComponent(merchantId)}/webhook-endpoints/${encodeURIComponent(existing.webhookEndpointId)}/rotate-secret`,
      { method: "POST", idempotencyKey: `os-rotate-${existing.webhookEndpointId}-${Date.now()}` },
    );
    return { ...existing, ...rotated };
  }
  return await call<WebhookEndpoint>(`/merchants/${encodeURIComponent(merchantId)}/webhook-endpoints`, {
    method: "POST",
    idempotencyKey: `os-whk-${crypto.createHash("sha256").update(url).digest("hex").slice(0, 24)}`,
    body: { url, name: "Open Seat virtual seats", eventTypes: [...PAYGOOD_WEBHOOK_EVENTS] },
  });
}

/**
 * Verifies `Merchant-Webhook-Signature: v1=<hex>` over `{id}.{timestamp}.{rawBody}` (HMAC-SHA256),
 * rejecting deliveries older than five minutes. Constant-time compare.
 */
export function verifyWebhookSignature(params: {
  rawBody: string;
  deliveryId: string | undefined;
  timestamp: string | undefined;
  signatureHeader: string | undefined;
  secret: string;
  nowMs?: number;
}): { valid: boolean; reason?: string } {
  const { rawBody, deliveryId, timestamp, signatureHeader, secret } = params;
  if (!deliveryId || !timestamp || !signatureHeader) return { valid: false, reason: "missing signature headers" };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return { valid: false, reason: "bad timestamp" };
  const now = (params.nowMs ?? Date.now()) / 1000;
  if (Math.abs(now - ts) > 300) return { valid: false, reason: "timestamp outside the 5 minute window" };
  const expected = crypto.createHmac("sha256", secret).update(`${deliveryId}.${timestamp}.${rawBody}`).digest("hex");
  const provided = signatureHeader
    .split(/[ ,]+/)
    .find((v) => v.startsWith("v1="))
    ?.slice(3);
  if (!provided || !/^[0-9a-f]+$/i.test(provided)) return { valid: false, reason: "no v1 signature" };
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(provided, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false, reason: "signature mismatch" };
  return { valid: true };
}

export function signWebhook(rawBody: string, deliveryId: string, timestamp: string, secret: string): string {
  return `v1=${crypto.createHmac("sha256", secret).update(`${deliveryId}.${timestamp}.${rawBody}`).digest("hex")}`;
}

// Nightly sponsorship ("every night until Eid") — kept as test stubs until PayGood subscriptions are wired.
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
