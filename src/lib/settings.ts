import { db } from "./firebase-admin";

export interface StoreSettings {
  orderingOpen: boolean;
  deliveryFeePiasters: number | null;
  deliveryCityAr: string;
  deliveryCityEn: string;
  pickupEnabled: boolean;
  currency: "EGP";
}
export async function getStoreSettings(): Promise<StoreSettings> {
  const snap = await db().collection("settings").doc("store").get();
  const s = snap.data() ?? {};
  return {
    orderingOpen: s.orderingOpen !== false,
    deliveryFeePiasters: typeof s.deliveryFeePiasters === "number" ? s.deliveryFeePiasters : null,
    deliveryCityAr: typeof s.deliveryCityAr === "string" ? s.deliveryCityAr : "ملوي",
    deliveryCityEn: typeof s.deliveryCityEn === "string" ? s.deliveryCityEn : "Mallawi",
    pickupEnabled: s.pickupEnabled !== false,
    currency: "EGP",
  };
}
