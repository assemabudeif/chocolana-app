import type { Metadata } from "next";
import Storefront from "@/components/storefront/Storefront";
import { homeDescription, homeTitle, jsonLd, organizationGraph, siteName, siteUrl } from "@/lib/site-seo";

export const metadata: Metadata = {
  title: { absolute: homeTitle },
  description: homeDescription,
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    url: siteUrl + "/",
    siteName,
    title: homeTitle,
    description: homeDescription,
    locale: "ar_EG",
    alternateLocale: ["en_EG"],
    images: [{ url: "/img/social-preview.jpg", width: 1200, height: 630, alt: siteName }],
  },
  twitter: {
    card: "summary_large_image",
    title: homeTitle,
    description: homeDescription,
    images: ["/img/social-preview.jpg"],
  },
};

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(organizationGraph()) }} />
      <Storefront />
    </>
  );
}
