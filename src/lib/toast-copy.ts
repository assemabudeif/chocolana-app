import { isMockOnlyProduct, MAX_CART_QTY, MAX_PRODUCT_QTY, type CartMap, type Lang } from "@/lib/store-client-state";
import type { Product } from "@/lib/types";

export type ToastKind = "success" | "error" | "info";

export type ToastAction = {
  label: string;
  onClick: () => void;
};

export type ToastItem = {
  id: string;
  kind: ToastKind;
  message: string;
  action?: ToastAction;
};

export const DEFAULT_MAX_TOASTS = 3;
export const TOAST_DURATION_MS: Record<ToastKind, number> = {
  success: 4000,
  info: 4000,
  error: 6000,
};

/** Exact bilingual toast strings approved for Chocolana UI feedback (#662/#664). */
export const toastCopy = {
  cart: {
    added: {
      ar: "اتضاف للسلة",
      en: "Added to cart",
      action: { ar: "عرض السلة", en: "View cart" },
    },
    removed: {
      ar: "اتشال من السلة",
      en: "Removed from cart",
      action: { ar: "تراجع", en: "Undo" },
    },
    maxPerProduct: {
      ar: "الحد الأقصى 10 من نفس المنتج",
      en: "Maximum 10 of the same product",
    },
    maxPerOrder: {
      ar: "الحد الأقصى 30 منتج في الطلب",
      en: "Maximum 30 items per order",
    },
  },
  favorites: {
    added: { ar: "اتضاف للمفضلة", en: "Saved to favorites" },
    removed: { ar: "اتشال من المفضلة", en: "Removed from favorites" },
    limit: {
      ar: "المفضلة مليانة (100 منتج). شيل حاجة الأول عشان تضيف.",
      en: "Favorites is full (100 items). Remove something first to add more.",
    },
  },
  share: {
    copied: { ar: "اتنسخ لينك المنتج", en: "Product link copied" },
    failed: { ar: "معرفناش ننسخ اللينك", en: "Couldn't copy the link" },
  },
  network: {
    error: {
      ar: "في مشكلة في الاتصال. جرّب تاني.",
      en: "Connection problem. Please try again.",
      action: { ar: "إعادة المحاولة", en: "Retry" },
    },
  },
  generic: {
    error: {
      ar: "حصلت مشكلة. جرّب تاني.",
      en: "Something went wrong. Please try again.",
    },
  },
  admin: {
    saved: { ar: "اتحفظت التعديلات", en: "Changes saved" },
    saveFailed: {
      ar: "معرفناش نحفظ. راجع البيانات وجرّب تاني.",
      en: "Couldn't save. Check the details and try again.",
    },
  },
  close: { ar: "إغلاق", en: "Close" },
} as const;

export function getToastDurationMs(kind: ToastKind): number {
  return TOAST_DURATION_MS[kind];
}

/**
 * Pure queue transition: dedupes matching (kind, message) entries and evicts
 * oldest entries when active count exceeds maxToasts.
 */
export function addToastToQueue(
  queue: ToastItem[],
  incoming: ToastItem,
  maxToasts = DEFAULT_MAX_TOASTS,
): { nextQueue: ToastItem[]; inserted: boolean; activeId: string; evictedIds: string[] } {
  const existing = queue.find((item) => item.kind === incoming.kind && item.message === incoming.message);
  if (existing) {
    const nextQueue = queue.map((item) =>
      item.id === existing.id
        ? { ...item, action: incoming.action ?? item.action }
        : item,
    );
    return { nextQueue, inserted: false, activeId: existing.id, evictedIds: [] };
  }

  const combined = [...queue, incoming];
  if (combined.length <= maxToasts) {
    return { nextQueue: combined, inserted: true, activeId: incoming.id, evictedIds: [] };
  }

  const overflow = combined.length - maxToasts;
  const evictedIds = combined.slice(0, overflow).map((item) => item.id);
  const nextQueue = combined.slice(overflow);
  return { nextQueue, inserted: true, activeId: incoming.id, evictedIds };
}

export function removeToastFromQueue(queue: ToastItem[], id: string): ToastItem[] {
  return queue.filter((item) => item.id !== id);
}

/** Classifies why adding to cart hit a hard business limit vs normal stock unavailability. */
export function getCartLimitToastMessage(
  cart: CartMap,
  product: Pick<Product, "id" | "stock"> & { tags?: string[] },
  lang: Lang,
): string | null {
  if (isMockOnlyProduct(product) || product.stock <= 0) return null;
  const current = cart[product.id] ?? 0;
  const totalQty = Object.values(cart).reduce((sum, q) => sum + q, 0);
  if (totalQty >= MAX_CART_QTY) {
    return toastCopy.cart.maxPerOrder[lang];
  }
  if (current >= MAX_PRODUCT_QTY && product.stock > current) {
    return toastCopy.cart.maxPerProduct[lang];
  }
  if (current >= MAX_PRODUCT_QTY) {
    return toastCopy.cart.maxPerProduct[lang];
  }
  return null;
}

/** Formats concise cart feedback payload with an explicit View cart route action. */
export function makeCartAddedToast(
  lang: Lang,
  onViewCart?: () => void,
): { message: string; action?: ToastAction } {
  return {
    message: toastCopy.cart.added[lang],
    action: onViewCart
      ? {
          label: toastCopy.cart.added.action[lang],
          onClick: onViewCart,
        }
      : undefined,
  };
}

export type FavoriteToastOutcome = "added" | "removed" | "limit" | "failed" | null;

/** Maps a favorite action outcome to the corresponding bilingual toast kind and message. */
export function getFavoriteToastPayload(
  outcome: FavoriteToastOutcome,
  lang: Lang,
): { kind: ToastKind; message: string } | null {
  if (outcome === "added") {
    return { kind: "success", message: toastCopy.favorites.added[lang] };
  }
  if (outcome === "removed") {
    return { kind: "info", message: toastCopy.favorites.removed[lang] };
  }
  if (outcome === "limit") {
    return { kind: "error", message: toastCopy.favorites.limit[lang] };
  }
  if (outcome === "failed") {
    return { kind: "error", message: toastCopy.generic.error[lang] };
  }
  return null;
}

export type ToastTimerHoldState = {
  hovered: boolean;
  focused: boolean;
  paused: boolean;
  startedAt: number;
  remainingMs: number;
};

/**
 * Transitions independent hover/focus hold flags and emits a timer pause/resume action
 * only when the combined hold state (hovered || focused) changes.
 */
export function applyToastHoldTransition(
  state: ToastTimerHoldState,
  patch: Partial<Pick<ToastTimerHoldState, "hovered" | "focused">>,
  nowMs: number,
): { nextState: ToastTimerHoldState; action: "pause" | "resume" | "none" } {
  const nextHovered = patch.hovered ?? state.hovered;
  const nextFocused = patch.focused ?? state.focused;
  const shouldHold = nextHovered || nextFocused;

  if (shouldHold && !state.paused) {
    const elapsed = Math.max(0, nowMs - state.startedAt);
    return {
      nextState: {
        ...state,
        hovered: nextHovered,
        focused: nextFocused,
        paused: true,
        remainingMs: Math.max(250, state.remainingMs - elapsed),
      },
      action: "pause",
    };
  }

  if (!shouldHold && state.paused) {
    return {
      nextState: {
        ...state,
        hovered: false,
        focused: false,
        paused: false,
        startedAt: nowMs,
      },
      action: "resume",
    };
  }

  return {
    nextState: {
      ...state,
      hovered: nextHovered,
      focused: nextFocused,
    },
    action: "none",
  };
}
