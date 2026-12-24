import { join, resolve } from "node:path";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

globalThis.React = React;

const fakeState = {
  docs: new Map<string, Record<string, unknown>>(),
  adminUid: "admin-1",
  customerUid: "cust-1",
  throwOnPaths: new Set<string>(),
};

vi.mock("firebase-admin/firestore", () => {
  class FakeTimestamp {
    constructor(private readonly ms: number) {}
    toDate() {
      return new Date(this.ms);
    }
    static now() {
      return new FakeTimestamp(Date.now());
    }
    static fromMillis(ms: number) {
      return new FakeTimestamp(ms);
    }
    static fromDate(d: Date) {
      return new FakeTimestamp(d.getTime());
    }
  }
  class FakeGeoPoint {
    constructor(public readonly latitude: number, public readonly longitude: number) {}
  }
  return {
    Timestamp: FakeTimestamp,
    GeoPoint: FakeGeoPoint,
    FieldValue: {
      increment: (n: number) => ({ __increment: n }),
    },
  };
});

function applyMerge(
  prev: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...prev };
  for (const [k, v] of Object.entries(next)) {
    if (v && typeof v === "object" && "__increment" in v) {
      const base = typeof out[k] === "number" ? (out[k] as number) : 0;
      out[k] = base + Number((v as { __increment: number }).__increment);
    } else {
      out[k] = v;
    }
  }
  return out;
}

vi.mock("@/lib/firebase-admin", () => {
  let seq = 0;
  const docRef = (path: string) => ({
    id: path.split("/").pop()!,
    path,
    async get() {
      if (fakeState.throwOnPaths.has(path) || (path.startsWith("rateLimits/") && fakeState.throwOnPaths.has("rateLimits/*"))) {
        throw new Error("Simulated Firestore transient error");
      }
      const data = fakeState.docs.get(path);
      return {
        id: path.split("/").pop()!,
        exists: data !== undefined,
        data: () => (data ? { ...data } : undefined),
      };
    },
    async set(data: Record<string, unknown>, opts?: { merge?: boolean }) {
      if (fakeState.throwOnPaths.has(path) || (path.startsWith("rateLimits/") && fakeState.throwOnPaths.has("rateLimits/*"))) {
        throw new Error("Simulated Firestore write error");
      }
      const prev = opts?.merge ? (fakeState.docs.get(path) ?? {}) : {};
      fakeState.docs.set(path, applyMerge(prev, data));
    },
    async update(data: Record<string, unknown>) {
      if (fakeState.throwOnPaths.has(path) || (path.startsWith("rateLimits/") && fakeState.throwOnPaths.has("rateLimits/*"))) {
        throw new Error("Simulated Firestore write error");
      }
      const prev = fakeState.docs.get(path);
      if (prev === undefined) throw new Error(`NOT_FOUND: ${path}`);
      fakeState.docs.set(path, applyMerge(prev, data));
    },
    async delete() {
      fakeState.docs.delete(path);
    },
  });

  const collectionRef = (name: string) => ({
    doc: (id?: string) => docRef(`${name}/${id ?? `auto-${++seq}`}`),
    where(field: string, op: string, value: unknown) {
      const prefix = `${name}/`;
      const matches = (d: Record<string, unknown>) =>
        op === "in" && Array.isArray(value) ? value.includes(d[field]) : d[field] === value;
      return {
        limit(n: number) {
          return {
            async get() {
              const matched = Array.from(fakeState.docs.entries())
                .filter(([k, d]) => k.startsWith(prefix) && matches(d))
                .slice(0, n)
                .map(([k, d]) => ({ id: k.slice(prefix.length), exists: true, data: () => ({ ...d }) }));
              return { empty: matched.length === 0, docs: matched };
            },
          };
        },
        async get() {
          const matched = Array.from(fakeState.docs.entries())
            .filter(([k, d]) => k.startsWith(prefix) && matches(d))
            .map(([k, d]) => ({ id: k.slice(prefix.length), exists: true, data: () => ({ ...d }) }));
          return { empty: matched.length === 0, docs: matched };
        },
      };
    },
    orderBy() {
      return this;
    },
    limit(n: number) {
      const prefix = `${name}/`;
      return {
        async get() {
          const matched = Array.from(fakeState.docs.entries())
            .filter(([k]) => k.startsWith(prefix))
            .slice(0, n)
            .map(([k, d]) => ({ id: k.slice(prefix.length), exists: true, data: () => ({ ...d }) }));
          return { empty: matched.length === 0, docs: matched };
        },
      };
    },
    async get() {
      const prefix = `${name}/`;
      const matched = Array.from(fakeState.docs.entries())
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, d]) => ({ id: k.slice(prefix.length), exists: true, data: () => ({ ...d }) }));
      return { empty: matched.length === 0, docs: matched };
    },
  });

  let txLock = Promise.resolve();
  return {
    db: () => ({
      collection: (name: string) => collectionRef(name),
      async runTransaction<T>(
        fn: (tx: {
          get: (ref: { get: () => Promise<unknown> }) => Promise<unknown>;
          set: (ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }) => void;
        }) => Promise<T>,
      ) {
        let release!: () => void;
        const prev = txLock;
        txLock = new Promise<void>((r) => {
          release = r;
        });
        await prev;
        try {
          const pending: Array<{ mode?: "set" | "delete"; path: string; data?: Record<string, unknown>; merge?: boolean }> = [];
          const tx = {
            get: (ref: { get: () => Promise<unknown> }) => ref.get(),
            set: (ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }) => {
              pending.push({ mode: "set", path: ref.path, data, merge: opts?.merge });
            },
            update: (ref: { path: string }, data: Record<string, unknown>) => {
              pending.push({ mode: "set", path: ref.path, data, merge: true });
            },
            delete: (ref: { path: string }) => {
              pending.push({ mode: "delete", path: ref.path });
            },
          };
          const result = await fn(tx);
          for (const op of pending) {
            if (op.mode === "delete") {
              fakeState.docs.delete(op.path);
            } else {
              const prevDoc = op.merge ? (fakeState.docs.get(op.path) ?? {}) : {};
              fakeState.docs.set(op.path, applyMerge(prevDoc, op.data!));
            }
          }
          return result;
        } finally {
          release();
        }
      },
    }),
    adminAuth: () => ({
      async verifyIdToken(token: string) {
        if (token === "admin-token") return { uid: fakeState.adminUid, email: "admin@chocolana.test" };
        if (token === "cust-token") {
          return {
            uid: fakeState.customerUid,
            email: "cust@chocolana.test",
            email_verified: true,
            name: "Sara",
            firebase: { sign_in_provider: "password" },
          };
        }
        throw new Error("invalid token");
      },
    }),
  };
});

import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
import { POST as rateLimitPost } from "@/app/api/auth/rate-limit/route";
import { POST as receiptPost } from "@/app/api/orders/receipt/route";
import { GET as publicSettingsGet } from "@/app/api/settings/route";
import { GET as adminSettingsGet, PATCH as adminSettingsPatch } from "@/app/api/admin/settings/route";
import { DELETE as adminProductDelete } from "@/app/api/admin/products/[id]/route";
import { DELETE as adminCategoryDelete } from "@/app/api/admin/categories/[id]/route";
import { GET as adminOrdersGet } from "@/app/api/admin/orders/route";
import { DELETE as adminOrderDelete, PATCH as adminOrderPatch } from "@/app/api/admin/orders/[id]/route";
import { POST as orderPost } from "@/app/api/orders/route";
import { resolveFulfillmentCopy } from "@/lib/store-fulfillment";
import {
  readStoredOrderAttempt,
  resetNotFoundOrderAttempt,
  writeStoredOrderAttempt,
} from "@/lib/store-client-state";
import { requireAdmin } from "@/lib/auth";
import { optionalCustomer, requireCustomer } from "@/lib/customer-account";
import { ApiError } from "@/lib/errors";
import {
  DEFAULT_FEATURE_FLAGS,
  FEATURE_FLAG_KEYS,
  assertFeatureFlag,
  getFeatureFlags,
  invalidateFeatureFlagsCache,
  normalizeFeatureFlags,
  requireFeatureFlag,
  resolveFeatureFlags,
} from "@/lib/feature-flags";
import { RATE_LIMIT_SCOPES, buildRateLimitBuckets, evaluateRateLimitWindow } from "@/lib/rate-limit";
import { isWhatsappPlaceholderEnabled, normalizeWhatsappPhone, parseWhatsappPhoneInput } from "@/lib/settings";
import { isDemoProduct } from "@/lib/site-seo";
import {
  BACKUP_COLLECTIONS,
  BACKUP_EXCLUDED_COLLECTIONS,
  computeAgeRecipientFingerprint,
  isPathInsideRepo,
  REPO_ROOT,
  serializeFirestoreValue,
} from "../../scripts/backup-export.mjs";
import {
  assertEmulatorRestoreEnvironment,
  verifyBackupOrderIdempotencyPairing,
} from "../../scripts/backup-restore.mjs";
import { DEMO_LAUNCH_PRODUCTS } from "../../scripts/seed-demo-launch.mjs";

const ARABIC_RE = /[\u0600-\u06FF]/;

beforeEach(() => {
  fakeState.docs.clear();
  fakeState.throwOnPaths.clear();
  fakeState.docs.set("admins/admin-1", { active: true });
  invalidateFeatureFlagsCache();
});

describe("P0 feature flags", () => {
  it("keeps new flags OFF by default and published kill-switches ON by default (#540)", async () => {
    expect(FEATURE_FLAG_KEYS).toEqual([
      "paymob",
      "buildBox",
      "coupons",
      "scheduledDelivery",
      "customerAccounts",
      "orderTracking",
    ]);
    expect(DEFAULT_FEATURE_FLAGS).toEqual({
      paymob: false,
      buildBox: false,
      coupons: false,
      scheduledDelivery: false,
      customerAccounts: true,
      orderTracking: true,
    });
    const flags = await getFeatureFlags();
    expect(flags).toEqual(DEFAULT_FEATURE_FLAGS);
  });

  it("falls back safely to DEFAULT_FEATURE_FLAGS if Firestore fails to read settings/flags (#554)", async () => {
    fakeState.docs.set("settings/flags", { paymob: true });
    fakeState.throwOnPaths.add("settings/flags");
    const flags = await getFeatureFlags();
    expect(flags).toEqual(DEFAULT_FEATURE_FLAGS);
    expect(flags.paymob).toBe(false);
    expect(flags.customerAccounts).toBe(true);
    expect(flags.orderTracking).toBe(true);
  });

  it("throws 404 NOT_FOUND for every disabled flag and passes only when enabled", () => {
    const allOff: typeof DEFAULT_FEATURE_FLAGS = {
      paymob: false,
      buildBox: false,
      coupons: false,
      scheduledDelivery: false,
      customerAccounts: false,
      orderTracking: false,
    };

    for (const key of FEATURE_FLAG_KEYS) {
      expect(() => assertFeatureFlag(allOff, key)).toThrowError(ApiError);
      try {
        assertFeatureFlag(allOff, key);
      } catch (err) {
        expect(err).toMatchObject({ status: 404, code: "NOT_FOUND" });
      }

      const singleOn = { ...allOff, [key]: true };
      expect(() => assertFeatureFlag(singleOn, key)).not.toThrow();

      for (const otherKey of FEATURE_FLAG_KEYS) {
        if (otherKey !== key) {
          expect(() => assertFeatureFlag(singleOn, otherKey)).toThrowError(ApiError);
        }
      }
    }
  });

  it("ignores NEXT_PUBLIC_FEATURE_* on server, caches settings/flags for 45s with stale fallback on error (#571/#572)", async () => {
    const ignoredPublic = resolveFeatureFlags(
      { paymob: false, customerAccounts: true, orderTracking: true },
      {
        NEXT_PUBLIC_FEATURE_PAYMOB: "1",
        NEXT_PUBLIC_FEATURE_CUSTOMER_ACCOUNTS: "0",
      },
    );
    expect(ignoredPublic.paymob).toBe(false);
    expect(ignoredPublic.customerAccounts).toBe(true);

    const enabledByEnv = resolveFeatureFlags(
      { paymob: false, customerAccounts: true, orderTracking: true },
      { FEATURE_FLAG_PAYMOB: "1", FEATURE_FLAG_CUSTOMER_ACCOUNTS: "off" },
    );
    expect(enabledByEnv.paymob).toBe(true);
    expect(enabledByEnv.customerAccounts).toBe(false);
    expect(enabledByEnv.orderTracking).toBe(true);

    // Populate 45s in-memory cache from Firestore
    fakeState.docs.set("settings/flags", { customerAccounts: true, orderTracking: false });
    invalidateFeatureFlagsCache();
    expect(await getFeatureFlags()).toMatchObject({ customerAccounts: true, orderTracking: false });

    // Cached reads succeed even if underlying store doc changes or starts throwing within TTL,
    // and expired cache serves stale value safely if Firestore errors.
    fakeState.throwOnPaths.add("settings/flags");
    expect(await getFeatureFlags()).toMatchObject({ customerAccounts: true, orderTracking: false });

    const normalized = normalizeFeatureFlags({
      paymob: "true",
      buildBox: 1,
      coupons: true,
      customerAccounts: false,
    });
    expect(normalized.paymob).toBe(false);
    expect(normalized.buildBox).toBe(false);
    expect(normalized.coupons).toBe(true);
    expect(normalized.customerAccounts).toBe(false);
    expect(normalized.orderTracking).toBe(true);
  });

  it("keeps internal checkout receipt recovery working when orderTracking is OFF, and lets signed-in users checkout as guest when customerAccounts is OFF (#553)", async () => {
    const custReq = new Request("http://localhost/api/account/profile", {
      headers: { authorization: "Bearer cust-token" },
    });
    await expect(requireFeatureFlag("customerAccounts")).resolves.toMatchObject({ customerAccounts: true });
    await expect(requireCustomer(custReq)).resolves.toMatchObject({ uid: "cust-1" });
    await expect(optionalCustomer(custReq)).resolves.toMatchObject({ uid: "cust-1" });

    fakeState.docs.set("settings/flags", { customerAccounts: false, orderTracking: false });
    invalidateFeatureFlagsCache();
    // Strict customer APIs fail with 404 when customerAccounts=false
    await expect(requireCustomer(custReq)).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
    // Invalid/forged Bearer tokens NEVER downgrade to guest even when customerAccounts=false (#562)
    await expect(
      optionalCustomer(
        new Request("http://localhost/api/orders", { headers: { authorization: "Bearer bad-token" } }),
      ),
    ).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });
    // Verified customer token gracefully degrades to guest (null) so checkout never blocks
    await expect(optionalCustomer(custReq)).resolves.toBeNull();

    // Private checkout receipt recovery keeps functioning even when public orderTracking=false
    const receiptRes = await receiptPost(
      new Request("http://localhost/api/orders/receipt", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          clientRequestId: "11111111-1111-4111-8111-111111111111",
          receiptToken: "22222222-2222-4222-8222-222222222222",
        }),
      }),
    );
    expect(receiptRes.status).toBe(404);
    await expect(receiptRes.json()).resolves.toMatchObject({ error: { code: "ORDER_NOT_FOUND" } });
  });

  it("hides account and order nav links in SiteHeader and SiteFooter when flags are OFF", () => {
    const allOff = {
      ...DEFAULT_FEATURE_FLAGS,
      customerAccounts: false,
      orderTracking: false,
    };
    const offHeader = renderToStaticMarkup(
      createElement(SiteHeader, {
        lang: "ar",
        currentRoute: "storefront",
        flags: allOff,
        onToggleLanguage: () => {},
      }),
    );
    expect(offHeader).not.toContain('href="/account"');
    expect(offHeader).not.toContain('href="/favorites"');
    expect(offHeader).not.toContain('href="/orders"');

    const offFooter = renderToStaticMarkup(
      createElement(SiteFooter, {
        lang: "en",
        currentRoute: "storefront",
        flags: allOff,
      }),
    );
    expect(offFooter).not.toContain('href="/account"');

    const onHeader = renderToStaticMarkup(
      createElement(SiteHeader, {
        lang: "en",
        currentRoute: "storefront",
        flags: DEFAULT_FEATURE_FLAGS,
        onToggleLanguage: () => {},
      }),
    );
    expect(onHeader).toContain('href="/account"');
    expect(onHeader).toContain('href="/favorites"');
    expect(onHeader).toContain('href="/orders"');
  });
});

describe("P0 rate limiter", () => {
  it("defines Arabic messages for active rate-limit scopes and rejects removed OTP/coupon scopes and empty identifiers (#571/#572)", async () => {
    for (const [scope, rule] of Object.entries(RATE_LIMIT_SCOPES)) {
      expect(rule.max, scope).toBeGreaterThan(0);
      expect(rule.windowMs, scope).toBeGreaterThan(0);
      expect(rule.messageAr, scope).toMatch(ARABIC_RE);
    }

    for (const disabledScope of ["otp_request", "otpRequest", "otp_verify", "otpVerify", "coupon", "couponValidate"]) {
      const res = await rateLimitPost(
        new Request("http://localhost/api/auth/rate-limit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ scope: disabledScope, identifier: "user@example.com" }),
        }),
      );
      expect(res.status, disabledScope).toBe(400);
    }

    for (const missingIdBody of [
      { scope: "admin_login" },
      { scope: "account_login", identifier: "" },
      { scope: "account_login", identifier: "   " },
    ]) {
      const res = await rateLimitPost(
        new Request("http://localhost/api/auth/rate-limit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(missingIdBody),
        }),
      );
      expect(res.status).toBe(400);
    }
  });

  it("blocks strictly at max attempts within window and resets after window expires", () => {
    const t0 = 1_700_000_000_000;
    const w1 = evaluateRateLimitWindow(undefined, t0, 3, 60_000);
    expect(w1).toMatchObject({ allowed: true, nextCount: 1, remaining: 2 });

    const w3 = evaluateRateLimitWindow({ windowStart: t0, count: 2 }, t0 + 10_000, 3, 60_000);
    expect(w3).toMatchObject({ allowed: true, nextCount: 3, remaining: 0 });

    const blocked = evaluateRateLimitWindow({ windowStart: t0, count: 3 }, t0 + 10_000, 3, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(50);

    const reset = evaluateRateLimitWindow({ windowStart: t0, count: 3 }, t0 + 60_000, 3, 60_000);
    expect(reset).toMatchObject({ allowed: true, nextCount: 1, windowStart: t0 + 60_000 });
  });

  it("isolates IP+hash identifier keys so another IP cannot lock out a user (#553)", async () => {
    const buckets = buildRateLimitBuckets("adminLogin", "198.51.100.10", ["owner@chocolana.test"]);
    expect(buckets).toHaveLength(2);
    expect(buckets[0].max).toBe(RATE_LIMIT_SCOPES.adminLogin.max);
    expect(buckets[1].max).toBe(RATE_LIMIT_SCOPES.adminLogin.identifierMax);

    for (let i = 0; i < RATE_LIMIT_SCOPES.adminLogin.max; i++) {
      const res = await rateLimitPost(
        new Request("http://localhost/api/auth/rate-limit", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "198.51.100.10",
          },
          body: JSON.stringify({ scope: "admin_login", identifier: "owner@chocolana.test" }),
        }),
      );
      expect(res.status).toBe(200);
    }

    // Attacker IP is blocked with uniform 429 Arabic response
    const attackerBlocked = await rateLimitPost(
      new Request("http://localhost/api/auth/rate-limit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.10",
        },
        body: JSON.stringify({ scope: "admin_login", identifier: "owner@chocolana.test" }),
      }),
    );
    expect(attackerBlocked.status).toBe(429);
    const body = (await attackerBlocked.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("RATE_LIMITED");
    expect(body.error.message).toMatch(ARABIC_RE);

    // Owner on another IP still signs in cleanly (unless distributed aggregate limit is hit)
    const ownerRes = await rateLimitPost(
      new Request("http://localhost/api/auth/rate-limit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.5",
        },
        body: JSON.stringify({ scope: "admin_login", identifier: "owner@chocolana.test" }),
      }),
    );
    expect(ownerRes.status).toBe(200);

    // Prototype/invalid scope names must return 400 VALIDATION, never 500 (#562/#563)
    for (const invalidScope of ["toString", "constructor", "__proto__", "unknown_scope"]) {
      const badScopeRes = await rateLimitPost(
        new Request("http://localhost/api/auth/rate-limit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ scope: invalidScope }),
        }),
      );
      expect(badScopeRes.status, invalidScope).toBe(400);
    }
  });

  it("isolates anonymous/invalid admin requests from verified admin UID rate limits (#562/#563)", async () => {
    for (let i = 0; i < RATE_LIMIT_SCOPES.adminAnon.max; i++) {
      await expect(
        requireAdmin(
          new Request("http://localhost/api/admin/settings", {
            headers: { "x-forwarded-for": "198.51.100.99" },
          }),
        ),
      ).rejects.toMatchObject({ status: 401 });
    }

    // Anonymous burst hits 429 from adminAnon bucket
    await expect(
      requireAdmin(
        new Request("http://localhost/api/admin/settings", {
          headers: { "x-forwarded-for": "198.51.100.99" },
        }),
      ),
    ).rejects.toMatchObject({ status: 429, code: "RATE_LIMITED", message: expect.stringMatching(ARABIC_RE) });

    // Verified admin on the SAME IP still succeeds cleanly with full UID bucket!
    await expect(
      requireAdmin(
        new Request("http://localhost/api/admin/settings", {
          headers: {
            "x-forwarded-for": "198.51.100.99",
            authorization: "Bearer admin-token",
          },
        }),
      ),
    ).resolves.toMatchObject({ uid: "admin-1" });
  });

  it("bounds rateLimits docs per subject with expiresAt and tolerates concurrent anonymous bursts (#571/#572)", async () => {
    const anonBurst = await Promise.all(
      Array.from({ length: RATE_LIMIT_SCOPES.adminAnon.max }, () =>
        requireAdmin(
          new Request("http://localhost/api/admin/settings", {
            headers: { "x-forwarded-for": "198.51.100.77" },
          }),
        ).catch((err) => err),
      ),
    );
    expect(anonBurst.every((err) => err && (err as { status: number }).status === 401)).toBe(true);

    const rateLimitKeys = Array.from(fakeState.docs.keys()).filter((k) => k.startsWith("rateLimits/"));
    expect(rateLimitKeys).toHaveLength(1);
    expect(fakeState.docs.get(rateLimitKeys[0])?.expiresAt).toBeDefined();

    // Next attempt hits 429; note bucket_counter is documented approximate under burst concurrency.
    await expect(
      requireAdmin(
        new Request("http://localhost/api/admin/settings", {
          headers: { "x-forwarded-for": "198.51.100.77" },
        }),
      ),
    ).rejects.toMatchObject({ status: 429, code: "RATE_LIMITED" });
  });

  it("rate limits admin and customer API endpoints and fails open safely on limiter store errors (#554)", async () => {
    for (let i = 0; i < RATE_LIMIT_SCOPES.adminApi.max; i++) {
      await expect(
        requireAdmin(
          new Request("http://localhost/api/admin/settings", {
            headers: { authorization: "Bearer admin-token" },
          }),
        ),
      ).resolves.toMatchObject({ uid: "admin-1" });
    }

    await expect(
      requireAdmin(
        new Request("http://localhost/api/admin/settings", {
          headers: { authorization: "Bearer admin-token" },
        }),
      ),
    ).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
      message: expect.stringMatching(ARABIC_RE),
    });

    // If limiter Firestore store errors during API call, downstream auth still enforces access cleanly
    fakeState.throwOnPaths.add("rateLimits/*");
    await expect(
      requireCustomer(
        new Request("http://localhost/api/account/profile", {
          headers: { authorization: "Bearer cust-token" },
        }),
      ),
    ).resolves.toMatchObject({ uid: "cust-1" });
  });
});

describe("P0 WhatsApp & backup script configuration", () => {
  it("keeps whatsappPhone null by default and restricts placeholder UI to staging env (#548)", async () => {
    expect(normalizeWhatsappPhone("")).toBeNull();
    expect(normalizeWhatsappPhone(undefined)).toBeNull();
    expect(normalizeWhatsappPhone("01012345678")).toBe("201012345678");
    expect(normalizeWhatsappPhone("+20 101 234 5678")).toBe("201012345678");
    expect(() => parseWhatsappPhoneInput("abc")).toThrowError(ApiError);
    expect(isWhatsappPlaceholderEnabled({})).toBe(false);
    expect(isWhatsappPlaceholderEnabled({ VERCEL_ENV: "production", NEXT_PUBLIC_WHATSAPP_PLACEHOLDER: "1" })).toBe(false);
    expect(isWhatsappPlaceholderEnabled({ NEXT_PUBLIC_WHATSAPP_PLACEHOLDER: "1" })).toBe(true);

    const res = await publicSettingsGet();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      settings: { whatsappPhone: string | null };
      flags: typeof DEFAULT_FEATURE_FLAGS;
      whatsappPlaceholderEnabled: boolean;
    };
    expect(json.settings.whatsappPhone).toBeNull();
    expect(json.flags).toEqual(DEFAULT_FEATURE_FLAGS);
    expect(typeof json.whatsappPlaceholderEnabled).toBe("boolean");
  });

  it("allows admin to save and clear whatsappPhone in settings/store", async () => {
    const patchRes = await adminSettingsPatch(
      new Request("http://localhost/api/admin/settings", {
        method: "PATCH",
        headers: {
          authorization: "Bearer admin-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({ whatsappPhone: "01012345678" }),
      }),
    );
    expect(patchRes.status).toBe(200);
    const updated = (await patchRes.json()) as { settings: { whatsappPhone: string | null } };
    expect(updated.settings.whatsappPhone).toBe("201012345678");

    const getRes = await adminSettingsGet(
      new Request("http://localhost/api/admin/settings", {
        headers: { authorization: "Bearer admin-token" },
      }),
    );
    expect(((await getRes.json()) as { settings: { whatsappPhone: string | null } }).settings.whatsappPhone).toBe(
      "201012345678",
    );
  });

  it("exports idempotencyKeys linked to orders, checks repo boundary, fingerprints recipient, and restricts restore to demo-* emulator (#571/#574/#576)", () => {
    expect(BACKUP_COLLECTIONS).toContain("orders");
    expect(BACKUP_COLLECTIONS).toContain("idempotencyKeys");
    expect(BACKUP_COLLECTIONS).toContain("users");
    expect(BACKUP_EXCLUDED_COLLECTIONS).toEqual(["rateLimits", "orderRateLimits"]);
    expect(serializeFirestoreValue({ a: 1, b: [2, "x"] })).toEqual({ a: 1, b: [2, "x"] });
    expect(isPathInsideRepo(join(REPO_ROOT, "backups"))).toBe(true);
    expect(isPathInsideRepo(resolve(REPO_ROOT, "..", "outside-backup-dir"))).toBe(false);
    expect(computeAgeRecipientFingerprint("age1testrecipient")).toMatch(/^[a-f0-9]{64}$/);

    const goodPairing = verifyBackupOrderIdempotencyPairing({
      orders: [{ id: "ord-1", data: { clientRequestId: "req-1" } }],
      idempotencyKeys: [{ id: "req-1", data: { orderId: "ord-1", receiptTokenHash: "hash-1" } }],
    });
    expect(goodPairing.paired).toBe(true);

    const brokenPairing = verifyBackupOrderIdempotencyPairing({
      orders: [{ id: "ord-1", data: { clientRequestId: "req-1" } }],
      idempotencyKeys: [],
    });
    expect(brokenPairing.paired).toBe(false);
    expect(brokenPairing.ordersMissingKey).toEqual(["ord-1"]);

    expect(() => assertEmulatorRestoreEnvironment("prod-chocolana")).toThrow();
  });

  it("omits public demo banner across SiteHeader, omits unready policy links, toggles demoMode in settings, and protects live orders from delete (#586/#588/#721)", async () => {
    const bannerOnHtml = renderToStaticMarkup(
      createElement(SiteHeader, {
        lang: "ar",
        currentRoute: "storefront",
        settingsStatus: "ready",
        settings: { orderingOpen: true, pickupEnabled: true, deliveryFeePiasters: null, demoMode: true },
        onToggleLanguage: () => {},
      }),
    );
    expect(bannerOnHtml).not.toContain("المتجر في مرحلة التجهيز");
    expect(bannerOnHtml).not.toContain("تجريبي");

    const bannerOffHtml = renderToStaticMarkup(
      createElement(SiteHeader, {
        lang: "ar",
        currentRoute: "storefront",
        settingsStatus: "ready",
        settings: { orderingOpen: true, pickupEnabled: true, deliveryFeePiasters: null, demoMode: false },
        onToggleLanguage: () => {},
      }),
    );
    expect(bannerOffHtml).not.toContain("المتجر في مرحلة التجهيز");

    const bannerErrorHtml = renderToStaticMarkup(
      createElement(SiteHeader, {
        lang: "ar",
        currentRoute: "storefront",
        settingsStatus: "error",
        settings: null,
        onToggleLanguage: () => {},
      }),
    );
    expect(bannerErrorHtml).not.toContain("المتجر في مرحلة التجهيز");

    const footerHtml = renderToStaticMarkup(
      createElement(SiteFooter, { lang: "en", currentRoute: "storefront" }),
    );
    for (const forbidden of ["/privacy", "/terms", "/returns", "/shipping"]) {
      expect(bannerOnHtml).not.toContain(forbidden);
      expect(footerHtml).not.toContain(forbidden);
    }

    expect(DEMO_LAUNCH_PRODUCTS.every((p) => p.tags.includes("demo") && isDemoProduct(p))).toBe(true);

    // Admin toggles demoMode off & deletes demo products/categories/test orders cleanly
    const toggleRes = await adminSettingsPatch(
      new Request("http://localhost/api/admin/settings", {
        method: "PATCH",
        headers: { authorization: "Bearer admin-token", "content-type": "application/json" },
        body: JSON.stringify({ demoMode: false }),
      }),
    );
    expect(toggleRes.status).toBe(200);
    expect(((await toggleRes.json()) as { settings: { demoMode: boolean } }).settings.demoMode).toBe(false);

    fakeState.docs.set("categories/cat-1", { nameAr: "قسم", nameEn: "Cat", slug: "cat", active: true });
    fakeState.docs.set("products/prod-1", { nameAr: "منتج", nameEn: "Prod", categoryId: "cat-1", active: true });

    const blockedCatDel = await adminCategoryDelete(
      new Request("http://localhost/api/admin/categories/cat-1", {
        method: "DELETE",
        headers: { authorization: "Bearer admin-token" },
      }),
      { params: Promise.resolve({ id: "cat-1" }) },
    );
    expect(blockedCatDel.status).toBe(409);

    const prodDel = await adminProductDelete(
      new Request("http://localhost/api/admin/products/prod-1", {
        method: "DELETE",
        headers: { authorization: "Bearer admin-token" },
      }),
      { params: Promise.resolve({ id: "prod-1" }) },
    );
    expect(prodDel.status).toBe(200);

    const catDel = await adminCategoryDelete(
      new Request("http://localhost/api/admin/categories/cat-1", {
        method: "DELETE",
        headers: { authorization: "Bearer admin-token" },
      }),
      { params: Promise.resolve({ id: "cat-1" }) },
    );
    expect(catDel.status).toBe(200);

    fakeState.docs.set("orders/real-order", { orderNumber: "CH-REAL", status: "pending", isTest: false, tags: [] });
    fakeState.docs.set("orders/test-order", { orderNumber: "CH-TEST", status: "pending", isTest: true, tags: ["test"], clientRequestId: "req-test" });
    fakeState.docs.set("idempotencyKeys/req-test", { orderId: "test-order" });

    const realDel = await adminOrderDelete(
      new Request("http://localhost/api/admin/orders/real-order", {
        method: "DELETE",
        headers: { authorization: "Bearer admin-token" },
      }),
      { params: Promise.resolve({ id: "real-order" }) },
    );
    expect(realDel.status).toBe(409);

    const testDel = await adminOrderDelete(
      new Request("http://localhost/api/admin/orders/test-order", {
        method: "DELETE",
        headers: { authorization: "Bearer admin-token" },
      }),
      { params: Promise.resolve({ id: "test-order" }) },
    );
    expect(testDel.status).toBe(200);
    expect(fakeState.docs.has("orders/test-order")).toBe(true);
    expect(fakeState.docs.get("orders/test-order")?.archived).toBe(true);
    expect(fakeState.docs.get("orders/test-order")?.status).toBe("cancelled");
    expect(fakeState.docs.get("idempotencyKeys/req-test")?.orderId).toBe("test-order");
    expect(fakeState.docs.get("idempotencyKeys/req-test")?.deletedTestOrder).toBeUndefined();

    // Server-authoritative test tagging + Dots #600 invariants:
    // 1) With demoMode ON, order on ordinary product is tagged `test`; archiving test order restores stock & preserves idempotency replay (#604)
    fakeState.docs.set("settings/store", { orderingOpen: true, pickupEnabled: true, demoMode: true });
    fakeState.docs.set("categories/cat-live", { active: true, slug: "live-cat", nameAr: "قسم", nameEn: "Cat" });
    fakeState.docs.set("products/prod-live", { sku: "L1", slug: "live-item", categoryId: "cat-live", active: true, stock: 5, pricePiasters: 5000, nameAr: "شوكولاتة", nameEn: "Chocolate", tags: [] });
    const demoOrderReq = {
      clientRequestId: "11111111-1111-4111-8111-111111111191",
      receiptToken: "22222222-2222-4222-8222-222222222191",
      expectedTotalPiasters: 5000,
      items: [{ productId: "prod-live", qty: 1 }],
      fulfillment: "pickup",
      paymentMethod: "cod",
      customer: { name: "Smoke QA", phone: "01012345678" },
    };
    const demoOrderRes = await orderPost(
      new Request("http://localhost/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(demoOrderReq),
      }),
    );
    expect(demoOrderRes.status).toBe(201);
    const demoOrderJson = (await demoOrderRes.json()) as { orderId: string; isTest?: boolean };
    expect(demoOrderJson.isTest).toBe(true);
    expect(fakeState.docs.get("products/prod-live")?.stock).toBe(4);
    expect(fakeState.docs.get(`orders/${demoOrderJson.orderId}`)?.isTest).toBe(true);

    // Archiving pending test order restores stock (4 -> 5), hides it from admin list, and preserves idempotent replay (#604)
    const delPendingTest = await adminOrderDelete(
      new Request(`http://localhost/api/admin/orders/${demoOrderJson.orderId}`, {
        method: "DELETE",
        headers: { authorization: "Bearer admin-token" },
      }),
      { params: Promise.resolve({ id: demoOrderJson.orderId }) },
    );
    expect(delPendingTest.status).toBe(200);
    expect(fakeState.docs.get("products/prod-live")?.stock).toBe(5);
    expect(fakeState.docs.get(`orders/${demoOrderJson.orderId}`)?.archived).toBe(true);
    expect(fakeState.docs.get(`orders/${demoOrderJson.orderId}`)?.status).toBe("cancelled");
    expect(fakeState.docs.get(`orders/${demoOrderJson.orderId}`)?.stockRestored).toBe(true);

    const adminListAfterArchive = await adminOrdersGet(
      new Request("http://localhost/api/admin/orders", {
        headers: { authorization: "Bearer admin-token" },
      }),
    );
    expect(adminListAfterArchive.status).toBe(200);
    const adminListJson = (await adminListAfterArchive.json()) as { orders: Array<{ id: string }> };
    expect(adminListJson.orders.some((o) => o.id === demoOrderJson.orderId)).toBe(false);

    const replayAfterArchive = await orderPost(
      new Request("http://localhost/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(demoOrderReq),
      }),
    );
    expect(replayAfterArchive.status).toBe(200);
    const replayJson = (await replayAfterArchive.json()) as { orderId: string; status?: string; isTest?: boolean };
    expect(replayJson.orderId).toBe(demoOrderJson.orderId);
    expect(replayJson.status).toBe("cancelled");
    expect(replayJson.isTest).toBe(true);
    expect(fakeState.docs.get("products/prod-live")?.stock).toBe(5);

    const receiptTestRes = await receiptPost(
      new Request("http://localhost/api/orders/receipt", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          clientRequestId: demoOrderReq.clientRequestId,
          receiptToken: demoOrderReq.receiptToken,
        }),
      }),
    );
    expect(receiptTestRes.status).toBe(200);
    expect(((await receiptTestRes.json()) as { isTest?: boolean }).isTest).toBe(true);

    // 2) With demoMode OFF (#780/#782/#786), client still cannot spoof `isTest`, current live-fixture items are orderable, and order line names strip demo labels
    fakeState.docs.set("settings/store", { orderingOpen: true, pickupEnabled: true, demoMode: false });
    fakeState.docs.set("products/demo-prod-sample", { sku: "D1", slug: "demo-sample", categoryId: "cat-live", active: true, stock: 5, pricePiasters: 1000, nameAr: "مولكي (تجريبي)", nameEn: "Mulki (Demo)", tags: ["demo"] });
    const liveFixtureOrderRes = await orderPost(
      new Request("http://localhost/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          clientRequestId: "11111111-1111-4111-8111-111111111193",
          receiptToken: "22222222-2222-4222-8222-222222222193",
          expectedTotalPiasters: 6000,
          items: [
            { productId: "prod-live", qty: 1 },
            { productId: "demo-prod-sample", qty: 1 },
          ],
          fulfillment: "pickup",
          paymentMethod: "cod",
          customer: { name: "Real Buyer", phone: "01012345677" },
        }),
      }),
    );
    expect(liveFixtureOrderRes.status).toBe(201);
    const liveFixtureOrderJson = (await liveFixtureOrderRes.json()) as { orderId: string; isTest?: boolean };
    expect(liveFixtureOrderJson.isTest).toBeUndefined();
    expect(fakeState.docs.get(`orders/${liveFixtureOrderJson.orderId}`)?.isTest).toBeUndefined();
    expect(fakeState.docs.get(`orders/${liveFixtureOrderJson.orderId}`)?.tags).toBeUndefined();
    const savedOrderItems = fakeState.docs.get(`orders/${liveFixtureOrderJson.orderId}`)?.items as Array<{ nameAr: string; nameEn: string }>;
    expect(savedOrderItems?.[1]?.nameAr).toBe("مولكي");
    expect(savedOrderItems?.[1]?.nameEn).toBe("Mulki");
    expect(fakeState.docs.get("products/prod-live")?.stock).toBe(4);

    // Restore prod-live stock cleanly for subsequent checks in this test
    fakeState.docs.set("products/prod-live", {
      ...fakeState.docs.get("products/prod-live")!,
      stock: 5,
    });

    const liveSpoofRes = await orderPost(
      new Request("http://localhost/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          clientRequestId: "11111111-1111-4111-8111-111111111192",
          receiptToken: "22222222-2222-4222-8222-222222222192",
          expectedTotalPiasters: 5000,
          items: [{ productId: "prod-live", qty: 1 }],
          fulfillment: "pickup",
          paymentMethod: "cod",
          customer: { name: "Buyer", phone: "01012345679" },
          isTest: true,
          tags: ["test"],
        }),
      }),
    );
    expect(liveSpoofRes.status).toBe(201);
    const liveSpoofJson = (await liveSpoofRes.json()) as { orderId: string; isTest?: boolean };
    expect(liveSpoofJson.isTest).toBeUndefined();
    expect(fakeState.docs.get(`orders/${liveSpoofJson.orderId}`)?.isTest).toBeUndefined();
    expect(fakeState.docs.get(`orders/${liveSpoofJson.orderId}`)?.tags).toBeUndefined();

    // Deleting a product referenced by ANY order soft-deactivates it instead of hard-deleting (#604)
    const activeProdDel = await adminProductDelete(
      new Request("http://localhost/api/admin/products/prod-live", {
        method: "DELETE",
        headers: { authorization: "Bearer admin-token" },
      }),
      { params: Promise.resolve({ id: "prod-live" }) },
    );
    expect(activeProdDel.status).toBe(200);
    const activeProdDelJson = (await activeProdDel.json()) as {
      deleted: boolean;
      deactivated?: boolean;
      product?: { active?: boolean };
    };
    expect(activeProdDelJson.deleted).toBe(false);
    expect(activeProdDelJson.deactivated).toBe(true);
    expect(activeProdDelJson.product?.active).toBe(false);
    expect(fakeState.docs.has("products/prod-live")).toBe(true);
    expect(fakeState.docs.get("products/prod-live")?.active).toBe(false);

    const blockedSpoofDel = await adminOrderDelete(
      new Request(`http://localhost/api/admin/orders/${liveSpoofJson.orderId}`, {
        method: "DELETE",
        headers: { authorization: "Bearer admin-token" },
      }),
      { params: Promise.resolve({ id: liveSpoofJson.orderId }) },
    );
    expect(blockedSpoofDel.status).toBe(409);

    // Cancelling or archiving an order whose referenced product was removed earlier succeeds without 500 (#608 / #609)
    fakeState.docs.set("orders/legacy-missing-prod", {
      orderNumber: "CH-LEGACY-MISSING",
      status: "pending",
      stockRestored: false,
      items: [{ productId: "deleted-prod-404", qty: 2, unitPricePiasters: 1000, lineTotalPiasters: 2000 }],
      isTest: false,
      tags: [],
    });
    const cancelMissingProd = await adminOrderPatch(
      new Request("http://localhost/api/admin/orders/legacy-missing-prod", {
        method: "PATCH",
        headers: { authorization: "Bearer admin-token", "content-type": "application/json" },
        body: JSON.stringify({ status: "cancelled" }),
      }),
      { params: Promise.resolve({ id: "legacy-missing-prod" }) },
    );
    expect(cancelMissingProd.status).toBe(200);
    expect(fakeState.docs.get("orders/legacy-missing-prod")?.status).toBe("cancelled");
    expect(fakeState.docs.get("orders/legacy-missing-prod")?.stockRestored).toBe(true);

    // 3) While demoMode ON, resolveFulfillmentCopy hides active delivery/pickup/COD claims (#606 / #607)
    const demoFulfillmentAr = resolveFulfillmentCopy("ar", "ready", {
      orderingOpen: true,
      pickupEnabled: true,
      deliveryFeePiasters: 1500,
      demoMode: true,
    });
    expect(demoFulfillmentAr.faqFulfillmentAnswer).toBe(
      "للاستفسار عن الاستلام، تواصل معنا عبر واتساب وهنأكد لك المتاح حاليًا قبل أي طلب.",
    );
    expect(demoFulfillmentAr.footerBadge).not.toContain("استلام");
    expect(demoFulfillmentAr.footerBadge).not.toContain("توصيل");

    const demoFulfillmentEn = resolveFulfillmentCopy("en", "ready", {
      orderingOpen: true,
      pickupEnabled: true,
      deliveryFeePiasters: 1500,
      demoMode: true,
    });
    expect(demoFulfillmentEn.faqFulfillmentAnswer).toBe(
      "For pickup enquiries, message us on WhatsApp and we'll confirm what's currently available before you order.",
    );
    expect(demoFulfillmentEn.footerBadge.toLowerCase()).not.toContain("delivery");
    expect(demoFulfillmentEn.footerBadge.toLowerCase()).not.toContain("pickup");

    const liveFulfillmentEn = resolveFulfillmentCopy("en", "ready", {
      orderingOpen: true,
      pickupEnabled: true,
      deliveryFeePiasters: 1500,
      demoMode: false,
    });
    expect(liveFulfillmentEn.footerBadge).toBe(
      "Delivery in Mallawi • Store pickup • Cash on delivery",
    );

    // 4) Isolated 404 attempt reset preserves a committed guest attempt when UID attempt 404s with accounts OFF (#614/#615/#616)
    const store = new Map<string, string>();
    const prevSessionStorage = (globalThis as { sessionStorage?: Storage }).sessionStorage;
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
        clear: () => { store.clear(); },
      },
    });
    try {
      const guestCommitted = {
        id: demoOrderReq.clientRequestId,
        receiptToken: demoOrderReq.receiptToken,
        fingerprint: "fp-guest-committed",
        ownerNamespace: "guest",
      };
      const uidOrphaned = {
        id: "11111111-1111-4111-8111-111111111999",
        receiptToken: "22222222-2222-4222-8222-222222222999",
        fingerprint: "fp-uid-404",
        ownerNamespace: "uid:user-123",
      };
      writeStoredOrderAttempt(guestCommitted, "guest");
      writeStoredOrderAttempt(uidOrphaned, "uid:user-123");

      // Inspecting uid:user-123 -> 404
      const orphanCheck = await receiptPost(
        new Request("http://localhost/api/orders/receipt", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ clientRequestId: uidOrphaned.id, receiptToken: uidOrphaned.receiptToken }),
        }),
      );
      expect(orphanCheck.status).toBe(404);

      // Resetting only the inspected uid:user-123 attempt clears uid:user-123 and preserves guestCommitted for verification
      const nextAttempt = resetNotFoundOrderAttempt("uid:user-123", { customerAccountsEnabled: false });
      expect(readStoredOrderAttempt("uid:user-123")).toBeNull();
      expect(nextAttempt?.id).toBe(guestCommitted.id);
      expect(readStoredOrderAttempt("guest")?.id).toBe(guestCommitted.id);

      const guestCheck = await receiptPost(
        new Request("http://localhost/api/orders/receipt", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ clientRequestId: nextAttempt!.id, receiptToken: nextAttempt!.receiptToken }),
        }),
      );
      expect(guestCheck.status).toBe(200);
    } finally {
      if (prevSessionStorage === undefined) {
        delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
      } else {
        Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: prevSessionStorage });
      }
    }
  });
});
