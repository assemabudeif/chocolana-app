import { describe, expect, it } from "vitest";
import { decodeOrderCursor, encodeOrderCursor } from "@/lib/account-orders";
import { planFavoriteMerge } from "@/lib/favorites";
import { optionalCustomer } from "@/lib/customer-account";
import { isMockTaggedProduct } from "@/lib/orders";
import { resolveFaqFulfillmentAnswer } from "@/lib/store-fulfillment";
import { canonicalOrderPayload, parseCreateOrder } from "@/lib/validation";
import type { CreateOrderInput } from "@/lib/types";

const baseInput: CreateOrderInput = {
  clientRequestId: "11111111-1111-4111-8111-111111111111",
  receiptToken: "22222222-2222-4222-8222-222222222222",
  expectedTotalPiasters: 100,
  items: [{ productId: "p1", qty: 1 }],
  fulfillment: "pickup",
  paymentMethod: "cod",
  customer: { name: "Test", phone: "01012345678" },
};

describe("order idempotency namespace", () => {
  it("keeps the legacy guest payload and namespaces account orders by UID", () => {
    const guest = canonicalOrderPayload(baseInput, null);
    expect(guest).not.toContain("customerUid");
    expect(canonicalOrderPayload(baseInput)).toBe(guest);
    const accountA = canonicalOrderPayload(baseInput, "uid-a");
    const accountB = canonicalOrderPayload(baseInput, "uid-b");
    expect(accountA).not.toBe(guest);
    expect(accountA).not.toBe(accountB);
    expect(accountA).toContain("uid-a");
  });

  it("includes addressId only when used", () => {
    const withSaved = canonicalOrderPayload(
      { ...baseInput, fulfillment: "delivery", addressId: "addr1" },
      "uid-a",
    );
    expect(withSaved).toContain("addr1");
    expect(canonicalOrderPayload(baseInput, "uid-a")).not.toContain("addressId");
  });
});

describe("parseCreateOrder addressId", () => {
  const body = {
    clientRequestId: baseInput.clientRequestId,
    receiptToken: baseInput.receiptToken,
    expectedTotalPiasters: 100,
    items: [{ productId: "p1", qty: 1 }],
    fulfillment: "delivery",
    paymentMethod: "cod",
    customer: baseInput.customer,
  };

  it("accepts a saved addressId for delivery without a manual address", () => {
    const parsed = parseCreateOrder({ ...body, addressId: "addr1" });
    expect(parsed.addressId).toBe("addr1");
    expect(parsed.address).toBeUndefined();
  });

  it("rejects address and addressId together and addressId for pickup", () => {
    expect(() =>
      parseCreateOrder({
        ...body,
        addressId: "addr1",
        address: { city: "Mallawi", area: "A", street: "S" },
      }),
    ).toThrow();
    expect(() => parseCreateOrder({ ...body, fulfillment: "pickup", addressId: "addr1" })).toThrow();
    expect(() => parseCreateOrder({ ...body, addressId: "a/b" })).toThrow();
  });
});

describe("order cursor", () => {
  it("round-trips createdAtMillis + id", () => {
    const cursor = { createdAtMillis: 1760000000000, id: "order123" };
    expect(decodeOrderCursor(encodeOrderCursor(cursor))).toEqual(cursor);
  });

  it("rejects out-of-bounds cursors (empty/oversized raw, id length, timestamp range)", () => {
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const bad = [
      "",
      "x".repeat(513),
      enc({ createdAtMillis: 1760000000000, id: "x".repeat(129) }),
      enc({ createdAtMillis: -1, id: "order123" }),
      enc({ createdAtMillis: 253402300800000, id: "order123" }),
      enc({ createdAtMillis: 1760000000000.5, id: "order123" }),
    ];
    for (const raw of bad) {
      try {
        decodeOrderCursor(raw);
        expect.unreachable();
      } catch (e) {
        expect((e as { code?: string }).code).toBe("INVALID_CURSOR");
      }
    }
    expect(decodeOrderCursor(enc({ createdAtMillis: 0, id: "x".repeat(128) })).id).toHaveLength(128);
  });

  it("rejects malformed cursors with INVALID_CURSOR", () => {
    for (const raw of ["not-a-cursor", Buffer.from('{"id":1}').toString("base64url")]) {
      try {
        decodeOrderCursor(raw);
        expect.unreachable();
      } catch (e) {
        expect((e as { code?: string }).code).toBe("INVALID_CURSOR");
      }
    }
  });
});

describe("planFavoriteMerge", () => {
  it("unions guest favorites into the account without duplicates", () => {
    expect(planFavoriteMerge(["a", "b"], ["b", "c", "c", "d"])).toEqual({ toAdd: ["c", "d"], skipped: 0 });
  });

  it("bounds the merge at the limit and never evicts existing favorites", () => {
    const existing = Array.from({ length: 99 }, (_, i) => `p${i}`);
    expect(planFavoriteMerge(existing, ["x", "y", "z"], 100)).toEqual({ toAdd: ["x"], skipped: 2 });
    expect(planFavoriteMerge(existing, ["p0"], 100)).toEqual({ toAdd: [], skipped: 0 });
  });
});

describe("FAQ fulfillment answer", () => {
  it("is a neutral actual answer while settings load or error, never the store description", () => {
    for (const status of ["loading", "error"] as const) {
      const ar = resolveFaqFulfillmentAnswer("ar", status, null);
      expect(ar).toContain("حالة المتجر الحالية");
      expect(ar).not.toContain("متجر شوكولاتة وسناكس");
      expect(resolveFaqFulfillmentAnswer("en", status, null)).toContain("current store status");
    }
  });

  it("reflects pickup-only settings once ready, without promising delivery", () => {
    const answer = resolveFaqFulfillmentAnswer("ar", "ready", {
      orderingOpen: true,
      deliveryFeePiasters: null,
      deliveryCityAr: "ملوي",
      deliveryCityEn: "Mallawi",
      pickupEnabled: true,
    });
    expect(answer).toContain("الاستلام متاح حاليًا من المحل");
    expect(answer).not.toContain("متاح التوصيل");
  });
});

describe("optionalCustomer authorization header", () => {
  it("treats only an absent header as guest", async () => {
    await expect(optionalCustomer(new Request("http://x/api/orders"))).resolves.toBeNull();
  });

  it("rejects a present-but-empty or malformed header with 401, never guest", async () => {
    for (const value of ["", " ", "Bearer", "Bearer ", "Basic abc"]) {
      const req = new Request("http://x/api/orders", { headers: { authorization: value } });
      await expect(optionalCustomer(req)).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });
    }
  });
});

describe("mock-tagged products are not sellable", () => {
  it("rejects mock and mock-only tags regardless of case or spacing", () => {
    expect(isMockTaggedProduct(["mock-only"])).toBe(true);
    expect(isMockTaggedProduct(["chocolate", " Mock "])).toBe(true);
    expect(isMockTaggedProduct(["MOCK-ONLY"])).toBe(true);
  });

  it("keeps synthetic emulator and real products orderable", () => {
    // seed-test-* fixtures are tagged "test" and must stay orderable in E2E.
    expect(isMockTaggedProduct(["test"])).toBe(false);
    expect(isMockTaggedProduct(["demo", "imported"])).toBe(false);
    expect(isMockTaggedProduct([])).toBe(false);
    expect(isMockTaggedProduct(undefined)).toBe(false);
    expect(isMockTaggedProduct("mock-only")).toBe(false);
  });
});
