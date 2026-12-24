"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatCountForLang } from "@/lib/format";
import type { FeatureFlags } from "@/lib/feature-flags-shared";
import { CHOCOLANA_OFFICIAL_FACEBOOK_URL } from "@/lib/site-links";
import {
  resolveFulfillmentCopy,
  type FulfillmentCopyStatus,
  type StoreFulfillmentSettings,
} from "@/lib/store-fulfillment";
import styles from "./SiteHeader.module.css";

export interface SiteHeaderProps {
  lang: "ar" | "en";
  currentRoute:
    | "storefront"
    | "shop"
    | "category"
    | "product"
    | "cart"
    | "checkout"
    | "favorites"
    | "orders"
    | "about"
    | "contact"
    | "faq"
    | "account";
  cartCount?: number;
  settingsStatus?: FulfillmentCopyStatus;
  settings?: StoreFulfillmentSettings | null;
  flags?: FeatureFlags;
  onOpenCart?: () => void;
  onToggleLanguage: () => void;
}

const headerCopy = {
  ar: {
    brand: "شيكولانا",
    tagline: "قصر السعادة",
    topLocation: "شيكولانا — قصر السعادة • ملوي",
    facebookLabel: "فيسبوك",
    mainNavLabel: "التنقل الرئيسي",
    mobileNavLabel: "القائمة",
    openMenu: "فتح القائمة",
    closeMenu: "إغلاق القائمة",
    home: "الرئيسية",
    shop: "المتجر",
    favorites: "المفضلة",
    orders: "طلباتي",
    about: "من نحن",
    contact: "تواصل",
    faq: "الأسئلة",
    account: "حسابي",
    browseShop: "تصفح المنتجات",
    cart: "السلة",
    languageBtn: "English",
    officialPage: "صفحة شيكولانا على فيسبوك",
    demoBanner: "المتجر في مرحلة التجهيز — المنتجات والأسعار للعرض التجريبي فقط وليست طلبات بيع حقيقية.",
  },
  en: {
    brand: "Chocolana",
    tagline: "Palace of Happiness",
    topLocation: "Chocolana — Palace of Happiness • Mallawi",
    facebookLabel: "Facebook",
    mainNavLabel: "Main navigation",
    mobileNavLabel: "Menu",
    openMenu: "Open navigation menu",
    closeMenu: "Close navigation menu",
    home: "Home",
    shop: "Shop",
    favorites: "Favorites",
    orders: "My orders",
    about: "About",
    contact: "Contact",
    faq: "FAQ",
    account: "My account",
    browseShop: "Explore collection",
    cart: "Cart",
    languageBtn: "العربية",
    officialPage: "Chocolana on Facebook",
    demoBanner: "Store in setup mode — items and prices are for demo display only, not live sales.",
  },
} as const;

function BagIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
      <path d="M3 6h18" />
      <path d="M16 10a4 4 0 0 1-8 0" />
    </svg>
  );
}

function MenuIcon({ open }: { open: boolean }) {
  return open ? (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  ) : (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </svg>
  );
}

/**
 * Shared luxury boutique header with utility bar, uncropped official logo, desktop nav, and mobile drawer.
 */
export default function SiteHeader({
  lang,
  currentRoute,
  cartCount = 0,
  settingsStatus = "loading",
  settings = null,
  flags,
  onOpenCart,
  onToggleLanguage,
}: SiteHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const showAccounts = flags ? flags.customerAccounts : true;
  const showOrders = flags ? flags.customerAccounts || flags.orderTracking : true;
  const t = headerCopy[lang];
  const fulfillment = resolveFulfillmentCopy(lang, settingsStatus, settings);
  const showDemoBanner = settings?.demoMode !== false;

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  return (
    <div className={styles.stickyShell}>
      <div className={styles.topStrip}>
        <div className={`${styles.container} ${styles.topStripInner}`}>
          <span className={styles.topLocation}>{t.topLocation}</span>
          <div className={styles.topMeta}>
            <span className={styles.topPill}>{fulfillment.footerBadge}</span>
            <a
              href={CHOCOLANA_OFFICIAL_FACEBOOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.topLink}
            >
              {t.facebookLabel} ↗
            </a>
          </div>
        </div>
      </div>

      {showDemoBanner && (
        <div className={styles.demoBanner} role="note">
          <div className={styles.container}>
            <span>{t.demoBanner}</span>
          </div>
        </div>
      )}

      <header className={styles.header}>
        <div className={`${styles.container} ${styles.navRow}`}>
          <Link href="/" className={styles.brand} onClick={() => setMenuOpen(false)}>
            <span className={styles.logoFrame}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/img/logo-official.webp" alt="" />
            </span>
            <span className={styles.brandText}>
              <strong>{t.brand}</strong>
              <small>{t.tagline}</small>
            </span>
          </Link>

          <nav className={styles.desktopLinks} aria-label={t.mainNavLabel}>
            <Link href="/" aria-current={currentRoute === "storefront" ? "page" : undefined}>
              {t.home}
            </Link>
            <Link href="/shop" aria-current={currentRoute === "shop" || currentRoute === "category" ? "page" : undefined}>
              {t.shop}
            </Link>
            {showAccounts && (
              <Link href="/favorites" aria-current={currentRoute === "favorites" ? "page" : undefined}>
                {t.favorites}
              </Link>
            )}
            {showOrders && (
              <Link href="/orders" aria-current={currentRoute === "orders" ? "page" : undefined}>
                {t.orders}
              </Link>
            )}
            <Link href="/about" aria-current={currentRoute === "about" ? "page" : undefined}>
              {t.about}
            </Link>
            <Link href="/contact" aria-current={currentRoute === "contact" ? "page" : undefined}>
              {t.contact}
            </Link>
            <Link href="/faq" aria-current={currentRoute === "faq" ? "page" : undefined}>
              {t.faq}
            </Link>
            {showAccounts && (
              <Link href="/account" aria-current={currentRoute === "account" ? "page" : undefined}>
                {t.account}
              </Link>
            )}
          </nav>

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.langBtn}
              onClick={onToggleLanguage}
            >
              {t.languageBtn}
            </button>

            {onOpenCart ? (
              <button
                type="button"
                className={styles.cartBtn}
                onClick={() => {
                  setMenuOpen(false);
                  onOpenCart();
                }}
              >
                <BagIcon />
                <span>{t.cart}</span>
                <span className={styles.count}>{formatCountForLang(cartCount, lang)}</span>
              </button>
            ) : (
              <Link href="/cart" className={styles.cartBtn}>
                <BagIcon />
                <span>{t.cart}</span>
                <span className={styles.count}>{formatCountForLang(cartCount, lang)}</span>
              </Link>
            )}

            <button
              type="button"
              className={styles.menuBtn}
              aria-expanded={menuOpen}
              aria-controls="mobile-site-nav"
              aria-label={menuOpen ? t.closeMenu : t.openMenu}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <MenuIcon open={menuOpen} />
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav id="mobile-site-nav" className={styles.mobileDrawer} aria-label={t.mobileNavLabel}>
            <div className={`${styles.container} ${styles.mobileList}`}>
              <Link
                href="/"
                aria-current={currentRoute === "storefront" ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                {t.home}
              </Link>
              <Link
                href="/shop"
                aria-current={currentRoute === "shop" || currentRoute === "category" ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                {t.shop}
              </Link>
              <Link
                href="/cart"
                aria-current={currentRoute === "cart" ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                {t.cart} ({formatCountForLang(cartCount, lang)})
              </Link>
              {showAccounts && (
                <Link
                  href="/favorites"
                  aria-current={currentRoute === "favorites" ? "page" : undefined}
                  onClick={() => setMenuOpen(false)}
                >
                  {t.favorites}
                </Link>
              )}
              {showOrders && (
                <Link
                  href="/orders"
                  aria-current={currentRoute === "orders" ? "page" : undefined}
                  onClick={() => setMenuOpen(false)}
                >
                  {t.orders}
                </Link>
              )}
              <Link
                href="/about"
                aria-current={currentRoute === "about" ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                {t.about}
              </Link>
              <Link
                href="/contact"
                aria-current={currentRoute === "contact" ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                {t.contact}
              </Link>
              <Link
                href="/faq"
                aria-current={currentRoute === "faq" ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                {t.faq}
              </Link>
              {showAccounts && (
                <Link
                  href="/account"
                  aria-current={currentRoute === "account" ? "page" : undefined}
                  onClick={() => setMenuOpen(false)}
                >
                  {t.account}
                </Link>
              )}
              <a
                href={CHOCOLANA_OFFICIAL_FACEBOOK_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
              >
                {t.officialPage} ↗
              </a>
            </div>
          </nav>
        )}
      </header>
    </div>
  );
}
