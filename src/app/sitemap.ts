import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-seo";

// One canonical public URL today, with an in-page language switch.
// No demo products, customer pages, admin pages, fragments or fake alternate URLs.
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: siteUrl + "/" }];
}
