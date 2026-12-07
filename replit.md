# Open Seat

A mobile-first web app for BuildGood (Dec 7–10, 2026) that shows tonight's spare iftar seats and lets guests claim one in two taps, with masjid-vouched hosts, strict privacy and no-free-mixing rules, and virtual seats funded through LaunchGood.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the Express API server
- `pnpm --filter @workspace/open-seat run dev` — run the React + Vite web app
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate React Query hooks and Zod schemas from `lib/api-spec/openapi.yaml`
- `pnpm --filter @workspace/db run push` — push Drizzle schema changes to PostgreSQL (dev only)
- `pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/permissions.test.ts ../artifacts/api-server/src/lib/queries.test.ts` — run permission engine and critical query tests
- Required env: `DATABASE_URL`, `SESSION_SECRET`, optional `DONATION_MODE` (`mock` | `paygood_sandbox` | `launchgood_link` | `paygood_live`), `EMAIL_API_KEY`, `LAUNCHGOOD_API_KEY`, `PAYGOOD_API_KEY`, `QAF_API_KEY`, `QURAN_API_KEY`

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Frontend: React + Vite + Tailwind CSS + Wouter (`artifacts/open-seat`)
- Backend: Express 5 + cookie-parser + pino (`artifacts/api-server`)
- DB: Replit PostgreSQL + Drizzle ORM (`lib/db/src/schema/openSeat.ts`)
- Contract: OpenAPI 3.1 (`lib/api-spec/openapi.yaml`) + Orval (`@workspace/api-client-react`, `@workspace/api-zod`)

## Where things live

- `lib/db/src/schema/openSeat.ts` — All 10 core tables + 3 builder API tables + `email_codes`
- `artifacts/api-server/src/lib/permissions.ts` — Centralized `can(user, action, table)` enforcing no-free-mixing, address privacy, masjid vouching, and 18+ rules
- `artifacts/api-server/src/lib/queries.ts` — Three critical queries: `claimSeatTransactional`, `listPermittedTables`, `confirmMealsTransactional`
- `artifacts/api-server/src/lib/seed.ts` — Idempotent demo data seeder (also exposed at `POST /api/admin/seed-demo`)
- `artifacts/api-server/src/integrations/` — Server-side modules for `launchgood`, `paygood`, `qaf`, and `quran` (mock mode ready)
- `artifacts/open-seat/src/pages/` — Home, Tables, Table Detail, Auth, Host, Masjid Admin, Admin
- `artifacts/open-seat/public/images/table-at-dusk.png` — Dusk courtyard iftar table poster (verified zero people/faces/animals)

## Architecture decisions

- **Replit Auth (OIDC with PKCE) + PostgreSQL sessions:** Browser login redirects to `/api/login`, exchanges tokens at `/api/callback`, stores sessions in PostgreSQL (`sessions`), and routes first-time users through `/auth` onboarding (first name, Brother/Sister, 18+). Profile photos are never stored or displayed (Rule #1). Quick Demo Accounts (`/api/auth/demo-login`) also create real PostgreSQL sessions so judges and testers can verify Brother/Sister/Host/Masjid Admin/Admin isolation in one tap.
- **Zero-leak list queries:** `listPermittedTables` projects only public columns and never selects `hosts.address` or `tables.contact_value`.
- **Single source of permission truth:** Every route calls `can(user, action, table)`.
