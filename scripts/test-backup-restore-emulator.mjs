/**
 * End-to-end emulator backup + restore drill (#571 / #572 / #574 / #576).
 *
 * Proves:
 * 1. An order placed in emulator decrements product stock and stores its idempotency key.
 * 2. Exporting backup captures orders + linked `idempotencyKeys` (+ receiptTokenHash) while
 *    excluding `rateLimits`/`orderRateLimits`.
 * 3. Wiping the emulator and running `scripts/backup-restore.mjs --clean` restores
 *    the exact orders, products, settings, and idempotency keys.
 * 4. Replaying the exact same `POST /api/orders` after restore returns `replayed: true`
 *    with the original `orderId` and ZERO double-decrement of product stock;
 *    wrong `receiptToken` on `/api/orders/receipt` returns `404`, while right token succeeds.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw Error("Run under Firebase emulators: npm run test:backup-restore");
}

const projectId = process.env.FIREBASE_PROJECT_ID || "demo-chocolana";
initializeApp({ projectId });
const db = getFirestore();
const base = "http://127.0.0.1:3179";
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3179"],
  {
    env: {
      ...process.env,
      FIREBASE_PROJECT_ID: projectId,
      IMAGE_STORAGE_PROVIDER: "none",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: "inherit",
  },
);

const tempOutDir = mkdtempSync(join(tmpdir(), "chocolana-backup-drill-"));

async function call(path, { method = "GET", body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  return { status: res.status, data: await res.json() };
}

try {
  for (let i = 0; i < 60; i++) {
    try {
      await fetch(base, { signal: AbortSignal.timeout(1000) });
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  await db.collection("settings").doc("store").set({
    orderingOpen: true,
    pickupEnabled: true,
    deliveryFeePiasters: 2500,
    deliveryCityAr: "ملوي",
    deliveryCityEn: "Mallawi",
  });
  await db.collection("categories").doc("cat-drill").set({
    active: true,
    slug: "drill-cat",
    sortOrder: 1,
    nameAr: "تشكيلة",
    nameEn: "Drill",
  });
  await db.collection("products").doc("prod-drill").set({
    sku: "DRILL-1",
    slug: "drill-box",
    categoryId: "cat-drill",
    active: true,
    stock: 5,
    pricePiasters: 15000,
    nameAr: "علبة اختبار",
    nameEn: "Drill Box",
  });

  const orderReq = {
    clientRequestId: randomUUID(),
    receiptToken: randomUUID(),
    expectedTotalPiasters: 15000,
    items: [{ productId: "prod-drill", qty: 1 }],
    fulfillment: "pickup",
    paymentMethod: "cod",
    customer: { name: "QA Restore", phone: "01012345678" },
  };
  const created = await call("/api/orders", { method: "POST", body: orderReq });
  assert.equal(created.status, 201);
  const originalOrderId = created.data.orderId;
  assert.ok(originalOrderId);
  assert.equal((await db.collection("products").doc("prod-drill").get()).data().stock, 4);

  // Add an orphaned key to confirm orphan pruning in export
  await db.collection("idempotencyKeys").doc("orphan-expired-key").set({
    orderId: "non-existent-order",
    receiptTokenHash: "deadbeef",
  });

  const exportRes = spawnSync(
    process.execPath,
    ["scripts/backup-export.mjs", "--out", tempOutDir, "--allow-unencrypted-emulator"],
    { encoding: "utf8", env: { ...process.env, FIREBASE_PROJECT_ID: projectId } },
  );
  assert.equal(exportRes.status, 0, exportRes.stderr);

  const files = readdirSync(tempOutDir);
  const manifestName = files.find((f) => f.startsWith("chocolana-manifest-"));
  const backupName = files.find((f) => f.startsWith("chocolana-backup-"));
  assert(manifestName && backupName, "Missing backup or manifest output");

  const manifest = JSON.parse(readFileSync(join(tempOutDir, manifestName), "utf8"));
  assert.equal(manifest.collectionCounts.orders, 1);
  assert.equal(manifest.collectionCounts.idempotencyKeys, 1);
  assert.equal(manifest.orphanedIdempotencyKeysSkipped, 1);
  assert.deepEqual(manifest.excludedCollections, ["rateLimits", "orderRateLimits"]);

  // Simulate data loss before restore
  await db.collection("orders").doc(originalOrderId).delete();
  await db.collection("idempotencyKeys").doc(orderReq.clientRequestId).delete();
  await db.collection("products").doc("prod-drill").delete();

  const restoreRes = spawnSync(
    process.execPath,
    [
      "scripts/backup-restore.mjs",
      "--in",
      join(tempOutDir, backupName),
      "--manifest",
      join(tempOutDir, manifestName),
      "--clean",
    ],
    { encoding: "utf8", env: { ...process.env, FIREBASE_PROJECT_ID: projectId } },
  );
  assert.equal(restoreRes.status, 0, restoreRes.stderr);

  // Verify replay returns original order (HTTP 200) without deducting stock twice
  const replay = await call("/api/orders", { method: "POST", body: orderReq });
  assert.equal(replay.status, 200);
  assert.equal(replay.data.orderId, originalOrderId);
  assert.equal((await db.collection("products").doc("prod-drill").get()).data().stock, 4);

  // Verify receipt token integrity
  const wrongReceipt = await call("/api/orders/receipt", {
    method: "POST",
    body: { clientRequestId: orderReq.clientRequestId, receiptToken: randomUUID() },
  });
  assert.equal(wrongReceipt.status, 404);

  const rightReceipt = await call("/api/orders/receipt", {
    method: "POST",
    body: { clientRequestId: orderReq.clientRequestId, receiptToken: orderReq.receiptToken },
  });
  assert.equal(rightReceipt.status, 200);
  assert.equal(rightReceipt.data.orderId, originalOrderId);

  console.log("PASS backup+restore emulator replay & token integrity drill (#574/#576)");
} finally {
  rmSync(tempOutDir, { recursive: true, force: true });
  server.kill("SIGTERM");
  await db.terminate();
}
