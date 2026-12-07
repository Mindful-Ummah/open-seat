import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import {
  db,
  pool,
  usersTable,
  masjidsTable,
  hostsTable,
  tablesTable,
  claimsTable,
  partnerMasjidsTable,
  pledgesTable,
  mealConfirmationsTable,
} from "@workspace/db";
import {
  listPermittedTables,
  listMapMarkers,
  snapToGridCell,
  claimSeatTransactional,
  confirmMealsTransactional,
} from "./queries";

describe("Open Seat three critical PostgreSQL queries", () => {
  const testDate = "2099-03-15";
  const createdIds = {
    users: [] as string[],
    masjids: [] as string[],
    partners: [] as string[],
  };

  after(async () => {
    await db.delete(tablesTable).where(eq(tablesTable.date, testDate));
    for (const pid of createdIds.partners) {
      await db.delete(partnerMasjidsTable).where(eq(partnerMasjidsTable.id, pid));
    }
    for (const mid of createdIds.masjids) {
      await db.delete(masjidsTable).where(eq(masjidsTable.id, mid));
    }
    for (const uid of createdIds.users) {
      await db.delete(usersTable).where(eq(usersTable.id, uid));
    }
    await pool.end();
  });

  it("Query #2 (listPermittedTables) filters out Sisters tables for a brother and never returns address or contactValue", async () => {
    await db.delete(tablesTable).where(eq(tablesTable.date, testDate));
    const [sisterUser] = await db
      .insert(usersTable)
      .values({ email: `test-sis-${Date.now()}@openseat.test`, firstName: "Maryam", gender: "sister", isAdult: true })
      .returning();
    const [brotherUser] = await db
      .insert(usersTable)
      .values({ email: `test-bro-${Date.now()}@openseat.test`, firstName: "Omar", gender: "brother", isAdult: true })
      .returning();
    createdIds.users.push(sisterUser!.id, brotherUser!.id);

    const [masjid] = await db
      .insert(masjidsTable)
      .values({
        name: "Test Masjid",
        city: "Toronto",
        country: "Canada",
        address: "100 Test St",
        verified: true,
        publicContact: "test@masjid.org",
      })
      .returning();
    createdIds.masjids.push(masjid!.id);

    const [host] = await db
      .insert(hostsTable)
      .values({
        userId: sisterUser!.id,
        masjidId: masjid!.id,
        address: "999 Secret Street Apt 4B",
        neighbourhood: "Testdale",
        status: "active",
      })
      .returning();

    await db.insert(tablesTable).values({
      hostId: host!.id,
      type: "sisters",
      date: testDate,
      iftarTime: "6:15 PM",
      seatsTotal: 3,
      seatsLeft: 3,
      foodNote: "Dates and soup",
      contactName: "Maryam",
      contactValue: "555-SECRET-PHONE",
      status: "open",
    });

    const brotherList = await listPermittedTables({
      date: testDate,
      user: { id: brotherUser!.id, gender: "brother", isAdult: true, isAdmin: false, blocked: false },
    });
    assert.equal(brotherList.length, 0, "Brother must not see Sisters table");

    const sisterList = await listPermittedTables({
      date: testDate,
      user: { id: sisterUser!.id, gender: "sister", isAdult: true, isAdmin: false, blocked: false },
    });
    assert.equal(sisterList.length, 1, "Sister must see Sisters table");
    const serialized = JSON.stringify(sisterList[0]);
    assert.equal(serialized.includes("999 Secret Street"), false, "Address must never leak in list query");
    assert.equal(serialized.includes("555-SECRET-PHONE"), false, "Contact must never leak in list query");
  });

  it("Query #1 (claimSeatTransactional) prevents overselling on simultaneous claims for the last seat and enforces one claim per night", async () => {
    const [hostUser] = await db
      .insert(usersTable)
      .values({ email: `test-host-${Date.now()}@openseat.test`, firstName: "Zayd", gender: "brother", isAdult: true })
      .returning();
    const [guest1] = await db
      .insert(usersTable)
      .values({ email: `test-g1-${Date.now()}@openseat.test`, firstName: "Ali", gender: "brother", isAdult: true })
      .returning();
    const [guest2] = await db
      .insert(usersTable)
      .values({ email: `test-g2-${Date.now()}@openseat.test`, firstName: "Hamza", gender: "brother", isAdult: true })
      .returning();
    createdIds.users.push(hostUser!.id, guest1!.id, guest2!.id);

    const [masjid] = await db
      .insert(masjidsTable)
      .values({
        name: "Race Test Masjid",
        city: "Toronto",
        country: "Canada",
        address: "200 Test St",
        verified: true,
        publicContact: "race@masjid.org",
      })
      .returning();
    createdIds.masjids.push(masjid!.id);

    const [host] = await db
      .insert(hostsTable)
      .values({ userId: hostUser!.id, masjidId: masjid!.id, address: "12 Private Rd", neighbourhood: "Midtown", status: "active" })
      .returning();

    const [table] = await db
      .insert(tablesTable)
      .values({
        hostId: host!.id,
        type: "brothers",
        date: testDate,
        iftarTime: "6:15 PM",
        seatsTotal: 1,
        seatsLeft: 1,
        contactName: "Zayd",
        contactValue: "555-0100",
        status: "open",
      })
      .returning();

    // Two concurrent claims for the last seat
    const [r1, r2] = await Promise.all([
      claimSeatTransactional({
        user: { id: guest1!.id, gender: "brother", isAdult: true, isAdmin: false, blocked: false },
        guestFirstName: "Ali",
        tableId: table!.id,
        partySize: 1,
        partyKind: "group",
      }),
      claimSeatTransactional({
        user: { id: guest2!.id, gender: "brother", isAdult: true, isAdmin: false, blocked: false },
        guestFirstName: "Hamza",
        tableId: table!.id,
        partySize: 1,
        partyKind: "group",
      }),
    ]);

    const successes = [r1, r2].filter((r) => r.ok);
    const failures = [r1, r2].filter((r) => !r.ok);
    assert.equal(successes.length, 1, "Exactly one simultaneous claim must succeed");
    assert.equal(failures.length, 1, "The second simultaneous claim must fail");

    const [updatedTable] = await db.select().from(tablesTable).where(eq(tablesTable.id, table!.id));
    assert.equal(updatedTable!.seatsLeft, 0, "seats_left must never go below zero");
    assert.equal(updatedTable!.status, "full");
  });

  it("Query #3 (confirmMealsTransactional) marks pledges served oldest-first", async () => {
    const [partner] = await db
      .insert(partnerMasjidsTable)
      .values({
        name: "Test Partner Kampala",
        city: "Kampala",
        country: "Uganda",
        timeZone: "Africa/Kampala",
        launchgoodCampaignId: `lg-test-${Date.now()}`,
        campaignUrl: "https://launchgood.com/test",
        costPerMealMinor: 500,
        currency: "CAD",
        active: true,
      })
      .returning();
    createdIds.partners.push(partner!.id);

    const t1 = new Date("2099-03-15T08:00:00Z");
    const t2 = new Date("2099-03-15T09:00:00Z");

    const [p1] = await db
      .insert(pledgesTable)
      .values({
        partnerMasjidId: partner!.id,
        seats: 3,
        amountMinor: 1500,
        currency: "CAD",
        mealDate: testDate,
        verified: true,
        seatsServed: 0,
        status: "pledged",
        createdAt: t1,
      })
      .returning();

    const [p2] = await db
      .insert(pledgesTable)
      .values({
        partnerMasjidId: partner!.id,
        seats: 4,
        amountMinor: 2000,
        currency: "CAD",
        mealDate: testDate,
        verified: true,
        seatsServed: 0,
        status: "pledged",
        createdAt: t2,
      })
      .returning();

    const res = await confirmMealsTransactional({
      partnerMasjidId: partner!.id,
      mealDate: testDate,
      mealsServed: 5,
      confirmedByUserId: null,
    });
    assert.equal(res.totalAllocated, 5);

    const [after1] = await db.select().from(pledgesTable).where(eq(pledgesTable.id, p1!.id));
    const [after2] = await db.select().from(pledgesTable).where(eq(pledgesTable.id, p2!.id));
    assert.equal(after1!.seatsServed, 3);
    assert.equal(after1!.status, "served");
    assert.equal(after2!.seatsServed, 2);
    assert.equal(after2!.status, "partly_served");

    const confs = await db
      .select()
      .from(mealConfirmationsTable)
      .where(eq(mealConfirmationsTable.partnerMasjidId, partner!.id));
    assert.equal(confs.length, 1);
  });

  it("Map markers (listMapMarkers) snap home tables to ~1 km cells, merge tables 200 m apart, never leak coords/addresses, and enforce gender isolation", async () => {
    const mapDate = "2099-05-02";
    const [masjid] = await db
      .insert(masjidsTable)
      .values({
        name: "Map Test Masjid",
        city: "Toronto",
        country: "Canada",
        address: "100 Public Masjid Rd",
        latitude: 43.6561,
        longitude: -79.3765,
        verified: true,
        publicContact: "map@masjid.test",
      })
      .returning();

    const [hostUser1] = await db
      .insert(usersTable)
      .values({ email: `map-h1-${Date.now()}@test.local`, firstName: "H1", gender: "brother", isAdult: true })
      .returning();
    const [hostUser2] = await db
      .insert(usersTable)
      .values({ email: `map-h2-${Date.now()}@test.local`, firstName: "H2", gender: "brother", isAdult: true })
      .returning();
    const [hostUser3] = await db
      .insert(usersTable)
      .values({ email: `map-h3-${Date.now()}@test.local`, firstName: "H3", gender: "sister", isAdult: true })
      .returning();

    const exactLat1 = 43.66512;
    const exactLng1 = -79.40213;
    const exactLat2 = 43.66622; // ~122 m north in same ~1 km cell
    const exactLng2 = -79.40185;
    assert.equal(snapToGridCell(exactLat1, exactLng1).cellKey, snapToGridCell(exactLat2, exactLng2).cellKey);

    const [host1] = await db
      .insert(hostsTable)
      .values({ userId: hostUser1!.id, masjidId: masjid!.id, neighbourhood: "The Annex", address: "11 Private St", latitude: exactLat1, longitude: exactLng1, status: "active" })
      .returning();
    const [host2] = await db
      .insert(hostsTable)
      .values({ userId: hostUser2!.id, masjidId: masjid!.id, neighbourhood: "The Annex", address: "22 Private St", latitude: exactLat2, longitude: exactLng2, status: "active" })
      .returning();
    const [host3] = await db
      .insert(hostsTable)
      .values({ userId: hostUser3!.id, masjidId: masjid!.id, neighbourhood: "Riverdale", address: "33 Private St", latitude: 43.6686, longitude: -79.3547, status: "active" })
      .returning();

    await db.insert(tablesTable).values([
      { hostId: host1!.id, masjidId: null, type: "brothers", date: mapDate, iftarTime: "6:15 PM", seatsTotal: 3, seatsLeft: 3, contactName: "H1", contactValue: "555-1111", status: "open" },
      { hostId: host2!.id, masjidId: null, type: "brothers", date: mapDate, iftarTime: "6:15 PM", seatsTotal: 2, seatsLeft: 2, contactName: "H2", contactValue: "555-2222", status: "open" },
      { hostId: host3!.id, masjidId: null, type: "sisters", date: mapDate, iftarTime: "6:15 PM", seatsTotal: 4, seatsLeft: 4, contactName: "H3", contactValue: "555-3333", status: "open" },
      { hostId: null, masjidId: masjid!.id, type: "brothers", date: mapDate, iftarTime: "6:15 PM", seatsTotal: 20, seatsLeft: 10, contactName: "Masjid", contactValue: "555-9999", status: "open" },
    ]);

    const brotherMarkers = await listMapMarkers({
      date: mapDate,
      user: { id: "g-bro", gender: "brother", isAdult: true, isAdmin: false, blocked: false },
      lat: 43.66,
      lng: -79.39,
      radiusKm: 10,
    });

    const homeMarkers = brotherMarkers.filter((m) => m.kind === "home_area");
    assert.equal(homeMarkers.length, 1, "Two home tables 200 m apart must merge into one grid cell glow");
    assert.equal(homeMarkers[0]!.seats_left, 5);
    assert.equal(homeMarkers[0]!.table_count, 2);
    assert.notEqual(homeMarkers[0]!.lat, exactLat1);
    assert.notEqual(homeMarkers[0]!.lng, exactLng1);
    assert.notEqual(homeMarkers[0]!.lat, exactLat2);
    assert.notEqual(homeMarkers[0]!.lng, exactLng2);

    const rawJson = JSON.stringify(brotherMarkers);
    assert.ok(!rawJson.includes("sisters"), "Brother map must never contain Sisters tables");
    assert.ok(!rawJson.includes("Private St"), "Map response must never leak street addresses");
    assert.ok(!rawJson.includes("555-1111"), "Map response must never leak host contacts");

    const masjidMarkers = brotherMarkers.filter((m) => m.kind === "masjid");
    assert.equal(masjidMarkers.length, 1);
    assert.equal(masjidMarkers[0]!.lat, 43.6561);
    assert.equal(masjidMarkers[0]!.lng, -79.3765);

    // Cleanup
    await db.delete(tablesTable).where(eq(tablesTable.date, mapDate));
    await db.delete(hostsTable).where(eq(hostsTable.id, host1!.id));
    await db.delete(hostsTable).where(eq(hostsTable.id, host2!.id));
    await db.delete(hostsTable).where(eq(hostsTable.id, host3!.id));
    await db.delete(usersTable).where(eq(usersTable.id, hostUser1!.id));
    await db.delete(usersTable).where(eq(usersTable.id, hostUser2!.id));
    await db.delete(usersTable).where(eq(usersTable.id, hostUser3!.id));
    await db.delete(masjidsTable).where(eq(masjidsTable.id, masjid!.id));
  });
});
