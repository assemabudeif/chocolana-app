import { accountError, accountJson, createAddress, listAddresses, requireCustomer } from '@/lib/customer-account';
import { parseAddressCreate } from '@/lib/account-validation';
export const dynamic='force-dynamic';
export async function GET(req:Request){try{const owner=await requireCustomer(req);return accountJson({addresses:await listAddresses(owner)});}catch(e){return accountError(e);}}
export async function POST(req:Request){try{const owner=await requireCustomer(req);const input=parseAddressCreate(await req.json().catch(()=>null));return accountJson({address:await createAddress(owner,input)},201);}catch(e){return accountError(e);}}
