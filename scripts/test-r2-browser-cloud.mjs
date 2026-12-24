// Cloud-only real HTTP/UI acceptance. All data and auth accounts are synthetic.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { chromium } from "playwright";
if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" || process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099") throw Error("EMULATOR ONLY");
const projectId="demo-chocolana",base="http://127.0.0.1:3179",password="QA-Cloud-987!";
initializeApp({projectId}); const db=getFirestore();
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","3179"],{env:{...process.env,FIREBASE_PROJECT_ID:projectId,IMAGE_STORAGE_PROVIDER:"none",NEXT_TELEMETRY_DISABLED:"1"},stdio:"inherit"});
let browser,count=0; const pass=name=>{count++;console.log("PASS",name)};
const btn=(p,name)=>p.getByRole("button",{name,exact:true});
async function signup(label){const email="qa-"+label.toLowerCase()+"-"+randomUUID()+"@example.test";const r=await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,displayName:"QA "+label,returnSecureToken:true})});assert(r.ok);return {...await r.json(),email};}
async function login(p,u){await p.goto(base+"/account");await p.locator("#login-email").fill(u.email);await p.locator("#login-password").fill(password);await btn(p,"Log in").click();await btn(p,"Log out").waitFor();}
async function logout(p){await p.goto(base+"/account");await btn(p,"Log out").click();await p.locator("#login-email").waitFor();}
async function ready(p,path){await p.goto(base+path);await p.waitForFunction(()=>document.documentElement.lang==="en");}
async function add(p,id){await ready(p,"/product/"+id);await btn(p,"Add to cart").waitFor();await btn(p,"Add to cart").click();}
async function waitForCart(p,id,qty){await p.waitForFunction(({id,qty})=>JSON.parse(localStorage.getItem("chocolana-cart")||"{}")[id]===qty,{id,qty});}
async function orders(){return (await db.collection("orders").get()).docs.map(x=>({id:x.id,...x.data()}))}
function hasAuth(req){return Boolean(req.headers().authorization)}
async function checkOverflow(page,label){
 const result=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll("body *")].map(e=>({name:e.tagName,cls:e.className?.baseVal??e.className,text:(e.textContent??"").trim().slice(0,60),left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right})).filter(x=>x.left<-2||x.right>innerWidth+2).slice(0,20)}));
 if(result.scrollWidth>result.width+1){console.log("OVERFLOW",label,JSON.stringify(result));await page.screenshot({path:"../r2-overflow.png",fullPage:false});assert.fail(label+" overflow");}
}
const t=Timestamp.now();
const cats=["qa-cat-a","qa-cat-b","qa-cat-hidden"];
const ids=["qa-one","qa-two","qa-hidden","qa-mock"];
try{
 for(let i=0;i<80;i++){try{if((await fetch(base)).ok)break}catch{}await new Promise(r=>setTimeout(r,250))}
 console.log("QA: server ready, creating emulator accounts");
 const [A,B]=await Promise.all([signup("A"),signup("B")]);
 console.log("QA: seeding emulator catalog and profiles");
 await db.collection("settings").doc("store").set({orderingOpen:true,pickupEnabled:true,deliveryFeePiasters:2500});
 for(let i=0;i<cats.length;i++)await db.collection("categories").doc(cats[i]).set({slug:"qa-duplicate-cat",active:i!==2,sortOrder:i,nameAr:"اختبار "+i,nameEn:"QA Category "+i,imageUrl:null});
 for(let i=0;i<ids.length;i++){const id=ids[i];await db.collection("products").doc(id).set({sku:id,slug:"qa-duplicate-product",categoryId:cats[i===3?0:i],active:true,stock:20,pricePiasters:12000+i*100,nameAr:"اختبار منتج "+i,nameEn:["QA One","QA Two","Hidden QA Secret","QA Mock"][i],descriptionAr:"اختبار",descriptionEn:"Synthetic test",imageUrl:null,imageUrls:[],tags:i===3?["mock-only"]:[],createdAt:t,updatedAt:t});}
 await db.collection("users").doc(A.localId).set({displayName:"QA A",phone:"01000001121",createdAt:t,updatedAt:t});
 await db.collection("users").doc(A.localId).collection("addresses").doc("qa-home").set({label:"QA Home",city:"Mallawi",area:"QA Area",street:"QA Secret Street A",notes:"",isDefault:true,createdAt:t,updatedAt:t});
 await db.collection("users").doc(B.localId).set({displayName:"QA B",phone:"01000001122",createdAt:t,updatedAt:t});
 console.log("QA: launch Chromium");
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:["--no-sandbox","--disable-dev-shm-usage"]});
 console.log("QA: Chromium launched");
 const ctx=await browser.newContext({viewport:{width:390,height:844}});
 await ctx.addInitScript(()=>{if(!localStorage.getItem("chocolana-language"))localStorage.setItem("chocolana-language","en")});
 const p=await ctx.newPage();p.setDefaultTimeout(18000);if(process.env.CHOCOLANA_QA_SKIP_ROUTE_MATRIX==="1")await p.setViewportSize({width:1440,height:900});
 const errors=[];p.on("pageerror",e=>errors.push(String(e)));
 const routes=["/","/shop","/category/qa-cat-a","/category/qa-cat-b","/product/qa-one","/product/qa-two","/cart","/checkout","/favorites","/orders","/about","/contact","/faq","/account"];
 if(process.env.CHOCOLANA_QA_SKIP_ROUTE_MATRIX!=="1"){
 for(const viewport of [{width:390,height:844},{width:1440,height:900}]){await p.setViewportSize(viewport);for(const route of routes){console.log("QA route",viewport.width,route);const res=await p.goto(base+route,{waitUntil:"domcontentloaded",timeout:12000});assert.equal(res.status(),200,route);await p.waitForFunction(()=>document.documentElement.lang==="en");await p.waitForTimeout(300);await checkOverflow(p,route+" English");}}
 pass("14 live routes, mobile/desktop English no overflow");
 await p.evaluate(()=>localStorage.setItem("chocolana-language","ar"));
 for(const viewport of [{width:390,height:844},{width:1440,height:900}]){await p.setViewportSize(viewport);for(const route of routes){console.log("QA route",viewport.width,route);const res=await p.goto(base+route,{waitUntil:"domcontentloaded",timeout:12000});assert.equal(res.status(),200,route);await p.waitForFunction(()=>document.documentElement.lang==="ar"&&document.documentElement.dir==="rtl");await p.waitForTimeout(300);await checkOverflow(p,route+" Arabic");}}
 pass("14 live routes, mobile/desktop Arabic RTL no overflow");
 await p.evaluate(()=>localStorage.setItem("chocolana-language","en"));
 }
 await ready(p,"/product/qa-two");await p.getByRole("heading",{name:"QA Two",exact:true}).waitFor();
 await ready(p,"/category/qa-cat-b");await p.getByRole("link",{name:"QA Two",exact:true}).first().waitFor();assert.equal(await p.getByRole("link",{name:"QA One",exact:true}).count(),0);pass("duplicate slug product and category resolved by stable ID");
 await ready(p,"/product/qa-mock");await btn(p,"Add to cart").waitFor();assert(await btn(p,"Add to cart").isDisabled());pass("mock-only product button disabled");
 await ready(p,"/product/qa-one");await btn(p,"Add to favorites").click();await btn(p,"Saved in favorites").waitFor();await btn(p,"Add to cart").click();await waitForCart(p,"qa-one",1);
 await ready(p,"/favorites");await p.getByRole("link",{name:"QA One",exact:true}).waitFor();pass("guest favorite and cart persisted across navigation");
 await p.evaluate(()=>{const key="chocolana-favorites-guest";const items=JSON.parse(localStorage.getItem(key)||"[]");localStorage.setItem(key,JSON.stringify([...items,"qa-missing-fav"]))});
 await login(p,A);await ready(p,"/favorites");await p.getByRole("link",{name:"QA One",exact:true}).waitFor();assert((await db.collection("users").doc(A.localId).collection("favorites").doc("qa-one").get()).exists);
 assert.equal(await p.evaluate(()=>localStorage.getItem("chocolana-favorites-guest")),null);await p.getByText(/skipped 1/i).waitFor();await waitForCart(p,"qa-one",1);pass("guest favorites merged, skipped item disclosed, cart preserved");
 await ready(p,"/checkout");await p.getByLabel("Delivery in Mallawi").check();await p.getByText("QA Home",{exact:true}).waitFor();await p.getByLabel("Full name").fill("QA A");await p.getByLabel("Mobile number").fill("01000001121");
 const aReq=p.waitForRequest(r=>r.url().endsWith("/api/orders") && r.method()==="POST");
 await btn(p,"Place order").click();const ar=await aReq;const ab=ar.postDataJSON();assert(hasAuth(ar));assert.equal(ab.addressId,"qa-home");assert(!("address" in ab));await p.getByRole("heading",{name:"We've received your order!"}).waitFor();
 const linked=(await orders()).find(o=>o.customerUid===A.localId);assert(linked);assert.equal(linked.address.street,"QA Secret Street A");assert.equal(linked.totalPiasters,14500);
 pass("signed checkout uses Bearer and saved address only; real order saved");
 await ready(p,"/orders");await p.getByText(new RegExp(linked.orderNumber)).waitFor();await btn(p,"Order details").click();await p.getByText(/QA Secret Street A/).waitFor();pass("linked order list and detail");
 await logout(p);await ready(p,"/orders");await p.getByText("Sign in to view your past orders and full order details.").waitFor();assert.equal(await p.getByText(new RegExp(linked.orderNumber)).count(),0);
 await login(p,B);await ready(p,"/orders");await p.getByText("No orders in your account yet.").waitFor();assert.equal(await p.getByText(new RegExp(linked.orderNumber)).count(),0);await ready(p,"/favorites");await p.getByText("Nothing saved yet. Save what you like and come back to it later.").waitFor();pass("logout and second account isolate orders and favorites");
 // Account B's successful POST response arrives only after another tab switches to A.
 await add(p,"qa-two");await ready(p,"/checkout");await p.getByText(B.email,{exact:true}).waitFor();await p.getByLabel("Full name").fill("QA B");await p.getByLabel("Mobile number").fill("01000001122");
 let resolvePost,rejectPost,releasePost;
 const realPost=new Promise((resolve,reject)=>{resolvePost=resolve;rejectPost=reject});
 const release=new Promise(resolve=>{releasePost=resolve});
 await p.route("**/api/orders",async route=>{if(route.request().method()==="POST"){try{const req=route.request();const actual=await fetch(base+"/api/orders",{method:"POST",headers:{"Content-Type":"application/json",Authorization:req.headers().authorization},body:req.postData()});const body=await actual.json();resolvePost({status:actual.status,body});await release;await route.fulfill({status:actual.status,json:body})}catch(e){rejectPost(e);await route.abort().catch(()=>{})}}else await route.continue()});
 await btn(p,"Place order").click();const delayed=await realPost;assert.equal(delayed.status,201,JSON.stringify(delayed.body));
 const other=await ctx.newPage();other.setDefaultTimeout(18000);
 try{await logout(other);await login(other,A);await p.getByText(A.email,{exact:true}).waitFor();assert.notEqual(await p.getByLabel("Full name").inputValue(),"QA B");assert.notEqual(await p.getByLabel("Mobile number").inputValue(),"01000001122");releasePost();await p.unrouteAll({behavior:"wait"});assert.equal(await p.getByRole("heading",{name:"We've received your order!"}).count(),0);
 // Re-enter B; recovery remains scoped to its own attempt and must not duplicate the order.
 await logout(other);await login(other,B);await p.getByText(B.email,{exact:true}).waitFor();await btn(p,"Check previous order status").click();await p.getByRole("heading",{name:"We've received your order!"}).waitFor();assert.equal((await orders()).filter(o=>o.id===delayed.body.orderId).length,1);
 pass("delayed account order response cannot leak after cross-tab auth switch; original owner can recover");
 }finally{releasePost();await p.unroute("**/api/orders").catch(()=>{});await other.close();}
 await logout(p);await add(p,"qa-two");await waitForCart(p,"qa-two",1);await ready(p,"/checkout");await p.getByLabel("Full name").fill("Guest QA");await p.getByLabel("Mobile number").fill("01000001123");
 const gReq=p.waitForRequest(r=>r.url().endsWith("/api/orders")&&r.method()==="POST");
 await btn(p,"Place order").click();const gr=await gReq;assert(!hasAuth(gr));const gb=gr.postDataJSON();assert(!("address" in gb));assert(!("addressId" in gb));await p.getByRole("heading",{name:"We've received your order!"}).waitFor();assert((await orders()).some(o=>o.customerUid===null));pass("guest COD pickup omits Authorization/address fields");
 await add(p,"qa-one");await ready(p,"/checkout");await p.getByLabel("Full name").fill("Guest Recovery");await p.getByLabel("Mobile number").fill("01000001124");
 const before=(await orders()).length;const stockBefore=(await db.collection("products").doc("qa-one").get()).data().stock;
 let resolveInterrupted,rejectInterrupted;
 const interrupted=new Promise((resolve,reject)=>{resolveInterrupted=resolve;rejectInterrupted=reject});
 await p.route("**/api/orders",async route=>{if(route.request().method()==="POST"){try{const req=route.request();const real=await fetch(base+"/api/orders",{method:"POST",headers:{"Content-Type":"application/json",...(req.headers().authorization?{Authorization:req.headers().authorization}:{})},body:req.postData()});const body=await real.json();await route.abort();resolveInterrupted({status:real.status,body})}catch(e){rejectInterrupted(e);await route.abort().catch(()=>{})}}else await route.continue()});
 await p.route("**/api/orders/receipt",route=>route.abort());
 await btn(p,"Place order").click();const interruption=await interrupted;assert.equal(interruption.status,201,JSON.stringify(interruption.body));await p.getByText("Could not complete your order. Check previous status or try again.",{exact:true}).waitFor();assert.equal((await orders()).length,before+1);
 await p.unroute("**/api/orders");await p.unroute("**/api/orders/receipt");
 await ready(p,"/orders");await btn(p,"Check your last guest order receipt").click();await p.getByText(new RegExp(interruption.body.orderNumber)).waitFor();pass("guest order receipt resolves from Orders page");
 await ready(p,"/checkout");await p.reload();
 if(!(await p.getByRole("heading",{name:"We've received your order!"}).isVisible())){await btn(p,"Check previous order status").click()}
 await p.getByRole("heading",{name:"We've received your order!"}).waitFor();assert.equal((await orders()).length,before+1);assert.equal((await db.collection("products").doc("qa-one").get()).data().stock,stockBefore-1);pass("lost response recovery after reload; exactly one order and stock decrement");
 const beforeMock=(await db.collection("products").doc("qa-mock").get()).data().stock;
 const mockRes=await fetch(base+"/api/orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({clientRequestId:randomUUID(),receiptToken:randomUUID(),expectedTotalPiasters:12300,items:[{productId:"qa-mock",qty:1}],fulfillment:"pickup",paymentMethod:"cod",customer:{name:"QA Mock",phone:"01000001125"}})});
 assert.equal(mockRes.status,409);assert.equal((await mockRes.json()).error.code,"PRODUCT_UNAVAILABLE");assert.equal((await db.collection("products").doc("qa-mock").get()).data().stock,beforeMock);pass("direct mock-only POST denied without stock mutation");
 const hidden=await(await fetch(base+"/product/qa-hidden")).text();assert(!hidden.includes("Hidden QA Secret"));assert(!hidden.includes("اختبار منتج 2"));pass("hidden category metadata does not leak product name");

 // Enhanced PDP + Toast checks on 390px mobile viewport
 await db.collection("products").doc("qa-rel").set({sku:"qa-rel",slug:"qa-rel",categoryId:"qa-cat-a",active:true,stock:5,pricePiasters:14500,nameAr:"منتج مرتبط",nameEn:"QA Related Treat",descriptionAr:"وصف المنتج",descriptionEn:"Rich test truffle",imageUrl:"/img/test-catalog/mulki-kunafa.jpg",imageUrls:["/img/test-catalog/mulki-kunafa.jpg","/img/test-catalog/coca-coffee.jpg"],tags:[],createdAt:t,updatedAt:t});
 await p.setViewportSize({width:390,height:844});
 await ready(p,"/product/qa-rel");
 await p.getByRole("heading",{name:"QA Related Treat",exact:true}).waitFor();
 await p.getByRole("heading",{name:"Pickup & payment",exact:true}).waitFor();
 await p.getByText("Pay in cash at store pickup").waitFor();
 await p.getByRole("heading",{name:"More from this category",exact:true}).waitFor();
 await p.getByText("QA One",{exact:true}).waitFor();
 assert.equal(await p.locator('[data-pdp-sticky="true"]').isVisible(),true);
 const thumbCount=await p.locator('button[aria-current]').count();assert.equal(thumbCount,1);
 await btn(p,"QA Related Treat — 2").click();
 assert.equal(await btn(p,"QA Related Treat — 2").getAttribute("aria-current"),"true");
 await btn(p,"Quick add to cart").click();
 const addedToast=p.locator('[aria-live="polite"] > div').filter({hasText:"Added to cart"});
 await addedToast.waitFor();
 assert.equal(await addedToast.getAttribute("role"),null);
 // Regression (#679/#680): hover + focus overlap must stay paused when only pointer leaves
 await addedToast.hover();
 await addedToast.getByRole("button",{name:"Close",exact:true}).focus();
 await p.mouse.move(0,0);
 await p.waitForTimeout(4500);
 assert.equal(await addedToast.isVisible(),true);
 await p.keyboard.press("Escape");
 await waitForCart(p,"qa-rel",1);
 await ready(p,"/cart");
 await btn(p,"Remove").click();
 await p.locator('[aria-live="polite"] > div').filter({hasText:"Removed from cart"}).waitFor();
 await btn(p,"Undo").click();
 await waitForCart(p,"qa-rel",1);
 pass("PDP sticky bar, gallery thumbnails, related items, and cart undo toast work on mobile");

 assert.deepEqual(errors,[]);pass("no runtime page errors");
 console.log("R2 BROWSER CHECKS:",count);
}finally{if(browser)await browser.close();server.kill("SIGTERM");await db.terminate()}
