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

const ENV_FLAG_NAMES: Record<FeatureFlagKey, readonly string[]> = {
  paymob: ["FEATURE_FLAG_PAYMOB", "NEXT_PUBLIC_FEATURE_PAYMOB"],
  buildBox: ["FEATURE_FLAG_BUILD_BOX", "NEXT_PUBLIC_FEATURE_BUILD_BOX"],
  coupons: ["FEATURE_FLAG_COUPONS", "NEXT_PUBLIC_FEATURE_COUPONS"],
  scheduledDelivery: ["FEATURE_FLAG_SCHEDULED_DELIVERY", "NEXT_PUBLIC_FEATURE_SCHEDULED_DELIVERY"],
  customerAccounts: ["FEATURE_FLAG_CUSTOMER_ACCOUNTS", "NEXT_PUBLIC_FEATURE_CUSTOMER_ACCOUNTS"],
  orderTracking: ["FEATURE_FLAG_ORDER_TRACKING", "NEXT_PUBLIC_FEATURE_ORDER_TRACKING"],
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
    for (const envName of ENV_FLAG_NAMES[key]) {
      const override = parseEnvBool(env[envName]);
      if (override !== null) {
        resolved = override;
        break;
      }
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

export async function getFeatureFlags(): Promise<FeatureFlags> {
  try {
    const snap = await db().collection("settings").doc("flags").get();
    return resolveFeatureFlags(snap.data() as Record<string, unknown> | undefined);
  } catch (err) {
    console.error("Failed to read settings/flags from Firestore; falling back to defaults", err);
    return resolveFeatureFlags(undefined);
  }
}

export async function requireFeatureFlag(key: FeatureFlagKey): Promise<FeatureFlags> {
  const flags = await getFeatureFlags();
  assertFeatureFlag(flags, key);
  return flags;
}
