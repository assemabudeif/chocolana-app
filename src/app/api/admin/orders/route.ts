import { requireAdmin } from "@/lib/auth";
import { errorResponse } from "@/lib/errors";
import { db } from "@/lib/firebase-admin";
import { serialize } from "@/lib/serialize";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const status = new URL(req.url).searchParams.get("status");
    let query = db().collection("orders").orderBy("createdAt", "desc").limit(200);
    if (status) query = db().collection("orders").where("status", "==", status).orderBy("createdAt", "desc").limit(200);
    const snap = await query.get();
    const visible = snap.docs.filter((d) => d.data()?.archived !== true);
    return Response.json({ orders: visible.map((d) => serialize(d.id, d.data())) });
  } catch (err) { return errorResponse(err); }
}
