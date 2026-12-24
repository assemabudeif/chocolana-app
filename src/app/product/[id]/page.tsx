import type { Metadata } from "next";
import ProductDetailShell from "@/components/storefront/ProductDetailShell";
import { cleanStorefrontText } from "@/lib/format";
import { db } from "@/lib/firebase-admin";
import { isDemoProduct, siteName } from "@/lib/site-seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const snap = await db().collection("products").doc(id).get();
    const data = snap.data();
    if (!data || data.active !== true || typeof data.categoryId !== "string") {
      return {
        title: siteName,
        robots: { index: false, follow: false },
      };
    }
    const categorySnap = await db().collection("categories").doc(data.categoryId).get();
    if (categorySnap.data()?.active !== true) {
      return {
        title: siteName,
        robots: { index: false, follow: false },
      };
    }
    const nameAr = typeof data.nameAr === "string" ? data.nameAr : "";
    const nameEn = typeof data.nameEn === "string" ? data.nameEn : "";
    const description =
      typeof data.descriptionAr === "string" && data.descriptionAr
        ? data.descriptionAr
        : typeof data.descriptionEn === "string"
          ? data.descriptionEn
          : undefined;
    const isDemo = isDemoProduct({
      id,
      nameAr,
      nameEn,
      tags: Array.isArray(data.tags) ? (data.tags as string[]) : [],
    });

    const cleanTitle = cleanStorefrontText(nameAr) || cleanStorefrontText(nameEn) || siteName;
    const cleanDescription = description ? cleanStorefrontText(description) || undefined : undefined;

    return {
      title: cleanTitle,
      description: cleanDescription,
      robots: isDemo ? { index: false, follow: false } : undefined,
    };
  } catch {
    return {
      title: siteName,
      robots: { index: false, follow: false },
    };
  }
}

export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProductDetailShell id={id} />;
}
