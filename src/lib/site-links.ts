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
