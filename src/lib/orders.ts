import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { ApiError } from "./errors";
import { db } from "./firebase-admin";
import type { CreateOrderInput, OrderLine, OrderStatus, ProductVariant } from "./types";
import { canTransition, canonicalOrderPayload, computeTotals, isDeliveryCity } from "./validation";
import {
  DEFAULT_VARIANT_ID,
  computeProductVariantMetrics,
  findProductVariant,
} from "./variants";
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
}

/**
 * Creates an order atomically: idempotency check, server-side pricing,
 * variant stock verification + decrement, and order write happen in one transaction.
 * Replaying the same clientRequestId returns the original order untouched.
 */
export async function createOrder(input: CreateOrderInput, trustedIp?: string, customerUid?: string | null): Promise<CreatedOrder> {
  if (input.addressId && !customerUid) throw new ApiError(401, "UNAUTHORIZED", "Sign in to use a saved address");
  const firestore = db();
  const idemRef = firestore.collection("idempotencyKeys").doc(input.clientRequestId);
  const orderRef = firestore.collection("orders").doc();
  const settingsRef = firestore.collection("settings").doc("store");
  const normalizedPhone = input.customer.phone.replace(/[^0-9]/g, "").replace(/^0020/, "0").replace(/^20(?=1)/, "0");
  const limits = [{ key: digest("phone:" + normalizedPhone), max: 8, ms: 30 * 60_000 }, ...(trustedIp ? [{ key: digest("ip:" + trustedIp), max: 20, ms: 10 * 60_000 }] : [])];
  const uniqueProductIds = Array.from(new Set(input.items.map((i) => i.productId)));
  const productRefs = uniqueProductIds.map((id) => firestore.collection("products").doc(id));
  const payloadHash = digest(canonicalOrderPayload(input, customerUid));

  return firestore.runTransaction(async (tx) => {
    const existing = await tx.get(idemRef);
    if (existing.exists) {
      if (existing.data()?.payloadHash !== payloadHash) {
        throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", "clientRequestId already used with a different payload");
      }
      const orderSnap = await tx.get(firestore.collection("orders").doc(existing.data()!.orderId));
      const o = orderSnap.data()!;
      return {
        orderId: orderSnap.id, orderNumber: o.orderNumber, status: o.status,
        subtotalPiasters: o.subtotalPiasters, deliveryFeePiasters: o.deliveryFeePiasters,
        totalPiasters: o.totalPiasters, replayed: true,
        customerLinked: typeof o.customerUid === "string" && o.customerUid.length > 0,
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

    const nowMs = Date.now();
    const rates = await Promise.all(limits.map(async (limit) => {
      const ref = firestore.collection("orderRateLimits").doc(limit.key);
      const snap = await tx.get(ref);
      const data = snap.data();
      const start = typeof data?.windowStart === "number" && nowMs - data.windowStart < limit.ms ? data.windowStart : nowMs;
      const count = start === data?.windowStart ? Number(data?.count) || 0 : 0;
      if (count >= limit.max) throw new ApiError(429, "RATE_LIMITED", "Too many orders; please try later");
      return { ref, start, count };
    }));

    const prodSnaps = await Promise.all(productRefs.map((ref) => tx.get(ref)));
    const prodDataMap = new Map<string, { ref: (typeof productRefs)[number]; data: Record<string, unknown> }>();
    const activeCatCache = new Map<string, boolean>();
    const pendingMutations = new Map<
      string,
      {
        variants: ProductVariant[] | null;
        legacyDecrement: number;
      }
    >();

    for (let idx = 0; idx < uniqueProductIds.length; idx++) {
      const pid = uniqueProductIds[idx];
      const snap = prodSnaps[idx];
      if (!snap.exists || snap.data()?.active !== true) {
        throw new ApiError(409, "PRODUCT_UNAVAILABLE", `Product ${pid} is unavailable`);
      }
      const p = snap.data()!;
      if (isMockTaggedProduct(p.tags)) {
        throw new ApiError(409, "PRODUCT_UNAVAILABLE", `Product ${pid} is unavailable`);
      }
      if (typeof p.categoryId !== "string") {
        throw new ApiError(409, "PRODUCT_UNAVAILABLE", "Product category is unavailable");
      }
      if (!activeCatCache.has(p.categoryId)) {
        const catSnap = await tx.get(firestore.collection("categories").doc(p.categoryId));
        activeCatCache.set(p.categoryId, catSnap.data()?.active === true);
      }
      if (!activeCatCache.get(p.categoryId)) {
        throw new ApiError(409, "PRODUCT_UNAVAILABLE", "Product category is unavailable");
      }
      prodDataMap.set(pid, { ref: productRefs[idx], data: p });
      const embeddedVariants = Array.isArray(p.variants) && p.variants.length > 0
        ? (p.variants as ProductVariant[]).map((v) => ({ ...v }))
        : null;
      pendingMutations.set(pid, { variants: embeddedVariants, legacyDecrement: 0 });
    }

    const lines: OrderLine[] = [];
    for (const item of input.items) {
      const entry = prodDataMap.get(item.productId)!;
      const p = entry.data;
      const requestedVariantId = item.variantId?.trim() || DEFAULT_VARIANT_ID;
      const productLike = {
        sku: String(p.sku ?? ""),
        pricePiasters: Number(p.pricePiasters ?? 0),
        compareAtPiasters: typeof p.compareAtPiasters === "number" ? p.compareAtPiasters : null,
        stock: Number(p.stock ?? 0),
        active: p.active === true,
        variants: Array.isArray(p.variants) ? (p.variants as ProductVariant[]) : undefined,
      };
      const variant = findProductVariant(productLike, requestedVariantId);
      if (!variant || variant.active === false) {
        throw new ApiError(409, "PRODUCT_UNAVAILABLE", `Product ${item.productId} variant is unavailable`);
      }

      const mutation = pendingMutations.get(item.productId)!;
      const targetVariantInMutation = mutation.variants?.find((v) => v.id === variant.id);
      const currentStock = targetVariantInMutation ? targetVariantInMutation.stock : variant.stock;

      if (!Number.isSafeInteger(currentStock) || currentStock < item.qty) {
        throw new ApiError(409, "INSUFFICIENT_STOCK", `Insufficient stock for ${variant.sku || String(p.sku ?? item.productId)}`);
      }
      if (!Number.isSafeInteger(variant.pricePiasters) || variant.pricePiasters < 0) {
        throw new ApiError(409, "PRODUCT_UNAVAILABLE", "Product price is not configured");
      }

      if (targetVariantInMutation) {
        targetVariantInMutation.stock -= item.qty;
      } else {
        mutation.legacyDecrement += item.qty;
      }

      lines.push({
        productId: item.productId,
        variantId: variant.id,
        sku: variant.sku || String(p.sku ?? ""),
        nameAr: String(p.nameAr ?? ""),
        nameEn: String(p.nameEn ?? ""),
        sizeAr: variant.sizeAr,
        sizeEn: variant.sizeEn,
        fillingAr: variant.fillingAr,
        fillingEn: variant.fillingEn,
        unitPricePiasters: variant.pricePiasters,
        qty: item.qty,
        lineTotalPiasters: variant.pricePiasters * item.qty,
      });
    }

    const totals = computeTotals(lines, deliveryFeePiasters);
    if (!Number.isSafeInteger(totals.totalPiasters) || totals.totalPiasters !== input.expectedTotalPiasters) {
      throw new ApiError(409, "PRICE_CHANGED", "Prices or delivery fee changed; review the updated total before confirming");
    }

    const now = Timestamp.now();
    const number = orderNumber(input.clientRequestId);

    for (const pid of uniqueProductIds) {
      const { ref } = prodDataMap.get(pid)!;
      const mutation = pendingMutations.get(pid)!;
      if (mutation.variants) {
        const { priceFromPiasters, totalStock } = computeProductVariantMetrics(mutation.variants);
        tx.update(ref, {
          variants: mutation.variants,
          stock: totalStock,
          priceFromPiasters,
          updatedAt: now,
        });
      } else if (mutation.legacyDecrement > 0) {
        tx.update(ref, { stock: FieldValue.increment(-mutation.legacyDecrement), updatedAt: now });
      }
    }

    tx.set(orderRef, {
      orderNumber: number,
      clientRequestId: input.clientRequestId,
      items: lines,
      ...totals,
      currency: "EGP",
      fulfillment: input.fulfillment,
      paymentMethod: input.paymentMethod,
      customer: input.customer,
      address: effectiveAddress ?? null,
      ...(input.giftMessage ? { giftMessage: input.giftMessage } : {}),
      customerUid: customerUid ?? null,
      status: "pending",
      stockRestored: false,
      createdAt: now,
      updatedAt: now,
    });
    tx.set(idemRef, { orderId: orderRef.id, payloadHash, receiptTokenHash: digest(input.receiptToken), createdAt: now });
    rates.forEach(({ ref, start, count }) => tx.set(ref, { windowStart: start, count: count + 1, updatedAt: now }));
    return {
      orderId: orderRef.id,
      orderNumber: number,
      status: "pending" as OrderStatus,
      ...totals,
      replayed: false,
      customerLinked: Boolean(customerUid),
    };
  });
}

/** Status change; cancelling restores stock exactly once (per ordered variant), in the same transaction. */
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
      const orderLines = (Array.isArray(order.items) ? order.items : []) as OrderLine[];
      const uniquePids = Array.from(new Set(orderLines.map((l) => l.productId)));
      const prodRefs = uniquePids.map((id) => firestore.collection("products").doc(id));
      const prodSnaps = await Promise.all(prodRefs.map((r) => tx.get(r)));

      prodSnaps.forEach((pSnap, idx) => {
        const pid = uniquePids[idx];
        const ref = prodRefs[idx];
        const linesForProd = orderLines.filter((l) => l.productId === pid);
        const pData = pSnap.data();

        if (pSnap.exists && Array.isArray(pData?.variants) && pData.variants.length > 0) {
          const updatedVariants = (pData.variants as ProductVariant[]).map((v) => ({ ...v }));
          let unmappedQty = 0;
          for (const line of linesForProd) {
            const vid = line.variantId || DEFAULT_VARIANT_ID;
            const target = updatedVariants.find((v) => v.id === vid);
            if (target) {
              target.stock += line.qty;
            } else {
              unmappedQty += line.qty;
            }
          }
          const { priceFromPiasters, totalStock } = computeProductVariantMetrics(updatedVariants);
          tx.update(ref, {
            variants: updatedVariants,
            stock: totalStock + unmappedQty,
            priceFromPiasters,
            updatedAt: now,
          });
        } else if (pSnap.exists) {
          const qtySum = linesForProd.reduce((sum, l) => sum + l.qty, 0);
          tx.update(ref, { stock: FieldValue.increment(qtySum), updatedAt: now });
        }
      });
      patch.stockRestored = true;
    }

    tx.update(orderRef, patch);
    return { id: orderId, status: next };
  });
}

/** Private receipt capability: a random token is required, and PII is never returned. */
export async function recoverOrderReceipt(clientRequestId: string, receiptToken: string) {
  const firestore = db();
  const idempotency = await firestore.collection("idempotencyKeys").doc(clientRequestId).get();
  if (!idempotency.exists || idempotency.data()?.receiptTokenHash !== digest(receiptToken)) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
  const doc = await firestore.collection("orders").doc(idempotency.data()!.orderId as string).get();
  if (!doc.exists) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
  const o = doc.data()!;
  return { orderId: doc.id, orderNumber: o.orderNumber, subtotalPiasters: o.subtotalPiasters, deliveryFeePiasters: o.deliveryFeePiasters, totalPiasters: o.totalPiasters, status: o.status };
}
