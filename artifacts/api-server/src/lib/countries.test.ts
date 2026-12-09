import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { countryCode } from "./countries";

describe("countryCode", () => {
  it("turns country names into ISO codes", () => {
    assert.equal(countryCode("Canada"), "CA");
    assert.equal(countryCode("united kingdom"), "GB");
    assert.equal(countryCode("USA"), "US");
    assert.equal(countryCode("Saudi Arabia"), "SA");
    assert.equal(countryCode("ca"), "CA");
    assert.equal(countryCode("Atlantis"), null);
  });
});
