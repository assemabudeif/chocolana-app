"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
import StoreInfo, { CatalogDemoNotice } from "@/components/storefront/StoreInfo";
import {
  DEFAULT_FEATURE_FLAGS,
  normalizeFeatureFlags,
  type FeatureFlags,
} from "@/lib/feature-flags-shared";
import { formatCountForLang } from "@/lib/format";
import { isDemoProduct } from "@/lib/site-seo";
import {
  applyCartDelta,
  applyLocalizedDocumentTitle,
  filterAndSortCatalogProducts,
  formatLocalizedDocumentTitle,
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
import { resolveFulfillmentCopy, type FulfillmentCopyStatus } from "@/lib/store-fulfillment";
import {
  DEFAULT_VARIANT_ID,
  formatVariantLabel,
  getActiveProductVariants,
  getDefaultDisplayVariant,
  getDisplayPricePiasters,
} from "@/lib/variants";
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
    shop: "تصفح التشكيلة",
    ourStory: "عن شيكولانا",
    products: "اختار من تشكيلتنا",
    itemsSuffix: "منتج",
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
    available: "متوفر",
    soldout: "نفد المخزون",
    demoTag: "تجريبي",
    demoPriceNote: "عرض تجريبي",
    heroShowcaseCaption: "عرض تجريبي للتشكيلة • صور من المتجر",
    heroLiveCaption: "مختارات من التشكيلة المتاحة",
    openCategory: "صفحة الفئة",
    saveFav: "أضف للمفضلة",
    savedFav: "في المفضلة",
    viewCartPage: "صفحة السلة",
    fullCheckoutPage: "إتمام الطلب الكامل",
    viewFullPage: "صفحة المنتج",
    add: "أضف للسلة",
    chooseVariant: "اختر الحجم / الحشوة",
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
    hero: "Crafted moments begin with fine chocolate",
    shop: "Explore collection",
    ourStory: "Our story",
    products: "Explore our collection",
    itemsSuffix: "items",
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
    available: "In stock",
    soldout: "Sold out",
    demoTag: "Demo",
    demoPriceNote: "Demo price",
    heroShowcaseCaption: "Assortment Preview • Demo Showcase",
    heroLiveCaption: "Featured from current assortment",
    openCategory: "Category page",
    saveFav: "Save favorite",
    savedFav: "Saved",
    viewCartPage: "View cart page",
    fullCheckoutPage: "Full checkout page",
    viewFullPage: "Full product page",
    add: "Add to cart",
    chooseVariant: "Choose size / filling",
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

function Panel({
  children,
  title,
  close,
  closeLabel,
  busy = false,
}: {
  children: ReactNode;
  title: string;
  close: () => void;
  closeLabel: string;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    const dialog = ref.current;
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={styles.dialog}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
      onClick={(event) => {
        if (event.target === ref.current && !busy) close();
      }}
    >
      <div className={styles.panel}>
        <header className={styles.panelHeader}>
          <h2>{title}</h2>
          <button className={styles.iconButton} aria-label={closeLabel} onClick={close} disabled={busy}>
            ×
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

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

function PerkIcon({ kind }: { kind: string }) {
  switch (kind) {
    case "pickup":
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 9 12 3l9 6v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
          <path d="M9 22V12h6v10" />
        </svg>
      );
    case "delivery":
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 17h4V5H2v12h3" />
          <path d="M14 9h4l4 4v4h-3" />
          <circle cx="7.5" cy="17.5" r="2.5" />
          <circle cx="16.5" cy="17.5" r="2.5" />
        </svg>
      );
    case "cod":
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="20" height="14" x="2" y="5" rx="2" />
          <line x1="2" x2="22" y1="10" y2="10" />
        </svg>
      );
    default:
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
        </svg>
      );
  }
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
  const [panel, setPanel] = useState<"detail" | null>(null);
  const [detail, setDetail] = useState<Product | null>(null);
  const [detailQty, setDetailQty] = useState(1);
  const [detailVariantId, setDetailVariantId] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(false);
  const [detailSlug, setDetailSlug] = useState("");
  const detailRequest = useRef(0);
  const [notice, setNotice] = useState("");
  const fav = useCustomerFavorites();
  const t = copy[lang];
  const name = (p: { nameAr: string; nameEn: string }) => (lang === "ar" ? p.nameAr || p.nameEn : p.nameEn || p.nameAr);
  const money = (value: number) =>
    new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", {
      maximumFractionDigits: 2,
      minimumFractionDigits: 0,
    }).format(value / 100) +
    " " +
    t.currency;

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
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const products = catalog?.products ?? [];
  const hasDemoProducts = products.some(isDemoProduct);
  const heroProduct = products.find((p) => Boolean(p.imageUrl || p.imageUrls?.[0]));
  const heroImageSrc = heroProduct?.imageUrl || heroProduct?.imageUrls?.[0] || "/img/test-catalog/mulki-kunafa.jpg";
  const heroImageIsDemo = !heroProduct || isDemoProduct(heroProduct);
  const selectedCategoryObj = catalog?.categories.find((c) => c.id === category) ?? null;
  const categoryNameMap = new Map((catalog?.categories ?? []).map((c) => [c.id, name(c)]));
  const results = filterAndSortCatalogProducts(products, { categoryId: category, search, sort });
  const totalQty = Object.values(cart).reduce((a, b) => a + b, 0);
  const settings = catalog?.settings;
  const flags = catalog?.flags ? normalizeFeatureFlags(catalog.flags) : DEFAULT_FEATURE_FLAGS;
  const settingsStatus: FulfillmentCopyStatus = loading ? "loading" : loadError || !settings ? "error" : "ready";
  const fulfillmentCopy = resolveFulfillmentCopy(lang, settingsStatus, settings);
  const detailVariants = detail ? getActiveProductVariants(detail) : [];
  const selectedDetailVariant = detail
    ? detailVariants.find((v) => v.id === detailVariantId) ?? getDefaultDisplayVariant(detail)
    : null;
  const detailMaxAdd = detail && selectedDetailVariant ? getMaxAddableQty(cart, detail, selectedDetailVariant.id) : 0;
  const selectedDetailQty = detailMaxAdd > 0 ? Math.min(Math.max(1, detailQty), detailMaxAdd) : 1;

  function add(product: Product, qty = 1, variantId?: string | null) {
    const resolvedVariant = variantId ?? getDefaultDisplayVariant(product).id;
    const updated = applyCartDelta(cart, product, qty, resolvedVariant);
    setCart(updated);
    writeStoredCart(updated);
    if (!isMockOnlyProduct(product)) {
      setNotice(name(product) + " · " + t.cart);
    }
  }

  async function showDetail(slug: string) {
    const request = ++detailRequest.current;
    setPanel("detail");
    setDetail(null);
    setDetailQty(1);
    setDetailVariantId("");
    setDetailSlug(slug);
    setDetailError(false);
    setDetailLoading(true);
    try {
      const result = await api<{ product: Product }>("/api/products/by-id/" + encodeURIComponent(slug));
      if (request === detailRequest.current) {
        setDetail(result.product);
        setDetailVariantId(getDefaultDisplayVariant(result.product).id);
      }
    } catch {
      if (request === detailRequest.current) setDetailError(true);
    } finally {
      if (request === detailRequest.current) setDetailLoading(false);
    }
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

        {mode === "home" && <section className={styles.hero}>
          <div className={styles.heroBody}>
            <span className={styles.eyebrowPill}>{t.badgePill}</span>
            <h1>{t.hero}</h1>
            <p className={styles.heroLead}>{fulfillmentCopy.heroText}</p>
            <div className={styles.heroActions}>
              <a href="#catalog" className={styles.primary}>
                <span>{t.shop}</span>
                <span aria-hidden="true">{lang === "ar" ? "←" : "→"}</span>
              </a>
              <a href="#about" className={styles.secondary}>
                {t.ourStory}
              </a>
            </div>
          </div>

          <div className={styles.heroShowcase}>
            <div className={styles.heroMedia}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={heroImageSrc}
                alt={heroProduct ? name(heroProduct) : t.heroShowcaseCaption}
              />
              <span className={styles.heroMediaBadge}>
                {heroImageIsDemo ? t.heroShowcaseCaption : t.heroLiveCaption}
              </span>
            </div>
          </div>
        </section>}

        <section id="delivery" className={styles.perksBar} aria-label={t.tagline2}>
          {fulfillmentCopy.perks.map((perk) => (
            <div key={perk.key} className={styles.perkItem}>
              <span className={styles.perkIcon}>
                <PerkIcon kind={perk.key} />
              </span>
              <span className={styles.perkLabel}>{perk.label}</span>
            </div>
          ))}
        </section>

        <section id="catalog" className={styles.catalog} data-nosnippet={!catalog || hasDemoProducts ? "" : undefined}>
          <div className={styles.sectionHeading}>
            <div>
              <p className={styles.eyebrow}>{t.catalog}</p>
              <div className={styles.headingRow}>
                {mode === "shop" ? <h1>{t.products}</h1> : <h2>{t.products}</h2>}
                {!loading && !loadError && (
                  <span className={styles.countBadge}>
                    {`${formatCountForLang(results.length, lang)} ${t.itemsSuffix}`}
                  </span>
                )}
              </div>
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
                  className={styles.detailsBtn}
                  style={{ alignSelf: "center", paddingInline: 8 }}
                >
                  {t.openCategory} {lang === "ar" ? "←" : "→"}
                </Link>
              )}
            </div>
          )}

          {hasDemoProducts && <CatalogDemoNotice lang={lang} />}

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
                const isDemo = isDemoProduct(p);
                const discountPct =
                  p.compareAtPiasters && p.compareAtPiasters > p.pricePiasters
                    ? Math.round(((p.compareAtPiasters - p.pricePiasters) / p.compareAtPiasters) * 100)
                    : 0;
                return (
                  <article key={p.id} className={styles.card}>
                    <div className={styles.cardMedia}>
                      <button className={styles.productImageButton} aria-label={name(p) + " — " + t.view} onClick={() => void showDetail(p.id)}>
                        <ProductImage product={p} label={name(p)} />
                      </button>
                      <span className={p.stock > 0 ? styles.stockBadge : styles.soldBadge}>{p.stock > 0 ? t.available : t.soldout}</span>
                      <div className={styles.endBadges}>
                        {isDemo && <span className={styles.demoBadge}>{t.demoTag}</span>}
                        {discountPct > 0 && (
                          <span className={styles.saleBadge}>-{formatCountForLang(discountPct, lang)}%</span>
                        )}
                      </div>
                    </div>
                    <div className={styles.cardBody}>
                      {categoryNameMap.get(p.categoryId) && (
                        <p className={styles.cardCategory}>{categoryNameMap.get(p.categoryId)}</p>
                      )}
                      <Link href={`/product/${encodeURIComponent(p.id)}`} className={styles.productName}>
                        {name(p)}
                      </Link>
                      {(lang === "ar" ? p.descriptionAr || p.descriptionEn : p.descriptionEn || p.descriptionAr)?.trim() && (
                        <p className={styles.cardDesc}>
                          {(lang === "ar" ? p.descriptionAr || p.descriptionEn : p.descriptionEn || p.descriptionAr).trim()}
                        </p>
                      )}
                      <div className={styles.priceRow} style={{ marginTop: "auto" }}>
                        <div className={styles.priceGroup}>
                          <div className={styles.price}>
                            {money(getDisplayPricePiasters(p))}
                            {p.compareAtPiasters && p.compareAtPiasters > getDisplayPricePiasters(p) ? <del>{money(p.compareAtPiasters)}</del> : null}
                          </div>
                          {isDemo && <small className={styles.demoPriceTag}>{t.demoPriceNote}</small>}
                        </div>
                        <div style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                          {flags.customerAccounts && (
                            <button
                              type="button"
                              className={styles.detailsBtn}
                              disabled={!fav.authReady || fav.loading}
                              aria-pressed={fav.isFavorite(p.id)}
                              aria-label={`${name(p)} — ${fav.isFavorite(p.id) ? t.savedFav : t.saveFav}`}
                              onClick={() => void fav.toggleFavorite(p.id)}
                            >
                              {fav.isFavorite(p.id) ? "♥" : "♡"}
                            </button>
                          )}
                          <button type="button" className={styles.detailsBtn} onClick={() => void showDetail(p.id)}>
                            {t.view}
                          </button>
                        </div>
                      </div>
                      <button
                        className={`${styles.primary} ${styles.cardAddBtn}`}
                        disabled={getMaxAddableQty(cart, p, getDefaultDisplayVariant(p).id) === 0}
                        onClick={() => add(p, 1, getDefaultDisplayVariant(p).id)}
                      >
                        {t.add}
                      </button>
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

      {panel === "detail" && (
        <Panel
          title={detail ? name(detail) : t.view}
          closeLabel={t.close}
          close={() => {
            ++detailRequest.current;
            setPanel(null);
          }}
        >
          {detailLoading ? (
            <p>{t.loading}</p>
          ) : detailError ? (
            <div role="alert">
              {t.unavailable}{" "}
              <button className={styles.secondary} onClick={() => void showDetail(detailSlug)}>
                {t.retry}
              </button>
            </div>
          ) : (
            detail && (
              <div className={styles.detail}>
                <ProductImage product={detail} label={name(detail)} />
                <p>{lang === "ar" ? detail.descriptionAr : detail.descriptionEn}</p>
                <strong className={styles.price}>
                  {money(selectedDetailVariant ? selectedDetailVariant.pricePiasters : detail.pricePiasters)}
                </strong>
                <p className={(selectedDetailVariant ? selectedDetailVariant.stock : detail.stock) > 0 ? styles.inStock : styles.soldout}>
                  {(selectedDetailVariant ? selectedDetailVariant.stock : detail.stock) > 0 ? t.available : t.soldout}
                </p>
                {(detailVariants.length > 1 ||
                  (detailVariants[0] &&
                    (detailVariants[0].fillingAr || detailVariants[0].fillingEn || detailVariants[0].id !== DEFAULT_VARIANT_ID))) &&
                  selectedDetailVariant && (
                    <div>
                      <span style={{ fontWeight: 700, fontSize: "0.9rem", display: "block", marginBottom: 6 }}>
                        {t.chooseVariant}
                      </span>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        {detailVariants.map((v) => {
                          const selected = v.id === selectedDetailVariant.id;
                          return (
                            <button
                              key={v.id}
                              type="button"
                              className={selected ? styles.primary : styles.secondary}
                              aria-pressed={selected}
                              onClick={() => {
                                setDetailVariantId(v.id);
                                setDetailQty(1);
                              }}
                            >
                              {formatVariantLabel(lang, v) || v.sku} · {money(v.pricePiasters)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                <div className={styles.detailQtyRow}>
                  <span style={{ fontWeight: 700, fontSize: "0.92rem" }}>{t.qty}</span>
                  <div className={styles.quantity}>
                    <button
                      type="button"
                      aria-label={t.minus}
                      disabled={detailMaxAdd <= 0 || selectedDetailQty <= 1}
                      onClick={() => setDetailQty(Math.max(1, selectedDetailQty - 1))}
                    >
                      −
                    </button>
                    <span>{formatCountForLang(selectedDetailQty, lang)}</span>
                    <button
                      type="button"
                      aria-label={t.plus}
                      disabled={detailMaxAdd <= 0 || selectedDetailQty >= detailMaxAdd}
                      onClick={() => setDetailQty(Math.min(detailMaxAdd, selectedDetailQty + 1))}
                    >
                      +
                    </button>
                  </div>
                </div>
                <p className={styles.detailLimitHint}>{t.quantityLimit}</p>
                <button
                  className={styles.primary}
                  disabled={detailMaxAdd <= 0}
                  onClick={() => {
                    add(detail, selectedDetailQty, selectedDetailVariant?.id);
                    setDetailQty(1);
                  }}
                >
                  {t.add}
                </button>
                <Link className={styles.secondary} href="/cart" onClick={() => setPanel(null)}>
                  {t.cart} ({formatCountForLang(totalQty, lang)})
                </Link>
                <Link className={styles.secondary} href={`/product/${encodeURIComponent(detail.id)}`} onClick={() => setPanel(null)}>
                  {t.viewFullPage}
                </Link>
              </div>
            )
          )}
        </Panel>
      )}
    </div>
  );
}
