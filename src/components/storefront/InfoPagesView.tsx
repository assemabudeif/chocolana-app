"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
import StoreInfo from "@/components/storefront/StoreInfo";
import {
  DEFAULT_FEATURE_FLAGS,
  normalizeFeatureFlags,
  type FeatureFlags,
} from "@/lib/feature-flags-shared";
import { CHOCOLANA_OFFICIAL_FACEBOOK_URL, CHOCOLANA_STORE_CONTACT } from "@/lib/site-links";
import {
  applyLocalizedDocumentTitle,
  formatLocalizedDocumentTitle,
  readStoredCart,
  readStoredLang,
  writeStoredLang,
  type Lang,
} from "@/lib/store-client-state";
import { resolveFulfillmentCopy, type FulfillmentCopyStatus, type StoreFulfillmentSettings } from "@/lib/store-fulfillment";
import styles from "./RouteShell.module.css";

export default function InfoPagesView({ page }: { page: "about" | "contact" | "faq" }) {
  const [lang, setLang] = useState<Lang>("ar");
  const [settings, setSettings] = useState<StoreFulfillmentSettings | null>(null);
  const [flags, setFlags] = useState<FeatureFlags>(DEFAULT_FEATURE_FLAGS);
  const [status, setStatus] = useState<FulfillmentCopyStatus>("loading");
  const [cartCount, setCartCount] = useState(0);

  useEffect(() => {
    setLang(readStoredLang());
    setCartCount(Object.values(readStoredCart()).reduce((a, b) => a + b, 0));
    fetch("/api/settings", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data: { settings?: StoreFulfillmentSettings; flags?: Partial<FeatureFlags> }) => {
        setFlags(normalizeFeatureFlags(data.flags));
        if (data.settings) {
          setSettings(data.settings);
          setStatus("ready");
        } else setStatus("error");
      })
      .catch(() => setStatus("error"));
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    writeStoredLang(lang);
    return applyLocalizedDocumentTitle(formatLocalizedDocumentTitle(page, lang));
  }, [lang, page]);

  const fulfillmentCopy = resolveFulfillmentCopy(lang, status, settings);
  const whatsappPhone = settings?.whatsappPhone?.trim() || null;
  const whatsappHref = whatsappPhone ? `https://wa.me/${encodeURIComponent(whatsappPhone)}` : null;
  const phoneHref = CHOCOLANA_STORE_CONTACT.telHref;
  const hasCallablePhone = Boolean(CHOCOLANA_STORE_CONTACT.phoneDisplay && phoneHref.startsWith("tel:"));
  const isOrderingOpen = status === "ready" && Boolean(settings?.orderingOpen) && settings?.demoMode === false;

  return (
    <div className={styles.page} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <SiteHeader
        lang={lang}
        currentRoute={page}
        cartCount={cartCount}
        settingsStatus={status}
        settings={settings}
        flags={flags}
        onToggleLanguage={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
      />

      <main className={`${styles.container} ${styles.main}`}>
        {page === "contact" ? (
          <section className={styles.card}>
            <p className={styles.breadcrumb}>{lang === "ar" ? "التواصل" : "Contact"}</p>
            <h1 className={styles.title}>{lang === "ar" ? "تواصل مع شيكولانا" : "Contact Chocolana"}</h1>
            <p className={styles.desc}>
              {lang === "ar"
                ? "تحب تسأل عن صنف أو تجهّز هدية؟ كلمنا على رقمنا أو على صفحتنا الرسمية على فيسبوك."
                : "Have a question or putting a gift together? Call us or reach us on our official Facebook page."}
            </p>
            <div className={styles.notice} style={{ marginBottom: 18 }}>
              <p style={{ margin: "0 0 8px" }}>
                <strong>{lang === "ar" ? "العنوان:" : "Address:"}</strong>{" "}
                {lang === "ar" ? CHOCOLANA_STORE_CONTACT.addressAr : CHOCOLANA_STORE_CONTACT.addressEn}
              </p>
              <p style={{ margin: "0 0 8px" }}>
                <strong>{lang === "ar" ? "رقم التواصل:" : "Phone:"}</strong>{" "}
                <a href={CHOCOLANA_STORE_CONTACT.telHref} dir="ltr" style={{ fontWeight: 700, textDecoration: "underline" }}>
                  {CHOCOLANA_STORE_CONTACT.phoneDisplay}
                </a>
              </p>
              {(isOrderingOpen || Boolean(whatsappHref) || hasCallablePhone) && (
                <p style={{ margin: "8px 0 0" }}>
                  {isOrderingOpen ? (
                    <>
                      <strong>{lang === "ar" ? "حالة الطلبات:" : "Order status:"}</strong>{" "}
                      {fulfillmentCopy.footerBadge}
                    </>
                  ) : whatsappHref ? (
                    <>
                      <strong>{lang === "ar" ? "للاستفسار عن التوفر:" : "Availability enquiries:"}</strong>{" "}
                      {lang === "ar" ? "تواصل عبر واتساب" : "Message us on WhatsApp"}
                    </>
                  ) : (
                    <>
                      <strong>{lang === "ar" ? "للاستفسار عن التوفر:" : "Availability enquiries:"}</strong>{" "}
                      <a href={phoneHref} style={{ textDecoration: "underline", fontWeight: 700 }}>
                        {lang === "ar" ? "اتصل بالمتجر مباشرة" : "Call the store directly"}
                      </a>
                    </>
                  )}
                </p>
              )}
            </div>
            <div className={styles.actions}>
              {hasCallablePhone && (
                <a
                  href={phoneHref}
                  className={styles.primaryBtn}
                >
                  {lang === "ar" ? "اتصل:" : "Call"}{" "}
                  <span dir="ltr">{CHOCOLANA_STORE_CONTACT.phoneDisplay}</span>
                </a>
              )}
              {whatsappHref && (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.secondaryBtn}
                >
                  {lang === "ar" ? "تواصل عبر واتساب ↗" : "Message us on WhatsApp ↗"}
                </a>
              )}
              <a
                href={CHOCOLANA_OFFICIAL_FACEBOOK_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.secondaryBtn}
              >
                {lang === "ar" ? "صفحتنا على فيسبوك ↗" : "Official Facebook Page ↗"}
              </a>
              <Link href="/shop" className={styles.secondaryBtn}>
                {lang === "ar" ? "تصفح المتجر" : "Browse shop"}
              </Link>
            </div>
          </section>
        ) : page === "about" ? (
          <section className={styles.card}>
            <p className={styles.breadcrumb}>{lang === "ar" ? "شيكولانا — قصر السعادة" : "Chocolana — Palace of Happiness"}</p>
            <h1 className={styles.title}>{lang === "ar" ? "عن شيكولانا" : "About Chocolana"}</h1>
            <p className={styles.desc}>
              {lang === "ar"
                ? "شيكولانا — قصر السعادة متجر شوكولاتة وسناكس وحلوى وقهوة وهدايا في ملوي، محافظة المنيا. تقدر تتصفح التشكيلة المتاحة بالعربي والإنجليزي وتعمل حساب تحفظ فيه عناوينك وتتابع طلباتك."
                : "Chocolana — Palace of Happiness is a chocolate, snacks, sweets, coffee, and gifts shop in Mallawi, Minya. You can browse in Arabic or English, save your addresses, and track your orders."}
            </p>
            <div className={styles.notice} style={{ marginBottom: 18 }}>
              <h2 style={{ fontSize: "1.08rem", margin: "0 0 6px" }}>
                {lang === "ar" ? "الاستلام والدفع حاليًا" : "Pickup & Payment Availability"}
              </h2>
              <p style={{ margin: "0 0 8px" }}>{fulfillmentCopy.faqFulfillmentAnswer}</p>
              <p style={{ margin: 0 }}>
                <strong>{lang === "ar" ? "عنوان الاستلام:" : "Store address:"}</strong>{" "}
                {lang === "ar" ? CHOCOLANA_STORE_CONTACT.addressAr : CHOCOLANA_STORE_CONTACT.addressEn}
              </p>
            </div>
            <div className={styles.actions}>
              <Link href="/shop" className={styles.primaryBtn}>
                {lang === "ar" ? "اتفرج على التشكيلة" : "Browse collection"}
              </Link>
              <Link href="/faq" className={styles.secondaryBtn}>
                {lang === "ar" ? "الأسئلة الشائعة" : "FAQ"}
              </Link>
            </div>
          </section>
        ) : (
          <StoreInfo lang={lang} status={status} settings={settings} faqOnly />
        )}
      </main>

      <SiteFooter
        lang={lang}
        currentRoute="storefront"
        cartCount={cartCount}
        settingsStatus={status}
        settings={settings}
        flags={flags}
        onToggleLanguage={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
      />
    </div>
  );
}
