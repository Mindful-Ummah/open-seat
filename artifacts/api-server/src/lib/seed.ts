import { and, eq, or } from "drizzle-orm";
import {
  db,
  usersTable,
  masjidsTable,
  iftarNightsTable,
  inviteCodesTable,
  hostsTable,
  tablesTable,
  partnerMasjidsTable,
  contentCardsTable,
} from "@workspace/db";
import { calculateMaghribInZone, getLocalDateString } from "./prayerTime";
import { seedWorldDemoData } from "./seedWorld";
import { ensureFeaturedCampaign } from "./partners";

export const DEMO_USERS = {
  admin: { email: "admin@openseat.app", firstName: "Hussein", gender: "brother" as const, isAdmin: true },
  masjid_admin: { email: "imam@masjidalnoor.org", firstName: "Ibrahim", gender: "brother" as const, isAdmin: false },
  sister_host: { email: "fatima@openseat.app", firstName: "Fatima", gender: "sister" as const, isAdmin: false },
  brother_host: { email: "yusuf@openseat.app", firstName: "Yusuf", gender: "brother" as const, isAdmin: false },
  brother_guest: { email: "bilal@openseat.app", firstName: "Bilal", gender: "brother" as const, isAdmin: false },
  sister_guest: { email: "aisha@openseat.app", firstName: "Aisha", gender: "sister" as const, isAdmin: false },
};

async function upsertUser(u: {
  email: string;
  firstName: string;
  gender: "brother" | "sister";
  isAdmin: boolean;
}) {
  const existing = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, u.email))
    .limit(1);
  if (existing[0]) return existing[0];
  const [created] = await db
    .insert(usersTable)
    .values({
      email: u.email,
      firstName: u.firstName,
      gender: u.gender,
      isAdult: true,
      isAdmin: u.isAdmin,
      blocked: false,
    })
    .returning();
  return created!;
}

export async function seedDemoData(): Promise<{ masjidsCreated: number; tablesCreated: number }> {
  const today = getLocalDateString("America/Toronto");
  const { maghribTime } = calculateMaghribInZone(today, 43.6532, -79.3832, "America/Toronto");

  const adminUser = await upsertUser(DEMO_USERS.admin);
  const masjidAdminUser = await upsertUser(DEMO_USERS.masjid_admin);
  const sisterHostUser = await upsertUser(DEMO_USERS.sister_host);
  const brotherHostUser = await upsertUser(DEMO_USERS.brother_host);
  await upsertUser(DEMO_USERS.brother_guest);
  await upsertUser(DEMO_USERS.sister_guest);

  let masjidsCreated = 0;
  let tablesCreated = 0;

  // 1. Seed verified masjids
  let [masjidNoor] = await db
    .select()
    .from(masjidsTable)
    .where(eq(masjidsTable.name, "Masjid Al-Noor"))
    .limit(1);

  if (!masjidNoor) {
    [masjidNoor] = await db
      .insert(masjidsTable)
      .values({
        name: "Masjid Al-Noor",
        city: "Toronto",
        country: "Canada",
        address: "142 Dundas St E, Toronto, ON",
        latitude: 43.6561,
        longitude: -79.3765,
        verified: true,
        adminUserId: masjidAdminUser.id,
        publicContact: "office@masjidalnoor.org · (416) 555-0142",
      })
      .returning();
    masjidsCreated++;
  }

  let [masjidScarborough] = await db
    .select()
    .from(masjidsTable)
    .where(eq(masjidsTable.name, "Scarborough Islamic Centre"))
    .limit(1);

  if (!masjidScarborough) {
    [masjidScarborough] = await db
      .insert(masjidsTable)
      .values({
        name: "Scarborough Islamic Centre",
        city: "Toronto",
        country: "Canada",
        address: "2810 Eglinton Ave E, Scarborough, ON",
        latitude: 43.7372,
        longitude: -79.2456,
        verified: true,
        adminUserId: masjidAdminUser.id,
        publicContact: "community@scarboroughic.org · (416) 555-0198",
      })
      .returning();
    masjidsCreated++;
  }

  // 1b. Masjid Al-Noor's Ramadan calendar: 30 iftar nights open for sponsorship.
  // Only the nights are seeded. No gifts or sponsor names are ever invented.
  for (let i = 0; i < 30; i++) {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    await db
      .insert(iftarNightsTable)
      .values({ masjidId: masjidNoor!.id, date: d.toISOString().slice(0, 10), costMinor: 45000, currency: "CAD", mealsPlanned: 150 })
      .onConflictDoNothing();
  }

  // 2. Seed invite codes (unused ones ready for Day 1 walkthrough)
  const sampleCodes = [
    { code: "NOOR-2026-A1", masjidId: masjidNoor!.id },
    { code: "NOOR-2026-B2", masjidId: masjidNoor!.id },
    { code: "SCAR-2026-C3", masjidId: masjidScarborough!.id },
  ];
  for (const item of sampleCodes) {
    const exists = await db
      .select({ id: inviteCodesTable.id })
      .from(inviteCodesTable)
      .where(eq(inviteCodesTable.code, item.code))
      .limit(1);
    if (!exists[0]) {
      await db.insert(inviteCodesTable).values({
        masjidId: item.masjidId,
        code: item.code,
      });
    }
  }

  // 3. Seed vouched hosts
  let [sisterHost] = await db
    .select()
    .from(hostsTable)
    .where(eq(hostsTable.userId, sisterHostUser.id))
    .limit(1);
  if (!sisterHost) {
    [sisterHost] = await db
      .insert(hostsTable)
      .values({
        userId: sisterHostUser.id,
        masjidId: masjidNoor!.id,
        householdNote: "Quiet home near Broadview station; sisters and young children welcome.",
        address: "48 Bain Ave, Toronto, ON",
        latitude: 43.6686,
        longitude: -79.3547,
        neighbourhood: "Riverdale",
        status: "active",
      })
      .returning();
  }

  let [brotherHost] = await db
    .select()
    .from(hostsTable)
    .where(eq(hostsTable.userId, brotherHostUser.id))
    .limit(1);
  if (!brotherHost) {
    [brotherHost] = await db
      .insert(hostsTable)
      .values({
        userId: brotherHostUser.id,
        masjidId: masjidNoor!.id,
        householdNote: "Warm home-cooked iftar; space for maghrib prayer in congregation.",
        address: "215 Brunswick Ave, Toronto, ON",
        latitude: 43.6645,
        longitude: -79.4067,
        neighbourhood: "The Annex",
        status: "active",
      })
      .returning();
  }

  // 4. Seed tonight's tables (dated today so demo is always fresh)
  const existingTodayTables = await db
    .select({ id: tablesTable.id })
    .from(tablesTable)
    .where(
      and(
        eq(tablesTable.date, today),
        or(
          eq(tablesTable.hostId, sisterHost!.id),
          eq(tablesTable.hostId, brotherHost!.id),
          eq(tablesTable.masjidId, masjidNoor!.id),
        ),
      ),
    );

  if (existingTodayTables.length === 0) {
    await db.insert(tablesTable).values([
      {
        hostId: sisterHost!.id,
        masjidId: null,
        type: "sisters",
        date: today,
        iftarTime: maghribTime,
        seatsTotal: 4,
        seatsLeft: 3,
        foodNote: "Medjool dates, lentil soup, chicken biryani, and mint tea (halal, nut-free)",
        rulesNote: "Sisters and young children welcome. Please arrive 10 minutes before maghrib.",
        contactName: "Fatima",
        contactValue: "(416) 555-0174",
        status: "open",
      },
      {
        hostId: brotherHost!.id,
        masjidId: null,
        type: "brothers",
        date: today,
        iftarTime: maghribTime,
        seatsTotal: 4,
        seatsLeft: 4,
        foodNote: "Dates, samosas, lamb mandi, fresh salad, and cardamom chai",
        rulesNote: "Brothers only. Maghrib prayer together right after dates and water.",
        contactName: "Yusuf",
        contactValue: "(416) 555-0181",
        status: "open",
      },
      {
        hostId: brotherHost!.id,
        masjidId: null,
        type: "family",
        date: today,
        iftarTime: maghribTime,
        seatsTotal: 4,
        seatsLeft: 4,
        foodNote: "Dates, harira soup, roasted chicken with rice, and fruit platter",
        rulesNote: "Open to married couples or parents with children.",
        contactName: "Yusuf & Family",
        contactValue: "(416) 555-0181",
        status: "open",
      },
      // Masjid Al-Noor public iftar (listed as two rows: Brothers section & Sisters section)
      {
        hostId: null,
        masjidId: masjidNoor!.id,
        type: "brothers",
        date: today,
        iftarTime: maghribTime,
        seatsTotal: 40,
        seatsLeft: 18,
        foodNote: "Community iftar: dates, water, chicken pulao, and fruit",
        rulesNote: "Brothers main hall. Public masjid entrance on Dundas St E.",
        contactName: "Masjid Al-Noor Office",
        contactValue: masjidNoor!.publicContact,
        status: "open",
      },
      {
        hostId: null,
        masjidId: masjidNoor!.id,
        type: "sisters",
        date: today,
        iftarTime: maghribTime,
        seatsTotal: 35,
        seatsLeft: 14,
        foodNote: "Community iftar: dates, water, chicken pulao, and fruit",
        rulesNote: "Sisters hall (second floor). Dedicated elevator and side entrance.",
        contactName: "Masjid Al-Noor Sisters Committee",
        contactValue: masjidNoor!.publicContact,
        status: "open",
      },
    ]);
    tablesCreated = 5;
  }

  // 5. Seed Partner Masjid abroad (for Day 3 virtual seats)
  const existingPartner = await db
    .select({ id: partnerMasjidsTable.id })
    .from(partnerMasjidsTable)
    .where(eq(partnerMasjidsTable.launchgoodCampaignId, "lg-kampala-iftar-2026"))
    .limit(1);

  if (!existingPartner[0]) {
    await db.insert(partnerMasjidsTable).values({
      name: "Masjid Noor Kampala",
      city: "Kampala",
      country: "Uganda",
      timeZone: "Africa/Kampala",
      launchgoodCampaignId: "lg-kampala-iftar-2026",
      campaignUrl: "https://www.launchgood.com/campaign/daily_community_iftar_kampala",
      costPerMealMinor: 500, // $5.00 CAD per meal
      currency: "CAD",
      active: true,
    });
  }

  // 6. Seed approved content cards (Rule B10: only approved cards with visible source)
  const existingCards = await db
    .select({ id: contentCardsTable.id })
    .from(contentCardsTable)
    .where(and(eq(contentCardsTable.approved, true), eq(contentCardsTable.placement, "maghrib")))
    .limit(1);

  if (!existingCards[0]) {
    await db.insert(contentCardsTable).values([
      {
        kind: "verse",
        textArabic: "وَيُطْعِمُونَ الطَّعَامَ عَلَىٰ حُبِّهِ مِسْكِينًا وَيَتِيمًا وَأَسِيرًا",
        textTranslation:
          "And they give food in spite of love for it to the needy, the orphan, and the captive.",
        sourceName: "Surah Al-Insan",
        reference: "Quran 76:8",
        grading: null,
        provider: "quran_foundation",
        approved: true,
        approvedByUserId: adminUser.id,
        placement: "maghrib",
      },
      {
        kind: "hadith",
        textArabic: "مَنْ فَطَّرَ صَائِمًا كَانَ لَهُ مِثْلُ أَجْرِهِ غَيْرَ أَنَّهُ لَا يَنْقُصُ مِنْ أَجْرِ الصَّائِمِ شَيْئًا",
        textTranslation:
          "Whoever provides food for a fasting person to break their fast will have a reward like theirs, without that detracting from the fasting person's reward in the slightest.",
        sourceName: "Jami` at-Tirmidhi",
        reference: "Book 8, Hadith 807",
        grading: "Hasan Sahih",
        provider: "qaf",
        approved: true,
        approvedByUserId: adminUser.id,
        placement: "confirmation",
      },
    ]);
  }

  // 7. World demo data for the map (Canada, USA, Middle East, Africa, India, Pakistan, Asia)
  const world = await seedWorldDemoData();
  await ensureFeaturedCampaign();
  masjidsCreated += world.masjidsCreated;
  tablesCreated += world.tablesCreated;

  return { masjidsCreated, tablesCreated };
}
