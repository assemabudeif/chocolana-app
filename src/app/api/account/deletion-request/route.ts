import { accountError, accountJson, getAccountDeletion, requestAccountDeletion, requireCustomer } from '@/lib/customer-account';
import { badRequest } from '@/lib/errors';
import { parseDeletionRequest } from '@/lib/account-validation';
export const dynamic='force-dynamic';
export async function GET(req:Request){try{const owner=await requireCustomer(req);return accountJson({deletionRequest:await getAccountDeletion(owner)});}catch(e){return accountError(e);}}
export async function POST(req:Request){try{const owner=await requireCustomer(req);const body=await req.text();let input:unknown={};if(body.trim()){try{input=JSON.parse(body);}catch{throw badRequest('Invalid JSON body');}}parseDeletionRequest(input);const result=await requestAccountDeletion(owner);return accountJson({deletionRequest:result.deletionRequest},result.created?201:200);}catch(e){return accountError(e);}}
