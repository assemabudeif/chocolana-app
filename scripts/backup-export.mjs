/**
 * Free, manual encrypted Firestore backup export for Chocolana (#554 / #555).
 *
 * Security & operational rules:
 * - Exports only core storefront collections (excluding temporary rateLimits,
 *   orderRateLimits, idempotencyKeys, and Firebase Auth password hashes).
 * - Never embeds credentials or encryption keys in the repository.
 * - Requires an `age` public recipient (`--age-recipient` or `BACKUP_AGE_RECIPIENT`)
 *   to encrypt output and removes the temporary plaintext JSON automatically
 *   (unless `--allow-unencrypted-emulator` is passed while targeting a local emulator).
 *
 * Usage:
 *   export GOOGLE_APPLICATION_CREDENTIALS=/secure/path/readonly-sa.json
 *   export BACKUP_AGE_RECIPIENT=age1...
 *   node scripts/backup-export.mjs --out /secure/encrypted-drive/chocolana-backups
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

export const BACKUP_COLLECTIONS = [
  "categories",
  "products",
  "settings",
  "orders",
  "admins",
  "users",
];

export const BACKUP_USER_SUBCOLLECTIONS = [
  "addresses",
  "favorites",
  "deletionRequests",
];

export const BACKUP_EXCLUDED_COLLECTIONS = [
  "rateLimits",
  "orderRateLimits",
  "idempotencyKeys",
];

export function serializeFirestoreValue(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof Timestamp) {
    return { _type: "timestamp", value: value.toDate().toISOString() };
  }
  if (Array.isArray(value)) {
    return value.map(serializeFirestoreValue);
  }
  if (typeof value === "object") {
    if (typeof value.toDate === "function") {
      return { _type: "timestamp", value: value.toDate().toISOString() };
    }
    if (typeof value.latitude === "number" && typeof value.longitude === "number" && Object.keys(value).length <= 3) {
      return { _type: "geopoint", latitude: value.latitude, longitude: value.longitude };
    }
    if (typeof value.path === "string" && typeof value.id === "string" && typeof value.parent === "object") {
      return { _type: "ref", path: value.path };
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = serializeFirestoreValue(v);
    }
    return out;
  }
  return value;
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

function safeTimestampSlug(d = new Date()) {
  return d.toISOString().replace(/[:.]/g, "-");
}

async function runBackup() {
  const { args, flags } = parseArgs(process.argv.slice(2));
  if (flags.has("help")) {
    console.log(
      "Usage: node scripts/backup-export.mjs --out <dir> [--age-recipient <age1...> | --allow-unencrypted-emulator]",
    );
    return;
  }

  const outDirRaw = args.get("out") ?? process.env.BACKUP_OUT_DIR;
  if (!outDirRaw) {
    throw Error("Missing --out <dir> (or BACKUP_OUT_DIR). Point to an encrypted local drive, never inside git.");
  }
  const outDir = resolve(outDirRaw);
  const repoRoot = resolve(process.cwd());
  if (outDir === repoRoot || outDir.startsWith(`${repoRoot}/`)) {
    throw Error("Refusing to write backup inside the git repository directory (contains customer PII).");
  }

  const isEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const ageRecipient = args.get("age-recipient") ?? process.env.BACKUP_AGE_RECIPIENT ?? "";
  const allowUnencrypted = flags.has("allow-unencrypted-emulator");

  if (!ageRecipient && !(isEmulator && allowUnencrypted)) {
    throw Error(
      "Missing --age-recipient (or BACKUP_AGE_RECIPIENT). Encrypt backups with Assem offline public `age` key.",
    );
  }

  if (!isEmulator && (!process.env.GOOGLE_APPLICATION_CREDENTIALS || !existsSync(process.env.GOOGLE_APPLICATION_CREDENTIALS))) {
    throw Error("Set GOOGLE_APPLICATION_CREDENTIALS to a local service account JSON outside the repository.");
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID ??
    process.env.GCLOUD_PROJECT ??
    (isEmulator ? "demo-chocolana" : undefined);

  if (!projectId) {
    throw Error("Set FIREBASE_PROJECT_ID or GCLOUD_PROJECT.");
  }

  if (isEmulator) {
    initializeApp({ projectId });
  } else {
    const rawKey = JSON.parse(await readFile(process.env.GOOGLE_APPLICATION_CREDENTIALS, "utf8"));
    initializeApp({ credential: cert(rawKey), projectId });
  }

  const db = getFirestore();
  await mkdir(outDir, { recursive: true });

  const collections = {};
  const collectionCounts = {};
  const subcollectionCounts = { addresses: 0, favorites: 0, deletionRequests: 0 };

  for (const name of BACKUP_COLLECTIONS) {
    const snap = await db.collection(name).get();
    collectionCounts[name] = snap.size;
    const docs = [];

    for (const docSnap of snap.docs) {
      const entry = {
        id: docSnap.id,
        data: serializeFirestoreValue(docSnap.data()),
      };
      if (name === "users") {
        const subcollections = {};
        for (const subName of BACKUP_USER_SUBCOLLECTIONS) {
          const subSnap = await docSnap.ref.collection(subName).get();
          subcollections[subName] = subSnap.docs.map((sd) => ({
            id: sd.id,
            data: serializeFirestoreValue(sd.data()),
          }));
          subcollectionCounts[subName] += subSnap.size;
        }
        entry.subcollections = subcollections;
      }
      docs.push(entry);
    }
    collections[name] = docs;
  }

  const slug = safeTimestampSlug();
  const payload = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    projectId,
    excludedCollections: BACKUP_EXCLUDED_COLLECTIONS,
    collections,
  };
  const jsonBytes = Buffer.from(JSON.stringify(payload, null, 2), "utf8");
  const plaintextSha256 = createHash("sha256").update(jsonBytes).digest("hex");

  const plainPath = join(outDir, `chocolana-backup-${slug}.json`);
  const manifestPath = join(outDir, `chocolana-manifest-${slug}.json`);

  await writeFile(plainPath, jsonBytes, { mode: 0o600 });

  let encryptedFile = null;
  let encryptedSha256 = null;
  if (ageRecipient) {
    const encPath = `${plainPath}.age`;
    const res = spawnSync("age", ["-r", ageRecipient, "-o", encPath, plainPath], { encoding: "utf8" });
    if (res.error || res.status !== 0) {
      await rm(plainPath, { force: true });
      throw Error(`age encryption failed: ${res.error?.message ?? res.stderr ?? "unknown error"}`);
    }
    const encBuf = await readFile(encPath);
    encryptedSha256 = createHash("sha256").update(encBuf).digest("hex");
    encryptedFile = `chocolana-backup-${slug}.json.age`;
    await rm(plainPath, { force: true });
  }

  const manifest = {
    createdAt: payload.createdAt,
    projectId,
    exportedCollections: BACKUP_COLLECTIONS,
    excludedCollections: BACKUP_EXCLUDED_COLLECTIONS,
    collectionCounts,
    subcollectionCounts,
    plaintextSha256,
    encryption: ageRecipient ? "age" : "none-emulator-only",
    encryptedFile,
    encryptedSha256,
  };
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2), { mode: 0o600 });
  await db.terminate();

  console.log("Backup complete:", JSON.stringify(manifest, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runBackup().catch((err) => {
    console.error("Backup failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
