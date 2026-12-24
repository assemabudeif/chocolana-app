/**
 * Idempotent migration script to backfill embedded default variants on legacy
 * single-price Firestore product documents without deleting any existing field.
 *
 * Usage:
 *   node scripts/migrate-variants.mjs --dry-run
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/migrate-variants.mjs
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/sa.json FIREBASE_PROJECT_ID=... node scripts/migrate-variants.mjs
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

export const DEFAULT_VARIANT_ID = "default";

/**
 * Computes an additive in-place patch for a legacy single-price product doc,
 * or returns null when `variants` already exists and is non-empty.
 */
export function buildLegacyVariantMigrationPatch(product) {
  if (Array.isArray(product?.variants) && product.variants.length > 0) {
    return null;
  }
  const pricePiasters = Number.isSafeInteger(product?.pricePiasters) ? product.pricePiasters : 0;
  const stock = Number.isSafeInteger(product?.stock) ? Math.max(0, product.stock) : 0;
  const active = product?.active !== false;
  const variant = {
    id: DEFAULT_VARIANT_ID,
    sku: typeof product?.sku === "string" ? product.sku : "",
    sizeAr: "الحجم القياسي",
    sizeEn: "Standard",
    fillingAr: "",
    fillingEn: "",
    pricePiasters,
    compareAtPiasters: Number.isSafeInteger(product?.compareAtPiasters) ? product.compareAtPiasters : null,
    stock,
    active,
    sortOrder: 0,
  };
  return {
    variants: [variant],
    priceFromPiasters: pricePiasters,
    stock: active ? stock : 0,
  };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const isEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

  if (!isEmulator && (!process.env.GOOGLE_APPLICATION_CREDENTIALS || !existsSync(process.env.GOOGLE_APPLICATION_CREDENTIALS))) {
    throw new Error("Set FIRESTORE_EMULATOR_HOST or GOOGLE_APPLICATION_CREDENTIALS before running migrate-variants.");
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID ??
    process.env.GCLOUD_PROJECT ??
    (isEmulator ? "demo-chocolana" : undefined);
  if (!projectId) {
    throw new Error("Set FIREBASE_PROJECT_ID or GCLOUD_PROJECT.");
  }

  if (isEmulator) {
    initializeApp({ projectId });
  } else {
    const rawKey = JSON.parse(await readFile(process.env.GOOGLE_APPLICATION_CREDENTIALS, "utf8"));
    initializeApp({ credential: cert(rawKey), projectId });
  }

  const db = getFirestore();
  const snap = await db.collection("products").get();
  let migrated = 0;
  let skipped = 0;
  const now = Timestamp.now();

  for (const doc of snap.docs) {
    const patch = buildLegacyVariantMigrationPatch(doc.data());
    if (!patch) {
      skipped += 1;
      continue;
    }
    if (!dryRun) {
      await doc.ref.update({
        ...patch,
        updatedAt: now,
      });
    }
    migrated += 1;
    console.log(`${dryRun ? "[dry-run] would migrate" : "migrated"} product ${doc.id} (sku=${patch.variants[0].sku}, stock=${patch.stock}, price=${patch.priceFromPiasters})`);
  }

  console.log(JSON.stringify({ dryRun, total: snap.size, migrated, skipped }));
}

const isDirectRun = process.argv[1] && new URL(import.meta.url).pathname === process.argv[1];
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
