"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
import { useToast } from "@/components/shared/ToastProvider";
import StoreInfo from "@/components/storefront/StoreInfo";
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
import { isDemoProduct } from "@/lib/site-seo";
import {
  applyCartDelta,
  applyLocalizedDocumentTitle,
  cleanStorefrontText,
  filterAndSortCatalogProducts,
  formatLocalizedDocumentTitle,
  formatMoney,
  getMaxAddableQty,
  isMockOnlyProduct,
  isSafeImageUrl,
  readStoredCart,
  writeStoredCart,
  writeStoredLang,
  type CartMap,
  type CatalogSort,
  type Lang,
} from "@/lib/store-client-state";
import {
  resolveCatalogInquiryState,
  resolveFulfillmentCopy,
  type FulfillmentCopyStatus,
} from "@/lib/store-fulfillment";
import { useCustomerFavorites } from "@/lib/use-customer-favorites";
import type { Category, Product } from "@/lib/types";
import styles from "./Storefront.module.css";

type Settings = {
  orderingOpen: boolean;
  deliveryFeePiasters: number | null;
  deliveryCityAr: string;
  deliveryCityEn: string;
  pickupEnabled: boolean;
  whatsappPhone?: string | null;
  demoMode?: boolean;
  currency: "EGP";
};
type Catalog = { categories: Category[]; products: Product[]; settings: Settings; flags?: Partial<FeatureFlags> };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...init });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message ?? "Request failed");
  return data as T;
}

const copy = {
  ar: {
    brand: "شيكولانا",
    tagline: "قصر السعادة",
    badgePill: "شيكولانا — قصر السعادة • ملوي",
    language: "English",
    home: "الرئيسية",
    catalog: "التشكيلة",
    account: "حسابي",
    cart: "السلة",
    tagline2: "شوكولاتة وهدايا مختارة",
    hero: "لحظات السعادة تبدأ بقطعة شوكولاتة",
    shop: "تصفح المنتجات",
    contactCta: "تواصل معنا",
    categoriesHeading: "تصفح حسب القسم",
    categoriesEyebrow: "الأقسام",
    selectedProducts: "منتجات مختارة",
    viewAll: "عرض الكل",
    products: "اختار من تشكيلتنا",
    all: "الكل",
    search: "ابحث عن منتج…",
    sortLabel: "ترتيب المنتجات",
    sortDefault: "الترتيب الافتراضي",
    sortAsc: "السعر: من الأقل للأعلى",
    sortDesc: "السعر: من الأعلى للأقل",
    loading: "جاري التحميل…",
    error: "تعذر تحميل المنتجات. حاول مرة أخرى.",
    retry: "حاول مرة أخرى",
    empty: "لا توجد منتجات مطابقة.",
    noProducts: "المنتجات غير متاحة حاليًا.",
    unavailableBadge: "غير متاح",
    heroLiveCaption: "مختارات من تشكيلة شيكولانا",
    openCategory: "صفحة الفئة",
    saveFav: "أضف للمفضلة",
    savedFav: "في المفضلة",
    add: "أضف للسلة",
    addShort: "أضف",
    view: "التفاصيل",
    close: "إغلاق",
    qty: "الكمية",
    plus: "زيادة الكمية",
    minus: "تقليل الكمية",
    remove: "حذف",
    cartEmpty: "سلتك فارغة",
    cartHint: "اختار المنتجات اللي بتحبها عشان تكمل طلبك.",
    subtotal: "المجموع الفرعي",
    checkout: "إتمام الطلب",
    delivery: "توصيل",
    fees: "رسوم التوصيل",
    total: "الإجمالي",
    name: "الاسم",
    phone: "رقم الهاتف",
    city: "المدينة",
    area: "المنطقة",
    street: "الشارع والعنوان",
    notes: "ملاحظات (اختياري)",
    confirm: "تأكيد الطلب",
    sending: "جاري إرسال الطلب…",
    closed: "الطلبات مغلقة حاليًا.",
    notConfigured: "التوصيل غير متاح حاليًا.",
    disabledPickup: "الاستلام غير متاح حاليًا.",
    invalidCart: "راجع الكميات والمنتجات غير المتاحة قبل إتمام الطلب.",
    successful: "تم استلام طلبك!",
    orderNo: "رقم الطلب",
    successText: "تم تسجيل طلبك بنجاح. احتفظ برقم الطلب للرجوع إليه.",
    continue: "متابعة التسوق",
    unavailable: "المنتج غير متاح.",
    errorOrder: "تعذر إرسال الطلب. أعد المحاولة.",
    stockError: "الكمية المطلوبة غير متاحة؛ راجع سلتك.",
    invalid: "راجع البيانات المدخلة.",
    retryOrder: "لم يصل تأكيد الطلب. تحقق من الطلب السابق قبل إعادة المحاولة.",
    priceChanged: "تغيّر إجمالي الطلب. راجع السعر والرسوم المحدثة واضغط تأكيد الطلب مرة أخرى.",
    quantityLimit: "الحد الأقصى ١٠ قطع من المنتج و٣٠ قطعة في الطلب.",
    rateLimited: "طلبات كثيرة في وقت قصير. حاول لاحقًا.",
    checkReceipt: "التحقق من الطلب السابق",
    receiptMissing: "لم نجد تأكيدًا بعد. يمكنك إعادة المحاولة بنفس رقم الطلب.",
    reused: "تم استخدام رقم المحاولة مع بيانات مختلفة. راجع بيانات الطلب.",
    cod: "الدفع عند الاستلام",
    pickup: "استلام من المحل",
    currency: "ج.م",
  },
  en: {
    brand: "Chocolana",
    tagline: "Palace of Happiness",
    badgePill: "Chocolana — Palace of Happiness • Mallawi",
    language: "العربية",
    home: "Home",
    catalog: "Collection",
    account: "My account",
    cart: "Cart",
    tagline2: "Curated Chocolate & Gifts",
    hero: "Moments of happiness begin with a piece of chocolate",
    shop: "Explore products",
    contactCta: "Contact us",
    categoriesHeading: "Browse by category",
    categoriesEyebrow: "Categories",
    selectedProducts: "Selected products",
    viewAll: "View all",
    products: "Explore our collection",
    all: "All",
    search: "Search products…",
    sortLabel: "Sort products",
    sortDefault: "Default order",
    sortAsc: "Price: Low to High",
    sortDesc: "Price: High to Low",
    loading: "Loading…",
    error: "Unable to load the products. Please try again.",
    retry: "Try again",
    empty: "No matching products.",
    noProducts: "Products are not available right now.",
    unavailableBadge: "Unavailable",
    heroLiveCaption: "Featured from Chocolana assortment",
    openCategory: "Category page",
    saveFav: "Save favorite",
    savedFav: "Saved",
    add: "Add to cart",
    addShort: "Add",
    view: "Details",
    close: "Close",
    qty: "Quantity",
    plus: "Increase quantity",
    minus: "Decrease quantity",
    remove: "Remove",
    cartEmpty: "Your cart is empty",
    cartHint: "Find something you love to complete your order.",
    subtotal: "Subtotal",
    checkout: "Checkout",
    delivery: "Delivery",
    fees: "Delivery fee",
    total: "Total",
    name: "Name",
    phone: "Phone number",
    city: "City",
    area: "Area",
    street: "Street and address",
    notes: "Notes (optional)",
    confirm: "Confirm order",
    sending: "Sending order…",
    closed: "Ordering is currently closed.",
    notConfigured: "Delivery is currently unavailable.",
    disabledPickup: "Pickup is currently unavailable.",
    invalidCart: "Review quantities and unavailable items before checkout.",
    successful: "Your order is received!",
    orderNo: "Order number",
    successText: "Your order has been registered. Keep your order number for reference.",
    continue: "Continue shopping",
    unavailable: "Product unavailable.",
    errorOrder: "Unable to submit your order. Please try again.",
    stockError: "Requested quantity unavailable; check your cart.",
    invalid: "Please review your details.",
    retryOrder: "Order confirmation was not received. Check the previous order before retrying.",
    priceChanged: "The amount changed. Review the updated total and confirm again.",
    quantityLimit: "Maximum 10 units per product and 30 per order.",
    rateLimited: "Too many orders. Try again later.",
    checkReceipt: "Check previous order",
    receiptMissing: "No confirmation found yet. You can retry using the same request.",
    reused: "This attempt number is already associated with different details.",
    cod: "Cash on pickup",
    pickup: "Store pickup",
    currency: "EGP",
  },
} as const;

function ProductImage({ product, label }: { product: Product; label: string }) {
  const [failed, setFailed] = useState(false);
  const src = product.imageUrl ?? product.imageUrls?.[0];
  const safe = isSafeImageUrl(src);
  return (
    <div className={styles.imageBox}>
      {safe && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={label} loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span aria-hidden="true" className={styles.placeholder}>
          ◆
        </span>
      )}
    </div>
  );
}

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
    </svg>
  );
}

function AddToCartIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
      <path d="M3 6h18" />
      <path d="M12 10v6" />
      <path d="M9 13h6" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M12.04 2a9.9 9.9 0 0 0-8.49 15.02L2 22l5.12-1.48A9.93 9.93 0 1 0 12.04 2Zm5.78 14.08c-.24.67-1.42 1.29-1.97 1.37-.52.08-1.18.11-1.9-.12-.44-.14-1-.33-1.73-.65-3.04-1.31-5.02-4.38-5.17-4.58-.15-.2-1.23-1.64-1.23-3.13 0-1.49.78-2.22 1.06-2.52.27-.3.6-.38.8-.38h.58c.18 0 .43-.07.68.52.25.6.86 2.1.94 2.25.07.15.12.33.02.53-.1.2-.15.33-.3.51-.15.18-.31.4-.45.54-.15.15-.3.31-.13.6.18.3.78 1.29 1.68 2.09 1.15 1.02 2.12 1.34 2.42 1.49.3.15.48.12.66-.08.18-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.27.1 1.75.82 2.05.97.3.15.5.22.58.35.07.12.07.72-.17 1.4Z" />
    </svg>
  );
}

function CategoryThumb({ src, alt }: { src: string | null | undefined; alt: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={styles.categoryThumb}>
      {isSafeImageUrl(src) && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span aria-hidden="true">◆</span>
      )}
    </span>
  );
}

export default function Storefront({mode = "home"}: {mode?: "home" | "shop"}) {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>("ar");
  const [cart, setCart] = useState<CartMap>({});
  const [ready, setReady] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<CatalogSort>("default");
  const [notice, setNotice] = useState("");
  const toast = useToast();
  const fav = useCustomerFavorites();
  const langRef = useRef<Lang>(lang);
  langRef.current = lang;
  const t = copy[lang];
  const rawName = (p: { nameAr: string; nameEn: string }) => (lang === "ar" ? p.nameAr || p.nameEn : p.nameEn || p.nameAr);
  const name = (p: { nameAr: string; nameEn: string }) => cleanStorefrontText(rawName(p)) || rawName(p);

  useEffect(() => {
    try {
      const stored = localStorage.getItem("chocolana-language");
      if (stored === "ar" || stored === "en") setLang(stored);
      setCart(readStoredCart());
    } catch {
      /* private mode or bad stored data */
    }
    setReady(true);

    const syncCart = () => setCart(readStoredCart());
    window.addEventListener("storage", syncCart);
    window.addEventListener("chocolana-cart-updated", syncCart);
    return () => {
      window.removeEventListener("storage", syncCart);
      window.removeEventListener("chocolana-cart-updated", syncCart);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    const stopTitleSync = applyLocalizedDocumentTitle(
      formatLocalizedDocumentTitle(mode === "shop" ? "shop" : "storefront", lang),
    );
    if (ready) {
      writeStoredLang(lang);
    }
    return stopTitleSync;
  }, [lang, ready, mode]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const data = await api<Catalog>("/api/catalog");
      setCatalog(data);
    } catch {
      setLoadError(true);
      const activeLang = langRef.current;
      toast.error(toastCopy.network.error[activeLang], {
        action: {
          label: toastCopy.network.error.action[activeLang],
          onClick: () => void load(),
        },
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const products = catalog?.products ?? [];
  const hasDemoProducts = products.some(isDemoProduct);
  const heroProduct = products.find((p) => Boolean(p.imageUrl || p.imageUrls?.[0]));
  const heroImageSrc = heroProduct?.imageUrl || heroProduct?.imageUrls?.[0] || "/img/test-catalog/mulki-kunafa.jpg";
  const selectedCategoryObj = catalog?.categories.find((c) => c.id === category) ?? null;
  const categoryNameMap = new Map((catalog?.categories ?? []).map((c) => [c.id, name(c)]));
  const categoryThumbMap = new Map<string, string | null>();
  for (const c of catalog?.categories ?? []) {
    const prodImg = products.find((p) => p.categoryId === c.id && Boolean(p.imageUrl || p.imageUrls?.[0]));
    categoryThumbMap.set(c.id, c.imageUrl || prodImg?.imageUrl || prodImg?.imageUrls?.[0] || null);
  }
  const results = filterAndSortCatalogProducts(products, { categoryId: category, search, sort });
  const totalQty = Object.values(cart).reduce((a, b) => a + b, 0);
  const settings = catalog?.settings;
  const flags = catalog?.flags ? normalizeFeatureFlags(catalog.flags) : DEFAULT_FEATURE_FLAGS;
  const settingsStatus: FulfillmentCopyStatus = loading ? "loading" : loadError || !settings ? "error" : "ready";
  const fulfillmentCopy = resolveFulfillmentCopy(lang, settingsStatus, settings);
  const isInquiryContext = settingsStatus !== "ready" || !settings?.orderingOpen || settings?.demoMode !== false;

  function add(product: Product, qty = 1) {
    const before = cart[product.id] ?? 0;
    const updated = applyCartDelta(cart, product, qty);
    const after = updated[product.id] ?? 0;
    setCart(updated);
    writeStoredCart(updated);
    if (!isMockOnlyProduct(product)) {
      if (after > before) {
        setNotice(name(product) + " · " + t.cart);
        const { message, action } = makeCartAddedToast(lang, () => router.push("/cart"));
        toast.success(message, { action });
      } else {
        const limitMessage = getCartLimitToastMessage(cart, product, lang);
        if (limitMessage) toast.error(limitMessage);
      }
    }
  }

  function handleSelectCategory(catId: string) {
    setCategory((prev) => (prev === catId ? "" : catId));
    const el = document.getElementById("catalog");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className={styles.store} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <SiteHeader
        lang={lang}
        currentRoute={mode === "shop" ? "shop" : "storefront"}
        cartCount={totalQty}
        settingsStatus={settingsStatus}
        settings={settings}
        flags={flags}
        onOpenCart={() => router.push("/cart")}
        onToggleLanguage={() => setLang(lang === "ar" ? "en" : "ar")}
      />

      <main className={styles.container}>
        {mode === "home" && (
          <section className={styles.hero}>
            <div className={styles.heroBody}>
              <span className={styles.eyebrowPill}>{t.badgePill}</span>
              <h1>{t.hero}</h1>
              <p className={styles.heroLead}>{fulfillmentCopy.heroText}</p>
              <div className={styles.heroActions}>
                <a href="#catalog" className={styles.primary}>
                  <span>{t.shop}</span>
                  <span aria-hidden="true">{lang === "ar" ? "←" : "→"}</span>
                </a>
                <a href="#contact-visit" className={styles.secondary}>
                  {t.contactCta}
                </a>
              </div>
            </div>

            <div className={styles.heroMedia}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={heroImageSrc} alt={heroProduct ? name(heroProduct) : t.heroLiveCaption} />
            </div>
          </section>
        )}

        {mode === "home" && catalog && catalog.categories.length > 0 && (
          <section id="categories" className={styles.categoriesSection} aria-labelledby="categories-heading">
            <div className={styles.sectionHeaderCompact}>
              <div>
                <p className={styles.eyebrow}>{t.categoriesEyebrow}</p>
                <h2 id="categories-heading">
                  {lang === "en" && !isInquiryContext ? "Shop by category" : t.categoriesHeading}
                </h2>
              </div>
            </div>
            <div className={styles.categoriesShowcase}>
              {catalog.categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={styles.categoryTile}
                  aria-pressed={category === c.id}
                  onClick={() => handleSelectCategory(c.id)}
                >
                  <CategoryThumb src={categoryThumbMap.get(c.id)} alt={name(c)} />
                  <span className={styles.categoryLabel}>{name(c)}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section id="catalog" className={styles.catalog} data-nosnippet={!catalog || hasDemoProducts ? "" : undefined}>
          <div className={styles.sectionHeading}>
            <div className={styles.headingTopRow}>
              <div>
                <p className={styles.eyebrow}>{t.catalog}</p>
                {mode === "shop" ? <h1>{t.products}</h1> : <h2>{t.selectedProducts}</h2>}
              </div>
              {mode === "home" && (
                <Link href="/shop" className={styles.viewAllLink}>
                  <span>{t.viewAll}</span>
                  <span aria-hidden="true">{lang === "ar" ? "←" : "→"}</span>
                </Link>
              )}
            </div>

            <div className={styles.catalogControls}>
              <label className={styles.search}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input type="search" aria-label={t.search} placeholder={t.search} value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>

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

          {catalog && (
            <div className={styles.categories}>
              <button aria-pressed={!category} onClick={() => setCategory("")}>
                {t.all}
              </button>
              {catalog.categories.map((c) => (
                <button aria-pressed={category === c.id} key={c.id} onClick={() => setCategory(c.id)}>
                  {name(c)}
                </button>
              ))}
              {selectedCategoryObj && (
                <Link
                  href={`/category/${encodeURIComponent(selectedCategoryObj.id)}`}
                  className={styles.openCatLink}
                >
                  {t.openCategory} {lang === "ar" ? "←" : "→"}
                </Link>
              )}
            </div>
          )}

          {loading && (
            <p className={styles.state} role="status">
              {t.loading}
            </p>
          )}

          {loadError && (
            <div className={styles.state} role="alert">
              {t.error}
              <button className={styles.secondary} onClick={load}>
                {t.retry}
              </button>
            </div>
          )}

          {!loading && !loadError && !results.length && <p className={styles.state}>{products.length ? t.empty : t.noProducts}</p>}

          {!loading && !loadError && (
            <div className={styles.grid}>
              {results.map((p) => {
                const displayName = name(p);
                const rawDesc = (lang === "ar" ? p.descriptionAr || p.descriptionEn : p.descriptionEn || p.descriptionAr)?.trim();
                const displayDesc = cleanStorefrontText(rawDesc);
                const isUnavailable = p.stock <= 0 || isMockOnlyProduct(p);
                const showLiveSale =
                  settings?.demoMode === false &&
                  !isDemoProduct(p) &&
                  !isUnavailable &&
                  Boolean(p.compareAtPiasters && p.compareAtPiasters > p.pricePiasters);
                const discountPct = showLiveSale && p.compareAtPiasters
                  ? Math.round(((p.compareAtPiasters - p.pricePiasters) / p.compareAtPiasters) * 100)
                  : 0;
                const categoryLabel = categoryNameMap.get(p.categoryId);
                const inquiry = resolveCatalogInquiryState({
                  lang,
                  status: settingsStatus,
                  settings,
                  productName: displayName,
                  isDemoItem: isDemoProduct(p),
                });

                return (
                  <article key={p.id} className={styles.card}>
                    <div className={styles.cardMedia}>
                      <ProductImage product={p} label={displayName} />
                      {!inquiry.isInquiryOnly && isUnavailable ? (
                        <span className={styles.soldBadge}>{t.unavailableBadge}</span>
                      ) : !inquiry.isInquiryOnly && discountPct > 0 ? (
                        <span className={styles.saleBadge}>-{discountPct}%</span>
                      ) : null}
                      {flags.customerAccounts && (
                        <button
                          type="button"
                          className={styles.favBtn}
                          disabled={!fav.authReady || fav.loading}
                          aria-pressed={fav.isFavorite(p.id)}
                          aria-label={`${displayName} — ${fav.isFavorite(p.id) ? t.savedFav : t.saveFav}`}
                          onClick={() => {
                            void fav.toggleFavorite(p.id).then((outcome) => {
                              const feedback = getFavoriteToastPayload(outcome, langRef.current);
                              if (feedback) toast.showToast(feedback);
                            });
                          }}
                        >
                          <HeartIcon filled={fav.isFavorite(p.id)} />
                        </button>
                      )}
                    </div>
                    <div className={styles.cardBody}>
                      {categoryLabel && <p className={styles.cardCategory}>{categoryLabel}</p>}
                      <Link href={`/product/${encodeURIComponent(p.id)}`} className={styles.productName}>
                        {displayName}
                      </Link>
                      {displayDesc && <p className={styles.cardDesc}>{displayDesc}</p>}
                      {inquiry.isInquiryOnly ? (
                        <div className={styles.priceRowInquiry}>
                          <p className={styles.inquiryPriceNote}>{inquiry.priceNote}</p>
                          {inquiry.whatsappUrl && (
                            <a
                              href={inquiry.whatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`${styles.primary} ${styles.whatsappCardBtn}`}
                            >
                              <WhatsAppIcon />
                              <span>{inquiry.buttonLabel}</span>
                            </a>
                          )}
                        </div>
                      ) : (
                        <div className={styles.priceRow}>
                          <div className={styles.price}>
                            {formatMoney(lang, p.pricePiasters)}
                            {showLiveSale && p.compareAtPiasters ? <del>{formatMoney(lang, p.compareAtPiasters)}</del> : null}
                          </div>
                          <button
                            type="button"
                            className={`${styles.primary} ${styles.cardAddBtn}`}
                            disabled={getMaxAddableQty(cart, p) === 0}
                            aria-label={`${t.add} — ${displayName}`}
                            onClick={() => add(p, 1)}
                          >
                            <AddToCartIcon />
                            <span className={styles.addBtnText}>{t.addShort}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {mode === "home" && <StoreInfo lang={lang} status={settingsStatus} settings={settings} />}
      </main>

      <SiteFooter
        lang={lang}
        currentRoute="storefront"
        cartCount={totalQty}
        settingsStatus={settingsStatus}
        settings={settings}
        flags={flags}
        onOpenCart={() => router.push("/cart")}
        onToggleLanguage={() => setLang(lang === "ar" ? "en" : "ar")}
      />

      <span role="status" className={styles.srOnly}>
        {notice}
      </span>
    </div>
  );
}
