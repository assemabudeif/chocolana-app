import { requireAdmin } from "@/lib/auth";
import { ApiError, badRequest, errorResponse } from "@/lib/errors";
import { db } from "@/lib/firebase-admin";
import { updateOrderStatus } from "@/lib/orders";
import type { OrderLine, OrderStatus } from "@/lib/types";
import { FieldValue, Timestamp } from "firebase-admin/firestore";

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

/**
 * Atomically archives a test/demo order without hard-deleting it or removing its
 * idempotency key:
 * 1) Cancels the order (`status: "cancelled"`, `archived: true`) and restores item stock once.
 * 2) Preserves the `orders/{id}` and `idempotencyKeys/{clientRequestId}` docs so
 *    re-sending the same `clientRequestId + receiptToken` replays the original order.
 */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin(req);
    const { id } = await params;
    const firestore = db();
    const orderRef = firestore.collection("orders").doc(id);
    const now = Timestamp.now();

    await firestore.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
      const data = snap.data()!;
      const tags = Array.isArray(data.tags) ? data.tags : [];
      const isTestOrder = data.isTest === true || tags.includes("test") || tags.includes("demo");
      if (!isTestOrder) {
        throw new ApiError(409, "REAL_ORDER_PROTECTED", "Only test or demo orders can be archived");
      }

      if (data.stockRestored !== true && data.status !== "cancelled") {
        const items = Array.isArray(data.items) ? (data.items as OrderLine[]) : [];
        const prodRefs = items.map((line) => firestore.collection("products").doc(line.productId));
        const prodSnaps = await Promise.all(prodRefs.map((ref) => tx.get(ref)));
        items.forEach((line, idx) => {
          if (prodSnaps[idx]?.exists) {
            tx.update(prodRefs[idx], {
              stock: FieldValue.increment(line.qty),
              updatedAt: now,
            });
          }
        });
      }

      tx.update(orderRef, {
        status: "cancelled",
        stockRestored: true,
        archived: true,
        archivedAt: now,
        updatedAt: now,
      });
    });

    return Response.json({ deleted: true, archived: true, id });
  } catch (err) { return errorResponse(err); }
}
