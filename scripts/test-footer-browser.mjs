// Real Cloud/CI acceptance using isolated demo emulators; no production mutations.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { chromium } from "playwright";
if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") throw Error("EMULATOR ONLY");
const projectId = "demo-chocolana";
initializeApp({projectId}); const db = getFirestore();
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","3172"],{
  env:{...process.env,FIREBASE_PROJECT_ID:projectId,IMAGE_STORAGE_PROVIDER:"none",NEXT_TELEMETRY_DISABLED:"1"},stdio:"inherit"
});
const base="http://127.0.0.1:3172";
const facebook="https://www.facebook.com/p/%D8%B4%D9%8A%D9%83%D9%88%D9%84%D8%A7%D9%86%D8%A7-%D9%82%D8%B5%D8%B1-%D8%A7%D9%84%D8%B3%D8%B9%D8%A7%D8%AF%D8%A9-61590190786653/";
const settings=db.collection("settings").doc("store");
let browser,passed=0;
const pass=n=>{console.log("PASS",n);passed++;};
async function footerCheck(page) {
  assert.equal(await page.locator("footer").count(),1);
  assert.equal(await page.locator('footer a[href="/admin"]').count(),0);
  const fb=page.locator("footer a[href*='facebook.com']");
  assert.equal(await fb.count(),1);assert.equal(await fb.getAttribute("href"),facebook);
  assert.equal(await fb.getAttribute("target"),"_blank");assert.match(await fb.getAttribute("rel"),/noopener/);
  assert.equal(await page.locator("footer a[href='/#catalog']").count()>0,true);
  assert.equal(await page.locator("footer a[href='/#delivery']").count()>0,true);
  assert.equal(await page.locator("footer a[href='/#about']").count(),1);
  assert.equal(await page.locator("footer a[href='/#faq']").count(),1);
  assert.equal(await page.locator("footer a[href='/account']").count(),1);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
}
async function state(page,route,expected,forbidden) {
  await page.goto(base+route);
  await page.locator("footer").getByText(expected,{exact:false}).first().waitFor();
  const body=await page.locator("body").innerText();
  if(forbidden)assert(!forbidden.test(body),body.slice(0,1500));
  await footerCheck(page);
}
try{
  for(let i=0;i<80;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
  await settings.set({orderingOpen:true,pickupEnabled:true,deliveryFeePiasters:null});
  const now=Timestamp.now();
  await db.collection("categories").doc("qa-footer-cat").set({slug:"qa-footer-cat",nameAr:"اختبار",nameEn:"QA Footer",active:true,sortOrder:1,createdAt:now,updatedAt:now});
  await db.collection("products").doc("qa-footer-product").set({sku:"QA-FOOTER",slug:"qa-footer-product",nameAr:"شوكولاتة اختبار",nameEn:"QA Footer Chocolate",descriptionAr:"اختبار",descriptionEn:"Test",categoryId:"qa-footer-cat",pricePiasters:5000,stock:3,imageUrl:"/img/test-catalog/deep-melt-lotus.jpg",imageUrls:["/img/test-catalog/deep-melt-lotus.jpg"],active:true,createdAt:now,updatedAt:now});
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}:{}),args:["--no-sandbox"]});
  const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(15000);
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await state(page,"/","استلام من المحل",/توصيل داخل ملوي/);
  await page.getByText("شوكولاتة اختبار",{exact:true}).waitFor();assert.equal(await page.locator("html").getAttribute("dir"),"rtl");
  assert.equal(await page.getByRole("button",{name:"السلة ٠",exact:true}).count(),2);
  await page.getByRole("button",{name:"أضف للسلة",exact:true}).click();
  assert.equal(await page.getByRole("button",{name:"السلة ١",exact:true}).count(),2);
  await page.locator("footer").getByRole("button",{name:"السلة ١",exact:true}).click();
  await page.getByRole("dialog",{name:"السلة (١)"}).waitFor();
  await page.getByRole("button",{name:"إغلاق",exact:true}).click();pass("RTL mobile, real catalog, Arabic cart count and functional footer cart");
  await state(page,"/account","استلام من المحل",/توصيل داخل ملوي|توصيل يبقى أسرع/);pass("shared account footer and truthful pickup-only AR");
  await page.locator("footer").getByRole("button",{name:"Switch to English"}).click();
  await page.waitForFunction(()=>document.documentElement.dir==="ltr");
  await state(page,"/","Store pickup",/Delivery in Mallawi|Order for delivery/);await page.setViewportSize({width:1440,height:900});await footerCheck(page);
  await state(page,"/account","Store pickup",/Delivery in Mallawi|make delivery faster/);pass("shared footer, verified Facebook and LTR desktop");
  await settings.set({orderingOpen:true,pickupEnabled:true,deliveryFeePiasters:2500});
  await state(page,"/","Delivery in Mallawi",null);await state(page,"/account","Delivery in Mallawi",null);pass("real delivery configuration automatically updates both footers");
  await settings.set({orderingOpen:false,pickupEnabled:true,deliveryFeePiasters:2500});
  await state(page,"/","Ordering currently closed",/Delivery in Mallawi|Order for delivery/);
  await state(page,"/account","Ordering currently closed",/Delivery in Mallawi|available anytime/);pass("closed store never advertises enabled fulfillment or anytime guest checkout");
  await settings.set({orderingOpen:true,pickupEnabled:true,deliveryFeePiasters:null});
  const demo=db.collection("products").doc("seed-test-footer-demo");
  await demo.set({sku:"QA-DEMO",slug:"qa-footer-demo",nameAr:"اختبار (تجريبي)",nameEn:"QA Footer (Demo)",descriptionAr:"اختبار",descriptionEn:"Demo",categoryId:"qa-footer-cat",pricePiasters:100,stock:2,imageUrl:"/img/test-catalog/deep-melt-lotus.jpg",imageUrls:["/img/test-catalog/deep-melt-lotus.jpg"],active:true,createdAt:now,updatedAt:now});
  await state(page,"/","Store pickup",/Delivery in Mallawi|Order for delivery/);
  await page.getByText("Some catalog products and prices are demonstration data, not confirmed retail prices.",{exact:true}).waitFor();
  assert(await page.locator("#catalog").getAttribute("data-nosnippet")!==null);
  await demo.delete();await page.reload();await page.getByText("QA Footer Chocolate",{exact:true}).waitFor();
  assert.equal(await page.locator("text=Some catalog products and prices are demonstration data").count(),0);
  assert.equal(await page.locator("#catalog").getAttribute("data-nosnippet"),null);
  pass("actual demo inventory is labelled and excluded from snippets; verified inventory clears marker");
  await page.goto(base+"/account");await page.locator("footer a[href='/#faq']").click();
  await page.waitForURL(base+"/#faq");await page.locator("#faq").waitFor();
  await page.locator("footer a[href='/#about']").click();await page.waitForURL(base+"/#about");await page.locator("#about").waitFor();
  pass("FAQ and About anchors work from account and storefront");
  assert.equal((await fetch(base+"/admin")).status,200);assert.deepEqual(errors,[]);pass("admin route remains reachable, no uncaught browser errors");
  console.log("FOOTER BROWSER CHECKS:",passed);
}finally{await browser?.close();server.kill("SIGTERM");await db.terminate();}
