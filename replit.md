# Open Seat

A mobile-first web app for BuildGood (Dec 7–10, 2026) that shows tonight's spare iftar seats and lets guests claim one in two taps, with masjid-vouched hosts, strict privacy and no-free-mixing rules, and virtual seats funded through LaunchGood.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the Express API server
- `pnpm --filter @workspace/open-seat run dev` — run the React + Vite web app
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate React Query hooks and Zod schemas from `lib/api-spec/openapi.yaml`
- `pnpm --filter @workspace/db run push` — push Drizzle schema changes to PostgreSQL (dev only)
- `pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/permissions.test.ts ../artifacts/api-server/src/lib/queries.test.ts ../artifacts/api-server/src/lib/payments.test.ts` — run permission engine, critical query, webhook-signature and donor-matching tests
- Required env: `DATABASE_URL`, `SESSION_SECRET`, optional `DONATION_MODE` (`mock` | `paygood_sandbox` | `launchgood_link` | `paygood_live`), `EMAIL_API_KEY`, `LAUNCHGOOD_API_KEY`, `PAYGOOD_API_KEY`, `QAF_API_KEY`, `QURAN_API_KEY`
- Payments env (Replit Secrets): `PAYGOOD_API_KEY` (sandbox `merchant_…` key), `PAYGOOD_MERCHANT_ID` (`mer_…`, from PayGood → Developers), optional `PAYGOOD_WEBHOOK_SECRET` (only if the endpoint was registered outside Open Seat; Admin → Payments → "Register with PayGood" stores the secret itself), `LAUNCHGOOD_CLIENT_ID` + `LAUNCHGOOD_CLIENT_SECRET` (live campaigns and public supporter lists)
- `DEMO_LOGIN` (`on` by default; set `off` to hide the one-tap demo personas, including demo admin)
- After deploying, open Settings → Integrations and press "Register with PayGood" so PayGood sends signed webhooks to `https://<app>/api/webhooks/paygood`

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Frontend: React + Vite + Tailwind CSS + Wouter (`artifacts/open-seat`)
- Backend: Express 5 + cookie-parser + pino (`artifacts/api-server`)
- DB: Replit PostgreSQL + Drizzle ORM (`lib/db/src/schema/openSeat.ts`)
- Contract: OpenAPI 3.1 (`lib/api-spec/openapi.yaml`) + Orval (`@workspace/api-client-react`, `@workspace/api-zod`)

## Where things live

- `lib/db/src/schema/openSeat.ts` — All 10 core tables + 3 builder API tables + `email_codes`
- `artifacts/api-server/src/lib/permissions.ts` — Centralized `can(user, action, table)` enforcing no-free-mixing, address privacy, masjid vouching, and 18+ rules
- `artifacts/api-server/src/lib/queries.ts` — Core queries: `claimSeatTransactional`, `listPermittedTables`, `listMapMarkers` (~1 km grid snapping for home tables, exact pins for verified masjids), `confirmMealsTransactional`
- `artifacts/api-server/src/lib/seed.ts` — Idempotent demo data seeder (also exposed at `POST /api/admin/seed-demo`); calls `seedWorld.ts`
- `artifacts/api-server/src/lib/seedWorld.ts` — Demo masjids, vouched hosts and tonight's tables in ~45 cities (Canada; San Francisco, Washington DC, Michigan, New York and more in the USA; Middle East; Africa; India; Pakistan; Asia; London), each dated and timed in its own timezone. All names end in "(demo)", addresses are "Demo address · …"
- `artifacts/api-server/src/lib/payments.ts` — Payment events log, idempotent `markPledgePaid`, receipts, PayGood/LaunchGood reconciler (every 90 s)
- `artifacts/api-server/src/routes/webhooks.ts` — `POST /api/webhooks/paygood` (HMAC-SHA256 over the raw body, 5-minute replay window, de-duplicated by `Merchant-Webhook-Id`)
- `artifacts/api-server/src/routes/payments.ts` — Admin Payments console API (`/api/admin/payments*`)
- `artifacts/api-server/src/routes/places.ts` + `integrations/osm.ts` — City list, geocoding (OSM Nominatim) and the free OpenStreetMap masjid directory (Overpass, Nominatim fallback), cached in `lookup_cache`
- `artifacts/api-server/src/integrations/` — Server-side modules for `launchgood`, `paygood`, `qaf`, and `quran` (mock mode ready)
- `artifacts/open-seat/src/pages/` — Home, Tables (List + lazy-loaded MapLibre Map View), Table Detail (two-tap claim, address reveal, safety report), Virtual Seats (`/virtual-seats`), Auth, Host, Masjid Admin, Admin
- `artifacts/open-seat/src/components/tables-map.tsx` — Lazy-loaded dusk MapLibre GL world map: clustered lantern glows, ~1 km home cells, exact masjid pins, optional OSM masjid directory layer, max zoom 15, WebGL fallback
- `artifacts/api-server/src/lib/partners.ts` — links a LaunchGood campaign as a partner. With LaunchGood credentials set, one live campaign is linked at startup (`LAUNCHGOOD_FEATURED_CAMPAIGN_ID`, default `386381`; set it to an empty string to turn this off). Live campaigns only accept gifts on LaunchGood itself: sandbox test payments are refused against them, and nothing is marked served for them
- `artifacts/api-server/src/routes/share.ts` — `GET /api/share/t/:id`: the share link for a table. Returns Open Graph tags (seats left, area, iftar time; never an address or a name) and redirects to the table page. It lives under `/api` because the web app is served as static files
- `artifacts/open-seat/src/components/give-nearby.tsx` + `campaign-map.tsx` — "Give local" at the top of the Give page: LaunchGood campaigns near a point (`GET /api/give/nearby` → LaunchGood `GET /campaigns?nearMe=lat,lng,km`), grouped into iftars & food, masjid projects and families in need, as a list and a map, next to tonight's open seats nearby. Location is asked for only on a button press, has a typed alternative, is rounded to ~1 km before it leaves the server and is never stored. Without LaunchGood credentials it shows clearly labelled sample data
- `artifacts/open-seat/src/components/place-suggest.tsx` — area/city suggestions while typing (`GET /api/places/suggest`): areas already on Open Seat answer instantly, Photon (OpenStreetMap) adds the rest when it responds in time. Used on the Host form (the picked area's centre becomes the public map pin; the street address is never sent to a map service), the Seats search, Give local and the admin masjid form
- Admin payments: "Simulate LaunchGood gift" on a waiting pledge for the sample campaign adds a sample donor and runs the normal matching (LaunchGood has no webhooks or sandbox). It is refused for live campaigns
- Masjid Ramadan calendar (`/masjids/:id`, `pages/masjid-calendar.tsx`, `routes/nights.ts`, `lib/nights.ts`, tables `iftar_nights` + `night_gifts`) — a masjid lists its iftar nights and the cost of one; people take a whole night or contribute a share through PayGood (same webhook and reconciler as virtual seats). A night shows as sponsored only from paid gifts, a checkout holds its share for 30 minutes, sponsor names are whatever the sponsor typed (or anonymous), and "served" is set only by the masjid's admin. Listed on the Give page (`components/iftar-calendars.tsx`) and linked from the masjid console
- Check-in at the door (`routes/door.ts`, `lib/checkin.ts`, `pages/door.tsx`, `pages/check-in.tsx`, `components/seat-pass.tsx`) — every confirmed seat has a seat pass: a QR code and a 6-character code (letters that can't be misread). The QR opens `/check-in/<code>`, where the host or masjid running that table checks the guest in with one tap; the door list (`/door`) also takes typed codes and has an "Arrived" button per guest, with undo. Only the table's host or masjid can check a seat in, only around the table's date, and a checked-in seat can't be cancelled or marked no-show. Home's "guests checked in at the door" counts only real check-ins (`claims.checked_in_at`). The QR is drawn by `src/lib/qr.ts` (no package)
- Raise a calendar on LaunchGood (`routes/launchgoodDrafts.ts`, `components/launchgood-draft.tsx`, table `launchgood_drafts`) — a masjid admin turns the nights still to cover into a LaunchGood campaign draft (`POST /campaigns` with an `Idempotency-Key`): title, tagline, story and goal (the uncovered nights' cost, in whole units) are filled in from the calendar, cover and category are LaunchGood's "Food & water". LaunchGood creates API drafts, unpublished, in the account that owns the API app (`campaigns:create` scope); they are finished and submitted on launchgood.com. The card reads the draft's status and totals back from `GET /me/campaigns` (at most once a minute) and shows the campaign to the public only once it is live. One open campaign per masjid. Optional secrets: `LAUNCHGOOD_ORGANIZATION_ID` (create for a LaunchGood organization the owner administers) or `LAUNCHGOOD_ACCOUNT_COUNTRY` (default `CA`, for a personal campaign). Without LaunchGood credentials it makes a sample draft and sends nothing
- No masjid nearby (`routes/hostRequests.ts`, table `host_requests`) — on the Host page, someone with no masjid near them asks the Open Seat team to vouch for them (area picked from suggestions, nearest masjid optional, how they're connected to their community). Admins see the requests under Admin → Host requests. Approving one creates a single-use `OPEN-XXXXXX` code under a vouching record named `Open Seat · <city>` (source `open_seat_direct`, verified, no address), so guests always see who stands behind a table: a named masjid, or the Open Seat team
- Look and feel — teal-on-paper palette, Urbanist + DM Mono (`src/index.css`), logo mark `LogoMark` in `components/shell.tsx` and `public/favicon.svg`; each page rises in on navigation (`.page-enter`, off under reduced motion). The link preview image is `public/images/og-open-seat.png` (1200×630, rendered from the app's own dusk table scene)
- `artifacts/open-seat/src/components/launchgood-logo.tsx` — LaunchGood wordmark and heart mark (`public/images/launchgood-*.png`), tinted to the surrounding text colour
- `artifacts/open-seat/src/components/judge-tour.tsx` — the guided 5-step tour started from Home; it switches demo accounts, so it needs `DEMO_LOGIN` on
- Pledge page "served moment": `servedConfirmedAt` / `servedConfirmedBy` on a pledge say who confirmed the meals and when; the page polls and lights the table when that happens
- `artifacts/open-seat/src/lib/sun.ts` — The Maghrib Wave: day/night line and next-sunset maths (same NOAA formulas as the server). The Seats map is a globe with the night side shaded, a gold line where the sun is setting now, pulsing cities at iftar, a 24-hour time scrubber and a "Follow the sunset" camera tour. Everything is computed from the clock and real seat counts
- `artifacts/open-seat/src/pages/pledge.tsx`, `test-checkout.tsx`, `admin-payments.tsx` — pledge status + receipt, sandbox checkout, admin Payments & receipts
- `artifacts/open-seat/src/pages/settings.tsx` — Settings (`/settings`): profile, giving & receipts, my seats; for admins also Integrations (PayGood/LaunchGood/OSM status, webhook registration — secrets are never returned, only whether they're set) and Payments & webhooks
- `artifacts/open-seat/public/images/table-at-dusk.png` — Dusk courtyard iftar table poster (verified zero people/faces/animals)

## Architecture decisions

- **Replit Auth (OIDC with PKCE) + PostgreSQL sessions:** Browser login redirects to `/api/login`, exchanges tokens at `/api/callback`, stores sessions in PostgreSQL (`sessions`), and routes first-time users through `/auth` onboarding (first name, Brother/Sister, 18+). Profile photos are never stored or displayed (Rule #1). Quick Demo Accounts (`/api/auth/demo-login`) also create real PostgreSQL sessions so judges and testers can verify Brother/Sister/Host/Masjid Admin/Admin isolation in one tap.
- **Zero-leak list & map queries:** `listPermittedTables` and `listMapMarkers` project only public columns and never select `hosts.address`, `tables.contact_name`, or `tables.contact_value`. `listMapMarkers` snaps every home table to a ~1 km grid cell center on the server (merging tables in the same cell), caches responses for 60s (`private`), and the UI falls back to List when fewer than 5 tables are in view or WebGL is unavailable.
- **Single source of permission truth:** Every route calls `can(user, action, table)`.

- **Payments are only counted when paid:** a pledge starts `pending_payment` (PayGood) or `awaiting_donation` (LaunchGood) and adds no seats. PayGood: hosted invoice checkout → signed `invoices.InvoicePaid` webhook (with polling as a backup) → `pledged` + receipt. LaunchGood has no webhooks, so Open Seat polls each partner campaign's public supporter list and matches display name, currency, amount and time; "I've donated" is stored as pledged-but-unverified and doesn't count until the gift is seen. Without `PAYGOOD_MERCHANT_ID` (and outside live mode) pledges fall back to a clearly labelled Open Seat test checkout. Amounts are integer minor units; every gift is sadaqah.
- **Tonight is local:** each table's date and maghrib time are computed in its masjid's timezone (NOAA sunset), so "tonight" in Jakarta and in San Francisco are different calendar dates.
