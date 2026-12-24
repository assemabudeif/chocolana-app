// Browser acceptance using actual Firestore/Auth emulator and Next.js HTTP routes.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {initializeApp} from "firebase-admin/app";
import {getFirestore} from "firebase-admin/firestore";
import {chromium} from "playwright";
if(process.env.FIRESTORE_EMULATOR_HOST!=="127.0.0.1:8080" || process.env.FIREBASE_AUTH_EMULATOR_HOST!=="127.0.0.1:9099" || process.env.GCLOUD_PROJECT!=="demo-chocolana") throw Error("Demo emulator only");
const projectId="demo-chocolana", base="http://127.0.0.1:3185";
initializeApp({projectId});const db=getFirestore();
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","3185"],{env:{...process.env,FIREBASE_PROJECT_ID:projectId,NEXT_TELEMETRY_DISABLED:"1"},stdio:"inherit"});
let browser,count=0;
const pass=x=>{console.log("PASS",x);count++};
const paths=["/","/shop","/category/core-cat","/product/core-low","/cart","/checkout","/favorites","/orders","/about","/contact","/faq","/account","/admin"];
const product=(id,price,stock,extra={})=>({sku:"SKU-"+id,slug:id,nameAr:"منتج "+id,nameEn:"Item "+id,descriptionAr:"وصف "+id,descriptionEn:"Description "+id,categoryId:"core-cat",active:true,stock,pricePiasters:price,compareAtPiasters:null,imageUrl:"/img/test-catalog/coca-coffee.jpg",imageUrls:[],tags:[],...extra});
async function open(page,url){const r=await page.goto(base+url,{waitUntil:"domcontentloaded"});assert.equal(r.status(),200);}
async function overflow(page,label){const v=await page.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth}));assert(v.sw<=v.vw+1,JSON.stringify({label,...v}));}
const ids=async p=>p.locator('main article a[href^="/product/"]').evaluateAll(links=>links.map(a=>a.getAttribute("href").split("/").at(-1)).filter((x,i,a)=>i===0||a[i-1]!==x));
const btn=(p,name)=>p.getByRole("button",{name,exact:true});
const waitCart=(p,id,n)=>p.waitForFunction(({id,n})=>JSON.parse(localStorage.getItem("chocolana-cart")||"{}")[id]===n,{id,n});
try{
 await db.collection("settings").doc("store").set({orderingOpen:true,pickupEnabled:true,deliveryFeePiasters:null});
 await db.collection("categories").doc("core-cat").set({active:true,sortOrder:1,slug:"core-cat",nameAr:"فئة اختبار",nameEn:"QA Category"});
 await db.collection("products").doc("core-low").set(product("core-low",4500,4,{descriptionAr:"حشوة كاجو فريدة",descriptionEn:"Unique pecan filling",tags:["tag-special"]}));
 await db.collection("products").doc("core-mid").set(product("core-mid",12000,20,{descriptionEn:"Velvety almond"}));
 await db.collection("products").doc("core-high").set(product("core-high",89000,20));
 await db.collection("products").doc("core-mock").set(product("core-mock",99999,20,{tags:["mock-only"]}));
 await db.collection("products").doc("core-legacy").set({sku:"legacy",slug:"core-legacy",categoryId:"core-cat",active:true,stock:5,pricePiasters:10000,nameAr:"قديم",nameEn:"Legacy no image",descriptionAr:"وصف قديم",descriptionEn:"Old item",tags:null});
 let ready=false;for(let i=0;i<80;i++){try{if((await fetch(base+"/api/settings")).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,250))}assert(ready);
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:["--no-sandbox","--disable-dev-shm-usage"]});
 const ctx=await browser.newContext({viewport:{width:1440,height:900}});await ctx.addInitScript(()=>{if(!localStorage.getItem("chocolana-language"))localStorage.setItem("chocolana-language","en")});const p=await ctx.newPage();p.setDefaultTimeout(20000);const errors=[];p.on("pageerror",e=>errors.push(String(e)));
 await open(p,"/shop");await p.getByRole("link",{name:"Item core-low",exact:true}).waitFor();
 const sort=p.getByLabel("Sort products");await sort.selectOption("price-asc");
 assert.deepEqual(await ids(p),["core-low","core-legacy","core-mid","core-high","core-mock"]);await sort.selectOption("price-desc");assert.deepEqual(await ids(p),["core-mock","core-high","core-mid","core-legacy","core-low"]);pass("Shop price asc and desc from Firestore");
 const search=p.getByRole("searchbox");for(const q of ["pecan","كاجو","SKU-core-low","tag-special"]){await search.fill(q);assert.deepEqual(await ids(p),["core-low"])}pass("description AR/EN + SKU + tags client search");
 await search.fill("");assert(await p.getByText("Unique pecan filling",{exact:true}).isVisible());assert(await p.getByText("QA Category",{exact:true}).count()>0);pass("real descriptions and categories in cards");
 await p.getByRole("button",{name:"Item core-low — Details"}).click();const dialog=p.getByRole("dialog");await dialog.getByText("Unique pecan filling",{exact:true}).waitFor();
 for(let i=0;i<3;i++)await btn(dialog,"Increase quantity").click();assert(await btn(dialog,"Increase quantity").isDisabled());await btn(dialog,"Add to cart").click();await waitCart(p,"core-low",4);assert(await btn(dialog,"Add to cart").isDisabled());pass("quick-view caps quantity at stock and adds four atomically");
 await open(p,"/category/core-cat");await p.getByRole("link",{name:"Item core-mid",exact:true}).first().waitFor();await p.getByLabel("Sort products").selectOption("price-desc");assert.deepEqual(await ids(p),["core-mock","core-high","core-mid","core-legacy","core-low"]);await p.getByRole("searchbox").fill("velvety");assert.deepEqual(await ids(p),["core-mid"]);pass("category price sort and description search");
 await open(p,"/product/core-mid");await btn(p,"Add to cart").waitFor();for(let i=0;i<9;i++)await btn(p,"Increase quantity").click();assert(await btn(p,"Increase quantity").isDisabled());await btn(p,"Add to cart").click();await waitCart(p,"core-mid",10);assert(await p.getByRole("button",{name:/Added to cart/}).isDisabled());pass("product quantity cap 10");
 await p.evaluate(()=>localStorage.setItem("chocolana-cart",JSON.stringify({"core-low":4,"core-mid":10,"core-high":10,"extra":5})));await open(p,"/product/core-legacy");await btn(p,"Add to cart").waitFor();assert(await btn(p,"Increase quantity").isDisabled());await btn(p,"Add to cart").click();await waitCart(p,"core-legacy",1);assert(await p.getByRole("button",{name:/Added to cart/}).isDisabled());pass("full cart cap 30; legacy missing image doesn't crash");
 await p.evaluate(()=>localStorage.setItem("chocolana-cart",JSON.stringify({"core-low":4,"core-legacy":1})));await open(p,"/cart");await p.getByRole("link",{name:"Item core-low"}).waitFor();assert(await p.locator("main img").count()===1);assert.equal(await p.locator("main img").first().getAttribute("src"),"/img/test-catalog/coca-coffee.jpg");await p.getByText("Legacy no image",{exact:true}).waitFor();pass("cart thumbnail and missing-image fallback");
 await open(p,"/checkout");await p.getByText(/Cash on pickup/).first().waitFor();pass("pickup cash copy uses correct method");
 await p.getByRole("button",{name:"العربية",exact:true}).click();await p.waitForFunction(()=>document.documentElement.dir==="rtl");assert((await p.title()).includes("إتمام الطلب"));pass("tab title updates on locale change");
 await p.evaluate(()=>localStorage.setItem("chocolana-cart","{}"));
 for(const lang of ["ar","en"]){await p.evaluate(l=>{localStorage.setItem("chocolana-language",l);localStorage.setItem("chocolana-admin-language",l)},lang);for(const width of [390,1440]){await p.setViewportSize({width,height:844});for(const url of paths){await open(p,url);await p.waitForFunction(l=>document.documentElement.lang===l,lang);if(url==="/shop"||url==="/"||url.startsWith("/category/"))await p.locator("main article").first().waitFor();if(url.startsWith("/product/"))await p.locator("main h1").waitFor();await p.waitForTimeout(250);await overflow(p,`${lang} ${width} ${url}`);}pass(`13 real routes at ${width}px ${lang} no overflow`);}}
 assert.deepEqual(errors,[]);pass("zero uncaught browser errors");
 console.log("CORE PARITY BROWSER CHECKS",count);
}finally{await browser?.close();server.kill("SIGTERM");await db.terminate()}
