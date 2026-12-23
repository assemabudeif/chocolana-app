import { requireAdmin } from "@/lib/auth";
import { errorResponse } from "@/lib/errors";
import { db } from "@/lib/firebase-admin";
import { serialize } from "@/lib/serialize";
import { parseProductInput } from "@/lib/validation";
import { Timestamp } from "firebase-admin/firestore";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const snap = await db().collection("products").get();
    return Response.json({ products: snap.docs.map((d) => serialize(d.id, d.data())) });
  } catch (err) { return errorResponse(err); }
}
export async function POST(req: Request) {
  try {
    await requireAdmin(req);
    const data = parseProductInput(await req.json().catch(() => null), false);
    const now = Timestamp.now();
    const ref = await db().collection("products").add({ ...data, createdAt: now, updatedAt: now });
    const doc = await ref.get();
    return Response.json({ product: serialize(doc.id, doc.data()) }, { status: 201 });
  } catch (err) { return errorResponse(err); }
}
