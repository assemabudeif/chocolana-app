# شيكولانا — قصر السعادة · Chocolana

Production store (CHOCOLANA-004): Next.js App Router + TypeScript, Firestore,
Firebase Auth for admin. The previous clickable preview lives on `main`
(`index.html`); this branch (`feature/chocolana-production`) adds the real app
without touching `main`. The storefront UI is built on `feature/chocolana-ui`
on top of this scaffold. API contract: [docs/API_CONTRACT.md](docs/API_CONTRACT.md).

## Local development (emulator only, no billing)
```bash
npm install
cp .env.example .env.local   # fill public Firebase config when available
npm run emulators            # Firestore :8080, Auth :9099 (needs Java)
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_PROJECT_ID=demo-chocolana npm run seed:emulator
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIREBASE_PROJECT_ID=demo-chocolana npm run dev
```

## Checks
```bash
npm run typecheck
npm run lint
npm test          # unit tests
npm run test:rules  # Firestore rules tests against the emulator (needs Java)
npm run build
npm run test:api    # HTTP integration tests against fresh local Firestore/Auth emulators
```

## Production notes
- Never commit real secrets; Admin credentials come from environment variables
  (see `.env.example`).
- Image storage defaults to `IMAGE_STORAGE_PROVIDER=none` (admins paste image
  URLs). Enable `firebase-storage` only after the owner approves billing.
- Before an approved launch, apply Firestore rules and composite indexes from firebase.json; verify the indexes are ready.
- No deploy and no production Firestore use without the owner's approval.

Designed & built by **Assem Abu Deif** — [assemabudeif.com](https://assemabudeif.com)
