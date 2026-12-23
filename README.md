# شيكولانا — قصر السعادة · Chocolana

Production store (CHOCOLANA-004): Next.js App Router + TypeScript, Firestore,
Firebase Auth for admin. The previous clickable preview lives on `main`
(`index.html`); this branch (`feature/chocolana-production`) adds the real app
without touching `main`. The bilingual storefront is at `/` and the authenticated management dashboard at `/admin` on the UI branch. API contract: [docs/API_CONTRACT.md](docs/API_CONTRACT.md).

## Isolated cloud development (emulator only, no billing; not on owner laptop)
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
npm run test:api    # HTTP integration tests against fresh isolated Firestore/Auth emulators
# Cloud/CI only (do NOT run Firebase emulators on the owner laptop):
npx playwright install chromium
npm run test:browser # builds an emulator-configured Next.js app, seeds disposable data, tests real browser flows
```

## Launch checklist

- Use a separate Firebase project for the live store. Enable email/password Authentication and create Firestore; verify region and billing plan.
- Configure the public Firebase SDK settings and server-only Admin credentials in the hosting environment, not Git or chat. Remove all emulator environment variables for a production deployment. Rebuild after setting public variables.
- Provision the shop owner account through Firebase Authentication, then create `admins/<uid>` with `active: true` via the trusted console/Admin SDK. Do not expose a public admin signup path.
- Deploy the approved rules/indexes only to the intended live Firebase project and verify indexes are ready. Configure store settings (delivery fee, pickup and ordering status) via the authenticated dashboard.
- Verify the live setup: catalog, pickup/delivery checkout with approved test data, order appearance and cancellation, and non-admin denial. Ordering defaults closed until the launch checks pass. Before opening public COD orders, enable appropriate edge abuse protection (Vercel WAF rate limit/challenge on POST /api/orders) and agree the shop’s pending-order verification/cancellation process. The app limits quantities and successful reservations by phone and Vercel IP but cannot verify possession of a phone number. Review and cancel unconfirmed orders promptly to release stock; automatic expiry is not enabled.
- Optional image provider remains off by default: use public HTTPS image URLs; storage provisioning and billing require separate approval.

## Production notes
- Never commit real secrets; Admin credentials come from environment variables
  (see `.env.example`).
- Image storage defaults to `IMAGE_STORAGE_PROVIDER=none` (admins paste image
  URLs). Enable `firebase-storage` only after the owner approves billing.
- Before an approved launch, apply Firestore rules and composite indexes from firebase.json; verify the indexes are ready.
- No deploy and no production Firestore use without the owner's approval.

Designed & built by **Assem Abu Deif** — [assemabudeif.com](https://assemabudeif.com)
