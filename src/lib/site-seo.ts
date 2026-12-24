import { cleanStorefrontText } from "@/lib/format";
import { CHOCOLANA_OFFICIAL_FACEBOOK_URL, CHOCOLANA_STORE_CONTACT } from "@/lib/site-links";

/** Stable, verified public identity; do not infer a map pin or opening hours. */
export const siteUrl = "https://chocolana.vercel.app";
export const siteName = "شيكولانا — قصر السعادة";
export const siteNameEn = "Chocolana — Palace of Happiness";
export const homeTitle = "شيكولانا — قصر السعادة | شوكولاتة وهدايا في ملوي";
export const homeDescription = "متجر شوكولاتة وسناكس وحلوى وقهوة وهدايا في ملوي، المنيا. تصفح شيكولانا Chocolana بالعربي والإنجليزي واعرف خيارات الطلب المتاحة.";
export const privatePageRobots = { index: false, follow: false } as const;

export function organizationGraph() {
  const orgId = siteUrl + "/#organization";
  const localBusinessId = siteUrl + "/#localbusiness";
  const postalAddress = {
    "@type": "PostalAddress",
    streetAddress: CHOCOLANA_STORE_CONTACT.addressAr,
    addressLocality: CHOCOLANA_STORE_CONTACT.addressLocalityEn,
    addressRegion: CHOCOLANA_STORE_CONTACT.addressRegionEn,
    addressCountry: CHOCOLANA_STORE_CONTACT.addressCountry,
  };
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        name: siteName,
        alternateName: siteNameEn,
        url: siteUrl,
        logo: siteUrl + "/img/icon-512.png",
        description: homeDescription,
        sameAs: [CHOCOLANA_OFFICIAL_FACEBOOK_URL],
        telephone: CHOCOLANA_STORE_CONTACT.phoneE164,
        address: postalAddress,
      },
      {
        "@type": "WebSite",
        "@id": siteUrl + "/#website",
        url: siteUrl,
        name: siteName,
        alternateName: siteNameEn,
        inLanguage: ["ar", "en"],
        publisher: { "@id": orgId },
      },
      {
        "@type": "LocalBusiness",
        "@id": localBusinessId,
        name: siteName,
        alternateName: siteNameEn,
        url: siteUrl,
        image: siteUrl + "/img/logo-official.webp",
        telephone: CHOCOLANA_STORE_CONTACT.phoneE164,
        address: postalAddress,
        sameAs: [CHOCOLANA_OFFICIAL_FACEBOOK_URL],
        parentOrganization: { "@id": orgId },
      },
    ],
  };
}

export function jsonLd(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

/** Existing test catalog deliberately has nominal prices, not confirmed retail offers. */
export function isDemoProduct(p: { id: string; nameAr?: string; nameEn?: string; tags?: string[] }) {
  return (
    p.id.startsWith("seed-test-") ||
    p.id.startsWith("demo-prod-") ||
    /(?:\(تجريبي\)|\(demo\))/i.test((p.nameAr ?? "") + " " + (p.nameEn ?? "")) ||
    (Array.isArray(p.tags) && p.tags.some((tag) => typeof tag === "string" && /^(demo|test)$/i.test(tag.trim())))
  );
}

export const DEMO_PRODUCT_META_DESCRIPTION = {
  ar: "من تشكيلة شيكولانا في ملوي.",
  en: "From the Chocolana selection in Mallawi.",
} as const;

/**
 * Hides demo product descriptions entirely from storefront cards, PDP, category,
 * and search while keeping live product descriptions sanitized.
 */
export function resolveStorefrontProductDescription(
  product: {
    id: string;
    nameAr?: string;
    nameEn?: string;
    descriptionAr?: string | null;
    descriptionEn?: string | null;
    tags?: string[];
  },
  lang: "ar" | "en",
): string {
  if (isDemoProduct(product)) return "";
  const raw =
    lang === "ar"
      ? product.descriptionAr || product.descriptionEn || ""
      : product.descriptionEn || product.descriptionAr || "";
  return cleanStorefrontText(raw.trim());
}

/**
 * Returns fixed non-price metadata descriptions for demo items so test-price
 * disclaimers never leak into share/search snippets (#772).
 */
export function resolveProductMetaDescription(
  product: {
    id: string;
    nameAr?: string;
    nameEn?: string;
    descriptionAr?: string | null;
    descriptionEn?: string | null;
    tags?: string[];
  },
  preferredLang?: "ar" | "en",
): string | undefined {
  if (isDemoProduct(product)) {
    if (preferredLang === "en") return DEMO_PRODUCT_META_DESCRIPTION.en;
    if (preferredLang === "ar") return DEMO_PRODUCT_META_DESCRIPTION.ar;
    return !cleanStorefrontText(product.nameAr) && Boolean(cleanStorefrontText(product.nameEn))
      ? DEMO_PRODUCT_META_DESCRIPTION.en
      : DEMO_PRODUCT_META_DESCRIPTION.ar;
  }
  const raw = product.descriptionAr || product.descriptionEn || "";
  return raw ? cleanStorefrontText(raw) || undefined : undefined;
}

/**
 * Matches catalog search terms while excluding raw demo descriptions and demo/test tags.
 */
export function matchesCatalogSearch(
  product: {
    id: string;
    nameAr?: string;
    nameEn?: string;
    descriptionAr?: string | null;
    descriptionEn?: string | null;
    sku?: string;
    tags?: string[];
  },
  rawQuery: string,
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const demo = isDemoProduct(product);
  const tags = Array.isArray(product.tags)
    ? demo
      ? product.tags.filter((tag) => typeof tag === "string" && !/^(demo|test)$/i.test(tag.trim()))
      : product.tags
    : [];
  const fields = demo
    ? [product.nameAr, product.nameEn, product.sku, ...tags]
    : [product.nameAr, product.nameEn, product.descriptionAr, product.descriptionEn, product.sku, ...tags];
  return fields.some((field) => typeof field === "string" && field.toLowerCase().includes(q));
}
