import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
if(process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099') throw Error('emulator only');
const projectId='demo-chocolana';
initializeApp({projectId}); const db=getFirestore();
const base='http://127.0.0.1:3167';
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3167'],{env:{...process.env,FIREBASE_PROJECT_ID:projectId,IMAGE_STORAGE_PROVIDER:'none',NEXT_TELEMETRY_DISABLED:'1'},stdio:'inherit'});
async function call(path,{method='GET',body,token}={}){const r=await fetch(base+path,{method,headers:{...(body?{'content-type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)}); return {status:r.status, data:await r.json()};}
let passed=0; const check=(name,fn)=>{fn(); passed++; console.log('PASS',name)};
async function signup(){const r=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:`qa-${randomUUID()}@example.test`,password:'qa-Strong987!',returnSecureToken:true})}); if(!r.ok)throw Error(await r.text());return r.json()}
try {
 for(let i=0;i<50;i++){try{await fetch(base,{signal:AbortSignal.timeout(1000)});break}catch{await new Promise(r=>setTimeout(r,250))}}
 const admin=await signup(), guest=await signup(); await db.collection('admins').doc(admin.localId).set({active:true}); await db.collection('settings').doc('store').set({orderingOpen:true,deliveryFeePiasters:2500,deliveryCityAr:'ملوي',deliveryCityEn:'Mallawi',pickupEnabled:true});
 await db.collection('categories').doc('qatestcat').set({active:true,slug:'qa-cat',sortOrder:1,nameAr:'اختبار',nameEn:'QA'});
 const product=db.collection('products').doc('qatestproduct'); await product.set({sku:'qa',slug:'qa-product',categoryId:'qatestcat',active:true,stock:3,pricePiasters:12345,nameAr:'اختبار',nameEn:'QA'});
 let x=await call('/api/catalog'); check('catalog returns fixture',()=>{assert.equal(x.status,200);assert(x.data.products.some(p=>p.id==='qatestproduct'));});
 x=await call('/api/admin/orders');check('anonymous admin forbidden',()=>assert.equal(x.status,401));
 x=await call('/api/admin/orders',{token:guest.idToken});check('non-admin forbidden',()=>assert.equal(x.status,403));
 const order={clientRequestId:randomUUID(),receiptToken:randomUUID(),expectedTotalPiasters:12345,items:[{productId:'qatestproduct',qty:1}],fulfillment:'pickup',paymentMethod:'cod',customer:{name:'QA',phone:'01000000000'},totalPiasters:1};
 x=await call('/api/orders',{method:'POST',body:{...order,expectedTotalPiasters:1}});check('price acknowledgement mismatch rejected',()=>{assert.equal(x.status,409);assert.equal(x.data.error.code,'PRICE_CHANGED')});assert.equal((await product.get()).data().stock,3);
 x=await call('/api/orders',{method:'POST',body:order});const id=x.data.orderId;check('server pricing and accepted pickup',()=>{assert.equal(x.status,201);assert.equal(x.data.totalPiasters,12345);assert(id);});
 x=await call('/api/orders/receipt',{method:'POST',body:{clientRequestId:order.clientRequestId,receiptToken:randomUUID()}});check('wrong receipt secret denied',()=>assert.equal(x.status,404));
 x=await call('/api/orders/receipt',{method:'POST',body:{clientRequestId:order.clientRequestId,receiptToken:order.receiptToken}});check('lost response receipt recovery is private',()=>{assert.equal(x.status,200);assert.equal(x.data.orderId,id);assert(!('customer' in x.data));});
 x=await call('/api/orders',{method:'POST',body:order});check('idempotent replay',()=>{assert.equal(x.status,200);assert.equal(x.data.orderId,id);});
 x=await call('/api/orders',{method:'POST',body:{...order,items:[{productId:'qatestproduct',qty:2}]}});check('same key different payload rejected',()=>{assert.equal(x.status,409);assert.equal(x.data.error.code,'IDEMPOTENCY_KEY_REUSED')});
 assert.equal((await product.get()).data().stock,2); check('stock decremented once',()=>{});
 x=await call('/api/admin/products/qatestproduct',{method:'PATCH',token:admin.idToken,body:{stock:10,expectedStock:3}});check('stale absolute stock edit rejected',()=>{assert.equal(x.status,409);assert.equal(x.data.error.code,'STOCK_CHANGED');});assert.equal((await product.get()).data().stock,2);
 const competing={...order,expectedTotalPiasters:24690,items:[{productId:'qatestproduct',qty:2}]};const race=await Promise.all([call('/api/orders',{method:'POST',body:{...competing,clientRequestId:randomUUID()}}),call('/api/orders',{method:'POST',body:{...competing,clientRequestId:randomUUID()}})]);check('concurrent orders cannot oversell',()=>assert.deepEqual(race.map(r=>r.status).sort(),[201,409]));assert.equal((await product.get()).data().stock,0);
 x=await call('/api/admin/orders',{token:admin.idToken});check('admin sees real orders',()=>{assert.equal(x.status,200);assert(x.data.orders.some(o=>o.id===id))});
 x=await call('/api/admin/orders/'+id,{method:'PATCH',token:admin.idToken,body:{status:'cancelled'}});check('cancel succeeds',()=>assert.equal(x.status,200));assert.equal((await product.get()).data().stock,1);
 x=await call('/api/admin/orders/'+id,{method:'PATCH',token:admin.idToken,body:{status:'cancelled'}});check('repeat cancellation rejected',()=>assert.equal(x.status,409));assert.equal((await product.get()).data().stock,1);
 x=await call('/api/admin/settings',{method:'PATCH',token:admin.idToken,body:{deliveryCityEn:'Cairo'}}); check('admin API cannot change delivery city',()=>assert.equal(x.status,400));
 await db.collection('settings').doc('store').update({deliveryCityAr:'القاهرة',deliveryCityEn:'Cairo'});
 x=await call('/api/settings'); check('public delivery city remains fixed despite legacy settings',()=>{assert.equal(x.data.settings.deliveryCityEn,'Mallawi');assert.equal(x.data.settings.deliveryCityAr,'ملوي')});
 x=await call('/api/orders',{method:'POST',body:{...order,clientRequestId:randomUUID(),fulfillment:'delivery',address:{city:'Cairo',area:'QA',street:'QA'}}});check('delivery other city rejected',()=>{assert.equal(x.status,400);assert.equal(x.data.error.code,'DELIVERY_CITY_NOT_SUPPORTED')});
 x=await call('/api/orders',{method:'POST',body:{...order,clientRequestId:randomUUID(),expectedTotalPiasters:14845,fulfillment:'delivery',address:{city:'Mallawi',area:'QA',street:'QA'}}});check('delivery adds configured fee',()=>{assert.equal(x.status,201);assert.equal(x.data.totalPiasters,14845)});
 await product.update({stock:100});
 x=await call('/api/orders',{method:'POST',body:{...order,clientRequestId:randomUUID(),items:[{productId:'qatestproduct',qty:11}],expectedTotalPiasters:135795}});check('quantity limit enforced',()=>{assert.equal(x.status,400);assert.equal(x.data.error.code,'QUANTITY_LIMIT')});
 await db.collection('settings').doc('store').delete();
 x=await call('/api/orders',{method:'POST',body:{...order,clientRequestId:randomUUID()}});check('ordering defaults closed',()=>{assert.equal(x.status,409);assert.equal(x.data.error.code,'ORDERING_CLOSED')});
 await db.collection('settings').doc('store').set({orderingOpen:true,pickupEnabled:true,deliveryFeePiasters:2500});
 await db.collection('categories').doc('qatestcat').update({active:false});
 x=await call('/api/products/by-id/qatestproduct');check('inactive category hides detail',()=>assert.equal(x.status,404));
 x=await call('/api/orders',{method:'POST',body:{...order,clientRequestId:randomUUID()}});check('inactive category rejects checkout',()=>{assert.equal(x.status,409);assert.equal(x.data.error.code,'PRODUCT_UNAVAILABLE')});
 await db.collection('categories').doc('qatestcat').update({active:true});
 await db.collection('products').doc('qa-duplicate-slug').set({sku:'duplicate',slug:'qa-product',categoryId:'qatestcat',active:true,stock:3,pricePiasters:999,nameAr:'اختبار آخر',nameEn:'Duplicate'});
 x=await call('/api/products/by-id/qa-duplicate-slug');check('product detail uses unambiguous document ID',()=>{assert.equal(x.status,200);assert.equal(x.data.product.id,'qa-duplicate-slug')});
 for(let i=0;i<8;i++){const l=await call('/api/orders',{method:'POST',body:{...order,clientRequestId:randomUUID(),receiptToken:randomUUID(),customer:{name:'Limit QA',phone:'01000000009'}}});assert.equal(l.status,201);}
 x=await call('/api/orders',{method:'POST',body:{...order,clientRequestId:randomUUID(),receiptToken:randomUUID(),customer:{name:'Limit QA',phone:'01000000009'}}});check('phone throttling rejects excessive orders',()=>{assert.equal(x.status,429);assert.equal(x.data.error.code,'RATE_LIMITED')});
 console.log('API E2E checks passed:',passed);
}finally{server.kill('SIGTERM'); await db.terminate()}
