import { onAuthStateChanged, type User } from "firebase/auth";
import { clientAuth } from "@/lib/firebase-client";
import type { Product } from "@/lib/types";

export const CART_STORAGE_KEY = "chocolana-cart";
export const LANG_STORAGE_KEY = "chocolana-language";
export const GUEST_FAVORITES_STORAGE_KEY = "chocolana-favorites-guest";
export const LEGACY_FAVORITES_STORAGE_KEY = "chocolana-favorites";
export const ORDER_ATTEMPT_STORAGE_KEY = "chocolana-order-attempt";
export const MAX_FAVORITES_LIMIT = 100;

export type Lang = "ar" | "en";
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

export function applyCartDelta(
  cart: CartMap,
  product: Pick<Product, "id" | "stock"> & { tags?: string[] },
  delta: number,
): CartMap {
  if (isMockOnlyProduct(product)) {
    const updated = { ...cart };
    delete updated[product.id];
    return updated;
  }
  const current = cart[product.id] ?? 0;
  const otherQty = Object.values(cart).reduce((n, q) => n + q, 0) - current;
  const next = Math.min(product.stock, 10, 30 - otherQty, current + delta);
  const updated = { ...cart };
  if (next <= 0) delete updated[product.id];
  else updated[product.id] = next;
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
  return (p.tags ?? []).some((tag) => /^mock(-only)?$/i.test(tag.trim()));
}

export function formatMoney(lang: Lang, piasters: number): string {
  const formatted = new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format(piasters / 100);
  return `${formatted} ${lang === "ar" ? "ج.م" : "EGP"}`;
}

export function localizeOrderStatus(lang: Lang, status: string): string {
  const ar: Record<string, string> = {
    pending: "قيد المراجعة",
    confirmed: "تم التأكيد",
    preparing: "جاري التجهيز",
    out_for_delivery: "في الطريق إليك",
    delivered: "تم التسليم",
    cancelled: "ملغي",
  };
  const en: Record<string, string> = {
    pending: "Pending",
    confirmed: "Confirmed",
    preparing: "Preparing",
    out_for_delivery: "Out for delivery",
    delivered: "Delivered",
    cancelled: "Cancelled",
  };
  return (lang === "ar" ? ar : en)[status] ?? status;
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
