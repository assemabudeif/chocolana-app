"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import type { User } from "firebase/auth";
import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
import { fetchAddresses, fetchProfile, type CustomerAddress } from "@/lib/account-client";
import {
  DEFAULT_FEATURE_FLAGS,
  normalizeFeatureFlags,
  type FeatureFlags,
} from "@/lib/feature-flags-shared";
import { formatCountForLang } from "@/lib/format";
import { isDemoProduct } from "@/lib/site-seo";
import {
  applyLocalizedDocumentTitle,
  cleanStorefrontText,
  clearStoredOrderAttempt,
  formatLocalizedDocumentTitle,
  formatMoney,
  isMockOnlyProduct,
  localizeOrderStatus,
  observeCustomerAuth,
  readStoredCart,
  readStoredLang,
  readStoredOrderAttempt,
  resetNotFoundOrderAttempt,
  writeStoredCart,
  writeStoredLang,
  writeStoredOrderAttempt,
  type CartMap,
  type Lang,
  type OrderAttempt,
} from "@/lib/store-client-state";
import {
  resolveCatalogInquiryState,
  type FulfillmentCopyStatus,
  type StoreFulfillmentSettings,
} from "@/lib/store-fulfillment";
import type { Fulfillment, Product } from "@/lib/types";
import styles from "./RouteShell.module.css";

interface OrderConfirmation {
  orderId: string;
  orderNumber: string;
  subtotalPiasters: number;
  deliveryFeePiasters: number;
  totalPiasters: number;
  status: string;
  customerLinked?: boolean;
  isTest?: boolean;
}

class OrderRequestError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

const copy = {
  ar: {
    home: "الرئيسية",
    cartLink: "السلة",
    title: "إتمام الطلب",
    loading: "بنجهّز صفحة الطلب…",
    emptyCart: "السلة فاضية حاليًا.",
    browse: "اتفرج على التشكيلة",
    closed: "الطلبات أونلاين مغلقة حاليًا.",
    signedInAs: "بتطلب بحسابك المسجل:",
    guestNotice: "بتطلب كزائر — تقدر تسجل دخول لربط الطلب بحسابك واستخدام عناوينك المحفوظة.",
    signInLink: "تسجيل الدخول / حسابي",
    fulfillmentLabel: "طريقة الاستلام",
    pickup: "استلام من المحل",
    delivery: "توصيل داخل",
    addressSource: "عنوان التوصيل",
    useSavedAddress: "اختار من عناوينك المحفوظة",
    useNewAddress: "عنوان يدوي جديد في",
    noSavedAddresses: "لسه معندكش عناوين محفوظة في حسابك.",
    name: "الاسم بالكامل",
    phone: "رقم الموبايل",
    area: "المنطقة",
    street: "الشارع والعنوان",
    notes: "ملاحظات (اختياري)",
    summary: "ملخص الطلب",
    subtotal: "المجموع الفرعي",
    deliveryFee: "رسوم التوصيل",
    total: "الإجمالي",
    demoCheckoutNotice: "تنبيه: المتجر في مرحلة التجهيز — المنتجات والأسعار المعروضة للتجربة فقط، وأي طلب يُرسل الآن هو طلب تجريبي للاختبار وليس طلب بيع حقيقي.",
    demoOrderBadge: "طلب تجريبي",
    demoConfirmedNote: "ده طلب تجريبي، ومش هيتجهّز ولا هيتسلّم ولا هيتوصّل.",
    cod: "الدفع نقداً عند التوصيل",
    cashOnPickup: "الدفع نقداً عند الاستلام من المحل",
    cashAtHandover: "الدفع نقداً عند التوصيل",
    copyOrderNo: "نسخ رقم الطلب",
    copiedOrderNo: "تم النسخ",
    submit: "تأكيد الطلب",
    submitting: "جاري إرسال الطلب…",
    recoverBtn: "التحقق من حالة الطلب السابق",
    startFreshGuestBtn: "ابدأ طلب جديد كضيف",
    receiptNotFoundNotice: "لم يتم العثور على طلب مؤكد لهذا المرجع. يمكنك بدء طلب جديد كضيف الآن.",
    confirmedTitle: "طلبك وصلنا!",
    orderNo: "رقم الطلب",
    linkedBadge: "تم ربط الطلب بحسابك",
    viewOrders: "عرض طلباتي",
    backHome: "العودة للمتجر",
    errors: {
      ADDRESS_NOT_FOUND: "العنوان المختار غير موجود. اختار عنوانًا آخر أو أدخل عنوانًا جديدًا.",
      UNAUTHORIZED: "انتهت جلسة تسجيل الدخول. سجل دخول مرة أخرى أو اطلب كزائر بعد تسجيل الخروج.",
      ORDERING_CLOSED: "الطلبات مغلقة حاليًا.",
      DELIVERY_NOT_CONFIGURED: "التوصيل غير متاح حاليًا.",
      PICKUP_DISABLED: "الاستلام من المحل غير متاح حاليًا.",
      PRODUCT_UNAVAILABLE: "بعض المنتجات غير متاحة حاليًا.",
      INSUFFICIENT_STOCK: "الكمية المطلوبة غير متاحة في المخزون.",
      PRICE_CHANGED: "تغيّرت الأسعار أو الرسوم. راجع الإجمالي المحدث وأعد الإرسال.",
      RATE_LIMITED: "محاولات كثيرة متكررة. انتظر قليلًا ثم أعد المحاولة.",
      IDEMPOTENCY_KEY_REUSED: "تم تغيير بيانات أو حساب هذا الطلب. حدثنا مرجع الطلب — راجع البيانات وجرّب تاني.",
      VALIDATION: "تأكد من صحة البيانات المدخلة.",
      PENDING_ATTEMPT: "لسه حالة الطلب السابق غير مؤكدة. راجع حالته أو أعد الإرسال بنفس البيانات قبل بدء طلب جديد.",
      FALLBACK: "تعذر تأكيد الطلب حاليًا. استخدم التحقق من الطلب السابق أو حاول مرة أخرى.",
    },
  },
  en: {
    home: "Home",
    cartLink: "Cart",
    title: "Checkout",
    loading: "Preparing checkout…",
    emptyCart: "Your cart is empty right now.",
    browse: "Browse the collection",
    closed: "Online ordering is currently closed.",
    signedInAs: "Ordering with your account:",
    guestNotice: "Ordering as guest — sign in to link this order to your account and use saved addresses.",
    signInLink: "Sign in / My account",
    fulfillmentLabel: "Fulfillment option",
    pickup: "Store pickup",
    delivery: "Delivery in",
    addressSource: "Delivery address",
    useSavedAddress: "Choose a saved address",
    useNewAddress: "Enter a new address in",
    noSavedAddresses: "No saved addresses in your account yet.",
    name: "Full name",
    phone: "Mobile number",
    area: "Area",
    street: "Street and address",
    notes: "Notes (optional)",
    summary: "Order summary",
    subtotal: "Subtotal",
    deliveryFee: "Delivery fee",
    total: "Total",
    demoCheckoutNotice: "Notice: Store is in setup mode — items and prices are for demo display only, and any order placed now is a test order, not a live commercial sale.",
    demoOrderBadge: "Test / Demo order",
    demoConfirmedNote: "This is a test order and won't be prepared, delivered, or available for pickup.",
    cod: "Pay in cash on delivery",
    cashOnPickup: "Pay in cash at store pickup",
    cashAtHandover: "Pay in cash on delivery",
    copyOrderNo: "Copy order number",
    copiedOrderNo: "Copied",
    submit: "Place order",
    submitting: "Submitting order…",
    recoverBtn: "Check previous order status",
    startFreshGuestBtn: "Start a new guest order",
    receiptNotFoundNotice: "No confirmed order was found for that previous reference. You can start a new guest order now.",
    confirmedTitle: "We've received your order!",
    orderNo: "Order number",
    linkedBadge: "Linked to your account",
    viewOrders: "View my orders",
    backHome: "Back to shop",
    errors: {
      ADDRESS_NOT_FOUND: "The selected saved address was not found. Pick another or enter an address.",
      UNAUTHORIZED: "Your session expired. Sign in again to place an account-linked order.",
      ORDERING_CLOSED: "Ordering is currently closed.",
      DELIVERY_NOT_CONFIGURED: "Delivery is not configured right now.",
      PICKUP_DISABLED: "Store pickup is disabled right now.",
      PRODUCT_UNAVAILABLE: "One or more items are unavailable.",
      INSUFFICIENT_STOCK: "Requested quantity exceeds available stock.",
      PRICE_CHANGED: "Prices or delivery fee updated. Review the new total and try again.",
      RATE_LIMITED: "Too many requests. Please wait a moment and try again.",
      IDEMPOTENCY_KEY_REUSED: "Order payload or identity changed for this attempt. Reset reference — please submit again.",
      VALIDATION: "Please check all required fields.",
      PENDING_ATTEMPT: "Your previous order is still unconfirmed. Check its status or retry with the same details before starting a new order.",
      FALLBACK: "Could not complete your order. Check previous status or try again.",
    },
  },
} as const;

export default function CheckoutPageView() {
  const [lang, setLang] = useState<Lang>("ar");
  const [cart, setCart] = useState<CartMap>({});
  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<StoreFulfillmentSettings | null>(null);
  const [flags, setFlags] = useState<FeatureFlags>(DEFAULT_FEATURE_FLAGS);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [fulfillment, setFulfillment] = useState<Fulfillment>("pickup");
  const [addressMode, setAddressMode] = useState<"saved" | "manual">("manual");
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [area, setArea] = useState("");
  const [street, setStreet] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [confirmation, setConfirmation] = useState<OrderConfirmation | null>(null);
  const [copiedOrder, setCopiedOrder] = useState(false);
  const [hasAttempt, setHasAttempt] = useState(false);
  const [activeAttemptMeta, setActiveAttemptMeta] = useState<{ id: string; ownerNamespace: string } | null>(null);
  const [notFoundAttempt, setNotFoundAttempt] = useState<{ id: string; ownerNamespace: string } | null>(null);
  const attemptRef = useRef<OrderAttempt | null>(null);
  const syncAttempt = useCallback((next: OrderAttempt | null) => {
    attemptRef.current = next;
    setHasAttempt(Boolean(next));
    setActiveAttemptMeta(next ? { id: next.id, ownerNamespace: next.ownerNamespace ?? "guest" } : null);
  }, []);
  const userRef = useRef(user);
  userRef.current = user;
  const flagsRef = useRef(flags);
  flagsRef.current = flags;
  const authEpochRef = useRef(0);
  const ownerNsRef = useRef<string | null>(null);
  const operationRef = useRef(false);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/catalog", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed catalog");
      const data = (await res.json()) as { products?: Product[]; settings?: StoreFulfillmentSettings; flags?: Partial<FeatureFlags> };
      setProducts(Array.isArray(data.products) ? data.products : []);
      const resolvedFlags = normalizeFeatureFlags(data.flags);
      setFlags(resolvedFlags);
      if (!resolvedFlags.customerAccounts) {
        setAddresses([]);
        setSelectedAddressId("");
        setAddressMode("manual");
        const preservedAttempt =
          (userRef.current ? readStoredOrderAttempt(`uid:${userRef.current.uid}`) : null) ??
          readStoredOrderAttempt("guest");
        if (preservedAttempt) {
          syncAttempt(preservedAttempt);
        }
      }
      if (data.settings) {
        const nextSettings = data.settings;
        setSettings(nextSettings);
        const deliveryReady =
          nextSettings.deliveryFeePiasters !== null && nextSettings.deliveryFeePiasters !== undefined;
        setFulfillment((prev) => {
          if (prev === "delivery" && deliveryReady) return "delivery";
          if (prev === "pickup" && nextSettings.pickupEnabled) return "pickup";
          return nextSettings.pickupEnabled ? "pickup" : "delivery";
        });
      }
    } catch {
      setSettings(null);
    } finally {
      setLoading(false);
    }
  }, [syncAttempt]);

  useEffect(() => {
    const epochTracker = authEpochRef;
    setLang(readStoredLang());
    setCart(readStoredCart());
    void loadCatalog();

    const syncCart = () => setCart(readStoredCart());
    window.addEventListener("storage", syncCart);
    window.addEventListener("chocolana-cart-updated", syncCart);

    const unsub = observeCustomerAuth((nextUser) => {
      const epoch = ++epochTracker.current;
      const nextNs = nextUser ? `uid:${nextUser.uid}` : "guest";
      const switchedAccount = ownerNsRef.current !== null && ownerNsRef.current !== nextNs;
      ownerNsRef.current = nextNs;

      setUser(nextUser);
      setAuthReady(true);
      setAddresses([]);
      setSelectedAddressId("");
      setAddressMode("manual");
      if (switchedAccount) {
        setName("");
        setPhone("");
        setArea("");
        setStreet("");
        setNotes("");
        setConfirmation(null);
        setNotFoundAttempt(null);
        setErrorMsg("");
        operationRef.current = false;
        setBusy(false);
      }

      const scopedAttempt =
        readStoredOrderAttempt(nextNs) ??
        (!flagsRef.current.customerAccounts && nextNs !== "guest" ? readStoredOrderAttempt("guest") : null);
      syncAttempt(scopedAttempt);

      if (!nextUser || !flagsRef.current.customerAccounts) return;

      void Promise.all([fetchProfile(nextUser).catch(() => null), fetchAddresses(nextUser).catch(() => [])]).then(
        ([profile, list]) => {
          if (epoch !== epochTracker.current) return;
          if (profile) {
            if (profile.displayName) setName((prev) => prev || profile.displayName);
            if (profile.phone) setPhone((prev) => prev || profile.phone || "");
          }
          setAddresses(list);
          if (list.length > 0) {
            const def = list.find((a) => a.isDefault) ?? list[0];
            setSelectedAddressId(def.id);
            setAddressMode("saved");
          }
        },
      );
    });

    return () => {
      ++epochTracker.current;
      unsub();
      window.removeEventListener("storage", syncCart);
      window.removeEventListener("chocolana-cart-updated", syncCart);
    };
  }, [loadCatalog, syncAttempt]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    writeStoredLang(lang);
    return applyLocalizedDocumentTitle(formatLocalizedDocumentTitle("checkout", lang));
  }, [lang]);

  const t = copy[lang];
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const lines = useMemo(
    () =>
      Object.entries(cart)
        .filter(([, q]) => q > 0)
        .map(([id, qty]) => ({ id, qty, product: byId.get(id) ?? null })),
    [cart, byId],
  );
  const totalQty = lines.reduce((sum, l) => sum + l.qty, 0);
  const subtotal = lines.reduce((sum, l) => sum + (l.product ? l.product.pricePiasters * l.qty : 0), 0);
  const deliveryAvailable =
    settings?.deliveryFeePiasters !== null && settings?.deliveryFeePiasters !== undefined;
  const deliveryFee = fulfillment === "delivery" && deliveryAvailable ? settings?.deliveryFeePiasters ?? 0 : 0;
  const total = subtotal + deliveryFee;
  const orderingAvailable = Boolean(settings?.orderingOpen && (settings.pickupEnabled || deliveryAvailable));
  const invalidCart =
    !totalQty ||
    totalQty > 30 ||
    lines.some((l) => !l.product || isMockOnlyProduct(l.product) || l.product.stock < l.qty || l.qty < 1 || l.qty > 10);
  const settingsStatus: FulfillmentCopyStatus = loading ? "loading" : !settings ? "error" : "ready";
  const hasDemoLine = lines.some((l) => (l.product ? isDemoProduct(l.product) : false));
  const cartProductNames = lines
    .map((l) =>
      l.product
        ? cleanStorefrontText(lang === "ar" ? l.product.nameAr || l.product.nameEn : l.product.nameEn || l.product.nameAr) ||
          (lang === "ar" ? l.product.nameAr : l.product.nameEn)
        : l.id,
    )
    .filter(Boolean)
    .join(lang === "ar" ? "، " : ", ");
  const inquiryState = resolveCatalogInquiryState({
    lang,
    status: settingsStatus,
    settings,
    productName: cartProductNames || (lang === "ar" ? "منتجات التشكيلة" : "collection items"),
    isDemoItem: hasDemoLine,
  });
  const isCheckoutBlockedByInquiry = !orderingAvailable || inquiryState.isInquiryOnly;
  const activeUser = flags.customerAccounts ? user : null;
  const usingSavedAddressCheck = Boolean(activeUser);

  const receiptNotFound = Boolean(
    notFoundAttempt &&
      activeAttemptMeta &&
      notFoundAttempt.id === activeAttemptMeta.id &&
      notFoundAttempt.ownerNamespace === activeAttemptMeta.ownerNamespace,
  );

  function localizeOrderError(code: string): string {
    return (t.errors as Record<string, string>)[code] ?? t.errors.FALLBACK;
  }

  async function startFreshGuestOrder() {
    if (operationRef.current) return;
    const inspected = attemptRef.current;
    const clearedNs =
      notFoundAttempt?.ownerNamespace ??
      inspected?.ownerNamespace ??
      (activeUser ? `uid:${activeUser.uid}` : "guest");
    const remainingGuestAttempt = resetNotFoundOrderAttempt(clearedNs, {
      customerAccountsEnabled: flagsRef.current.customerAccounts,
    });
    setNotFoundAttempt(null);
    setErrorMsg("");
    syncAttempt(remainingGuestAttempt);
    if (!remainingGuestAttempt) return;

    const epoch = authEpochRef.current;
    operationRef.current = true;
    setBusy(true);
    try {
      const status = await recoverPreviousOrder(epoch);
      if (epoch === authEpochRef.current && status !== "found") {
        setErrorMsg(status === "not_found" ? t.receiptNotFoundNotice : t.errors.PENDING_ATTEMPT);
      }
    } finally {
      if (epoch === authEpochRef.current) {
        operationRef.current = false;
        setBusy(false);
      }
    }
  }

  function completeOrder(result: OrderConfirmation, nsOverride?: string) {
    setConfirmation(result);
    setCart({});
    writeStoredCart({});
    syncAttempt(null);
    setNotFoundAttempt(null);
    clearStoredOrderAttempt(nsOverride ?? ownerNsRef.current ?? "guest");
    void loadCatalog();
  }

  async function recoverPreviousOrder(expectedEpoch = authEpochRef.current): Promise<"found" | "not_found" | "error"> {
    const currentAttempt = attemptRef.current;
    const ownerNs = activeUser ? `uid:${activeUser.uid}` : "guest";
    const allowedAttempt =
      Boolean(currentAttempt) &&
      ((currentAttempt!.ownerNamespace ?? "guest") === ownerNs ||
        (!flagsRef.current.customerAccounts &&
          Boolean(user) &&
          currentAttempt!.ownerNamespace === `uid:${user!.uid}`));
    if (!currentAttempt || !allowedAttempt) return "error";
    try {
      const res = await fetch("/api/orders/receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientRequestId: currentAttempt.id,
          receiptToken: currentAttempt.receiptToken,
        }),
        cache: "no-store",
      });
      if (expectedEpoch !== authEpochRef.current) return "error";
      if (res.status === 404) {
        setNotFoundAttempt({
          id: currentAttempt.id,
          ownerNamespace: currentAttempt.ownerNamespace ?? "guest",
        });
        return "not_found";
      }
      if (!res.ok) return "error";
      const data = (await res.json()) as Partial<OrderConfirmation>;
      if (expectedEpoch !== authEpochRef.current || attemptRef.current?.id !== currentAttempt.id || !data.orderId || !data.orderNumber) return "error";
      completeOrder({
        orderId: data.orderId,
        orderNumber: data.orderNumber,
        subtotalPiasters: data.subtotalPiasters ?? 0,
        deliveryFeePiasters: data.deliveryFeePiasters ?? 0,
        totalPiasters: data.totalPiasters ?? 0,
        status: data.status ?? "pending",
        customerLinked: currentAttempt.ownerNamespace !== undefined && currentAttempt.ownerNamespace !== "guest",
        isTest: data.isTest === true,
      }, currentAttempt.ownerNamespace ?? ownerNs);
      return "found";
    } catch {
      return "error";
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!authReady || operationRef.current || invalidCart || !orderingAvailable || !settings) return;
    operationRef.current = true;
    const submitEpoch = authEpochRef.current;
    const ownerNs = activeUser ? `uid:${activeUser.uid}` : "guest";
    setBusy(true);
    setErrorMsg("");

    const deliveryCity = settings.deliveryCityEn || "Mallawi";
    const usingSavedAddress =
      fulfillment === "delivery" && usingSavedAddressCheck && addressMode === "saved" && Boolean(selectedAddressId);

    // Strictly conform to #417/#418:
    // - Pickup NEVER includes address or addressId.
    // - Delivery sends EITHER addressId OR address, never both.
    const canonicalBody: Record<string, unknown> = {
      expectedTotalPiasters: total,
      items: lines.map((l) => ({ productId: l.id, qty: l.qty })),
      fulfillment,
      paymentMethod: "cod",
      customer: { name: name.trim(), phone: phone.trim() },
      ...(fulfillment === "delivery"
        ? usingSavedAddress
          ? { addressId: selectedAddressId }
          : {
              address: {
                city: deliveryCity,
                area: area.trim(),
                street: street.trim(),
                ...(notes.trim() ? { notes: notes.trim() } : {}),
              },
            }
        : {}),
    };

    try {
      const digestInput = `${ownerNs}:${JSON.stringify(canonicalBody)}`;
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(digestInput));
      if (submitEpoch !== authEpochRef.current) return;
      const fingerprint = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");

      const preservedBeforeCreate =
        attemptRef.current ??
        readStoredOrderAttempt(ownerNs) ??
        (!flagsRef.current.customerAccounts ? readStoredOrderAttempt("guest") : null);
      if (preservedBeforeCreate && !attemptRef.current) {
        syncAttempt(preservedBeforeCreate);
      }

      if (attemptRef.current && attemptRef.current.fingerprint !== fingerprint) {
        const recovered = await recoverPreviousOrder(submitEpoch);
        if (recovered === "found") return;
        if (submitEpoch !== authEpochRef.current) return;
        setErrorMsg(recovered === "not_found" ? t.receiptNotFoundNotice : t.errors.PENDING_ATTEMPT);
        return;
      }

      let submittedAttempt = attemptRef.current;
      if (
        !submittedAttempt ||
        submittedAttempt.fingerprint !== fingerprint ||
        (submittedAttempt.ownerNamespace ?? "guest") !== ownerNs
      ) {
        submittedAttempt = {
          fingerprint,
          id: crypto.randomUUID(),
          receiptToken: crypto.randomUUID(),
          ownerNamespace: ownerNs,
        };
        syncAttempt(submittedAttempt);
      } else {
        setHasAttempt(true);
      }
      writeStoredOrderAttempt(submittedAttempt, ownerNs);

      const postWithOptionalAuth = async (forceRefresh: boolean) => {
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (activeUser) {
          const token = await activeUser.getIdToken(forceRefresh);
          headers.Authorization = `Bearer ${token}`;
        }
        if (submitEpoch !== authEpochRef.current || (activeUser ? `uid:${activeUser.uid}` : "guest") !== ownerNs) throw new Error("Account changed");
        return fetch("/api/orders", {
          method: "POST",
          headers,
          body: JSON.stringify({
            ...canonicalBody,
            clientRequestId: submittedAttempt.id,
            receiptToken: submittedAttempt.receiptToken,
          }),
          cache: "no-store",
        });
      };

      let res = await postWithOptionalAuth(false);
      if (submitEpoch !== authEpochRef.current) return;
      if (res.status === 401 && activeUser) {
        res = await postWithOptionalAuth(true);
        if (submitEpoch !== authEpochRef.current) return;
      }

      const payload = (await res.json().catch(() => ({}))) as OrderConfirmation & {
        error?: { code?: string; message?: string };
      };
      if (submitEpoch !== authEpochRef.current) return;
      if (!res.ok) {
        throw new OrderRequestError(
          payload.error?.code ?? "INTERNAL",
          payload.error?.message ?? "Order failed",
          res.status,
        );
      }
      if (!payload.orderId || !payload.orderNumber) throw new Error("Missing order confirmation");
      completeOrder(payload);
    } catch (err) {
      if (submitEpoch !== authEpochRef.current) return;
      if (
        err instanceof OrderRequestError &&
        ["PRODUCT_UNAVAILABLE", "INSUFFICIENT_STOCK", "ORDERING_CLOSED", "DELIVERY_NOT_CONFIGURED", "PICKUP_DISABLED", "PRICE_CHANGED"].includes(
          err.code,
        )
      ) {
        void loadCatalog();
      }
      if (!(err instanceof OrderRequestError) || err.status >= 500 || err.code === "IDEMPOTENCY_KEY_REUSED") {
        if ((await recoverPreviousOrder(submitEpoch)) === "found") return;
      }
      if (submitEpoch !== authEpochRef.current) return;
      if (err instanceof OrderRequestError && err.status >= 400 && err.status < 500 && err.code !== "IDEMPOTENCY_KEY_REUSED" && err.code !== "UNAUTHORIZED") {
        syncAttempt(null);
        clearStoredOrderAttempt(ownerNs);
      }
      setErrorMsg(err instanceof OrderRequestError ? localizeOrderError(err.code) : t.errors.FALLBACK);
    } finally {
      if (submitEpoch === authEpochRef.current) { operationRef.current = false; setBusy(false); }
    }
  }

  return (
    <div className={styles.page} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <SiteHeader
        lang={lang}
        currentRoute="checkout"
        cartCount={totalQty}
        settingsStatus={settingsStatus}
        settings={settings}
        flags={flags}
        onToggleLanguage={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
      />

      <main className={`${styles.container} ${styles.main}`}>
        <nav className={styles.breadcrumb} aria-label={t.title}>
          <Link href="/">{t.home}</Link>
          <span aria-hidden="true">/</span>
          <Link href="/cart">{t.cartLink}</Link>
          <span aria-hidden="true">/</span>
          <span>{t.title}</span>
        </nav>

        {confirmation ? (
          <section className={styles.card}>
            <div className={styles.badges}>
              <span className={styles.pill}>{localizeOrderStatus(lang, confirmation.status)}</span>
              {confirmation.isTest === true && (
                <span className={styles.demoPill}>{t.demoOrderBadge}</span>
              )}
              {confirmation.customerLinked && <span className={styles.demoPill}>{t.linkedBadge}</span>}
            </div>
            <h1 className={styles.title}>{t.confirmedTitle}</h1>
            {confirmation.isTest === true && (
              <p className={styles.notice} role="note" style={{ marginBottom: 12 }}>
                {t.demoConfirmedNote}
              </p>
            )}
            <div className={styles.actions} style={{ alignItems: "center", marginBottom: 10 }}>
              <p className={styles.price} style={{ margin: 0 }} title={confirmation.orderNumber}>
                {t.orderNo}: <span dir="ltr">{confirmation.orderNumber.length > 22 ? `${confirmation.orderNumber.slice(0, 14)}…${confirmation.orderNumber.slice(-4)}` : confirmation.orderNumber}</span>
              </p>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => {
                  void navigator.clipboard?.writeText(confirmation.orderNumber).then(() => {
                    setCopiedOrder(true);
                    setTimeout(() => setCopiedOrder(false), 2000);
                  }).catch(() => {});
                }}
              >
                {copiedOrder ? t.copiedOrderNo : t.copyOrderNo}
              </button>
            </div>
            <p className={styles.desc}>
              {t.total}: {formatMoney(lang, confirmation.totalPiasters)} • {fulfillment === "pickup" ? t.cashOnPickup : t.cashAtHandover}
            </p>
            <div className={styles.actions}>
              {confirmation.customerLinked && (flags.customerAccounts || flags.orderTracking) && (
                <Link href="/orders" className={styles.primaryBtn}>
                  {t.viewOrders}
                </Link>
              )}
              <Link href="/shop" className={styles.secondaryBtn}>
                {t.backHome}
              </Link>
            </div>
          </section>
        ) : (
          <section className={styles.card}>
            <h1 className={styles.title}>{t.title}</h1>

            {orderingAvailable && !inquiryState.isInquiryOnly && settings?.demoMode !== false && (
              <p className={styles.notice} role="note" style={{ marginBottom: 14 }}>
                {t.demoCheckoutNotice}
              </p>
            )}

            {hasAttempt && (
              <div className={styles.notice} style={{ marginBottom: 14, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
                <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={() => {
                    if (!authReady || operationRef.current) return;
                    const epoch = authEpochRef.current;
                    operationRef.current = true; setBusy(true); setErrorMsg("");
                    void recoverPreviousOrder(epoch).then((status) => {
                      if (epoch !== authEpochRef.current || status === "found") return;
                      setErrorMsg(status === "not_found" ? t.receiptNotFoundNotice : t.errors.PENDING_ATTEMPT);
                    }).finally(() => {
                      if (epoch === authEpochRef.current) { operationRef.current = false; setBusy(false); }
                    });
                  }}>
                  {t.recoverBtn}
                </button>
                {receiptNotFound && (
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={busy}
                    onClick={() => void startFreshGuestOrder()}
                  >
                    {t.startFreshGuestBtn}
                  </button>
                )}
              </div>
            )}

            {user && flags.customerAccounts ? (
              <p className={styles.notice} style={{ marginBottom: 14 }}>
                {t.signedInAs} <bdi>{user.email}</bdi>
              </p>
            ) : flags.customerAccounts ? (
              <div className={styles.notice} style={{ marginBottom: 14 }}>
                <span>{t.guestNotice} </span>
                <Link href="/account">
                  <strong>{t.signInLink}</strong>
                </Link>
              </div>
            ) : null}

            {errorMsg && <p className={styles.alert} role="alert">{errorMsg}</p>}

            {loading ? (
              <p role="status">{t.loading}</p>
            ) : isCheckoutBlockedByInquiry ? (
              <div className={styles.rowCard}>
                <div>
                  <p className={styles.notice} style={{ margin: 0 }}>{inquiryState.priceNote}</p>
                  {!orderingAvailable && <p className={styles.desc} style={{ margin: "6px 0 0" }}>{t.closed}</p>}
                </div>
                {inquiryState.whatsappUrl && (
                  <a
                    href={inquiryState.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.primaryBtn}
                  >
                    {inquiryState.buttonLabel}
                  </a>
                )}
              </div>
            ) : !totalQty ? (
              <div className={styles.empty}>
                <p>{t.emptyCart}</p>
                <Link href="/shop" className={styles.primaryBtn}>
                  {t.browse}
                </Link>
              </div>
            ) : (
              <form className={styles.formGrid} onSubmit={(e) => void handleSubmit(e)}>
                <div>
                  <p style={{ margin: "0 0 8px", fontWeight: 700 }}>{t.fulfillmentLabel}</p>
                  <div className={styles.actions}>
                    {settings?.pickupEnabled && (
                      <label className={styles.radioCard} data-selected={fulfillment === "pickup"}>
                        <input
                          type="radio"
                          name="fulfillment"
                          checked={fulfillment === "pickup"}
                          onChange={() => setFulfillment("pickup")}
                        />
                        <span>{t.pickup}</span>
                      </label>
                    )}
                    {deliveryAvailable && (
                      <label className={styles.radioCard} data-selected={fulfillment === "delivery"}>
                        <input
                          type="radio"
                          name="fulfillment"
                          checked={fulfillment === "delivery"}
                          onChange={() => setFulfillment("delivery")}
                        />
                        <span>
                          {t.delivery} {lang === "ar" ? settings?.deliveryCityAr : settings?.deliveryCityEn}
                        </span>
                      </label>
                    )}
                  </div>
                </div>

                <label>
                  <span>{t.name}</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} />
                </label>

                <label>
                  <span>{t.phone}</span>
                  <input value={phone} onChange={(e) => setPhone(e.target.value)} required type="tel" />
                </label>

                {fulfillment === "delivery" && (
                  <div className={styles.listStack}>
                    {user && addresses.length > 0 ? (
                      <>
                        <div className={styles.actions}>
                          <button
                            type="button"
                            className={addressMode === "saved" ? styles.primaryBtn : styles.secondaryBtn}
                            onClick={() => setAddressMode("saved")}
                          >
                            {t.useSavedAddress}
                          </button>
                          <button
                            type="button"
                            className={addressMode === "manual" ? styles.primaryBtn : styles.secondaryBtn}
                            onClick={() => setAddressMode("manual")}
                          >
                            {t.useNewAddress} {lang === "ar" ? settings?.deliveryCityAr : settings?.deliveryCityEn}
                          </button>
                        </div>

                        {addressMode === "saved" && (
                          <div className={styles.listStack}>
                            {addresses.map((addr) => (
                              <label key={addr.id} className={styles.radioCard} data-selected={selectedAddressId === addr.id}>
                                <input
                                  type="radio"
                                  name="savedAddress"
                                  checked={selectedAddressId === addr.id}
                                  onChange={() => setSelectedAddressId(addr.id)}
                                />
                                <div>
                                  <strong>{addr.label}</strong>
                                  <div>
                                    {addr.area} — {addr.street}
                                  </div>
                                </div>
                              </label>
                            ))}
                          </div>
                        )}
                      </>
                    ) : user ? (
                      <p className={styles.notice}>{t.noSavedAddresses}</p>
                    ) : null}

                    {(!user || addresses.length === 0 || addressMode === "manual") && (
                      <>
                        <label>
                          <span>{t.area}</span>
                          <input value={area} onChange={(e) => setArea(e.target.value)} required maxLength={80} />
                        </label>
                        <label>
                          <span>{t.street}</span>
                          <input value={street} onChange={(e) => setStreet(e.target.value)} required maxLength={160} />
                        </label>
                        <label>
                          <span>{t.notes}</span>
                          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={300} />
                        </label>
                      </>
                    )}
                  </div>
                )}

                <div className={styles.rowCard}>
                  <div>
                    <strong>{t.summary}</strong> ({formatCountForLang(totalQty, lang)}) — {t.subtotal}:{" "}
                    {formatMoney(lang, subtotal)}
                    {fulfillment === "delivery" && ` + ${t.deliveryFee}: ${formatMoney(lang, deliveryFee)}`}
                    {" · "}
                    <strong>
                      {t.total}: {formatMoney(lang, total)}
                    </strong>{" "}
                    ({fulfillment === "pickup" ? t.cashOnPickup : t.cod})
                  </div>
                  <button type="submit" className={styles.primaryBtn} disabled={!authReady || busy || invalidCart}>
                    {busy ? t.submitting : t.submit}
                  </button>
                </div>
              </form>
            )}
          </section>
        )}
      </main>

      <SiteFooter
        lang={lang}
        currentRoute="storefront"
        cartCount={totalQty}
        settingsStatus={settingsStatus}
        settings={settings}
        flags={flags}
        onToggleLanguage={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
      />
    </div>
  );
}
