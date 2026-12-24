import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { ApiError } from "./errors";
import { db } from "./firebase-admin";
import type { CreateOrderInput, OrderLine, OrderStatus } from "./types";
import { canTransition, canonicalOrderPayload, computeTotals, isDeliveryCity } from "./validation";
import { createHash } from "crypto";
const digest = (v: string) => createHash("sha256").update(v).digest("hex");

function orderNumber(clientRequestId: string): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  return `CH-${ymd}-${clientRequestId.replace(/-/g, "").toUpperCase()}`;
}

/**
 * Mock/demo-only catalog entries (tagged `mock` or `mock-only`) are display
 * fixtures, never sellable: a direct POST must not order them. Synthetic
 * emulator products (`seed-test-*`, tagged `test`) stay orderable for tests.
 */
export function isMockTaggedProduct(tags: unknown): boolean {
  return Array.isArray(tags) && tags.some(
    (tag) => typeof tag === "string" && ["mock", "mock-only"].includes(tag.trim().toLowerCase()),
  );
}

export interface CreatedOrder {
  orderId: string; orderNumber: string; status: OrderStatus;
  subtotalPiasters: number; deliveryFeePiasters: number; totalPiasters: number; replayed: boolean;
  customerLinked: boolean;
  isTest?: boolean;
}

/**
 * Creates an order atomically: idempotency check, server-side pricing,
 * stock verification + decrement, and order write happen in one transaction.
 * Replaying the same clientRequestId returns the original order untouched.
 */
export async function createOrder(input: CreateOrderInput, trustedIp?: string, customerUid?: string | null): Promise<CreatedOrder> {
  if (input.addressId && !customerUid) throw new ApiError(401, "UNAUTHORIZED", "Sign in to use a saved address");
  const firestore = db();
  const idemRef = firestore.collection("idempotencyKeys").doc(input.clientRequestId);
  const orderRef = firestore.collection("orders").doc();
  const settingsRef = firestore.collection("settings").doc("store");
  const normalizedPhone=input.customer.phone.replace(/[^0-9]/g,"").replace(/^0020/,"0").replace(/^20(?=1)/,"0");
  const limits = [{key:digest("phone:"+normalizedPhone),max:8,ms:30*60_000}, ...(trustedIp?[{key:digest("ip:"+trustedIp),max:20,ms:10*60_000}]:[])];
  const productRefs = input.items.map((i) => firestore.collection("products").doc(i.productId));

  return firestore.runTransaction(async (tx) => {
    const payloadHash = createHash("sha256").update(canonicalOrderPayload(input, customerUid)).digest("hex");
    const idem = await tx.get(idemRef);
    if (idem.exists) {
      if (idem.data()!.receiptTokenHash !== digest(input.receiptToken) || idem.data()!.payloadHash !== payloadHash) {
        throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", "clientRequestId was already used with a different payload");
      }
      const existing = await tx.get(firestore.collection("orders").doc(idem.data()!.orderId as string));
      const o = existing.data()!;
      return {
        orderId: existing.id, orderNumber: o.orderNumber, status: o.status,
        subtotalPiasters: o.subtotalPiasters, deliveryFeePiasters: o.deliveryFeePiasters,
        totalPiasters: o.totalPiasters, replayed: true,
        customerLinked: typeof o.customerUid === "string" && o.customerUid.length > 0,
        ...(o.isTest === true ? { isTest: true } : {}),
      };
    }
    let effectiveAddress = input.address;
    if (input.addressId) {
      const saved = await tx.get(firestore.collection("users").doc(customerUid!).collection("addresses").doc(input.addressId));
      if (!saved.exists) throw new ApiError(404, "ADDRESS_NOT_FOUND", "Address not found");
      const a = saved.data()!;
      effectiveAddress = {
        city: typeof a.city === "string" && a.city ? a.city : "Mallawi",
        area: typeof a.area === "string" ? a.area : "",
        street: typeof a.street === "string" ? a.street : "",
        ...(typeof a.notes === "string" && a.notes ? { notes: a.notes } : {}),
      };
      if (!effectiveAddress.area || !effectiveAddress.street) throw new ApiError(404, "ADDRESS_NOT_FOUND", "Address not found");
    }
    const settingsSnap = await tx.get(settingsRef);
    const settings = settingsSnap.data() ?? {};
    if (settings.orderingOpen !== true) throw new ApiError(409, "ORDERING_CLOSED", "Ordering is currently closed");
    let deliveryFeePiasters = 0;
    if (input.fulfillment === "delivery") {
      // Delivery is Mallawi-only (business rule), enforced server-side.
      if (!effectiveAddress || !isDeliveryCity(effectiveAddress.city)) {
        throw new ApiError(400, "DELIVERY_CITY_NOT_SUPPORTED", "Delivery is available inside Mallawi only");
      }
      if (!Number.isSafeInteger(settings.deliveryFeePiasters) || settings.deliveryFeePiasters < 0) {
        throw new ApiError(409, "DELIVERY_NOT_CONFIGURED", "Delivery fee is not configured yet");
      }
      deliveryFeePiasters = settings.deliveryFeePiasters;
    } else if (settings.pickupEnabled === false) {
      throw new ApiError(409, "PICKUP_DISABLED", "Pickup is currently disabled");
    }

    const nowMs=Date.now();
    const rates = await Promise.all(limits.map(async limit => {
      const ref=firestore.collection("orderRateLimits").doc(limit.key);
      const snap=await tx.get(ref);const data=snap.data();
      const start=typeof data?.windowStart==="number" && nowMs-data.windowStart<limit.ms ? data.windowStart : nowMs;
      const count=start===data?.windowStart ? Number(data?.count)||0 : 0;
      if(count>=limit.max)throw new ApiError(429,"RATE_LIMITED","Too many orders; please try later");
      return {ref,start,count};
    }));
    const lines: OrderLine[] = [];
    // Server-authoritative test/demo tagging only (client payload can never spoof test classification).
    const orderTagSet = new Set<string>(settings.demoMode !== false ? ["test"] : []);
    for (let idx = 0; idx < input.items.length; idx++) {
      const item = input.items[idx];
      const snap = await tx.get(productRefs[idx]);
      if (!snap.exists || snap.data()?.active !== true) {
        throw new ApiError(409, "PRODUCT_UNAVAILABLE", `Product ${item.productId} is unavailable`);
      }
      const p = snap.data()!;
      if (isMockTaggedProduct(p.tags)) {
        throw new ApiError(409, "PRODUCT_UNAVAILABLE", `Product ${item.productId} is unavailable`);
      }
      const isDemoOrTestProduct =
        snap.id.startsWith("demo-prod-") ||
        (Array.isArray(p.tags) && p.tags.some((t) => typeof t === "string" && /^(demo|test)$/i.test(t.trim())));
      if (settings.demoMode === false && isDemoOrTestProduct) {
        throw new ApiError(409, "PRODUCT_UNAVAILABLE", `Demo/test product ${item.productId} cannot be ordered while demoMode is off`);
      }
      if (Array.isArray(p.tags)) {
        for (const tag of p.tags) {
          if (tag === "test" || tag === "demo") orderTagSet.add(tag);
        }
      }
      if(typeof p.categoryId!=="string" || (await tx.get(firestore.collection("categories").doc(p.categoryId))).data()?.active!==true) throw new ApiError(409,"PRODUCT_UNAVAILABLE", "Product category is unavailable");
      if (!Number.isSafeInteger(p.stock) || p.stock < item.qty) {
        throw new ApiError(409, "INSUFFICIENT_STOCK", `Insufficient stock for ${p.sku ?? item.productId}`);
      }
      if(!Number.isSafeInteger(p.pricePiasters)||p.pricePiasters<0) throw new ApiError(409,"PRODUCT_UNAVAILABLE","Product price is not configured");
      lines.push({
        productId: snap.id, sku: p.sku, nameAr: p.nameAr, nameEn: p.nameEn,
        unitPricePiasters: p.pricePiasters, qty: item.qty,
        lineTotalPiasters: p.pricePiasters * item.qty,
      });
    }
    const totals = computeTotals(lines, deliveryFeePiasters);
    if (!Number.isSafeInteger(totals.totalPiasters) || totals.totalPiasters !== input.expectedTotalPiasters) throw new ApiError(409,"PRICE_CHANGED","Prices or delivery fee changed; review the updated total before confirming");
    const now = Timestamp.now();
    const number = orderNumber(input.clientRequestId);
    lines.forEach((line, idx) => {
      tx.update(productRefs[idx], { stock: FieldValue.increment(-line.qty), updatedAt: now });
    });
    const orderTags = Array.from(orderTagSet);
    const isTestOrder = orderTags.includes("test") || orderTags.includes("demo");
    tx.set(orderRef, {
      orderNumber: number, clientRequestId: input.clientRequestId, items: lines,
      ...totals, currency: "EGP", fulfillment: input.fulfillment, paymentMethod: input.paymentMethod,
      customer: input.customer, address: effectiveAddress ?? null,
      customerUid: customerUid ?? null,
      ...(orderTags.length > 0 ? { tags: orderTags, isTest: isTestOrder } : {}),
      status: "pending", stockRestored: false, createdAt: now, updatedAt: now,
    });
    tx.set(idemRef, { orderId: orderRef.id, payloadHash, receiptTokenHash:digest(input.receiptToken), createdAt: now });
    rates.forEach(({ref,start,count})=>tx.set(ref,{windowStart:start,count:count+1,updatedAt:now}));
    return { orderId: orderRef.id, orderNumber: number, status: "pending" as OrderStatus, ...totals, replayed: false, customerLinked: Boolean(customerUid), ...(isTestOrder ? { isTest: true } : {}) };
  });
}

/** Status change; cancelling restores stock exactly once, in the same transaction. */
export async function updateOrderStatus(orderId: string, next: OrderStatus) {
  const firestore = db();
  const orderRef = firestore.collection("orders").doc(orderId);
  return firestore.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
    const order = snap.data()!;
    if (!canTransition(order.status, next, order.fulfillment)) {
      throw new ApiError(409, "INVALID_TRANSITION", `Cannot move order from ${order.status} to ${next}`);
    }
    const now = Timestamp.now();
    const patch: Record<string, unknown> = { status: next, updatedAt: now };
    if (next === "cancelled" && order.stockRestored !== true) {
      const items = Array.isArray(order.items) ? (order.items as OrderLine[]) : [];
      const prodRefs = items.map((line) => firestore.collection("products").doc(line.productId));
      const prodSnaps = await Promise.all(prodRefs.map((ref) => tx.get(ref)));
      items.forEach((line, idx) => {
        if (prodSnaps[idx]?.exists) {
          tx.update(prodRefs[idx], {
            stock: FieldValue.increment(line.qty),
            updatedAt: now,
          });
        }
      });
      patch.stockRestored = true;
    }
    tx.update(orderRef, patch);
    return { id: orderId, status: next };
  });
}

/** Private receipt capability: a random token is required, and PII is never returned. */
export async function recoverOrderReceipt(clientRequestId:string,receiptToken:string) {
  const firestore=db();
  const idempotency=await firestore.collection("idempotencyKeys").doc(clientRequestId).get();
  if(!idempotency.exists || idempotency.data()?.receiptTokenHash!==digest(receiptToken)) throw new ApiError(404,"ORDER_NOT_FOUND","Order not found");
  const doc=await firestore.collection("orders").doc(idempotency.data()!.orderId as string).get();
  if(!doc.exists) throw new ApiError(404,"ORDER_NOT_FOUND","Order not found");
  const o=doc.data()!;
  return {orderId:doc.id,orderNumber:o.orderNumber,subtotalPiasters:o.subtotalPiasters,deliveryFeePiasters:o.deliveryFeePiasters,totalPiasters:o.totalPiasters,status:o.status,...(o.isTest===true?{isTest:true}:{})};
}
