import { CHOCOLANA_STORE_CONTACT } from "@/lib/site-links";
import {
  formatMoney,
  isMockOnlyProduct,
  isSafeImageUrl,
  type Lang,
} from "@/lib/store-client-state";
import {
  resolveFulfillmentCopy,
  type FulfillmentCopyStatus,
  type StoreFulfillmentSettings,
} from "@/lib/store-fulfillment";
import { formatCountForLang } from "@/lib/format";
import type { Product } from "@/lib/types";

export type StockBadgeTone = "success" | "warning" | "soldout" | "neutral";

export type ProductBadgesViewModel = {
  stockLabel: string;
  stockTone: StockBadgeTone;
  discountPercent: number | null;
  discountLabel: string | null;
};

/**
 * Deduplicates safe primary and gallery image URLs for a product while preserving order.
 */
export function collectProductImages(
  product: Pick<Product, "imageUrl" | "imageUrls"> | null | undefined,
): string[] {
  if (!product) return [];
  const candidates = [product.imageUrl, ...(Array.isArray(product.imageUrls) ? product.imageUrls : [])];
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const candidate of candidates) {
    if (isSafeImageUrl(candidate) && !seen.has(candidate)) {
      seen.add(candidate);
      valid.push(candidate);
    }
  }
  return valid;
}

/**
 * Computes PDP stock and discount badges.
 * Strict demoMode rule (#662/#663): hide discount percentage and urgency wording
 * whenever demoMode !== false.
 */
export function resolveProductBadges(
  product: Pick<Product, "stock" | "pricePiasters" | "compareAtPiasters">,
  settings: Pick<StoreFulfillmentSettings, "demoMode"> | null | undefined,
  lang: Lang,
): ProductBadgesViewModel {
  const isLiveMode = settings?.demoMode === false;
  const stockCount = Math.max(0, Math.floor(product.stock));

  let discountPercent: number | null = null;
  let discountLabel: string | null = null;
  if (
    isLiveMode &&
    product.compareAtPiasters &&
    product.compareAtPiasters > product.pricePiasters
  ) {
    const pct = Math.round(
      ((product.compareAtPiasters - product.pricePiasters) / product.compareAtPiasters) * 100,
    );
    if (pct > 0) {
      discountPercent = pct;
      discountLabel =
        lang === "ar"
          ? `خصم ${formatCountForLang(pct, "ar")}%`
          : `${formatCountForLang(pct, "en")}% off`;
    }
  }

  if (stockCount <= 0) {
    return {
      stockLabel: lang === "ar" ? "خلص من المخزون" : "Out of stock",
      stockTone: "soldout",
      discountPercent,
      discountLabel,
    };
  }

  if (!isLiveMode) {
    return {
      stockLabel:
        lang === "ar"
          ? `المتبقي: ${formatCountForLang(stockCount, "ar")}`
          : `${formatCountForLang(stockCount, "en")} in stock`,
      stockTone: "neutral",
      discountPercent: null,
      discountLabel: null,
    };
  }

  if (stockCount <= 3) {
    return {
      stockLabel:
        lang === "ar"
          ? `فاضل ${formatCountForLang(stockCount, "ar")} بس`
          : `Only ${formatCountForLang(stockCount, "en")} left`,
      stockTone: "warning",
      discountPercent,
      discountLabel,
    };
  }

  return {
    stockLabel: lang === "ar" ? "متوفر" : "In stock",
    stockTone: "success",
    discountPercent,
    discountLabel,
  };
}

export type ProductFulfillmentSection = {
  heading: string;
  fulfillmentNote: string;
  pickupAddress: string;
  phoneDisplay: string;
  phoneHref: string;
  paymentLabel: string;
  deliveryLabel: string | null;
};

/**
 * Resolves the PDP fulfillment & payment section copy (#662/#663/#664).
 * Uses neutral "Pickup & payment" unless delivery is active AND demoMode === false.
 */
export function resolveProductFulfillmentSection(
  lang: Lang,
  status: FulfillmentCopyStatus,
  settings: StoreFulfillmentSettings | null | undefined,
): ProductFulfillmentSection {
  const isLiveMode = settings?.demoMode === false;
  const deliveryFee =
    settings?.deliveryFeePiasters !== null && settings?.deliveryFeePiasters !== undefined
      ? settings.deliveryFeePiasters
      : null;
  const showDeliveryDetails = Boolean(isLiveMode && deliveryFee !== null);
  const resolved = resolveFulfillmentCopy(lang, status, settings);

  const city =
    lang === "ar"
      ? settings?.deliveryCityAr || "ملوي"
      : settings?.deliveryCityEn || "Mallawi";

  const deliveryLabel = showDeliveryDetails && deliveryFee !== null
    ? deliveryFee === 0
      ? lang === "ar"
        ? `توصيل مجاني داخل ${city}`
        : `Free delivery in ${city}`
      : lang === "ar"
        ? `توصيل داخل ${city}: ${formatMoney("ar", deliveryFee)}`
        : `Delivery in ${city}: ${formatMoney("en", deliveryFee)}`
    : null;

  const paymentLabel = showDeliveryDetails
    ? lang === "ar"
      ? "الدفع عند الاستلام (كاش في الفرع أو عند التوصيل)"
      : "Pay in cash at store pickup or on delivery"
    : lang === "ar"
      ? "الدفع عند الاستلام"
      : "Pay in cash at store pickup";

  return {
    heading: showDeliveryDetails
      ? lang === "ar"
        ? "الاستلام والتوصيل والدفع"
        : "Pickup, delivery & payment"
      : lang === "ar"
        ? "الاستلام والدفع"
        : "Pickup & payment",
    fulfillmentNote: resolved.faqFulfillmentAnswer,
    pickupAddress: lang === "ar" ? CHOCOLANA_STORE_CONTACT.addressAr : CHOCOLANA_STORE_CONTACT.addressEn,
    phoneDisplay: CHOCOLANA_STORE_CONTACT.phoneDisplay,
    phoneHref: CHOCOLANA_STORE_CONTACT.telHref,
    paymentLabel,
    deliveryLabel,
  };
}

/**
 * Selects up to `limit` related active non-mock products from the same category.
 */
export function selectRelatedProducts(
  catalogProducts: Product[],
  currentProduct: Pick<Product, "id" | "categoryId"> | null | undefined,
  limit = 4,
): Product[] {
  if (!currentProduct) return [];
  return catalogProducts
    .filter(
      (item) =>
        item.active &&
        item.id !== currentProduct.id &&
        item.categoryId === currentProduct.categoryId &&
        !isMockOnlyProduct(item),
    )
    .slice(0, limit);
}
