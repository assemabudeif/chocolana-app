import { accountError, accountJson, requireCustomer } from "@/lib/customer-account";
import { deleteFavorite, putFavorite } from "@/lib/favorites";
export const dynamic = "force-dynamic";
export async function PUT(req: Request, ctx: { params: Promise<{ productId: string }> }) {
  try {
    const owner = await requireCustomer(req);
    const { productId } = await ctx.params;
    const result = await putFavorite(owner, productId);
    return accountJson(result, result.created ? 201 : 200);
  } catch (e) { return accountError(e); }
}
export async function DELETE(req: Request, ctx: { params: Promise<{ productId: string }> }) {
  try {
    const owner = await requireCustomer(req);
    const { productId } = await ctx.params;
    return accountJson(await deleteFavorite(owner, productId));
  } catch (e) { return accountError(e); }
}
