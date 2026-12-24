import type { Product, ProductVariant } from "./types";

export const DEFAULT_VARIANT_ID = "default";
export const MAX_VARIANTS_PER_PRODUCT = 20;
export const MAX_GIFT_MESSAGE_LENGTH = 300;
export const CART_KEY_SEPARATOR = ":";

const DEFAULT_SIZE_AR = "الحجم القياسي";
const DEFAULT_SIZE_EN = "Standard";

/**
 * Resolves explicit embedded product variants sorted by `sortOrder`, or synthesizes
 * a backwards-compatible implicit default variant for legacy single-price products.
 */
export function resolveProductVariants(
  product: Pick<
    Product,
    "sku" | "pricePiasters" | "compareAtPiasters" | "stock" | "active" | "variants"
  >,
): ProductVariant[] {
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    return [...product.variants].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id.localeCompare(b.id),
    );
  }
  return [
    {
      id: DEFAULT_VARIANT_ID,
      sku: product.sku,
      sizeAr: DEFAULT_SIZE_AR,
      sizeEn: DEFAULT_SIZE_EN,
      fillingAr: "",
      fillingEn: "",
      pricePiasters: product.pricePiasters,
      compareAtPiasters: product.compareAtPiasters ?? null,
      stock: product.stock,
      active: product.active !== false,
      sortOrder: 0,
    },
  ];
}

export function getActiveProductVariants(
  product: Pick<
    Product,
    "sku" | "pricePiasters" | "compareAtPiasters" | "stock" | "active" | "variants"
  >,
): ProductVariant[] {
  return resolveProductVariants(product).filter((v) => v.active !== false);
}

export function findProductVariant(
  product: Pick<
    Product,
    "sku" | "pricePiasters" | "compareAtPiasters" | "stock" | "active" | "variants"
  >,
  variantId?: string | null,
): ProductVariant | null {
  const targetId = variantId?.trim() || DEFAULT_VARIANT_ID;
  const variants = resolveProductVariants(product);
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    return variants.find((v) => v.id === targetId) ?? null;
  }
  return targetId === DEFAULT_VARIANT_ID ? variants[0] : null;
}

export function getDefaultDisplayVariant(
  product: Pick<
    Product,
    "sku" | "pricePiasters" | "compareAtPiasters" | "stock" | "active" | "variants"
  >,
): ProductVariant {
  const variants = resolveProductVariants(product);
  const active = variants.filter((v) => v.active !== false);
  const inStock = active.filter((v) => v.stock > 0);
  const pool = inStock.length ? inStock : active.length ? active : variants;
  return [...pool].sort(
    (a, b) => a.pricePiasters - b.pricePiasters || (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
  )[0];
}

export function computeProductVariantMetrics(
  variants: ProductVariant[],
  fallbackPrice = 0,
): { priceFromPiasters: number; totalStock: number } {
  const active = variants.filter((v) => v.active !== false);
  const pricePool = active.length ? active : variants;
  const priceFromPiasters = pricePool.length
    ? Math.min(...pricePool.map((v) => v.pricePiasters))
    : fallbackPrice;
  const totalStock = active.reduce((sum, v) => sum + Math.max(0, v.stock), 0);
  return { priceFromPiasters, totalStock };
}

/**
 * Migrates a legacy single-price product document in-place without deleting any existing field.
 */
export function buildMigratedProductPatch(
  product: Pick<
    Product,
    "sku" | "pricePiasters" | "compareAtPiasters" | "stock" | "active" | "variants" | "priceFromPiasters"
  >,
): { variants: ProductVariant[]; priceFromPiasters: number; stock: number } | null {
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    return null;
  }
  const variants = resolveProductVariants(product);
  const { priceFromPiasters, totalStock } = computeProductVariantMetrics(variants, product.pricePiasters);
  return { variants, priceFromPiasters, stock: totalStock };
}

export function getDisplayPricePiasters(
  product: Pick<Product, "pricePiasters" | "priceFromPiasters" | "variants" | "sku" | "compareAtPiasters" | "stock" | "active">,
): number {
  if (typeof product.priceFromPiasters === "number" && Number.isSafeInteger(product.priceFromPiasters)) {
    return product.priceFromPiasters;
  }
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    return computeProductVariantMetrics(product.variants, product.pricePiasters).priceFromPiasters;
  }
  return product.pricePiasters;
}

export function makeCartKey(productId: string, variantId?: string | null): string {
  return `${productId}${CART_KEY_SEPARATOR}${variantId?.trim() || DEFAULT_VARIANT_ID}`;
}

export function parseCartKey(rawKey: string): { productId: string; variantId: string } {
  const idx = rawKey.indexOf(CART_KEY_SEPARATOR);
  if (idx === -1) {
    return { productId: rawKey, variantId: DEFAULT_VARIANT_ID };
  }
  return {
    productId: rawKey.slice(0, idx),
    variantId: rawKey.slice(idx + 1).trim() || DEFAULT_VARIANT_ID,
  };
}

export function formatVariantLabel(
  lang: "ar" | "en",
  variant: { sizeAr?: string; sizeEn?: string; fillingAr?: string; fillingEn?: string; id?: string },
): string {
  const size = (lang === "ar" ? variant.sizeAr || variant.sizeEn : variant.sizeEn || variant.sizeAr)?.trim() || "";
  const filling = (lang === "ar" ? variant.fillingAr || variant.fillingEn : variant.fillingEn || variant.fillingAr)?.trim() || "";
  if (size && filling) return `${size} · ${filling}`;
  return size || filling;
}
