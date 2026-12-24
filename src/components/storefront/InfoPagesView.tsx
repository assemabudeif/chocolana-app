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
import { CHOCOLANA_OFFICIAL_FACEBOOK_URL } from "@/lib/site-links";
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
                ? "تحب تسأل عن صنف أو تجهّز هدية؟ كلمنا على صفحتنا الرسمية على فيسبوك."
                : "Have a question or putting a gift together? Reach us on our official Facebook page."}
            </p>
            <p className={styles.notice} style={{ marginBottom: 18 }}>
              {lang === "ar"
                ? "الموقع: ملوي، محافظة المنيا، مصر. للتواصل والاستفسار عن تفاصيل الاستلام، استخدم صفحتنا الرسمية."
                : "Location: Mallawi, Minya, Egypt. For pickup details and other questions, use our official page."}
            </p>
            <div className={styles.actions}>
              <a
                href={CHOCOLANA_OFFICIAL_FACEBOOK_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.primaryBtn}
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
              <p style={{ margin: 0 }}>{fulfillmentCopy.faqFulfillmentAnswer}</p>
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
