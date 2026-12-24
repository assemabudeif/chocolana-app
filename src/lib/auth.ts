import { ApiError } from "./errors";
import { adminAuth, db } from "./firebase-admin";
import { enforceRateLimit } from "./rate-limit";

export async function requireAdmin(req: Request): Promise<{ uid: string; email?: string }> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    await enforceRateLimit("adminAnon", req);
    throw new ApiError(401, "UNAUTHORIZED", "Missing Bearer token");
  }
  let decoded;
  try {
    decoded = await adminAuth().verifyIdToken(token);
  } catch {
    await enforceRateLimit("adminAnon", req);
    throw new ApiError(401, "UNAUTHORIZED", "Invalid or expired token");
  }
  await enforceRateLimit("adminApi", req, [`uid:${decoded.uid}`], { subjectOnly: true });
  const adminDoc = await db().collection("admins").doc(decoded.uid).get();
  if (!adminDoc.exists || adminDoc.data()?.active !== true) {
    throw new ApiError(403, "FORBIDDEN", "Not an active admin");
  }
  return { uid: decoded.uid, email: decoded.email };
}
