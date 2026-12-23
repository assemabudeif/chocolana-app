import { requireAdmin } from "@/lib/auth";
import { ApiError, errorResponse } from "@/lib/errors";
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
    if (!(await ref.get()).exists) throw new ApiError(404, "PRODUCT_UNAVAILABLE", "Product not found");
    const data = parseProductInput(await req.json().catch(() => null), true);
    await ref.update({ ...data, updatedAt: Timestamp.now() });
    const doc = await ref.get();
    return Response.json({ product: serialize(doc.id, doc.data()) });
  } catch (err) { return errorResponse(err); }
}
