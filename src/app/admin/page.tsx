"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from "firebase/auth";
import { precheckAuthRateLimit } from "@/lib/auth-rate-limit-client";
import { clientAuth } from "@/lib/firebase-client";
import type { Category, Product, ProductVariant, OrderLine, OrderStatus } from "@/lib/types";
import { applyLocalizedDocumentTitle, formatLocalizedDocumentTitle } from "@/lib/store-client-state";
import { DEFAULT_VARIANT_ID, MAX_VARIANTS_PER_PRODUCT, computeProductVariantMetrics, formatVariantLabel, resolveProductVariants } from "@/lib/variants";
import Link from "next/link";
import "./admin.css";

type Language = "ar" | "en";
type Tab = "products" | "categories" | "orders" | "settings";
type Order = {
  id: string; orderNumber: string; status: OrderStatus; createdAt: string;
  items: OrderLine[]; customer: { name: string; phone: string }; fulfillment: "delivery" | "pickup";
  address: null | { city: string; area: string; street: string; notes?: string };
  giftMessage?: string | null;
  subtotalPiasters: number; deliveryFeePiasters: number; totalPiasters: number;
};
type Settings = { orderingOpen: boolean; pickupEnabled: boolean; deliveryFeePiasters: number | null; deliveryCityAr: string; deliveryCityEn: string; whatsappPhone?: string | null };
const statuses: OrderStatus[] = ["pending","confirmed","preparing","out_for_delivery","delivered","cancelled"];
const nextStatuses: Record<OrderStatus, OrderStatus[]> = { pending:["confirmed","cancelled"], confirmed:["preparing","cancelled"], preparing:["out_for_delivery","cancelled"], out_for_delivery:["delivered"], delivered:[], cancelled:[] };
const arStatus: Record<OrderStatus,string> = {pending:"قيد الانتظار",confirmed:"مؤكد",preparing:"قيد التحضير",out_for_delivery:"خرج للتوصيل",delivered:"تم التسليم",cancelled:"ملغى"};
const enStatus: Record<OrderStatus,string> = {pending:"Pending",confirmed:"Confirmed",preparing:"Preparing",out_for_delivery:"Out for delivery",delivered:"Delivered",cancelled:"Cancelled"};
type VariantDraft = { id: string; sku: string; sizeAr: string; sizeEn: string; fillingAr: string; fillingEn: string; price: string; compare: string; stock: string; active: boolean };
type ProductDraft = { sku:string;slug:string;nameAr:string;nameEn:string;descriptionAr:string;descriptionEn:string;categoryId:string;price:string;compare:string;stock:string;images:string;tags:string;active:boolean;variants:VariantDraft[] };
type CategoryDraft = { slug:string;nameAr:string;nameEn:string;sortOrder:string;imageUrl:string;active:boolean };
const defaultVariantDraft = (): VariantDraft => ({ id: DEFAULT_VARIANT_ID, sku: "", sizeAr: "الحجم القياسي", sizeEn: "Standard", fillingAr: "", fillingEn: "", price: "", compare: "", stock: "", active: true });
const toVariantDraft = (v: ProductVariant): VariantDraft => ({ id: v.id, sku: v.sku, sizeAr: v.sizeAr, sizeEn: v.sizeEn, fillingAr: v.fillingAr || "", fillingEn: v.fillingEn || "", price: (v.pricePiasters / 100).toFixed(2), compare: v.compareAtPiasters == null ? "" : (v.compareAtPiasters / 100).toFixed(2), stock: String(v.stock), active: v.active !== false });
const newProduct = (): ProductDraft => ({sku:"",slug:"",nameAr:"",nameEn:"",descriptionAr:"",descriptionEn:"",categoryId:"",price:"",compare:"",stock:"",images:"",tags:"",active:true,variants:[defaultVariantDraft()]});
const newCategory = (): CategoryDraft => ({slug:"",nameAr:"",nameEn:"",sortOrder:"0",imageUrl:"",active:true});
const productDraft = (p: Product): ProductDraft => ({sku:p.sku,slug:p.slug,nameAr:p.nameAr,nameEn:p.nameEn,descriptionAr:p.descriptionAr||"",descriptionEn:p.descriptionEn||"",categoryId:p.categoryId,price:(p.pricePiasters/100).toFixed(2),compare:p.compareAtPiasters==null?"":(p.compareAtPiasters/100).toFixed(2),stock:String(p.stock),images:(p.imageUrls?.length?p.imageUrls:p.imageUrl?[p.imageUrl]:[]).join("\n"),tags:(p.tags||[]).join(", "),active:p.active,variants:resolveProductVariants(p).map(toVariantDraft)});
const categoryDraft = (c: Category): CategoryDraft => ({slug:c.slug,nameAr:c.nameAr,nameEn:c.nameEn,sortOrder:String(c.sortOrder),imageUrl:c.imageUrl||"",active:c.active});
const piasters = (s: string) => {
  if (!/^\d+(\.\d{1,2})?$/.test(s.trim())) throw Error("INVALID_MONEY");
  const [whole, fraction=""] = s.trim().split(".");
  const value = Number(whole)*100+Number(fraction.padEnd(2,"0"));
  if (!Number.isSafeInteger(value)) throw Error("INVALID_MONEY");
  return value;
};
const changed = <T extends object>(before: T | null, after: T) => Object.fromEntries(Object.entries(after).filter(([k,v])=>before===null||JSON.stringify(v)!==JSON.stringify(before[k as keyof T])));
class RequestError extends Error { constructor(message:string, public status:number, public code?:string){super(message);} }
async function request<T>(user:User, path:string, method="GET", body?:unknown): Promise<T> {
  const make = async (force=false) => fetch("/api/admin/"+path,{method,headers:{Authorization:"Bearer "+await user.getIdToken(force),...(body!==undefined?{"Content-Type":"application/json"}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{}),cache:"no-store"});
  let r = await make();
  if (r.status===401) r=await make(true);
  const data=await r.json().catch(()=>({}));
  if(!r.ok) throw new RequestError(data.error?.message||"Request failed ("+r.status+")",r.status,data.error?.code);
  return data as T;
}

export default function AdminPage(){
  const [lang,setLang]=useState<Language>("ar");
  const t=useCallback((ar:string,en:string)=>lang==="ar"?ar:en,[lang]);
  const [user,setUser]=useState<User|null>(null), [authorized,setAuthorized]=useState(false), [authLoading,setAuthLoading]=useState(true);
  const [email,setEmail]=useState(""),[password,setPassword]=useState("");
  const [error,setError]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false);
  const [tab,setTab]=useState<Tab>("orders");
  const [products,setProducts]=useState<Product[]>([]),[categories,setCategories]=useState<Category[]>([]),[orders,setOrders]=useState<Order[]>([]);
  const [filter,setFilter]=useState<OrderStatus|"">("");
  const [settings,setSettings]=useState<Settings|null>(null),[fee,setFee]=useState(""),[open,setOpen]=useState(false),[pickup,setPickup]=useState(true),[whatsapp,setWhatsapp]=useState("");
  const [pd,setPd]=useState<ProductDraft>(newProduct),[cd,setCd]=useState<CategoryDraft>(newCategory);
  const [editProduct,setEditProduct]=useState<Product|null>(null),[editCategory,setEditCategory]=useState<Category|null>(null);
  const [showProduct,setShowProduct]=useState(false),[showCategory,setShowCategory]=useState(false);
  const authEpoch=useRef(0), operation=useRef(false);
  const invalidateAuth=useCallback(()=>{++authEpoch.current;},[]);
  const formatMoney=(n:number)=>new Intl.NumberFormat(lang==="ar"?"ar-EG":"en-EG",{style:"currency",currency:"EGP"}).format(n/100);
  const statusName=(status:OrderStatus)=>lang==="ar"?arStatus[status]:enStatus[status];
  useEffect(()=>{const saved=localStorage.getItem("chocolana-admin-language");if(saved==="ar"||saved==="en")setLang(saved);},[]);
  useEffect(()=>{document.documentElement.lang=lang;document.documentElement.dir=lang==="ar"?"rtl":"ltr";return applyLocalizedDocumentTitle(formatLocalizedDocumentTitle("admin",lang));},[lang]);
  function switchLang(){const next=lang==="ar"?"en":"ar";setLang(next);localStorage.setItem("chocolana-admin-language",next);}
  const clear=useCallback(()=>{setAuthorized(false);setProducts([]);setCategories([]);setOrders([]);setSettings(null);setPd(newProduct());setCd(newCategory());setEditProduct(null);setEditCategory(null);setShowProduct(false);setShowCategory(false);setFilter("");setMessage("");},[]);
  const applySettings=useCallback((s:Settings)=>{setSettings(s);setFee(s.deliveryFeePiasters==null?"":(s.deliveryFeePiasters/100).toFixed(2));setOpen(s.orderingOpen);setPickup(s.pickupEnabled);setWhatsapp(s.whatsappPhone??"");},[]);
  useEffect(()=>{
    let unsubscribe: (()=>void)|undefined;
    try {
      unsubscribe=onAuthStateChanged(clientAuth(),async(current)=>{
        const epoch=++authEpoch.current;clear();setUser(current);setPassword("");
        if(!current){setAuthLoading(false);return;}
        setAuthLoading(true);setError("");
        try{
          const [p,c,o,s]=await Promise.all([request<{products:Product[]}>(current,"products"),request<{categories:Category[]}>(current,"categories"),request<{orders:Order[]}>(current,"orders"),request<{settings:Settings}>(current,"settings")]);
          if(epoch!==authEpoch.current)return;
          setProducts(p.products);setCategories(c.categories);setOrders(o.orders);applySettings(s.settings);setAuthorized(true);
        }catch(e){if(epoch===authEpoch.current){setError(e instanceof RequestError && [401,403].includes(e.status)?"ACCESS_DENIED":"LOAD_FAILED");await signOut(clientAuth()).catch(()=>{});}}
        finally{if(epoch===authEpoch.current)setAuthLoading(false);}
      });
    }catch{setError("AUTH_CONFIG");setAuthLoading(false);}
    return()=>{invalidateAuth();unsubscribe?.();};
  },[clear,applySettings,invalidateAuth]);
  const humanError=(e:string)=>e==="ACCESS_DENIED"?t("هذا الحساب غير مصرح له بالإدارة.","This account is not authorized to manage the store."):e==="AUTH_CONFIG"?t("إعدادات تسجيل الدخول غير متاحة.","Sign-in configuration is unavailable."):e==="LOAD_FAILED"?t("تعذر تحميل لوحة الإدارة. أعد المحاولة.","Could not load the dashboard. Try again."):e==="LOGIN_FAILED"?t("تعذر تسجيل الدخول. تحقق من البريد وكلمة المرور.","Sign-in failed. Check your email and password."):e==="INVALID_MONEY"?t("أدخل مبلغًا صحيحًا بالجنيه (حتى منزلتين عشريتين).","Enter a valid EGP amount (up to two decimal places)."):e==="INVALID_STOCK"?t("المخزون والترتيب أعداد صحيحة آمنة.","Stock and sort order must be safe integers."):e==="INVALID_SLUG"?t("استخدم حروفًا إنجليزية صغيرة وأرقامًا وشرطات للرابط.","Use lowercase English letters, digits and hyphens for the slug."):e==="INVALID_URL"?t("استخدم رابط صورة HTTPS أو HTTP صالحًا.","Use a valid HTTPS or HTTP image URL."):e;
  async function run(fn:(u:User)=>Promise<void>,success=true){if(!user||operation.current)return;operation.current=true;setBusy(true);setError("");setMessage("");const epoch=authEpoch.current;try{await fn(user);if(success&&epoch===authEpoch.current)setMessage(t("تم الحفظ بنجاح","Saved successfully"));}catch(e){if(epoch!==authEpoch.current)return;if(e instanceof RequestError && [401,403].includes(e.status)){clear();setError("ACCESS_DENIED");await signOut(clientAuth()).catch(()=>{});}else{setError(e instanceof Error?e.message:t("تعذر إتمام العملية","Could not complete the operation"));}}finally{operation.current=false;setBusy(false);setLoading(false);}}
  const fetchOrders=async(u:User,status:OrderStatus|"")=>{const e=authEpoch.current;const data=await request<{orders:Order[]}>(u,"orders"+(status?"?status="+encodeURIComponent(status):""));if(e===authEpoch.current)setOrders(data.orders)};
  async function refresh(){setLoading(true);await run(async u=>{const e=authEpoch.current;const [p,c,s]=await Promise.all([request<{products:Product[]}>(u,"products"),request<{categories:Category[]}>(u,"categories"),request<{settings:Settings}>(u,"settings"),fetchOrders(u,filter)]);if(e===authEpoch.current){setProducts(p.products);setCategories(c.categories);applySettings(s.settings);}},false);}
  const urlCheck=(s:string)=>{if(!s)return;if(!/^https?:\/\//i.test(s)||!URL.canParse(s)||s.length>2000)throw Error("INVALID_URL")};
  const slugCheck=(s:string)=>{if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s))throw Error("INVALID_SLUG")};
  function productPayload(d:ProductDraft){
    slugCheck(d.slug);const images=d.images.split("\n").map(s=>s.trim()).filter(Boolean);images.forEach(urlCheck);
    const hasMulti = d.variants.length > 1;
    if (!hasMulti) {
      if(!/^\d+$/.test(d.stock)||!Number.isSafeInteger(Number(d.stock)))throw Error("INVALID_STOCK");
      const basePrice = piasters(d.price);
      const baseCompare = d.compare.trim() ? piasters(d.compare) : null;
      const baseStock = Number(d.stock);
      const v0 = d.variants[0] ?? defaultVariantDraft();
      const singleVariant: ProductVariant = {
        id: (v0.id || DEFAULT_VARIANT_ID).trim() || DEFAULT_VARIANT_ID,
        sku: (v0.sku.trim() || d.sku.trim()),
        sizeAr: v0.sizeAr.trim() || "الحجم القياسي",
        sizeEn: v0.sizeEn.trim() || "Standard",
        fillingAr: v0.fillingAr.trim(),
        fillingEn: v0.fillingEn.trim(),
        pricePiasters: basePrice,
        compareAtPiasters: baseCompare,
        stock: baseStock,
        active: d.active && v0.active,
        sortOrder: 0,
      };
      return {sku:d.sku.trim(),slug:d.slug,nameAr:d.nameAr.trim(),nameEn:d.nameEn.trim(),descriptionAr:d.descriptionAr.trim(),descriptionEn:d.descriptionEn.trim(),categoryId:d.categoryId,pricePiasters:basePrice,compareAtPiasters:baseCompare,stock:baseStock,variants:[singleVariant],imageUrls:images,tags:d.tags.split(",").map(s=>s.trim()).filter(Boolean),active:d.active};
    }
    const parsedVariants: ProductVariant[] = d.variants.map((v, idx) => {
      if(!/^\d+$/.test(v.stock)||!Number.isSafeInteger(Number(v.stock)))throw Error("INVALID_STOCK");
      return {
        id: v.id.trim() || `v-${idx + 1}`,
        sku: v.sku.trim() || `${d.sku.trim()}-${idx + 1}`,
        sizeAr: v.sizeAr.trim() || "الحجم",
        sizeEn: v.sizeEn.trim() || "Size",
        fillingAr: v.fillingAr.trim(),
        fillingEn: v.fillingEn.trim(),
        pricePiasters: piasters(v.price),
        compareAtPiasters: v.compare.trim() ? piasters(v.compare) : null,
        stock: Number(v.stock),
        active: v.active,
        sortOrder: idx,
      };
    });
    const metrics = computeProductVariantMetrics(parsedVariants);
    return {sku:d.sku.trim(),slug:d.slug,nameAr:d.nameAr.trim(),nameEn:d.nameEn.trim(),descriptionAr:d.descriptionAr.trim(),descriptionEn:d.descriptionEn.trim(),categoryId:d.categoryId,pricePiasters:metrics.priceFromPiasters,compareAtPiasters:parsedVariants[0]?.compareAtPiasters ?? null,stock:metrics.totalStock,variants:parsedVariants,imageUrls:images,tags:d.tags.split(",").map(s=>s.trim()).filter(Boolean),active:d.active};
  }
  function categoryPayload(d:CategoryDraft){slugCheck(d.slug);urlCheck(d.imageUrl.trim());if(!/^-?\d+$/.test(d.sortOrder)||!Number.isSafeInteger(Number(d.sortOrder)))throw Error("INVALID_STOCK");return {slug:d.slug,nameAr:d.nameAr.trim(),nameEn:d.nameEn.trim(),sortOrder:Number(d.sortOrder),imageUrl:d.imageUrl.trim()||null,active:d.active};}
  async function saveProduct(e:FormEvent){e.preventDefault();await run(async u=>{const epoch=authEpoch.current;const body=productPayload(pd);const delta=changed(editProduct?productPayload(productDraft(editProduct)):null,body);
    if(editProduct && (Object.prototype.hasOwnProperty.call(delta,"stock") || Object.prototype.hasOwnProperty.call(delta,"variants"))) delta.expectedStock=editProduct.stock;
    let data:{product:Product};
    try {data=await request<{product:Product}>(u,"products"+(editProduct?"/"+encodeURIComponent(editProduct.id):""),editProduct?"PATCH":"POST",delta);}
    catch(err){if(editProduct && err instanceof RequestError && err.status===409 && err.code==="STOCK_CHANGED"){
      const fresh=await request<{products:Product[]}>(u,"products");if(epoch!==authEpoch.current)return;
      setProducts(fresh.products);const latest=fresh.products.find(p=>p.id===editProduct.id);
      if(latest){setEditProduct(latest);setPd(productDraft(latest));setShowProduct(true);}else{setShowProduct(false);setEditProduct(null);}
      throw Error(t("تغيّر المخزون بسبب طلب آخر. أعدنا تحميل بيانات المنتج وألغينا مسودة التعديل. راجع المخزون الجديد قبل الحفظ مرة أخرى.","Stock changed due to another order or edit. We refreshed the product and discarded your draft. Review the new stock before saving again."));
    }throw err;}if(epoch!==authEpoch.current)return;setProducts(old=>[...old.filter(p=>p.id!==data.product.id),data.product]);setShowProduct(false);setEditProduct(null);setPd(newProduct());});}
  async function saveCategory(e:FormEvent){e.preventDefault();await run(async u=>{const epoch=authEpoch.current;const body=categoryPayload(cd);const data=await request<{category:Category}>(u,"categories"+(editCategory?"/"+encodeURIComponent(editCategory.id):""),editCategory?"PATCH":"POST",changed(editCategory?categoryPayload(categoryDraft(editCategory)):null,body));if(epoch!==authEpoch.current)return;setCategories(old=>[...old.filter(c=>c.id!==data.category.id),data.category]);setShowCategory(false);setEditCategory(null);setCd(newCategory());});}
  const label=(key:keyof ProductDraft,ar:string,en:string,opts:React.InputHTMLAttributes<HTMLInputElement>={})=><label>{t(ar,en)}<input {...opts} value={String(pd[key])} onChange={e=>setPd(d=>({...d,[key]:e.target.value}))}/></label>;
  const catLabel=(key:keyof CategoryDraft,ar:string,en:string,opts:React.InputHTMLAttributes<HTMLInputElement>={})=><label>{t(ar,en)}<input {...opts} value={String(cd[key])} onChange={e=>setCd(d=>({...d,[key]:e.target.value}))}/></label>;

  return <div className="choco-admin" lang={lang} dir={lang==="ar"?"rtl":"ltr"}>
    <header className="ca-header"><div><span className="ca-mark">Chocolana</span><span className="ca-kicker">{t("لوحة إدارة المتجر","Store management")}</span></div><div className="ca-actions"><Link href="/">{t("المتجر","Storefront")}</Link><button className="ca-secondary" onClick={switchLang}>{lang==="ar"?"English":"العربية"}</button>{user&&<button className="ca-secondary" onClick={()=>{++authEpoch.current;clear();setUser(null);setError("");void signOut(clientAuth()).catch(()=>setError("LOGIN_FAILED"));}}>{t("تسجيل الخروج","Sign out")}</button>}</div></header>
    {authLoading?<main className="ca-login"><div className="ca-card" role="status">{t("جاري التحقق من الحساب...","Checking your account...")}</div></main>:!authorized?<main className="ca-login"><form className="ca-card" onSubmit={async e=>{e.preventDefault();if(operation.current)return;operation.current=true;setBusy(true);setError("");try{const rl=await precheckAuthRateLimit("admin_login",email.trim());if(!rl.ok){setError(rl.message);return;}await signInWithEmailAndPassword(clientAuth(),email.trim(),password);}catch{setError("LOGIN_FAILED");}finally{setBusy(false);operation.current=false;}}}><h1>{t("مرحبًا بك","Welcome back")}</h1><p>{t("تسجيل الدخول لحساب إدارة شيكولانا.","Sign in to manage Chocolana.")}</p>{error&&<p className="ca-error" role="alert">{humanError(error)}</p>}<label>{t("البريد الإلكتروني","Email")}<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>{t("كلمة المرور","Password")}<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label><button disabled={busy}>{busy?t("جاري الدخول...","Signing in..."):t("تسجيل الدخول","Sign in")}</button></form></main>:
    <main className="ca-main"><nav className="ca-tabs" aria-label={t("أقسام لوحة الإدارة","Admin sections")}>{(["orders","products","categories","settings"] as Tab[]).map((k,i)=><button key={k} disabled={busy} aria-current={tab===k?"page":undefined} className={tab===k?"ca-selected":"ca-secondary"} onClick={()=>{setTab(k);setMessage("");setError("");}}>{[t("الطلبات","Orders"),t("المنتجات","Products"),t("الأقسام","Categories"),t("الإعدادات","Settings")][i]}</button>)}</nav><section className="ca-content"><div className="ca-actions ca-title"><h1>{({orders:t("الطلبات","Orders"),products:t("المنتجات","Products"),categories:t("الأقسام","Categories"),settings:t("إعدادات المتجر","Store settings")})[tab]}</h1><button className="ca-secondary" disabled={busy||loading} onClick={refresh}>{loading?t("جاري التحديث...","Refreshing..."):t("تحديث","Refresh")}</button></div>{error&&<div role="alert" className="ca-error">{humanError(error)}</div>}{message&&<div role="status" className="ca-success">{message}</div>}
    {tab==="products"&&<><button onClick={()=>{setEditProduct(null);setPd(newProduct());setShowProduct(true);}}>{t("إضافة منتج","Add product")}</button>{showProduct&&<form className="ca-card ca-grid" onSubmit={saveProduct}><h2 className="ca-full">{editProduct?t("تعديل المنتج","Edit product"):t("منتج جديد","New product")}</h2>{label("sku","كود المنتج","SKU",{required:true,maxLength:200,dir:"ltr"})}{label("slug","رابط المنتج (slug)","Slug",{required:true,maxLength:200,dir:"ltr"})}{label("nameAr","الاسم بالعربية","Arabic name",{required:true,maxLength:200,dir:"rtl"})}{label("nameEn","الاسم بالإنجليزية","English name",{required:true,maxLength:200,dir:"ltr"})}<label>{t("الوصف بالعربية","Arabic description")}<textarea dir="rtl" maxLength={2000} value={pd.descriptionAr} onChange={e=>setPd(d=>({...d,descriptionAr:e.target.value}))}/></label><label>{t("الوصف بالإنجليزية","English description")}<textarea dir="ltr" maxLength={2000} value={pd.descriptionEn} onChange={e=>setPd(d=>({...d,descriptionEn:e.target.value}))}/></label><label>{t("القسم","Category")}<select required value={pd.categoryId} onChange={e=>setPd(d=>({...d,categoryId:e.target.value}))}><option value="">{t("اختر قسمًا","Select category")}</option>{categories.map(c=><option key={c.id} value={c.id}>{lang==="ar"?c.nameAr:c.nameEn}{!c.active?" ("+t("غير نشط","Inactive")+")":""}</option>)}</select></label>{pd.variants.length<=1&&label("stock","المخزون","Stock",{required:true,type:"number",min:0,step:1})}{pd.variants.length<=1&&label("price","السعر (جنيه)","Price (EGP)",{required:true,inputMode:"decimal"})}{pd.variants.length<=1&&label("compare","السعر السابق (اختياري)","Previous price (optional)",{inputMode:"decimal"})}<label className="ca-full">{t("روابط الصور (رابط لكل سطر)","Image URLs (one per line)")}<textarea dir="ltr" value={pd.images} onChange={e=>setPd(d=>({...d,images:e.target.value}))}/><small>{t("ألصق روابط الصور العامة؛ رفع الملفات غير مفعّل في خطة التشغيل الحالية.","Paste public image links; file uploads are not enabled in the current configuration.")}</small></label>{label("tags","وسوم مفصولة بفاصلة","Comma-separated tags")}<label className="ca-check"><input type="checkbox" checked={pd.active} onChange={e=>setPd(d=>({...d,active:e.target.checked}))}/>{t("نشط","Active")}</label><div className="ca-full" style={{borderTop:"1px solid var(--ca-line)",paddingTop:"1rem",display:"grid",gap:".8rem"}}><div className="ca-item"><div><h3>{t("الأحجام والحشوات (Variants)","Sizes & fillings (Variants)")}</h3><small>{t("أضف حتى ٢٠ خيارًا بسعر ومخزون مستقل لكل حجم أو حشوة.","Add up to 20 options with independent price and stock per size/filling.")}</small></div>{pd.variants.length<MAX_VARIANTS_PER_PRODUCT&&<button type="button" className="ca-secondary" onClick={()=>setPd(d=>({...d,variants:[...d.variants,{id:`v-${d.variants.length+1}`,sku:d.sku?`${d.sku}-${d.variants.length+1}`:"",sizeAr:"",sizeEn:"",fillingAr:"",fillingEn:"",price:d.price,compare:d.compare,stock:d.stock||"0",active:true}]}))}>{t("+ إضافة حجم / حشوة","+ Add variant")}</button>}</div>{pd.variants.map((v,idx)=><div key={`${v.id}-${idx}`} className="ca-card ca-grid"><label>{t("معرّف الخيار","Variant ID")}<input dir="ltr" required value={v.id} onChange={e=>setPd(d=>({...d,variants:d.variants.map((x,i)=>i===idx?{...x,id:e.target.value}:x)}))}/></label><label>{t("كود الخيار SKU","Variant SKU")}<input dir="ltr" required value={pd.variants.length===1&&!v.sku?pd.sku:v.sku} onChange={e=>setPd(d=>({...d,variants:d.variants.map((x,i)=>i===idx?{...x,sku:e.target.value}:x)}))}/></label><label>{t("الحجم بالعربية","Size (AR)")}<input dir="rtl" required value={v.sizeAr} onChange={e=>setPd(d=>({...d,variants:d.variants.map((x,i)=>i===idx?{...x,sizeAr:e.target.value}:x)}))}/></label><label>{t("الحجم بالإنجليزية","Size (EN)")}<input dir="ltr" required value={v.sizeEn} onChange={e=>setPd(d=>({...d,variants:d.variants.map((x,i)=>i===idx?{...x,sizeEn:e.target.value}:x)}))}/></label><label>{t("الحشوة بالعربية (اختياري)","Filling (AR, optional)")}<input dir="rtl" value={v.fillingAr} onChange={e=>setPd(d=>({...d,variants:d.variants.map((x,i)=>i===idx?{...x,fillingAr:e.target.value}:x)}))}/></label><label>{t("الحشوة بالإنجليزية (اختياري)","Filling (EN, optional)")}<input dir="ltr" value={v.fillingEn} onChange={e=>setPd(d=>({...d,variants:d.variants.map((x,i)=>i===idx?{...x,fillingEn:e.target.value}:x)}))}/></label>{pd.variants.length>1&&<><label>{t("السعر (جنيه)","Price (EGP)")}<input required inputMode="decimal" value={v.price} onChange={e=>setPd(d=>({...d,variants:d.variants.map((x,i)=>i===idx?{...x,price:e.target.value}:x)}))}/></label><label>{t("المخزون","Stock")}<input required type="number" min={0} step={1} value={v.stock} onChange={e=>setPd(d=>({...d,variants:d.variants.map((x,i)=>i===idx?{...x,stock:e.target.value}:x)}))}/></label></>}<label className="ca-check"><input type="checkbox" checked={v.active} onChange={e=>setPd(d=>({...d,variants:d.variants.map((x,i)=>i===idx?{...x,active:e.target.checked}:x)}))}/>{t("متاح","Variant active")}</label>{pd.variants.length>1&&<button type="button" className="ca-secondary" onClick={()=>setPd(d=>({...d,variants:d.variants.filter((_,i)=>i!==idx)}))}>{t("حذف الخيار","Remove")}</button>}</div>)}</div><div className="ca-actions ca-full"><button disabled={busy}>{t("حفظ المنتج","Save product")}</button><button type="button" className="ca-secondary" onClick={()=>setShowProduct(false)}>{t("إلغاء","Cancel")}</button></div></form>}<div className="ca-list">{products.length===0&&<p>{t("لا توجد منتجات حتى الآن.","No products yet.")}</p>}{products.map(p=><article className="ca-item" key={p.id}><div><h3>{lang==="ar"?p.nameAr:p.nameEn}</h3><p>{p.sku} · {formatMoney(p.pricePiasters)} · {t("المخزون","Stock")}: {p.stock}</p><span className="ca-badge">{p.active?t("نشط","Active"):t("غير نشط","Inactive")}</span></div><div className="ca-actions"><button className="ca-secondary" onClick={()=>{setEditProduct(p);setPd(productDraft(p));setShowProduct(true);}}>{t("تعديل","Edit")}</button><button disabled={busy} className="ca-secondary" onClick={()=>{if(p.active&&!window.confirm(t("إخفاء المنتج من المتجر؟","Deactivate this product?")))return;void run(async u=>{const e=authEpoch.current;const d=await request<{product:Product}>(u,"products/"+encodeURIComponent(p.id),"PATCH",{active:!p.active});if(e===authEpoch.current)setProducts(old=>old.map(x=>x.id===p.id?d.product:x));})}}>{p.active?t("إخفاء","Deactivate"):t("تفعيل","Activate")}</button></div></article>)}</div></>}
    {tab==="categories"&&<><button onClick={()=>{setEditCategory(null);setCd(newCategory());setShowCategory(true);}}>{t("إضافة قسم","Add category")}</button>{showCategory&&<form className="ca-card ca-grid" onSubmit={saveCategory}><h2 className="ca-full">{editCategory?t("تعديل القسم","Edit category"):t("قسم جديد","New category")}</h2>{catLabel("slug","الرابط (slug)","Slug",{required:true,dir:"ltr",maxLength:200})}{catLabel("sortOrder","الترتيب","Sort order",{required:true,type:"number",step:1})}{catLabel("nameAr","الاسم بالعربية","Arabic name",{required:true,dir:"rtl",maxLength:200})}{catLabel("nameEn","الاسم بالإنجليزية","English name",{required:true,dir:"ltr",maxLength:200})}{catLabel("imageUrl","رابط الصورة","Image URL",{dir:"ltr",type:"url"})}<label className="ca-check"><input type="checkbox" checked={cd.active} onChange={e=>setCd(d=>({...d,active:e.target.checked}))}/>{t("نشط","Active")}</label><div className="ca-actions ca-full"><button disabled={busy}>{t("حفظ القسم","Save category")}</button><button type="button" className="ca-secondary" onClick={()=>setShowCategory(false)}>{t("إلغاء","Cancel")}</button></div></form>}<div className="ca-list">{categories.length===0&&<p>{t("لا توجد أقسام حتى الآن.","No categories yet.")}</p>}{[...categories].sort((a,b)=>a.sortOrder-b.sortOrder).map(c=><article className="ca-item" key={c.id}><div><h3>{lang==="ar"?c.nameAr:c.nameEn}</h3><p>{c.slug} · {t("الترتيب","Sort")}: {c.sortOrder}</p><span className="ca-badge">{c.active?t("نشط","Active"):t("غير نشط","Inactive")}</span></div><div className="ca-actions"><button className="ca-secondary" onClick={()=>{setEditCategory(c);setCd(categoryDraft(c));setShowCategory(true);}}>{t("تعديل","Edit")}</button><button disabled={busy} className="ca-secondary" onClick={()=>{if(c.active&&!window.confirm(t("إخفاء هذا القسم؟","Deactivate this category?")))return;void run(async u=>{const e=authEpoch.current;const d=await request<{category:Category}>(u,"categories/"+encodeURIComponent(c.id),"PATCH",{active:!c.active});if(e===authEpoch.current)setCategories(old=>old.map(x=>x.id===c.id?d.category:x));});}}>{c.active?t("إخفاء","Deactivate"):t("تفعيل","Activate")}</button></div></article>)}</div></>}
    {tab==="orders"&&<><label className="ca-filter">{t("فلترة حسب الحالة","Filter by status")}<select disabled={busy} value={filter} onChange={e=>{const s=e.target.value as OrderStatus|"";void run(async u=>{const e=authEpoch.current;await fetchOrders(u,s);if(e===authEpoch.current)setFilter(s);},false);}}><option value="">{t("جميع الطلبات","All orders")}</option>{statuses.map(s=><option key={s} value={s}>{statusName(s)}</option>)}</select></label><p className="ca-muted">{t("أحدث ٢٠٠ طلب حسب الفلتر المختار.","Latest 200 orders matching the selected filter.")}</p><div className="ca-list">{orders.length===0&&<p>{t("لا توجد طلبات مطابقة.","No matching orders.")}</p>}{orders.map(o=><article className="ca-card" key={o.id}><div className="ca-item"><div><h3>{o.orderNumber}</h3><p>{o.createdAt?new Date(o.createdAt).toLocaleString(lang==="ar"?"ar-EG":"en-EG"):""}</p></div><span className="ca-badge">{statusName(o.status)}</span></div><div className="ca-grid"><div><b>{t("العميل","Customer")}</b><p>{o.customer?.name} · <a href={"tel:"+o.customer?.phone}>{o.customer?.phone}</a></p><p>{o.fulfillment==="delivery"?`${t("توصيل","Delivery")} · ${t("الدفع عند الاستلام","Pay in cash on delivery")}`:`${t("استلام من المحل","Store pickup")} · ${t("الدفع عند الاستلام من الفرع","Pay in cash at pickup")}`}</p>{o.address&&<p>{[o.address.city,o.address.area,o.address.street,o.address.notes].filter(Boolean).join("، ")}</p>}</div><div><b>{t("إيصال الطلب (للقراءة فقط)","Order receipt (read only)")}</b>{o.items?.map((line,i)=>{const vl=formatVariantLabel(lang,line);return <p key={i}>{lang==="ar"?line.nameAr:line.nameEn}{vl?` (${vl})`:""} × {line.qty} — {formatMoney(line.lineTotalPiasters)}</p>;})}{o.giftMessage&&<p className="ca-badge">{t("رسالة إهداء: ","Gift message: ")}{o.giftMessage}</p>}<p>{t("المجموع الفرعي","Subtotal")}: {formatMoney(o.subtotalPiasters)} · {t("التوصيل","Delivery")}: {formatMoney(o.deliveryFeePiasters)}</p><strong>{t("الإجمالي","Total")}: {formatMoney(o.totalPiasters)}</strong></div></div><div className="ca-actions">{(o.fulfillment==="pickup"&&o.status==="preparing"?["delivered","cancelled"] as OrderStatus[]:o.fulfillment==="pickup"&&o.status==="out_for_delivery"?["delivered"] as OrderStatus[]:nextStatuses[o.status]||[]).map(s=><button key={s} disabled={busy} className={s==="cancelled"?"ca-danger":""} onClick={()=>{if(s==="cancelled"&&!window.confirm(t("إلغاء الطلب وإعادة الكمية للمخزون؟","Cancel order and restore stock?")))return;void run(async u=>{const e=authEpoch.current;await request(u,"orders/"+encodeURIComponent(o.id),"PATCH",{status:s});await fetchOrders(u,filter);const d=await request<{products:Product[]}>(u,"products");if(e===authEpoch.current)setProducts(d.products);});}}>{statusName(s)}</button>)}</div></article>)}</div></>}
    {tab==="settings"&&settings&&<form className="ca-card ca-grid" onSubmit={e=>{e.preventDefault();void run(async u=>{const epoch=authEpoch.current;const s=await request<{settings:Settings}>(u,"settings","PATCH",{deliveryFeePiasters:fee.trim()?piasters(fee):null,orderingOpen:open,pickupEnabled:pickup,whatsappPhone:whatsapp.trim()||null});if(epoch===authEpoch.current)applySettings(s.settings);});}}><label>{t("مدينة التوصيل (ثابتة)","Delivery city (fixed)")}<input readOnly value={lang==="ar"?settings.deliveryCityAr:settings.deliveryCityEn}/></label><label>{t("رسوم التوصيل بالجنيه","Delivery fee (EGP)")}<input inputMode="decimal" value={fee} onChange={e=>setFee(e.target.value)}/><small>{t("اتركها فارغة لتعطيل التوصيل حتى تحديد الرسوم. اكتب صفرًا للتوصيل المجاني.","Leave blank to disable delivery until configured. Enter zero for free delivery.")}</small></label><label>{t("رقم واتساب المتجر (اختياري)","Store WhatsApp number (optional)")}<input type="tel" dir="ltr" placeholder="2010XXXXXXXX" value={whatsapp} onChange={e=>setWhatsapp(e.target.value)}/><small>{t("اتركه فارغًا لإخفاء زر واتساب في المتجر حتى حفظ رقم حقيقي.","Leave blank to keep WhatsApp hidden on the storefront until a real number is saved.")}</small></label><label className="ca-check"><input type="checkbox" checked={open} onChange={e=>setOpen(e.target.checked)}/>{t("استقبال الطلبات مفتوح","Ordering open")}</label><label className="ca-check"><input type="checkbox" checked={pickup} onChange={e=>setPickup(e.target.checked)}/>{t("السماح بالاستلام من المحل","Enable store pickup")}</label><button disabled={busy} className="ca-full">{t("حفظ الإعدادات","Save settings")}</button></form>}
    </section></main>}
    <footer className="ca-footer">Designed &amp; built by Assem Abu Deif</footer>
  </div>;
}
