"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import SiteFooter from "@/components/shared/SiteFooter";
import StoreInfo, { CatalogDemoNotice } from "./StoreInfo";
import { isDemoProduct } from "@/lib/site-seo";
import { formatCountForLang } from "@/lib/format";
import { resolveFulfillmentCopy, type FulfillmentCopyStatus } from "@/lib/store-fulfillment";
import type { Category, Product, Fulfillment } from "@/lib/types";
import styles from "./Storefront.module.css";

type Lang = "ar" | "en";
type Cart = Record<string, number>;
type Settings = { orderingOpen: boolean; deliveryFeePiasters: number | null; deliveryCityAr: string; deliveryCityEn: string; pickupEnabled: boolean; currency: "EGP" };
type Catalog = { categories: Category[]; products: Product[]; settings: Settings };
type Confirmation = { orderId: string; orderNumber: string; subtotalPiasters: number; deliveryFeePiasters: number; totalPiasters: number; status: string };
type OrderDraft = { name: string; phone: string; area: string; street: string; notes: string };
type Attempt = { fingerprint: string; id: string; receiptToken: string };
class StoreError extends Error { constructor(public code: string, message: string, public status: number) { super(message); } }
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...init });
  const data = await response.json();
  if (!response.ok) throw new StoreError(data.error?.code ?? "INTERNAL", data.error?.message ?? "Request failed", response.status);
  return data as T;
}
const copy = {
 ar: {
  brand: "شيكولانا", tagline: "قصر السعادة", language: "English", home: "الرئيسية", catalog: "المنتجات", account: "حسابي", cart: "السلة", tagline2: "شوكولاتة وهدايا", hero: "السعادة تبدأ بقطعة شوكولاتة", shop: "تسوّق الآن", cod: "الدفع عند الاستلام", pickup: "استلام من المحل", products: "اختار من تشكيلتنا", all: "الكل", search: "ابحث عن منتج…", loading: "جاري التحميل…", error: "تعذر تحميل المنتجات. حاول مرة أخرى.", retry: "حاول مرة أخرى", empty: "لا توجد منتجات مطابقة.", noProducts: "المنتجات غير متاحة حاليًا.", available: "متوفر", soldout: "نفد المخزون", add: "أضف للسلة", view: "التفاصيل", close: "إغلاق", qty: "الكمية", plus: "زيادة الكمية", minus: "تقليل الكمية", remove: "حذف", cartEmpty: "سلتك فارغة", cartHint: "اختار المنتجات اللي بتحبها عشان تكمل طلبك.", subtotal: "المجموع الفرعي", checkout: "إتمام الطلب", delivery: "توصيل", fees: "رسوم التوصيل", total: "الإجمالي", name: "الاسم", phone: "رقم الهاتف", city: "المدينة", area: "المنطقة", street: "الشارع والعنوان", notes: "ملاحظات (اختياري)", confirm: "تأكيد الطلب", sending: "جاري إرسال الطلب…", closed: "الطلبات مغلقة حاليًا.", notConfigured: "التوصيل غير متاح حاليًا.", disabledPickup: "الاستلام غير متاح حاليًا.", invalidCart: "راجع الكميات والمنتجات غير المتاحة قبل إتمام الطلب.", successful: "تم استلام طلبك!", orderNo: "رقم الطلب", successText: "تم تسجيل طلبك بنجاح. احتفظ برقم الطلب للرجوع إليه.", continue: "متابعة التسوق", unavailable: "المنتج غير متاح.", errorOrder: "تعذر إرسال الطلب. أعد المحاولة.", stockError: "الكمية المطلوبة غير متاحة؛ راجع سلتك.", invalid: "راجع البيانات المدخلة.", retryOrder: "لم يصل تأكيد الطلب. تحقق من الطلب السابق قبل إعادة المحاولة.", priceChanged:"تغيّر إجمالي الطلب. راجع السعر والرسوم المحدثة واضغط تأكيد الطلب مرة أخرى.", quantityLimit:"الحد الأقصى ١٠ قطع من المنتج و٣٠ قطعة في الطلب.", rateLimited:"طلبات كثيرة في وقت قصير. حاول لاحقًا.", checkReceipt:"التحقق من الطلب السابق", receiptMissing:"لم نجد تأكيدًا بعد. يمكنك إعادة المحاولة بنفس رقم الطلب.", reused: "تم استخدام رقم المحاولة مع بيانات مختلفة. راجع بيانات الطلب.", currency: "ج.م"
 },
 en: {
  brand: "Chocolana", tagline: "Palace of Happiness", language: "العربية", home: "Home", catalog: "Shop", account: "My account", cart: "Cart", tagline2: "Chocolate & gifts", hero: "Happiness begins with a bite of chocolate", shop: "Shop now", cod: "Cash on delivery", pickup: "Store pickup", products: "Explore our collection", all: "All", search: "Search products…", loading: "Loading…", error: "Unable to load the products. Please try again.", retry: "Try again", empty: "No matching products.", noProducts: "Products are not available right now.", available: "In stock", soldout: "Sold out", add: "Add to cart", view: "View details", close: "Close", qty: "Quantity", plus: "Increase quantity", minus: "Decrease quantity", remove: "Remove", cartEmpty: "Your cart is empty", cartHint: "Find something you love to complete your order.", subtotal: "Subtotal", checkout: "Checkout", delivery: "Delivery", fees: "Delivery fee", total: "Total", name: "Name", phone: "Phone number", city: "City", area: "Area", street: "Street and address", notes: "Notes (optional)", confirm: "Confirm order", sending: "Sending order…", closed: "Ordering is currently closed.", notConfigured: "Delivery is currently unavailable.", disabledPickup: "Pickup is currently unavailable.", invalidCart: "Review quantities and unavailable items before checkout.", successful: "Your order is received!", orderNo: "Order number", successText: "Your order has been registered. Keep your order number for reference.", continue: "Continue shopping", unavailable: "Product unavailable.", errorOrder: "Unable to submit your order. Please try again.", stockError: "Requested quantity unavailable; check your cart.", invalid: "Please review your details.", retryOrder: "Order confirmation was not received. Check the previous order before retrying.", priceChanged:"The amount changed. Review the updated total and confirm again.", quantityLimit:"Maximum 10 units per product and 30 per order.", rateLimited:"Too many orders. Try again later.", checkReceipt:"Check previous order", receiptMissing:"No confirmation found yet. You can retry using the same request.", reused: "This attempt number is already associated with different details.", currency: "EGP"
 }
} as const;

function Panel({ children, title, close, closeLabel, busy = false }: { children: ReactNode; title: string; close: () => void; closeLabel: string; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); const dialog = ref.current; return () => dialog?.close(); }, []);
  return <dialog ref={ref} aria-label={title} className={styles.dialog} onCancel={event => { event.preventDefault(); if (!busy) close(); }} onClick={event => { if (event.target === ref.current && !busy) close(); }}>
    <div className={styles.panel}><header className={styles.panelHeader}><h2>{title}</h2><button className={styles.iconButton} aria-label={closeLabel} onClick={close} disabled={busy}>×</button></header>{children}</div>
  </dialog>;
}

function ProductImage({ product, label }: { product: Product; label: string }) {
  const [failed, setFailed] = useState(false);
  const src = product.imageUrl ?? product.imageUrls?.[0];
  const safe = src && (/^https?:\/\//i.test(src) || /^\/img\//.test(src));
  return <div className={styles.imageBox}>{safe && !failed ?
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={label} loading="lazy" onError={() => setFailed(true)} />
    : <span aria-hidden="true" className={styles.placeholder}>◆</span>}</div>;
}

const initialDraft: OrderDraft = { name: "", phone: "", area: "", street: "", notes: "" };
export default function Storefront() {
  const [lang, setLang] = useState<Lang>("ar");
  const [cart, setCart] = useState<Cart>({});
  const [ready, setReady] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [panel, setPanel] = useState<"cart"|"checkout"|"detail"|"success"|null>(null);
  const [detail, setDetail] = useState<Product|null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(false);
  const [detailSlug, setDetailSlug] = useState("");
  const detailRequest = useRef(0);
  const [fulfillment, setFulfillment] = useState<Fulfillment>("pickup");
  const [draft, setDraft] = useState<OrderDraft>(initialDraft);
  const [orderError, setOrderError] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation|null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const attempt = useRef<Attempt|null>(null);
  const [hasAttempt,setHasAttempt]=useState(false);
  const [recovering,setRecovering]=useState(false);
  const [receiptMessage,setReceiptMessage]=useState<"missing"|"error"|null>(null);
  const recoveryStarted=useRef(false);
  const [notice, setNotice] = useState("");
  const t = copy[lang];
  const name = (p: {nameAr: string; nameEn: string}) => lang === "ar" ? p.nameAr || p.nameEn : p.nameEn || p.nameAr;
  const money = (value: number) => new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", { maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(value / 100) + " " + t.currency;

  useEffect(() => {
    try {
      const stored = localStorage.getItem("chocolana-language");
      if (stored === "ar" || stored === "en") setLang(stored);
      const storedCart = JSON.parse(localStorage.getItem("chocolana-cart") || "{}");
      if (storedCart && typeof storedCart === "object" && !Array.isArray(storedCart)) setCart(Object.fromEntries(Object.entries(storedCart).filter(([,n]) => Number.isInteger(n) && Number(n)>0 && Number(n)<=999)) as Cart);
      const previous = sessionStorage.getItem("chocolana-order-attempt");
      if (previous) { const saved=JSON.parse(previous) as Attempt; if(saved.id && saved.receiptToken){attempt.current=saved;setHasAttempt(true);} }
    } catch { /* private mode or bad stored data */ }
    setReady(true);
  }, []);
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = lang === "ar" ? "rtl" : "ltr"; if (ready) { try { localStorage.setItem("chocolana-language",lang); } catch {} } }, [lang,ready]);
  useEffect(() => { if (ready) { try { localStorage.setItem("chocolana-cart", JSON.stringify(cart)); } catch {} } }, [cart,ready]);
  const load = useCallback(async () => {
    setLoading(true); setLoadError(false);
    try { const data = await api<Catalog>("/api/catalog"); setCatalog(data); }
    catch { setLoadError(true); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const finishOrder=useCallback((result:Confirmation)=>{
    setConfirmation(result);setCart({});attempt.current=null;setHasAttempt(false);setReceiptMessage(null);try{sessionStorage.removeItem("chocolana-order-attempt");}catch{}
    setDraft(initialDraft);setPanel("success");void load();
  },[load]);
  const recoverOrder=useCallback(async()=>{
    const previous=attempt.current;if(!previous)return false;
    setRecovering(true);setReceiptMessage(null);
    try{const result=await api<Confirmation>("/api/orders/receipt",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({clientRequestId:previous.id,receiptToken:previous.receiptToken})});
    finishOrder(result);return true;}catch(e){setReceiptMessage(e instanceof StoreError && e.status===404?"missing":"error");return false;}finally{setRecovering(false);}
  },[finishOrder]);
  useEffect(()=>{if(ready&&!recoveryStarted.current){recoveryStarted.current=true;if(attempt.current)void recoverOrder();}},[ready,recoverOrder]);
  const products = catalog?.products ?? [];
  const hasDemoProducts = products.some(isDemoProduct);
  const results = products.filter(p => (!category || p.categoryId === category) && (!search.trim() || [p.nameAr,p.nameEn,p.sku,...(p.tags ?? [])].some(s=>s?.toLowerCase().includes(search.trim().toLowerCase()))));
  const lines = useMemo(() => Object.entries(cart).map(([id,qty])=>({ id,qty,product: catalog?.products.find(p=>p.id===id) })), [cart,catalog]);
  const totalQty = Object.values(cart).reduce((a,b)=>a+b,0);
  const subtotal = lines.reduce((a,l)=>a+(l.product?.pricePiasters ?? 0)*l.qty,0);
  const invalid = totalQty>30 || lines.some(l=>!l.product || l.product.stock < l.qty || l.qty < 1 || l.qty>10);
  const settings = catalog?.settings;
  const settingsStatus: FulfillmentCopyStatus = loading ? "loading" : loadError || !settings ? "error" : "ready";
  const fulfillmentCopy = resolveFulfillmentCopy(lang, settingsStatus, settings);
  const deliveryAvailable = settings?.deliveryFeePiasters !== null && settings?.deliveryFeePiasters !== undefined;
  const fee = fulfillment==="delivery" ? settings?.deliveryFeePiasters ?? 0 : 0;
  const canCheckout = Boolean(totalQty && !invalid && settings?.orderingOpen && (settings.pickupEnabled || deliveryAvailable) && !loadError && !loading && !recovering);
  function changeQty(product: Product, delta: number) {
    setCart(previous => {
      const current=previous[product.id]??0;
      const otherQty=Object.values(previous).reduce((n,q)=>n+q,0)-current;
      const next = Math.min(product.stock,10,30-otherQty,current+delta);
      const updated = {...previous};
      if (next <= 0) delete updated[product.id]; else updated[product.id] = next;
      return updated;
    });
  }
  function add(product: Product) {
    changeQty(product,1); setNotice(name(product)+" · "+t.cart);
  }
  async function showDetail(slug: string) {
    const request = ++detailRequest.current;
    setPanel("detail"); setDetail(null); setDetailSlug(slug); setDetailError(false); setDetailLoading(true);
    try { const result = await api<{product:Product}>("/api/products/by-id/"+encodeURIComponent(slug)); if (request===detailRequest.current) setDetail(result.product); }
    catch { if(request===detailRequest.current) setDetailError(true); }
    finally { if(request===detailRequest.current) setDetailLoading(false); }
  }
  function openCheckout() {
    if (!canCheckout) return;
    setFulfillment(settings?.pickupEnabled ? "pickup" : "delivery");
    setOrderError(""); setPanel("checkout");
  }
  function explainError(error: unknown) {
    if (!(error instanceof StoreError)) return t.retryOrder;
    switch(error.code) {
      case "PRODUCT_UNAVAILABLE": case "INSUFFICIENT_STOCK": return t.stockError;
      case "ORDERING_CLOSED": return t.closed;
      case "DELIVERY_NOT_CONFIGURED": return t.notConfigured;
      case "PICKUP_DISABLED": return t.disabledPickup;
      case "VALIDATION": case "DELIVERY_CITY_NOT_SUPPORTED": return t.invalid;
      case "IDEMPOTENCY_KEY_REUSED": return t.reused;
      case "PRICE_CHANGED": return t.priceChanged;
      case "QUANTITY_LIMIT": return t.quantityLimit;
      case "RATE_LIMITED": return t.rateLimited;
      default: return error.status>=500 ? t.retryOrder : t.errorOrder;
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !canCheckout || (fulfillment==="delivery" ? !deliveryAvailable : !settings?.pickupEnabled)) return;
    const payload = {
      items: lines.map(l=>({productId:l.id,qty:l.qty})).sort((a,b)=>a.productId.localeCompare(b.productId)),
      expectedTotalPiasters:subtotal+fee,fulfillment, paymentMethod:"cod" as const,
      customer:{name:draft.name.trim(),phone:draft.phone.trim()},
      ...(fulfillment==="delivery"?{address:{city:settings?.deliveryCityEn ?? "Mallawi",area:draft.area.trim(),street:draft.street.trim(),...(draft.notes.trim()?{notes:draft.notes.trim()}: {})}}:{})
    };
    submitting.current=true; setBusy(true); setOrderError("");
    try {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(payload)));
      const fingerprint = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,"0")).join("");
      // Keep a single stable attempt even when a response was lost and the cart changed.
      // The server idempotency check prevents both the old and new payload committing.
      if (!attempt.current) attempt.current={fingerprint,id:crypto.randomUUID(),receiptToken:crypto.randomUUID()};
      else attempt.current.fingerprint=fingerprint;
      setHasAttempt(true);try { sessionStorage.setItem("chocolana-order-attempt", JSON.stringify(attempt.current)); } catch {}
      const result = await api<Confirmation>("/api/orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,clientRequestId:attempt.current.id,receiptToken:attempt.current.receiptToken})});
      if (!result.orderId || !result.orderNumber) throw new Error("Invalid confirmation");
      finishOrder(result);
    } catch(error) {
      if (error instanceof StoreError && ["PRODUCT_UNAVAILABLE","INSUFFICIENT_STOCK","ORDERING_CLOSED","DELIVERY_NOT_CONFIGURED","PICKUP_DISABLED","PRICE_CHANGED"].includes(error.code)) await load();
      if (!(error instanceof StoreError) || error.status>=500 || error.code==="IDEMPOTENCY_KEY_REUSED") { if(await recoverOrder())return; }
      setOrderError(explainError(error));
    }
    finally { submitting.current=false; setBusy(false); }
  }

  return <div className={styles.store} lang={lang} dir={lang==="ar"?"rtl":"ltr"}>
    <header className={styles.header}><div className={styles.container+" "+styles.nav}>
      <a href="#" className={styles.brand}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/img/logo.jpg" alt="" /><span><strong>{t.brand}</strong><small>{t.tagline}</small></span></a>
      <nav className={styles.links}><a href="#">{t.home}</a><a href="#catalog">{t.catalog}</a><Link href="/account">{t.account}</Link></nav>
      <div className={styles.actions}><Link href="/account" className={styles.secondary+" "+styles.accountAction}>{t.account}</Link><button className={styles.secondary} onClick={()=>setLang(lang==="ar"?"en":"ar")}>{t.language}</button><button className={styles.primary} onClick={()=>setPanel("cart")}>{t.cart} <span className={styles.count}>{formatCountForLang(totalQty, lang)}</span></button></div>
    </div></header>
    <main className={styles.container}>
      {hasAttempt&&<div role="status" className={styles.state}><button className={styles.secondary} disabled={recovering||busy} onClick={()=>void recoverOrder()}>{t.checkReceipt}</button>{receiptMessage&&<p>{receiptMessage==="missing"?t.receiptMissing:t.retryOrder}</p>}</div>}
      <section className={styles.hero}><div className={styles.heroBody}><p className={styles.eyebrow}>{t.tagline2}</p><h1>{t.hero}</h1><p>{fulfillmentCopy.heroText}</p><a href="#catalog" className={styles.primary}>{t.shop} <span aria-hidden>←</span></a></div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/img/banner.jpg" alt={t.brand} className={styles.banner}/>
      </section>
      <section id="delivery" className={styles.perks} aria-label={t.tagline2}>{fulfillmentCopy.perks.map((perk)=><div key={perk.key}><span aria-hidden>{perk.icon}</span>{perk.label}</div>)}</section>
      <section id="catalog" className={styles.catalog} data-nosnippet={(!catalog || hasDemoProducts) ? "" : undefined}>
        <div className={styles.sectionHeading}><div><p className={styles.eyebrow}>{t.catalog}</p><h2>{t.products}</h2></div><label className={styles.search}><span aria-hidden>⌕</span><input type="search" aria-label={t.search} placeholder={t.search} value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
        {hasDemoProducts && <CatalogDemoNotice lang={lang} />}
        {catalog && <div className={styles.categories}><button aria-pressed={!category} onClick={()=>setCategory("")}>{t.all}</button>{catalog.categories.map(c=><button aria-pressed={category===c.id} key={c.id} onClick={()=>setCategory(c.id)}>{name(c)}</button>)}</div>}
        {loading && <p className={styles.state} role="status">{t.loading}</p>}
        {loadError && <div className={styles.state} role="alert">{t.error}<button className={styles.secondary} onClick={load}>{t.retry}</button></div>}
        {!loading && !loadError && !results.length && <p className={styles.state}>{products.length?t.empty:t.noProducts}</p>}
        {!loading && !loadError && <div className={styles.grid}>{results.map(p=><article key={p.id} className={styles.card}>
          <button className={styles.productImageButton} aria-label={name(p)+" — "+t.view} onClick={()=>void showDetail(p.id)}><ProductImage product={p} label={name(p)}/></button>
          <div className={styles.cardBody}><small className={p.stock>0?styles.inStock:styles.soldout}>{p.stock>0?t.available:t.soldout}</small><button className={styles.productName} onClick={()=>void showDetail(p.id)}>{name(p)}</button><div className={styles.price}>{money(p.pricePiasters)} {p.compareAtPiasters && p.compareAtPiasters>p.pricePiasters ? <del>{money(p.compareAtPiasters)}</del>:null}</div><button className={styles.primary} disabled={totalQty>=30 || p.stock<=0 || (cart[p.id]??0)>=Math.min(p.stock,10)} onClick={()=>add(p)}>{t.add}</button></div>
        </article>)}</div>}
      </section>
      <StoreInfo lang={lang} status={settingsStatus} settings={settings} />
    </main>
    <SiteFooter lang={lang} currentRoute="storefront" cartCount={totalQty} settingsStatus={settingsStatus} settings={settings} onOpenCart={()=>setPanel("cart")} onToggleLanguage={()=>setLang(lang==="ar"?"en":"ar")} />
    <span role="status" className={styles.srOnly}>{notice}</span>
    {panel==="detail" && <Panel title={detail?name(detail):t.view} closeLabel={t.close} close={()=>{++detailRequest.current;setPanel(null);}}>{detailLoading?<p>{t.loading}</p>:detailError?<div role="alert">{t.unavailable} <button className={styles.secondary} onClick={()=>void showDetail(detailSlug)}>{t.retry}</button></div>:detail&&<div className={styles.detail}><ProductImage product={detail} label={name(detail)}/><p>{lang==="ar"?detail.descriptionAr:detail.descriptionEn}</p><strong className={styles.price}>{money(detail.pricePiasters)}</strong><p>{detail.stock>0?t.available:t.soldout}</p><button className={styles.primary} disabled={totalQty>=30 || detail.stock<=0 || (cart[detail.id]??0)>=Math.min(detail.stock,10)} onClick={()=>add(detail)}>{t.add}</button><button className={styles.secondary} onClick={()=>setPanel("cart")}>{t.cart} ({formatCountForLang(totalQty, lang)})</button></div>}</Panel>}
    {panel==="cart" && <Panel title={t.cart+" ("+formatCountForLang(totalQty, lang)+")"} closeLabel={t.close} close={()=>setPanel(null)}>
      {!totalQty?<div className={styles.state}><h3>{t.cartEmpty}</h3><p>{t.cartHint}</p><button className={styles.primary} onClick={()=>setPanel(null)}>{t.continue}</button></div>:<>
       <ul className={styles.cartList}>{lines.map(l=><li key={l.id}>{l.product?<><ProductImage product={l.product} label={name(l.product)}/><div><strong>{name(l.product)}</strong><p>{money(l.product.pricePiasters*l.qty)}</p><div className={styles.quantity}><button aria-label={t.minus} onClick={()=>changeQty(l.product!,-1)}>−</button><span>{formatCountForLang(l.qty, lang)}</span><button aria-label={t.plus} onClick={()=>changeQty(l.product!,1)} disabled={totalQty>=30||l.qty>=Math.min(l.product.stock,10)}>+</button></div>{l.qty>l.product.stock&&<small className={styles.soldout}>{t.stockError}</small>}</div></>:<strong>{t.unavailable}</strong>}<button className={styles.remove} onClick={()=>setCart(previous=>{const updated={...previous};delete updated[l.id];return updated;})}>{t.remove}</button></li>)}</ul>
       {invalid && <p role="alert" className={styles.alert}>{t.invalidCart}</p>}{settings?.orderingOpen===false&&<p className={styles.alert}>{t.closed}</p>}
       {!settings?.pickupEnabled&&!deliveryAvailable&&<p className={styles.alert}>{t.notConfigured} {t.disabledPickup}</p>}
       <div className={styles.summary}><span>{t.subtotal}</span><strong>{money(subtotal)}</strong></div><button className={styles.primary+" "+styles.full} disabled={!canCheckout} onClick={openCheckout}>{t.checkout}</button></>}
    </Panel>}
    {panel==="checkout" && <Panel title={t.checkout} closeLabel={t.close} close={()=>setPanel("cart")} busy={busy}><form className={styles.form} onSubmit={submit}>
      <fieldset disabled={busy}><legend>{t.delivery} / {t.pickup}</legend><div className={styles.fulfillment}><label><input type="radio" name="fulfillment" checked={fulfillment==="pickup"} value="pickup" disabled={!settings?.pickupEnabled} onChange={()=>setFulfillment("pickup")}/>{t.pickup}</label><label><input type="radio" name="fulfillment" checked={fulfillment==="delivery"} value="delivery" disabled={!deliveryAvailable} onChange={()=>setFulfillment("delivery")}/>{t.delivery}</label></div>
      <label>{t.name}<input required maxLength={120} autoComplete="name" value={draft.name} onChange={e=>setDraft(d=>({...d,name:e.target.value}))}/></label>
      <label>{t.phone}<input required type="tel" minLength={8} maxLength={20} autoComplete="tel" value={draft.phone} onChange={e=>setDraft(d=>({...d,phone:e.target.value}))}/></label>
      {fulfillment==="delivery"&&<><label>{t.city}<input value={lang==="ar"?settings?.deliveryCityAr:settings?.deliveryCityEn} readOnly/></label><label>{t.area}<input required maxLength={120} value={draft.area} onChange={e=>setDraft(d=>({...d,area:e.target.value}))}/></label><label>{t.street}<textarea required maxLength={300} value={draft.street} onChange={e=>setDraft(d=>({...d,street:e.target.value}))}/></label><label>{t.notes}<textarea maxLength={500} value={draft.notes} onChange={e=>setDraft(d=>({...d,notes:e.target.value}))}/></label></>}
      <p className={styles.payment}>◈ {t.cod}</p></fieldset>
      <div className={styles.summary}><span>{t.subtotal}</span><strong>{money(subtotal)}</strong><span>{t.fees}</span><strong>{fulfillment==="delivery"&&!deliveryAvailable?t.notConfigured:money(fee)}</strong><span>{t.total}</span><strong>{money(subtotal+fee)}</strong></div>
      {orderError&&<p className={styles.alert} role="alert">{orderError}</p>}
      {hasAttempt&&<button type="button" className={styles.secondary} disabled={busy||recovering} onClick={()=>void recoverOrder()}>{t.checkReceipt}</button>}
      <button type="submit" className={styles.primary+" "+styles.full} disabled={busy||!canCheckout||(fulfillment==="delivery"?!deliveryAvailable:!settings?.pickupEnabled)}>{busy?t.sending:t.confirm}</button></form></Panel>}
    {panel==="success"&&confirmation&&<Panel title={t.successful} closeLabel={t.close} close={()=>setPanel(null)}><div className={styles.success}><span aria-hidden>✓</span><p>{t.successText}</p><small>{t.orderNo}</small><strong dir="ltr">{confirmation.orderNumber}</strong><div className={styles.summary}><span>{t.total}</span><strong>{money(confirmation.totalPiasters)}</strong></div><button className={styles.primary+" "+styles.full} onClick={()=>setPanel(null)}>{t.continue}</button></div></Panel>}
  </div>;
}
