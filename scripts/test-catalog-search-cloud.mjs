// Synthetic Firestore emulator only. Exercises the real HTTP catalog endpoint.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {initializeApp} from "firebase-admin/app";
import {getFirestore} from "firebase-admin/firestore";

if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" ||
    process.env.GCLOUD_PROJECT !== "demo-chocolana") throw Error("Demo emulator only");
const projectId = "demo-chocolana";
initializeApp({projectId});
const db = getFirestore();
const base = "http://127.0.0.1:3184";
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","3184"], {
  env: {...process.env, FIREBASE_PROJECT_ID: projectId, NEXT_TELEMETRY_DISABLED:"1"}, stdio:"inherit"
});
let passed = 0;
const expected = async (search, ids, category) => {
  const q = new URLSearchParams({search,...(category ? {category} : {})});
  const r = await fetch(base+"/api/catalog?"+q, {signal:AbortSignal.timeout(30000)});
  assert.equal(r.status,200);
  const json=await r.json();
  assert.deepEqual(json.products.map(p=>p.id).sort(),[...ids].sort());
  assert(!json.categories.some(c=>c.id==="search-hidden"));
  console.log("PASS",JSON.stringify({search,category,ids})); passed++;
};
try {
  const a={active:true,sortOrder:1,nameEn:"Chocolate",nameAr:"شوكولاتة"};
  await db.collection("categories").doc("search-a").set({...a,slug:"search-a"});
  await db.collection("categories").doc("search-b").set({...a,sortOrder:2,slug:"search-b"});
  await db.collection("categories").doc("search-hidden").set({...a,active:false,slug:"search-hidden"});
  const product={active:true,stock:2,pricePiasters:3500,nameEn:"Cocoa",nameAr:"كاكاو",sku:"SKU-01",tags:["crunch"],descriptionEn:"Velvety pecan filling",descriptionAr:"حشوة الكاجو",categoryId:"search-a"};
  await db.collection("products").doc("search-visible").set(product);
  await db.collection("products").doc("search-other").set({...product,categoryId:"search-b",sku:"SKU-02",descriptionEn:"Velvety almond",descriptionAr:"حشوة اللوز",tags:["other"]});
  await db.collection("products").doc("search-inactive").set({...product,active:false});
  await db.collection("products").doc("search-hidden-product").set({...product,categoryId:"search-hidden"});
  await db.collection("products").doc("search-legacy").set({...product,nameAr:"قديم",nameEn:"Legacy",sku:"LEG-03",descriptionAr:"",descriptionEn:"",tags:null});
  let ready=false;
  for(let i=0;i<90;i++){
    try { if((await fetch(base+"/api/settings")).ok){ready=true;break;} } catch {}
    await new Promise(r=>setTimeout(r,250));
  }
  assert(ready,"Next app failed to start");
  await expected("pecan",["search-visible"]);
  await expected("الكاجو",["search-visible"]);
  await expected("  VELVETY  ",["search-visible","search-other"]);
  await expected("COCOA",["search-visible","search-other"]);
  await expected("كاكاو",["search-visible","search-other"]);
  await expected("SKU-01",["search-visible"]);
  await expected("crunch",["search-visible"]);
  await expected("legacy",["search-legacy"]);
  await expected("velvety",["search-other"],"search-b");
  await expected("pecan",[],"search-b");
  await expected("pecan",[],"search-hidden");
  await expected("not-a-real-query",[]);
  await expected("",["search-visible","search-other","search-legacy"]);
  console.log("CATALOG SEARCH HTTP CHECKS",passed);
} finally {
  server.kill("SIGTERM");
  await db.terminate();
}
