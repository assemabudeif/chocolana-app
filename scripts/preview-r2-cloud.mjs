import assert from "node:assert/strict";
// Candidate screenshots against isolated Firebase emulators; no real data or order.
import {spawn} from "node:child_process";
import {mkdir} from "node:fs/promises";
import {initializeApp} from "firebase-admin/app";
import {getFirestore,Timestamp} from "firebase-admin/firestore";
import {chromium} from "playwright";
if(process.env.FIRESTORE_EMULATOR_HOST!=="127.0.0.1:8080"||process.env.FIREBASE_AUTH_EMULATOR_HOST!=="127.0.0.1:9099")throw Error("EMULATOR ONLY");
const base="http://127.0.0.1:3182";
initializeApp({projectId:"demo-chocolana"});const db=getFirestore();
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","3182"],{env:{...process.env,FIREBASE_PROJECT_ID:"demo-chocolana",NEXT_TELEMETRY_DISABLED:"1"},stdio:"inherit"});
let browser;
try{
  for(let i=0;i<80;i++){try{if((await fetch(base,{signal:AbortSignal.timeout(1500)})).ok)break}catch{}await new Promise(r=>setTimeout(r,250));}
  const now=Timestamp.now();
  await db.collection("settings").doc("store").set({orderingOpen:true,pickupEnabled:true,deliveryFeePiasters:null});
  await db.collection("categories").doc("seed-category-chocolate").set({slug:"chocolate",nameAr:"شوكولاتة مستوردة",nameEn:"Imported chocolates",active:true,sortOrder:1,imageUrl:null});
  await db.collection("categories").doc("seed-category-snacks").set({slug:"snacks",nameAr:"بسكويت وويفر",nameEn:"Biscuits & wafers",active:true,sortOrder:2,imageUrl:null});
  const prods=[["mulki-kunafa","شوكولاتة مولكي كنافة بالفستق","Mulki Kunafa Pistachio","chocolate"],["mulki-strawberry-kunafa","مولكي كنافة بالفراولة","Mulki Strawberry Kunafa","chocolate"],["deep-melt-lotus","ديب ميلت سبريد لوتس","Deep Melt Lotus","chocolate"],["loacker-break3-hazelnut","ويفر لواكر بالبندق","Loacker Hazelnut Wafer","snacks"]];
  for(const [id,nameAr,nameEn,category] of prods)await db.collection("products").doc("seed-test-"+id).set({sku:"TEST-"+id,slug:id,nameAr,nameEn,descriptionAr:"بيانات تجريبية للمعاينة",descriptionEn:"Demonstration data",categoryId:"seed-category-"+category,pricePiasters:100,compareAtPiasters:null,stock:10,imageUrl:"/img/test-catalog/"+id+".jpg",imageUrls:[],active:true,tags:["test"],createdAt:now,updatedAt:now});
  await mkdir("../r2-previews",{recursive:true});
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:["--no-sandbox"]});
  const page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(20000);
  async function screen(path,name,wait){await page.goto(base+path,{waitUntil:"domcontentloaded"});if(wait)await page.getByText(wait,{exact:true}).first().waitFor();await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(450);await page.screenshot({path:"../r2-previews/"+name+".jpg",type:"jpeg",quality:88,fullPage:false});}
  await screen("/","home-desktop","شوكولاتة مولكي كنافة بالفستق");
  await page.setViewportSize({width:390,height:844});
  await screen("/shop","shop-mobile","شوكولاتة مولكي كنافة بالفستق");
  await screen("/product/seed-test-mulki-kunafa","product-mobile","شوكولاتة مولكي كنافة بالفستق");
  await page.getByRole("button",{name:"أضف للسلة",exact:true}).click();
  await screen("/checkout","checkout-mobile","إتمام الطلب");
  const radio=await page.locator('input[type="radio"]').first().boundingBox();assert(radio && radio.width<=20 && radio.height<=20); assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)); console.log("PREVIEWS 4; checkout radio size and RTL overflow PASS");
}finally{if(browser)await browser.close();server.kill("SIGTERM");await db.terminate()}
