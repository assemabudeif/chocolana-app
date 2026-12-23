import { ApiError, errorResponse } from "@/lib/errors";
import { db } from "@/lib/firebase-admin";
import { serialize } from "@/lib/serialize";
export const dynamic="force-dynamic";
export async function GET(_req: Request,{params}:{params:Promise<{id:string}>}){
 try {const {id}=await params; if(id.includes("/"))throw new ApiError(404,"PRODUCT_UNAVAILABLE","Product not found"); const product=await db().collection("products").doc(id).get(); const data=product.data();
 if(!data||data.active!==true||typeof data.categoryId!=="string"||(await db().collection("categories").doc(data.categoryId).get()).data()?.active!==true) throw new ApiError(404,"PRODUCT_UNAVAILABLE","Product not found");
 return Response.json({product:serialize(product.id,data)}); } catch(err){return errorResponse(err)}
}
