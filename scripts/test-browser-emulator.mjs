// Cloud/CI only: browser flows against a fresh isolated demo project. No real orders.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { chromium } from "playwright";

const projectId = "demo-chocolana";
if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") {
  throw Error("Refusing to run browser test outside local demo emulators");
}
const port = 3167, base = `http://127.0.0.1:${port}`;
const env = { ...process.env, FIREBASE_PROJECT_ID: projectId,
  NEXT_PUBLIC_FIREBASE_API_KEY:"demo-key", NEXT_PUBLIC_FIREBASE_PROJECT_ID:projectId,
  NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL:"http://127.0.0.1:9099",
  IMAGE_STORAGE_PROVIDER:"none", NEXT_TELEMETRY_DISABLED:"1" };
if (process.env.CHOCOLANA_QA_SKIP_BUILD !== "1") {
  const build = spawnSync(process.execPath, ["node_modules/next/dist/bin/next","build"], { env, stdio:"inherit" });
  if (build.status !== 0) throw Error("Cloud test build failed");
}
initializeApp({projectId});
const db = getFirestore();
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(port)], { env, stdio:"inherit" });
let browser;
let passed = 0;
const pass = name => { console.log("PASS",name); passed++; };
const qaPassword="qa-Local123!";
const button = (page,name) => page.getByRole("button",{name,exact:true});
const byLabel = (page,name) => page.getByLabel(name,{exact:true});
const screenshots = process.env.CHOCOLANA_QA_SCREENSHOTS;
async function snap(page,name){ if(screenshots){await mkdir(screenshots,{recursive:true});await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:`${screenshots}/${name}.png`,fullPage:true});} }
async function signup() {
  const email = `qa-${randomUUID()}@example.test`;
  const r = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key",{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email,password:qaPassword,returnSecureToken:true})
  });
  if(!r.ok)throw Error(await r.text()); return {...await r.json(),email};
}
async function login(page,account){
  await page.goto(base+"/admin"); await button(page,"English").click();
  await byLabel(page,"Email").fill(account.email); await byLabel(page,"Password").fill(qaPassword);
  await button(page,"Sign in").click();
}
async function noOverflow(page){
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"horizontal overflow");
}
try {
  for(let i=0;i<60;i++){
    try { const r=await fetch(base,{signal:AbortSignal.timeout(1000)}); if(r.ok)break; }
    catch {}
    await new Promise(r=>setTimeout(r,250));
  }
  const [admin,nonadmin]=await Promise.all([signup(),signup()]);
  await db.collection("admins").doc(admin.localId).set({active:true});
  await db.collection("settings").doc("store").set({orderingOpen:true,pickupEnabled:true,deliveryFeePiasters:2500});
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH}:{}),args:["--no-sandbox"]});
  const guestContext=await browser.newContext({viewport:{width:390,height:844}});
  const shop=await guestContext.newPage(); shop.setDefaultTimeout(12000);
  await shop.goto(base); await shop.getByText("المنتجات غير متاحة حاليًا.",{exact:true}).waitFor();
  assert.equal(await shop.locator("html").getAttribute("dir"),"rtl"); await noOverflow(shop);
  pass("Arabic RTL mobile empty catalog");
  await button(shop,"English").click(); await shop.getByText("Products are not available right now.",{exact:true}).waitFor();
  assert.equal(await shop.locator("html").getAttribute("dir"),"ltr"); await noOverflow(shop); pass("English language and direction");

  const denied=await browser.newPage({viewport:{width:1200,height:900}});
  await login(denied,nonadmin); await denied.getByText("This account is not authorized to manage the store.",{exact:true}).waitFor();
  pass("non-admin account denied by real backend"); await denied.close();

  const owner=await browser.newPage({viewport:{width:1440,height:900}}); owner.setDefaultTimeout(12000);
  await login(owner,admin); await owner.getByRole("heading",{name:"Orders",exact:true}).waitFor(); await noOverflow(owner);
  pass("authorized admin login");
  await button(owner,"Categories").click(); await button(owner,"Add category").click();
  await byLabel(owner,"Slug").fill("qa-chocolate"); await byLabel(owner,"Arabic name").fill("شوكولاتة اختبار");
  await byLabel(owner,"English name").fill("QA Chocolate"); await button(owner,"Save category").click();
  await owner.getByRole("heading",{name:"QA Chocolate",exact:true}).waitFor(); pass("admin category creation");
  await button(owner,"Products").click(); await button(owner,"Add product").click();
  await byLabel(owner,"SKU").fill("QA-001"); await byLabel(owner,"Slug").fill("qa-truffle");
  await byLabel(owner,"Arabic name").fill("ترافل اختبار"); await byLabel(owner,"English name").fill("QA Truffle");
  await byLabel(owner,"Arabic description").fill("وصف للاختبار"); await byLabel(owner,"English description").fill("Test description");
  await owner.locator("form select").selectOption({label:"QA Chocolate"}); await byLabel(owner,"Stock").fill("5");
  await byLabel(owner,"Price (EGP)").fill("123.45"); await button(owner,"Save product").click();
  await owner.getByRole("heading",{name:"QA Truffle",exact:true}).waitFor(); pass("admin product creation and minor-unit price");
  await button(owner,"Edit").click(); await owner.locator("form textarea").nth(1).fill("");
  await byLabel(owner,"Stock").fill("6"); await button(owner,"Save product").click();
  await owner.getByText(/Stock: 6/).waitFor();
  const products=await db.collection("products").where("sku","==","QA-001").get();
  const product=products.docs[0].ref; assert.equal(products.docs[0].data().descriptionEn,"");
  assert.equal(products.docs[0].data().pricePiasters,12345); pass("admin product editing and optional description clearing");
  await button(owner,"Settings").click(); assert.equal(await byLabel(owner,"Delivery city (fixed)").inputValue(),"Mallawi");
  assert.equal(await byLabel(owner,"Delivery city (fixed)").getAttribute("readonly"),"");
  await owner.locator("form input[inputmode=decimal]").fill("25.00"); await button(owner,"Save settings").click();
  await owner.getByRole("status").filter({hasText:"Saved successfully"}).waitFor();
  pass("admin settings persisted, fixed city"); await snap(owner,"admin-desktop");

  await shop.reload(); await shop.getByRole("button",{name:"QA Truffle",exact:true}).waitFor();
  assert.equal(await shop.locator("html").getAttribute("lang"),"en");
  await shop.getByRole("searchbox").fill("no such product"); await shop.getByText("No matching products.",{exact:true}).waitFor();
  await shop.getByRole("searchbox").fill("Truffle");
  await button(shop,"QA Truffle").click(); await shop.getByRole("dialog").waitFor();
  await shop.getByRole("dialog").getByText(/123.45/).waitFor();await snap(shop,"product-detail-mobile"); await shop.getByRole("dialog").getByRole("button",{name:"Add to cart",exact:true}).click();
  await shop.getByRole("dialog").getByRole("button",{name:/Cart/}).click();
  pass("catalog search and live product detail");await snap(shop,"cart-mobile");
  await shop.getByRole("dialog").getByRole("button",{name:"Increase quantity"}).click();
  await shop.getByRole("dialog").getByRole("button",{name:"Checkout",exact:true}).click();
  await byLabel(shop,"Delivery").check(); await byLabel(shop,"Name").fill("Browser QA");
  await byLabel(shop,"Phone number").fill("01000000000"); await byLabel(shop,"Area").fill("QA Area");
  await byLabel(shop,"Street and address").fill("QA Street");
  assert.equal(await byLabel(shop,"City").inputValue(),"Mallawi");
  await shop.getByRole("dialog").getByText(/271.9/).waitFor();
  await button(owner,"Products").click();assert.equal(await owner.getByRole("status").count(),0);await button(owner,"Edit").click();await byLabel(owner,"Stock").fill("7");
  await product.update({pricePiasters:12445});
  await button(shop,"Confirm order").click();await shop.getByText("The amount changed. Review the updated total and confirm again.",{exact:true}).waitFor();
  assert.equal((await db.collection("orders").get()).size,0);assert.equal((await product.get()).data().stock,6);
  await shop.getByRole("dialog").getByText(/273.9/).waitFor();pass("price change requires explicit reconfirmation");
  await snap(shop,"checkout-mobile");
  await shop.route("**/api/orders",async route=>{if(route.request().method()==="POST"){await route.fetch();await route.abort();}else await route.continue();});
  await shop.route("**/api/orders/receipt",route=>route.abort());
  await button(shop,"Confirm order").click();await shop.getByRole("dialog").getByRole("alert").waitFor();
  assert.equal((await db.collection("orders").get()).size,1);
  await shop.unroute("**/api/orders");await shop.unroute("**/api/orders/receipt");
  await shop.reload();await shop.getByText("Your order is received!",{exact:true}).waitFor();pass("lost checkout response and reload recovered private receipt");
  const orders=await db.collection("orders").get(); assert.equal(orders.size,1);
  const order=orders.docs[0]; assert.equal(order.data().totalPiasters,27390);
  assert.equal(order.data().customer.name,"Browser QA");
  assert.equal((await product.get()).data().stock,4); pass("real delivery checkout, server totals and stock");
  await snap(shop,"success-mobile");

  await button(owner,"Save product").click();await owner.getByRole("alert").filter({hasText:"Stock changed"}).waitFor();assert.equal((await product.get()).data().stock,4);pass("stale admin stock edit cannot overwrite checkout");
  await button(owner,"Cancel").click();
  await button(owner,"Orders").click(); await button(owner,"Refresh").click();
  await owner.getByRole("heading",{name:order.data().orderNumber,exact:true}).waitFor();
  await owner.getByText("Browser QA",{exact:false}).waitFor(); pass("customer order appears in authenticated admin");
  owner.once("dialog",d=>void d.accept()); await button(owner,"Cancelled").click();
  await owner.locator(".ca-badge").filter({hasText:"Cancelled"}).waitFor();
  assert.equal((await order.ref.get()).data().status,"cancelled");
  assert.equal((await product.get()).data().stock,6); pass("admin cancellation restores stock");
  await owner.setViewportSize({width:390,height:844}); await noOverflow(owner); await snap(owner,"admin-mobile"); pass("admin mobile responsive");
  await button(owner,"Sign out").click(); await button(owner,"Sign in").waitFor(); pass("admin logout removes private data");
  await shop.getByRole("dialog").getByRole("button",{name:"Continue shopping",exact:true}).click().catch(()=>shop.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).click());
  await shop.setViewportSize({width:1440,height:900}); await shop.reload(); await noOverflow(shop); await snap(shop,"storefront-desktop");
  await shop.setViewportSize({width:390,height:844}); await noOverflow(shop); await snap(shop,"storefront-mobile");
  pass("storefront desktop/mobile responsive");
  await button(shop,"العربية").click();assert.equal(await shop.locator("html").getAttribute("dir"),"rtl");await noOverflow(shop);await snap(shop,"storefront-ar-mobile");
  await shop.setViewportSize({width:1440,height:900});await noOverflow(shop);await snap(shop,"storefront-ar-desktop");pass("Arabic RTL storefront populated at both widths");
  console.log("Browser integration checks passed:",passed);
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  await db.terminate();
}
