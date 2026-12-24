"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
import { useToast } from "@/components/shared/ToastProvider";
import { getCartLimitToastMessage, toastCopy } from "@/lib/toast-copy";
import {
  DEFAULT_FEATURE_FLAGS,
  normalizeFeatureFlags,
  type FeatureFlags,
} from "@/lib/feature-flags-shared";
import { formatCountForLang } from "@/lib/format";
import {
  applyCartDelta,
  applyLocalizedDocumentTitle,
  CART_STORAGE_KEY,
  cleanStorefrontText,
  formatLocalizedDocumentTitle,
  formatMoney,
  getMaxAddableQty,
  isMockOnlyProduct,
  isSafeImageUrl,
  readStoredCart,
  readStoredLang,
  writeStoredCart,
  writeStoredLang,
  type CartMap,
  type Lang,
} from "@/lib/store-client-state";
import { isDemoProduct } from "@/lib/site-seo";
import {
  resolveCatalogInquiryState,
  type FulfillmentCopyStatus,
  type StoreFulfillmentSettings,
} from "@/lib/store-fulfillment";
import type { Product } from "@/lib/types";
import styles from "./RouteShell.module.css";

const copy = {
  ar: {
    home: "الرئيسية",
    shop: "المتجر",
    title: "سلة التسوق",
    loading: "بنجهّز السلة…",
    loadError: "تعذر تحميل بيانات المنتجات. حاول مرة أخرى.",
    retry: "حاول مرة أخرى",
    empty: "السلة فاضية لسه.",
    emptyHint: "اتفرج على التشكيلة وضيف اللي يعجبك.",
    browse: "اتفرج على التشكيلة",
    unavailable: "المنتج غير متاح حاليًا",
    stockWarning: "الكمية المطلوبة أكبر من المتاح.",
    demo: "عرض تجريبي",
    remove: "حذف",
    minus: "قلّل الكمية",
    plus: "زوّد الكمية",
    subtotal: "المجموع الفرعي",
    checkout: "إتمام الطلب",
    closedNotice: "الطلبات أونلاين مغلقة حاليًا، تقدر تراجع السلة وترجع وقت فتح الطلب.",
    limitNote: "الحد الأقصى ١٠ قطع للمنتج و٣٠ قطعة في الطلب.",
  },
  en: {
    home: "Home",
    shop: "Shop",
    title: "Shopping Cart",
    loading: "Loading your cart…",
    loadError: "Unable to load catalog items. Please try again.",
    retry: "Try again",
    empty: "Your cart is empty.",
    emptyHint: "Browse the collection and add what you like.",
    browse: "Browse the collection",
    unavailable: "Currently unavailable",
    stockWarning: "Requested quantity exceeds available stock.",
    demo: "Demo preview",
    remove: "Remove",
    minus: "Decrease quantity",
    plus: "Increase quantity",
    subtotal: "Subtotal",
    checkout: "Proceed to checkout",
    closedNotice: "Online ordering is closed right now. Your cart stays saved here.",
    limitNote: "Maximum 10 units per item and 30 items per order.",
  },
} as const;

function CartItemThumbnail({ src, alt }: { src?: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={styles.cartThumb}>
      {isSafeImageUrl(src) && !failed ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={src} alt={alt} width={68} height={68} onError={() => setFailed(true)} />
      ) : (
        <span aria-hidden="true">◆</span>
      )}
    </div>
  );
}

export default function CartPageView() {
  const [lang, setLang] = useState<Lang>("ar");
  const [cart, setCart] = useState<CartMap>({});
  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<StoreFulfillmentSettings | null>(null);
  const [flags, setFlags] = useState<FeatureFlags>(DEFAULT_FEATURE_FLAGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const toast = useToast();
  const langRef = useRef<Lang>(lang);
  langRef.current = lang;

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await fetch("/api/catalog", { cache: "no-store" });
      if (!res.ok) throw new Error("Catalog load failed");
      const data = (await res.json()) as { products?: Product[]; settings?: StoreFulfillmentSettings; flags?: Partial<FeatureFlags> };
      setProducts(Array.isArray(data.products) ? data.products : []);
      setSettings(data.settings ?? null);
      setFlags(normalizeFeatureFlags(data.flags));
    } catch {
      setError(true);
      const activeLang = langRef.current;
      toast.error(toastCopy.network.error[activeLang], {
        action: {
          label: toastCopy.network.error.action[activeLang],
          onClick: () => void loadCatalog(),
        },
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    setLang(readStoredLang());
    setCart(readStoredCart());
    void loadCatalog();

    const syncCart = () => setCart(readStoredCart());
    window.addEventListener("storage", syncCart);
    window.addEventListener("chocolana-cart-updated", syncCart);
    return () => {
      window.removeEventListener("storage", syncCart);
      window.removeEventListener("chocolana-cart-updated", syncCart);
    };
  }, [loadCatalog]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    writeStoredLang(lang);
    return applyLocalizedDocumentTitle(formatLocalizedDocumentTitle("cart", lang));
  }, [lang]);

  const t = copy[lang];
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const lines = useMemo(
    () =>
      Object.entries(cart)
        .filter(([, qty]) => qty > 0)
        .map(([id, qty]) => ({ id, qty, product: byId.get(id) ?? null })),
    [cart, byId],
  );
  const totalQty = useMemo(() => lines.reduce((sum, l) => sum + l.qty, 0), [lines]);
  const subtotal = useMemo(
    () => lines.reduce((sum, l) => sum + (l.product ? l.product.pricePiasters * l.qty : 0), 0),
    [lines],
  );
  const hasInvalidLine =
    totalQty > 30 || lines.some((l) => !l.product || isMockOnlyProduct(l.product) || l.product.stock < l.qty || l.qty < 1 || l.qty > 10);
  const deliveryEnabled =
    settings?.deliveryFeePiasters !== null && settings?.deliveryFeePiasters !== undefined;
  const orderingAvailable = Boolean(settings?.orderingOpen && (settings.pickupEnabled || deliveryEnabled));
  const settingsStatus: FulfillmentCopyStatus = loading ? "loading" : error || !settings ? "error" : "ready";

  function notifyRemovedWithUndo(id: string, product: Product | null, removedQty: number) {
    if (removedQty <= 0) return;
    const activeLang = langRef.current;
    toast.info(toastCopy.cart.removed[activeLang], {
      action: {
        label: toastCopy.cart.removed.action[activeLang],
        onClick: () => {
          const latestCart = readStoredCart();
          const restored = product
            ? applyCartDelta(latestCart, product, removedQty)
            : { ...latestCart, [id]: Math.min(10, (latestCart[id] ?? 0) + removedQty) };
          setCart(restored);
          writeStoredCart(restored);
        },
      },
    });
  }

  function updateQty(id: string, delta: number) {
    const product = byId.get(id);
    if (!product) return;
    const beforeQty = cart[id] ?? 0;
    const next = applyCartDelta(cart, product, delta);
    const afterQty = next[id] ?? 0;
    setCart(next);
    writeStoredCart(next);

    if (delta > 0 && afterQty === beforeQty) {
      const limitMessage = getCartLimitToastMessage(cart, product, lang);
      if (limitMessage) toast.error(limitMessage);
      return;
    }
    if (delta < 0 && beforeQty > 0 && afterQty === 0) {
      notifyRemovedWithUndo(id, product, beforeQty);
    }
  }

  function removeItem(id: string) {
    const removedQty = cart[id] ?? 0;
    const next = { ...cart };
    delete next[id];
    setCart(next);
    writeStoredCart(next);
    notifyRemovedWithUndo(id, byId.get(id) ?? null, removedQty);
  }

  return (
    <div className={styles.page} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} data-cart-key={CART_STORAGE_KEY}>
      <SiteHeader
        lang={lang}
        currentRoute="cart"
        cartCount={totalQty}
        settingsStatus={settingsStatus}
        settings={settings}
        flags={flags}
        onToggleLanguage={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
      />

      <main className={`${styles.container} ${styles.main}`}>
        <nav className={styles.breadcrumb} aria-label={t.title}>
          <Link href="/">{t.home}</Link>
          <span aria-hidden="true">/</span>
          <span>{t.title}</span>
        </nav>

        <section className={styles.card}>
          <h1 className={styles.title}>{t.title}</h1>
          <p className={styles.desc}>{t.limitNote}</p>

          {loading && <p role="status">{t.loading}</p>}

          {error && (
            <div className={styles.alert} role="alert">
              <p>{t.loadError}</p>
              <button type="button" className={styles.secondaryBtn} onClick={() => void loadCatalog()}>
                {t.retry}
              </button>
            </div>
          )}

          {!loading && !error && !lines.length && (
            <div className={styles.empty}>
              <p>{t.empty}</p>
              <p>{t.emptyHint}</p>
              <Link href="/shop" className={styles.primaryBtn}>
                {t.browse}
              </Link>
            </div>
          )}

          {!loading && !error && lines.length > 0 && (
            <div className={styles.listStack}>
              {lines.map((line) => {
                const rawName = line.product ? (lang === "ar" ? line.product.nameAr : line.product.nameEn || line.product.nameAr) : line.id;
                const cleanName = cleanStorefrontText(rawName) || rawName;
                const lineInquiry = resolveCatalogInquiryState({
                  lang,
                  status: settingsStatus,
                  settings,
                  productName: cleanName,
                  isDemoItem: line.product ? isDemoProduct(line.product) : false,
                });
                return (
                <article key={line.id} className={styles.rowCard}>
                  <div className={styles.cartItemLead}>
                    {line.product && (
                      <CartItemThumbnail
                        src={line.product.imageUrl || line.product.imageUrls?.[0]}
                        alt={cleanName}
                      />
                    )}
                    <div style={{ minWidth: 0 }}>
                      {line.product ? (
                        <>
                          <Link href={`/product/${encodeURIComponent(line.id)}`}>
                            <strong>{cleanName}</strong>
                          </Link>
                          <div className={styles.cartMetaRow}>
                            <span>{lineInquiry.isInquiryOnly ? lineInquiry.priceNote : formatMoney(lang, line.product.pricePiasters * line.qty)}</span>
                          </div>
                          {line.qty > line.product.stock && <p className={styles.alert}>{t.stockWarning}</p>}
                        </>
                      ) : (
                        <strong>{t.unavailable} ({line.id})</strong>
                      )}
                    </div>
                  </div>

                  <div className={styles.actions}>
                    {line.product && !lineInquiry.isInquiryOnly && (
                      <div className={styles.qtyControls}>
                        <button type="button" onClick={() => updateQty(line.id, -1)} aria-label={t.minus}>
                          −
                        </button>
                        <span>{formatCountForLang(line.qty, lang)}</span>
                        <button
                          type="button"
                          onClick={() => updateQty(line.id, 1)}
                          disabled={getMaxAddableQty(cart, line.product) === 0}
                          aria-label={t.plus}
                        >
                          +
                        </button>
                      </div>
                    )}
                    {line.product && lineInquiry.isInquiryOnly && lineInquiry.whatsappUrl && (
                      <a
                        href={lineInquiry.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={styles.primaryBtn}
                      >
                        {lineInquiry.buttonLabel}
                      </a>
                    )}
                    <button type="button" className={styles.secondaryBtn} onClick={() => removeItem(line.id)}>
                      {t.remove}
                    </button>
                  </div>
                </article>
                );
              })}

              <div className={styles.rowCard}>
                {lines.some((line) => line.product && resolveCatalogInquiryState({ lang, status: settingsStatus, settings, productName: "", isDemoItem: isDemoProduct(line.product) }).isInquiryOnly) || !orderingAvailable ? (
                  <p className={styles.notice} style={{ margin: 0 }}>
                    {resolveCatalogInquiryState({ lang, status: settingsStatus, settings, productName: "" }).priceNote}
                  </p>
                ) : (
                  <strong>
                    {t.subtotal}: {formatMoney(lang, subtotal)}
                  </strong>
                )}
                {!orderingAvailable ? (
                  <p className={styles.notice}>{t.closedNotice}</p>
                ) : hasInvalidLine ? (
                  <p className={styles.alert}>{t.stockWarning}</p>
                ) : lines.some((line) => line.product && resolveCatalogInquiryState({ lang, status: settingsStatus, settings, productName: "", isDemoItem: isDemoProduct(line.product) }).isInquiryOnly) ? null : (
                  <Link href="/checkout" className={styles.primaryBtn}>
                    {t.checkout}
                  </Link>
                )}
              </div>
            </div>
          )}
        </section>
      </main>

      <SiteFooter
        lang={lang}
        currentRoute="storefront"
        cartCount={totalQty}
        settingsStatus={settingsStatus}
        settings={settings}
        flags={flags}
        onToggleLanguage={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
      />
    </div>
  );
}
