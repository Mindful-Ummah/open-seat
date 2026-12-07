# Open Seat

A mobile-first web app that shows tonight's spare iftar seats and lets a guest claim one in two taps. Hosts are vouched for by their masjid through an invite code. Every table also has virtual seats: a sponsor funds meals at a partner masjid's iftar abroad through LaunchGood, and those seats light up once the meals are confirmed as served.

Built for **BuildGood** (Ramadan Hackathon, December 7–10, 2026 · Social Good track).

---

## Who It Is For

- **Guests:** Muslims who would otherwise break their fast alone (converts, students, shift workers, elders).
- **Hosts & Masjids:** Families and verified masjids with room at their table, plus masjid admins who vouch for hosts and can claim seats on behalf of elders without smartphones.
- **Sponsors:** Donors who want to feed a fasting person through a partner masjid's LaunchGood campaign.

---

## Non-Negotiable Rules

These six constraints apply to every screen, asset, API response, and database query:

1. **No faces and no depictions of people.** No photos of people, no profile photos or user photo uploads, no avatars, emoji faces, illustrated characters, silhouettes, or animal figures. In 3D scenes, seats are represented by objects (lantern, place setting, cushion). Partner masjid photos show food, tables, and the building only, and require admin approval. People are identified in text only (first name or "Guest").
2. **No free mixing.** Table types are strictly **Brothers**, **Sisters**, and **Family** (plus **Masjid iftar**, stored as separate Brothers and Sisters tables). Users select Brother or Sister on first sign-in. Listing queries and server-side claim checks enforce matching rules; disallowed tables are omitted entirely. No chat or direct messaging exists.
3. **Addresses stay private.** Before a confirmed claim, guests see only neighbourhood and distance. Street address and host contact are never returned by list endpoints and are sent only to the host or a guest with a confirmed claim on that table. A masjid's own address is public.
4. **No unvouched home tables.** Home hosts must redeem a single-use invite code issued by a verified masjid before posting a table. Every table displays its vouching masjid.
5. **A virtual seat is a real meal.** Sponsored seats appear as **pledged** (unlit lantern) after donation and change to **served** (lit lantern) only when the partner masjid confirms that night's served meal count, oldest pledge first.
6. **Adults only.** Users confirm they are 18 or older. Children attend only inside a parent's claim.

---

## Tech Stack

| Layer | Choice |
| --- | --- |
| Frontend | React + TypeScript (Vite) |
| Styling | Tailwind CSS with design tokens (360px mobile-first) |
| 3D / Cinema | Three.js via React Three Fiber, drei, and bloom post-processing (lazy-loaded with poster, no-WebGL, and reduced-motion fallbacks) |
| Backend | Node.js + Express + TypeScript |
| Database | Replit Managed PostgreSQL (10 core tables + 3 builder API tables) |
| Auth | Email one-time code (no passwords, no Replit account required for guests) |
| File Storage | Replit App Storage (partner food photos & OG share previews) |
| Hosting | Replit Deployment |

---

## Builder APIs & Server Modules

All third-party APIs sit behind server-side modules with a built-in **mock mode** so development and demos keep working if an upstream API is slow or unavailable. Browser clients never see API keys.

| Module | API | Role in Open Seat | Cache / Rules |
| --- | --- | --- | --- |
| `launchgood` | LaunchGood API | Search campaigns, read partner campaign progress, list recent public donors as plain text | Cached 10 min; no avatars |
| `paygood` | PayGood API | In-app sandbox checkout for one-time virtual seats and nightly subscriptions until Eid | Sandbox only during hackathon; visible "test payment" label |
| `qaf` | Qaf API | Search classical Arabic texts for sourced evidence cards on feeding a fasting person | Cached 24h+; admin approval required before display |
| `quran` | Quran Foundation APIs | Verses with translation and reference for maghrib and confirmation screens | Cached 24h+; admin approval required before display |

### API Endpoint Summaries

_To be filled on Day 1 after reviewing each BuildGood portal API reference._

- **LaunchGood API:** _Pending documentation review_
- **PayGood API:** _Pending documentation review_
- **Qaf API:** _Pending documentation review_
- **Quran Foundation APIs:** _Pending documentation review_

---

## Environment Variables & Secrets

Store all secrets in **Replit Secrets** — never commit keys to the repository.

| Variable | Description |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string (provisioned by Replit) |
| `SESSION_SECRET` | Secret for signing user sessions |
| `DONATION_MODE` | One of `paygood_sandbox`, `launchgood_link`, `paygood_live`, or `mock` |
| `EMAIL_API_KEY` | Transactional email provider key for OTP codes and claim notices |
| `LAUNCHGOOD_API_KEY` | LaunchGood API credential (BuildGood portal) |
| `PAYGOOD_API_KEY` | PayGood sandbox credential (BuildGood portal) |
| `PAYGOOD_WEBHOOK_SECRET` | PayGood webhook verification secret |
| `QAF_API_KEY` | Qaf API credential (BuildGood portal) |
| `QURAN_API_KEY` | Quran Foundation API credential (BuildGood portal) |

---

## Data Model & Critical Guarantees

- **Core tables (10):** `users`, `masjids`, `invite_codes`, `hosts`, `tables`, `claims`, `partner_masjids`, `pledges`, `meal_confirmations`, `reports`.
- **Builder API tables (3):** `campaign_cache`, `sponsorship_plans`, `content_cards`.
- **Centralized permissions:** Every route calls `can(user, action, table)` to enforce gender/family matching, masjid vouching, and address privacy.
- **Three critical queries (covered by automated tests before UI):**
  1. Transactional seat claim with row locking (`seats_left >= party_size`, one active claim per guest per date).
  2. Filtered table listing that never selects `address` or `contact_value`.
  3. Transactional meal confirmation walking pledges oldest-first.

---

## Four-Day Build Plan (Dec 7–10, 2026)

- **Day 1 (Mon Dec 7):** Foundation, PostgreSQL schema & seed script, email OTP sign-in, masjid verification & invite codes, host table posting, filtered tonight's tables list, `can()` tests, design tokens, dusk poster image, and four API modules in mock mode.
- **Day 2 (Tue Dec 8):** Claim flow with transactional locking, confirmation screen revealing address/contact, cancellations, masjid admin claim-for-elder, masjid iftar dual-table posting, share links & WhatsApp share, reporting & admin moderation, live LaunchGood module, content card approval, and Scene 1 (`TableScene`) with poster fallback.
- **Day 3 (Wed Dec 9):** Partner masjid records, virtual table stepper, PayGood sandbox checkout & webhook, `My table tonight`, partner meal confirmation, food photo upload + approval, Scenes 2–4, reduced-motion & no-WebGL fallbacks.
- **Day 4 (Thu Dec 10):** Tester fixes, Scene 5 (maghrib) if all Musts pass, mobile performance & accessibility pass, production demo seed + judge guest path, README & asset licences, final submission checks.

---

## Setup & Development

_Setup commands, seed script usage, and test commands will be updated here once the Replit project scaffold is initialized on Day 1._

---

## Decisions & Open Choices

Where the build brief leaves an implementation detail open, the simpler choice is documented here:

- _To be recorded as Day 1–4 decisions are made._

---

## Third-Party Assets & Licences

| Asset | Source | Licence | Notes |
| --- | --- | --- | --- |
| _None added yet_ | — | — | All assets verified free of faces, people, silhouettes, and animals |
