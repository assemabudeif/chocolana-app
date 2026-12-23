import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-seo";

/** Let crawlers see the noindex directives on the account and admin pages. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: siteUrl + "/sitemap.xml",
  };
}
