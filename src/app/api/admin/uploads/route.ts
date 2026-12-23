import { requireAdmin } from "@/lib/auth";
import { ApiError, badRequest, errorResponse } from "@/lib/errors";
import { adminStorage } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";

/**
 * Image storage interface. Default provider "none" keeps the project free of
 * billing: admins paste an imageUrl instead. Set IMAGE_STORAGE_PROVIDER=
 * firebase-storage (with FIREBASE_STORAGE_BUCKET) to issue signed upload URLs.
 */
export async function POST(req: Request) {
  try {
    await requireAdmin(req);
    const provider = process.env.IMAGE_STORAGE_PROVIDER ?? "none";
    if (provider === "none") {
      throw new ApiError(501, "IMAGE_STORAGE_NOT_CONFIGURED", "Image storage is not configured; paste an imageUrl instead");
    }
    if (provider !== "firebase-storage") throw badRequest(`Unknown IMAGE_STORAGE_PROVIDER: ${provider}`);
    const body = await req.json().catch(() => null) as { filename?: unknown; contentType?: unknown } | null;
    const filename = typeof body?.filename === "string" ? body.filename.replace(/[^a-zA-Z0-9._-]/g, "_") : "";
    const contentType = typeof body?.contentType === "string" ? body.contentType : "";
    if (!filename || !contentType.startsWith("image/")) throw badRequest("filename and image contentType are required");
    const bucket = adminStorage().bucket();
    const path = `products/${Date.now()}-${filename}`;
    const [uploadUrl] = await bucket.file(path).getSignedUrl({
      version: "v4", action: "write", expires: Date.now() + 15 * 60 * 1000, contentType,
    });
    return Response.json({ uploadUrl, publicUrl: `https://storage.googleapis.com/${bucket.name}/${path}`, path });
  } catch (err) { return errorResponse(err); }
}
