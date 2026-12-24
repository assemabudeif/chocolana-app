import { errorResponse } from "@/lib/errors";
import { recoverOrderReceipt } from "@/lib/orders";
import { parseReceiptAccess } from "@/lib/validation";
export const dynamic="force-dynamic";
// Private receipt capability recovery stays active regardless of the public
// orderTracking flag so interrupted checkouts never duplicate orders (#553).
export async function POST(req:Request){
  try { const input=parseReceiptAccess(await req.json().catch(()=>null)); return Response.json(await recoverOrderReceipt(input.clientRequestId,input.receiptToken),{headers:{"Cache-Control":"no-store"}}); } catch(err){ return errorResponse(err); }
}
