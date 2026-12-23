# CHOCOLANA-004 scaffold test results (Muse CTO / Astro, 2026-12-22)

Base: `main` @ 30c3a37. Target branch: `feature/chocolana-production`.
No `.env`, credentials, or `node_modules` in this package.

- `npm run typecheck` — PASS
- `npm run lint` — PASS (0 errors, 0 warnings)
- `npm test` (unit) — PASS, 11/11
- `npm run build` — PASS, all API routes present:
  /api/catalog, /api/products/[slug], /api/settings, /api/orders,
  /api/admin/{products,categories,orders,settings,uploads} (+ [id] routes)
- `npm run test:rules` (Firestore emulator) — NOT VERIFIED in the author's
  environment: the Firestore emulator answered `http2 exception` to gRPC
  connections there (Java 17 and 21, multiple ports), so rules tests and
  emulator E2E timed out. Re-run in an independent environment before merge.

## P1 hardening follow-up (2026-12-23)

- Typecheck, lint, unit (11/11), production build: PASS.
- Firestore rules: PASS 5/5; HTTP API integration: PASS 15/15 against isolated cloud-hosted Firestore/Auth emulators. The first attempt was paused, then resumed after owner approved cloud-only testing. No emulator ran on owner laptop. Production Firebase/index readiness and browser UI are not yet verified.
- Changes: deny direct client writes even for admins; fix Mallawi as server-side delivery city; declare composite query indexes; expand rules tests and add HTTP integration tests.

## Storefront and admin integration (2026-12-23)

- `npm run typecheck`, `npm run lint`, `npm run build` (no emulator public config): PASS.
- Unit validation: 12/12, including clearing optional localized product descriptions.
- Firestore rules: 5/5; API integration: 15/15 (isolated cloud Firestore/Auth emulators).
- Browser integration: 15/15 using Chromium with production Next.js build configured for isolated test Firebase. Verified Arabic/English direction, mobile/desktop widths, genuine admin authentication and non-admin denial, create category/product, price in integer piasters, editing/clearing description, store settings, product search/detail, checkout COD with server total/stock, order visible to admin, cancellation/restock and logout.
- Total: 47 passed checks across four suites. No emulator on owner's laptop, no live Firebase or actual customer orders used. Live Firebase configuration, deployment, domain and production checkout remain unverified.

## Release hardening regression (2026-12-23)

- PASS: typecheck, lint, production build (without emulator config), unit 14/14, Firestore rules 5/5, HTTP API 25/25, browser 19/19 (63 checks total).
- Browser verified stale price requires fresh confirmation (no stock reservation before acceptance), committed checkout with lost response and page reload recovers a private receipt without a duplicate, stale admin absolute inventory edit fails safely and refreshes data, cancellation restores stock, RTL/LTR and responsive both widths.
- API also verified wrong receipt token denied, no customer fields in public receipt, excessive quantities/throttling, closed-by-default order reception, hidden categories, product ID lookup and concurrent order stock safety. Pickup-specific transition covered by unit test.
- All testing cloud-only using disposable Firebase/Auth emulators; no live Firebase, no actual customer orders. Before enabling real public orders: verify Firebase/Vercel production config and indexes, configure edge WAF abuse controls, agree owner process for stale pending reservations; no automatic reservation expiry or phone possession verification. The site can launch with ordering closed.
