import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099') throw Error('EMULATOR ONLY');
const projectId = 'demo-chocolana';
const app = initializeApp({projectId});const db=getFirestore(app);const auth=getAuth(app);
const base='http://127.0.0.1:3169';
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3169'],{env:{...process.env,FIREBASE_PROJECT_ID:projectId,IMAGE_STORAGE_PROVIDER:'none',NEXT_TELEMETRY_DISABLED:'1'},stdio:'inherit'});
const api=async(path,opts={})=>{const {method='GET',token,body,rawBody}=opts;const r=await fetch(base+path,{method,headers:{...(token?{Authorization:`Bearer ${token}`} :{}),...((body||rawBody)?{'Content-Type':'application/json'}:{})},body:rawBody??(body?JSON.stringify(body):undefined),signal:AbortSignal.timeout(15000)});if(path.startsWith('/api/account/')) assert.match(r.headers.get('cache-control')??'',/no-store/);return {status:r.status,data:await r.json()};};
const identity=async(action,body)=>{const r=await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:${action}?key=demo-key`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,returnSecureToken:true})});if(!r.ok)throw Error(`Auth emulator ${action} ${r.status}`);return r.json();};
let passCount=0;const pass=(name,fn)=>{fn();passCount++;console.log('PASS',name)};
const profile='/api/account/profile',addresses='/api/account/addresses',del='/api/account/deletion-request';
const data=(i,def=false)=>({label:`Home ${i}`,city:'Mallawi',area:`QA area ${i}`,street:'QA street',notes:'',isDefault:def});
const login=(email,password)=>identity('signInWithPassword',{email,password});
try{
 for(let i=0;i<60;i++){try{const r=await fetch(base,{signal:AbortSignal.timeout(1000)});if(r.ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 const password='Qa-Strong-987!';const A=await identity('signUp',{email:`a-${randomUUID()}@example.test`,password});const B=await identity('signUp',{email:`b-${randomUUID()}@example.test`,password});const admin=await identity('signUp',{email:`admin-${randomUUID()}@example.test`,password});
 await db.collection('admins').doc(admin.localId).set({active:true});
 for(const path of [profile,addresses,del]){const x=await api(path,{method:path===del?'POST':'GET'});pass(`401 no token ${path}`,()=>assert.equal(x.status,401));}
 let x=await api(profile,{token:'not-a-token'});pass('401 invalid token',()=>assert.equal(x.status,401));
 x=await api(profile,{token:A.idToken});pass('profile owner and verification',()=>{assert.equal(x.status,200);assert.equal(x.data.profile.uid,A.localId);assert.equal(x.data.profile.email,A.email);assert.equal(x.data.profile.emailVerified,false);assert(!('role' in x.data.profile));});
 x=await api(profile,{method:'PATCH',token:A.idToken,body:{displayName:'Assem QA',phone:'+20 1012345678'}});pass('profile update normalizes phone',()=>{assert.equal(x.status,200);assert.equal(x.data.profile.displayName,'Assem QA');assert.equal(x.data.profile.phone,'01012345678');});
 x=await api(profile,{method:'PATCH',token:A.idToken,body:{uid:B.localId,role:'admin',emailVerified:true}});pass('reject overposting',()=>assert.equal(x.status,400));
 x=await api(profile,{method:'PATCH',token:A.idToken,body:{phone:'123'}});pass('invalid phone',()=>assert.equal(x.status,400));
 x=await api(profile,{token:B.idToken});pass('profile isolation',()=>{assert.equal(x.data.profile.uid,B.localId);assert.notEqual(x.data.profile.displayName,'Assem QA');});
 await auth.updateUser(A.localId,{emailVerified:true});const fresh=await login(A.email,password);x=await api(profile,{token:fresh.idToken});pass('fresh verified token updates profile',()=>assert.equal(x.data.profile.emailVerified,true));
 x=await api(addresses,{method:'POST',token:A.idToken,body:{...data(0),city:'Cairo'}});pass('reject unsupported city',()=>assert.equal(x.status,400));
 x=await api(addresses,{method:'POST',token:A.idToken,body:data(1)});pass('first address default',()=>{assert.equal(x.status,201);assert.equal(x.data.address.isDefault,true);});const id1=x.data.address.id;
 x=await api(addresses,{method:'POST',token:A.idToken,body:data(2,true)});pass('new default created',()=>{assert.equal(x.status,201);assert.equal(x.data.address.isDefault,true);});const id2=x.data.address.id;
 x=await api(addresses+'/'+id2,{method:'PATCH',token:A.idToken,body:{isDefault:false}});pass('cannot unset current default without choosing replacement',()=>{assert.equal(x.status,400);assert.equal(x.data.error.code,'DEFAULT_ADDRESS_REQUIRED');});
 x=await api(addresses,{token:A.idToken});pass('only one default and default first',()=>{assert.equal(x.status,200);assert.equal(x.data.addresses.length,2);assert.equal(x.data.addresses[0].id,id2);assert.equal(x.data.addresses.filter(a=>a.isDefault).length,1);});
 x=await api(addresses,{token:B.idToken});pass('B sees empty own address list',()=>assert.equal(x.data.addresses.length,0));
 for(const method of ['PATCH','DELETE']){x=await api(addresses+'/'+id1,{method,token:B.idToken,...(method==='PATCH'?{body:{label:'malicious'}}:{})});pass(`cross-user ${method} denied`,()=>assert.equal(x.status,404));}
 const races=await Promise.all([api(addresses+'/'+id1,{method:'PATCH',token:A.idToken,body:{isDefault:true}}),api(addresses+'/'+id2,{method:'PATCH',token:A.idToken,body:{isDefault:true}})]);pass('concurrent default adjustments complete',()=>assert(races.every(r=>r.status===200)));
 x=await api(addresses,{token:A.idToken});pass('default invariant after race',()=>assert.equal(x.data.addresses.filter(a=>a.isDefault).length,1));const currentDefault=x.data.addresses.find(a=>a.isDefault).id;
 x=await api(addresses+'/'+currentDefault,{method:'DELETE',token:A.idToken});pass('delete default promotes remaining',()=>{assert.equal(x.status,200);assert.equal(x.data.deleted,true);assert(x.data.defaultAddressId);});
 x=await api(addresses,{token:A.idToken});pass('remaining address default',()=>{assert.equal(x.data.addresses.length,1);assert.equal(x.data.addresses[0].isDefault,true);});
 for(let i=3;i<11;i++){x=await api(addresses,{method:'POST',token:A.idToken,body:data(i)});assert.equal(x.status,201);}
 const createRace=await Promise.all([api(addresses,{method:'POST',token:A.idToken,body:data(11)}),api(addresses,{method:'POST',token:A.idToken,body:data(12)})]);pass('concurrent max-ten race',()=>{assert.equal(createRace.filter(r=>r.status===201).length,1);assert(createRace.some(r=>[400,409].includes(r.status)));});
 x=await api(addresses,{token:A.idToken});pass('max 10 maintained',()=>{assert.equal(x.data.addresses.length,10);assert.equal(x.data.addresses.filter(a=>a.isDefault).length,1);});
 x=await api(del);pass('deletion status requires auth',()=>assert.equal(x.status,401));
 x=await api(del,{token:A.idToken});pass('deletion status initially null',()=>assert.deepEqual(x.data,{deletionRequest:null}));
 x=await api(del,{method:'POST',token:A.idToken,rawBody:'{malformed'});pass('malformed deletion JSON rejected',()=>assert.equal(x.status,400));
 x=await api(del,{method:'POST',token:A.idToken,body:{}});pass('deletion request pending',()=>{assert.equal(x.status,201);assert.equal(x.data.deletionRequest.status,'pending');});const deletion=x.data.deletionRequest;
 x=await api(del,{method:'POST',token:A.idToken,body:{}});pass('deletion request idempotent',()=>{assert.equal(x.status,200);assert.deepEqual(x.data.deletionRequest,deletion);});
 x=await api(del,{token:A.idToken});pass('deletion status persisted',()=>assert.deepEqual(x.data.deletionRequest,deletion));
 x=await api(del,{token:B.idToken});pass('deletion status owner isolation',()=>assert.deepEqual(x.data,{deletionRequest:null}));
 const still=await login(A.email,password);pass('request does not delete auth account',()=>assert.equal(still.localId,A.localId));
 x=await api('/api/admin/orders',{token:admin.idToken});pass('admin auth regression',()=>assert.equal(x.status,200));
 x=await api('/api/admin/orders',{token:B.idToken});pass('customer never admin',()=>assert.equal(x.status,403));
 x=await api('/api/catalog');pass('guest catalog regression',()=>assert.equal(x.status,200));
 console.log('P1 INDEPENDENT API ACCEPTANCE:',passCount,'passing checks; no-store asserted on every account response');
}finally{server.kill('SIGTERM');await db.terminate();}
