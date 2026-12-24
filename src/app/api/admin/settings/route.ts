import { requireAdmin } from "@/lib/auth";
import { badRequest, errorResponse } from "@/lib/errors";
import { db } from "@/lib/firebase-admin";
import { getStoreSettings, parseWhatsappPhoneInput } from "@/lib/settings";
import { DELIVERY_CITY_AR, DELIVERY_CITY_EN } from "@/lib/validation";
import { Timestamp } from "firebase-admin/firestore";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return Response.json({ settings: await getStoreSettings() });
  } catch (err) { return errorResponse(err); }
}
export async function PATCH(req: Request) {
  try {
    await requireAdmin(req);
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) throw badRequest("Body must be an object");
    const patch: Record<string, unknown> = { updatedAt: Timestamp.now() };
    if (body.deliveryFeePiasters !== undefined) {
      if (body.deliveryFeePiasters !== null &&
          (typeof body.deliveryFeePiasters !== "number" || !Number.isSafeInteger(body.deliveryFeePiasters) || body.deliveryFeePiasters < 0)) {
        throw badRequest("deliveryFeePiasters must be null or a non-negative integer");
      }
      patch.deliveryFeePiasters = body.deliveryFeePiasters;
    }
    if (body.whatsappPhone !== undefined) {
      patch.whatsappPhone = parseWhatsappPhoneInput(body.whatsappPhone);
    }
    for (const f of ["orderingOpen", "pickupEnabled", "demoMode"] as const) {
      if (body[f] !== undefined) {
        if (typeof body[f] !== "boolean") throw badRequest(`${f} must be boolean`);
        patch[f] = body[f];
      }
    }
    // The delivery area is fixed; accept unchanged fields from existing clients only.
    if ((body.deliveryCityAr !== undefined && body.deliveryCityAr !== DELIVERY_CITY_AR) ||
        (body.deliveryCityEn !== undefined && body.deliveryCityEn !== DELIVERY_CITY_EN)) {
      throw badRequest("Delivery city is fixed to Mallawi");
    }
    await db().collection("settings").doc("store").set(patch, { merge: true });
    return Response.json({ settings: await getStoreSettings() });
  } catch (err) { return errorResponse(err); }
}
