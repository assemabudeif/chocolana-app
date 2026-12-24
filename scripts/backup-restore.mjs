/**
 * Emulator-only backup restore script for Chocolana (#571 / #572 / #574 / #576).
 *
 * Safety invariants:
 * - HARD-REFUSES unless `FIRESTORE_EMULATOR_HOST` is set.
 * - HARD-REFUSES any non-`demo-*` projectId so production data can never be touched.
 * - Decrypts `.age` bundles directly in memory (via stdout) without writing plaintext PII to disk.
 * - Restores `orders` AND linked `idempotencyKeys` together, then verifies referential parity.
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { initializeApp } from "firebase-admin/app";
import { GeoPoint, Timestamp, getFirestore } from "firebase-admin/firestore";
import {
  BACKUP_COLLECTIONS,
  BACKUP_USER_SUBCOLLECTIONS,
} from "./backup-export.mjs";

export function assertEmulatorRestoreEnvironment(projectId) {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw Error("Refusing restore: FIRESTORE_EMULATOR_HOST must be set (emulator-only drill tool).");
  }
  if (!projectId || !projectId.startsWith("demo-")) {
    throw Error(`Refusing restore for project "${projectId}": only demo-* emulator projects are permitted.`);
  }
}

export function deserializeFirestoreValue(value, db) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => deserializeFirestoreValue(item, db));
  }
  if (typeof value === "object") {
    if (value._type === "timestamp" && typeof value.value === "string") {
      return Timestamp.fromDate(new Date(value.value));
    }
    if (value._type === "geopoint" && typeof value.latitude === "number" && typeof value.longitude === "number") {
      return new GeoPoint(value.latitude, value.longitude);
    }
    if (value._type === "ref" && typeof value.path === "string" && db) {
      return db.doc(value.path);
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = deserializeFirestoreValue(v, db);
    }
    return out;
  }
  return value;
}

export function verifyBackupOrderIdempotencyPairing(collections) {
  const orders = Array.isArray(collections?.orders) ? collections.orders : [];
  const idemKeys = Array.isArray(collections?.idempotencyKeys) ? collections.idempotencyKeys : [];

  const orderMap = new Map(orders.map((o) => [o.id, o]));
  const idemByOrderId = new Map();
  const orphanKeys = [];

  for (const keyDoc of idemKeys) {
    const orderId = keyDoc?.data?.orderId;
    if (typeof orderId !== "string" || !orderMap.has(orderId)) {
      orphanKeys.push(keyDoc.id);
    } else {
      idemByOrderId.set(orderId, keyDoc);
    }
  }

  const ordersMissingKey = [];
  for (const order of orders) {
    if (!idemByOrderId.has(order.id)) {
      ordersMissingKey.push(order.id);
    }
  }

  return {
    orderCount: orders.length,
    idempotencyKeyCount: idemKeys.length,
    ordersMissingKey,
    orphanKeys,
    paired: ordersMissingKey.length === 0 && orphanKeys.length === 0,
  };
}

function parseArgs(argv) {
  const args = new Map();
  const flags = new Set();
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      args.set(key, next);
      i++;
    } else {
      flags.add(key);
    }
  }
  return { args, flags };
}

async function clearCollectionDocs(db, colRef) {
  const snap = await colRef.get();
  for (const docSnap of snap.docs) {
    if (colRef.id === "users") {
      for (const subName of BACKUP_USER_SUBCOLLECTIONS) {
        const subSnap = await docSnap.ref.collection(subName).get();
        await Promise.all(subSnap.docs.map((sd) => sd.ref.delete()));
      }
    }
    await docSnap.ref.delete();
  }
}

async function runRestore() {
  const { args, flags } = parseArgs(process.argv.slice(2));
  if (flags.has("help")) {
    console.log(
      "Usage: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/backup-restore.mjs --in <backup.json.age|backup.json> [--age-identity <key.txt>] [--manifest <manifest.json>] [--clean]",
    );
    return;
  }

  const projectId = process.env.FIREBASE_PROJECT_ID ?? process.env.GCLOUD_PROJECT ?? "demo-chocolana";
  assertEmulatorRestoreEnvironment(projectId);

  const inRaw = args.get("in");
  if (!inRaw) {
    throw Error("Missing --in <backup.json.age|backup.json>.");
  }
  const inPath = resolve(inRaw);
  if (!existsSync(inPath)) {
    throw Error(`Backup input file not found: ${inPath}`);
  }

  const manifestRaw = args.get("manifest");
  const manifest = manifestRaw ? JSON.parse(await readFile(resolve(manifestRaw), "utf8")) : null;

  let jsonBuffer;
  if (inPath.endsWith(".age")) {
    const identityPath = args.get("age-identity") ?? process.env.BACKUP_AGE_IDENTITY;
    if (!identityPath || !existsSync(resolve(identityPath))) {
      throw Error("Missing --age-identity (or BACKUP_AGE_IDENTITY) key file to decrypt .age bundle.");
    }
    const encBuf = await readFile(inPath);
    if (manifest?.encryptedSha256) {
      const actualEncSha = createHash("sha256").update(encBuf).digest("hex");
      if (actualEncSha !== manifest.encryptedSha256) {
        throw Error(`Encrypted SHA-256 mismatch: expected ${manifest.encryptedSha256}, got ${actualEncSha}`);
      }
    }
    const res = spawnSync("age", ["-d", "-i", resolve(identityPath), inPath], {
      encoding: "buffer",
      maxBuffer: 128 * 1024 * 1024,
    });
    if (res.error || res.status !== 0) {
      const stderrText = res.stderr ? res.stderr.toString("utf8") : "";
      throw Error(`age decryption failed: ${res.error?.message ?? stderrText ?? "unknown error"}`);
    }
    jsonBuffer = res.stdout;
  } else {
    jsonBuffer = await readFile(inPath);
  }

  const actualPlainSha = createHash("sha256").update(jsonBuffer).digest("hex");
  if (manifest?.plaintextSha256 && actualPlainSha !== manifest.plaintextSha256) {
    throw Error(`Plaintext SHA-256 mismatch: expected ${manifest.plaintextSha256}, got ${actualPlainSha}`);
  }

  const payload = JSON.parse(jsonBuffer.toString("utf8"));
  const pairing = verifyBackupOrderIdempotencyPairing(payload.collections);
  if (!pairing.paired) {
    throw Error(
      `Order <-> idempotencyKeys integrity failed: missingKeys=${JSON.stringify(pairing.ordersMissingKey)}, orphanKeys=${JSON.stringify(pairing.orphanKeys)}`,
    );
  }

  initializeApp({ projectId });
  const db = getFirestore();

  if (flags.has("clean")) {
    for (const name of BACKUP_COLLECTIONS) {
      await clearCollectionDocs(db, db.collection(name));
    }
  }

  const restoredCounts = {};
  const restoredSubcounts = { addresses: 0, favorites: 0, deletionRequests: 0 };

  for (const name of BACKUP_COLLECTIONS) {
    const entries = Array.isArray(payload.collections?.[name]) ? payload.collections[name] : [];
    restoredCounts[name] = entries.length;
    for (const entry of entries) {
      const ref = db.collection(name).doc(entry.id);
      await ref.set(deserializeFirestoreValue(entry.data, db));
      if (name === "users" && entry.subcollections) {
        for (const subName of BACKUP_USER_SUBCOLLECTIONS) {
          const subEntries = Array.isArray(entry.subcollections[subName]) ? entry.subcollections[subName] : [];
          for (const se of subEntries) {
            await ref.collection(subName).doc(se.id).set(deserializeFirestoreValue(se.data, db));
            restoredSubcounts[subName] += 1;
          }
        }
      }
    }
  }

  await db.terminate();
  console.log("Restore complete:", JSON.stringify({ projectId, restoredCounts, restoredSubcounts, pairing }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runRestore().catch((err) => {
    console.error("Restore failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
