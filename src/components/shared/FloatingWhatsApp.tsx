"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { LANG_UPDATED_EVENT, readStoredLang, type Lang } from "@/lib/store-client-state";
import styles from "./FloatingWhatsApp.module.css";

const copy = {
  ar: {
    cta: "واتساب",
    ariaLive: "تواصل مع شيكولانا عبر واتساب",
    ariaPlaceholder: "واتساب شيكولانا — قيد الإعداد",
    placeholderNotice: "خدمة واتساب المتجر قيد الإعداد حالياً. سيتم تفعيل الرقم الرسمي فور اعتماده.",
  },
  en: {
    cta: "WhatsApp",
    ariaLive: "Chat with Chocolana on WhatsApp",
    ariaPlaceholder: "Chocolana WhatsApp — setup pending",
    placeholderNotice: "Store WhatsApp is currently being configured. The official number will appear once confirmed.",
  },
} as const;

function WhatsAppIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.04 2a9.9 9.9 0 0 0-8.56 14.87L2 22l5.28-1.38A9.92 9.92 0 1 0 12.04 2Zm5.78 14.08c-.24.68-1.42 1.31-1.97 1.39-.51.08-1.15.11-1.85-.11-.43-.14-.98-.32-1.69-.62-2.98-1.29-4.92-4.3-5.07-4.5-.15-.2-1.21-1.61-1.21-3.07 0-1.46.76-2.18 1.03-2.48.27-.3.59-.38.79-.38h.57c.18 0 .43-.07.67.51.24.59.84 2.04.91 2.19.07.15.12.33.02.53-.1.2-.15.33-.3.5-.15.17-.31.38-.44.51-.15.15-.3.31-.13.6.17.29.77 1.27 1.66 2.06 1.14 1.02 2.1 1.33 2.39 1.48.29.15.47.12.64-.08.17-.2.74-.86.94-1.15.2-.29.4-.24.67-.14.27.1 1.72.81 2.02.96.3.15.49.22.56.34.07.12.07.7-.17 1.38Z" />
    </svg>
  );
}

const CLIENT_PLACEHOLDER_ENV = ["1", "true", "yes", "on"].includes(
  (process.env.NEXT_PUBLIC_WHATSAPP_PLACEHOLDER ?? "").trim().toLowerCase(),
);

export default function FloatingWhatsApp() {
  const pathname = usePathname();
  const [lang, setLang] = useState<Lang>("ar");
  const [whatsappPhone, setWhatsappPhone] = useState<string | null>(null);
  const [placeholderEnabled, setPlaceholderEnabled] = useState(CLIENT_PLACEHOLDER_ENV);
  const [loaded, setLoaded] = useState(false);
  const [showNotice, setShowNotice] = useState(false);

  useEffect(() => {
    setLang(readStoredLang());
    const syncLang = () => setLang(readStoredLang());
    window.addEventListener("storage", syncLang);
    window.addEventListener(LANG_UPDATED_EVENT, syncLang);
    return () => {
      window.removeEventListener("storage", syncLang);
      window.removeEventListener(LANG_UPDATED_EVENT, syncLang);
    };
  }, []);

  useEffect(() => {
    if (pathname?.startsWith("/admin")) return;
    let active = true;
    fetch("/api/settings", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            settings?: { whatsappPhone?: unknown };
            whatsappPlaceholderEnabled?: unknown;
          } | null,
        ) => {
          if (!active) return;
          const phone = data?.settings?.whatsappPhone;
          setWhatsappPhone(typeof phone === "string" && phone.trim() ? phone.trim() : null);
          if (typeof data?.whatsappPlaceholderEnabled === "boolean") {
            setPlaceholderEnabled(data.whatsappPlaceholderEnabled);
          }
          setLoaded(true);
        },
      )
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  if (pathname?.startsWith("/admin") || !loaded) {
    return null;
  }

  // Hide completely when whatsappPhone is unset outside explicitly enabled staging environments.
  if (!whatsappPhone && !placeholderEnabled) {
    return null;
  }

  const t = copy[lang];

  return (
    <div className={styles.root} dir={lang === "ar" ? "rtl" : "ltr"}>
      {showNotice && !whatsappPhone && (
        <div className={styles.popover} role="status">
          {t.placeholderNotice}
        </div>
      )}
      {whatsappPhone ? (
        <a
          href={`https://wa.me/${encodeURIComponent(whatsappPhone)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.button}
          aria-label={t.ariaLive}
          data-whatsapp-state="live"
        >
          <WhatsAppIcon />
          <span className={styles.label}>{t.cta}</span>
        </a>
      ) : (
        <button
          type="button"
          className={`${styles.button} ${styles.buttonPlaceholder}`}
          aria-label={t.ariaPlaceholder}
          aria-expanded={showNotice}
          data-whatsapp-state="placeholder"
          onClick={() => setShowNotice((prev) => !prev)}
        >
          <WhatsAppIcon />
          <span className={styles.label}>{t.cta}</span>
        </button>
      )}
    </div>
  );
}
