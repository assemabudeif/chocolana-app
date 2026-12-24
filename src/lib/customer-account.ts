import { ApiError, errorResponse } from './errors';
import { getFeatureFlags, requireFeatureFlag } from './feature-flags';
import { adminAuth, db } from './firebase-admin';
import { enforceRateLimit } from './rate-limit';
import { Timestamp, type DocumentData, type QueryDocumentSnapshot, type Transaction } from 'firebase-admin/firestore';
import type { AddressData, AddressPatch, ProfilePatch } from './account-validation';

export type CustomerIdentity = {uid:string; email:string; emailVerified:boolean; displayName:string};
export type CustomerProfile = {uid:string;email:string;displayName:string;phone:string|null;emailVerified:boolean};
export type SavedAddress = AddressData & { id:string };
const headers = {'Cache-Control':'private, no-store'};
export function accountJson(data: unknown, status=200) { return Response.json(data,{status,headers}); }
export function accountError(error:unknown) { const r=errorResponse(error);r.headers.set('Cache-Control','private, no-store');return r; }
export async function requireCustomer(req: Request): Promise<CustomerIdentity> {
  await requireFeatureFlag('customerAccounts');
  const header=req.headers.get('authorization')??'';
  const token=header.startsWith('Bearer ')?header.slice(7).trim():'';
  if(!token){
    await enforceRateLimit('accountAnon', req);
    throw new ApiError(401,'UNAUTHORIZED','Missing Bearer token');
  }
  let identity: CustomerIdentity;
  try {
    const decoded=await adminAuth().verifyIdToken(token);
    if(!decoded.uid || decoded.uid.includes('/') || !decoded.email || decoded.firebase?.sign_in_provider==='anonymous') throw Error('Email account required');
    identity = {uid:decoded.uid,email:decoded.email,emailVerified:decoded.email_verified===true,displayName:typeof decoded.name==='string'?decoded.name.trim().slice(0,80):''};
  } catch {
    await enforceRateLimit('accountAnon', req);
    throw new ApiError(401,'UNAUTHORIZED','Invalid or expired token');
  }
  await enforceRateLimit('accountApi', req, [`uid:${identity.uid}`], { subjectOnly: true });
  return identity;
}
export async function optionalCustomer(req: Request): Promise<CustomerIdentity | null> {
  // Only a genuinely absent header means guest. A present-but-empty (or
  // malformed / invalid / expired) Authorization header must always fail as 401.
  if (!req.headers.has('authorization')) return null;
  const header = req.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new ApiError(401, 'UNAUTHORIZED', 'Missing Bearer token');
  let identity: CustomerIdentity;
  try {
    const decoded = await adminAuth().verifyIdToken(token);
    if (!decoded.uid || decoded.uid.includes('/') || !decoded.email || decoded.firebase?.sign_in_provider === 'anonymous') {
      throw Error('Email account required');
    }
    identity = {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: decoded.email_verified === true,
      displayName: typeof decoded.name === 'string' ? decoded.name.trim().slice(0, 80) : '',
    };
  } catch {
    throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired token');
  }
  const flags = await getFeatureFlags();
  // When customerAccounts is killed OFF after verifying a real user token, gracefully
  // proceed as guest (null) rather than failing checkout (#553 / #562).
  if (!flags.customerAccounts) return null;
  await enforceRateLimit('accountApi', req, [`uid:${identity.uid}`], { subjectOnly: true });
  return identity;
}
function userRef(id:CustomerIdentity) { return db().collection('users').doc(id.uid); }
function init(identity:CustomerIdentity,now:Timestamp) {return {displayName:identity.displayName,phone:null,createdAt:now,updatedAt:now};}
function publicProfile(i:CustomerIdentity,d:DocumentData):CustomerProfile {
  return {uid:i.uid,email:i.email,displayName:typeof d.displayName==='string'?d.displayName:'',phone:typeof d.phone==='string'?d.phone:null,emailVerified:i.emailVerified};
}
export async function getProfile(identity:CustomerIdentity):Promise<CustomerProfile>{
  const ref=userRef(identity);
  return db().runTransaction(async tx=>{const snap=await tx.get(ref);if(snap.exists)return publicProfile(identity,snap.data()!);const initial=init(identity,Timestamp.now());tx.create(ref,initial);return publicProfile(identity,initial);});
}
export async function updateProfile(identity:CustomerIdentity,input:ProfilePatch):Promise<CustomerProfile>{
  const ref=userRef(identity);
  return db().runTransaction(async tx=>{const snap=await tx.get(ref);const now=Timestamp.now();const current=snap.data()??init(identity,now);const updated={...current,...input,updatedAt:now};if(snap.exists)tx.set(ref,{...input,updatedAt:now},{merge:true});else tx.create(ref,updated);return publicProfile(identity,updated);});
}
const addressData=(d:DocumentData):AddressData=>({label:typeof d.label==='string'?d.label:'',city:'Mallawi',area:typeof d.area==='string'?d.area:'',street:typeof d.street==='string'?d.street:'',notes:typeof d.notes==='string'?d.notes:'',isDefault:d.isDefault===true});
const publicAddress=(doc:QueryDocumentSnapshot):SavedAddress=>({id:doc.id,...addressData(doc.data())});
const oldest=(a:QueryDocumentSnapshot,b:QueryDocumentSnapshot)=>{const av=a.data().createdAt,bv=b.data().createdAt;const at=av instanceof Timestamp?av.toMillis():0,bt=bv instanceof Timestamp?bv.toMillis():0;return at-bt||a.id.localeCompare(b.id);};
const ordered=(docs:QueryDocumentSnapshot[])=>[...docs].sort((a,b)=>Number(b.data().isDefault===true)-Number(a.data().isDefault===true)||oldest(a,b));
export async function listAddresses(identity:CustomerIdentity):Promise<SavedAddress[]> {const snap=await userRef(identity).collection('addresses').get();return ordered(snap.docs).map(publicAddress);}
function notFound():never {throw new ApiError(404,'ADDRESS_NOT_FOUND','Address not found');}
const defaultOf=(docs:QueryDocumentSnapshot[])=>ordered(docs)[0]?.id??null;
// Every address mutation reads and writes the same parent user document. That document
// is a per-owner transaction serialization point, even when concurrent requests add different IDs.
function updateAddressMeta(tx:Transaction,identity:CustomerIdentity,exists:boolean, count:number,defaultAddressId:string|null,now:Timestamp){
 const ref=userRef(identity);const values={addressCount:count,defaultAddressId,updatedAt:now};
 if(exists)tx.set(ref,values,{merge:true});else tx.create(ref,{...init(identity,now),...values});
}
function normalizeDefaults(tx:Transaction,docs:QueryDocumentSnapshot[],chosen:string|null,now:Timestamp,exclude?:string){
 for(const d of docs){if(d.id===exclude)continue;const should=d.id===chosen;if((d.data().isDefault===true)!==should)tx.update(d.ref,{isDefault:should,updatedAt:now});}
}
export async function createAddress(identity:CustomerIdentity,input:AddressData):Promise<SavedAddress>{
 const user=userRef(identity);const collection=user.collection('addresses');const ref=collection.doc();
 return db().runTransaction(async tx=>{const owner=await tx.get(user);const snapshot=await tx.get(collection);const docs=snapshot.docs;
  if(docs.length>=10)throw new ApiError(409,'ADDRESS_LIMIT','Maximum 10 addresses');
  const now=Timestamp.now();const chosen=input.isDefault||!docs.length?ref.id:defaultOf(docs);const value={...input,isDefault:chosen===ref.id};
  normalizeDefaults(tx,docs,chosen,now);tx.create(ref,{...value,createdAt:now,updatedAt:now});updateAddressMeta(tx,identity,owner.exists,docs.length+1,chosen,now);return {id:ref.id,...value};});
}
export async function updateAddress(identity:CustomerIdentity,id:string,input:AddressPatch):Promise<SavedAddress>{
 const user=userRef(identity);const collection=user.collection('addresses');
 return db().runTransaction(async tx=>{const owner=await tx.get(user);const docs=(await tx.get(collection)).docs;const item=docs.find(d=>d.id===id);if(!item)notFound();const existing=addressData(item.data());const now=Timestamp.now();
  if(input.isDefault===false&&existing.isDefault&&docs.length>1)throw new ApiError(400,'DEFAULT_ADDRESS_REQUIRED','Choose another default address first');
  const chosen=input.isDefault===true?id:defaultOf(docs);
  const result={...existing,...input,isDefault:chosen===id};normalizeDefaults(tx,docs,chosen,now,id);tx.update(item.ref,{...result,updatedAt:now});updateAddressMeta(tx,identity,owner.exists,docs.length,chosen,now);return {id,...result};});
}
export async function deleteAddress(identity:CustomerIdentity,id:string):Promise<{deleted:true;defaultAddressId:string|null}>{
 const user=userRef(identity);const collection=user.collection('addresses');
 return db().runTransaction(async tx=>{const owner=await tx.get(user);const docs=(await tx.get(collection)).docs;const item=docs.find(d=>d.id===id);if(!item)notFound();const remaining=docs.filter(d=>d.id!==id);const chosen=defaultOf(remaining);const now=Timestamp.now();
  normalizeDefaults(tx,remaining,chosen,now);tx.delete(item.ref);updateAddressMeta(tx,identity,owner.exists,remaining.length,chosen,now);return {deleted:true,defaultAddressId:chosen};});
}
// Read only the authenticated owner's pending request, without creating one.
export async function getAccountDeletion(identity:CustomerIdentity):Promise<{status:'pending';requestedAt:string}|null>{
 const snap=await userRef(identity).collection('deletionRequests').doc('current').get();
 const prior=snap.data();
 return prior?.status==='pending' && prior.requestedAt instanceof Timestamp
  ? {status:'pending',requestedAt:prior.requestedAt.toDate().toISOString()} : null;
}
export async function requestAccountDeletion(identity:CustomerIdentity):Promise<{created:boolean;deletionRequest:{status:'pending';requestedAt:string}}>{
 const user=userRef(identity);const ref=user.collection('deletionRequests').doc('current');
 return db().runTransaction(async tx=>{const owner=await tx.get(user);const snap=await tx.get(ref);const prior=snap.data();
  if(prior?.status==='pending' && prior.requestedAt instanceof Timestamp)return {created:false,deletionRequest:{status:'pending',requestedAt:prior.requestedAt.toDate().toISOString()}};
  const now=Timestamp.now();if(!owner.exists)tx.create(user,init(identity,now));tx.set(ref,{status:'pending',requestedAt:now});return {created:true,deletionRequest:{status:'pending',requestedAt:now.toDate().toISOString()}};});
}
