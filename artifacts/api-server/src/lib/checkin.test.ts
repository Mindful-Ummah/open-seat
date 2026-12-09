import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { newCheckInCode, formatCheckInCode, normaliseCheckInCode, checkInWindowOpen } from "./checkin";

describe("seat pass codes", () => {
  it("makes 6-character codes from letters that can't be misread", () => {
    for (let i = 0; i < 200; i++) {
      const c = newCheckInCode();
      assert.match(c, /^[ACDEFGHJKMNPQRTUVWXY34679]{6}$/);
    }
  });

  it("formats and reads back codes however they are typed", () => {
    assert.equal(formatCheckInCode("EAVFXN"), "EAV-FXN");
    assert.equal(normaliseCheckInCode("eav-fxn"), "EAVFXN");
    assert.equal(normaliseCheckInCode(" EAV FXN "), "EAVFXN");
    assert.equal(normaliseCheckInCode("EAV-FX"), null);
    assert.equal(normaliseCheckInCode("OIL-0Z1"), null);
    assert.equal(normaliseCheckInCode(42), null);
  });

  it("opens check-in only around the table's date", () => {
    const now = new Date("2026-12-09T22:00:00Z");
    assert.equal(checkInWindowOpen("2026-12-09", now), true);
    assert.equal(checkInWindowOpen("2026-12-10", now), true);
    assert.equal(checkInWindowOpen("2026-12-08", now), true);
    assert.equal(checkInWindowOpen("2026-12-12", now), false);
    assert.equal(checkInWindowOpen("2026-12-01", now), false);
  });
});
