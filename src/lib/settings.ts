import { badRequest } from "./errors";
import { db } from "./firebase-admin";
import { DELIVERY_CITY_AR, DELIVERY_CITY_EN } from "./validation";

export interface StoreSettings {
  orderingOpen: boolean;
  deliveryFeePiasters: number | null;
  deliveryCityAr: string;
  deliveryCityEn: string;
  pickupEnabled: boolean;
  whatsappPhone: string | null;
  demoMode: boolean;
  currency: "EGP";
}

export function isWhatsappPlaceholderEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.VERCEL_ENV === "production") return false;
  const raw = env.NEXT_PUBLIC_WHATSAPP_PLACEHOLDER ?? env.WHATSAPP_PLACEHOLDER;
  if (raw === undefined) return false;
  return ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
}

export function normalizeWhatsappPhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\+?[0-9\s()-]{7,24}$/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^01[0125][0-9]{8}$/.test(digits)) {
    digits = `2${digits}`;
  }
  if (!/^[1-9][0-9]{9,14}$/.test(digits)) return null;
  return digits;
}

export function parseWhatsappPhoneInput(raw: unknown): string | null {
  if (raw === null) return null;
  if (typeof raw !== "string") {
    throw badRequest("whatsappPhone must be null or a valid phone string");
  }
  if (!raw.trim()) return null;
  const normalized = normalizeWhatsappPhone(raw);
  if (!normalized) {
    throw badRequest("Invalid whatsappPhone number");
  }
  return normalized;
}

export async function getStoreSettings(): Promise<StoreSettings> {
  const snap = await db().collection("settings").doc("store").get();
  const s = snap.data() ?? {};
  const envPhone = normalizeWhatsappPhone(process.env.CHOCOLANA_WHATSAPP_PHONE);
  return {
    orderingOpen: s.orderingOpen === true,
    deliveryFeePiasters: typeof s.deliveryFeePiasters === "number" ? s.deliveryFeePiasters : null,
    deliveryCityAr: DELIVERY_CITY_AR,
    deliveryCityEn: DELIVERY_CITY_EN,
    pickupEnabled: s.pickupEnabled !== false,
    whatsappPhone: envPhone ?? normalizeWhatsappPhone(s.whatsappPhone),
    demoMode: s.demoMode !== false,
    currency: "EGP",
  };
}
