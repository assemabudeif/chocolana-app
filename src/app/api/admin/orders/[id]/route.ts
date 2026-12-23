import { requireAdmin } from "@/lib/auth";
import { badRequest, errorResponse } from "@/lib/errors";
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
