import { accountError, accountJson, requireCustomer } from "@/lib/customer-account";
import { getAccountOrder } from "@/lib/account-orders";
export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const owner = await requireCustomer(req);
    const { id } = await ctx.params;
    return accountJson({ order: await getAccountOrder(owner, id) });
  } catch (e) { return accountError(e); }
}
