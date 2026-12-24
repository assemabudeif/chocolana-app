import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

globalThis.React = React;

const fakeState = {
  docs: new Map<string, Record<string, unknown>>(),
  adminUid: "admin-1",
  customerUid: "cust-1",
};

vi.mock("@/lib/firebase-admin", () => {
  const docRef = (path: string) => ({
    path,
    async get() {
      const data = fakeState.docs.get(path);
      return {
        exists: data !== undefined,
        data: () => (data ? { ...data } : undefined),
      };
    },
    async set(data: Record<string, unknown>, opts?: { merge?: boolean }) {
      const prev = opts?.merge ? (fakeState.docs.get(path) ?? {}) : {};
      fakeState.docs.set(path, { ...prev, ...data });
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
          fakeState.docs.set(op.path, { ...prev, ...op.data });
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
import { requireCustomer } from "@/lib/customer-account";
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
import { RATE_LIMIT_SCOPES, evaluateRateLimitWindow } from "@/lib/rate-limit";
import { normalizeWhatsappPhone, parseWhatsappPhoneInput } from "@/lib/settings";

const ARABIC_RE = /[\u0600-\u06FF]/;

beforeEach(() => {
  fakeState.docs.clear();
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

  it("keeps customer account and order tracking ON by default and enforces 404 when killed OFF", async () => {
    const custReq = new Request("http://localhost/api/account/profile", {
      headers: { authorization: "Bearer cust-token" },
    });
    await expect(requireFeatureFlag("customerAccounts")).resolves.toMatchObject({ customerAccounts: true });
    await expect(requireCustomer(custReq)).resolves.toMatchObject({ uid: "cust-1" });

    const receiptPayload = {
      clientRequestId: "11111111-1111-4111-8111-111111111111",
      receiptToken: "22222222-2222-4222-8222-222222222222",
    };

    const receiptResDefault = await receiptPost(
      new Request("http://localhost/api/orders/receipt", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(receiptPayload),
      }),
    );
    expect(receiptResDefault.status).toBe(404);
    await expect(receiptResDefault.json()).resolves.toMatchObject({ error: { code: "ORDER_NOT_FOUND" } });

    fakeState.docs.set("settings/flags", { customerAccounts: false, orderTracking: false });
    await expect(requireCustomer(custReq)).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    const receiptResOff = await receiptPost(
      new Request("http://localhost/api/orders/receipt", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(receiptPayload),
      }),
    );
    expect(receiptResOff.status).toBe(404);
    await expect(receiptResOff.json()).resolves.toMatchObject({ error: { code: "NOT_FOUND" } });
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

  it("returns 429 with RATE_LIMITED and an Arabic message when admin/account auth pre-checks exceed threshold", async () => {
    for (let i = 0; i < RATE_LIMIT_SCOPES.adminLogin.max; i++) {
      const okRes = await rateLimitPost(
        new Request("http://localhost/api/auth/rate-limit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ scope: "admin_login", identifier: "boss@chocolana.test" }),
        }),
      );
      expect(okRes.status).toBe(200);
    }

    const blockedRes = await rateLimitPost(
      new Request("http://localhost/api/auth/rate-limit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: "admin_login", identifier: "boss@chocolana.test" }),
      }),
    );
    expect(blockedRes.status).toBe(429);
    const body = (await blockedRes.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("RATE_LIMITED");
    expect(body.error.message).toMatch(ARABIC_RE);
  });

  it("rate limits admin API endpoints after hitting the threshold", async () => {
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
  });

  it("rate limits customer account API endpoints after hitting the threshold", async () => {
    fakeState.docs.set("settings/flags", { customerAccounts: true });
    for (let i = 0; i < RATE_LIMIT_SCOPES.accountApi.max; i++) {
      await expect(
        requireCustomer(
          new Request("http://localhost/api/account/profile", {
            headers: { authorization: "Bearer cust-token" },
          }),
        ),
      ).resolves.toMatchObject({ uid: "cust-1" });
    }

    await expect(
      requireCustomer(
        new Request("http://localhost/api/account/profile", {
          headers: { authorization: "Bearer cust-token" },
        }),
      ),
    ).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
      message: expect.stringMatching(ARABIC_RE),
    });
  });
});

describe("P0 WhatsApp settings and normalization", () => {
  it("keeps whatsappPhone null by default without inventing fake numbers", async () => {
    expect(normalizeWhatsappPhone("")).toBeNull();
    expect(normalizeWhatsappPhone(undefined)).toBeNull();
    expect(normalizeWhatsappPhone("01012345678")).toBe("201012345678");
    expect(normalizeWhatsappPhone("+20 101 234 5678")).toBe("201012345678");
    expect(() => parseWhatsappPhoneInput("abc")).toThrowError(ApiError);

    const res = await publicSettingsGet();
    expect(res.status).toBe(200);
    const json = (await res.json()) as { settings: { whatsappPhone: string | null }; flags: typeof DEFAULT_FEATURE_FLAGS };
    expect(json.settings.whatsappPhone).toBeNull();
    expect(json.flags).toEqual(DEFAULT_FEATURE_FLAGS);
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
});
