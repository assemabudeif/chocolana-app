import { accountError, accountJson, deleteAddress, requireCustomer, updateAddress } from '@/lib/customer-account';
import { parseAddressPatch, validateAddressId } from '@/lib/account-validation';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function PATCH(req:Request,{params}:Context){try{const owner=await requireCustomer(req);const id=validateAddressId((await params).id);const input=parseAddressPatch(await req.json().catch(()=>null));return accountJson({address:await updateAddress(owner,id,input)});}catch(e){return accountError(e);}}
export async function DELETE(req:Request,{params}:Context){try{const owner=await requireCustomer(req);const id=validateAddressId((await params).id);return accountJson(await deleteAddress(owner,id));}catch(e){return accountError(e);}}
