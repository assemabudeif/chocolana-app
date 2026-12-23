import { ApiError } from "@/lib/errors";
import { accountError, accountJson, requireCustomer } from "@/lib/customer-account";
import { decodeOrderCursor, listAccountOrders } from "@/lib/account-orders";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const owner = await requireCustomer(req);
    const url = new URL(req.url);
    const rawLimit = url.searchParams.get("limit");
    const limit = rawLimit === null ? 20 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new ApiError(400, "VALIDATION", "limit must be an integer between 1 and 50");
    }
    const rawCursor = url.searchParams.get("cursor");
    const cursor = rawCursor === null ? null : decodeOrderCursor(rawCursor);
    return accountJson(await listAccountOrders(owner, limit, cursor));
  } catch (e) { return accountError(e); }
}
