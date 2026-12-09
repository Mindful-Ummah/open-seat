import { Router, type IRouter, type Request } from "express";
import { eq } from "drizzle-orm";
import { db, tablesTable, hostsTable, masjidsTable } from "@workspace/db";
import { can, type TableType } from "../lib/permissions";
import { isTonightFor } from "../lib/queries";
import { getLocalDateString } from "../lib/prayerTime";

/**
 * Link-preview pages for shared tables.
 *
 * The SPA is served as static files, so crawlers (WhatsApp, iMessage, ...) can only get per-table
 * meta tags from a URL under /api. This page carries the Open Graph tags and sends people on to
 * the real table page.
 *
 * Privacy: the page is viewer-agnostic and built only from fields an anonymous visitor of
 * GET /tables/:id can see. It never selects or prints an address, a contact or a person's name.
 * Home tables show the neighbourhood label and city only; masjid iftars may show the masjid name.
 */

const router: IRouter = Router();

const SITE_NAME = "Open Seat";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOST_RE = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i;

const TYPE_LABEL: Record<TableType, string> = {
  brothers: "Brothers table",
  sisters: "Sisters table",
  family: "Family table",
};

interface Card {
  title: string;
  description: string;
  /** Path of the page people land on. */
  path: string;
}

const GENERIC_CARD: Card = {
  title: "Open Seat · A seat is open for you at iftar tonight",
  description: "Tonight's spare iftar seats, vouched for by your masjid. Claim one in two taps.",
  path: "/tables",
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.split(",")[0]?.trim() || undefined;
}

/** Public origin of this request, as seen by the browser or crawler (behind the Replit proxy). */
function requestOrigin(req: Request): string {
  const protoRaw = (firstHeader(req.headers["x-forwarded-proto"]) ?? req.protocol).toLowerCase();
  const proto = protoRaw === "http" || protoRaw === "https" ? protoRaw : "https";
  const forwardedHost = firstHeader(req.headers["x-forwarded-host"]);
  const ownHost = req.get("host") ?? "";
  const host =
    forwardedHost && HOST_RE.test(forwardedHost) ? forwardedHost : HOST_RE.test(ownHost) ? ownHost : "localhost";
  return `${proto}://${host}`;
}

function formatDay(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(d);
}

async function buildCard(id: string): Promise<Card> {
  // Public columns only: no address, no contact, no names of people.
  const [row] = await db
    .select({
      id: tablesTable.id,
      type: tablesTable.type,
      status: tablesTable.status,
      date: tablesTable.date,
      iftarTime: tablesTable.iftarTime,
      seatsLeft: tablesTable.seatsLeft,
      hostId: tablesTable.hostId,
      masjidId: tablesTable.masjidId,
      hostStatus: hostsTable.status,
      hostNeighbourhood: hostsTable.neighbourhood,
      hostMasjidId: hostsTable.masjidId,
      masjidName: masjidsTable.name,
      masjidCity: masjidsTable.city,
      masjidTimeZone: masjidsTable.timeZone,
    })
    .from(tablesTable)
    .leftJoin(hostsTable, eq(tablesTable.hostId, hostsTable.id))
    .leftJoin(masjidsTable, eq(tablesTable.masjidId, masjidsTable.id))
    .where(eq(tablesTable.id, id))
    .limit(1);

  if (!row) return GENERIC_CARD;
  // Never advertise a table that has been taken down or whose host is no longer active.
  if (row.status === "hidden") return GENERIC_CARD;
  if (row.hostId && row.hostStatus !== "active") return GENERIC_CARD;
  if (!(row.type in TYPE_LABEL)) return GENERIC_CARD;
  const type = row.type as TableType;

  // Same derivation as GET /tables/:id: a masjid iftar has no host; a home table takes its city
  // (and time zone) from the masjid that vouches for the host.
  const isMasjidIftar = !row.hostId && Boolean(row.masjidId);
  let city = row.masjidCity ?? "";
  let timeZone = row.masjidTimeZone ?? null;
  if (!isMasjidIftar && row.hostMasjidId) {
    const [vm] = await db
      .select({ city: masjidsTable.city, timeZone: masjidsTable.timeZone })
      .from(masjidsTable)
      .where(eq(masjidsTable.id, row.hostMasjidId))
      .limit(1);
    if (vm) {
      city = vm.city;
      timeZone = vm.timeZone;
    }
  }
  city = city.trim();

  const area = (row.hostNeighbourhood ?? "").trim();
  const masjidName = (row.masjidName ?? "").trim();
  // Short place for the title, fuller one for the description.
  const placeShort = isMasjidIftar ? masjidName || city : area || city;
  const placeLong = [placeShort, city].filter((p, i, all) => p && all.indexOf(p) === i).join(", ");
  const where = placeLong ? (isMasjidIftar ? ` at ${placeLong}` : ` in ${placeLong}`) : "";
  const suffix = placeShort ? ` · ${placeShort}` : "";
  const label = TYPE_LABEL[type];
  const path = `/tables/${row.id}`;

  if (row.status === "cancelled") {
    return {
      title: `This iftar has been cancelled${suffix}`,
      description: `${label}${where}. See tonight's other open seats on ${SITE_NAME}.`,
      path,
    };
  }

  const today = getLocalDateString(timeZone || "America/Toronto");
  if (row.date < today) {
    return {
      title: `This iftar has passed${suffix}`,
      description: `${label}${where}. See tonight's open seats on ${SITE_NAME}.`,
      path,
    };
  }

  // "Open with seats" is decided by the same permission rule the public listing uses.
  const listable = can(null, "list", {
    id: row.id,
    type,
    status: row.status,
    hostId: row.hostId,
    masjidId: row.masjidId,
    seatsLeft: row.seatsLeft,
  }, { guestGender: type === "sisters" ? "sister" : "brother", partyKind: type === "family" ? "family" : undefined });

  const tonight = isTonightFor(row.date, undefined, timeZone);
  const when = tonight ? "tonight" : `on ${formatDay(row.date)}`;
  const iftarTime = (row.iftarTime ?? "").trim();
  const timeSentence = iftarTime ? ` Iftar at ${iftarTime}${tonight ? "" : `, ${formatDay(row.date)}`}.` : "";

  if (!listable.allowed) {
    const full = row.status === "full" || (row.status === "open" && row.seatsLeft <= 0);
    return {
      title: `${full ? "This table is full" : "This table is no longer taking guests"}${suffix}`,
      description: `${label}${where}.${timeSentence} See other open seats on ${SITE_NAME}.`,
      path,
    };
  }

  const seats = `${row.seatsLeft} ${row.seatsLeft === 1 ? "seat" : "seats"} left`;
  const privacy = isMasjidIftar ? "" : " The address stays private until your seat is confirmed.";
  return {
    title: `${seats} at iftar ${when}${suffix}`,
    description: `${label}${where}.${timeSentence}${privacy} Claim a seat on ${SITE_NAME}.`,
    path,
  };
}

function renderPage(card: Card, origin: string, sharePath: string): string {
  const title = escapeHtml(card.title);
  const description = escapeHtml(card.description);
  const image = escapeHtml(`${origin}/images/og-open-seat.png`);
  // og:url / canonical stay on this page: crawlers that re-fetch the canonical URL would
  // otherwise land on the static SPA shell and lose the per-table tags.
  const shareUrl = escapeHtml(`${origin}${sharePath}`);
  const target = escapeHtml(card.path);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${image}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Open Seat: a seat is open for you at iftar tonight">
<meta property="og:url" content="${shareUrl}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE_NAME}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${image}">
<link rel="canonical" href="${shareUrl}">
<meta http-equiv="refresh" content="0;url=${target}">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#14142b;color:#f6efe2;font:16px/1.5 Georgia,serif;text-align:center}a{color:#f4a940}</style>
</head>
<body>
<p>${title}<br><a href="${target}">${card === GENERIC_CARD ? "See tonight's tables" : "Open this table"} on ${SITE_NAME}</a></p>
</body>
</html>
`;
}

router.get("/share/t/:id", async (req, res) => {
  const rawId = String(req.params["id"] ?? "");
  const origin = requestOrigin(req);
  let card = GENERIC_CARD;
  let cacheControl = "public, max-age=60";
  if (UUID_RE.test(rawId)) {
    try {
      card = await buildCard(rawId);
    } catch (err) {
      // A link preview must never fail loudly: fall back to the generic card, but don't cache it.
      req.log?.error({ err }, "share card lookup failed");
      cacheControl = "no-store";
    }
  }
  const sharePath = card === GENERIC_CARD ? "/api/share/t/" + encodeURIComponent(rawId) : `/api/share/t/${rawId}`;
  res.status(200);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(renderPage(card, origin, sharePath));
});

export default router;
