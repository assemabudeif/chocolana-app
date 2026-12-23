import { accountError, accountJson, requireCustomer } from "@/lib/customer-account";
import { FAVORITES_LIMIT, listFavorites } from "@/lib/favorites";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const owner = await requireCustomer(req);
    return accountJson({ favorites: await listFavorites(owner), limit: FAVORITES_LIMIT });
  } catch (e) { return accountError(e); }
}
