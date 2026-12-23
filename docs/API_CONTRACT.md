# Chocolana API Contract (CHOCOLANA-004)

Base branch: `feature/chocolana-production` (scaffold + backend).
UI branch `feature/chocolana-ui` builds on top of it — no duplicate scaffold.

## Rules
- Money is always integer piasters: `pricePiasters`, `totalPiasters`, `currency: "EGP"`.
  Clients never send prices or totals; the server prices every order.
- Localized text is flat: `nameAr/nameEn/descriptionAr/descriptionEn`.
- Errors: `{ "error": { "code": "...", "message": "..." } }` with codes
  `VALIDATION`, `PRODUCT_UNAVAILABLE`, `INSUFFICIENT_STOCK`, `ORDER_NOT_FOUND`,
  `ORDERING_CLOSED`, `INVALID_TRANSITION`, `UNAUTHORIZED`, `FORBIDDEN`,
  `IMAGE_STORAGE_NOT_CONFIGURED`, `DELIVERY_CITY_NOT_SUPPORTED`, `DELIVERY_NOT_CONFIGURED`,
  `PICKUP_DISABLED`, `IDEMPOTENCY_KEY_REUSED`.

## Catalog (public)
- `GET /api/catalog?category=<slug>&search=<q>` → `{ categories, products }` (active only)
- `GET /api/products/<slug>` → `{ product }`
- Category: `{ id, slug, nameAr, nameEn, sortOrder, imageUrl|null, active }`
- Product: `{ id, sku, slug, nameAr, nameEn, descriptionAr, descriptionEn, categoryId,
  pricePiasters, compareAtPiasters|null, stock, imageUrl|null, imageUrls[], tags[], active }`

## Store settings (public)
- `GET /api/settings` → `{ settings: { orderingOpen, deliveryFeePiasters|null,
  deliveryCityAr, deliveryCityEn, pickupEnabled, currency } }`
  (also included as `settings` in `GET /api/catalog`). Checkout shows
  subtotal + delivery fee + total before confirmation; `deliveryFeePiasters: null`
  means delivery is not configured yet. No fee is ever assumed.
- Delivery is **Mallawi only**, enforced server-side on `POST /api/orders`.

## Orders (guest checkout)
- `POST /api/orders`
  ```json
  {
    "clientRequestId": "<uuid, generated once per checkout attempt>",
    "items": [{ "productId": "...", "qty": 1 }],
    "fulfillment": "delivery | pickup",
    "paymentMethod": "cod",
    "customer": { "name": "...", "phone": "..." },
    "address": { "city": "...", "area": "...", "street": "...", "notes": "..." }
  }
  ```
  `address` is required only for delivery.
- → `201 { orderId, orderNumber, subtotalPiasters, deliveryFeePiasters, totalPiasters, status: "pending" }`
- Replaying the same `clientRequestId` with the same payload returns the same order
  with `200` and does not decrement stock again (idempotent). Reusing the key with a
  different payload is rejected `409 IDEMPOTENCY_KEY_REUSED`.
- Price/stock are verified and stock is decremented atomically in one transaction.

## Admin (Firebase Auth ID token)
Header: `Authorization: Bearer <idToken>`; the user must have `admins/{uid}.active == true`.
- `GET|POST /api/admin/products`, `PATCH /api/admin/products/<id>` (delete = `active:false`)
- `GET|POST /api/admin/categories`, `PATCH /api/admin/categories/<id>`
- `GET /api/admin/orders?status=`, `PATCH /api/admin/orders/<id>` with
  `{ "status": "pending|confirmed|preparing|out_for_delivery|delivered|cancelled" }`
  (cancelling restores stock exactly once)
- `GET|PATCH /api/admin/settings` (delivery fee, orderingOpen, pickupEnabled; delivery city is fixed/read-only)
- `POST /api/admin/uploads { filename, contentType }` → `{ uploadUrl, publicUrl }`,
  or `501 IMAGE_STORAGE_NOT_CONFIGURED` when storage is not configured
  (default; admins paste an `imageUrl` instead — no billing required).

## Firestore
Collections: `categories`, `products`, `orders`, `admins`, `settings/store`,
`idempotencyKeys`. Public read for active catalog/settings only; client writes are
denied for all clients, including authenticated admins; all writes go through the validated server API (Admin SDK). Admins can read orders and hidden catalog. The delivery city is fixed in server code independently of stored settings. Composite query indexes are declared in `firestore.indexes.json`.

Out of launch scope (demo only): box designer, coupons, gift cards.
