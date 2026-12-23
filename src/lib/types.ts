export type Fulfillment = "delivery" | "pickup";
export type OrderStatus = "pending" | "confirmed" | "preparing" | "out_for_delivery" | "delivered" | "cancelled";

export interface Category {
  id: string; slug: string; nameAr: string; nameEn: string;
  sortOrder: number; imageUrl: string | null; active: boolean;
}
export interface Product {
  id: string; sku: string; slug: string;
  nameAr: string; nameEn: string; descriptionAr: string; descriptionEn: string;
  categoryId: string; pricePiasters: number; compareAtPiasters: number | null;
  stock: number; imageUrl: string | null; imageUrls: string[]; tags: string[]; active: boolean;
}
export interface OrderItemInput { productId: string; qty: number }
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
}
export interface OrderLine {
  productId: string; sku: string; nameAr: string; nameEn: string;
  unitPricePiasters: number; qty: number; lineTotalPiasters: number;
}
