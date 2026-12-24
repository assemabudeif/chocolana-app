"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
import { useToast } from "@/components/shared/ToastProvider";
import {
  DEFAULT_FEATURE_FLAGS,
  normalizeFeatureFlags,
  type FeatureFlags,
} from "@/lib/feature-flags-shared";
import { formatCountForLang } from "@/lib/format";
import {
  collectProductImages,
  resolveProductBadges,
  resolveProductFulfillmentSection,
  selectRelatedProducts,
  type StockBadgeTone,
} from "@/lib/product-detail-helpers";
import {
  applyCartDelta,
  applyLocalizedDocumentTitle,
  cleanStorefrontText,
  formatLocalizedDocumentTitle,
  formatMoney,
  getMaxAddableQty,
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
import {
  getCartLimitToastMessage,
  getFavoriteToastPayload,
  makeCartAddedToast,
  toastCopy,
} from "@/lib/toast-copy";
import { useCustomerFavorites } from "@/lib/use-customer-favorites";
import type { Product } from "@/lib/types";
import styles from "./RouteShell.module.css";

const copy = {
  ar: {
    home: "الرئيسية",
    shop: "المتجر",
    loading: "بنجهّز تفاصيل المنتج…",
    notFound: "المنتج غير متاح حاليًا أو تم حذفه.",
    backToShop: "اتفرج على التشكيلة",
    demo: "عرض تجريبي — سعر وصورة لأغراض العرض",
    addToCart: "أضف للسلة",
    added: "تمت الإضافة للسلة",
    viewCart: "عرض السلة",
    saveFav: "أضف للمفضلة",
    savedFav: "في المفضلة",
    share: "شارك المنتج",
    qtyLabel: "الكمية",
    minus: "تقليل الكمية",
    plus: "زيادة الكمية",
    stickyAdd: "إضافة سريعة للسلة",
    stickyMinus: "تقليل الكمية من الشريط السريع",
    stickyPlus: "زيادة الكمية من الشريط السريع",
    limitNote: "الحد الأقصى ١٠ قطع للمنتج و٣٠ قطعة في الطلب.",
    descriptionHeading: "الوصف",
    relatedHeading: "منتجات من نفس القسم",
  },
  en: {
    home: "Home",
    shop: "Shop",
    loading: "Loading product details…",
    notFound: "This product is currently unavailable.",
    backToShop: "Browse the collection",
    demo: "Demo preview — sample price and photo",
    addToCart: "Add to cart",
    added: "Added to cart",
    viewCart: "View cart",
    saveFav: "Add to favorites",
    savedFav: "Saved in favorites",
    share: "Share product",
    qtyLabel: "Quantity",
    minus: "Decrease quantity",
    plus: "Increase quantity",
    stickyAdd: "Quick add to cart",
    stickyMinus: "Decrease quantity from quick bar",
    stickyPlus: "Increase quantity from quick bar",
    limitNote: "Maximum 10 units per product and 30 per order.",
    descriptionHeading: "Description",
    relatedHeading: "More from this category",
  },
} as const;

function ProductMediaFallback() {
  return (
    <span className={styles.mediaFallback} aria-hidden="true">
      <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="5" width="16" height="14" rx="3" />
        <path d="M4 10h16" />
        <path d="M12 5v14" />
        <path d="M8 5v5" />
        <path d="M16 5v5" />
      </svg>
    </span>
  );
}

function stockBadgeClass(tone: StockBadgeTone): string {
  if (tone === "soldout") return styles.soldPill;
  if (tone === "warning") return styles.warningPill;
  if (tone === "neutral") return styles.neutralPill;
  return styles.pill;
}

function RelatedThumb({ src, alt }: { src?: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={styles.relatedThumb}>
      {isSafeImageUrl(src) && !failed ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={src} alt={alt} onError={() => setFailed(true)} />
      ) : (
        <ProductMediaFallback />
      )}
    </div>
  );
}

export default function ProductDetailShell({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const [lang, setLang] = useState<Lang>("ar");
  const langRef = useRef<Lang>("ar");
  langRef.current = lang;

  const [product, setProduct] = useState<Product | null>(null);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [cart, setCart] = useState<CartMap>({});
  const [settings, setSettings] = useState<StoreFulfillmentSettings | null>(null);
  const [settingsStatus, setSettingsStatus] = useState<FulfillmentCopyStatus>("loading");
  const [flags, setFlags] = useState<FeatureFlags>(DEFAULT_FEATURE_FLAGS);
  const [addedNote, setAddedNote] = useState(false);
  const [qty, setQty] = useState(1);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const touchStartX = useRef<number | null>(null);
  const fav = useCustomerFavorites();

  useEffect(() => {
    setLang(readStoredLang());
    setCart(readStoredCart());

    const syncCart = () => setCart(readStoredCart());
    window.addEventListener("storage", syncCart);
    window.addEventListener("chocolana-cart-updated", syncCart);
    return () => {
      window.removeEventListener("storage", syncCart);
      window.removeEventListener("chocolana-cart-updated", syncCart);
    };
  }, []);

  const loadProductPage = useCallback(async () => {
    setLoading(true);
    setError(false);
    setAddedNote(false);
    setQty(1);
    setActiveImageIdx(0);
    setFailedUrls([]);

    const [productRes, settingsRes, catalogRes] = await Promise.allSettled([
      fetch(`/api/products/by-id/${encodeURIComponent(id)}`, { cache: "no-store" }),
      fetch("/api/settings", { cache: "no-store" }),
      fetch("/api/catalog", { cache: "no-store" }),
    ]);

    if (productRes.status === "fulfilled" && productRes.value.ok) {
      const data = (await productRes.value.json()) as { product: Product };
      setProduct(data.product);
      setLoading(false);
    } else {
      setProduct(null);
      setError(true);
      setLoading(false);
    }

    if (settingsRes.status === "fulfilled" && settingsRes.value.ok) {
      const data = (await settingsRes.value.json()) as {
        settings?: StoreFulfillmentSettings;
        flags?: Partial<FeatureFlags>;
      };
      setFlags(normalizeFeatureFlags(data.flags));
      if (data.settings) {
        setSettings(data.settings);
        setSettingsStatus("ready");
      } else {
        setSettingsStatus("error");
      }
    } else {
      setSettingsStatus("error");
    }

    if (catalogRes.status === "fulfilled" && catalogRes.value.ok) {
      const data = (await catalogRes.value.json().catch(() => null)) as {
        products?: Product[];
      } | null;
      setCatalogProducts(Array.isArray(data?.products) ? data.products : []);
    }
  }, [id]);

  useEffect(() => {
    void loadProductPage();
  }, [loadProductPage]);

  const t = copy[lang];
  const totalQty = Object.values(cart).reduce((a, b) => a + b, 0);
  const rawTitle = product ? (lang === "ar" ? product.nameAr || product.nameEn : product.nameEn || product.nameAr) : id;
  const title = product ? cleanStorefrontText(rawTitle) || rawTitle : id;
  const rawDesc = product
    ? lang === "ar"
      ? product.descriptionAr || product.descriptionEn
      : product.descriptionEn || product.descriptionAr
    : "";
  const desc = cleanStorefrontText(rawDesc.trim());
  const isFav = Boolean(product && fav.isFavorite(product.id));
  const maxAddable = product ? getMaxAddableQty(cart, product) : 0;
  const effectiveQty = maxAddable > 0 ? Math.min(Math.max(1, qty), maxAddable) : 1;

  const images = useMemo(() => collectProductImages(product), [product]);
  const safeImageIdx = images.length > 0 ? Math.min(activeImageIdx, images.length - 1) : 0;
  const currentImageUrl = images[safeImageIdx] ?? null;
  const currentImageFailed = currentImageUrl ? failedUrls.includes(currentImageUrl) : true;

  const badges = useMemo(
    () => (product ? resolveProductBadges(product, settings, lang) : null),
    [lang, product, settings],
  );
  const fulfillmentSection = useMemo(
    () => resolveProductFulfillmentSection(lang, settingsStatus, settings),
    [lang, settings, settingsStatus],
  );
  const relatedProducts = useMemo(
    () => selectRelatedProducts(catalogProducts, product, 4),
    [catalogProducts, product],
  );
  const inquiry = useMemo(
    () =>
      resolveCatalogInquiryState({
        lang,
        status: settingsStatus,
        settings,
        productName: title,
        isDemoItem: product ? isDemoProduct(product) : true,
      }),
    [lang, product, settings, settingsStatus, title],
  );

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    writeStoredLang(lang);
    return applyLocalizedDocumentTitle(formatLocalizedDocumentTitle("product", lang, product ? title : undefined));
  }, [lang, product, title]);

  function markImageFailed(url: string) {
    setFailedUrls((prev) => (prev.includes(url) ? prev : [...prev, url]));
  }

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (images.length <= 1) return;
    touchStartX.current = event.changedTouches[0]?.clientX ?? null;
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    if (images.length <= 1 || touchStartX.current === null) return;
    const endX = event.changedTouches[0]?.clientX ?? touchStartX.current;
    const diff = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(diff) < 40) return;

    const dirSign = lang === "ar" ? -1 : 1;
    const step = diff * dirSign < 0 ? 1 : -1;
    setActiveImageIdx((prev) => (prev + step + images.length) % images.length);
  }

  function handleAddToCart() {
    if (!product) return;
    if (maxAddable <= 0) {
      const limitMsg = getCartLimitToastMessage(cart, product, lang);
      if (limitMsg) toast.error(limitMsg);
      return;
    }
    const before = cart[product.id] ?? 0;
    const updated = applyCartDelta(cart, product, effectiveQty);
    const after = updated[product.id] ?? 0;
    setCart(updated);
    writeStoredCart(updated);
    setQty(1);
    if (after > before) {
      setAddedNote(true);
      const { message, action } = makeCartAddedToast(lang, () => router.push("/cart"));
      toast.success(message, { action });
    } else {
      const limitMsg = getCartLimitToastMessage(cart, product, lang);
      if (limitMsg) toast.error(limitMsg);
    }
  }

  async function handleShareProduct() {
    if (!product || typeof window === "undefined") return;
    const url = window.location.href;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
      }
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        toast.success(toastCopy.share.copied[lang]);
      } else {
        toast.error(toastCopy.share.failed[lang]);
      }
    } catch {
      toast.error(toastCopy.share.failed[lang]);
    }
  }

  function handleToggleFavorite() {
    if (!product) return;
    void fav.toggleFavorite(product.id).then((outcome) => {
      const feedback = getFavoriteToastPayload(outcome, langRef.current);
      if (feedback) toast.showToast(feedback);
    });
  }

  const showStickyBar = Boolean(!loading && product);

  return (
    <div
      className={`${styles.page} ${showStickyBar ? styles.pageWithStickyBar : ""}`}
      lang={lang}
      dir={lang === "ar" ? "rtl" : "ltr"}
    >
      <SiteHeader
        lang={lang}
        currentRoute="product"
        cartCount={totalQty}
        settingsStatus={settingsStatus}
        settings={settings}
        flags={flags}
        onToggleLanguage={() => setLang(lang === "ar" ? "en" : "ar")}
      />

      <main className={`${styles.container} ${styles.main}`}>
        <nav className={styles.breadcrumb} aria-label={t.shop}>
          <Link href="/">{t.home}</Link>
          <span aria-hidden="true">/</span>
          <Link href="/shop">{t.shop}</Link>
          {product && (
            <>
              <span aria-hidden="true">/</span>
              <span>{title}</span>
            </>
          )}
        </nav>

        <section className={styles.card}>
          {loading && (
            <div className={styles.detailGrid} role="status" aria-label={t.loading}>
              <div className={`${styles.skeletonBlock} ${styles.skeletonMedia}`} />
              <div>
                <div className={`${styles.skeletonBlock} ${styles.skeletonLineLg}`} />
                <div className={`${styles.skeletonBlock} ${styles.skeletonLineMd}`} />
                <div className={`${styles.skeletonBlock} ${styles.skeletonLineSm}`} />
                <div className={`${styles.skeletonBlock} ${styles.skeletonLineSm}`} />
                <div className={`${styles.skeletonBlock} ${styles.skeletonBtn}`} />
              </div>
            </div>
          )}

          {!loading && (error || !product) && (
            <div className={styles.empty}>
              <p>{t.notFound}</p>
              <Link href="/shop" className={styles.primaryBtn}>
                {t.backToShop}
              </Link>
            </div>
          )}

          {!loading && product && badges && (
            <div className={styles.detailGrid}>
              <div className={styles.galleryColumn}>
                <div
                  className={styles.mediaFrame}
                  onTouchStart={handleTouchStart}
                  onTouchEnd={handleTouchEnd}
                >
                  {currentImageUrl && !currentImageFailed ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={currentImageUrl}
                      alt={title}
                      onError={() => markImageFailed(currentImageUrl)}
                    />
                  ) : (
                    <ProductMediaFallback />
                  )}
                </div>

                {images.length > 1 && (
                  <div className={styles.thumbsRow} role="group" aria-label={title}>
                    {images.map((src, idx) => (
                      <button
                        key={src}
                        type="button"
                        className={styles.thumbBtn}
                        aria-current={idx === safeImageIdx ? "true" : undefined}
                        aria-label={`${title} — ${formatCountForLang(idx + 1, lang)}`}
                        onClick={() => setActiveImageIdx(idx)}
                      >
                        {!failedUrls.includes(src) ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img src={src} alt="" onError={() => markImageFailed(src)} />
                        ) : (
                          <ProductMediaFallback />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                {(!inquiry.isInquiryOnly || badges.stockTone === "soldout") && (
                  <div className={styles.badges}>
                    <span className={stockBadgeClass(badges.stockTone)}>
                      {inquiry.isInquiryOnly
                        ? lang === "ar"
                          ? "غير متاح"
                          : "Unavailable"
                        : badges.stockLabel}
                    </span>
                    {!inquiry.isInquiryOnly && badges.discountLabel && (
                      <span className={styles.salePill}>{badges.discountLabel}</span>
                    )}
                  </div>
                )}

                <h1 className={styles.title}>{title}</h1>
                {inquiry.isInquiryOnly ? (
                  <p className={styles.desc} style={{ marginBottom: 14 }}>{inquiry.priceNote}</p>
                ) : (
                  <>
                    <p className={styles.price}>
                      {formatMoney(lang, product.pricePiasters)}
                      {product.compareAtPiasters && product.compareAtPiasters > product.pricePiasters ? (
                        <del>{formatMoney(lang, product.compareAtPiasters)}</del>
                      ) : null}
                    </p>
                    <div className={styles.detailQtyRow}>
                      <span className={styles.detailQtyLabel}>{t.qtyLabel}</span>
                      <div className={styles.qtyControls}>
                        <button
                          type="button"
                          aria-label={t.minus}
                          disabled={maxAddable <= 0 || effectiveQty <= 1}
                          onClick={() => setQty(Math.max(1, effectiveQty - 1))}
                        >
                          −
                        </button>
                        <span>{formatCountForLang(effectiveQty, lang)}</span>
                        <button
                          type="button"
                          aria-label={t.plus}
                          disabled={maxAddable <= 0 || effectiveQty >= maxAddable}
                          onClick={() => setQty(Math.min(maxAddable, effectiveQty + 1))}
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <p className={styles.desc} style={{ marginTop: -6, fontSize: "0.84rem" }}>
                      {t.limitNote}
                    </p>
                  </>
                )}

                {fav.error === "limit" && <p className={styles.alert}>{toastCopy.favorites.limit[lang]}</p>}

                <div className={styles.actions}>
                  {inquiry.isInquiryOnly ? (
                    inquiry.whatsappUrl && (
                      <a
                        href={inquiry.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={styles.primaryBtn}
                      >
                        {inquiry.buttonLabel}
                      </a>
                    )
                  ) : (
                    <>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        disabled={maxAddable <= 0}
                        onClick={handleAddToCart}
                      >
                        {addedNote ? `${t.added} (${formatCountForLang(cart[product.id] ?? 0, lang)})` : t.addToCart}
                      </button>
                      <Link href="/cart" className={styles.secondaryBtn}>
                        {t.viewCart}
                      </Link>
                    </>
                  )}
                  {flags.customerAccounts && (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      disabled={!fav.authReady || fav.loading}
                      aria-pressed={isFav}
                      onClick={handleToggleFavorite}
                    >
                      {isFav ? t.savedFav : t.saveFav}
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => void handleShareProduct()}
                  >
                    {t.share}
                  </button>
                </div>

                {desc.length > 0 && (
                  <div className={styles.detailSection}>
                    <h2 className={styles.sectionHeading}>{t.descriptionHeading}</h2>
                    <p className={styles.desc} style={{ marginBottom: 0 }}>
                      {desc}
                    </p>
                  </div>
                )}

                {!inquiry.isInquiryOnly ? (
                  <div className={styles.fulfillmentCard}>
                    <h2 className={styles.sectionHeading} style={{ marginBottom: 2 }}>
                      {fulfillmentSection.heading}
                    </h2>
                    <p>{fulfillmentSection.fulfillmentNote}</p>
                    <p>{fulfillmentSection.pickupAddress}</p>
                    {fulfillmentSection.deliveryLabel && <p>{fulfillmentSection.deliveryLabel}</p>}
                    {fulfillmentSection.paymentLabel && <p>{fulfillmentSection.paymentLabel}</p>}
                    <a href={fulfillmentSection.phoneHref} dir="ltr">
                      {fulfillmentSection.phoneDisplay}
                    </a>
                  </div>
                ) : (
                  <div className={styles.fulfillmentCard}>
                    <h2 className={styles.sectionHeading} style={{ marginBottom: 2 }}>
                      {lang === "ar" ? "للاستفسار عن التوفر" : "Availability enquiries"}
                    </h2>
                    <p>{fulfillmentSection.fulfillmentNote}</p>
                    <p>{fulfillmentSection.pickupAddress}</p>
                    <a href={fulfillmentSection.phoneHref} dir="ltr">
                      {fulfillmentSection.phoneDisplay}
                    </a>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {!loading && relatedProducts.length > 0 && (
          <section className={`${styles.card} ${styles.relatedCardWrap}`}>
            <h2 className={styles.sectionHeading}>{t.relatedHeading}</h2>
            <div className={styles.grid}>
              {relatedProducts.map((item) => {
                const rawItemTitle =
                  lang === "ar" ? item.nameAr || item.nameEn : item.nameEn || item.nameAr;
                const itemTitle = cleanStorefrontText(rawItemTitle) || rawItemTitle;
                const itemImg = item.imageUrl || item.imageUrls?.[0];
                const relInquiry = resolveCatalogInquiryState({
                  lang,
                  status: settingsStatus,
                  settings,
                  productName: itemTitle,
                  isDemoItem: isDemoProduct(item),
                });
                return (
                  <article key={item.id} className={styles.relatedCard}>
                    <Link href={`/product/${encodeURIComponent(item.id)}`}>
                      <RelatedThumb src={itemImg} alt={itemTitle} />
                    </Link>
                    <Link href={`/product/${encodeURIComponent(item.id)}`}>
                      <strong>{itemTitle}</strong>
                    </Link>
                    {relInquiry.isInquiryOnly ? (
                      <p className={styles.desc} style={{ margin: 0, fontSize: "0.86rem" }}>
                        {relInquiry.priceNote}
                      </p>
                    ) : (
                      <p className={styles.price} style={{ margin: 0, fontSize: "1.08rem" }}>
                        {formatMoney(lang, item.pricePiasters)}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {showStickyBar && product && (!inquiry.isInquiryOnly || inquiry.whatsappUrl) && (
        <div className={styles.stickyBar} data-pdp-sticky="true">
          {inquiry.isInquiryOnly && inquiry.whatsappUrl ? (
            <>
              <div className={styles.stickyMeta}>
                <span className={styles.desc} style={{ margin: 0, fontSize: "0.84rem" }}>
                  {inquiry.priceNote}
                </span>
              </div>
              <div className={styles.stickyControls}>
                <a
                  href={inquiry.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.stickyAddBtn}
                >
                  {inquiry.buttonLabel}
                </a>
              </div>
            </>
          ) : (
            <>
              <div className={styles.stickyMeta}>
                <span className={styles.stickyPrice}>{formatMoney(lang, product.pricePiasters)}</span>
              </div>
              <div className={styles.stickyControls}>
                <div className={styles.qtyControls}>
                  <button
                    type="button"
                    aria-label={t.stickyMinus}
                    disabled={maxAddable <= 0 || effectiveQty <= 1}
                    onClick={() => setQty(Math.max(1, effectiveQty - 1))}
                  >
                    −
                  </button>
                  <span>{formatCountForLang(effectiveQty, lang)}</span>
                  <button
                    type="button"
                    aria-label={t.stickyPlus}
                    disabled={maxAddable <= 0 || effectiveQty >= maxAddable}
                    onClick={() => setQty(Math.min(maxAddable, effectiveQty + 1))}
                  >
                    +
                  </button>
                </div>
                <button
                  type="button"
                  className={styles.stickyAddBtn}
                  aria-label={t.stickyAdd}
                  disabled={maxAddable <= 0}
                  onClick={handleAddToCart}
                >
                  {t.addToCart}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <SiteFooter
        lang={lang}
        currentRoute="storefront"
        cartCount={totalQty}
        settingsStatus={settingsStatus}
        settings={settings}
        flags={flags}
        onToggleLanguage={() => setLang(lang === "ar" ? "en" : "ar")}
      />
    </div>
  );
}
