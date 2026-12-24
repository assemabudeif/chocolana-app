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
  filterAndSortCatalogProducts,
  formatLocalizedDocumentTitle,
  formatMoney,
  getMaxAddableQty,
  isSafeImageUrl,
  readStoredCart,
  readStoredLang,
  writeStoredCart,
  writeStoredLang,
  type CartMap,
  type CatalogSort,
  type Lang,
} from "@/lib/store-client-state";
import {
  resolveCatalogInquiryState,
  type FulfillmentCopyStatus,
  type StoreFulfillmentSettings,
} from "@/lib/store-fulfillment";
import { isDemoProduct } from "@/lib/site-seo";
import { useCustomerFavorites } from "@/lib/use-customer-favorites";
import type { Category, Product } from "@/lib/types";
import styles from "./RouteShell.module.css";

const copy = {
  ar: {
    home: "الرئيسية",
    shop: "المتجر",
    all: "كل المنتجات",
    loading: "بنجهّز منتجات الفئة…",
    loadError: "تعذر تحميل الفئة. حاول مرة أخرى.",
    retry: "حاول مرة أخرى",
    notFound: "الفئة غير موجودة أو غير متاحة حاليًا.",
    backToShop: "اتفرج على التشكيلة",
    search: "ابحث داخل الفئة…",
    sortLabel: "ترتيب المنتجات",
    sortDefault: "الترتيب الافتراضي",
    sortAsc: "السعر: من الأقل للأعلى",
    sortDesc: "السعر: من الأعلى للأقل",
    available: "متوفر",
    soldout: "نفد المخزون",
    demo: "تجريبي",
    addToCart: "أضف للسلة",
    addFav: "أضف للمفضلة",
    savedFav: "في المفضلة",
    limitFav: "الحد الأقصى للمفضلة ١٠٠ منتج.",
    emptyProducts: "لا توجد منتجات مطابقة في هذه الفئة.",
  },
  en: {
    home: "Home",
    shop: "Shop",
    all: "All products",
    loading: "Loading category items…",
    loadError: "Unable to load this category. Please try again.",
    retry: "Try again",
    notFound: "This category was not found or is currently inactive.",
    backToShop: "Browse the collection",
    search: "Search in this category…",
    sortLabel: "Sort products",
    sortDefault: "Default order",
    sortAsc: "Price: Low to High",
    sortDesc: "Price: High to Low",
    available: "In stock",
    soldout: "Sold out",
    demo: "Demo",
    addToCart: "Add to cart",
    addFav: "Add to favorites",
    savedFav: "Saved",
    limitFav: "Favorites limit is 100 items.",
    emptyProducts: "No matching items in this category.",
  },
} as const;

function CategoryProductThumb({ src, alt }: { src?: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  return isSafeImageUrl(src) && !failed ? (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />
  ) : (
    <span>◆</span>
  );
}

export default function CategoryView({ id }: { id: string }) {
  const [lang, setLang] = useState<Lang>("ar");
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<StoreFulfillmentSettings | null>(null);
  const [flags, setFlags] = useState<FeatureFlags>(DEFAULT_FEATURE_FLAGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<CatalogSort>("default");
  const [cart, setCart] = useState<CartMap>({});
  const router = useRouter();
  const toast = useToast();
  const langRef = useRef<Lang>(lang);
  langRef.current = lang;
  const fav = useCustomerFavorites();

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await fetch("/api/catalog", { cache: "no-store" });
      if (!res.ok) throw new Error("Catalog fetch failed");
      const data = (await res.json()) as {
        categories?: Category[];
        products?: Product[];
        settings?: StoreFulfillmentSettings;
        flags?: Partial<FeatureFlags>;
      };
      setCategories(Array.isArray(data.categories) ? data.categories : []);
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

  const t = copy[lang];
  const decodedId = decodeURIComponent(id);
  const activeCategory = useMemo(
    () => categories.find((c) => c.id === decodedId) ?? null,
    [categories, decodedId],
  );
  const activeCategoryName = activeCategory
    ? lang === "ar"
      ? activeCategory.nameAr
      : activeCategory.nameEn || activeCategory.nameAr
    : undefined;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    writeStoredLang(lang);
    return applyLocalizedDocumentTitle(formatLocalizedDocumentTitle("category", lang, activeCategoryName));
  }, [lang, activeCategoryName]);

  const items = useMemo(() => {
    if (!activeCategory) return [];
    return filterAndSortCatalogProducts(products, {
      categoryId: activeCategory.id,
      search,
      sort,
    });
  }, [activeCategory, products, search, sort]);
  const totalQty = Object.values(cart).reduce((a, b) => a + b, 0);
  const settingsStatus: FulfillmentCopyStatus = loading ? "loading" : error || !settings ? "error" : "ready";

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
        currentRoute="category"
        cartCount={totalQty}
        settingsStatus={settingsStatus}
        settings={settings}
        flags={flags}
        onToggleLanguage={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
      />

      <main className={`${styles.container} ${styles.main}`}>
        <nav className={styles.breadcrumb} aria-label={t.shop}>
          <Link href="/">{t.home}</Link>
          <span aria-hidden="true">/</span>
          <Link href="/shop">{t.shop}</Link>
          {activeCategory && (
            <>
              <span aria-hidden="true">/</span>
              <span>{lang === "ar" ? activeCategory.nameAr : activeCategory.nameEn || activeCategory.nameAr}</span>
            </>
          )}
        </nav>

        <section className={styles.card}>
          {categories.length > 0 && (
            <div className={styles.actions} style={{ marginBottom: 16 }}>
              <Link href="/shop" className={styles.secondaryBtn}>
                {t.all}
              </Link>
              {categories.map((c) => (
                <Link
                  key={c.id}
                  href={`/category/${encodeURIComponent(c.id)}`}
                  className={activeCategory?.id === c.id ? styles.primaryBtn : styles.secondaryBtn}
                >
                  {lang === "ar" ? c.nameAr : c.nameEn || c.nameAr}
                </Link>
              ))}
            </div>
          )}

          {loading && <p role="status">{t.loading}</p>}

          {error && (
            <div className={styles.alert} role="alert">
              <p>{t.loadError}</p>
              <button type="button" className={styles.secondaryBtn} onClick={() => void loadCatalog()}>
                {t.retry}
              </button>
            </div>
          )}

          {!loading && !error && !activeCategory && (
            <div className={styles.empty}>
              <p>{t.notFound}</p>
              <Link href="/shop" className={styles.primaryBtn}>
                {t.backToShop}
              </Link>
            </div>
          )}

          {!loading && !error && activeCategory && (
            <>
              <div className={styles.rowCard} style={{ marginBottom: 16 }}>
                <h1 className={styles.title} style={{ margin: 0 }}>
                  {activeCategoryName} ({formatCountForLang(items.length, lang)})
                </h1>
                <div className={styles.actions} style={{ flex: "1 1 320px", minWidth: 0, maxWidth: 520 }}>
                  <div className={styles.formGrid} style={{ flex: "1 1 200px", minWidth: 0 }}>
                    <input type="search" aria-label={t.search} placeholder={t.search} value={search} onChange={(e) => setSearch(e.target.value)} />
                  </div>
                  <select
                    className={styles.sortSelect}
                    aria-label={t.sortLabel}
                    value={sort}
                    onChange={(e) => setSort(e.target.value as CatalogSort)}
                  >
                    <option value="default">{t.sortDefault}</option>
                    <option value="price-asc">{t.sortAsc}</option>
                    <option value="price-desc">{t.sortDesc}</option>
                  </select>
                </div>
              </div>

              {fav.error === "limit" && <p className={styles.alert}>{t.limitFav}</p>}

              {!items.length ? (
                <p className={styles.empty}>{t.emptyProducts}</p>
              ) : (
                <div className={styles.grid} style={{ marginTop: 14 }}>
                  {items.map((p) => {
                    const saved = fav.isFavorite(p.id);
                    const pName = cleanStorefrontText(lang === "ar" ? p.nameAr : p.nameEn || p.nameAr) || (lang === "ar" ? p.nameAr : p.nameEn || p.nameAr);
                    const pDesc = cleanStorefrontText((lang === "ar" ? p.descriptionAr || p.descriptionEn : p.descriptionEn || p.descriptionAr)?.trim());
                    const inquiry = resolveCatalogInquiryState({
                      lang,
                      status: settingsStatus,
                      settings,
                      productName: pName,
                      isDemoItem: isDemoProduct(p),
                    });
                    return (
                      <article key={p.id} className={styles.card} style={{ display: "grid", gap: 8 }}>
                        <Link href={`/product/${encodeURIComponent(p.id)}`} className={styles.mediaFrame}>
                          <CategoryProductThumb src={p.imageUrl || p.imageUrls?.[0]} alt={pName} />
                        </Link>
                        {!inquiry.isInquiryOnly && p.stock <= 0 && (
                          <div className={styles.badges}>
                            <span className={styles.soldPill}>{lang === "ar" ? "غير متاح" : "Unavailable"}</span>
                          </div>
                        )}
                        {activeCategoryName && <p className={styles.cardCategory}>{cleanStorefrontText(activeCategoryName) || activeCategoryName}</p>}
                        <Link href={`/product/${encodeURIComponent(p.id)}`}>
                          <strong>{pName}</strong>
                        </Link>
                        {pDesc && <p className={styles.cardDesc}>{pDesc}</p>}
                        {inquiry.isInquiryOnly ? (
                          <p className={styles.desc} style={{ margin: 0 }}>{inquiry.priceNote}</p>
                        ) : (
                          <div className={styles.price} style={{ margin: 0, fontSize: "1.15rem" }}>
                            {formatMoney(lang, p.pricePiasters)}
                            {p.compareAtPiasters && p.compareAtPiasters > p.pricePiasters ? (
                              <del>{formatMoney(lang, p.compareAtPiasters)}</del>
                            ) : null}
                          </div>
                        )}
                        <div className={styles.actions}>
                          {inquiry.isInquiryOnly ? (
                            inquiry.whatsappUrl && (
                              <a
                                href={inquiry.whatsappUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={styles.primaryBtn}
                                style={{ flex: 1 }}
                              >
                                {inquiry.buttonLabel}
                              </a>
                            )
                          ) : (
                            <button
                              type="button"
                              className={styles.primaryBtn}
                              style={{ flex: 1 }}
                              disabled={getMaxAddableQty(cart, p) === 0}
                              onClick={() => addItem(p)}
                            >
                              {t.addToCart}
                            </button>
                          )}
                          {flags.customerAccounts && (
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              disabled={!fav.authReady || fav.loading}
                              aria-pressed={saved}
                              onClick={() => {
                                void fav.toggleFavorite(p.id).then((outcome) => {
                                  const feedback = getFavoriteToastPayload(outcome, langRef.current);
                                  if (feedback) toast.showToast(feedback);
                                });
                              }}
                            >
                              {saved ? t.savedFav : t.addFav}
                            </button>
                          )}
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
