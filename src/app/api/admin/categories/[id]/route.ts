import { requireAdmin } from "@/lib/auth";
import { ApiError, errorResponse } from "@/lib/errors";
import { db } from "@/lib/firebase-admin";
import { serialize } from "@/lib/serialize";
import { parseCategoryInput } from "@/lib/validation";
import { Timestamp } from "firebase-admin/firestore";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin(req);
    const { id } = await params;
    const ref = db().collection("categories").doc(id);
    if (!(await ref.get()).exists) throw new ApiError(404, "VALIDATION", "Category not found");
    const data = parseCategoryInput(await req.json().catch(() => null), true);
    await ref.update({ ...data, updatedAt: Timestamp.now() });
    const doc = await ref.get();
    return Response.json({ category: serialize(doc.id, doc.data()) });
  } catch (err) { return errorResponse(err); }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin(req);
    const { id } = await params;
    const firestore = db();
    const ref = firestore.collection("categories").doc(id);
    if (!(await ref.get()).exists) throw new ApiError(404, "VALIDATION", "Category not found");
    const linked = await firestore.collection("products").where("categoryId", "==", id).limit(1).get();
    if (!linked.empty) {
      throw new ApiError(409, "CATEGORY_IN_USE", "Delete or reassign products in this category first");
    }
    await ref.delete();
    return Response.json({ deleted: true, id });
  } catch (err) { return errorResponse(err); }
}
