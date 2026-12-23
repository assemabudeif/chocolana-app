import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import SiteFooter from "@/components/shared/SiteFooter";
import { formatCountForLang } from "@/lib/format";
import { CHOCOLANA_OFFICIAL_FACEBOOK_URL } from "@/lib/site-links";
import { resolveAccountFulfillmentCopy, resolveFulfillmentCopy } from "@/lib/store-fulfillment";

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
      expect(en.heroText).not.toContain("delivery");
      expect(en.heroText).not.toContain("collect");
      expect(ar.footerSummary).not.toContain("استلام من المحل");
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
    expect(ar.perks.map((p) => p.key)).toEqual(["pickup", "cod", "city"]);
    expect(ar.footerBadge).toBe("استلام من المحل • الدفع عند الاستلام");

    expect(en.heroText).toContain("store pickup");
    expect(en.heroText).not.toContain("delivery");
    expect(en.footerBadge).toBe("Store pickup • Cash on delivery");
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
    expect(ar.perks.map((p) => p.key)).toEqual(["delivery", "pickup", "cod"]);
    expect(en.perks.map((p) => p.key)).toEqual(["delivery", "pickup", "cod"]);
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
    expect(ar.perks.some((p) => p.key === "delivery" || p.key === "pickup")).toBe(false);
    expect(en.heroText).toContain("Ordering is currently closed");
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
    expect(htmlEn).toContain('aria-current="page"');
    expect(htmlEn).toContain("Browse &amp; order");
  });
});
