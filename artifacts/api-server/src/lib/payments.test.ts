import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { verifyWebhookSignature, signWebhook } from "../integrations/paygood";
import { donorMatchesPledge } from "./payments";

describe("PayGood webhook signatures", () => {
  // Worked example from https://docs.paygood.com/guides/webhooks#verifying-signatures
  const example = {
    secret: "whsec_test_secret",
    deliveryId: "whkdel_test123",
    timestamp: "1700000000",
    rawBody: '{"id":"whkdel_test123","type":"payments.PaymentCreated"}',
    header: "v1=6401d585e0d121ac2d91c3635c85946ac2faa3b18eff32ae538089a04b66097a",
  };

  it("accepts the documented worked example", () => {
    const r = verifyWebhookSignature({
      rawBody: example.rawBody,
      deliveryId: example.deliveryId,
      timestamp: example.timestamp,
      signatureHeader: example.header,
      secret: example.secret,
      nowMs: 1700000000 * 1000 + 30_000,
    });
    assert.deepEqual(r, { valid: true });
    assert.equal(signWebhook(example.rawBody, example.deliveryId, example.timestamp, example.secret), example.header);
  });

  it("rejects a tampered body, a wrong secret, and a stale timestamp", () => {
    const base = {
      deliveryId: example.deliveryId,
      timestamp: example.timestamp,
      signatureHeader: example.header,
      nowMs: 1700000000 * 1000,
    };
    assert.equal(verifyWebhookSignature({ ...base, rawBody: example.rawBody.replace("Created", "Refunded"), secret: example.secret }).valid, false);
    assert.equal(verifyWebhookSignature({ ...base, rawBody: example.rawBody, secret: "whsec_other" }).valid, false);
    assert.equal(
      verifyWebhookSignature({ ...base, rawBody: example.rawBody, secret: example.secret, nowMs: (1700000000 + 301) * 1000 }).valid,
      false,
    );
    assert.equal(verifyWebhookSignature({ ...base, rawBody: example.rawBody, secret: example.secret, signatureHeader: undefined }).valid, false);
  });
});

describe("LaunchGood public donor matching", () => {
  const pledge = {
    amountMinor: 1500,
    currency: "USD",
    createdAt: new Date("2026-12-07T20:00:00Z"),
    donorDisplayName: "Bilal A.",
  };

  it("matches the sponsor's display name, same currency, amount covering the pledge, given after the pledge", () => {
    assert.equal(donorMatchesPledge({ name: "Bilal A.", amountMinor: 1500, currency: "USD", createdAt: "2026-12-07T20:03:00Z" }, pledge), true);
    assert.equal(donorMatchesPledge({ name: "bilal a", amountMinor: 2000, currency: "USD", createdAt: "2026-12-07T20:03:00Z" }, pledge), true);
    // Hidden amount: name and time are enough
    assert.equal(donorMatchesPledge({ name: "Bilal A.", createdAt: "2026-12-07T20:03:00Z" }, pledge), true);
  });

  it("does not match other names, smaller amounts, other currencies, anonymous donors or older donations", () => {
    assert.equal(donorMatchesPledge({ name: "Aisha K.", amountMinor: 1500, currency: "USD", createdAt: "2026-12-07T20:03:00Z" }, pledge), false);
    assert.equal(donorMatchesPledge({ name: "Bilal A.", amountMinor: 1000, currency: "USD", createdAt: "2026-12-07T20:03:00Z" }, pledge), false);
    assert.equal(donorMatchesPledge({ name: "Bilal A.", amountMinor: 1500, currency: "GBP", createdAt: "2026-12-07T20:03:00Z" }, pledge), false);
    assert.equal(donorMatchesPledge({ name: "An Anonymous kind soul", amountMinor: 1500, currency: "USD", createdAt: "2026-12-07T20:03:00Z" }, pledge), false);
    assert.equal(donorMatchesPledge({ name: "Bilal A.", amountMinor: 1500, currency: "USD", createdAt: "2026-12-07T19:00:00Z" }, pledge), false);
  });
});
