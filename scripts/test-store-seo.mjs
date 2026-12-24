// Validate the actual production build's public HTML without executing JavaScript.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
const base="http://127.0.0.1:3173";
const canonical="https://chocolana.vercel.app/";
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","3173"],{env:{...process.env,NEXT_TELEMETRY_DISABLED:"1"},stdio:"inherit"});
let passed=0;
const pass=n=>{console.log("PASS",n);passed++;};
async function get(path){const r=await fetch(base+path,{headers:{"User-Agent":"Googlebot","Cache-Control":"no-cache"}});assert.equal(r.status,200);return r.text();}
try{
 for(let i=0;i<80;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 const html=await get("/");
 assert.equal(new URL(/<link rel="canonical" href="([^"]+)"/.exec(html)[1]).href,canonical);
 assert(/<title>[^<]*شيكولانا[^<]*ملوي/.test(html));
 assert(/name="description" content="[^"]*ملوي/.test(html));pass("Arabic canonical/title/description in raw server HTML");
 assert.equal(new URL(/property="og:url" content="([^"]+)"/.exec(html)[1]).href,canonical);
 assert(html.includes('property="og:image" content="https://chocolana.vercel.app/img/social-preview.jpg"'));
 assert(html.includes('name="twitter:card" content="summary_large_image"'));assert(html.includes('property="og:image:width" content="1200"'));assert(html.includes('property="og:image:height" content="630"'));assert(html.includes('property="og:locale:alternate" content="en_EG"'));pass("Open Graph and Twitter share metadata");
 const expectedAddress="ملوي — أمام مكتبة أبو المكارم القديمة، بعد مدرسة الزخرفية، وبجوار فيلا خالد بك الدروي.";
 const scripts=[...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
 assert.equal(scripts.length,1);const graph=JSON.parse(scripts[0][1])["@graph"];
 assert.equal(graph.length,3);assert.deepEqual(graph.map(x=>x["@type"]),["Organization","WebSite","LocalBusiness"]);
 const org=graph[0];const biz=graph[2];assert.equal(org.address.addressLocality,"Mallawi");assert.equal(org.sameAs.length,1);assert(org.sameAs[0].includes("61590190786653"));assert.equal(biz.telephone,"+201039033094");assert.equal(biz.address.streetAddress,expectedAddress);assert.equal(biz.address.addressLocality,"Mallawi");assert.equal(biz.address.addressRegion,"Minya");assert.equal(biz.address.addressCountry,"EG");for(const node of [org,biz]){assert(!("geo" in node));assert(!("openingHours" in node));assert(!("openingHoursSpecification" in node));assert(!("aggregateRating" in node));}pass("Truthful Organization, WebSite, and LocalBusiness schema with verified contact, no unverified coords/hours");
 assert(html.includes("إزاي أستلم الطلب؟"));assert(html.includes("خيارات الطلب والاستلام بتظهر هنا حسب حالة المتجر الحالية."));assert(html.includes('id="about"'));assert(html.includes('id="faq"'));assert(html.includes("فين شيكولانا؟"));assert(html.includes(expectedAddress));assert(html.includes('href="tel:+201039033094"'));assert(html.includes("01039033094"));assert(html.includes("محافظة المنيا، مصر"));assert(html.includes("/img/logo-official.webp"));assert(/id="catalog"[^>]*data-nosnippet/.test(html));assert(!/hreflang=/i.test(html));pass("Crawlable local brand, verified store address/phone, and FAQ; demo catalog excluded from snippets");
 const contactHtml=await get("/contact");assert(contactHtml.includes(expectedAddress));assert(contactHtml.includes('href="tel:+201039033094"'));pass("Public /contact page exposes verified store address and tel link");
 const robots=await get("/robots.txt");assert.match(robots,/User-Agent:\s*\*/i);assert.match(robots,/Disallow:\s*\/api\//);assert(robots.includes(canonical+"sitemap.xml"));assert(!/Disallow:\s*\/(admin|account)/.test(robots));pass("robots.txt allows crawlers to see private-page noindex");
 const sitemap=await get("/sitemap.xml");const urls=[...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(x=>x[1]);assert.deepEqual(urls,[canonical,canonical+"about",canonical+"contact",canonical+"faq"]);pass("Sitemap includes public factual information only");
 for(const path of ["about","contact","faq"]){const h=await get("/"+path);assert(h.includes('rel="canonical" href="'+canonical+path+'"'));assert(/<meta name="robots" content="index, follow"/.test(h));assert(/<h1[ >]/.test(h));}pass("Public information pages have own canonical, index and H1");
 for(const path of ["/account","/admin","/cart","/checkout","/favorites","/orders","/shop"]){const h=await get(path);assert(/<meta name="robots" content="noindex, nofollow"/.test(h));assert(!/rel="canonical" href="https:\/\/chocolana\.vercel\.app\/?"/.test(h));}pass("Account and admin noindex, no inherited homepage canonical");
 const headerAdmin=/<footer[^>]*>[\s\S]*?href="\/admin"[\s\S]*?<\/footer>/;
 assert(!headerAdmin.test(html)); assert(!headerAdmin.test(await get("/account")));pass("Public footer without Admin link");
 console.log("SEO HTTP CHECKS:",passed);
}finally{server.kill("SIGTERM");}
