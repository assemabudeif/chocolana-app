import { requireAdmin } from "@/lib/auth";
import { ApiError, badRequest, errorResponse } from "@/lib/errors";
import { db } from "@/lib/firebase-admin";
import { updateOrderStatus } from "@/lib/orders";
import type { OrderStatus } from "@/lib/types";

export const dynamic = "force-dynamic";
const STATUSES = ["pending", "confirmed", "preparing", "out_for_delivery", "delivered", "cancelled"];

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin(req);
    const { id } = await params;
    const body = await req.json().catch(() => null) as { status?: unknown } | null;
    if (!body || typeof body.status !== "string" || !STATUSES.includes(body.status)) {
      throw badRequest("status must be a valid order status");
    }
    const result = await updateOrderStatus(id, body.status as OrderStatus);
    return Response.json({ order: result });
  } catch (err) { return errorResponse(err); }
}

/** Allows admin cleanup ONLY for explicit test/demo orders (protecting real customer order history). */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin(req);
    const { id } = await params;
    const firestore = db();
    const ref = firestore.collection("orders").doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
    const data = snap.data()!;
    const tags = Array.isArray(data.tags) ? data.tags : [];
    const isTestOrder = data.isTest === true || tags.includes("test") || tags.includes("demo");
    if (!isTestOrder) {
      throw new ApiError(409, "REAL_ORDER_PROTECTED", "Only test or demo orders can be deleted");
    }
    await ref.delete();
    if (typeof data.clientRequestId === "string" && data.clientRequestId) {
      await firestore.collection("idempotencyKeys").doc(data.clientRequestId).delete().catch(() => {});
    }
    return Response.json({ deleted: true, id });
  } catch (err) { return errorResponse(err); }
}
