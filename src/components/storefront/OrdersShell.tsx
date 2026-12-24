"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { User } from "firebase/auth";
import SiteFooter from "@/components/shared/SiteFooter";
import SiteHeader from "@/components/shared/SiteHeader";
import {
  fetchAccountOrderDetail,
  fetchAccountOrders,
  type CustomerOrderDetail,
  type CustomerOrderSummary,
} from "@/lib/account-client";
import {
  DEFAULT_FEATURE_FLAGS,
  normalizeFeatureFlags,
  type FeatureFlags,
} from "@/lib/feature-flags-shared";
import { formatCountForLang } from "@/lib/format";
import {
  applyLocalizedDocumentTitle,
  formatLocalizedDocumentTitle,
  formatMoney,
  localizeOrderStatus,
  observeCustomerAuth,
  readStoredCart,
  readStoredLang,
  readStoredOrderAttempt,
  writeStoredLang,
  type Lang,
} from "@/lib/store-client-state";
import { type FulfillmentCopyStatus, type StoreFulfillmentSettings } from "@/lib/store-fulfillment";
import { formatVariantLabel } from "@/lib/variants";
import styles from "./RouteShell.module.css";

interface GuestReceiptSummary {
  orderId: string;
  orderNumber: string;
  subtotalPiasters: number;
  deliveryFeePiasters: number;
  totalPiasters: number;
  status: string;
}

const copy = {
  ar: {
    eyebrow: "سجل الطلبات",
    title: "طلباتي",
    signInPrompt: "سجل دخول بحسابك عشان تتابع طلباتك السابقة بالتفصيل.",
    signInBtn: "تسجيل الدخول / حسابي",
    browseBtn: "اتفرج على التشكيلة",
    loading: "بنحمّل طلباتك…",
    error: "تعذر تحميل سجل الطلبات. حاول مرة أخرى.",
    retry: "حاول مرة أخرى",
    empty: "لسه معندكش طلبات مسجلة في الحساب.",
    orderNo: "طلب رقم",
    itemsLabel: "عدد القطع:",
    totalLabel: "الإجمالي:",
    pickup: "استلام من المحل",
    delivery: "توصيل",
    showDetails: "تفاصيل الطلب",
    hideDetails: "إخفاء التفاصيل",
    loadingDetail: "جاري تحميل التفاصيل…",
    addressLabel: "العنوان:",
    loadMore: "عرض طلبات أقدم",
    checkGuestReceipt: "التحقق من حالة طلبك الأخير كزائر",
    guestNoReceipt: "لم يتم العثور على تأكيد لهذا الطلب بعد.",
  },
  en: {
    eyebrow: "Order history",
    title: "My orders",
    signInPrompt: "Sign in to view your past orders and full order details.",
    signInBtn: "Sign in / My account",
    browseBtn: "Browse the collection",
    loading: "Loading your orders…",
    error: "Unable to load orders right now. Please try again.",
    retry: "Try again",
    empty: "No orders in your account yet.",
    orderNo: "Order",
    itemsLabel: "Items:",
    totalLabel: "Total:",
    pickup: "Store pickup",
    delivery: "Delivery",
    showDetails: "Order details",
    hideDetails: "Hide details",
    loadingDetail: "Loading details…",
    addressLabel: "Address:",
    loadMore: "Load older orders",
    checkGuestReceipt: "Check your last guest order receipt",
    guestNoReceipt: "No confirmation found for that order yet.",
  },
} as const;

export default function OrdersShell() {
  const [lang, setLang] = useState<Lang>("ar");
  const [settings, setSettings] = useState<StoreFulfillmentSettings | null>(null);
  const [settingsStatus, setSettingsStatus] = useState<FulfillmentCopyStatus>("loading");
  const [flags, setFlags] = useState<FeatureFlags>(DEFAULT_FEATURE_FLAGS);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [orders, setOrders] = useState<CustomerOrderSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailsById, setDetailsById] = useState<Record<string, CustomerOrderDetail>>({});
  const [detailBusyId, setDetailBusyId] = useState<string | null>(null);
  const [cartCount, setCartCount] = useState(0);
  const [guestReceipt, setGuestReceipt] = useState<GuestReceiptSummary | null>(null);
  const [guestAttemptExists, setGuestAttemptExists] = useState(false);
  const [guestNote, setGuestNote] = useState("");
  const epochRef = useRef(0);

  const loadOrders = useCallback(async (currentUser: User, epoch: number) => {
    setLoading(true);
    setError(false);
    try {
      const res = await fetchAccountOrders(currentUser, { limit: 20 });
      if (epoch !== epochRef.current) return;
      setOrders(res.orders ?? []);
      setNextCursor(res.nextCursor ?? null);
    } catch {
      if (epoch === epochRef.current) setError(true);
    } finally {
      if (epoch === epochRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const epochTracker = epochRef;
    setLang(readStoredLang());
    setCartCount(Object.values(readStoredCart()).reduce((a, b) => a + b, 0));
    setGuestAttemptExists(Boolean(readStoredOrderAttempt("guest")));

    fetch("/api/settings", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data: { settings?: StoreFulfillmentSettings; flags?: Partial<FeatureFlags> }) => {
        setFlags(normalizeFeatureFlags(data.flags));
        if (data.settings) {
          setSettings(data.settings);
          setSettingsStatus("ready");
        }
      })
      .catch(() => setSettingsStatus("error"));

    const unsub = observeCustomerAuth((nextUser) => {
      const epoch = ++epochTracker.current;
      setUser(nextUser);
      setAuthReady(true);
      setOrders([]);
      setNextCursor(null);
      setExpandedId(null);
      setDetailsById({});
      setLoading(false); setLoadingMore(false); setDetailBusyId(null);
      setGuestReceipt(null); setGuestNote("");
      setGuestAttemptExists(!nextUser && Boolean(readStoredOrderAttempt("guest")));
      setError(false);
      if (nextUser) void loadOrders(nextUser, epoch);
    });

    return () => {
      ++epochTracker.current;
      unsub();
    };
  }, [loadOrders]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    writeStoredLang(lang);
    return applyLocalizedDocumentTitle(formatLocalizedDocumentTitle("orders", lang));
  }, [lang]);

  const t = copy[lang];

  async function handleLoadMore() {
    if (!user || !nextCursor || loadingMore) return;
    const epoch = epochRef.current;
    setLoadingMore(true);
    try {
      const res = await fetchAccountOrders(user, { limit: 20, cursor: nextCursor });
      if (epoch !== epochRef.current) return;
      setOrders((prev) => [...prev, ...(res.orders ?? [])]);
      setNextCursor(res.nextCursor ?? null);
    } catch {
      if (epoch === epochRef.current) setError(true);
    } finally {
      if (epoch === epochRef.current) setLoadingMore(false);
    }
  }

  async function handleToggleDetail(orderId: string) {
    if (expandedId === orderId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(orderId);
    if (!user || detailsById[orderId]) return;
    const epoch = epochRef.current;
    setDetailBusyId(orderId);
    try {
      const detail = await fetchAccountOrderDetail(user, orderId);
      if (epoch !== epochRef.current) return;
      setDetailsById((prev) => ({ ...prev, [orderId]: detail }));
    } catch {
      if (epoch === epochRef.current) setError(true);
    } finally {
      if (epoch === epochRef.current) setDetailBusyId(null);
    }
  }

  async function checkGuestReceipt() {
    const epoch = epochRef.current;
    const saved = readStoredOrderAttempt("guest");
    if (!authReady || user || !saved) return;
    setGuestNote("");
    try {
      const res = await fetch("/api/orders/receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientRequestId: saved.id, receiptToken: saved.receiptToken }),
        cache: "no-store",
      });
      if (epoch !== epochRef.current) return;
      if (!res.ok) {
        setGuestNote(t.guestNoReceipt);
        return;
      }
      const data = (await res.json()) as Partial<GuestReceiptSummary>;
      if (epoch !== epochRef.current) return;
      if (data.orderId && data.orderNumber) {
        setGuestReceipt({
          orderId: data.orderId,
          orderNumber: data.orderNumber,
          subtotalPiasters: data.subtotalPiasters ?? 0,
          deliveryFeePiasters: data.deliveryFeePiasters ?? 0,
          totalPiasters: data.totalPiasters ?? 0,
          status: data.status ?? "pending",
        });
      } else {
        setGuestNote(t.guestNoReceipt);
      }
    } catch {
      if (epoch === epochRef.current) setGuestNote(t.guestNoReceipt);
    }
  }

  return (
    <div className={styles.page} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <SiteHeader
        lang={lang}
        currentRoute="orders"
        cartCount={cartCount}
        settingsStatus={settingsStatus}
        settings={settings}
        flags={flags}
        onToggleLanguage={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
      />

      <main className={`${styles.container} ${styles.main}`}>
        <section className={styles.card}>
          <p className={styles.breadcrumb}>{t.eyebrow}</p>
          <h1 className={styles.title}>{t.title}</h1>

          {settingsStatus !== "loading" && !flags.customerAccounts && !flags.orderTracking ? (
            <div className={styles.empty}>
              <p>{lang === "ar" ? "متابعة الطلبات غير متاحة حالياً." : "Order tracking is not available right now."}</p>
              <Link href="/shop" className={styles.primaryBtn}>
                {t.browseBtn}
              </Link>
            </div>
          ) : (
            <>
              {authReady && !user && (
                <div className={styles.empty}>
                  <p>{t.signInPrompt}</p>
                  {flags.orderTracking && guestAttemptExists && (
                    <button type="button" className={styles.secondaryBtn} onClick={() => void checkGuestReceipt()}>
                      {t.checkGuestReceipt}
                    </button>
                  )}
                  {guestNote && <p className={styles.notice}>{guestNote}</p>}
                  {guestReceipt && (
                    <div className={styles.rowCard} style={{ width: "100%" }}>
                      <strong>
                        {t.orderNo} #{guestReceipt.orderNumber}
                      </strong>
                      <span>
                        {localizeOrderStatus(lang, guestReceipt.status)} · {formatMoney(lang, guestReceipt.totalPiasters)}
                      </span>
                    </div>
                  )}
                  <div className={styles.actions}>
                    {flags.customerAccounts && (
                      <Link href="/account" className={styles.primaryBtn}>
                        {t.signInBtn}
                      </Link>
                    )}
                    <Link href="/shop" className={styles.secondaryBtn}>
                      {t.browseBtn}
                    </Link>
                  </div>
                </div>
              )}

          {user && loading && <p role="status">{t.loading}</p>}

          {user && error && (
            <div className={styles.alert} role="alert">
              <p>{t.error}</p>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => void loadOrders(user, ++epochRef.current)}
              >
                {t.retry}
              </button>
            </div>
          )}

          {user && !loading && !error && !orders.length && (
            <div className={styles.empty}>
              <p>{t.empty}</p>
              <Link href="/shop" className={styles.primaryBtn}>
                {t.browseBtn}
              </Link>
            </div>
          )}

          {user && !loading && orders.length > 0 && (
            <div className={styles.listStack}>
              {orders.map((order) => {
                const isOpen = expandedId === order.id;
                const detail = detailsById[order.id];
                return (
                  <article key={order.id} className={styles.rowCard} style={{ display: "grid", width: "100%" }}>
                    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
                      <div>
                        <strong>
                          {t.orderNo} #{order.orderNumber}
                        </strong>
                        <div>
                          <span className={styles.demoPill}>{localizeOrderStatus(lang, order.status, order.fulfillment)}</span>{" "}
                          <span>
                            {order.fulfillment === "pickup" ? t.pickup : t.delivery} · {t.itemsLabel}{" "}
                            {formatCountForLang(order.itemCount, lang)} · {t.totalLabel}{" "}
                            {formatMoney(lang, order.totalPiasters)}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        aria-expanded={isOpen}
                        onClick={() => void handleToggleDetail(order.id)}
                      >
                        {isOpen ? t.hideDetails : t.showDetails}
                      </button>
                    </div>

                    {isOpen && (
                      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                        {detailBusyId === order.id && !detail ? (
                          <p>{t.loadingDetail}</p>
                        ) : detail ? (
                          <div className={styles.listStack}>
                            {detail.items.map((line, lineIdx) => {
                              const vLabel = formatVariantLabel(lang, line);
                              return (
                                <div key={`${line.productId}:${line.variantId ?? lineIdx}`} style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                                  <span>
                                    {lang === "ar" ? line.nameAr : line.nameEn || line.nameAr}
                                    {vLabel ? ` (${vLabel})` : ""} ×{" "}
                                    {formatCountForLang(line.qty, lang)}
                                  </span>
                                  <strong>{formatMoney(lang, line.lineTotalPiasters)}</strong>
                                </div>
                              );
                            })}
                            {detail.giftMessage && (
                              <p className={styles.notice} style={{ margin: 0 }}>
                                {lang === "ar" ? "رسالة الإهداء:" : "Gift message:"} {detail.giftMessage}
                              </p>
                            )}
                            {detail.address && (
                              <p style={{ margin: 0 }}>
                                {t.addressLabel} {detail.address.city} — {detail.address.area} — {detail.address.street}
                              </p>
                            )}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </article>
                );
              })}

              {nextCursor && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {t.loadMore}
                </button>
              )}
            </div>
          )}
            </>
          )}
        </section>
      </main>

      <SiteFooter
        lang={lang}
        currentRoute="storefront"
        cartCount={cartCount}
        settingsStatus={settingsStatus}
        settings={settings}
        flags={flags}
        onToggleLanguage={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
      />
    </div>
  );
}
