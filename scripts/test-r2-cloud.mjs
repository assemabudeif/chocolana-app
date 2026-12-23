// Cloud/CI only: actual Next.js HTTP routes with synthetic Firebase emulator users and data.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" || process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") throw Error("EMULATOR ONLY");
const project="demo-chocolana";
initializeApp({projectId:project});const db=getFirestore();
const base="http://127.0.0.1:3178";
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","3178"],{env:{...process.env,FIREBASE_PROJECT_ID:project,IMAGE_STORAGE_PROVIDER:"none",NEXT_TELEMETRY_DISABLED:"1"},stdio:"inherit"});
let count=0;const pass=(name,fn)=>{fn();count++;console.log("PASS",name);};
const digest=v=>createHash("sha256").update(v).digest("hex");
async function call(path,{method="GET",token,body,headers={}}={}){
 const r=await fetch(base+path,{method,headers:{...(token?{Authorization:"Bearer "+token}:{}),...(body?{"Content-Type":"application/json"}:{}),...headers},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(60000)});
 if(path.startsWith("/api/account/"))assert.match(r.headers.get("cache-control")??"",/private, no-store/);
 return {status:r.status,data:await r.json()};
}
async function signup(n){const r=await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:n+"-"+randomUUID()+"@example.test",password:"R2-Cloud999!",displayName:"R2 "+n,returnSecureToken:true})});assert(r.ok);return r.json();}
const order=(over={})=>({clientRequestId:randomUUID(),receiptToken:randomUUID(),expectedTotalPiasters:6500,items:[{productId:"r2-order-product",qty:1}],fulfillment:"pickup",paymentMethod:"cod",customer:{name:"R2 QA",phone:"01000001111"},...over});
const orderApi="/api/orders",acct="/api/account/orders",fav="/api/account/favorites",addr="/api/account/addresses";
const code=(r,status,c)=>{assert.equal(r.status,status,JSON.stringify(r.data));assert.equal(r.data.error?.code,c);};
const stamp=Timestamp.now();
async function product(id,extra={}){await db.collection("products").doc(id).set({sku:id,slug:id,categoryId:"r2-cat",active:true,stock:20,pricePiasters:6500,nameAr:"اختبار",nameEn:"QA",createdAt:stamp,updatedAt:stamp,...extra});}
try{
 for(let i=0;i<80;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 const [A,B,C]=await Promise.all([signup("a"),signup("b"),signup("c")]);
 const ao={token:A.idToken},bo={token:B.idToken},co={token:C.idToken};
 await db.collection("settings").doc("store").set({orderingOpen:true,deliveryFeePiasters:2500,pickupEnabled:true});
 await db.collection("categories").doc("r2-cat").set({active:true,slug:"r2-cat",sortOrder:1,nameAr:"اختبار",nameEn:"QA"});
 await db.collection("categories").doc("r2-hidden-cat").set({active:false,slug:"r2-hidden-cat",sortOrder:2,nameAr:"مخفي",nameEn:"Hidden"});
 await product("r2-order-product");await product("r2-hidden-product",{active:false});await product("r2-hidden-category",{categoryId:"r2-hidden-cat"});await product("r2-sold",{stock:0});await product("r2-favorite");
 for(const path of [acct,acct+"/missing",fav]){let r=await call(path);pass("unauthenticated "+path,()=>code(r,401,"UNAUTHORIZED"));}
 let r=await call(orderApi,{method:"POST",token:"invalid",body:order()});pass("invalid order token never becomes guest",()=>code(r,401,"UNAUTHORIZED"));
 const guest=order({customerUid:A.localId});r=await call(orderApi,{method:"POST",body:guest});const guestId=r.data.orderId;pass("Guest creates order without accepting body UID",()=>{assert.equal(r.status,201);assert.equal(r.data.customerLinked,false);});
 assert.equal((await db.collection("orders").doc(guestId).get()).data().customerUid,null);
 // Guest hash remains exact legacy expression (no owner key).
 const oldHash=digest(JSON.stringify({expectedTotalPiasters:guest.expectedTotalPiasters,items:guest.items,fulfillment:guest.fulfillment,paymentMethod:guest.paymentMethod,customer:guest.customer,address:null}));
 assert.equal((await db.collection("idempotencyKeys").doc(guest.clientRequestId).get()).data().payloadHash,oldHash);
 r=await call(orderApi,{method:"POST",body:guest});pass("legacy compatible Guest hash replays",()=>{assert.equal(r.status,200);assert.equal(r.data.orderId,guestId);});
 r=await call(orderApi,{method:"POST",body:guest,...ao});pass("Guest=>Account same attempt rejected",()=>code(r,409,"IDEMPOTENCY_KEY_REUSED"));
 const linked=order({customer:{name:"R2 A",phone:"01000001112"},customerUid:B.localId});
 r=await call(orderApi,{method:"POST",body:linked,...ao});const linkedId=r.data.orderId;pass("verified account order links correct UID",()=>{assert.equal(r.status,201);assert.equal(r.data.customerLinked,true);});
 assert.equal((await db.collection("orders").doc(linkedId).get()).data().customerUid,A.localId);
 r=await call(orderApi,{method:"POST",body:linked,...ao});pass("same owner replay succeeds",()=>{assert.equal(r.status,200);assert.equal(r.data.orderId,linkedId);});
 for(const opt of [{},bo]){r=await call(orderApi,{method:"POST",body:linked,...opt});pass("cross identity replay rejected "+(opt.token?"B":"guest"),()=>code(r,409,"IDEMPOTENCY_KEY_REUSED"));}
 r=await call(orderApi+"/receipt",{method:"POST",body:{clientRequestId:linked.clientRequestId,receiptToken:linked.receiptToken}});pass("existing receipt capability still works without exposing customer",()=>{assert.equal(r.status,200);assert.equal(r.data.orderId,linkedId);assert(!("customer" in r.data));assert(!("customerUid" in r.data));});
 r=await call(addr,{method:"POST",...ao,body:{label:"Home",city:"Mallawi",area:"QA Area",street:"QA Street",notes:"door",isDefault:true}});assert.equal(r.status,201);const aid=r.data.address.id;
 const delivery=order({fulfillment:"delivery",expectedTotalPiasters:9000,addressId:aid,customer:{name:"QA A",phone:"01000001113"}});
 r=await call(orderApi,{method:"POST",body:delivery});pass("saved address requires auth",()=>code(r,401,"UNAUTHORIZED"));
 r=await call(orderApi,{method:"POST",body:delivery,...bo});pass("saved address of different owner is 404",()=>code(r,404,"ADDRESS_NOT_FOUND"));
 r=await call(orderApi,{method:"POST",body:{...delivery,fulfillment:"pickup"},...ao});pass("saved address cannot be used with pickup",()=>code(r,400,"VALIDATION"));
 r=await call(orderApi,{method:"POST",body:{...delivery,address:{city:"Mallawi",area:"x",street:"y"}},...ao});pass("saved and manual addresses mutually exclusive",()=>code(r,400,"VALIDATION"));
 r=await call(orderApi,{method:"POST",body:delivery,...ao});const deliveryId=r.data.orderId;pass("saved address copied from owner, server fee",()=>{assert.equal(r.status,201);assert.equal(r.data.totalPiasters,9000);});
 assert.equal((await db.collection("orders").doc(deliveryId).get()).data().address.street,"QA Street");
 await call(addr+"/"+aid,{method:"DELETE",...ao});
 r=await call(orderApi,{method:"POST",body:delivery,...ao});pass("replay succeeds after saved address deletion",()=>{assert.equal(r.status,200);assert.equal(r.data.orderId,deliveryId);});
 r=await call(acct+"?limit=1",ao);const cursor=r.data.nextCursor;pass("owner list paginated without PII or receipt credentials",()=>{assert.equal(r.status,200);assert.equal(r.data.orders.length,1);assert(cursor);for(const forbidden of ["customer","customerUid","receiptToken","receiptTokenHash","clientRequestId","address"])assert(!(forbidden in r.data.orders[0]));});
 const first=r.data.orders[0].id;
 r=await call(acct+"?limit=1&cursor="+encodeURIComponent(cursor),ao);pass("stable cursor fetches next unique owner order",()=>{assert.equal(r.status,200);assert.equal(r.data.orders.length,1);assert.notEqual(r.data.orders[0].id,first);assert.equal(r.data.nextCursor,null);});
 r=await call(acct+"?cursor="+encodeURIComponent(cursor),bo);pass("foreign cursor never exposes another account",()=>{assert.equal(r.status,200);assert.equal(r.data.orders.length,0);});
 r=await call(acct+"?limit=51",ao);pass("limit validation",()=>code(r,400,"VALIDATION"));
 r=await call(acct+"/"+deliveryId,ao);pass("owner order detail",()=>{assert.equal(r.status,200);assert.equal(r.data.order.address.street,"QA Street");assert.equal(r.data.order.items.length,1);assert(!("receiptToken" in r.data.order));});
 for(const id of [deliveryId,guestId,"missing-order"]){r=await call(acct+"/"+id,bo);pass("other and missing order same 404 "+id,()=>code(r,404,"ORDER_NOT_FOUND"));}
 r=await call(acct+"/"+guestId,ao);pass("Guest order not linked to customer",()=>code(r,404,"ORDER_NOT_FOUND"));
 r=await call(fav+"/r2-favorite",{method:"PUT",...ao});const addedAt=r.data.favorite?.addedAt;pass("favorite first put",()=>{assert.equal(r.status,201);assert(r.data.created);assert(r.data.favorite.available);});
 r=await call(fav+"/r2-favorite",{method:"PUT",...ao});pass("favorite PUT idempotent and timestamp stable",()=>{assert.equal(r.status,200);assert.equal(r.data.created,false);assert.equal(r.data.favorite.addedAt,addedAt);});
 r=await call(fav,bo);pass("favorites isolated by owner",()=>assert.deepEqual(r.data.favorites,[]));
 r=await call(fav+"/r2-sold",{method:"PUT",...ao});pass("active soldout favorite retained unavailable",()=>{assert.equal(r.status,201);assert.equal(r.data.favorite.available,false);});
 for(const id of ["r2-hidden-product","r2-hidden-category","not-found"]){r=await call(fav+"/"+id,{method:"PUT",...ao});pass("new hidden/deleted favorite indistinguishable "+id,()=>code(r,404,"PRODUCT_NOT_FOUND"));}
 await db.collection("products").doc("r2-favorite").update({active:false});
 r=await call(fav,ao);pass("previous favorite survives hiding",()=>assert.equal(r.data.favorites.find(f=>f.productId==="r2-favorite").available,false));
 r=await call(fav+"/merge",{method:"POST",...ao,body:{productIds:["r2-order-product","r2-order-product","r2-hidden-category","not-found"]}});pass("bounded merge deduplicates and skips hidden",()=>{assert.equal(r.status,200);assert.equal(r.data.added,1);assert.equal(r.data.skipped,2);});
 r=await call(fav+"/merge",{method:"POST",...ao,body:{productIds:Array(101).fill("r2-order-product")}});pass("merge >100 rejected",()=>code(r,400,"VALIDATION"));
 r=await call(fav+"/r2-sold",{method:"DELETE",...ao});assert.equal(r.status,200);r=await call(fav+"/r2-sold",{method:"DELETE",...ao});pass("DELETE idempotent",()=>{assert.equal(r.status,200);assert.equal(r.data.deleted,true);});
 // Seed 99 valid favorites then race two new additions; no writes to Production.
 const batch=db.batch();for(let i=0;i<101;i++){const id="r2-limit-"+i;batch.set(db.collection("products").doc(id),{sku:id,slug:id,active:true,stock:1,pricePiasters:1,nameEn:"QA",nameAr:"اختبار",categoryId:"r2-cat"});if(i<99)batch.set(db.collection("users").doc(C.localId).collection("favorites").doc(id),{productId:id,createdAt:stamp,updatedAt:stamp});}
 await batch.commit();
 const race=await Promise.all([99,100].map(i=>call(fav+"/r2-limit-"+i,{method:"PUT",...co})));pass("concurrent favorites bound 100",()=>assert.deepEqual(race.map(x=>x.status).sort(),[201,409]));
 r=await call(fav,co);assert.equal(r.data.favorites.length,100);
 r=await call(fav+"/merge",{method:"POST",...co,body:{productIds:["r2-order-product"]}});pass("full merge skips without deleting existing",()=>{assert.equal(r.status,200);assert.equal(r.data.added,0);assert.equal(r.data.skipped,1);assert.equal(r.data.favorites.length,100);});
 r=await call(orderApi,{method:"POST",headers:{Authorization:""},body:order()});pass("empty authorization header never becomes guest",()=>code(r,401,"UNAUTHORIZED"));
 for(const path of [acct+"?cursor=bad",acct+"?cursor=",acct+"?cursor="+Buffer.from(JSON.stringify({id:"qa",createdAtMillis:Number.MAX_SAFE_INTEGER})).toString("base64url")]){r=await call(path,ao);pass("malformed cursor rejected "+path.split("=")[1],()=>code(r,400,"INVALID_CURSOR"));}
 // A favorite may be the customer's first API use. The parent must be a normal customer profile.
 r=await call(fav+"/r2-order-product",{method:"PUT",...bo});
 pass("first favorite initializes complete profile",()=>{assert.equal(r.status,201);assert.equal(r.data.favorite.productId,"r2-order-product");});
 const bProfile=(await db.collection("users").doc(B.localId).get()).data();
 assert.equal(bProfile.phone,null);assert.equal(typeof bProfile.displayName,"string");
 assert(bProfile.createdAt instanceof Timestamp);assert(bProfile.updatedAt instanceof Timestamp);
 r=await call("/api/account/profile",bo);assert.equal(r.status,200);
 await db.collection("users").doc(B.localId).update({displayName:"QA Profile Preserved",phone:"01000001114"});
 for(let i=0;i<8;i++){
   const [put,del]=await Promise.all([call(fav+"/r2-order-product",{method:"PUT",...bo}),call(fav+"/r2-order-product",{method:"DELETE",...bo})]);
   assert([200,201].includes(put.status),JSON.stringify(put));assert.equal(put.data.favorite.productId,"r2-order-product");assert.equal(typeof put.data.favorite.available,"boolean");assert.equal(del.status,200);
 }
 const preserved=(await db.collection("users").doc(B.localId).get()).data();
 pass("concurrent PUT and DELETE return valid response and preserve profile",()=>{assert.equal(preserved.displayName,"QA Profile Preserved");assert.equal(preserved.phone,"01000001114");});
 console.log("R2 API CHECKS:",count);
}finally{server.kill("SIGTERM");await db.terminate();}
