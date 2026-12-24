import { CHOCOLANA_OFFICIAL_FACEBOOK_URL } from "@/lib/site-links";

/** Stable, verified public identity; do not infer a contact, hours, or catalog prices. */
export const siteUrl = "https://chocolana.vercel.app";
export const siteName = "شيكولانا — قصر السعادة";
export const siteNameEn = "Chocolana — Palace of Happiness";
export const homeTitle = "شيكولانا — قصر السعادة | شوكولاتة وهدايا في ملوي";
export const homeDescription = "متجر شوكولاتة وسناكس وحلوى وقهوة وهدايا في ملوي، المنيا. تصفح شيكولانا Chocolana بالعربي والإنجليزي واعرف خيارات الطلب المتاحة.";
export const privatePageRobots = { index: false, follow: false } as const;

export function organizationGraph() {
  const orgId = siteUrl + "/#organization";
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
        address: {
          "@type": "PostalAddress",
          addressLocality: "ملوي",
          addressRegion: "المنيا",
          addressCountry: "EG",
        },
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
    ],
  };
}

export function jsonLd(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

/** Existing test catalog deliberately has nominal prices, not confirmed retail offers. */
export function isDemoProduct(p: { id: string; nameAr?: string; nameEn?: string; tags?: string[] }) {
  return p.id.startsWith("seed-test-") || /(?:\(تجريبي\)|\(demo\))/i.test((p.nameAr ?? "") + " " + (p.nameEn ?? "")) ||
    (Array.isArray(p.tags) && p.tags.some(tag => typeof tag === "string" && /^(demo|test)$/i.test(tag)));
}
