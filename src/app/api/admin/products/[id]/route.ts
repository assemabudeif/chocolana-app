import { requireAdmin } from "@/lib/auth";
import { ApiError, badRequest, errorResponse } from "@/lib/errors";
import { db } from "@/lib/firebase-admin";
import { serialize } from "@/lib/serialize";
import { parseProductInput } from "@/lib/validation";
import { Timestamp } from "firebase-admin/firestore";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin(req);
    const { id } = await params;
    const ref = db().collection("products").doc(id);
    const body=await req.json().catch(()=>null);
    const data=parseProductInput(body,true);
    if("stock" in data && (typeof body?.expectedStock!=="number" || !Number.isSafeInteger(body.expectedStock) || body.expectedStock<0)) throw badRequest("expectedStock is required when changing stock");
    await db().runTransaction(async tx=>{
      const snap=await tx.get(ref);
      if(!snap.exists) throw new ApiError(404,"PRODUCT_UNAVAILABLE","Product not found");
      if("stock" in data && snap.data()?.stock!==body.expectedStock) throw new ApiError(409,"STOCK_CHANGED","Stock changed; reload the product before saving");
      tx.update(ref,{...data,updatedAt:Timestamp.now()});
    });
    const doc = await ref.get();
    return Response.json({ product: serialize(doc.id, doc.data()) });
  } catch (err) { return errorResponse(err); }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin(req);
    const { id } = await params;
    const firestore = db();
    const ref = firestore.collection("products").doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw new ApiError(404, "PRODUCT_UNAVAILABLE", "Product not found");

    const allOrders = await firestore.collection("orders").get();
    const referencedByOrder = allOrders.docs.some((orderDoc) => {
      const items = orderDoc.data()?.items;
      return Array.isArray(items) && items.some((line) => line?.productId === id);
    });
    if (referencedByOrder) {
      await ref.update({ active: false, updatedAt: Timestamp.now() });
      const updated = await ref.get();
      return Response.json({
        deleted: false,
        deactivated: true,
        product: serialize(updated.id, updated.data()),
      });
    }

    await ref.delete();
    return Response.json({ deleted: true, id });
  } catch (err) { return errorResponse(err); }
}
