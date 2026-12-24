import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import {
  applyCartDelta,
  filterAndSortCatalogProducts,
  getMaxAddableQty,
} from "@/lib/store-client-state";
import type { Product } from "@/lib/types";
import {
  parseCreateOrder,
  parseProductInput,
  sanitizeGiftMessage,
} from "@/lib/validation";
import {
  buildMigratedProductPatch,
  computeProductVariantMetrics,
  DEFAULT_VARIANT_ID,
  findProductVariant,
  formatVariantLabel,
  getDefaultDisplayVariant,
  getDisplayPricePiasters,
  makeCartKey,
  MAX_GIFT_MESSAGE_LENGTH,
  MAX_VARIANTS_PER_PRODUCT,
  parseCartKey,
  resolveProductVariants,
} from "@/lib/variants";

const mockState = {
  docs: new Map<string, Record<string, unknown>>(),
  autoSeq: 0,
  txLock: Promise.resolve(),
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

function applyPatch(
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
  const makeSnap = (path: string) => {
    const id = path.split("/").pop()!;
    const data = mockState.docs.get(path);
    return {
      id,
      exists: data !== undefined,
      data: () => (data ? structuredClone(data) : undefined),
    };
  };

  const docRef = (path: string) => ({
    id: path.split("/").pop()!,
    path,
    async get() {
      return makeSnap(path);
    },
    collection(sub: string) {
      return collectionRef(`${path}/${sub}`);
    },
  });

  const collectionRef = (name: string) => ({
    doc(id?: string) {
      const docId = id ?? `ord-${++mockState.autoSeq}`;
      return docRef(`${name}/${docId}`);
    },
  });

  return {
    db: () => ({
      collection: (name: string) => collectionRef(name),
      async runTransaction<T>(
        fn: (tx: {
          get: (ref: { path: string }) => Promise<ReturnType<typeof makeSnap>>;
          set: (ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }) => void;
          update: (ref: { path: string }, data: Record<string, unknown>) => void;
        }) => Promise<T>,
      ): Promise<T> {
        // Serialize transactions like Firestore optimistic concurrency so two concurrent
        // Promise.all orders on the last item see post-commit stock deterministically.
        let release!: () => void;
        const prev = mockState.txLock;
        mockState.txLock = new Promise<void>((r) => {
          release = r;
        });
        await prev;
        try {
          const pending: Array<{
            mode: "set" | "update";
            path: string;
            data: Record<string, unknown>;
            merge?: boolean;
          }> = [];
          const tx = {
            async get(ref: { path: string }) {
              return makeSnap(ref.path);
            },
            set(ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }) {
              pending.push({ mode: "set", path: ref.path, data: structuredClone(data), merge: opts?.merge });
            },
            update(ref: { path: string }, data: Record<string, unknown>) {
              pending.push({ mode: "update", path: ref.path, data: structuredClone(data) });
            },
          };
          const result = await fn(tx);
          for (const op of pending) {
            const base =
              op.mode === "update" || op.merge
                ? (mockState.docs.get(op.path) ?? {})
                : {};
            mockState.docs.set(op.path, applyPatch(base, op.data));
          }
          return result;
        } finally {
          release();
        }
      },
    }),
  };
});

import { createOrder, updateOrderStatus } from "@/lib/orders";
import { getAccountOrder } from "@/lib/account-orders";
import { buildLegacyVariantMigrationPatch } from "../../scripts/migrate-variants.mjs";

function seedStore(options?: {
  deliveryFeePiasters?: number;
  product?: Record<string, unknown>;
}) {
  mockState.docs.clear();
  mockState.autoSeq = 0;
  mockState.docs.set("settings/store", {
    orderingOpen: true,
    pickupEnabled: true,
    deliveryEnabled: true,
    deliveryFeePiasters: options?.deliveryFeePiasters ?? 3500,
    storeNameEn: "Chocolana",
  });
  mockState.docs.set("categories/truffles", {
    nameAr: "ترافل",
    nameEn: "Truffles",
    active: true,
    sortOrder: 1,
  });
  if (options?.product) {
    mockState.docs.set("products/prod-multi", options.product);
  } else {
    mockState.docs.set("products/prod-multi", {
      slug: "royal-box",
      nameAr: "علبة شوكولانا",
      nameEn: "Chocolana Box",
      descriptionAr: "وصف",
      descriptionEn: "Desc",
      categoryId: "truffles",
      sku: "CH-BOX",
      pricePiasters: 18000,
      priceFromPiasters: 18000,
      compareAtPiasters: null,
      stock: 5,
      active: true,
      featured: true,
      images: [],
      tags: [],
      variants: [
        {
          id: "v-12-hazelnut",
          sku: "CH-12-HZ",
          sizeAr: "١٢ قطعة",
          sizeEn: "12 pcs",
          fillingAr: "بندق",
          fillingEn: "Hazelnut",
          pricePiasters: 18000,
          compareAtPiasters: null,
          stock: 4,
          active: true,
          sortOrder: 0,
        },
        {
          id: "v-24-pistachio",
          sku: "CH-24-PS",
          sizeAr: "٢٤ قطعة",
          sizeEn: "24 pcs",
          fillingAr: "فستق",
          fillingEn: "Pistachio",
          pricePiasters: 34000,
          compareAtPiasters: 38000,
          stock: 1,
          active: true,
          sortOrder: 1,
        },
        {
          id: "v-retired",
          sku: "CH-OLD",
          sizeAr: "٨ قطع",
          sizeEn: "8 pcs",
          fillingAr: "",
          fillingEn: "",
          pricePiasters: 12000,
          compareAtPiasters: null,
          stock: 9,
          active: false,
          sortOrder: 2,
        },
      ],
    });
  }
}

beforeEach(() => {
  seedStore();
});

describe("variants helpers & legacy migration", () => {
  it("synthesizes an implicit default variant for legacy products and migrates cleanly without removing fields", () => {
    const legacy: Product = {
      id: "legacy-1",
      slug: "legacy-bar",
      nameAr: "بار قديم",
      nameEn: "Legacy Bar",
      descriptionAr: "",
      descriptionEn: "",
      categoryId: "truffles",
      sku: "LEG-01",
      pricePiasters: 9500,
      compareAtPiasters: 11000,
      stock: 7,
      active: true,
      imageUrl: null,
      imageUrls: [],
      tags: [],
    };
    const resolved = resolveProductVariants(legacy);
    expect(resolved).toHaveLength(1);
    expect(resolved[0].id).toBe(DEFAULT_VARIANT_ID);
    expect(resolved[0].pricePiasters).toBe(9500);
    expect(resolved[0].stock).toBe(7);
    expect(findProductVariant(legacy, "missing-v")).toBeNull();
    expect(getDisplayPricePiasters(legacy)).toBe(9500);

    const patch = buildMigratedProductPatch(legacy);
    expect(patch).not.toBeNull();
    expect(patch!.variants[0].id).toBe("default");
    expect(patch!.priceFromPiasters).toBe(9500);
    expect(patch!.stock).toBe(7);

    // Script helper matches TS helper cleanly
    const scriptPatch = buildLegacyVariantMigrationPatch(legacy);
    expect(scriptPatch).toEqual(patch);
    expect(buildMigratedProductPatch({ ...legacy, ...patch! })).toBeNull();
  });

  it("picks lowest active in-stock variant for default display and formats cart keys", () => {
    const prod = mockState.docs.get("products/prod-multi") as unknown as Product;
    const def = getDefaultDisplayVariant(prod);
    expect(def.id).toBe("v-12-hazelnut");
    expect(formatVariantLabel("en", def)).toBe("12 pcs · Hazelnut");

    const key = makeCartKey("prod-multi", "v-24-pistachio");
    expect(key).toBe("prod-multi:v-24-pistachio");
    expect(parseCartKey(key)).toEqual({ productId: "prod-multi", variantId: "v-24-pistachio" });
    expect(parseCartKey("legacy-only")).toEqual({ productId: "legacy-only", variantId: DEFAULT_VARIANT_ID });

    const metrics = computeProductVariantMetrics(prod.variants!);
    expect(metrics).toEqual({ priceFromPiasters: 18000, totalStock: 5 });
  });
});

describe("validation for embedded variants & giftMessage", () => {
  it("validates product variants count, uniqueness, and computes priceFromPiasters + active stock", () => {
    const parsed = parseProductInput(
      {
        slug: "chocolate-box",
        nameAr: "شوكولاتة",
        nameEn: "Chocolate",
        categoryId: "truffles",
        sku: "BASE",
        pricePiasters: 1000,
        stock: 99,
        active: true,
        variants: [
          { id: "v1", sku: "SKU-1", sizeAr: "صغير", sizeEn: "Small", fillingAr: "دارك", fillingEn: "Dark", pricePiasters: 15000, stock: 3, active: true, sortOrder: 0 },
          { id: "v2", sku: "SKU-2", sizeAr: "كبير", sizeEn: "Large", fillingAr: "حليب", fillingEn: "Milk", pricePiasters: 25000, stock: 6, active: false, sortOrder: 1 },
        ],
      },
      false,
    );
    expect(parsed.priceFromPiasters).toBe(15000);
    expect(parsed.stock).toBe(3); // excludes inactive v2 stock
    expect(parsed.pricePiasters).toBe(15000);

    // Rejects > 20 variants
    const tooMany = Array.from({ length: MAX_VARIANTS_PER_PRODUCT + 1 }, (_, i) => ({
      id: `v-${i}`,
      sku: `SKU-${i}`,
      sizeAr: "S",
      sizeEn: "S",
      pricePiasters: 1000,
      stock: 1,
      active: true,
    }));
    expect(() => parseProductInput({ variants: tooMany }, true)).toThrowError(ApiError);

    // Rejects duplicate SKU within product
    expect(() =>
      parseProductInput(
        {
          variants: [
            { id: "a", sku: "DUP", sizeAr: "A", sizeEn: "A", pricePiasters: 1000, stock: 1, active: true },
            { id: "b", sku: "dup", sizeAr: "B", sizeEn: "B", pricePiasters: 2000, stock: 1, active: true },
          ],
        },
        true,
      ),
    ).toThrowError(ApiError);
  });

  it("sanitizes giftMessage, omits when blank, rejects >300 chars, and allows distinct variants of one product", () => {
    expect(sanitizeGiftMessage("   ")).toBeUndefined();
    expect(sanitizeGiftMessage("Happy\u0007\u200B  Birthday \n\n  Mom!")).toBe("Happy  Birthday \n\n  Mom!");
    expect(() => sanitizeGiftMessage("x".repeat(MAX_GIFT_MESSAGE_LENGTH + 1))).toThrowError(ApiError);

    const parsed = parseCreateOrder({
      clientRequestId: "11111111-1111-4111-8111-111111111111",
      receiptToken: "22222222-2222-4222-8222-222222222222",
      fulfillment: "pickup",
      paymentMethod: "cod",
      expectedTotalPiasters: 52000,
      customer: { name: "Sara", phone: "01012345678" },
      giftMessage: "  <b>For</b> you\u0000 ",
      items: [
        { productId: "prod-multi", variantId: "v-12-hazelnut", qty: 1 },
        { productId: "prod-multi", variantId: "v-24-pistachio", qty: 1 },
      ],
    });
    expect(parsed.giftMessage).toBe("<b>For</b> you");
    expect(parsed.items).toHaveLength(2);

    // Same product + same variant twice still rejected
    expect(() =>
      parseCreateOrder({
        clientRequestId: "11111111-1111-4111-8111-111111111112",
        receiptToken: "22222222-2222-4222-8222-222222222223",
        fulfillment: "pickup",
        paymentMethod: "cod",
        expectedTotalPiasters: 36000,
        customer: { name: "Sara", phone: "01012345678" },
        items: [
          { productId: "prod-multi", variantId: "v-12-hazelnut", qty: 1 },
          { productId: "prod-multi", variantId: "v-12-hazelnut", qty: 1 },
        ],
      }),
    ).toThrowError(ApiError);
  });
});

describe("transactional orders with variants & giftMessage", () => {
  it("charges exact ordered variant price, decrements only ordered variant stock, stores giftMessage in pickup & delivery, and restores exact variant on cancel", async () => {
    const res = await createOrder(
      {
        clientRequestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
        receiptToken: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
        fulfillment: "delivery",
        paymentMethod: "cod",
        expectedTotalPiasters: 34000 + 3500,
        customer: { name: "Nour", phone: "01098765432" },
        address: { city: "Mallawi", area: "Center", street: "10 Nile St" },
        giftMessage: "Eid Mubarak!",
        items: [{ productId: "prod-multi", variantId: "v-24-pistachio", qty: 1 }],
      },
      "127.0.0.1",
      "cust-1",
    );

    expect(res.subtotalPiasters).toBe(34000);
    expect(res.totalPiasters).toBe(37500);

    const updatedProd = mockState.docs.get("products/prod-multi")!;
    const variants = updatedProd.variants as Array<{ id: string; stock: number }>;
    expect(variants.find((v) => v.id === "v-24-pistachio")?.stock).toBe(0);
    expect(variants.find((v) => v.id === "v-12-hazelnut")?.stock).toBe(4);
    expect(updatedProd.stock).toBe(4);

    // Account order detail exposes variant snapshot + giftMessage
    const accountOrder = await getAccountOrder(
      { uid: "cust-1", email: "cust@chocolana.test", emailVerified: true, displayName: "Nour" },
      res.orderId,
    );
    expect(accountOrder?.giftMessage).toBe("Eid Mubarak!");
    expect(accountOrder?.items[0].variantId).toBe("v-24-pistachio");
    expect(accountOrder?.items[0].sizeEn).toBe("24 pcs");
    expect(accountOrder?.items[0].fillingEn).toBe("Pistachio");

    // Cancelling restores exact ordered variant stock
    await updateOrderStatus(res.orderId, "cancelled");
    const restoredProd = mockState.docs.get("products/prod-multi")!;
    const restoredVariants = restoredProd.variants as Array<{ id: string; stock: number }>;
    expect(restoredVariants.find((v) => v.id === "v-24-pistachio")?.stock).toBe(1);
    expect(restoredProd.stock).toBe(5);
  });

  it("rejects inactive variants and prevents overselling on the last unit under concurrent orders", async () => {
    await expect(
      createOrder({
        clientRequestId: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
        receiptToken: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1",
        fulfillment: "pickup",
        paymentMethod: "cod",
        expectedTotalPiasters: 12000,
        customer: { name: "Ali", phone: "01122334455" },
        items: [{ productId: "prod-multi", variantId: "v-retired", qty: 1 }],
      }),
    ).rejects.toMatchObject({ status: 409, code: "PRODUCT_UNAVAILABLE" });

    // Two concurrent orders racing for the single remaining unit of v-24-pistachio
    const orderA = createOrder({
      clientRequestId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1",
      receiptToken: "ffffffff-ffff-4fff-8fff-fffffffffff1",
      fulfillment: "pickup",
      paymentMethod: "cod",
      expectedTotalPiasters: 34000,
      customer: { name: "User A", phone: "01011111111" },
      items: [{ productId: "prod-multi", variantId: "v-24-pistachio", qty: 1 }],
    });
    const orderB = createOrder({
      clientRequestId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2",
      receiptToken: "ffffffff-ffff-4fff-8fff-fffffffffff2",
      fulfillment: "pickup",
      paymentMethod: "cod",
      expectedTotalPiasters: 34000,
      customer: { name: "User B", phone: "01022222222" },
      items: [{ productId: "prod-multi", variantId: "v-24-pistachio", qty: 1 }],
    });

    const settled = await Promise.allSettled([orderA, orderB]);
    const fulfilled = settled.filter((r) => r.status === "fulfilled");
    const rejected = settled.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      status: 409,
      code: "INSUFFICIENT_STOCK",
    });

    const prodAfter = mockState.docs.get("products/prod-multi")!;
    const v24 = (prodAfter.variants as Array<{ id: string; stock: number }>).find((v) => v.id === "v-24-pistachio");
    expect(v24?.stock).toBe(0);
  });

  it("supports legacy product without variants via implicit default and omits blank giftMessage", async () => {
    seedStore({
      product: {
        slug: "legacy-single",
        nameAr: "قديم",
        nameEn: "Legacy Single",
        categoryId: "truffles",
        sku: "LEG-99",
        pricePiasters: 10000,
        stock: 2,
        active: true,
        images: [],
        tags: [],
      },
    });
    const docId = "prod-multi"; // stored at products/prod-multi
    const res = await createOrder({
      clientRequestId: "99999999-9999-4999-8999-999999999991",
      receiptToken: "88888888-8888-4888-8888-888888888881",
      fulfillment: "pickup",
      paymentMethod: "cod",
      expectedTotalPiasters: 20000,
      customer: { name: "Hana", phone: "01234567890" },
      items: [{ productId: docId, qty: 2 }],
    });
    expect(res.totalPiasters).toBe(20000);
    const savedOrder = mockState.docs.get(`orders/${res.orderId}`)!;
    expect("giftMessage" in savedOrder).toBe(false);
    expect((savedOrder.items as Array<{ variantId: string }>)[0].variantId).toBe(DEFAULT_VARIANT_ID);
    expect(mockState.docs.get(`products/${docId}`)?.stock).toBe(0);
  });
});

describe("client cart composite keys & catalog filtering with variants", () => {
  it("tracks separate variants of the same product with independent stock limits and searches variant attributes", () => {
    const prod = { id: "prod-multi", ...(mockState.docs.get("products/prod-multi") as object) } as Product;
    let cart = applyCartDelta({}, prod, 3, "v-12-hazelnut");
    cart = applyCartDelta(cart, prod, 2, "v-24-pistachio"); // capped at variant stock 1
    expect(cart["prod-multi:v-12-hazelnut"]).toBe(3);
    expect(cart["prod-multi:v-24-pistachio"]).toBe(1);
    expect(getMaxAddableQty(cart, prod, "v-12-hazelnut")).toBe(1);
    expect(getMaxAddableQty(cart, prod, "v-24-pistachio")).toBe(0);

    const hits = filterAndSortCatalogProducts([prod], { search: "pistachio" });
    expect(hits).toHaveLength(1);
  });
});
