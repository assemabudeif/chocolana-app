import { errorResponse } from "@/lib/errors";
import { requireFeatureFlag } from "@/lib/feature-flags";
import { recoverOrderReceipt } from "@/lib/orders";
import { parseReceiptAccess } from "@/lib/validation";
export const dynamic="force-dynamic";
export async function POST(req:Request){
  try { await requireFeatureFlag("orderTracking"); const input=parseReceiptAccess(await req.json().catch(()=>null)); return Response.json(await recoverOrderReceipt(input.clientRequestId,input.receiptToken),{headers:{"Cache-Control":"no-store"}}); } catch(err){ return errorResponse(err); }
}
