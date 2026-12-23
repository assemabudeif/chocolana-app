import { errorResponse } from "@/lib/errors";
import { createOrder } from "@/lib/orders";
import { parseCreateOrder } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const input = parseCreateOrder(body);
    const order = await createOrder(input);
    const { replayed, ...rest } = order;
    return Response.json(rest, { status: replayed ? 200 : 201 });
  } catch (err) { return errorResponse(err); }
}
