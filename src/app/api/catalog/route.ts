import { errorResponse } from "@/lib/errors";
import { getFeatureFlags } from "@/lib/feature-flags";
import { db } from "@/lib/firebase-admin";
import { serialize } from "@/lib/serialize";
import { getStoreSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const categorySlug = url.searchParams.get("category");
    const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
    const firestore = db();
    const [catSnap, prodSnap] = await Promise.all([
      firestore.collection("categories").where("active", "==", true).orderBy("sortOrder").get(),
      firestore.collection("products").where("active", "==", true).get(),
    ]);
    const categories = catSnap.docs.map((d) => serialize(d.id, d.data()));
    const visibleCategories=new Set(categories.map(c=>c.id));
    let products = prodSnap.docs.map((d) => serialize(d.id, d.data())).filter(p=>visibleCategories.has(p.categoryId));
    if (categorySlug) {
      const cat = categories.find((c) => c.slug === categorySlug);
      products = cat ? products.filter((p) => p.categoryId === cat.id) : [];
    }
    if (search) {
      products = products.filter((p) =>
        [
          p.nameAr, p.nameEn, p.descriptionAr, p.descriptionEn, p.sku,
          ...(Array.isArray(p.tags) ? p.tags : []),
        ].some((v) => typeof v === "string" && v.toLowerCase().includes(search)));
    }
    const [settings, flags] = await Promise.all([getStoreSettings(), getFeatureFlags()]);
    return Response.json({ categories, products, settings, flags });
  } catch (err) { return errorResponse(err); }
}
