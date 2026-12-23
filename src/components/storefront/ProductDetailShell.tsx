"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
import { formatCountForLang } from "@/lib/format";
import { isDemoProduct } from "@/lib/site-seo";
import {
  applyCartDelta,
  formatMoney,
  isMockOnlyProduct,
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
  const [addedNote, setAddedNote] = useState(false);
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

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    writeStoredLang(lang);
  }, [lang]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);

    fetch(`/api/products/by-id/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Not found");
        return (await res.json()) as { product: Product };
      })
      .then((data) => {
        if (!active) return;
        setProduct(data.product);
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
        return (await res.json()) as { settings?: StoreFulfillmentSettings };
      })
      .then((data) => {
        if (!active) return;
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

  const t = copy[lang];
  const totalQty = Object.values(cart).reduce((a, b) => a + b, 0);
  const title = product ? (lang === "ar" ? product.nameAr || product.nameEn : product.nameEn || product.nameAr) : id;
  const desc = product
    ? lang === "ar"
      ? product.descriptionAr || product.descriptionEn
      : product.descriptionEn || product.descriptionAr
    : "";
  const isFav = Boolean(product && fav.isFavorite(product.id));

  function handleAddToCart() {
    if (!product || product.stock <= 0 || totalQty >= 30) return;
    const updated = applyCartDelta(cart, product, 1);
    setCart(updated);
    writeStoredCart(updated);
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
                {product.imageUrl || product.imageUrls[0] ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={product.imageUrl || product.imageUrls[0]} alt={title} />
                ) : (
                  <span>✦</span>
                )}
              </div>

              <div>
                <div className={styles.badges}>
                  <span className={product.stock > 0 ? styles.pill : styles.soldPill}>
                    {product.stock > 0 ? t.available : t.soldout}
                  </span>
                  {isDemoProduct(product) && <span className={styles.demoPill}>{t.demo}</span>}
                </div>

                <h1 className={styles.title}>{title}</h1>
                <p className={styles.price}>
                  {formatMoney(lang, product.pricePiasters)}
                  {product.compareAtPiasters && product.compareAtPiasters > product.pricePiasters ? (
                    <del>{formatMoney(lang, product.compareAtPiasters)}</del>
                  ) : null}
                </p>

                {desc && <p className={styles.desc}>{desc}</p>}
                {fav.error === "limit" && <p className={styles.alert}>{t.favLimit}</p>}

                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={totalQty >= 30 || product.stock <= 0 || isMockOnlyProduct(product) || (cart[product.id] ?? 0) >= Math.min(product.stock, 10)}
                    onClick={handleAddToCart}
                  >
                    {addedNote ? `${t.added} (${formatCountForLang(cart[product.id] ?? 0, lang)})` : t.addToCart}
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    disabled={!fav.authReady || fav.loading}
                    aria-pressed={isFav}
                    onClick={() => void fav.toggleFavorite(product.id)}
                  >
                    {isFav ? t.savedFav : t.saveFav}
                  </button>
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
        onToggleLanguage={() => setLang(lang === "ar" ? "en" : "ar")}
      />
    </div>
  );
}
