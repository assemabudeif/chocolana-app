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
  }
  return {
    Timestamp: FakeTimestamp,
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
  const docRef = (path: string) => ({
    path,
    async get() {
      if (fakeState.throwOnPaths.has(path) || (path.startsWith("rateLimits/") && fakeState.throwOnPaths.has("rateLimits/*"))) {
        throw new Error("Simulated Firestore transient error");
      }
      const data = fakeState.docs.get(path);
      return {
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
  });

  const collectionRef = (name: string) => ({
    doc: (id: string) => docRef(`${name}/${id}`),
    where() {
      return this;
    },
    orderBy() {
      return this;
    },
    async get() {
      return { docs: [] };
    },
  });

  return {
    db: () => ({
      collection: (name: string) => collectionRef(name),
      async runTransaction<T>(
        fn: (tx: {
          get: (ref: { get: () => Promise<unknown> }) => Promise<unknown>;
          set: (ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }) => void;
        }) => Promise<T>,
      ) {
        const pending: Array<{ path: string; data: Record<string, unknown>; merge?: boolean }> = [];
        const tx = {
          get: (ref: { get: () => Promise<unknown> }) => ref.get(),
          set: (ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }) => {
            pending.push({ path: ref.path, data, merge: opts?.merge });
          },
        };
        const result = await fn(tx);
        for (const op of pending) {
          const prev = op.merge ? (fakeState.docs.get(op.path) ?? {}) : {};
          fakeState.docs.set(op.path, applyMerge(prev, op.data));
        }
        return result;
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
import { requireAdmin } from "@/lib/auth";
import { optionalCustomer, requireCustomer } from "@/lib/customer-account";
import { ApiError } from "@/lib/errors";
import {
  DEFAULT_FEATURE_FLAGS,
  FEATURE_FLAG_KEYS,
  assertFeatureFlag,
  getFeatureFlags,
  normalizeFeatureFlags,
  requireFeatureFlag,
  resolveFeatureFlags,
} from "@/lib/feature-flags";
import { RATE_LIMIT_SCOPES, buildRateLimitBuckets, evaluateRateLimitWindow } from "@/lib/rate-limit";
import { isWhatsappPlaceholderEnabled, normalizeWhatsappPhone, parseWhatsappPhoneInput } from "@/lib/settings";
import { BACKUP_COLLECTIONS, BACKUP_EXCLUDED_COLLECTIONS, serializeFirestoreValue } from "../../scripts/backup-export.mjs";

const ARABIC_RE = /[\u0600-\u06FF]/;

beforeEach(() => {
  fakeState.docs.clear();
  fakeState.throwOnPaths.clear();
  fakeState.docs.set("admins/admin-1", { active: true });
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

  it("supports env overrides and kill-switch false values on top of Firestore settings/flags", () => {
    const enabledByEnv = resolveFeatureFlags(
      { paymob: false, customerAccounts: true, orderTracking: true },
      { FEATURE_FLAG_PAYMOB: "1", FEATURE_FLAG_CUSTOMER_ACCOUNTS: "off" },
    );
    expect(enabledByEnv.paymob).toBe(true);
    expect(enabledByEnv.customerAccounts).toBe(false);
    expect(enabledByEnv.orderTracking).toBe(true);

    const killedInDoc = resolveFeatureFlags({ customerAccounts: false, orderTracking: false });
    expect(killedInDoc.customerAccounts).toBe(false);
    expect(killedInDoc.orderTracking).toBe(false);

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
  it("defines Arabic messages for every rate-limit scope including OTP and coupons", () => {
    for (const [scope, rule] of Object.entries(RATE_LIMIT_SCOPES)) {
      expect(rule.max, scope).toBeGreaterThan(0);
      expect(rule.windowMs, scope).toBeGreaterThan(0);
      expect(rule.messageAr, scope).toMatch(ARABIC_RE);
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

  it("defines safe backup export collections and excludes rate-limit/idempotency collections (#555)", () => {
    expect(BACKUP_COLLECTIONS).toContain("orders");
    expect(BACKUP_COLLECTIONS).toContain("users");
    expect(BACKUP_EXCLUDED_COLLECTIONS).toEqual(["rateLimits", "orderRateLimits", "idempotencyKeys"]);
    expect(serializeFirestoreValue({ a: 1, b: [2, "x"] })).toEqual({ a: 1, b: [2, "x"] });
  });
});
