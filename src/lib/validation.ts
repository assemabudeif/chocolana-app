import { ApiError, badRequest } from "./errors";
import type { CreateOrderInput } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PHONE_RE = /^[+0-9][0-9\s-]{7,19}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function str(v: unknown, field: string, max = 200): string {
  if (typeof v !== "string" || v.trim().length === 0 || v.length > max) throw badRequest(`Invalid ${field}`);
  return v.trim();
}
export function parseReceiptAccess(body: unknown) {
  if (!isRecord(body) || typeof body.clientRequestId !== "string" || !UUID_RE.test(body.clientRequestId) || typeof body.receiptToken !== "string" || !UUID_V4_RE.test(body.receiptToken)) throw badRequest("Invalid receipt access");
  return { clientRequestId: body.clientRequestId, receiptToken: body.receiptToken };
}
export function parseCreateOrder(body: unknown): CreateOrderInput {
  if (!isRecord(body)) throw badRequest("Body must be an object");
  const clientRequestId = str(body.clientRequestId, "clientRequestId", 64);
  if (!UUID_RE.test(clientRequestId)) throw badRequest("clientRequestId must be a UUID");
  const receiptToken = str(body.receiptToken, "receiptToken", 36);
  if (!UUID_V4_RE.test(receiptToken)) throw badRequest("receiptToken must be a random v4 UUID");
  const expectedTotalPiasters = body.expectedTotalPiasters;
  if (typeof expectedTotalPiasters !== "number" || !Number.isSafeInteger(expectedTotalPiasters) || expectedTotalPiasters < 0) throw badRequest("expectedTotalPiasters must be a non-negative integer");
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 50) throw badRequest("items must be a non-empty array");
  const seen = new Set<string>();
  const items = body.items.map((raw) => {
    if (!isRecord(raw)) throw badRequest("Invalid item");
    const productId = str(raw.productId, "productId", 128);
    if(productId.includes("/")) throw badRequest("Invalid productId");
    if (seen.has(productId)) throw badRequest("Duplicate productId in items");
    seen.add(productId);
    const qty = raw.qty;
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 1) throw badRequest("qty must be a positive integer");
    if (qty > 10) throw new ApiError(400, "QUANTITY_LIMIT", "Maximum 10 units per product and 30 units per order");
    return { productId, qty };
  });
  if (items.reduce((n,item)=>n+item.qty,0)>30) throw new ApiError(400,"QUANTITY_LIMIT","Maximum 30 units per order");
  if (body.fulfillment !== "delivery" && body.fulfillment !== "pickup") throw badRequest("fulfillment must be delivery or pickup");
  if (body.paymentMethod !== "cod") throw badRequest("paymentMethod must be cod");
  if (!isRecord(body.customer)) throw badRequest("customer is required");
  const customer = { name: str(body.customer.name, "customer.name", 120), phone: str(body.customer.phone, "customer.phone", 24) };
  if (!PHONE_RE.test(customer.phone)) throw badRequest("Invalid customer.phone");
  let address: CreateOrderInput["address"];
  let addressId: string | undefined;
  if (body.addressId !== undefined) {
    addressId = str(body.addressId, "addressId", 128);
    if (addressId.includes("/")) throw badRequest("Invalid addressId");
    if (body.address !== undefined) throw badRequest("address and addressId are mutually exclusive");
    if (body.fulfillment !== "delivery") throw badRequest("addressId is only valid for delivery");
  }
  if (body.fulfillment === "delivery" && !addressId) {
    if (!isRecord(body.address)) throw badRequest("address is required for delivery");
    address = {
      city: str(body.address.city, "address.city", 120),
      area: str(body.address.area, "address.area", 120),
      street: str(body.address.street, "address.street", 300),
      ...(typeof body.address.notes === "string" && body.address.notes.trim() ? { notes: body.address.notes.trim().slice(0, 500) } : {}),
    };
  }
  // Client-sent prices and test flags are ignored; expectedTotalPiasters is only an acknowledgement precondition.
  return {
    clientRequestId,
    receiptToken,
    expectedTotalPiasters,
    items,
    fulfillment: body.fulfillment,
    paymentMethod: "cod",
    customer,
    ...(address ? { address } : {}),
    ...(addressId ? { addressId } : {}),
  };
}

export function computeTotals(lines: { unitPricePiasters: number; qty: number }[], deliveryFeePiasters: number) {
  const subtotalPiasters = lines.reduce((sum, l) => sum + l.unitPricePiasters * l.qty, 0);
  return { subtotalPiasters, deliveryFeePiasters, totalPiasters: subtotalPiasters + deliveryFeePiasters };
}

const TRANSITIONS: Record<string, string[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["preparing", "cancelled"],
  preparing: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered"],
  delivered: [],
  cancelled: [],
};
export function canTransition(from: string, to: string, fulfillment = "delivery"): boolean {
  if (fulfillment === "pickup" && from === "preparing") return ["delivered", "cancelled"].includes(to);
  return (TRANSITIONS[from] ?? []).includes(to);
}

export function parseProductInput(body: unknown, partial: boolean): Record<string, unknown> {
  if (!isRecord(body)) throw badRequest("Body must be an object");
  const out: Record<string, unknown> = {};
  const textFields = ["sku", "slug", "nameAr", "nameEn", "descriptionAr", "descriptionEn", "categoryId"] as const;
  for (const f of textFields) {
    if (body[f] !== undefined) {
      if (f.startsWith("description")) {
        if (typeof body[f] !== "string" || body[f].length > 2000) throw badRequest(`Invalid ${f}`);
        out[f] = body[f].trim();
      } else out[f] = str(body[f], f, 200);
    }
    else if (!partial && f !== "descriptionAr" && f !== "descriptionEn") throw badRequest(`${f} is required`);
  }
  if (body.pricePiasters !== undefined) {
    if (typeof body.pricePiasters !== "number" || !Number.isSafeInteger(body.pricePiasters) || body.pricePiasters < 0) throw badRequest("pricePiasters must be a non-negative integer");
    out.pricePiasters = body.pricePiasters;
  } else if (!partial) throw badRequest("pricePiasters is required");
  if (body.compareAtPiasters !== undefined) {
    if (body.compareAtPiasters !== null && (typeof body.compareAtPiasters !== "number" || !Number.isSafeInteger(body.compareAtPiasters) || body.compareAtPiasters < 0)) throw badRequest("compareAtPiasters must be null or a non-negative integer");
    out.compareAtPiasters = body.compareAtPiasters;
  }
  if (body.stock !== undefined) {
    if (typeof body.stock !== "number" || !Number.isSafeInteger(body.stock) || body.stock < 0) throw badRequest("stock must be a non-negative integer");
    out.stock = body.stock;
  } else if (!partial) out.stock = 0;
  if (body.imageUrls !== undefined) {
    if (!Array.isArray(body.imageUrls) || body.imageUrls.some((u) => typeof u !== "string" || u.length > 2000)) throw badRequest("imageUrls must be an array of strings");
    out.imageUrls = body.imageUrls;
    out.imageUrl = body.imageUrls[0] ?? null;
  } else if (!partial) { out.imageUrls = []; out.imageUrl = null; }
  if (body.tags !== undefined) {
    if (!Array.isArray(body.tags) || body.tags.some((t) => typeof t !== "string")) throw badRequest("tags must be an array of strings");
    out.tags = body.tags;
  } else if (!partial) out.tags = [];
  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") throw badRequest("active must be boolean");
    out.active = body.active;
  } else if (!partial) out.active = true;
  if (!partial) {
    out.descriptionAr = out.descriptionAr ?? "";
    out.descriptionEn = out.descriptionEn ?? "";
    out.compareAtPiasters = out.compareAtPiasters ?? null;
  }
  return out;
}

export function parseCategoryInput(body: unknown, partial: boolean): Record<string, unknown> {
  if (!isRecord(body)) throw badRequest("Body must be an object");
  const out: Record<string, unknown> = {};
  for (const f of ["slug", "nameAr", "nameEn"] as const) {
    if (body[f] !== undefined) out[f] = str(body[f], f, 200);
    else if (!partial) throw badRequest(`${f} is required`);
  }
  if (body.sortOrder !== undefined) {
    if (typeof body.sortOrder !== "number" || !Number.isInteger(body.sortOrder)) throw badRequest("sortOrder must be an integer");
    out.sortOrder = body.sortOrder;
  } else if (!partial) out.sortOrder = 0;
  if (body.imageUrl !== undefined) {
    if (body.imageUrl !== null && typeof body.imageUrl !== "string") throw badRequest("imageUrl must be a string or null");
    out.imageUrl = body.imageUrl;
  } else if (!partial) out.imageUrl = null;
  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") throw badRequest("active must be boolean");
    out.active = body.active;
  } else if (!partial) out.active = true;
  return out;
}

export const DELIVERY_CITY_AR = "ملوي";
export const DELIVERY_CITY_EN = "Mallawi";
const DELIVERY_CITY_ALIASES = ["ملوي", "الملوي", "mallawi", "mallawy"];
export function isDeliveryCity(city: string): boolean {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  return DELIVERY_CITY_ALIASES.map(norm).includes(norm(city));
}
export function canonicalOrderPayload(input: CreateOrderInput, customerUid?: string | null): string {
  return JSON.stringify({
    expectedTotalPiasters: input.expectedTotalPiasters,
    items: [...input.items].sort((a, b) => a.productId.localeCompare(b.productId)),
    fulfillment: input.fulfillment,
    paymentMethod: input.paymentMethod,
    customer: input.customer,
    address: input.address ?? null,
    // Only present when used, so pre-R2 guest attempts keep their legacy hash.
    ...(input.addressId ? { addressId: input.addressId } : {}),
    // Account orders are namespaced by UID: replaying a clientRequestId across
    // guest/account or account/account changes the hash and is rejected.
    // Guest orders keep the legacy payload so in-flight attempts still replay.
    ...(customerUid ? { customerUid } : {}),
  });
}
