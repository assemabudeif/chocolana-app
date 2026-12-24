import Link from "next/link";
import type { FeatureFlags } from "@/lib/feature-flags-shared";
import { formatCountForLang } from "@/lib/format";
import {
  CHOCOLANA_OFFICIAL_SOCIAL_LINKS,
  CHOCOLANA_STORE_CONTACT,
  DEVELOPER_CREDIT_URL,
} from "@/lib/site-links";
import {
  resolveFulfillmentCopy,
  type FulfillmentCopyStatus,
  type StoreFulfillmentSettings,
} from "@/lib/store-fulfillment";
import styles from "./SiteFooter.module.css";

export interface SiteFooterProps {
  lang: "ar" | "en";
  currentRoute: "storefront" | "account";
  cartCount?: number;
  settingsStatus?: FulfillmentCopyStatus;
  settings?: StoreFulfillmentSettings | null;
  flags?: FeatureFlags;
  onOpenCart?: () => void;
  onToggleLanguage?: () => void;
}

const footerCopy = {
  ar: {
    brand: "شيكولانا",
    tagline: "قصر السعادة",
    shopHeading: "تصفح المتجر",
    shopNavLabel: "روابط المتجر",
    home: "الرئيسية",
    catalog: "المنتجات",
    about: "عن شيكولانا",
    faq: "الأسئلة الشائعة",
    accountHeading: "حسابك وطلباتك",
    accountNavLabel: "روابط الحساب والطلب",
    account: "حسابي",
    cart: "السلة",
    browseOrder: "اطلب الآن",
    askWhatsapp: "اسأل عن التوفر عبر واتساب",
    languageSwitch: "Switch to English",
    officialHeading: "صفحات شيكولانا",
    officialNavLabel: "صفحات شيكولانا الرسمية",
    officialNote: "تابع شيكولانا على فيسبوك",
    addressLabel: "العنوان",
    phoneLabel: "الهاتف",
    opensNewTab: "يفتح في تبويب جديد",
    bottomBrand: "شيكولانا — قصر السعادة",
    credit: "تصميم وتطوير",
  },
  en: {
    brand: "Chocolana",
    tagline: "Palace of Happiness",
    shopHeading: "Explore Shop",
    shopNavLabel: "Storefront navigation",
    home: "Home",
    catalog: "Products",
    about: "About Chocolana",
    faq: "FAQ",
    accountHeading: "Account & Orders",
    accountNavLabel: "Account and cart navigation",
    account: "My account",
    cart: "Cart",
    browseOrder: "Browse & order",
    askWhatsapp: "Ask about availability on WhatsApp",
    languageSwitch: "التبديل إلى العربية",
    officialHeading: "Official Pages",
    officialNavLabel: "Official Chocolana pages",
    officialNote: "Follow Chocolana on Facebook",
    addressLabel: "Address",
    phoneLabel: "Phone",
    opensNewTab: "opens in a new tab",
    bottomBrand: "Chocolana — Palace of Happiness",
    credit: "Designed & built by",
  },
} as const;

function FacebookIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M13.5 22v-8h2.7l.4-3.1h-3.1V8.9c0-.9.3-1.5 1.6-1.5h1.7V4.6c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3v2.1H7.3V14h2.8v8h3.4Z" />
    </svg>
  );
}

/**
 * Shared accessible storefront and account footer without public admin links.
 */
export default function SiteFooter({
  lang,
  currentRoute,
  cartCount = 0,
  settingsStatus = "loading",
  settings = null,
  flags,
  onOpenCart,
  onToggleLanguage,
}: SiteFooterProps) {
  const t = footerCopy[lang];
  const dynamicCopy = resolveFulfillmentCopy(lang, settingsStatus, settings);
  const showAccounts = flags ? flags.customerAccounts : true;
  const isOrderingOpen =
    settingsStatus === "ready" && Boolean(settings?.orderingOpen) && settings?.demoMode === false;
  const whatsappPhone = settings?.whatsappPhone?.trim() || null;
  const whatsappHref = whatsappPhone ? `https://wa.me/${encodeURIComponent(whatsappPhone)}` : null;

  return (
    <footer className={styles.footer} aria-label={t.bottomBrand}>
      <div className={styles.container}>
        <div className={styles.grid}>
          <div className={styles.brandCol}>
            <Link href="/" className={styles.brandLockup}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/img/logo-official.webp" alt="" />
              <span>
                <strong>{t.brand}</strong>
                <small>{t.tagline}</small>
              </span>
            </Link>
            <p className={styles.summary}>{dynamicCopy.footerSummary}</p>
            <p className={styles.serviceBadge}>{dynamicCopy.footerBadge}</p>
          </div>

          <nav className={styles.navCol} aria-label={t.shopNavLabel}>
            <h2 className={styles.colHeading}>{t.shopHeading}</h2>
            <ul className={styles.linkList}>
              <li>
                <Link href="/" aria-current={currentRoute === "storefront" ? "page" : undefined}>
                  {t.home}
                </Link>
              </li>
              <li>
                <Link href="/#catalog">{t.catalog}</Link>
              </li>
              <li>
                <Link href="/#delivery">{dynamicCopy.footerFulfillmentLinkLabel}</Link>
              </li>
              <li><Link href="/#about">{t.about}</Link></li>
              <li><Link href="/#faq">{t.faq}</Link></li>
            </ul>
          </nav>

          <nav className={styles.navCol} aria-label={t.accountNavLabel}>
            <h2 className={styles.colHeading}>{t.accountHeading}</h2>
            <ul className={styles.linkList}>
              {showAccounts && (
                <li>
                  <Link href="/account" aria-current={currentRoute === "account" ? "page" : undefined}>
                    {t.account}
                  </Link>
                </li>
              )}
              {onOpenCart ? (
                <li>
                  <button type="button" className={styles.inlineBtn} onClick={onOpenCart}>
                    <span>{t.cart}</span>
                    <span className={styles.countPill}>{formatCountForLang(cartCount, lang)}</span>
                  </button>
                </li>
              ) : isOrderingOpen ? (
                <li>
                  <Link href="/#catalog">{t.browseOrder}</Link>
                </li>
              ) : whatsappHref ? (
                <li>
                  <a href={whatsappHref} target="_blank" rel="noopener noreferrer">
                    {t.askWhatsapp} ↗
                  </a>
                </li>
              ) : null}
              {onToggleLanguage && (
                <li>
                  <button type="button" className={styles.inlineBtn} onClick={onToggleLanguage}>
                    {t.languageSwitch}
                  </button>
                </li>
              )}
            </ul>
          </nav>

          <nav className={styles.navCol} aria-label={t.officialNavLabel}>
            <h2 className={styles.colHeading}>{t.officialHeading}</h2>
            <ul className={styles.socialList}>
              {CHOCOLANA_OFFICIAL_SOCIAL_LINKS.map((item) => {
                const label = lang === "ar" ? item.labelAr : item.labelEn;
                return (
                  <li key={item.id}>
                    <a
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.socialPill}
                      aria-label={`${label} (${t.opensNewTab})`}
                    >
                      <FacebookIcon />
                      <span>{label}</span>
                      <span className={styles.extArrow} aria-hidden="true">
                        ↗
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
            <p className={styles.officialNote}>{t.officialNote}</p>
            <div className={styles.contactBlock}>
              <p className={styles.contactLine}>
                <strong>{t.addressLabel}:</strong>{" "}
                {lang === "ar" ? CHOCOLANA_STORE_CONTACT.addressAr : CHOCOLANA_STORE_CONTACT.addressEn}
              </p>
              <p className={styles.contactLine}>
                <strong>{t.phoneLabel}:</strong>{" "}
                <a href={CHOCOLANA_STORE_CONTACT.telHref} className={styles.contactPhoneLink} dir="ltr">
                  {CHOCOLANA_STORE_CONTACT.phoneDisplay}
                </a>
              </p>
            </div>
          </nav>
        </div>

        <div className={styles.bottomBar}>
          <strong>{t.bottomBrand}</strong>
          <p className={styles.credit}>
            {t.credit}{" "}
            <a href={DEVELOPER_CREDIT_URL} target="_blank" rel="noopener noreferrer">
              Assem Abu Deif
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
