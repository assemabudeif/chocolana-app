export const FEATURE_FLAG_KEYS = [
  "paymob",
  "buildBox",
  "coupons",
  "scheduledDelivery",
  "customerAccounts",
  "orderTracking",
] as const;

export type FeatureFlagKey = (typeof FEATURE_FLAG_KEYS)[number];
export type FeatureFlags = Record<FeatureFlagKey, boolean>;

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  paymob: false,
  buildBox: false,
  coupons: false,
  scheduledDelivery: false,
  customerAccounts: true,
  orderTracking: true,
};

export function normalizeFeatureFlags(raw: unknown): FeatureFlags {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
  const source = raw as Record<string, unknown>;
  const flags: FeatureFlags = { ...DEFAULT_FEATURE_FLAGS };
  for (const key of FEATURE_FLAG_KEYS) {
    flags[key] = typeof source[key] === "boolean" ? source[key] : DEFAULT_FEATURE_FLAGS[key];
  }
  return flags;
}
