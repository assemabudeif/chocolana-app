import { ApiError } from "@/lib/errors";
import { accountError, accountJson, requireCustomer } from "@/lib/customer-account";
import { mergeFavorites } from "@/lib/favorites";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  try {
    const owner = await requireCustomer(req);
    const body = (await req.json().catch(() => null)) as { productIds?: unknown } | null;
    if (!body || !Array.isArray(body.productIds)) {
      throw new ApiError(400, "VALIDATION", "productIds must be an array");
    }
    return accountJson(await mergeFavorites(owner, body.productIds as string[]));
  } catch (e) { return accountError(e); }
}
