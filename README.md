# Open Seat

A mobile-first web app for **BuildGood (Dec 7–10, 2026 — Social Good track)** that shows tonight's spare iftar seats and lets guests claim one in two taps, with masjid-vouched hosts, strict privacy and no-free-mixing rules, and virtual seats funded through LaunchGood.

## Non-Negotiable Principles

1. **No faces, people, or animals anywhere** — zero profile photos, avatars, stock portraits, silhouettes, or animal drawings. Warm typography, courtyard geometry, and clean surfaces only.
2. **No free mixing** — every table is strictly **Brothers**, **Sisters**, or **Family** (married couples or parents with children, party size 2+). Disallowed tables are omitted server-side, never greyed out.
3. **Private addresses stay private** — street addresses and host contact details are never returned in list queries and are revealed only to the host, a guest with a confirmed claim, or a public masjid iftar.
4. **No unvouched home tables** — home hosts must redeem a single-use invite code issued by a verified masjid admin.
5. **Virtual seats stay truthful** — pledged seats change to served only when a partner masjid confirms meals served (allocated oldest-first).
6. **Adults 18+ only** — enforced during sign-in onboarding and in the permission engine.

## Stack

- **Monorepo:** pnpm workspaces, Node.js 24, TypeScript 5.9
- **Frontend:** React + Vite + Tailwind CSS + Wouter (`artifacts/open-seat`)
- **Backend:** Express 5 + Pino (`artifacts/api-server`)
- **Database:** PostgreSQL + Drizzle ORM (`lib/db/src/schema/openSeat.ts`)
- **API Contract:** OpenAPI 3.1 (`lib/api-spec/openapi.yaml`) + Orval codegen (`@workspace/api-client-react`, `@workspace/api-zod`)

## Implemented Features

- [x] Full PostgreSQL schema (10 core tables + 3 Builder API tables + `sessions`)
- [x] Centralized `can(user, action, table)` permission engine + 6 unit tests
- [x] Critical transactional queries (`claimSeatTransactional`, `listPermittedTables`, `listMapMarkers`, `confirmMealsTransactional`) + 4 PostgreSQL integration tests
- [x] Replit Auth (OIDC with PKCE, PostgreSQL sessions) + first-time onboarding (Brother/Sister, 18+) + Quick Demo Accounts switcher
- [x] Open Seat Admin (`/admin`), Masjid Admin invite codes (`/masjid-admin`), Host onboarding & table posting (`/host`)
- [x] Permission-filtered Tonight's Tables (`/tables`) & Table Detail (`/tables/:id`) with two-tap seat claiming, private address reveal, guest/host cancellations, and no-show tracking
- [x] Privacy-preserving Map View on Tonight's Tables (`GET /api/tables/map`, List / Map toggle): lazy-loaded dark indigo MapLibre GL JS + OpenStreetMap vector tiles, ~1 km server-side grid snapping and cell merging for home tables (exact coordinates never sent), exact pins for verified masjid iftars, max zoom 15, 60-second private caching, 5-table minimum list fallback, and automatic WebGL fallback
- [x] Safety reporting on tables (`POST /api/reports`) and moderation queues for Masjid Admins and Open Seat Admins (resolve or hide table)
- [x] Virtual Seats with LaunchGood (`/virtual-seats`): partner masjid campaign progress, live pledged vs. confirmed served counters, seat pledging, and partner meal confirmation (`pledged` → `served` oldest-first)
- [x] Dusk poster Home screen (`/`) with Maghrib time, live open seat count, and approved Surah Al-Insan verse
- [x] Four mock-mode Builder API modules (`launchgood`, `paygood`, `qaf`, `quran`)

## Local / Replit Commands

```bash
# Typecheck entire workspace
pnpm run typecheck

# Push Drizzle schema to PostgreSQL
pnpm --filter @workspace/db run push

# Run permission engine and critical PostgreSQL query tests
pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/permissions.test.ts ../artifacts/api-server/src/lib/queries.test.ts

# Regenerate OpenAPI types and React Query hooks
pnpm --filter @workspace/api-spec run codegen
```

## Environment Variables

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `SESSION_SECRET` | Yes | HMAC secret for HTTP-only session cookies |
| `DONATION_MODE` | Optional | `mock` (default), `paygood_sandbox`, `launchgood_link`, or `paygood_live` |
| `EMAIL_API_KEY` | Optional | If unset, sign-in displays the 6-digit code inline for demo/testing |
| `LAUNCHGOOD_API_KEY` | Optional | Enables live LaunchGood campaign reads |
| `PAYGOOD_API_KEY` | Optional | Enables PayGood sandbox/live virtual seat donations |
| `QAF_API_KEY` | Optional | Enables Qaf verified hadith lookups |
| `QURAN_API_KEY` | Optional | Enables Quran Foundation verse lookups |
