# Open Seat Mobile (Expo / React Native)

Native iOS & Android companion app for Open Seat. Connects directly to the shared Express API (`@workspace/api-client-react`) with Bearer token auth, native location, haptics, and scannable QR door check-in passes.

## Local Setup (Fastest — uses the live API)

1. Install dependencies from the repo root:
   ```bash
   pnpm install
   ```
2. Create `artifacts/open-seat-mobile/.env.local` from the example:
   ```bash
   cp artifacts/open-seat-mobile/.env.example artifacts/open-seat-mobile/.env.local
   ```
   By default this points `EXPO_PUBLIC_API_URL` to `https://open-seat.replit.app` so you can build and test mobile screens immediately without running PostgreSQL locally.
3. Start Expo locally:
   ```bash
   pnpm --filter @workspace/open-seat-mobile run dev:local
   ```
4. Test on:
   - **Your phone:** Scan the terminal QR code with **Expo Go** (iOS or Android).
   - **iOS Simulator (macOS):** Press `i` in the Expo terminal.
   - **Android Emulator:** Press `a` in the Expo terminal.

## Full Local Stack (Optional — local Express API + PostgreSQL)

1. Set `DATABASE_URL` and `SESSION_SECRET` in your environment, then push the schema:
   ```bash
   pnpm --filter @workspace/db run push
   ```
2. Start the API server on port 8080:
   ```bash
   PORT=8080 pnpm --filter @workspace/api-server run dev
   ```
3. Point `artifacts/open-seat-mobile/.env.local` to your local API:
   - iOS Simulator: `EXPO_PUBLIC_API_URL=http://localhost:8080`
   - Android Emulator: `EXPO_PUBLIC_API_URL=http://10.0.2.2:8080`
   - Physical phone on same Wi-Fi: `EXPO_PUBLIC_API_URL=http://<YOUR_LAN_IP>:8080`

## Updating API Contracts

If you add or change API routes in `artifacts/api-server`:
1. Update `lib/api-spec/openapi.yaml`
2. Regenerate typed React Query hooks:
   ```bash
   pnpm --filter @workspace/api-spec run codegen
   ```
3. Verify TypeScript across the monorepo:
   ```bash
   pnpm run typecheck
   ```

## Pushing Back to Replit

Commit and push your changes to `Mindful-Ummah/open-seat` (`main` or a PR). Back in Replit, pull the latest changes, preview in Expo Go from Replit's Preview panel, and publish to iOS TestFlight / App Store Connect via **Publishing → Expo Launch**.
