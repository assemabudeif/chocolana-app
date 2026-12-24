import { describe, expect, it } from "vitest";
import {
  collectProductImages,
  resolveProductBadges,
  resolveProductFulfillmentSection,
  selectRelatedProducts,
} from "../../src/lib/product-detail-helpers";
import {
  addToastToQueue,
  applyToastHoldTransition,
  DEFAULT_MAX_TOASTS,
  getCartLimitToastMessage,
  getFavoriteToastPayload,
  getToastDurationMs,
  makeCartAddedToast,
  removeToastFromQueue,
  toastCopy,
  type ToastItem,
  type ToastTimerHoldState,
} from "../../src/lib/toast-copy";
import type { Product } from "../../src/lib/types";

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "prod-1",
    sku: "SKU-1",
    slug: "truffle-box",
    nameAr: "ترافل شيكولاتة",
    nameEn: "Chocolate Truffles",
    descriptionAr: "ترافل بلجيكي غني.",
    descriptionEn: "Rich Belgian truffles.",
    pricePiasters: 18000,
    compareAtPiasters: 24000,
    categoryId: "cat-boxes",
    stock: 8,
    active: true,
    imageUrl: "https://example.com/a.jpg",
    imageUrls: ["https://example.com/a.jpg", "https://example.com/b.jpg"],
    tags: [],
    ...overrides,
  };
}

describe("Toast copy and pure queue behavior", () => {
  it("uses 4000ms for success/info and 6000ms for error", () => {
    expect(getToastDurationMs("success")).toBe(4000);
    expect(getToastDurationMs("info")).toBe(4000);
    expect(getToastDurationMs("error")).toBe(6000);
  });

  it("evicts oldest toasts when exceeding max 3 stacked", () => {
    let queue: ToastItem[] = [];
    const evictedAll: string[] = [];

    for (let i = 1; i <= 5; i++) {
      const res = addToastToQueue(
        queue,
        { id: `t-${i}`, kind: "info", message: `Message ${i}` },
        DEFAULT_MAX_TOASTS,
      );
      queue = res.nextQueue;
      evictedAll.push(...res.evictedIds);
    }

    expect(queue.map((t) => t.id)).toEqual(["t-3", "t-4", "t-5"]);
    expect(evictedAll).toEqual(["t-1", "t-2"]);
  });

  it("deduplicates matching (kind, message) instead of stacking duplicates", () => {
    const first = addToastToQueue([], { id: "t-1", kind: "success", message: "Added to cart" });
    const dup = addToastToQueue(first.nextQueue, {
      id: "t-2",
      kind: "success",
      message: "Added to cart",
    });

    expect(dup.inserted).toBe(false);
    expect(dup.activeId).toBe("t-1");
    expect(dup.nextQueue).toHaveLength(1);

    const diffKind = addToastToQueue(dup.nextQueue, {
      id: "t-3",
      kind: "info",
      message: "Added to cart",
    });
    expect(diffKind.inserted).toBe(true);
    expect(diffKind.nextQueue).toHaveLength(2);
  });

  it("removes dismissed toast cleanly by id", () => {
    const q: ToastItem[] = [
      { id: "a", kind: "info", message: "One" },
      { id: "b", kind: "error", message: "Two" },
    ];
    expect(removeToastFromQueue(q, "a").map((x) => x.id)).toEqual(["b"]);
  });

  it("maps cart limits, View cart action, and favorite outcomes in AR/EN", () => {
    const added = makeCartAddedToast("en", () => {});
    expect(added.message).toBe("Added to cart");
    expect(added.action?.label).toBe("View cart");

    expect(getCartLimitToastMessage({ "p-1": 10 }, makeProduct({ id: "p-1", stock: 20 }), "ar")).toBe(
      "الحد الأقصى 10 من نفس المنتج",
    );
    expect(getCartLimitToastMessage({ "p-1": 10, "p-2": 20 }, makeProduct({ id: "p-3", stock: 5 }), "en")).toBe(
      "Maximum 30 items per order",
    );
    expect(getCartLimitToastMessage({}, makeProduct({ id: "p-4", stock: 0 }), "en")).toBeNull();

    expect(getFavoriteToastPayload("added", "ar")?.message).toBe("اتضاف للمفضلة");
    expect(getFavoriteToastPayload("removed", "en")?.kind).toBe("info");
    expect(getFavoriteToastPayload("limit", "en")?.kind).toBe("error");
    expect(toastCopy.admin.saved.en).toBe("Changes saved");
    expect(toastCopy.admin.saveFailed.en).toBe("Couldn't save. Check the details and try again.");
  });

  it("keeps toast timer paused across overlapping hover and focus until both clear", () => {
    const initial: ToastTimerHoldState = {
      hovered: false,
      focused: false,
      paused: false,
      startedAt: 1000,
      remainingMs: 4000,
    };

    // Hover then focus, then un-hover while still focused
    const h1 = applyToastHoldTransition(initial, { hovered: true }, 2000);
    expect(h1.action).toBe("pause");
    expect(h1.nextState.remainingMs).toBe(3000);

    const f1 = applyToastHoldTransition(h1.nextState, { focused: true }, 2500);
    expect(f1.action).toBe("none");
    expect(f1.nextState.paused).toBe(true);

    const leaveStillFocused = applyToastHoldTransition(f1.nextState, { hovered: false }, 7000);
    expect(leaveStillFocused.action).toBe("none");
    expect(leaveStillFocused.nextState.paused).toBe(true);
    expect(leaveStillFocused.nextState.focused).toBe(true);

    const blurCleared = applyToastHoldTransition(leaveStillFocused.nextState, { focused: false }, 8000);
    expect(blurCleared.action).toBe("resume");
    expect(blurCleared.nextState.paused).toBe(false);
    expect(blurCleared.nextState.remainingMs).toBe(3000);

    // Reverse order: focus then hover, then blur while still hovered
    const f2 = applyToastHoldTransition(initial, { focused: true }, 2200);
    expect(f2.action).toBe("pause");
    const h2 = applyToastHoldTransition(f2.nextState, { hovered: true }, 2400);
    expect(h2.action).toBe("none");

    const blurStillHovered = applyToastHoldTransition(h2.nextState, { focused: false }, 7500);
    expect(blurStillHovered.action).toBe("none");
    expect(blurStillHovered.nextState.paused).toBe(true);
    expect(blurStillHovered.nextState.hovered).toBe(true);

    const leaveCleared = applyToastHoldTransition(blurStillHovered.nextState, { hovered: false }, 8500);
    expect(leaveCleared.action).toBe("resume");
    expect(leaveCleared.nextState.paused).toBe(false);
  });
});

describe("Product detail helpers and demoMode badge precedence", () => {
  it("deduplicates valid gallery images and strips unsafe URLs", () => {
    const images = collectProductImages(
      makeProduct({
        imageUrl: "https://example.com/a.jpg",
        imageUrls: [
          "https://example.com/a.jpg",
          "javascript:alert(1)",
          "/img/test-catalog/mulki-kunafa.jpg",
          "https://example.com/b.jpg",
        ],
      }),
    );
    expect(images).toEqual([
      "https://example.com/a.jpg",
      "/img/test-catalog/mulki-kunafa.jpg",
      "https://example.com/b.jpg",
    ]);
  });

  it("hides discount % and uses neutral stock badge when demoMode !== false", () => {
    const product = makeProduct({ stock: 2, pricePiasters: 15000, compareAtPiasters: 20000 });

    const whenTrue = resolveProductBadges(product, { demoMode: true }, "ar");
    expect(whenTrue.discountLabel).toBeNull();
    expect(whenTrue.stockTone).toBe("neutral");
    expect(whenTrue.stockLabel).toContain("المتبقي:");

    const whenNullSettings = resolveProductBadges(product, null, "en");
    expect(whenNullSettings.discountLabel).toBeNull();
    expect(whenNullSettings.stockTone).toBe("neutral");
    expect(whenNullSettings.stockLabel).toBe("2 in stock");

    const whenZero = resolveProductBadges(makeProduct({ stock: 0 }), { demoMode: true }, "ar");
    expect(whenZero.stockTone).toBe("soldout");
    expect(whenZero.stockLabel).toBe("خلص من المخزون");
  });

  it("shows discount % and low-stock urgency ONLY when demoMode === false", () => {
    const lowStock = resolveProductBadges(
      makeProduct({ stock: 2, pricePiasters: 15000, compareAtPiasters: 20000 }),
      { demoMode: false },
      "en",
    );
    expect(lowStock.discountPercent).toBe(25);
    expect(lowStock.discountLabel).toBe("25% off");
    expect(lowStock.stockTone).toBe("warning");
    expect(lowStock.stockLabel).toBe("Only 2 left");

    const plentyStock = resolveProductBadges(
      makeProduct({ stock: 10, pricePiasters: 15000, compareAtPiasters: 20000 }),
      { demoMode: false },
      "ar",
    );
    expect(plentyStock.discountLabel).toBe("خصم ٢٥%");
    expect(plentyStock.stockTone).toBe("success");
    expect(plentyStock.stockLabel).toBe("متوفر");
  });

  it("uses Pickup & payment unless delivery is configured AND demoMode === false", () => {
    const demoDelivery = resolveProductFulfillmentSection("en", "ready", {
      orderingOpen: true,
      pickupEnabled: true,
      deliveryFeePiasters: 2500,
      deliveryCityAr: "ملوي",
      deliveryCityEn: "Mallawi",
      demoMode: true,
    });
    expect(demoDelivery.heading).toBe("Pickup & payment");
    expect(demoDelivery.paymentLabel).toBe("Pay in cash at store pickup");
    expect(demoDelivery.deliveryLabel).toBeNull();
    expect(demoDelivery.phoneHref).toBe("tel:+201039033094");

    const livePickupOnly = resolveProductFulfillmentSection("en", "ready", {
      orderingOpen: true,
      pickupEnabled: true,
      deliveryFeePiasters: null,
      deliveryCityAr: "ملوي",
      deliveryCityEn: "Mallawi",
      demoMode: false,
    });
    expect(livePickupOnly.heading).toBe("Pickup & payment");
    expect(livePickupOnly.paymentLabel).toBe("Pay in cash at store pickup");
    expect(livePickupOnly.deliveryLabel).toBeNull();

    const liveDelivery = resolveProductFulfillmentSection("en", "ready", {
      orderingOpen: true,
      pickupEnabled: true,
      deliveryFeePiasters: 2500,
      deliveryCityAr: "ملوي",
      deliveryCityEn: "Mallawi",
      demoMode: false,
    });
    expect(liveDelivery.heading).toBe("Pickup, delivery & payment");
    expect(liveDelivery.deliveryLabel).toContain("Mallawi");

    const closedStore = resolveProductFulfillmentSection("en", "ready", {
      orderingOpen: false,
      pickupEnabled: true,
      deliveryFeePiasters: 2500,
      deliveryCityAr: "ملوي",
      deliveryCityEn: "Mallawi",
      demoMode: true,
    });
    expect(closedStore.heading).toBe("Ordering & enquiries");
    expect(closedStore.paymentLabel).toBeNull();
    expect(closedStore.deliveryLabel).toBeNull();

    const closedStoreAr = resolveProductFulfillmentSection("ar", "ready", {
      orderingOpen: false,
      pickupEnabled: false,
      deliveryFeePiasters: null,
      demoMode: false,
    });
    expect(closedStoreAr.heading).toBe("الطلب والاستفسار");
    expect(closedStoreAr.paymentLabel).toBeNull();
  });

  it("selects up to 4 active same-category non-mock related products", () => {
    const current = makeProduct({ id: "main", categoryId: "cat-1" });
    const catalog: Product[] = [
      current,
      makeProduct({ id: "rel-1", categoryId: "cat-1" }),
      makeProduct({ id: "rel-2", categoryId: "cat-1" }),
      makeProduct({ id: "rel-mock", categoryId: "cat-1", tags: ["mock-only"] }),
      makeProduct({ id: "rel-inactive", categoryId: "cat-1", active: false }),
      makeProduct({ id: "rel-other-cat", categoryId: "cat-2" }),
      makeProduct({ id: "rel-3", categoryId: "cat-1" }),
      makeProduct({ id: "rel-4", categoryId: "cat-1" }),
      makeProduct({ id: "rel-5", categoryId: "cat-1" }),
    ];

    const related = selectRelatedProducts(catalog, current, 4);
    expect(related.map((p) => p.id)).toEqual(["rel-1", "rel-2", "rel-3", "rel-4"]);
  });
});
