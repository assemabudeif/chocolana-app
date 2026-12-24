export type Fulfillment = "delivery" | "pickup";
export type OrderStatus = "pending" | "confirmed" | "preparing" | "out_for_delivery" | "delivered" | "cancelled";

export interface Category {
  id: string; slug: string; nameAr: string; nameEn: string;
  sortOrder: number; imageUrl: string | null; active: boolean;
}

export interface ProductVariant {
  id: string;
  sku: string;
  sizeAr: string;
  sizeEn: string;
  fillingAr: string;
  fillingEn: string;
  pricePiasters: number;
  compareAtPiasters: number | null;
  stock: number;
  active: boolean;
  sortOrder: number;
}

export interface Product {
  id: string; sku: string; slug: string;
  nameAr: string; nameEn: string; descriptionAr: string; descriptionEn: string;
  categoryId: string; pricePiasters: number; priceFromPiasters?: number; compareAtPiasters: number | null;
  stock: number; variants?: ProductVariant[]; imageUrl: string | null; imageUrls: string[]; tags: string[]; active: boolean;
}

export interface OrderItemInput { productId: string; variantId?: string; qty: number }

export interface CreateOrderInput {
  clientRequestId: string;
  receiptToken: string;
  expectedTotalPiasters: number;
  items: OrderItemInput[];
  fulfillment: Fulfillment;
  paymentMethod: "cod";
  customer: { name: string; phone: string };
  address?: { city: string; area: string; street: string; notes?: string };
  addressId?: string;
  giftMessage?: string;
}

export interface OrderLine {
  productId: string; variantId?: string; sku: string; nameAr: string; nameEn: string;
  sizeAr?: string; sizeEn?: string; fillingAr?: string; fillingEn?: string;
  unitPricePiasters: number; qty: number; lineTotalPiasters: number;
}
