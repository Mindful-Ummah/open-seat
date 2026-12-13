import { and, eq, inArray, sql } from "drizzle-orm";
import {
  db,
  usersTable,
  masjidsTable,
  hostsTable,
  tablesTable,
  integrationSettingsTable,
  inviteCodesTable,
  iftarNightsTable,
} from "@workspace/db";
import { calculateMaghribInZone, getLocalDateString } from "./prayerTime";

/**
 * World demo data for the map: a few demo masjids and home tables in each city below.
 *
 * Everything here is clearly demo data:
 * - masjids are flagged `isDemo` (kept out of the names, so screens and screenshots read cleanly)
 *   and named generically ("… Community Masjid"); contacts use reserved example domains / 555-01xx numbers
 * - coordinates are city-neighbourhood centres with a small offset, never a real home
 * Tables are dated in each city's own time zone with that city's real maghrib time.
 */

type Neighbourhood = [name: string, dLat: number, dLng: number];

interface DemoCity {
  key: string;
  city: string;
  region?: string;
  country: string;
  timeZone: string;
  lat: number;
  lng: number;
  masjids: {
    name: string;
    dLat: number;
    dLng: number;
    /** Single-use host invite codes this demo masjid hands out */
    codes?: string[];
    /** Sponsor-a-night calendar: the next 30 nights, each this much to cover */
    nights?: { costMinor: number; currency: string; meals: number };
  }[];
  hoods: Neighbourhood[];
  phonePrefix?: string; // only for NANP cities, uses fictional 555-01xx numbers
}

const CITIES: DemoCity[] = [
  // ---------- Canada ----------
  { key: "mississauga", city: "Mississauga", region: "ON", country: "Canada", timeZone: "America/Toronto", lat: 43.589, lng: -79.644, phonePrefix: "(905) 555-01",
    masjids: [{ name: "Cooksville Community Masjid", dLat: 0.0, dLng: 0.01 }], hoods: [["Cooksville", 0.005, 0.012], ["Erin Mills", -0.03, -0.06], ["Malton", 0.12, 0.0]] },
  { key: "montreal", city: "Montréal", region: "QC", country: "Canada", timeZone: "America/Toronto", lat: 45.5019, lng: -73.5674, phonePrefix: "(514) 555-01",
    masjids: [{ name: "Côte-des-Neiges Community Masjid", dLat: 0.0, dLng: -0.05 }], hoods: [["Côte-des-Neiges", 0.0, -0.055], ["Saint-Laurent", 0.03, -0.12], ["Parc-Extension", 0.03, -0.06]] },
  { key: "ottawa", city: "Ottawa", region: "ON", country: "Canada", timeZone: "America/Toronto", lat: 45.4215, lng: -75.6972, phonePrefix: "(613) 555-01",
    masjids: [{ name: "Riverside Community Masjid", dLat: -0.03, dLng: 0.02 }], hoods: [["Sandy Hill", 0.0, 0.01], ["Barrhaven", -0.15, -0.05]] },
  { key: "calgary", city: "Calgary", region: "AB", country: "Canada", timeZone: "America/Edmonton", lat: 51.0447, lng: -114.0719, phonePrefix: "(403) 555-01",
    masjids: [{ name: "Northeast Calgary Community Masjid", dLat: 0.06, dLng: 0.08 }], hoods: [["Saddle Ridge", 0.09, 0.1], ["Beltline", -0.006, -0.0]] },
  { key: "vancouver", city: "Vancouver", region: "BC", country: "Canada", timeZone: "America/Vancouver", lat: 49.2827, lng: -123.1207, phonePrefix: "(604) 555-01",
    masjids: [{ name: "East Van Community Masjid", dLat: -0.02, dLng: 0.05 }], hoods: [["Commercial Drive", -0.01, 0.05], ["Surrey Newton", -0.16, 0.27], ["Burnaby", -0.03, 0.1]] },

  // ---------- USA ----------
  { key: "sf", city: "San Francisco", region: "CA", country: "USA", timeZone: "America/Los_Angeles", lat: 37.7749, lng: -122.4194, phonePrefix: "(415) 555-01",
    masjids: [{ name: "Mission Community Masjid", dLat: -0.015, dLng: 0.0 }, { name: "Tenderloin Community Masjid", dLat: 0.008, dLng: 0.006 }],
    hoods: [["Mission District", -0.015, 0.0], ["SoMa", 0.004, 0.02], ["Sunset District", -0.015, -0.07], ["Outer Richmond", 0.005, -0.065]] },
  { key: "bayarea", city: "Fremont", region: "CA", country: "USA", timeZone: "America/Los_Angeles", lat: 37.5485, lng: -121.9886, phonePrefix: "(510) 555-01",
    masjids: [{ name: "Fremont Community Masjid", dLat: 0.0, dLng: 0.0 }], hoods: [["Irvington", -0.02, 0.0], ["Centerville", 0.01, -0.02], ["Santa Clara", -0.2, 0.03]] },
  { key: "dc", city: "Washington", region: "DC", country: "USA", timeZone: "America/New_York", lat: 38.9072, lng: -77.0369, phonePrefix: "(202) 555-01",
    masjids: [{ name: "Capitol Hill Community Masjid", dLat: -0.017, dLng: 0.03 }, { name: "Falls Church Community Masjid (VA)", dLat: -0.025, dLng: -0.15 }],
    hoods: [["Columbia Heights", 0.02, -0.005], ["Capitol Hill", -0.017, 0.035], ["Shaw", 0.006, -0.015], ["Silver Spring (MD)", 0.085, 0.01]] },
  // Fairfax County, Virginia: Fair Lakes and Fair Oaks
  { key: "fairfax", city: "Fairfax", region: "VA", country: "USA", timeZone: "America/New_York", lat: 38.858, lng: -77.37, phonePrefix: "(703) 555-01",
    masjids: [
      { name: "Fair Lakes Community Masjid", dLat: -0.004, dLng: -0.02, codes: ["FAIRLAKES-A1", "FAIRLAKES-B2", "FAIRLAKES-C3"], nights: { costMinor: 60000, currency: "USD", meals: 150 } },
      { name: "Fair Oaks Community Masjid", dLat: 0.006, dLng: 0.014, codes: ["FAIROAKS-A1", "FAIROAKS-B2"], nights: { costMinor: 45000, currency: "USD", meals: 110 } },
    ],
    hoods: [["Fair Lakes", -0.005, -0.018], ["Fair Oaks", 0.004, 0.012], ["Chantilly", 0.036, -0.061], ["Centreville", -0.018, -0.059],
      ["Oakton", 0.023, 0.069], ["Fairfax City", -0.012, 0.064], ["Burke", -0.065, 0.098], ["Herndon", 0.112, -0.016]] },
  { key: "dearborn", city: "Dearborn", region: "MI", country: "USA", timeZone: "America/Detroit", lat: 42.3223, lng: -83.1763, phonePrefix: "(313) 555-01",
    masjids: [{ name: "Warren Avenue Community Masjid", dLat: 0.02, dLng: 0.01 }, { name: "Hamtramck Community Masjid", dLat: 0.08, dLng: 0.12 }],
    hoods: [["East Dearborn", 0.01, 0.03], ["West Dearborn", 0.0, -0.05], ["Hamtramck", 0.08, 0.12], ["Ann Arbor", -0.04, -0.57], ["Detroit Midtown", 0.03, 0.11]] },
  { key: "nyc", city: "New York", region: "NY", country: "USA", timeZone: "America/New_York", lat: 40.7128, lng: -74.006, phonePrefix: "(718) 555-01",
    masjids: [{ name: "Bay Ridge Community Masjid", dLat: -0.08, dLng: -0.02 }, { name: "Astoria Community Masjid", dLat: 0.06, dLng: 0.08 }, { name: "Harlem Community Masjid", dLat: 0.09, dLng: 0.06 }],
    hoods: [["Bay Ridge, Brooklyn", -0.08, -0.02], ["Astoria, Queens", 0.06, 0.085], ["Jackson Heights, Queens", 0.043, 0.124], ["Harlem, Manhattan", 0.095, 0.06], ["Parkchester, Bronx", 0.12, 0.14], ["Jersey City (NJ)", 0.0, -0.06]] },
  { key: "chicago", city: "Chicago", region: "IL", country: "USA", timeZone: "America/Chicago", lat: 41.8781, lng: -87.6298, phonePrefix: "(312) 555-01",
    masjids: [{ name: "Devon Avenue Community Masjid", dLat: 0.12, dLng: -0.06 }], hoods: [["West Ridge", 0.12, -0.06], ["Bridgeview", -0.13, -0.17]] },
  { key: "houston", city: "Houston", region: "TX", country: "USA", timeZone: "America/Chicago", lat: 29.7604, lng: -95.3698, phonePrefix: "(713) 555-01",
    masjids: [{ name: "Southwest Houston Community Masjid", dLat: -0.06, dLng: -0.13 }], hoods: [["Sugar Land", -0.14, -0.25], ["Alief", -0.06, -0.21]] },

  // ---------- Middle East ----------
  { key: "dubai", city: "Dubai", country: "UAE", timeZone: "Asia/Dubai", lat: 25.2048, lng: 55.2708,
    masjids: [{ name: "Al Barsha Community Masjid", dLat: -0.09, dLng: -0.07 }], hoods: [["Deira", 0.065, 0.04], ["Al Barsha", -0.09, -0.07], ["Al Quoz", -0.06, -0.04]] },
  { key: "riyadh", city: "Riyadh", country: "Saudi Arabia", timeZone: "Asia/Riyadh", lat: 24.7136, lng: 46.6753,
    masjids: [{ name: "Al Olaya Community Masjid", dLat: 0.0, dLng: 0.0 }], hoods: [["Al Olaya", 0.0, 0.0], ["Al Malaz", -0.03, 0.06]] },
  { key: "jeddah", city: "Jeddah", country: "Saudi Arabia", timeZone: "Asia/Riyadh", lat: 21.4858, lng: 39.1925,
    masjids: [{ name: "Al Balad Community Masjid", dLat: 0.0, dLng: -0.01 }], hoods: [["Al Balad", 0.0, -0.01], ["Al Rawdah", 0.07, 0.0]] },
  { key: "doha", city: "Doha", country: "Qatar", timeZone: "Asia/Qatar", lat: 25.2854, lng: 51.531,
    masjids: [{ name: "Msheireb Community Masjid", dLat: 0.0, dLng: 0.0 }], hoods: [["Al Sadd", -0.01, -0.04], ["West Bay", 0.04, 0.0]] },
  { key: "amman", city: "Amman", country: "Jordan", timeZone: "Asia/Amman", lat: 31.9454, lng: 35.9284,
    masjids: [{ name: "Jabal Amman Community Masjid", dLat: 0.0, dLng: -0.01 }], hoods: [["Jabal Al-Weibdeh", 0.01, -0.01], ["Abdoun", -0.02, -0.04]] },
  { key: "istanbul", city: "Istanbul", country: "Türkiye", timeZone: "Europe/Istanbul", lat: 41.0082, lng: 28.9784,
    masjids: [{ name: "Fatih Community Masjid", dLat: 0.01, dLng: -0.02 }, { name: "Üsküdar Community Masjid", dLat: 0.015, dLng: 0.04 }],
    hoods: [["Fatih", 0.01, -0.02], ["Üsküdar", 0.015, 0.04], ["Beşiktaş", 0.035, 0.03]] },

  // ---------- Africa ----------
  { key: "cairo", city: "Cairo", country: "Egypt", timeZone: "Africa/Cairo", lat: 30.0444, lng: 31.2357,
    masjids: [{ name: "Al-Hussein District Community Masjid", dLat: 0.003, dLng: 0.027 }], hoods: [["Zamalek", 0.02, -0.015], ["Nasr City", 0.02, 0.1], ["Maadi", -0.08, 0.02]] },
  { key: "casablanca", city: "Casablanca", country: "Morocco", timeZone: "Africa/Casablanca", lat: 33.5731, lng: -7.5898,
    masjids: [{ name: "Habous Community Masjid", dLat: -0.02, dLng: 0.01 }], hoods: [["Habous", -0.02, 0.01], ["Maarif", -0.01, -0.03]] },
  { key: "lagos", city: "Lagos", country: "Nigeria", timeZone: "Africa/Lagos", lat: 6.5244, lng: 3.3792,
    masjids: [{ name: "Lagos Island Community Masjid", dLat: -0.07, dLng: 0.02 }], hoods: [["Lagos Island", -0.07, 0.02], ["Ikeja", 0.08, -0.03], ["Surulere", -0.02, -0.02]] },
  { key: "dakar", city: "Dakar", country: "Senegal", timeZone: "Africa/Dakar", lat: 14.7167, lng: -17.4677,
    masjids: [{ name: "Médina Community Masjid", dLat: 0.0, dLng: 0.0 }], hoods: [["Médina", 0.0, 0.0], ["Ouakam", 0.03, -0.04]] },
  { key: "nairobi", city: "Nairobi", country: "Kenya", timeZone: "Africa/Nairobi", lat: -1.2921, lng: 36.8219,
    masjids: [{ name: "Eastleigh Community Masjid", dLat: 0.012, dLng: 0.03 }], hoods: [["Eastleigh", 0.012, 0.03], ["South C", -0.03, 0.0], ["Parklands", 0.02, -0.01]] },
  { key: "mogadishu", city: "Mogadishu", country: "Somalia", timeZone: "Africa/Mogadishu", lat: 2.0469, lng: 45.3182,
    masjids: [{ name: "Hamar Weyne Community Masjid", dLat: -0.01, dLng: 0.02 }], hoods: [["Hodan", 0.01, -0.02], ["Wadajir", -0.01, -0.03]] },
  { key: "kampala", city: "Kampala", country: "Uganda", timeZone: "Africa/Kampala", lat: 0.3476, lng: 32.5825,
    masjids: [{ name: "Old Kampala Community Masjid", dLat: 0.0, dLng: -0.01 }], hoods: [["Old Kampala", 0.0, -0.01], ["Kibuli", -0.01, 0.02]] },
  { key: "addis", city: "Addis Ababa", country: "Ethiopia", timeZone: "Africa/Addis_Ababa", lat: 8.9806, lng: 38.7578,
    masjids: [{ name: "Merkato Community Masjid", dLat: 0.01, dLng: -0.03 }], hoods: [["Merkato", 0.01, -0.03], ["Bole", -0.02, 0.03]] },
  { key: "capetown", city: "Cape Town", country: "South Africa", timeZone: "Africa/Johannesburg", lat: -33.9249, lng: 18.4241,
    masjids: [{ name: "Bo-Kaap Community Masjid", dLat: 0.003, dLng: -0.01 }], hoods: [["Bo-Kaap", 0.003, -0.01], ["Athlone", -0.05, 0.08]] },

  // ---------- India ----------
  { key: "mumbai", city: "Mumbai", country: "India", timeZone: "Asia/Kolkata", lat: 19.076, lng: 72.8777,
    masjids: [{ name: "Mohammed Ali Road Community Masjid", dLat: -0.12, dLng: -0.04 }], hoods: [["Mohammed Ali Road", -0.12, -0.04], ["Bandra", -0.02, -0.04], ["Kurla", 0.0, 0.0], ["Mumbra", 0.11, 0.15]] },
  { key: "delhi", city: "New Delhi", country: "India", timeZone: "Asia/Kolkata", lat: 28.6139, lng: 77.209,
    masjids: [{ name: "Old Delhi Community Masjid", dLat: 0.04, dLng: 0.02 }], hoods: [["Chandni Chowk", 0.04, 0.02], ["Jamia Nagar", -0.05, 0.08], ["Nizamuddin", -0.02, 0.04]] },
  { key: "hyderabad", city: "Hyderabad", country: "India", timeZone: "Asia/Kolkata", lat: 17.385, lng: 78.4867,
    masjids: [{ name: "Charminar Community Masjid", dLat: -0.024, dLng: -0.012 }], hoods: [["Old City", -0.024, -0.012], ["Tolichowki", 0.015, -0.07], ["Mehdipatnam", 0.01, -0.05]] },
  { key: "bengaluru", city: "Bengaluru", country: "India", timeZone: "Asia/Kolkata", lat: 12.9716, lng: 77.5946,
    masjids: [{ name: "Frazer Town Community Masjid", dLat: 0.03, dLng: 0.02 }], hoods: [["Frazer Town", 0.03, 0.02], ["Shivajinagar", 0.012, 0.007]] },
  { key: "kolkata", city: "Kolkata", country: "India", timeZone: "Asia/Kolkata", lat: 22.5726, lng: 88.3639,
    masjids: [{ name: "Park Circus Community Masjid", dLat: -0.03, dLng: 0.01 }], hoods: [["Park Circus", -0.03, 0.01], ["Rajabazar", 0.02, 0.0]] },
  { key: "lucknow", city: "Lucknow", country: "India", timeZone: "Asia/Kolkata", lat: 26.8467, lng: 80.9462,
    masjids: [{ name: "Aminabad Community Masjid", dLat: 0.0, dLng: 0.0 }], hoods: [["Aminabad", 0.0, 0.0], ["Chowk", 0.02, -0.03]] },

  // ---------- Pakistan ----------
  { key: "karachi", city: "Karachi", country: "Pakistan", timeZone: "Asia/Karachi", lat: 24.8607, lng: 67.0011,
    masjids: [{ name: "Saddar Community Masjid", dLat: 0.0, dLng: 0.02 }, { name: "Gulshan Community Masjid", dLat: 0.06, dLng: 0.09 }],
    hoods: [["Saddar", 0.0, 0.02], ["Gulshan-e-Iqbal", 0.06, 0.09], ["Clifton", -0.04, 0.03], ["Nazimabad", 0.05, 0.03]] },
  { key: "lahore", city: "Lahore", country: "Pakistan", timeZone: "Asia/Karachi", lat: 31.5204, lng: 74.3587,
    masjids: [{ name: "Walled City Community Masjid", dLat: 0.06, dLng: -0.05 }], hoods: [["Walled City", 0.06, -0.05], ["Gulberg", -0.0, 0.0], ["Model Town", -0.05, -0.03]] },
  { key: "islamabad", city: "Islamabad", country: "Pakistan", timeZone: "Asia/Karachi", lat: 33.6844, lng: 73.0479,
    masjids: [{ name: "F-7 Community Masjid", dLat: 0.035, dLng: 0.0 }], hoods: [["F-7", 0.035, 0.0], ["G-9", -0.0, -0.01], ["Rawalpindi Saddar", -0.08, 0.0]] },
  { key: "peshawar", city: "Peshawar", country: "Pakistan", timeZone: "Asia/Karachi", lat: 34.0151, lng: 71.5249,
    masjids: [{ name: "Qissa Khwani Community Masjid", dLat: 0.0, dLng: 0.04 }], hoods: [["Hayatabad", -0.02, -0.08], ["University Town", 0.0, -0.04]] },

  // ---------- Asia ----------
  { key: "dhaka", city: "Dhaka", country: "Bangladesh", timeZone: "Asia/Dhaka", lat: 23.8103, lng: 90.4125,
    masjids: [{ name: "Old Dhaka Community Masjid", dLat: -0.09, dLng: -0.01 }], hoods: [["Old Dhaka", -0.09, -0.01], ["Mirpur", 0.0, -0.05], ["Dhanmondi", -0.06, -0.03]] },
  { key: "kl", city: "Kuala Lumpur", country: "Malaysia", timeZone: "Asia/Kuala_Lumpur", lat: 3.139, lng: 101.6869,
    masjids: [{ name: "Kampung Baru Community Masjid", dLat: 0.02, dLng: 0.01 }], hoods: [["Kampung Baru", 0.02, 0.01], ["Bangsar", -0.02, -0.02], ["Petaling Jaya", -0.03, -0.07]] },
  { key: "singapore", city: "Singapore", country: "Singapore", timeZone: "Asia/Singapore", lat: 1.3521, lng: 103.8198,
    masjids: [{ name: "Kampong Glam Community Masjid", dLat: -0.05, dLng: 0.04 }], hoods: [["Kampong Glam", -0.05, 0.04], ["Geylang Serai", -0.035, 0.08]] },
  { key: "jakarta", city: "Jakarta", country: "Indonesia", timeZone: "Asia/Jakarta", lat: -6.2088, lng: 106.8456,
    masjids: [{ name: "Menteng Community Masjid", dLat: 0.015, dLng: -0.01 }, { name: "Tebet Community Masjid", dLat: -0.02, dLng: 0.01 }],
    hoods: [["Menteng", 0.015, -0.01], ["Tebet", -0.02, 0.01], ["Kemang", -0.05, -0.03], ["Depok", -0.19, -0.03]] },
  { key: "bandung", city: "Bandung", country: "Indonesia", timeZone: "Asia/Jakarta", lat: -6.9175, lng: 107.6191,
    masjids: [{ name: "Alun-Alun Community Masjid", dLat: 0.0, dLng: -0.01 }], hoods: [["Dago", 0.03, 0.0], ["Cicadas", -0.01, 0.03]] },
  { key: "tokyo", city: "Tokyo", country: "Japan", timeZone: "Asia/Tokyo", lat: 35.6762, lng: 139.6503,
    masjids: [{ name: "Yoyogi Community Masjid", dLat: -0.008, dLng: 0.04 }], hoods: [["Shibuya", -0.018, 0.05], ["Shin-Okubo", 0.025, 0.05]] },
  { key: "london", city: "London", country: "United Kingdom", timeZone: "Europe/London", lat: 51.5074, lng: -0.1278,
    masjids: [{ name: "Whitechapel Community Masjid", dLat: 0.01, dLng: 0.065 }], hoods: [["Whitechapel", 0.01, 0.065], ["Green Street", 0.03, 0.17], ["Wembley", 0.05, -0.17]] },
];

const BROTHER_NAMES = ["Omar", "Bilal", "Hamza", "Idris", "Khalid", "Musa", "Tariq", "Zayd", "Anas", "Faisal", "Harun", "Nabil", "Salman", "Usman", "Yahya", "Ilyas"];
const SISTER_NAMES = ["Maryam", "Khadija", "Safiya", "Hafsa", "Ruqayya", "Zainab", "Asma", "Layla", "Noor", "Sumayya", "Amina", "Hana", "Iman", "Sara", "Yusra", "Huda"];
const FOOD: string[] = [
  "Dates, lentil soup, chicken biryani, and chai",
  "Dates, samosas, rice and grilled chicken, fruit salad",
  "Dates, harira, msemen, and mint tea",
  "Dates, pakoras, chana chaat, and rooh afza",
  "Dates, sambusa, rice with goat, and banana",
  "Dates, kolak, nasi lemak, and teh tarik",
  "Dates, fattoush, lentil shorba, and kabsa",
  "Dates, jollof rice, suya-spiced chicken, and zobo",
  "Dates, haleem, naan, and kheer",
  "Dates, vegetable soup, pasta bake, and fruit (vegetarian-friendly)",
];
const MASJID_FOOD = "Community iftar: dates, water, soup, rice and a main, fruit";

// Deterministic pseudo-random so every reseed produces the same world.
function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
    return ((h >>> 0) % 10000) / 10000;
  };
}

function contactFor(c: DemoCity, first: string, n: number): string {
  if (c.phonePrefix) return `${c.phonePrefix}${String(10 + (n % 90)).padStart(2, "0")}`;
  return `${first.toLowerCase()}.${c.key}@example.org`;
}

const SEED_MARKER_KEY = "world_seed";

function localDatesSignature(): string {
  const zones = Array.from(new Set(CITIES.map((c) => c.timeZone)));
  // The city list is part of the signature, so adding a city seeds it on the next run, not tomorrow
  const cities = CITIES.map((c) => c.key).join(",");
  return `${cities}#${zones.map((z) => `${z}=${getLocalDateString(z)}`).sort().join("|")}`;
}

/** Idempotent. Skips quickly when every city already has tables for its local "tonight". */
export async function seedWorldDemoData(): Promise<{ masjidsCreated: number; tablesCreated: number }> {
  // Earlier seeds put "(demo)" in demo masjid names and "Demo address · " in addresses.
  // Strip both from existing rows (a no-op once done); `isDemo` still marks them.
  await db
    .update(masjidsTable)
    .set({
      name: sql`replace(${masjidsTable.name}, ' (demo)', '')`,
      address: sql`replace(${masjidsTable.address}, 'Demo address · ', '')`,
    })
    .where(and(eq(masjidsTable.isDemo, true), sql`(${masjidsTable.name} LIKE '% (demo)' OR ${masjidsTable.address} LIKE 'Demo address · %')`));
  // Demo home tables had "Demo address · 123 Example Street, Kemang, Jakarta": keep the area only
  await db
    .update(hostsTable)
    .set({ address: sql`regexp_replace(${hostsTable.address}, '^Demo address · [0-9]+ Example Street, ', '')` })
    .where(sql`${hostsTable.address} LIKE 'Demo address · %'`);

  const signature = localDatesSignature();
  const [marker] = await db
    .select()
    .from(integrationSettingsTable)
    .where(eq(integrationSettingsTable.key, SEED_MARKER_KEY))
    .limit(1);
  if (marker && (marker.value as { signature?: string }).signature === signature) {
    return { masjidsCreated: 0, tablesCreated: 0 };
  }

  let masjidsCreated = 0;
  let tablesCreated = 0;

  for (const c of CITIES) {
    const r = rng(c.key);
    const today = getLocalDateString(c.timeZone);

    // Masjids
    const masjidRows: (typeof masjidsTable.$inferSelect)[] = [];
    for (const m of c.masjids) {
      const name = m.name;
      let [row] = await db
        .select()
        .from(masjidsTable)
        .where(and(eq(masjidsTable.name, name), eq(masjidsTable.city, c.city)))
        .limit(1);
      if (!row) {
        [row] = await db
          .insert(masjidsTable)
          .values({
            name,
            city: c.city,
            country: c.country,
            address: `${m.name}, ${c.city}${c.region ? `, ${c.region}` : ""}`,
            latitude: Number((c.lat + m.dLat).toFixed(5)),
            longitude: Number((c.lng + m.dLng).toFixed(5)),
            verified: true,
            publicContact: `office.${c.key}@example.org`,
            timeZone: c.timeZone,
            isDemo: true,
          })
          .returning();
        masjidsCreated++;
      }
      masjidRows.push(row!);

      for (const code of m.codes ?? []) {
        await db.insert(inviteCodesTable).values({ masjidId: row!.id, code }).onConflictDoNothing();
      }
      if (m.nights) {
        for (let i = 0; i < 30; i++) {
          const d = new Date(`${today}T12:00:00Z`);
          d.setUTCDate(d.getUTCDate() + i);
          await db
            .insert(iftarNightsTable)
            .values({ masjidId: row!.id, date: d.toISOString().slice(0, 10), costMinor: m.nights.costMinor, currency: m.nights.currency, mealsPlanned: m.nights.meals })
            .onConflictDoNothing();
        }
      }
    }

    // Hosts (one demo user per neighbourhood host), vouched by the city's first masjid
    const hostSpecs = c.hoods.map((hood, i) => {
      const gender: "brother" | "sister" = r() < 0.5 ? "sister" : "brother";
      const names = gender === "sister" ? SISTER_NAMES : BROTHER_NAMES;
      const first = names[Math.floor(r() * names.length)]!;
      return { hood, i, gender, first };
    });

    const emails = hostSpecs.map((h) => `host.${c.key}.${h.i}@seed.openseat.app`);
    const existingUsers = await db.select().from(usersTable).where(inArray(usersTable.email, emails));
    const userByEmail = new Map(existingUsers.map((u) => [u.email, u]));

    for (const h of hostSpecs) {
      const email = `host.${c.key}.${h.i}@seed.openseat.app`;
      let user = userByEmail.get(email);
      if (!user) {
        [user] = await db
          .insert(usersTable)
          .values({ email, firstName: h.first, gender: h.gender, isAdult: true, isAdmin: false, blocked: false })
          .returning();
      }
      const vouching = masjidRows[h.i % masjidRows.length]!;
      let [host] = await db.select().from(hostsTable).where(eq(hostsTable.userId, user!.id)).limit(1);
      if (!host) {
        const [name, dLat, dLng] = h.hood;
        const jitterLat = (r() - 0.5) * 0.008;
        const jitterLng = (r() - 0.5) * 0.008;
        [host] = await db
          .insert(hostsTable)
          .values({
            userId: user!.id,
            masjidId: vouching.id,
            householdNote: h.gender === "sister" ? "Sisters' home table; young children welcome." : "Home table with maghrib in congregation.",
            address: `${name}, ${c.city}`,
            latitude: Number((c.lat + dLat + jitterLat).toFixed(5)),
            longitude: Number((c.lng + dLng + jitterLng).toFixed(5)),
            neighbourhood: name,
            status: "active",
          })
          .returning();
      }

      const [already] = await db
        .select({ id: tablesTable.id })
        .from(tablesTable)
        .where(and(eq(tablesTable.hostId, host!.id), eq(tablesTable.date, today)))
        .limit(1);
      if (already) continue;

      const { maghribTime } = calculateMaghribInZone(today, host!.latitude ?? c.lat, host!.longitude ?? c.lng, c.timeZone);
      const seatsTotal = 3 + Math.floor(r() * 5);
      const seatsLeft = Math.max(1, seatsTotal - Math.floor(r() * 3));
      const food = FOOD[Math.floor(r() * FOOD.length)]!;
      const rows: (typeof tablesTable.$inferInsert)[] = [
        {
          hostId: host!.id,
          type: h.gender === "sister" ? "sisters" : "brothers",
          date: today,
          iftarTime: maghribTime,
          seatsTotal,
          seatsLeft,
          foodNote: food,
          rulesNote: h.gender === "sister" ? "Sisters only; young children welcome with their mother." : "Brothers only. Maghrib prayer together after dates and water.",
          contactName: h.first,
          contactValue: contactFor(c, h.first, h.i * 7 + 3),
          status: "open",
        },
      ];
      if (r() < 0.45) {
        rows.push({
          hostId: host!.id,
          type: "family",
          date: today,
          iftarTime: maghribTime,
          seatsTotal: 4,
          seatsLeft: 2 + Math.floor(r() * 3),
          foodNote: food,
          rulesNote: "Family table: married couples or parents with children.",
          contactName: `${h.first}'s family`,
          contactValue: contactFor(c, h.first, h.i * 7 + 4),
          status: "open",
        });
      }
      await db.insert(tablesTable).values(rows);
      tablesCreated += rows.length;
    }

    // Masjid public iftars: Brothers section and Sisters section, two rows each
    for (const m of masjidRows) {
      const [already] = await db
        .select({ id: tablesTable.id })
        .from(tablesTable)
        .where(and(eq(tablesTable.masjidId, m.id), eq(tablesTable.date, today)))
        .limit(1);
      if (already) continue;
      const { maghribTime } = calculateMaghribInZone(today, m.latitude ?? c.lat, m.longitude ?? c.lng, c.timeZone);
      const bTotal = 30 + Math.floor(r() * 50);
      const sTotal = 20 + Math.floor(r() * 40);
      await db.insert(tablesTable).values([
        {
          masjidId: m.id, type: "brothers", date: today, iftarTime: maghribTime,
          seatsTotal: bTotal, seatsLeft: Math.max(2, Math.floor(bTotal * (0.2 + r() * 0.6))),
          foodNote: MASJID_FOOD, rulesNote: "Brothers main hall.",
          contactName: `${m.name} office`, contactValue: m.publicContact, status: "open",
        },
        {
          masjidId: m.id, type: "sisters", date: today, iftarTime: maghribTime,
          seatsTotal: sTotal, seatsLeft: Math.max(2, Math.floor(sTotal * (0.2 + r() * 0.6))),
          foodNote: MASJID_FOOD, rulesNote: "Sisters hall with its own entrance.",
          contactName: `${m.name} sisters committee`, contactValue: m.publicContact, status: "open",
        },
      ]);
      tablesCreated += 2;
    }
  }

  await db
    .insert(integrationSettingsTable)
    .values({ key: SEED_MARKER_KEY, value: { signature }, updatedAt: new Date() })
    .onConflictDoUpdate({ target: integrationSettingsTable.key, set: { value: { signature }, updatedAt: new Date() } });

  return { masjidsCreated, tablesCreated };
}

export const DEMO_CITIES = CITIES.map((c) => ({
  key: c.key,
  city: c.city,
  country: c.country,
  region: c.region ?? null,
  lat: c.lat,
  lng: c.lng,
  timeZone: c.timeZone,
}));
