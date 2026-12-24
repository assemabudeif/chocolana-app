import { Timestamp, type DocumentData, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import { ApiError } from "./errors";
import { db } from "./firebase-admin";
import type { CustomerIdentity } from "./customer-account";
import type { OrderLine } from "./types";

export interface OrderSummary {
  id: string;
  orderNumber: string;
  status: string;
  fulfillment: string;
  paymentMethod: string;
  itemCount: number;
  subtotalPiasters: number;
  deliveryFeePiasters: number;
  totalPiasters: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderDetail extends OrderSummary {
  items: OrderLine[];
  address: { city: string; area: string; street: string; notes: string | null } | null;
  giftMessage: string | null;
}

export interface OrderCursor {
  createdAtMillis: number;
  id: string;
}

export function encodeOrderCursor(cursor: OrderCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

const MAX_CURSOR_RAW_LENGTH = 512;
const MAX_CURSOR_ID_LENGTH = 128;
// Largest millisecond value a Firestore Timestamp / JS Date can represent
// (9999-12-31T23:59:59.999Z). Cursors we mint are order createdAt values (>= 0).
const MAX_CURSOR_MILLIS = 253402300799999;

export function decodeOrderCursor(raw: string): OrderCursor {
  try {
    if (
      typeof raw !== "string" || !raw || raw.length > MAX_CURSOR_RAW_LENGTH ||
      !/^[A-Za-z0-9_-]+$/.test(raw)
    ) throw new Error("bad cursor");
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as unknown;
    if (
      typeof parsed !== "object" || parsed === null ||
      typeof (parsed as OrderCursor).createdAtMillis !== "number" ||
      !Number.isSafeInteger((parsed as OrderCursor).createdAtMillis) ||
      (parsed as OrderCursor).createdAtMillis < 0 ||
      (parsed as OrderCursor).createdAtMillis > MAX_CURSOR_MILLIS ||
      typeof (parsed as OrderCursor).id !== "string" ||
      !(parsed as OrderCursor).id ||
      (parsed as OrderCursor).id.length > MAX_CURSOR_ID_LENGTH ||
      (parsed as OrderCursor).id.includes("/")
    ) throw new Error("bad cursor");
    const { createdAtMillis, id } = parsed as OrderCursor;
    return { createdAtMillis, id };
  } catch {
    throw new ApiError(400, "INVALID_CURSOR", "Invalid pagination cursor");
  }
}

const iso = (v: unknown): string => (v instanceof Timestamp ? v.toDate().toISOString() : new Date(0).toISOString());
const num = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) ? v : 0);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

function summary(id: string, d: DocumentData): OrderSummary {
  const items = Array.isArray(d.items) ? d.items : [];
  return {
    id,
    orderNumber: str(d.orderNumber),
    status: str(d.status),
    fulfillment: str(d.fulfillment),
    paymentMethod: str(d.paymentMethod),
    itemCount: items.reduce((n, line) => n + (typeof line?.qty === "number" ? line.qty : 0), 0),
    subtotalPiasters: num(d.subtotalPiasters),
    deliveryFeePiasters: num(d.deliveryFeePiasters),
    totalPiasters: num(d.totalPiasters),
    currency: str(d.currency) || "EGP",
    createdAt: iso(d.createdAt),
    updatedAt: iso(d.updatedAt),
  };
}

export async function listAccountOrders(
  identity: CustomerIdentity,
  limit: number,
  cursor: OrderCursor | null,
): Promise<{ orders: OrderSummary[]; nextCursor: string | null }> {
  let query = db()
    .collection("orders")
    .where("customerUid", "==", identity.uid)
    .orderBy("createdAt", "desc")
    .orderBy("__name__", "desc")
    .limit(limit + 1);
  if (cursor) query = query.startAfter(Timestamp.fromMillis(cursor.createdAtMillis), cursor.id);
  const snap = await query.get();
  const docs: QueryDocumentSnapshot[] = snap.docs;
  const page = docs.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor =
    docs.length > limit && last
      ? encodeOrderCursor({
          createdAtMillis: last.data().createdAt instanceof Timestamp ? last.data().createdAt.toMillis() : 0,
          id: last.id,
        })
      : null;
  return { orders: page.map((doc) => summary(doc.id, doc.data())), nextCursor };
}

export async function getAccountOrder(identity: CustomerIdentity, id: string): Promise<OrderDetail> {
  if (!id || id.includes("/")) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
  const snap = await db().collection("orders").doc(id).get();
  // Same 404 for missing and other-owner orders: ownership is never disclosed.
  if (!snap.exists || snap.data()?.customerUid !== identity.uid) {
    throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found");
  }
  const d = snap.data()!;
  const items: OrderLine[] = (Array.isArray(d.items) ? d.items : []).map((line: DocumentData) => ({
    productId: str(line.productId),
    ...(typeof line.variantId === "string" && line.variantId ? { variantId: line.variantId } : {}),
    sku: str(line.sku),
    nameAr: str(line.nameAr),
    nameEn: str(line.nameEn),
    ...(typeof line.sizeAr === "string" && line.sizeAr ? { sizeAr: line.sizeAr } : {}),
    ...(typeof line.sizeEn === "string" && line.sizeEn ? { sizeEn: line.sizeEn } : {}),
    ...(typeof line.fillingAr === "string" && line.fillingAr ? { fillingAr: line.fillingAr } : {}),
    ...(typeof line.fillingEn === "string" && line.fillingEn ? { fillingEn: line.fillingEn } : {}),
    unitPricePiasters: num(line.unitPricePiasters),
    qty: num(line.qty),
    lineTotalPiasters: num(line.lineTotalPiasters),
  }));
  const a = d.address;
  return {
    ...summary(snap.id, d),
    items,
    giftMessage: typeof d.giftMessage === "string" && d.giftMessage ? d.giftMessage : null,
    address:
      a && typeof a === "object"
        ? { city: str(a.city), area: str(a.area), street: str(a.street), notes: typeof a.notes === "string" ? a.notes : null }
        : null,
  };
}
