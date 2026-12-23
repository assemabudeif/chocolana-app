import { describe, expect, it } from "vitest";
import { canTransition, canonicalOrderPayload, computeTotals, isDeliveryCity, parseCreateOrder, parseProductInput } from "@/lib/validation";

const valid = {
  clientRequestId: "123e4567-e89b-12d3-a456-426614174000",
  receiptToken: "123e4567-e89b-42d3-a456-426614174001",
  expectedTotalPiasters: 30000,
  items: [{ productId: "p1", qty: 2 }],
  fulfillment: "delivery",
  paymentMethod: "cod",
  customer: { name: "Test", phone: "01000000000" },
  address: { city: "Mallawi", area: "Center", street: "Main St" },
  totalPiasters: 1, // client-sent total must be ignored
};

describe("parseCreateOrder", () => {
  it("accepts a valid guest order and ignores client totals", () => {
    const input = parseCreateOrder(valid);
    expect(input.items).toEqual([{ productId: "p1", qty: 2 }]);
    expect(input).not.toHaveProperty("totalPiasters");
  });
  it("requires a strong receipt token and acknowledged total",()=>{
    expect(()=>parseCreateOrder({...valid,receiptToken:"bad"})).toThrow();
    expect(()=>parseCreateOrder({...valid,expectedTotalPiasters:undefined})).toThrow();
    expect(()=>parseCreateOrder({...valid,items:[{productId:"p1",qty:11}]})).toThrow();
    expect(()=>parseCreateOrder({...valid,items:Array.from({length:4},(_,i)=>({productId:"p"+i,qty:10}))})).toThrow();
  });
  it("rejects non-UUID clientRequestId", () => {
    expect(() => parseCreateOrder({ ...valid, clientRequestId: "abc" })).toThrow();
  });
  it("rejects duplicate products and bad qty", () => {
    expect(() => parseCreateOrder({ ...valid, items: [{ productId: "p1", qty: 1 }, { productId: "p1", qty: 1 }] })).toThrow();
    expect(() => parseCreateOrder({ ...valid, items: [{ productId: "p1", qty: 0 }] })).toThrow();
    expect(() => parseCreateOrder({ ...valid, items: [{ productId: "p1", qty: 1.5 }] })).toThrow();
  });
  it("requires address for delivery, not for pickup", () => {
    const noAddress = { ...valid, address: undefined };
    expect(() => parseCreateOrder(noAddress)).toThrow();
    expect(parseCreateOrder({ ...noAddress, fulfillment: "pickup" }).fulfillment).toBe("pickup");
  });
  it("rejects non-COD payment", () => {
    expect(() => parseCreateOrder({ ...valid, paymentMethod: "card" })).toThrow();
  });
});

describe("computeTotals", () => {
  it("sums integer piasters plus delivery fee", () => {
    expect(computeTotals([{ unitPricePiasters: 15000, qty: 2 }, { unitPricePiasters: 500, qty: 3 }], 3000))
      .toEqual({ subtotalPiasters: 31500, deliveryFeePiasters: 3000, totalPiasters: 34500 });
  });
});

describe("canTransition", () => {
  it("allows the happy path and cancellation before dispatch", () => {
    expect(canTransition("pending", "confirmed")).toBe(true);
    expect(canTransition("preparing", "cancelled")).toBe(true);
    expect(canTransition("out_for_delivery", "delivered")).toBe(true);
  });
  it("allows pickup completion directly, not out-for-delivery",()=>{expect(canTransition("preparing","delivered","pickup")).toBe(true);expect(canTransition("preparing","out_for_delivery","pickup")).toBe(false);});
  it("blocks skipping and terminal transitions", () => {
    expect(canTransition("pending", "delivered")).toBe(false);
    expect(canTransition("delivered", "cancelled")).toBe(false);
    expect(canTransition("cancelled", "pending")).toBe(false);
  });
});

describe("parseProductInput", () => {
  it("allows clearing optional localized descriptions", () => {
    expect(parseProductInput({ descriptionAr: "", descriptionEn: "   " }, true)).toEqual({ descriptionAr: "", descriptionEn: "" });
  });
  it("requires integer piasters price", () => {
    expect(() => parseProductInput({ sku: "S", slug: "s", nameAr: "a", nameEn: "b", categoryId: "c", pricePiasters: 10.5 }, false)).toThrow();
    const p = parseProductInput({ sku: "S", slug: "s", nameAr: "a", nameEn: "b", categoryId: "c", pricePiasters: 1000 }, false);
    expect(p.stock).toBe(0);
    expect(p.active).toBe(true);
  });
});

describe("isDeliveryCity", () => {
  it("accepts Mallawi in Arabic and English only", () => {
    expect(isDeliveryCity("ملوي")).toBe(true);
    expect(isDeliveryCity(" Mallawi ")).toBe(true);
    expect(isDeliveryCity("المنيا")).toBe(false);
    expect(isDeliveryCity("Cairo")).toBe(false);
  });
});
describe("canonicalOrderPayload", () => {
  it("is stable regardless of item order and changes with payload", () => {
    const a = parseCreateOrder({ ...valid, items: [{ productId: "p1", qty: 1 }, { productId: "p2", qty: 2 }] });
    const b = parseCreateOrder({ ...valid, items: [{ productId: "p2", qty: 2 }, { productId: "p1", qty: 1 }] });
    const c = parseCreateOrder({ ...valid, items: [{ productId: "p1", qty: 9 }] });
    expect(canonicalOrderPayload(a)).toBe(canonicalOrderPayload(b));
    expect(canonicalOrderPayload(a)).not.toBe(canonicalOrderPayload(c));
  });
});
