"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
import { useToast } from "@/components/shared/ToastProvider";
import {
  getCartLimitToastMessage,
  getFavoriteToastPayload,
  makeCartAddedToast,
  toastCopy,
} from "@/lib/toast-copy";
import {
  DEFAULT_FEATURE_FLAGS,
  normalizeFeatureFlags,
  type FeatureFlags,
} from "@/lib/feature-flags-shared";
import { formatCountForLang } from "@/lib/format";
import {
  applyCartDelta,
  applyLocalizedDocumentTitle,
  cleanStorefrontText,
  formatLocalizedDocumentTitle,
  formatMoney,
  isMockOnlyProduct,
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
import { useCustomerFavorites } from "@/lib/use-customer-favorites";
import type { Product } from "@/lib/types";
import styles from "./RouteShell.module.css";

const copy = {
  ar: {
    eyebrow: "قائمة المحفوظات",
    title: "المفضلة",
    empty: "لسه مفيش حاجة في المفضلة. اللي يعجبك احفظه هنا وترجع له بعدين.",
    browse: "اتفرج على التشكيلة",
    remove: "حذف",
    addToCart: "أضف للسلة",
    unavailable: "غير متاح حاليًا",
    demo: "تجريبي",
    loading: "بنجهّز المفضلة…",
    error: "حصلت مشكلة مؤقتة. جرّب تحديث الصفحة.",
    limitError: "وصلت للحد الأقصى (١٠٠ منتج في المفضلة).",
    signedInNote: "مفضلتك محفوظة ومرتبطة بحسابك:",
    guestNote: "المحفوظة هنا للزائر فقط على هذا الجهاز.",
    signInCta: "تسجيل الدخول للمزامنة",
    mergeSkippedPrefix: "تمت مزامنة",
    mergeSkippedMid: "منتج مع حسابك وتخطي",
    mergeSkippedSuffix: "عناصر (غير متاحة أو لتجاوز حد ١٠٠).",
  },
  en: {
    eyebrow: "Saved items",
    title: "Favorites",
    empty: "Nothing saved yet. Save what you like and come back to it later.",
    browse: "Browse the collection",
    remove: "Remove",
    addToCart: "Add to cart",
    unavailable: "Currently unavailable",
    demo: "Demo",
    loading: "Loading favorites…",
    error: "Something went wrong. Try refreshing the page.",
    limitError: "Favorites limit reached (100 items max).",
    signedInNote: "Synced with your account:",
    guestNote: "Saved on this device for your guest session.",
    signInCta: "Sign in to sync",
    mergeSkippedPrefix: "Synced",
    mergeSkippedMid: "items to your account; skipped",
    mergeSkippedSuffix: "item(s) (unavailable or above the 100 limit).",
  },
} as const;

export default function FavoritesShell() {
  const [lang, setLang] = useState<Lang>("ar");
  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<StoreFulfillmentSettings | null>(null);
  const [settingsStatus, setSettingsStatus] = useState<FulfillmentCopyStatus>("loading");
  const [flags, setFlags] = useState<FeatureFlags>(DEFAULT_FEATURE_FLAGS);
  const [cart, setCart] = useState<CartMap>({});
  const router = useRouter();
  const toast = useToast();
  const langRef = useRef<Lang>(lang);
  langRef.current = lang;
  const fav = useCustomerFavorites();

  const loadCatalog = useCallback(async () => {
    try {
      const res = await fetch("/api/catalog", { cache: "no-store" });
      if (!res.ok) throw new Error("Catalog fetch failed");
      const data = (await res.json()) as {
        products?: Product[];
        settings?: StoreFulfillmentSettings;
        flags?: Partial<FeatureFlags>;
      };
      if (Array.isArray(data.products)) setProducts(data.products);
      setFlags(normalizeFeatureFlags(data.flags));
      if (data.settings) {
        setSettings(data.settings);
        setSettingsStatus("ready");
      }
    } catch {
      setSettingsStatus("error");
      const activeLang = langRef.current;
      toast.error(toastCopy.network.error[activeLang], {
        action: {
          label: toastCopy.network.error.action[activeLang],
          onClick: () => void loadCatalog(),
        },
      });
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
    return applyLocalizedDocumentTitle(formatLocalizedDocumentTitle("favorites", lang));
  }, [lang]);

  const t = copy[lang];
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const totalQty = Object.values(cart).reduce((a, b) => a + b, 0);

  function addItem(p: Product) {
    const before = cart[p.id] ?? 0;
    const next = applyCartDelta(cart, p, 1);
    const after = next[p.id] ?? 0;
    setCart(next);
    writeStoredCart(next);
    if (after > before) {
      const { message, action } = makeCartAddedToast(lang, () => router.push("/cart"));
      toast.success(message, { action });
    } else {
      const limitMessage = getCartLimitToastMessage(cart, p, lang);
      if (limitMessage) toast.error(limitMessage);
    }
  }

  return (
    <div className={styles.page} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <SiteHeader
        lang={lang}
        currentRoute="favorites"
        cartCount={totalQty}
        settingsStatus={settingsStatus}
        settings={settings}
        flags={flags}
        onToggleLanguage={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
      />

      <main className={`${styles.container} ${styles.main}`}>
        <section className={styles.card}>
          <p className={styles.breadcrumb}>{t.eyebrow}</p>
          <h1 className={styles.title}>{t.title}</h1>

          {settingsStatus !== "loading" && !flags.customerAccounts ? (
            <div className={styles.empty}>
              <p>{lang === "ar" ? "قائمة المفضلة غير متاحة حالياً." : "Favorites are not available right now."}</p>
              <Link href="/shop" className={styles.primaryBtn}>
                {t.browse}
              </Link>
            </div>
          ) : (
            <>
              {fav.authReady &&
                (fav.user ? (
                  <p className={styles.notice} style={{ marginBottom: 14 }}>
                    {t.signedInNote} <bdi>{fav.user.email}</bdi>
                  </p>
                ) : (
                  <div className={styles.notice} style={{ marginBottom: 14 }}>
                    <span>{t.guestNote} </span>
                    <Link href="/account">
                      <strong>{t.signInCta}</strong>
                    </Link>
                  </div>
                ))}

              {fav.mergeNotice && fav.mergeNotice.skipped > 0 && (
                <p role="status" className={styles.notice} style={{ marginBottom: 14 }}>
                  {t.mergeSkippedPrefix} {formatCountForLang(fav.mergeNotice.added, lang)} {t.mergeSkippedMid}{" "}
                  {formatCountForLang(fav.mergeNotice.skipped, lang)} {t.mergeSkippedSuffix}
                </p>
              )}
              {fav.error === "limit" && <p className={styles.alert}>{t.limitError}</p>}
              {fav.error === "failed" && <p className={styles.alert}>{t.error}</p>}
              {fav.loading && <p role="status">{t.loading}</p>}

              {!fav.loading && !fav.favorites.length && (
                <div className={styles.empty}>
                  <p>{t.empty}</p>
                  <Link href="/shop" className={styles.primaryBtn}>
                    {t.browse}
                  </Link>
                </div>
              )}

              {!fav.loading && fav.favorites.length > 0 && (
                <div className={styles.grid}>
                  {fav.favorites.map((entry) => {
                    const product = byId.get(entry.productId) ?? null;
                    const available = Boolean(entry.available && product && product.stock > 0 && !isMockOnlyProduct(product));
                    const rawTitle = product
                      ? lang === "ar"
                        ? product.nameAr
                        : product.nameEn || product.nameAr
                      : entry.productId;
                    const title = product ? cleanStorefrontText(rawTitle) || rawTitle : entry.productId;
                    const favInquiry = product
                      ? resolveCatalogInquiryState({
                          lang,
                          status: settingsStatus,
                          settings,
                          productName: title,
                          isDemoItem: isDemoProduct(product),
                        })
                      : null;
                    return (
                      <article key={entry.productId} className={styles.card} style={{ padding: 16, display: "grid", gap: 10 }}>
                        {(!entry.available || !product || (!favInquiry?.isInquiryOnly && product.stock <= 0)) && (
                          <div className={styles.badges}>
                            <span className={styles.soldPill}>{t.unavailable}</span>
                          </div>
                        )}
                        {product && entry.available ? (
                          <Link href={`/product/${encodeURIComponent(product.id)}`}>
                            <strong>{title}</strong>
                          </Link>
                        ) : (
                          <strong>{title}</strong>
                        )}
                        {product && favInquiry && (
                          favInquiry.isInquiryOnly ? (
                            <p className={styles.desc} style={{ margin: 0 }}>{favInquiry.priceNote}</p>
                          ) : (
                            <p className={styles.price}>{formatMoney(lang, product.pricePiasters)}</p>
                          )
                        )}
                        <div className={styles.actions}>
                          {product && favInquiry?.isInquiryOnly ? (
                            favInquiry.whatsappUrl && (
                              <a
                                href={favInquiry.whatsappUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={styles.primaryBtn}
                              >
                                {favInquiry.buttonLabel}
                              </a>
                            )
                          ) : product && available ? (
                            <button
                              type="button"
                              className={styles.primaryBtn}
                              disabled={totalQty >= 30 || isMockOnlyProduct(product) || (cart[product.id] ?? 0) >= Math.min(product.stock, 10)}
                              onClick={() => addItem(product)}
                            >
                              {t.addToCart}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={!fav.authReady || fav.loading}
                            onClick={() => {
                              void fav.removeFavorite(entry.productId).then((outcome) => {
                                const feedback = getFavoriteToastPayload(outcome, langRef.current);
                                if (feedback) toast.showToast(feedback);
                              });
                            }}
                          >
                            {t.remove}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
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
