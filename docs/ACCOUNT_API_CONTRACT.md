# Chocolana 2.0 — P1 Customer Account API

All endpoints require `Authorization: Bearer <Firebase ID token>` from Email/Password Auth. Customer identity is derived solely from the verified token; client-supplied UID, email, role and verification state are rejected. All account responses are `Cache-Control: private, no-store`.

## Profile
- `GET /api/account/profile`: `{profile:{uid,email,displayName,phone,emailVerified}}`; lazy creation of the owner-only record. The email and verification state come from the latest verified token.
- `PATCH /api/account/profile`: `{displayName?: string,phone?: string|null}`; at least one field. Name 1–80 trimmed; Egyptian mobile normalized to local `01[0125]` plus eight digits, or `null` to clear. Returns `{profile}`.

## Saved addresses
- `GET /api/account/addresses` -> `{addresses:[{id,label,city,area,street,notes,isDefault}]}`; default first, then oldest.
- `POST /api/account/addresses` -> `201 {address}`. `label` max 40, `area` max 80, `street` max 160; all required. `city` accepts `Mallawi` or `ملوي`, and is stored as `Mallawi`; notes optional max 300 and `isDefault` optional boolean. First address is automatically default.
- `PATCH /api/account/addresses/[id]` -> `200 {address}`; partial validated fields, unknown fields rejected.
- `DELETE /api/account/addresses/[id]` -> `200 {deleted:true,defaultAddressId:string|null}`. Deleting the current default promotes oldest remaining address. Maximum 10 addresses per account; parent document serialization in a transaction protects count/default against concurrent requests. Explicitly unsetting the current default when alternatives exist is rejected (select another default instead). A cross-account address ID returns 404 without revealing existence.

## Deletion request
- `GET /api/account/deletion-request`: `200 {deletionRequest:null}` before submission, or the current owner's persisted pending request; read-only.
- `POST /api/account/deletion-request`: empty JSON object or empty body; `201 {deletionRequest:{status:"pending",requestedAt}}` initially and `200` with the same pending request on retry. Does **not** delete the account or order records immediately; handling is a later administrative workflow.

## Errors
`{error:{code,message}}`. `401 UNAUTHORIZED`, `400 VALIDATION`, `400 DELIVERY_CITY_NOT_SUPPORTED`, `400 DEFAULT_ADDRESS_REQUIRED`, `404 ADDRESS_NOT_FOUND`, `409 ADDRESS_LIMIT`, `500 INTERNAL`. Server decides role and ownership, not request inputs. Password reset/verification use Firebase Auth client SDK; after verification refresh the user/token. Client Firestore reads/writes of `users/**` are denied for all roles. Existing admin and guest APIs unchanged.

## Tests (emulator only)
`npm run test`, `npm run test:rules`; build with fake `demo-chocolana` client configuration and run `npm run test:account-api` (script refuses non-loopback emulator host). No production secrets/data.
