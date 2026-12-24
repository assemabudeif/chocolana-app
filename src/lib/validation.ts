import { ApiError, badRequest } from "./errors";
import type { CreateOrderInput, ProductVariant } from "./types";
import {
  DEFAULT_VARIANT_ID,
  MAX_GIFT_MESSAGE_LENGTH,
  MAX_VARIANTS_PER_PRODUCT,
  computeProductVariantMetrics,
} from "./variants";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PHONE_RE = /^[+0-9][0-9\s-]{7,19}$/;
const VARIANT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function str(v: unknown, field: string, max = 200): string {
  if (typeof v !== "string" || v.trim().length === 0 || v.length > max) throw badRequest(`Invalid ${field}`);
  return v.trim();
}
function optStr(v: unknown, field: string, max = 120): string {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string" || v.length > max) throw badRequest(`Invalid ${field}`);
  return v.trim();
}
export function sanitizeGiftMessage(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") throw badRequest("giftMessage must be a string");
  // Strip unsafe control characters, zero-width spaces, and bidi override marks while preserving normal whitespace/newlines.
  const cleaned = raw.replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B\u202A-\u202E\uFEFF]/g, "").trim();
  if (!cleaned) return undefined;
  if (cleaned.length > MAX_GIFT_MESSAGE_LENGTH) {
    throw badRequest(`giftMessage cannot exceed ${MAX_GIFT_MESSAGE_LENGTH} characters`);
  }
  return cleaned;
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
    if (productId.includes("/") || productId.includes(":")) throw badRequest("Invalid productId");
    let variantId: string | undefined;
    if (raw.variantId !== undefined && raw.variantId !== null) {
      const cleanedVariant = str(raw.variantId, "variantId", 64);
      if (!VARIANT_ID_RE.test(cleanedVariant)) throw badRequest("Invalid variantId");
      variantId = cleanedVariant;
    }
    const lineKey = `${productId}:${variantId ?? DEFAULT_VARIANT_ID}`;
    if (seen.has(lineKey)) throw badRequest("Duplicate item in items");
    seen.add(lineKey);
    const qty = raw.qty;
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 1) throw badRequest("qty must be a positive integer");
    if (qty > 10) throw new ApiError(400, "QUANTITY_LIMIT", "Maximum 10 units per product and 30 units per order");
    return { productId, ...(variantId ? { variantId } : {}), qty };
  });
  if (items.reduce((n, item) => n + item.qty, 0) > 30) throw new ApiError(400, "QUANTITY_LIMIT", "Maximum 30 units per order");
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
  const giftMessage = sanitizeGiftMessage(body.giftMessage);
  // Client-sent prices are ignored; expectedTotalPiasters is only an acknowledgement precondition.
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
    ...(giftMessage ? { giftMessage } : {}),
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

export function parseVariantsInput(rawList: unknown): ProductVariant[] {
  if (!Array.isArray(rawList) || rawList.length === 0 || rawList.length > MAX_VARIANTS_PER_PRODUCT) {
    throw badRequest(`variants must contain 1 to ${MAX_VARIANTS_PER_PRODUCT} items`);
  }
  const ids = new Set<string>();
  const skus = new Set<string>();
  return rawList.map((raw, index) => {
    if (!isRecord(raw)) throw badRequest(`Invalid variant at index ${index}`);
    const id = str(raw.id, "variant.id", 64);
    if (!VARIANT_ID_RE.test(id)) throw badRequest("Invalid variant id");
    if (ids.has(id)) throw badRequest("Duplicate variant id");
    ids.add(id);

    const sku = str(raw.sku, "variant.sku", 200);
    const skuKey = sku.toLowerCase();
    if (skus.has(skuKey)) throw badRequest("Duplicate variant sku");
    skus.add(skuKey);

    const sizeAr = str(raw.sizeAr, "variant.sizeAr", 120);
    const sizeEn = str(raw.sizeEn, "variant.sizeEn", 120);
    const fillingAr = optStr(raw.fillingAr, "variant.fillingAr", 120);
    const fillingEn = optStr(raw.fillingEn, "variant.fillingEn", 120);

    const pricePiasters = raw.pricePiasters;
    if (typeof pricePiasters !== "number" || !Number.isSafeInteger(pricePiasters) || pricePiasters < 0) {
      throw badRequest("variant.pricePiasters must be a non-negative integer");
    }
    let compareAtPiasters: number | null = null;
    if (raw.compareAtPiasters !== undefined && raw.compareAtPiasters !== null) {
      if (
        typeof raw.compareAtPiasters !== "number" ||
        !Number.isSafeInteger(raw.compareAtPiasters) ||
        raw.compareAtPiasters < 0
      ) {
        throw badRequest("variant.compareAtPiasters must be null or a non-negative integer");
      }
      compareAtPiasters = raw.compareAtPiasters;
    }
    const stock = raw.stock;
    if (typeof stock !== "number" || !Number.isSafeInteger(stock) || stock < 0) {
      throw badRequest("variant.stock must be a non-negative integer");
    }
    const active = raw.active === undefined ? true : raw.active;
    if (typeof active !== "boolean") throw badRequest("variant.active must be boolean");
    const sortOrder = raw.sortOrder === undefined ? index : raw.sortOrder;
    if (typeof sortOrder !== "number" || !Number.isInteger(sortOrder)) {
      throw badRequest("variant.sortOrder must be an integer");
    }

    return {
      id,
      sku,
      sizeAr,
      sizeEn,
      fillingAr,
      fillingEn,
      pricePiasters,
      compareAtPiasters,
      stock,
      active,
      sortOrder,
    };
  });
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
    } else if (!partial && f !== "descriptionAr" && f !== "descriptionEn") throw badRequest(`${f} is required`);
  }
  if (body.variants !== undefined) {
    const variants = parseVariantsInput(body.variants);
    const { priceFromPiasters, totalStock } = computeProductVariantMetrics(variants);
    out.variants = variants;
    out.priceFromPiasters = priceFromPiasters;
    out.pricePiasters = priceFromPiasters;
    out.stock = totalStock;
    const primary = variants.find((v) => v.active) ?? variants[0];
    if (out.compareAtPiasters === undefined) {
      out.compareAtPiasters = primary.compareAtPiasters ?? null;
    }
  }
  if (body.pricePiasters !== undefined) {
    if (typeof body.pricePiasters !== "number" || !Number.isSafeInteger(body.pricePiasters) || body.pricePiasters < 0) throw badRequest("pricePiasters must be a non-negative integer");
    if (out.pricePiasters === undefined) {
      out.pricePiasters = body.pricePiasters;
    }
  } else if (!partial && body.variants === undefined) throw badRequest("pricePiasters is required");
  if (body.compareAtPiasters !== undefined) {
    if (body.compareAtPiasters !== null && (typeof body.compareAtPiasters !== "number" || !Number.isSafeInteger(body.compareAtPiasters) || body.compareAtPiasters < 0)) throw badRequest("compareAtPiasters must be null or a non-negative integer");
    out.compareAtPiasters = body.compareAtPiasters;
  }
  if (body.stock !== undefined) {
    if (typeof body.stock !== "number" || !Number.isSafeInteger(body.stock) || body.stock < 0) throw badRequest("stock must be a non-negative integer");
    if (out.stock === undefined) {
      out.stock = body.stock;
    }
  } else if (!partial && body.variants === undefined) out.stock = 0;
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
    if (out.variants === undefined) {
      out.variants = [
        {
          id: DEFAULT_VARIANT_ID,
          sku: String(out.sku),
          sizeAr: "الحجم القياسي",
          sizeEn: "Standard",
          fillingAr: "",
          fillingEn: "",
          pricePiasters: Number(out.pricePiasters),
          compareAtPiasters: (out.compareAtPiasters as number | null) ?? null,
          stock: Number(out.stock ?? 0),
          active: out.active !== false,
          sortOrder: 0,
        },
      ];
      out.priceFromPiasters = Number(out.pricePiasters);
    }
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
  const normalizedItems = input.items
    .map((item) => ({
      productId: item.productId,
      ...(item.variantId && item.variantId !== DEFAULT_VARIANT_ID ? { variantId: item.variantId } : {}),
      qty: item.qty,
    }))
    .sort((a, b) =>
      `${a.productId}:${a.variantId ?? DEFAULT_VARIANT_ID}`.localeCompare(
        `${b.productId}:${b.variantId ?? DEFAULT_VARIANT_ID}`,
      ),
    );
  return JSON.stringify({
    expectedTotalPiasters: input.expectedTotalPiasters,
    items: normalizedItems,
    fulfillment: input.fulfillment,
    paymentMethod: input.paymentMethod,
    customer: input.customer,
    address: input.address ?? null,
    // Only present when used, so pre-R2 guest attempts keep their legacy hash.
    ...(input.addressId ? { addressId: input.addressId } : {}),
    ...(input.giftMessage ? { giftMessage: input.giftMessage } : {}),
    // Account orders are namespaced by UID: replaying a clientRequestId across
    // guest/account or account/account changes the hash and is rejected.
    // Guest orders keep the legacy payload so in-flight attempts still replay.
    ...(customerUid ? { customerUid } : {}),
  });
}
