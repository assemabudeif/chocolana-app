import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
import StoreInfo from "@/components/storefront/StoreInfo";
import { formatCountForLang } from "@/lib/format";
import { CHOCOLANA_OFFICIAL_FACEBOOK_URL, CHOCOLANA_STORE_CONTACT } from "@/lib/site-links";
import {
  matchesCatalogSearch,
  organizationGraph,
  resolveProductMetaDescription,
  resolveStorefrontProductDescription,
} from "@/lib/site-seo";
import {
  applyCartDelta,
  cleanStorefrontText,
  clearStoredOrderAttempt,
  filterAndSortCatalogProducts,
  formatLocalizedDocumentTitle,
  getMaxAddableQty,
  isMockOnlyProduct,
  isSafeImageUrl,
  localizeOrderStatus,
  ORDER_ATTEMPT_STORAGE_KEY,
  readStoredOrderAttempt,
  writeStoredOrderAttempt,
} from "@/lib/store-client-state";
import type { Product } from "@/lib/types";
import {
  resolveAccountFulfillmentCopy,
  resolveCatalogInquiryState,
  resolveFulfillmentCopy,
} from "@/lib/store-fulfillment";

// Vitest's default esbuild transform uses classic JSX runtime while Next.js uses automatic.
globalThis.React = React;

describe("formatCountForLang", () => {
  it("formats Arabic numbers with Arabic-Indic digits and preserves ASCII in English", () => {
    expect(formatCountForLang(0, "ar")).toBe("٠");
    expect(formatCountForLang(14, "ar")).toBe("١٤");
    expect(formatCountForLang(0, "en")).toBe("0");
    expect(formatCountForLang(14, "en")).toBe("14");
  });
});

describe("resolveFulfillmentCopy", () => {
  it("uses neutral copy while loading or errored without promising delivery or pickup", () => {
    for (const status of ["loading", "error"] as const) {
      const ar = resolveFulfillmentCopy("ar", status, null);
      const en = resolveFulfillmentCopy("en", status, null);
      expect(ar.heroText).not.toContain("توصيل");
      expect(ar.heroText).not.toContain("استلمه");
      expect(ar.faqFulfillmentAnswer).toBe(
        "خيارات الطلب والاستلام بتظهر هنا حسب حالة المتجر الحالية.",
      );
      expect(ar.faqFulfillmentAnswer).not.toContain("أطلب إزاي");
      expect(en.heroText).not.toContain("delivery");
      expect(en.heroText).not.toContain("collect");
      expect(en.faqFulfillmentAnswer).toBe(
        "Order and pickup options are shown here based on current store status.",
      );
      expect(ar.footerSummary).not.toContain("استلام من المحل");
      expect(ar.faqFulfillmentAnswer).not.toContain("ملوي");
    }
  });

  it("omits delivery promises when deliveryFeePiasters is null and pickup is enabled", () => {
    const settings = {
      orderingOpen: true,
      deliveryFeePiasters: null,
      deliveryCityAr: "ملوي",
      deliveryCityEn: "Mallawi",
      pickupEnabled: true,
    };
    const ar = resolveFulfillmentCopy("ar", "ready", settings);
    const en = resolveFulfillmentCopy("en", "ready", settings);

    expect(ar.heroText).toContain("للاستلام من المحل");
    expect(ar.heroText).not.toContain("توصيل");
    expect(ar.faqFulfillmentAnswer).toContain("من المحل مع الدفع عند الاستلام");
    expect(ar.faqFulfillmentAnswer).not.toContain("توصيل داخل");
    expect(ar.perks.map((p) => p.key)).toEqual(["pickup", "cod", "city"]);
    expect(ar.footerBadge).toBe("استلام من المحل • الدفع عند الاستلام");

    expect(en.heroText).toContain("store pickup");
    expect(en.heroText).not.toContain("delivery");
    expect(en.faqFulfillmentAnswer).toContain("Cash on pickup".toLowerCase());
    expect(en.footerBadge).toBe("Store pickup • Cash on pickup");
    expect(en.perks.map((p) => p.label)).toContain("Cash on pickup");
  });

  it("surfaces delivery copy automatically once deliveryFeePiasters is configured", () => {
    const settings = {
      orderingOpen: true,
      deliveryFeePiasters: 1500,
      deliveryCityAr: "ملوي",
      deliveryCityEn: "Mallawi",
      pickupEnabled: true,
    };
    const ar = resolveFulfillmentCopy("ar", "ready", settings);
    const en = resolveFulfillmentCopy("en", "ready", settings);

    expect(ar.heroText).toContain("داخل ملوي أو استلمه من المحل");
    expect(ar.faqFulfillmentAnswer).toContain("التوصيل داخل ملوي أو الاستلام من المحل");
    expect(ar.perks.map((p) => p.key)).toEqual(["delivery", "pickup", "cod"]);
    expect(en.perks.map((p) => p.key)).toEqual(["delivery", "pickup", "cod"]);
    expect(en.faqFulfillmentAnswer).toContain("Both delivery in Mallawi and store pickup");
  });

  it("marks ordering closed when orderingOpen is false even if flags were true", () => {
    const settings = {
      orderingOpen: false,
      deliveryFeePiasters: 1500,
      deliveryCityAr: "ملوي",
      deliveryCityEn: "Mallawi",
      pickupEnabled: true,
    };
    const ar = resolveFulfillmentCopy("ar", "ready", settings);
    const en = resolveFulfillmentCopy("en", "ready", settings);

    expect(ar.heroText).toContain("الطلبات مغلقة");
    expect(ar.faqFulfillmentAnswer).toContain("الطلبات أونلاين مغلقة حاليًا");
    expect(ar.perks.some((p) => p.key === "delivery" || p.key === "pickup")).toBe(false);
    expect(en.heroText).toContain("Ordering is currently closed");
    expect(en.faqFulfillmentAnswer).toContain("Online ordering is currently closed");
  });

  it("derives account guest and address copy strictly from delivery availability", () => {
    const pickupOnly = {
      orderingOpen: true,
      deliveryFeePiasters: null,
      deliveryCityAr: "ملوي",
      deliveryCityEn: "Mallawi",
      pickupEnabled: true,
    };
    const acctAr = resolveAccountFulfillmentCopy("ar", "ready", pickupOnly);
    const acctEn = resolveAccountFulfillmentCopy("en", "ready", pickupOnly);
    expect(acctAr.guestAddressBullet).not.toContain("التوصيل");
    expect(acctAr.addressesLimitNote).not.toContain("التوصيل");
    expect(acctAr.addressesEmptyBody).not.toContain("التوصيل");
    expect(acctEn.guestAddressBullet).not.toContain("delivery");
    expect(acctEn.addressesLimitNote).not.toContain("delivery");

    const withDelivery = { ...pickupOnly, deliveryFeePiasters: 1500 };
    expect(resolveAccountFulfillmentCopy("ar", "ready", withDelivery).guestAddressBullet).toContain("التوصيل");
    expect(resolveAccountFulfillmentCopy("en", "ready", withDelivery).guestAddressBullet).toContain("delivery");
  });
});

describe("SiteFooter", () => {
  it("renders official Facebook link, real navigation, settings-aware copy, Arabic cart count, and zero /admin links", () => {
    const htmlAr = renderToStaticMarkup(
      createElement(SiteFooter, {
        lang: "ar",
        currentRoute: "storefront",
        cartCount: 3,
        settingsStatus: "ready",
        settings: {
          orderingOpen: true,
          deliveryFeePiasters: null,
          deliveryCityAr: "ملوي",
          deliveryCityEn: "Mallawi",
          pickupEnabled: true,
        },
        onOpenCart: () => {},
        onToggleLanguage: () => {},
      }),
    );

    expect(htmlAr).not.toContain("/admin");
    expect(htmlAr).not.toContain("توصيل داخل ملوي");
    expect(htmlAr).toContain("استلام من المحل • الدفع عند الاستلام");
    expect(htmlAr).toContain("تابع شيكولانا على فيسبوك");
    expect(htmlAr).not.toContain("الوحيدة المؤكدة");
    expect(htmlAr).toContain(CHOCOLANA_OFFICIAL_FACEBOOK_URL);
    expect(htmlAr).toContain(CHOCOLANA_STORE_CONTACT.addressAr);
    expect(htmlAr).toContain(CHOCOLANA_STORE_CONTACT.telHref);
    expect(htmlAr).toContain(CHOCOLANA_STORE_CONTACT.phoneDisplay);
    expect(htmlAr).toContain('href="/"');
    expect(htmlAr).toContain('href="/#catalog"');
    expect(htmlAr).toContain('href="/#delivery"');
    expect(htmlAr).toContain('href="/account"');
    expect(htmlAr).toContain('rel="noopener noreferrer"');
    expect(htmlAr).toContain("٣");

    const htmlEn = renderToStaticMarkup(
      createElement(SiteFooter, {
        lang: "en",
        currentRoute: "account",
        settingsStatus: "loading",
        onToggleLanguage: () => {},
      }),
    );

    expect(htmlEn).not.toContain("/admin");
    expect(htmlEn).toContain("Follow Chocolana on Facebook");
    expect(htmlEn).toContain(CHOCOLANA_OFFICIAL_FACEBOOK_URL);
    expect(htmlEn).toContain(CHOCOLANA_STORE_CONTACT.addressEn);
    expect(htmlEn).toContain(CHOCOLANA_STORE_CONTACT.telHref);
    expect(htmlEn).toContain(CHOCOLANA_STORE_CONTACT.phoneDisplay);
    expect(htmlEn).toContain('aria-current="page"');
    expect(htmlEn).not.toContain("Browse &amp; order");

    const closedFooterWithWa = renderToStaticMarkup(
      createElement(SiteFooter, {
        lang: "ar",
        currentRoute: "storefront",
        settingsStatus: "ready",
        settings: {
          orderingOpen: false,
          deliveryFeePiasters: null,
          pickupEnabled: true,
          demoMode: true,
          whatsappPhone: "201039033094",
        },
      }),
    );
    expect(closedFooterWithWa).not.toContain("اطلب الآن");
    expect(closedFooterWithWa).toContain("اسأل عن التوفر عبر واتساب");
    expect(closedFooterWithWa).toContain("https://wa.me/201039033094");

    const closedNoPhoneEn = renderToStaticMarkup(
      createElement(SiteFooter, {
        lang: "en",
        currentRoute: "account",
        settingsStatus: "ready",
        settings: {
          orderingOpen: false,
          deliveryFeePiasters: null,
          pickupEnabled: false,
          demoMode: true,
          whatsappPhone: null,
        },
      }),
    );
    expect(closedNoPhoneEn).not.toContain("Browse &amp; order");
    expect(closedNoPhoneEn).not.toContain("wa.me/");

    const liveFooterEn = renderToStaticMarkup(
      createElement(SiteFooter, {
        lang: "en",
        currentRoute: "account",
        settingsStatus: "ready",
        settings: {
          orderingOpen: true,
          deliveryFeePiasters: null,
          pickupEnabled: true,
          demoMode: false,
          whatsappPhone: "201039033094",
        },
      }),
    );
    expect(liveFooterEn).toContain("Browse &amp; order");

    const faqAr = renderToStaticMarkup(
      createElement(StoreInfo, {
        lang: "ar",
        status: "ready",
        settings: {
          orderingOpen: false,
          deliveryFeePiasters: null,
          pickupEnabled: true,
          demoMode: true,
          whatsappPhone: "201039033094",
        },
      }),
    );
    const faqEn = renderToStaticMarkup(
      createElement(StoreInfo, {
        lang: "en",
        status: "ready",
        settings: {
          orderingOpen: false,
          deliveryFeePiasters: null,
          pickupEnabled: true,
          demoMode: true,
          whatsappPhone: "201039033094",
        },
      }),
    );
    expect(faqAr).toContain(CHOCOLANA_STORE_CONTACT.addressAr);
    expect(faqAr).toContain(CHOCOLANA_STORE_CONTACT.telHref);
    expect(faqAr).toContain("ليه شيكولانا؟");
    expect(faqAr).toContain("التواصل والزيارة");
    expect(faqAr).toContain("للاستفسار عن التوفر");
    expect(faqAr).toContain("تواصل عبر واتساب");
    expect(faqAr).not.toContain("حالة الطلبات");
    expect(faqAr).not.toContain("متجر معروف");
    expect(faqAr).not.toContain("تجريبي");
    expect(faqEn).toContain(CHOCOLANA_STORE_CONTACT.addressEn);
    expect(faqEn).toContain(CHOCOLANA_STORE_CONTACT.telHref);
    expect(faqEn).toContain("Why Chocolana?");
    expect(faqEn).toContain("Visit &amp; Contact");
    expect(faqEn).toContain("Availability enquiries");
    expect(faqEn).toContain("Message us on WhatsApp");
    expect(faqEn).not.toContain("Order status");
    expect(faqEn).not.toContain("live catalog");
    expect(faqEn).not.toContain("verified store");
    expect(faqEn).not.toContain("Demo");

    const faqNoWaAr = renderToStaticMarkup(
      createElement(StoreInfo, {
        lang: "ar",
        status: "ready",
        settings: { orderingOpen: false, deliveryFeePiasters: null, pickupEnabled: false, demoMode: true, whatsappPhone: null },
      }),
    );
    expect(faqNoWaAr).toContain('href="tel:+201039033094">اتصل بالمتجر مباشرة</a>');

    const graph = organizationGraph()["@graph"];
    expect(graph.map((node) => node["@type"])).toEqual(["Organization", "WebSite", "LocalBusiness"]);
    const biz = graph[2] as Record<string, unknown>;
    expect(biz.telephone).toBe("+201039033094");
    expect(biz.address).toEqual({
      "@type": "PostalAddress",
      streetAddress: CHOCOLANA_STORE_CONTACT.addressAr,
      addressLocality: "Mallawi",
      addressRegion: "Minya",
      addressCountry: "EG",
    });
    expect("geo" in biz).toBe(false);
    expect("openingHours" in biz).toBe(false);
  });
});

describe("SiteHeader", () => {
  it("renders official uncropped logo, real links, Arabic cart count, and zero /admin links", () => {
    const htmlAr = renderToStaticMarkup(
      createElement(SiteHeader, {
        lang: "ar",
        currentRoute: "storefront",
        cartCount: 3,
        settingsStatus: "ready",
        settings: {
          orderingOpen: true,
          deliveryFeePiasters: null,
          deliveryCityAr: "ملوي",
          deliveryCityEn: "Mallawi",
          pickupEnabled: true,
        },
        onOpenCart: () => {},
        onToggleLanguage: () => {},
      }),
    );

    expect(htmlAr).toContain("/img/logo-official.webp");
    expect(htmlAr).not.toContain("/img/logo.jpg");
    expect(htmlAr).not.toContain("/admin");
    expect(htmlAr).toContain('href="/"');
    expect(htmlAr).toContain('href="/shop"');
    expect(htmlAr).toContain('href="/favorites"');
    expect(htmlAr).toContain('href="/orders"');
    expect(htmlAr).toContain('href="/about"');
    expect(htmlAr).toContain('href="/contact"');
    expect(htmlAr).toContain('href="/faq"');
    expect(htmlAr).toContain('href="/account"');
    expect(htmlAr).toContain("English");
    expect(htmlAr).toContain("السلة");
    expect(htmlAr).toContain("٣");

    const htmlEn = renderToStaticMarkup(
      createElement(SiteHeader, {
        lang: "en",
        currentRoute: "account",
        settingsStatus: "loading",
        onToggleLanguage: () => {},
      }),
    );

    expect(htmlEn).toContain("/img/logo-official.webp");
    expect(htmlEn).not.toContain("/admin");
    expect(htmlEn).toContain('aria-current="page"');
    expect(htmlEn).toContain("العربية");
    expect(htmlEn).toContain("Shop");
    expect(htmlEn).toContain("/favorites");
    expect(htmlEn).toContain("/orders");
    expect(htmlEn).toContain('href="/cart"');
  });
});

describe("store-client-state helpers", () => {
  it("clamps cart deltas by product stock, mock-only guard, 10-per-item, and 30-total bounds", () => {
    const prodA = { id: "a", stock: 25 };
    const prodB = { id: "b", stock: 25 };
    expect(applyCartDelta({ a: 10 }, prodA, 1)).toEqual({ a: 10 });
    expect(applyCartDelta({ a: 10, b: 10, c: 10 }, prodB, 1)).toEqual({ a: 10, b: 10, c: 10 });
    expect(applyCartDelta({ a: 1 }, prodA, -1)).toEqual({});
    expect(applyCartDelta({ m: 1 }, { id: "m", stock: 10, tags: ["mock-only"] }, 1)).toEqual({});
    expect(applyCartDelta({}, { id: "m", stock: 10, tags: ["mock"] }, 1)).toEqual({});
  });

  it("localizes order statuses in Arabic and English and flags mock-only products", () => {
    expect(localizeOrderStatus("ar", "pending")).toBe("مستني التأكيد");
    expect(localizeOrderStatus("en", "out_for_delivery")).toBe("Out for delivery");
    expect(localizeOrderStatus("ar", "delivered", "pickup")).toBe("تم الاستلام");
    expect(localizeOrderStatus("en", "delivered", "pickup")).toBe("Picked up");
    expect(localizeOrderStatus("ar", "unknown_status")).toBe("جارٍ تحديث الحالة");
    expect(isMockOnlyProduct({ tags: ["mock-only"] })).toBe(true);
    expect(isMockOnlyProduct({ tags: ["demo"] })).toBe(false);
  });

  it("scopes stored checkout attempts strictly to guest vs account namespace", () => {
    const store: Record<string, string> = {};
    const orig = (globalThis as { sessionStorage?: Storage }).sessionStorage;
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => {
          store[k] = v;
        },
        removeItem: (k: string) => {
          delete store[k];
        },
      },
    });
    try {
      writeStoredOrderAttempt({ fingerprint: "fp1", id: "id1", receiptToken: "tok1" }, "guest");
      expect(readStoredOrderAttempt("guest")?.id).toBe("id1");
      expect(readStoredOrderAttempt("uid:userA")).toBeNull();
      writeStoredOrderAttempt({ fingerprint: "fp2", id: "id2", receiptToken: "tok2" }, "uid:userA");
      expect(readStoredOrderAttempt("uid:userA")?.id).toBe("id2");
      expect(readStoredOrderAttempt("uid:userB")).toBeNull();
      expect(readStoredOrderAttempt("guest")?.id).toBe("id1");
      clearStoredOrderAttempt("uid:userA");
      clearStoredOrderAttempt("guest");
      expect(store[ORDER_ATTEMPT_STORAGE_KEY]).toBeUndefined();
    } finally {
      Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: orig });
    }
  });

  it("filters by AR/EN name, description, SKU, tags and applies neutral/price sorting", () => {
    const sampleProducts: Product[] = [
      {
        id: "p1",
        sku: "CH-100",
        slug: "p1",
        nameAr: "شوكولاتة بندق",
        nameEn: "Hazelnut Chocolate",
        descriptionAr: "مذاق بندق محمص غني",
        descriptionEn: "Rich roasted hazelnut ganache",
        categoryId: "cat-1",
        pricePiasters: 35000,
        compareAtPiasters: null,
        stock: 8,
        imageUrl: "/img/test-catalog/a.jpg",
        imageUrls: [],
        tags: ["vip-gift"],
        active: true,
      },
      {
        id: "p2",
        sku: "CH-200",
        slug: "p2",
        nameAr: "ترافل دارك",
        nameEn: "Dark Truffle",
        descriptionAr: "كاكاو داكن فاخر",
        descriptionEn: "Luxury cocoa butter treat",
        categoryId: "cat-1",
        pricePiasters: 15000,
        compareAtPiasters: null,
        stock: 4,
        imageUrl: "/img/test-catalog/b.jpg",
        imageUrls: [],
        tags: ["seasonal"],
        active: true,
      },
      {
        id: "p3",
        sku: "CF-300",
        slug: "p3",
        nameAr: "قهوة كوكا",
        nameEn: "Coca Coffee",
        descriptionAr: "بن تركي فاتح",
        descriptionEn: "Light roast coffee",
        categoryId: "cat-2",
        pricePiasters: 50000,
        compareAtPiasters: null,
        stock: 12,
        imageUrl: null,
        imageUrls: [],
        tags: ["coffee"],
        active: true,
      },
    ];

    expect(filterAndSortCatalogProducts(sampleProducts).map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(filterAndSortCatalogProducts(sampleProducts, { sort: "price-asc" }).map((p) => p.id)).toEqual(["p2", "p1", "p3"]);
    expect(filterAndSortCatalogProducts(sampleProducts, { sort: "price-desc" }).map((p) => p.id)).toEqual(["p3", "p1", "p2"]);
    expect(filterAndSortCatalogProducts(sampleProducts, { categoryId: "cat-1", search: "بندق محمص" }).map((p) => p.id)).toEqual(["p1"]);
    expect(filterAndSortCatalogProducts(sampleProducts, { search: "luxury cocoa" }).map((p) => p.id)).toEqual(["p2"]);
    expect(filterAndSortCatalogProducts(sampleProducts, { search: "cf-300" }).map((p) => p.id)).toEqual(["p3"]);
    expect(filterAndSortCatalogProducts(sampleProducts, { search: "vip-gift" }).map((p) => p.id)).toEqual(["p1"]);
  });

  it("computes remaining addable quantity across stock, 10-per-item, 30-total, and mock-only limits", () => {
    expect(getMaxAddableQty({}, { id: "a", stock: 6 })).toBe(6);
    expect(getMaxAddableQty({ a: 4 }, { id: "a", stock: 25 })).toBe(6);
    expect(getMaxAddableQty({ b: 27 }, { id: "a", stock: 10 })).toBe(3);
    expect(getMaxAddableQty({ b: 30 }, { id: "a", stock: 10 })).toBe(0);
    expect(getMaxAddableQty({}, { id: "m", stock: 10, tags: ["mock-only"] })).toBe(0);
    expect(applyCartDelta({ a: 2 }, { id: "a", stock: 8 }, 4)).toEqual({ a: 6 });
    expect(applyCartDelta({ a: 2 }, { id: "a", stock: 20 }, 15)).toEqual({ a: 10 });
  });

  it("validates safe image urls and builds localized AR/EN tab titles", () => {
    expect(isSafeImageUrl("/img/test-catalog/coca-coffee.jpg")).toBe(true);
    expect(isSafeImageUrl("https://example.com/p.jpg")).toBe(true);
    expect(isSafeImageUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeImageUrl(null)).toBe(false);

    expect(formatLocalizedDocumentTitle("storefront", "ar")).toContain("شيكولانا");
    expect(formatLocalizedDocumentTitle("storefront", "en")).toContain("Chocolana — Palace of Happiness");
    expect(formatLocalizedDocumentTitle("shop", "en")).toBe("Shop | Chocolana");
    expect(formatLocalizedDocumentTitle("cart", "en")).toBe("Shopping Cart | Chocolana");
    expect(formatLocalizedDocumentTitle("product", "en", "Dark Truffle")).toBe("Dark Truffle | Chocolana");

    expect(cleanStorefrontText("ديب ميلت اللوتس (تجريبي)")).toBe("ديب ميلت اللوتس");
    expect(cleanStorefrontText("Loacker Hazelnut (Demo)")).toBe("Loacker Hazelnut");
    expect(cleanStorefrontText("منتج عرض تجريبي بوسم تجريبي على السعر.")).toBe("");
    expect(cleanStorefrontText("ويفر مقرمش — منتج للعرض التجريبي.")).toBe("ويفر مقرمش");
  });

  it("hides demo product descriptions from storefront display, search, and product metadata (#771/#772)", () => {
    const liveFixtureCopy = {
      id: "seed-test-1",
      sku: "ST-01",
      nameAr: "تشكيلة شوكولاتة فاخرة",
      nameEn: "Luxury Chocolate Box",
      descriptionAr: "شوكولاتة مختارة — السعر للتجربة فقط وليس السعر الحقيقي.",
      descriptionEn: "Selected chocolates — Test price only; actual price and availability are unconfirmed.",
      tags: ["demo"],
    };

    expect(resolveStorefrontProductDescription(liveFixtureCopy, "ar")).toBe("");
    expect(resolveStorefrontProductDescription(liveFixtureCopy, "en")).toBe("");
    expect(resolveProductMetaDescription(liveFixtureCopy)).toBe("من تشكيلة شيكولانا في ملوي.");
    expect(resolveProductMetaDescription(liveFixtureCopy, "ar")).toBe("من تشكيلة شيكولانا في ملوي.");
    expect(resolveProductMetaDescription(liveFixtureCopy, "en")).toBe("From the Chocolana selection in Mallawi.");
    expect(resolveProductMetaDescription({ ...liveFixtureCopy, nameAr: "" })).toBe(
      "From the Chocolana selection in Mallawi.",
    );

    expect(matchesCatalogSearch(liveFixtureCopy, "السعر للتجربة")).toBe(false);
    expect(matchesCatalogSearch(liveFixtureCopy, "Test price only")).toBe(false);
    expect(matchesCatalogSearch(liveFixtureCopy, "unconfirmed")).toBe(false);
    expect(matchesCatalogSearch(liveFixtureCopy, "demo")).toBe(false);
    expect(matchesCatalogSearch(liveFixtureCopy, "فاخرة")).toBe(true);

    const liveProduct: Product = {
      id: "live-prod-1",
      sku: "LV-1",
      slug: "live-prod-1",
      nameAr: "بندق محمص",
      nameEn: "Roasted Hazelnut",
      descriptionAr: "شوكولاتة بالبندق المحمص.",
      descriptionEn: "Chocolate with roasted hazelnuts.",
      categoryId: "cat-1",
      pricePiasters: 9500,
      compareAtPiasters: null,
      stock: 5,
      imageUrl: null,
      imageUrls: [],
      tags: ["premium"],
      active: true,
    };
    expect(resolveStorefrontProductDescription(liveProduct, "ar")).toBe("شوكولاتة بالبندق المحمص.");
    expect(resolveStorefrontProductDescription(liveProduct, "en")).toBe("Chocolate with roasted hazelnuts.");
    expect(resolveProductMetaDescription(liveProduct)).toBe("شوكولاتة بالبندق المحمص.");
    expect(filterAndSortCatalogProducts([liveProduct, { ...liveProduct, ...liveFixtureCopy }], { search: "التجربة" })).toEqual([]);
  });
});

describe("resolveCatalogInquiryState", () => {
  it("hides unconfirmed prices and builds encoded WhatsApp inquiry links with exact Muse copy when ordering is closed or item is demo (#733/#735)", () => {
    const arClosed = resolveCatalogInquiryState({
      lang: "ar",
      status: "ready",
      settings: { orderingOpen: false, deliveryFeePiasters: null, pickupEnabled: true, whatsappPhone: "201039033094", demoMode: true },
      productName: "ديب ميلت اللوتس (تجريبي)",
      isDemoItem: true,
    });
    expect(arClosed.isInquiryOnly).toBe(true);
    expect(arClosed.hidePrice).toBe(true);
    expect(arClosed.priceNote).toBe("السعر والتوفر عند الاستفسار");
    expect(arClosed.buttonLabel).toBe("اسأل عن التوفر عبر واتساب");
    expect(arClosed.whatsappUrl).toBe(
      `https://wa.me/201039033094?text=${encodeURIComponent("أهلًا شيكولانا، حابب أستفسر عن توفر وسعر «ديب ميلت اللوتس». هل هو متاح حاليًا؟")}`,
    );

    const enClosed = resolveCatalogInquiryState({
      lang: "en",
      status: "ready",
      settings: { orderingOpen: false, deliveryFeePiasters: null, pickupEnabled: true, whatsappPhone: "201039033094", demoMode: true },
      productName: "Lotus Biscotti",
      isDemoItem: true,
    });
    expect(enClosed.priceNote).toBe("Price and availability on request");
    expect(enClosed.buttonLabel).toBe("Ask about availability on WhatsApp");
    expect(enClosed.whatsappUrl).toBe(
      `https://wa.me/201039033094?text=${encodeURIComponent("Hi Chocolana, I'd like to ask about the availability and current price of “Lotus Biscotti”. Is it currently available?")}`,
    );

    const noPhone = resolveCatalogInquiryState({
      lang: "ar",
      status: "ready",
      settings: { orderingOpen: false, deliveryFeePiasters: null, pickupEnabled: true, whatsappPhone: null, demoMode: true },
      productName: "ديب ميلت اللوتس",
      isDemoItem: true,
    });
    expect(noPhone.isInquiryOnly).toBe(true);
    expect(noPhone.whatsappUrl).toBeNull();

    const liveProduct = resolveCatalogInquiryState({
      lang: "ar",
      status: "ready",
      settings: { orderingOpen: true, deliveryFeePiasters: null, pickupEnabled: true, whatsappPhone: "201039033094", demoMode: false },
      productName: "ترافل دارك",
      isDemoItem: false,
    });
    expect(liveProduct.isInquiryOnly).toBe(false);
    expect(liveProduct.hidePrice).toBe(false);
    expect(liveProduct.whatsappUrl).toBeNull();

    // Inquiry mode depends strictly on orderingOpen (not item demo classification or demoMode, #780/#782)
    const demoWhenLive = resolveCatalogInquiryState({
      lang: "ar",
      status: "ready",
      settings: { orderingOpen: true, deliveryFeePiasters: null, pickupEnabled: true, whatsappPhone: "201039033094", demoMode: false },
      productName: "منتج عرض",
      isDemoItem: true,
    });
    expect(demoWhenLive.isInquiryOnly).toBe(false);
    expect(demoWhenLive.hidePrice).toBe(false);
    expect(demoWhenLive.whatsappUrl).toBeNull();

    const openWhileDemoFlagTrue = resolveCatalogInquiryState({
      lang: "en",
      status: "ready",
      settings: { orderingOpen: true, deliveryFeePiasters: null, pickupEnabled: true, whatsappPhone: "201039033094", demoMode: true },
      productName: "Lotus Biscotti",
      isDemoItem: true,
    });
    expect(openWhileDemoFlagTrue.isInquiryOnly).toBe(false);
    expect(openWhileDemoFlagTrue.hidePrice).toBe(false);
    expect(openWhileDemoFlagTrue.whatsappUrl).toBeNull();
  });
});
