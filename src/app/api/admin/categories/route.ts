import { requireAdmin } from "@/lib/auth";
import { errorResponse } from "@/lib/errors";
import { db } from "@/lib/firebase-admin";
import { serialize } from "@/lib/serialize";
import { parseCategoryInput } from "@/lib/validation";
import { Timestamp } from "firebase-admin/firestore";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const snap = await db().collection("categories").orderBy("sortOrder").get();
    return Response.json({ categories: snap.docs.map((d) => serialize(d.id, d.data())) });
  } catch (err) { return errorResponse(err); }
}
export async function POST(req: Request) {
  try {
    await requireAdmin(req);
    const data = parseCategoryInput(await req.json().catch(() => null), false);
    const now = Timestamp.now();
    const ref = await db().collection("categories").add({ ...data, createdAt: now, updatedAt: now });
    const doc = await ref.get();
    return Response.json({ category: serialize(doc.id, doc.data()) }, { status: 201 });
  } catch (err) { return errorResponse(err); }
}
