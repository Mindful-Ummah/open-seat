import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { can, allowedListingTypes, allowedHostTableTypes, type PermissionUser, type PermissionTable } from "./permissions";

const brotherUser: PermissionUser = {
  id: "u-brother",
  gender: "brother",
  isAdult: true,
  isAdmin: false,
  blocked: false,
  activeHostId: "h-brother",
  activeHostStatus: "active",
};

const sisterUser: PermissionUser = {
  id: "u-sister",
  gender: "sister",
  isAdult: true,
  isAdmin: false,
  blocked: false,
  activeHostId: "h-sister",
  activeHostStatus: "active",
};

const unvouchedBrother: PermissionUser = {
  id: "u-unvouched",
  gender: "brother",
  isAdult: true,
  isAdmin: false,
  blocked: false,
  activeHostId: null,
  activeHostStatus: null,
};

const sistersTable: PermissionTable = {
  id: "t-sisters",
  type: "sisters",
  status: "open",
  hostId: "h-sister",
  hostUserId: "u-sister",
  masjidId: null,
  seatsLeft: 3,
};

const brothersTable: PermissionTable = {
  id: "t-brothers",
  type: "brothers",
  status: "open",
  hostId: "h-brother",
  hostUserId: "u-brother",
  masjidId: null,
  seatsLeft: 2,
};

const familyTable: PermissionTable = {
  id: "t-family",
  type: "family",
  status: "open",
  hostId: "h-family",
  hostUserId: "u-family-host",
  masjidId: null,
  seatsLeft: 4,
};

const masjidPublicTable: PermissionTable = {
  id: "t-masjid",
  type: "brothers",
  status: "open",
  hostId: null,
  masjidId: "m-1",
  seatsLeft: 20,
};

describe("Open Seat can(user, action, table) permission engine", () => {
  it("Rule 2 (No free mixing): brother cannot list, view, or claim a Sisters table", () => {
    assert.equal(can(brotherUser, "list", sistersTable).allowed, false);
    assert.equal(can(brotherUser, "view", sistersTable).allowed, false);
    assert.equal(can(brotherUser, "claim", sistersTable, { partyKind: "group", partySize: 1 }).allowed, false);
    assert.deepEqual(allowedListingTypes("brother"), ["brothers", "family"]);
  });

  it("Rule 2 (No free mixing): sister cannot list, view, or claim a Brothers table", () => {
    assert.equal(can(sisterUser, "list", brothersTable).allowed, false);
    assert.equal(can(sisterUser, "view", brothersTable).allowed, false);
    assert.equal(can(sisterUser, "claim", brothersTable, { partyKind: "group", partySize: 1 }).allowed, false);
    assert.deepEqual(allowedListingTypes("sister"), ["sisters", "family"]);
  });

  it("Rule 2: single person cannot claim a Family table; family party of 2+ can", () => {
    assert.equal(can(brotherUser, "claim", familyTable, { partyKind: "group", partySize: 1 }).allowed, false);
    assert.equal(can(brotherUser, "claim", familyTable, { partyKind: "family", partySize: 1 }).allowed, false);
    assert.equal(can(brotherUser, "claim", familyTable, { partyKind: "family", partySize: 2 }).allowed, true);
    assert.equal(can(sisterUser, "claim", familyTable, { partyKind: "family", partySize: 3 }).allowed, true);
  });

  it("Rule 3 (Address privacy): home address stays private until confirmed claim, except for host; masjid address is public", () => {
    assert.equal(can(brotherUser, "reveal_private_details", sistersTable).allowed, false);
    assert.equal(can(sisterUser, "reveal_private_details", brothersTable).allowed, false);
    assert.equal(can(null, "reveal_private_details", brothersTable).allowed, false);
    // Confirmed guest sees address
    assert.equal(can(brotherUser, "reveal_private_details", brothersTable, { hasConfirmedClaim: true }).allowed, true);
    // Host sees own address
    assert.equal(can(sisterUser, "reveal_private_details", sistersTable).allowed, true);
    // Masjid public iftar address is public
    assert.equal(can(null, "reveal_private_details", masjidPublicTable).allowed, true);
  });

  it("Rule 4 (No unvouched home tables): unvouched user cannot post a home table; vouched hosts match gender", () => {
    assert.equal(can(unvouchedBrother, "post_table", null, { targetTableType: "brothers" }).allowed, false);
    assert.equal(can(brotherUser, "post_table", null, { targetTableType: "brothers" }).allowed, true);
    assert.equal(can(brotherUser, "post_table", null, { targetTableType: "sisters" }).allowed, false);
    assert.equal(can(sisterUser, "post_table", null, { targetTableType: "sisters" }).allowed, true);
    assert.equal(can(sisterUser, "post_table", null, { targetTableType: "brothers" }).allowed, false);
    assert.deepEqual(allowedHostTableTypes("sister"), ["sisters", "family"]);
  });

  it("A host cannot claim a seat at their own table", () => {
    const ownTable: PermissionTable = { ...familyTable, hostId: "h-brother", hostUserId: "u-brother" };
    const r = can(brotherUser, "claim", ownTable, { partyKind: "family", partySize: 2 });
    assert.equal(r.allowed, false);
    assert.match(r.reason ?? "", /hosting this table/);
    // Matching only by active host id (hostUserId unknown) is also refused
    const byHostId: PermissionTable = { ...familyTable, hostId: brotherUser.activeHostId ?? "h-brother", hostUserId: null };
    if (brotherUser.activeHostId) {
      assert.equal(can(brotherUser, "claim", byHostId, { partyKind: "family", partySize: 2 }).allowed, false);
    }
  });

  it("Rule 6 (Adults only): minors cannot claim or post tables", () => {
    const minor: PermissionUser = { ...brotherUser, isAdult: false };
    assert.equal(can(minor, "claim", brothersTable, { partyKind: "group", partySize: 1 }).allowed, false);
    assert.equal(can(minor, "post_table", null, { targetTableType: "brothers" }).allowed, false);
  });
});
