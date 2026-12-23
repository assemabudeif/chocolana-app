import { db } from "./firebase-admin";
import { DELIVERY_CITY_AR, DELIVERY_CITY_EN } from "./validation";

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
    deliveryCityAr: DELIVERY_CITY_AR,
    deliveryCityEn: DELIVERY_CITY_EN,
    pickupEnabled: s.pickupEnabled !== false,
    currency: "EGP",
  };
}
