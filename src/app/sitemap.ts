import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-seo";

// Public factual information is indexable. Demo/catalog and private routes
// remain excluded until the real catalog is approved.
export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/about", "/contact", "/faq"].map((path) => ({ url: siteUrl + path }));
}
