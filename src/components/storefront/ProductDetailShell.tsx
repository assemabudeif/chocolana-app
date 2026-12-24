"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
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
import { type FulfillmentCopyStatus, type StoreFulfillmentSettings } from "@/lib/store-fulfillment";
import { useCustomerFavorites } from "@/lib/use-customer-favorites";
import type { Product } from "@/lib/types";
import {
  DEFAULT_VARIANT_ID,
  formatVariantLabel,
  getActiveProductVariants,
  getDefaultDisplayVariant,
  makeCartKey,
} from "@/lib/variants";
import styles from "./RouteShell.module.css";

const copy = {
  ar: {
    home: "الرئيسية",
    shop: "المتجر",
    loading: "بنجهّز تفاصيل المنتج…",
    notFound: "المنتج غير متاح حاليًا أو تم حذفه.",
    backToShop: "اتفرج على التشكيلة",
    available: "متوفر",
    soldout: "نفد المخزون",
    demo: "عرض تجريبي — سعر وصورة لأغراض العرض",
    addToCart: "أضف للسلة",
    added: "تمت الإضافة للسلة",
    viewCart: "عرض السلة",
    saveFav: "أضف للمفضلة",
    savedFav: "في المفضلة",
    favLimit: "الحد الأقصى للمفضلة ١٠٠ منتج.",
    variantLabel: "اختر الحجم / الحشوة",
    qtyLabel: "الكمية",
    minus: "تقليل الكمية",
    plus: "زيادة الكمية",
    limitNote: "الحد الأقصى ١٠ قطع للمنتج و٣٠ قطعة في الطلب.",
  },
  en: {
    home: "Home",
    shop: "Shop",
    loading: "Loading product details…",
    notFound: "This product is currently unavailable.",
    backToShop: "Browse the collection",
    available: "In stock",
    soldout: "Sold out",
    demo: "Demo preview — sample price and photo",
    addToCart: "Add to cart",
    added: "Added to cart",
    viewCart: "View cart",
    saveFav: "Add to favorites",
    savedFav: "Saved in favorites",
    favLimit: "Favorites limit is 100 items.",
    variantLabel: "Choose size / filling",
    qtyLabel: "Quantity",
    minus: "Decrease quantity",
    plus: "Increase quantity",
    limitNote: "Maximum 10 units per product and 30 per order.",
  },
} as const;

export default function ProductDetailShell({ id }: { id: string }) {
  const [lang, setLang] = useState<Lang>("ar");
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [cart, setCart] = useState<CartMap>({});
  const [settings, setSettings] = useState<StoreFulfillmentSettings | null>(null);
  const [settingsStatus, setSettingsStatus] = useState<FulfillmentCopyStatus>("loading");
  const [flags, setFlags] = useState<FeatureFlags>(DEFAULT_FEATURE_FLAGS);
  const [addedNote, setAddedNote] = useState(false);
  const [qty, setQty] = useState(1);
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [imgFailed, setImgFailed] = useState(false);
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

  const t = copy[lang];
  const totalQty = Object.values(cart).reduce((a, b) => a + b, 0);
  const title = product ? (lang === "ar" ? product.nameAr || product.nameEn : product.nameEn || product.nameAr) : id;
  const desc = product
    ? lang === "ar"
      ? product.descriptionAr || product.descriptionEn
      : product.descriptionEn || product.descriptionAr
    : "";
  const isFav = Boolean(product && fav.isFavorite(product.id));
  const variants = product ? getActiveProductVariants(product) : [];
  const selectedVariant = product
    ? variants.find((v) => v.id === selectedVariantId) ?? getDefaultDisplayVariant(product)
    : null;
  const activePrice = selectedVariant ? selectedVariant.pricePiasters : product?.pricePiasters ?? 0;
  const activeCompare = selectedVariant ? selectedVariant.compareAtPiasters : product?.compareAtPiasters ?? null;
  const activeStock = selectedVariant ? (selectedVariant.active ? selectedVariant.stock : 0) : product?.stock ?? 0;
  const maxAddable = product && selectedVariant ? getMaxAddableQty(cart, product, selectedVariant.id) : 0;
  const effectiveQty = maxAddable > 0 ? Math.min(Math.max(1, qty), maxAddable) : 1;
  const showVariantPicker =
    variants.length > 1 ||
    (variants.length === 1 &&
      Boolean(variants[0].fillingAr || variants[0].fillingEn || variants[0].id !== DEFAULT_VARIANT_ID));
  const currentInCartQty =
    product && selectedVariant
      ? (cart[makeCartKey(product.id, selectedVariant.id)] ?? 0) +
        (selectedVariant.id === DEFAULT_VARIANT_ID ? (cart[product.id] ?? 0) : 0)
      : 0;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    writeStoredLang(lang);
    return applyLocalizedDocumentTitle(formatLocalizedDocumentTitle("product", lang, product ? title : undefined));
  }, [lang, product, title]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    setQty(1);
    setImgFailed(false);

    fetch(`/api/products/by-id/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Not found");
        return (await res.json()) as { product: Product };
      })
      .then((data) => {
        if (!active) return;
        setProduct(data.product);
        setSelectedVariantId(getDefaultDisplayVariant(data.product).id);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError(true);
        setLoading(false);
      });

    fetch("/api/settings", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Settings failed");
        return (await res.json()) as { settings?: StoreFulfillmentSettings; flags?: Partial<FeatureFlags> };
      })
      .then((data) => {
        if (!active) return;
        setFlags(normalizeFeatureFlags(data.flags));
        if (data.settings) {
          setSettings(data.settings);
          setSettingsStatus("ready");
        } else {
          setSettingsStatus("error");
        }
      })
      .catch(() => {
        if (active) setSettingsStatus("error");
      });

    return () => {
      active = false;
    };
  }, [id]);

  function handleAddToCart() {
    if (!product || !selectedVariant || maxAddable <= 0) return;
    const updated = applyCartDelta(cart, product, effectiveQty, selectedVariant.id);
    setCart(updated);
    writeStoredCart(updated);
    setQty(1);
    setAddedNote(true);
  }

  return (
    <div className={styles.page} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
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
          {loading && <p role="status">{t.loading}</p>}
          {!loading && (error || !product) && (
            <div className={styles.empty}>
              <p>{t.notFound}</p>
              <Link href="/shop" className={styles.primaryBtn}>
                {t.backToShop}
              </Link>
            </div>
          )}

          {!loading && product && (
            <div className={styles.detailGrid}>
              <div className={styles.mediaFrame}>
                {isSafeImageUrl(product.imageUrl || product.imageUrls?.[0]) && !imgFailed ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={(product.imageUrl || product.imageUrls?.[0]) as string} alt={title} onError={() => setImgFailed(true)} />
                ) : (
                  <span>◆</span>
                )}
              </div>

              <div>
                <div className={styles.badges}>
                  <span className={activeStock > 0 ? styles.pill : styles.soldPill}>
                    {activeStock > 0 ? t.available : t.soldout}
                  </span>
                  {isDemoProduct(product) && <span className={styles.demoPill}>{t.demo}</span>}
                </div>

                <h1 className={styles.title}>{title}</h1>
                <p className={styles.price}>
                  {formatMoney(lang, activePrice)}
                  {activeCompare && activeCompare > activePrice ? (
                    <del>{formatMoney(lang, activeCompare)}</del>
                  ) : null}
                </p>

                {desc && <p className={styles.desc}>{desc}</p>}
                {showVariantPicker && selectedVariant && (
                  <div style={{ marginBottom: 14 }}>
                    <p className={styles.detailQtyLabel} style={{ margin: "0 0 8px" }}>
                      {t.variantLabel}
                    </p>
                    <div className={styles.actions}>
                      {variants.map((v) => {
                        const label = formatVariantLabel(lang, v) || v.sku;
                        const activeBtn = v.id === selectedVariant.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            className={activeBtn ? styles.primaryBtn : styles.secondaryBtn}
                            aria-pressed={activeBtn}
                            onClick={() => {
                              setSelectedVariantId(v.id);
                              setQty(1);
                              setAddedNote(false);
                            }}
                          >
                            {label} · {formatMoney(lang, v.pricePiasters)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {fav.error === "limit" && <p className={styles.alert}>{t.favLimit}</p>}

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

                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={maxAddable <= 0}
                    onClick={handleAddToCart}
                  >
                    {addedNote ? `${t.added} (${formatCountForLang(currentInCartQty, lang)})` : t.addToCart}
                  </button>
                  {flags.customerAccounts && (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      disabled={!fav.authReady || fav.loading}
                      aria-pressed={isFav}
                      onClick={() => void fav.toggleFavorite(product.id)}
                    >
                      {isFav ? t.savedFav : t.saveFav}
                    </button>
                  )}
                  <Link href="/cart" className={styles.secondaryBtn}>
                    {t.viewCart}
                  </Link>
                </div>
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
        onToggleLanguage={() => setLang(lang === "ar" ? "en" : "ar")}
      />
    </div>
  );
}
