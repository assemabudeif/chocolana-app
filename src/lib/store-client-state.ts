import { onAuthStateChanged, type User } from "firebase/auth";
import { clientAuth } from "@/lib/firebase-client";
import type { Product } from "@/lib/types";
import {
  DEFAULT_VARIANT_ID,
  findProductVariant,
  getDefaultDisplayVariant,
  getDisplayPricePiasters,
  makeCartKey,
} from "@/lib/variants";

export const CART_STORAGE_KEY = "chocolana-cart";
export const LANG_STORAGE_KEY = "chocolana-language";
export const LANG_UPDATED_EVENT = "chocolana-language-updated";
export const GUEST_FAVORITES_STORAGE_KEY = "chocolana-favorites-guest";
export const LEGACY_FAVORITES_STORAGE_KEY = "chocolana-favorites";
export const ORDER_ATTEMPT_STORAGE_KEY = "chocolana-order-attempt";
export const MAX_FAVORITES_LIMIT = 100;
export const MAX_PRODUCT_QTY = 10;
export const MAX_CART_QTY = 30;

export type Lang = "ar" | "en";
export type CatalogSort = "default" | "price-asc" | "price-desc";
export type TitleRoute =
  | "storefront"
  | "shop"
  | "category"
  | "product"
  | "cart"
  | "checkout"
  | "orders"
  | "favorites"
  | "account"
  | "about"
  | "contact"
  | "faq"
  | "admin";
export type CartMap = Record<string, number>;
export type OrderAttempt = {
  fingerprint: string;
  id: string;
  receiptToken: string;
  ownerNamespace?: string;
};

export function readStoredLang(): Lang {
  try {
    const raw = localStorage.getItem(LANG_STORAGE_KEY);
    if (raw === "ar" || raw === "en") return raw;
  } catch {}
  return "ar";
}

export function writeStoredLang(lang: Lang) {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {}
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(LANG_UPDATED_EVENT, { detail: lang }));
  }
}

export function readStoredCart(): CartMap {
  try {
    const parsed = JSON.parse(localStorage.getItem(CART_STORAGE_KEY) || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, n]) => Number.isInteger(n) && Number(n) > 0 && Number(n) <= 999),
    ) as CartMap;
  } catch {
    return {};
  }
}

export function writeStoredCart(cart: CartMap) {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    window.dispatchEvent(new CustomEvent("chocolana-cart-updated", { detail: cart }));
  } catch {}
}

/** Maximum additional units addable for a product/variant given stock, per-line cap (10), and cart cap (30). */
export function getMaxAddableQty(
  cart: CartMap,
  product: Pick<Product, "id" | "stock"> &
    Partial<Pick<Product, "sku" | "pricePiasters" | "compareAtPiasters" | "active" | "variants" | "tags">>,
  variantId?: string | null,
): number {
  if (isMockOnlyProduct(product)) return 0;
  const hasExplicitVariants = Array.isArray(product.variants) && product.variants.length > 0;
  const variant = variantId
    ? findProductVariant(
        {
          sku: product.sku ?? "",
          pricePiasters: product.pricePiasters ?? 0,
          compareAtPiasters: product.compareAtPiasters ?? null,
          stock: product.stock,
          active: product.active !== false,
          variants: product.variants,
        },
        variantId,
      )
    : hasExplicitVariants
      ? getDefaultDisplayVariant({
          sku: product.sku ?? "",
          pricePiasters: product.pricePiasters ?? 0,
          compareAtPiasters: product.compareAtPiasters ?? null,
          stock: product.stock,
          active: product.active !== false,
          variants: product.variants,
        })
      : null;

  const effectiveStock = variant ? (variant.active !== false ? variant.stock : 0) : variantId ? 0 : product.stock;
  if (effectiveStock <= 0) return 0;

  const targetKey = variantId
    ? makeCartKey(product.id, variantId)
    : hasExplicitVariants && variant
      ? makeCartKey(product.id, variant.id)
      : product.id;
  const legacyDefault =
    targetKey !== product.id && (variantId === DEFAULT_VARIANT_ID || variant?.id === DEFAULT_VARIANT_ID)
      ? (cart[product.id] ?? 0)
      : 0;
  const current = (cart[targetKey] ?? 0) + legacyDefault;
  const otherQty = Object.values(cart).reduce((n, q) => n + q, 0) - current;
  const allowedTotalForItem = Math.min(effectiveStock, MAX_PRODUCT_QTY, MAX_CART_QTY - otherQty);
  return Math.max(0, allowedTotalForItem - current);
}

/** Validates image URLs before rendering them in storefront cards, cart rows, or previews. */
export function isSafeImageUrl(src: string | null | undefined): src is string {
  return typeof src === "string" && (/^https?:\/\//i.test(src) || /^\/img\//.test(src));
}

/** Filters catalog products across AR/EN names, descriptions, SKU, tags, and variants, then sorts by `priceFromPiasters`. */
export function filterAndSortCatalogProducts(
  products: Product[],
  options: { categoryId?: string; search?: string; sort?: CatalogSort } = {},
): Product[] {
  const q = (options.search ?? "").trim().toLowerCase();
  const cat = options.categoryId ?? "";
  const sort = options.sort ?? "default";

  const filtered = products.filter((p) => {
    if (cat && p.categoryId !== cat) return false;
    if (!q) return true;
    const variantFields = Array.isArray(p.variants)
      ? p.variants.flatMap((v) => [v.sku, v.sizeAr, v.sizeEn, v.fillingAr, v.fillingEn])
      : [];
    return [
      p.nameAr,
      p.nameEn,
      p.descriptionAr,
      p.descriptionEn,
      p.sku,
      ...(Array.isArray(p.tags) ? p.tags : []),
      ...variantFields,
    ].some((field) => typeof field === "string" && field.toLowerCase().includes(q));
  });

  if (sort === "price-asc") {
    return [...filtered].sort((a, b) => getDisplayPricePiasters(a) - getDisplayPricePiasters(b));
  }
  if (sort === "price-desc") {
    return [...filtered].sort((a, b) => getDisplayPricePiasters(b) - getDisplayPricePiasters(a));
  }
  return filtered;
}

/** Computes a localized browser tab title without altering server SSR metadata or canonical links. */
export function formatLocalizedDocumentTitle(route: TitleRoute, lang: Lang, customLabel?: string): string {
  if (route === "storefront") {
    return lang === "ar"
      ? "شيكولانا — قصر السعادة | شوكولاتة وهدايا في ملوي"
      : "Chocolana — Palace of Happiness | Chocolate & Gifts in Mallawi";
  }
  const cleanLabel = customLabel?.trim();
  const staticTitles: Record<Exclude<TitleRoute, "storefront">, { ar: string; en: string }> = {
    shop: { ar: "المتجر", en: "Shop" },
    category: { ar: "شيكولانا — قصر السعادة", en: "Chocolana — Palace of Happiness" },
    product: { ar: "شيكولانا — قصر السعادة", en: "Chocolana — Palace of Happiness" },
    cart: { ar: "سلة التسوق", en: "Shopping Cart" },
    checkout: { ar: "إتمام الطلب", en: "Checkout" },
    orders: { ar: "طلباتي", en: "My orders" },
    favorites: { ar: "المفضلة", en: "Favorites" },
    account: { ar: "حسابي | Account", en: "My account" },
    about: { ar: "عن شيكولانا", en: "About Chocolana" },
    contact: { ar: "تواصل مع شيكولانا", en: "Contact Chocolana" },
    faq: { ar: "الأسئلة الشائعة", en: "FAQ" },
    admin: { ar: "إدارة المتجر", en: "Store Admin" },
  };
  const label = cleanLabel || staticTitles[route][lang];
  return `${label} | Chocolana`;
}

/**
 * Applies a localized browser tab title client-side and guards against Next.js App Router
 * metadata reconciliation overwriting it back to the SSR default title after hydration.
 */
export function applyLocalizedDocumentTitle(nextTitle: string): () => void {
  if (typeof document === "undefined") return () => {};
  const sync = () => {
    if (document.title !== nextTitle) {
      document.title = nextTitle;
    }
  };
  sync();
  if (typeof MutationObserver === "undefined" || !document.head) return () => {};
  const observer = new MutationObserver(() => sync());
  observer.observe(document.head, { childList: true, subtree: true, characterData: true });
  return () => observer.disconnect();
}

export function applyCartDelta(
  cart: CartMap,
  product: Pick<Product, "id" | "stock"> &
    Partial<Pick<Product, "sku" | "pricePiasters" | "compareAtPiasters" | "active" | "variants" | "tags">>,
  delta: number,
  variantId?: string | null,
): CartMap {
  const hasExplicitVariants = Array.isArray(product.variants) && product.variants.length > 0;
  const variant = variantId
    ? findProductVariant(
        {
          sku: product.sku ?? "",
          pricePiasters: product.pricePiasters ?? 0,
          compareAtPiasters: product.compareAtPiasters ?? null,
          stock: product.stock,
          active: product.active !== false,
          variants: product.variants,
        },
        variantId,
      )
    : hasExplicitVariants
      ? getDefaultDisplayVariant({
          sku: product.sku ?? "",
          pricePiasters: product.pricePiasters ?? 0,
          compareAtPiasters: product.compareAtPiasters ?? null,
          stock: product.stock,
          active: product.active !== false,
          variants: product.variants,
        })
      : null;

  const targetKey = variantId
    ? makeCartKey(product.id, variantId)
    : hasExplicitVariants && variant
      ? makeCartKey(product.id, variant.id)
      : product.id;

  if (isMockOnlyProduct(product)) {
    const updated = { ...cart };
    delete updated[product.id];
    delete updated[targetKey];
    return updated;
  }

  const effectiveStock = variant ? (variant.active !== false ? variant.stock : 0) : variantId ? 0 : product.stock;
  const isDefaultVariant = variantId === DEFAULT_VARIANT_ID || variant?.id === DEFAULT_VARIANT_ID;
  const migratedQty = targetKey !== product.id && isDefaultVariant ? (cart[product.id] ?? 0) : 0;
  const current = (cart[targetKey] ?? 0) + migratedQty;
  const otherQty = Object.values(cart).reduce((n, q) => n + q, 0) - current;
  const next = Math.min(effectiveStock, MAX_PRODUCT_QTY, MAX_CART_QTY - otherQty, current + delta);
  const updated = { ...cart };
  if (migratedQty > 0) delete updated[product.id];
  if (next <= 0) delete updated[targetKey];
  else updated[targetKey] = next;
  return updated;
}

/**
 * Isolated guest favorites key (`chocolana-favorites-guest`) per #417 contract.
 * Never shared with signed-in account caches; cleared once merged or on switch.
 */
export function readGuestFavorites(): string[] {
  try {
    const rawGuest = localStorage.getItem(GUEST_FAVORITES_STORAGE_KEY);
    if (rawGuest) {
      const parsed = JSON.parse(rawGuest);
      if (Array.isArray(parsed)) {
        return Array.from(new Set(parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0))).slice(
          0,
          MAX_FAVORITES_LIMIT,
        );
      }
    }
    const rawLegacy = localStorage.getItem(LEGACY_FAVORITES_STORAGE_KEY);
    if (rawLegacy) {
      const parsed = JSON.parse(rawLegacy);
      if (Array.isArray(parsed)) {
        const cleaned = Array.from(new Set(parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0))).slice(
          0,
          MAX_FAVORITES_LIMIT,
        );
        localStorage.setItem(GUEST_FAVORITES_STORAGE_KEY, JSON.stringify(cleaned));
        localStorage.removeItem(LEGACY_FAVORITES_STORAGE_KEY);
        return cleaned;
      }
    }
  } catch {}
  return [];
}

export function writeGuestFavorites(ids: string[]) {
  const cleaned = Array.from(new Set(ids.filter((x) => typeof x === "string" && x.trim().length > 0))).slice(0, MAX_FAVORITES_LIMIT);
  try {
    localStorage.setItem(GUEST_FAVORITES_STORAGE_KEY, JSON.stringify(cleaned));
  } catch {}
  return cleaned;
}

export function clearGuestFavorites() {
  try {
    localStorage.removeItem(GUEST_FAVORITES_STORAGE_KEY);
    localStorage.removeItem(LEGACY_FAVORITES_STORAGE_KEY);
  } catch {}
}

const scopedAttemptKey = (ownerNamespace: string) => ORDER_ATTEMPT_STORAGE_KEY + ":" + encodeURIComponent(ownerNamespace);

export function readStoredOrderAttempt(ownerNamespace = "guest"): OrderAttempt | null {
  try {
    const scoped = sessionStorage.getItem(scopedAttemptKey(ownerNamespace));
    const legacy = scoped ? null : sessionStorage.getItem(ORDER_ATTEMPT_STORAGE_KEY);
    const raw = scoped ?? legacy;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OrderAttempt>;
    if (!parsed.id || !parsed.receiptToken || !parsed.fingerprint || (parsed.ownerNamespace ?? "guest") !== ownerNamespace) return null;
    const attempt = { ...parsed, ownerNamespace } as OrderAttempt;
    if (legacy) {
      writeStoredOrderAttempt(attempt, ownerNamespace);
      sessionStorage.removeItem(ORDER_ATTEMPT_STORAGE_KEY);
    }
    return attempt;
  } catch { return null; }
}

export function writeStoredOrderAttempt(attempt: OrderAttempt, ownerNamespace = attempt.ownerNamespace ?? "guest") {
  try {
    sessionStorage.setItem(scopedAttemptKey(ownerNamespace), JSON.stringify({ ...attempt, ownerNamespace }));
  } catch {}
}

export function clearStoredOrderAttempt(ownerNamespace = "guest") {
  try {
    sessionStorage.removeItem(scopedAttemptKey(ownerNamespace));
    const legacy = sessionStorage.getItem(ORDER_ATTEMPT_STORAGE_KEY);
    if (legacy && (JSON.parse(legacy).ownerNamespace ?? "guest") === ownerNamespace) {
      sessionStorage.removeItem(ORDER_ATTEMPT_STORAGE_KEY);
    }
  } catch {}
}

export function isMockOnlyProduct(p: { tags?: string[] }): boolean {
  return Array.isArray(p.tags) && p.tags.some((tag) => typeof tag === "string" && /^mock(-only)?$/i.test(tag.trim()));
}

export function formatMoney(lang: Lang, piasters: number): string {
  const formatted = new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format(piasters / 100);
  return `${formatted} ${lang === "ar" ? "ج.م" : "EGP"}`;
}

export function localizeOrderStatus(
  lang: Lang,
  status: string,
  fulfillment?: string,
): string {
  const ar: Record<string, string> = {
    pending: "مستني التأكيد",
    confirmed: "اتأكد الطلب",
    preparing: "بنجهّز طلبك",
    out_for_delivery: "خرج للتوصيل",
    delivered: fulfillment === "pickup" ? "تم الاستلام" : "تم التوصيل",
    cancelled: "اتلغى الطلب",
  };
  const en: Record<string, string> = {
    pending: "Awaiting confirmation",
    confirmed: "Order confirmed",
    preparing: "Preparing your order",
    out_for_delivery: "Out for delivery",
    delivered: fulfillment === "pickup" ? "Picked up" : "Delivered",
    cancelled: "Order cancelled",
  };
  const map = lang === "ar" ? ar : en;
  return map[status] ?? (lang === "ar" ? "جارٍ تحديث الحالة" : "Status updating");
}

/**
 * Safely subscribes to Firebase customer auth without failing in offline/unconfigured builds.
 */
export function observeCustomerAuth(callback: (user: User | null) => void): () => void {
  if (!process.env.NEXT_PUBLIC_FIREBASE_API_KEY) {
    callback(null);
    return () => {};
  }
  try {
    const auth = clientAuth();
    return onAuthStateChanged(auth, (user) => {
      callback(user && !user.isAnonymous ? user : null);
    });
  } catch {
    callback(null);
    return () => {};
  }
}
