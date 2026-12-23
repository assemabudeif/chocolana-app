import { errorResponse } from "@/lib/errors";
import { createOrder } from "@/lib/orders";
import { optionalCustomer } from "@/lib/customer-account";
import { isIP } from "node:net";
import { parseCreateOrder } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const input = parseCreateOrder(body);
    const header=process.env.VERCEL==="1" ? req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() : undefined;
    const identity = await optionalCustomer(req);
    const order = await createOrder(input, header && isIP(header) ? header : undefined, identity?.uid ?? null);
    const { replayed, ...rest } = order;
    return Response.json(rest, { status: replayed ? 200 : 201 });
  } catch (err) { return errorResponse(err); }
}
