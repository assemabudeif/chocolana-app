import { ApiError, errorResponse } from "@/lib/errors";
import { db } from "@/lib/firebase-admin";
import { serialize } from "@/lib/serialize";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const snap = await db().collection("products")
      .where("slug", "==", slug).where("active", "==", true).limit(1).get();
    if (snap.empty) throw new ApiError(404, "PRODUCT_UNAVAILABLE", "Product not found");
    const doc = snap.docs[0];
    if (typeof doc.data().categoryId !== "string" || (await db().collection("categories").doc(doc.data().categoryId).get()).data()?.active !== true) throw new ApiError(404,"PRODUCT_UNAVAILABLE","Product not found");
    return Response.json({ product: serialize(doc.id, doc.data()) });
  } catch (err) { return errorResponse(err); }
}
