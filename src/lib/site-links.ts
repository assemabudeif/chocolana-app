export interface OfficialSocialLink {
  id: "facebook";
  href: string;
  labelAr: string;
  labelEn: string;
}

/**
 * Verified external links for Chocolana. Only add URLs confirmed directly for the store.
 */
export const CHOCOLANA_OFFICIAL_FACEBOOK_URL =
  "https://www.facebook.com/p/%D8%B4%D9%8A%D9%83%D9%88%D9%84%D8%A7%D9%86%D8%A7-%D9%82%D8%B5%D8%B1-%D8%A7%D9%84%D8%B3%D8%B9%D8%A7%D8%AF%D8%A9-61590190786653/";

export const CHOCOLANA_OFFICIAL_SOCIAL_LINKS: readonly OfficialSocialLink[] = [
  {
    id: "facebook",
    href: CHOCOLANA_OFFICIAL_FACEBOOK_URL,
    labelAr: "فيسبوك — شيكولانا قصر السعادة",
    labelEn: "Facebook — Chocolana Palace of Happiness",
  },
];

export const DEVELOPER_CREDIT_URL = "https://assemabudeif.com";

/**
 * Single source of truth for verified Chocolana store address and phone details (#648 / #651 / #654).
 * Do not duplicate literals across components or schema helpers, and do not infer coordinates or hours.
 */
export const CHOCOLANA_STORE_CONTACT = {
  phoneDisplay: "01039033094",
  phoneE164: "+201039033094",
  telHref: "tel:+201039033094",
  addressAr: "ملوي — أمام مكتبة أبو المكارم القديمة، بعد مدرسة الزخرفية، وبجوار فيلا خالد بك الدروي.",
  addressEn:
    "Mallawi — opposite the old Abu El-Makarem Library, past El-Zokhrofia School, next to Khaled Bek El-Derwy Villa.",
  addressLocalityEn: "Mallawi",
  addressRegionEn: "Minya",
  addressCountry: "EG",
} as const;
