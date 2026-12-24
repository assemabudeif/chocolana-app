import { ApiError } from "./errors";
import {
  DEFAULT_FEATURE_FLAGS,
  FEATURE_FLAG_KEYS,
  normalizeFeatureFlags,
  type FeatureFlagKey,
  type FeatureFlags,
} from "./feature-flags-shared";
import { db } from "./firebase-admin";

export {
  DEFAULT_FEATURE_FLAGS,
  FEATURE_FLAG_KEYS,
  normalizeFeatureFlags,
  type FeatureFlagKey,
  type FeatureFlags,
};

const CACHE_TTL_MS = 45_000;

// Server-side feature flags must only be overridden by private server environment variables
// (`FEATURE_FLAG_*`), never `NEXT_PUBLIC_*`. When set, env overrides take precedence over
// Firestore `settings/flags` (a Firestore kill-switch will not disable a flag pinned by env).
const ENV_FLAG_NAMES: Record<FeatureFlagKey, string> = {
  paymob: "FEATURE_FLAG_PAYMOB",
  buildBox: "FEATURE_FLAG_BUILD_BOX",
  coupons: "FEATURE_FLAG_COUPONS",
  scheduledDelivery: "FEATURE_FLAG_SCHEDULED_DELIVERY",
  customerAccounts: "FEATURE_FLAG_CUSTOMER_ACCOUNTS",
  orderTracking: "FEATURE_FLAG_ORDER_TRACKING",
};

function parseEnvBool(raw: string | undefined): boolean | null {
  if (raw === undefined) return null;
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return null;
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return null;
}

export function resolveFeatureFlags(
  docData: Record<string, unknown> | undefined | null,
  env: Record<string, string | undefined> = process.env,
): FeatureFlags {
  const source = docData ?? {};
  const flags: FeatureFlags = { ...DEFAULT_FEATURE_FLAGS };

  for (const key of FEATURE_FLAG_KEYS) {
    let resolved = typeof source[key] === "boolean" ? source[key] : DEFAULT_FEATURE_FLAGS[key];
    const override = parseEnvBool(env[ENV_FLAG_NAMES[key]]);
    if (override !== null) {
      resolved = override;
    }
    flags[key] = resolved;
  }

  return flags;
}

export function assertFeatureFlag(flags: FeatureFlags, key: FeatureFlagKey): void {
  if (!flags[key]) {
    throw new ApiError(404, "NOT_FOUND", "الميزة غير متاحة حالياً.");
  }
}

let cachedFlags: { value: FeatureFlags; expiresAt: number } | null = null;

export function invalidateFeatureFlagsCache(): void {
  cachedFlags = null;
}

export async function getFeatureFlags(): Promise<FeatureFlags> {
  const now = Date.now();
  if (cachedFlags && now < cachedFlags.expiresAt) {
    return { ...cachedFlags.value };
  }
  try {
    const snap = await db().collection("settings").doc("flags").get();
    const resolved = resolveFeatureFlags(snap.data() as Record<string, unknown> | undefined);
    cachedFlags = { value: resolved, expiresAt: now + CACHE_TTL_MS };
    return { ...resolved };
  } catch (err) {
    console.error("Failed to read settings/flags from Firestore; falling back safely", err);
    if (cachedFlags) {
      return { ...cachedFlags.value };
    }
    return resolveFeatureFlags(undefined);
  }
}

export async function requireFeatureFlag(key: FeatureFlagKey): Promise<FeatureFlags> {
  const flags = await getFeatureFlags();
  assertFeatureFlag(flags, key);
  return flags;
}
