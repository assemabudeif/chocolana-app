import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { ApiError } from "./errors";
import { db } from "./firebase-admin";
import type { CreateOrderInput, OrderLine, OrderStatus } from "./types";
import { canTransition, canonicalOrderPayload, computeTotals, isDeliveryCity } from "./validation";
import { createHash } from "crypto";

function orderNumber(clientRequestId: string): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  return `CH-${ymd}-${clientRequestId.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

export interface CreatedOrder {
  orderId: string; orderNumber: string; status: OrderStatus;
  subtotalPiasters: number; deliveryFeePiasters: number; totalPiasters: number; replayed: boolean;
}

/**
 * Creates an order atomically: idempotency check, server-side pricing,
 * stock verification + decrement, and order write happen in one transaction.
 * Replaying the same clientRequestId returns the original order untouched.
 */
export async function createOrder(input: CreateOrderInput): Promise<CreatedOrder> {
  const firestore = db();
  const idemRef = firestore.collection("idempotencyKeys").doc(input.clientRequestId);
  const orderRef = firestore.collection("orders").doc();
  const settingsRef = firestore.collection("settings").doc("store");
  const productRefs = input.items.map((i) => firestore.collection("products").doc(i.productId));

  return firestore.runTransaction(async (tx) => {
    const payloadHash = createHash("sha256").update(canonicalOrderPayload(input)).digest("hex");
    const idem = await tx.get(idemRef);
    if (idem.exists) {
      if (idem.data()!.payloadHash && idem.data()!.payloadHash !== payloadHash) {
        throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", "clientRequestId was already used with a different payload");
      }
      const existing = await tx.get(firestore.collection("orders").doc(idem.data()!.orderId as string));
      const o = existing.data()!;
      return {
        orderId: existing.id, orderNumber: o.orderNumber, status: o.status,
        subtotalPiasters: o.subtotalPiasters, deliveryFeePiasters: o.deliveryFeePiasters,
        totalPiasters: o.totalPiasters, replayed: true,
      };
    }
    const settingsSnap = await tx.get(settingsRef);
    const settings = settingsSnap.data() ?? {};
    if (settings.orderingOpen === false) throw new ApiError(409, "ORDERING_CLOSED", "Ordering is currently closed");
    let deliveryFeePiasters = 0;
    if (input.fulfillment === "delivery") {
      // Delivery is Mallawi-only (business rule), enforced server-side.
      const allowedCities = [settings.deliveryCityAr, settings.deliveryCityEn].filter(
        (v): v is string => typeof v === "string" && v.length > 0);
      if (!input.address || !isDeliveryCity(input.address.city, allowedCities.length ? allowedCities : undefined)) {
        throw new ApiError(400, "DELIVERY_CITY_NOT_SUPPORTED", "Delivery is available inside Mallawi only");
      }
      if (typeof settings.deliveryFeePiasters !== "number") {
        throw new ApiError(409, "DELIVERY_NOT_CONFIGURED", "Delivery fee is not configured yet");
      }
      deliveryFeePiasters = settings.deliveryFeePiasters;
    } else if (settings.pickupEnabled === false) {
      throw new ApiError(409, "PICKUP_DISABLED", "Pickup is currently disabled");
    }

    const lines: OrderLine[] = [];
    for (let idx = 0; idx < input.items.length; idx++) {
      const item = input.items[idx];
      const snap = await tx.get(productRefs[idx]);
      if (!snap.exists || snap.data()?.active !== true) {
        throw new ApiError(409, "PRODUCT_UNAVAILABLE", `Product ${item.productId} is unavailable`);
      }
      const p = snap.data()!;
      if (typeof p.stock !== "number" || p.stock < item.qty) {
        throw new ApiError(409, "INSUFFICIENT_STOCK", `Insufficient stock for ${p.sku ?? item.productId}`);
      }
      lines.push({
        productId: snap.id, sku: p.sku, nameAr: p.nameAr, nameEn: p.nameEn,
        unitPricePiasters: p.pricePiasters, qty: item.qty,
        lineTotalPiasters: p.pricePiasters * item.qty,
      });
    }
    const totals = computeTotals(lines, deliveryFeePiasters);
    const now = Timestamp.now();
    const number = orderNumber(input.clientRequestId);
    lines.forEach((line, idx) => {
      tx.update(productRefs[idx], { stock: FieldValue.increment(-line.qty), updatedAt: now });
    });
    tx.set(orderRef, {
      orderNumber: number, clientRequestId: input.clientRequestId, items: lines,
      ...totals, currency: "EGP", fulfillment: input.fulfillment, paymentMethod: input.paymentMethod,
      customer: input.customer, address: input.address ?? null,
      status: "pending", stockRestored: false, createdAt: now, updatedAt: now,
    });
    tx.set(idemRef, { orderId: orderRef.id, payloadHash, createdAt: now });
    return { orderId: orderRef.id, orderNumber: number, status: "pending" as OrderStatus, ...totals, replayed: false };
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
    if (!canTransition(order.status, next)) {
      throw new ApiError(409, "INVALID_TRANSITION", `Cannot move order from ${order.status} to ${next}`);
    }
    const now = Timestamp.now();
    const patch: Record<string, unknown> = { status: next, updatedAt: now };
    if (next === "cancelled" && order.stockRestored !== true) {
      for (const line of order.items as OrderLine[]) {
        tx.update(firestore.collection("products").doc(line.productId), {
          stock: FieldValue.increment(line.qty), updatedAt: now,
        });
      }
      patch.stockRestored = true;
    }
    tx.update(orderRef, patch);
    return { id: orderId, status: next };
  });
}
