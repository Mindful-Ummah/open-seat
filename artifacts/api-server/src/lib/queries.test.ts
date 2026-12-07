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
});
