import type { Metadata } from "next";
import CategoryView from "@/components/storefront/CategoryView";
import { cleanStorefrontText } from "@/lib/format";
import { db } from "@/lib/firebase-admin";
import { siteName } from "@/lib/site-seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const decodedId = decodeURIComponent(id);
  try {
    const snap = await db().collection("categories").doc(decodedId).get();
    const data = snap.data();
    if (!data || data.active !== true) {
      return { title: siteName, robots: { index: false, follow: false } };
    }
    const nameAr = typeof data.nameAr === "string" ? data.nameAr : "";
    const nameEn = typeof data.nameEn === "string" ? data.nameEn : "";
    return {
      title: cleanStorefrontText(nameAr) || cleanStorefrontText(nameEn) || siteName,
      robots: { index: false, follow: false },
    };
  } catch {
    return { title: siteName, robots: { index: false, follow: false } };
  }
}

export default async function CategoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CategoryView id={id} />;
}
