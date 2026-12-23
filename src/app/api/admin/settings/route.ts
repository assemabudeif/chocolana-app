import { requireAdmin } from "@/lib/auth";
import { badRequest, errorResponse } from "@/lib/errors";
import { db } from "@/lib/firebase-admin";
import { getStoreSettings } from "@/lib/settings";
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
          (typeof body.deliveryFeePiasters !== "number" || !Number.isInteger(body.deliveryFeePiasters) || body.deliveryFeePiasters < 0)) {
        throw badRequest("deliveryFeePiasters must be null or a non-negative integer");
      }
      patch.deliveryFeePiasters = body.deliveryFeePiasters;
    }
    for (const f of ["orderingOpen", "pickupEnabled"] as const) {
      if (body[f] !== undefined) {
        if (typeof body[f] !== "boolean") throw badRequest(`${f} must be boolean`);
        patch[f] = body[f];
      }
    }
    for (const f of ["deliveryCityAr", "deliveryCityEn"] as const) {
      if (body[f] !== undefined) {
        if (typeof body[f] !== "string" || !body[f].trim()) throw badRequest(`${f} must be a non-empty string`);
        patch[f] = (body[f] as string).trim();
      }
    }
    await db().collection("settings").doc("store").set(patch, { merge: true });
    return Response.json({ settings: await getStoreSettings() });
  } catch (err) { return errorResponse(err); }
}
