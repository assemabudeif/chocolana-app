import { accountError, accountJson, getProfile, requireCustomer, updateProfile } from '@/lib/customer-account';
import { parseProfilePatch } from '@/lib/account-validation';
export const dynamic='force-dynamic';
export async function GET(req:Request){try{const owner=await requireCustomer(req);return accountJson({profile:await getProfile(owner)});}catch(e){return accountError(e);}}
export async function PATCH(req:Request){try{const owner=await requireCustomer(req);const input=parseProfilePatch(await req.json().catch(()=>null));return accountJson({profile:await updateProfile(owner,input)});}catch(e){return accountError(e);}}
