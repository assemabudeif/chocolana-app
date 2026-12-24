import { badRequest, errorResponse } from "@/lib/errors";
import { enforceRateLimit, type RateLimitScope } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

// Advisory pre-check endpoint for active browser Firebase Auth forms (admin/customer sign-in).
// Disabled feature scopes (OTP/coupons) are excluded until those features exist, and
// a non-empty identifier is required so shared NAT/IP buckets cannot be exhausted anonymously.
const PUBLIC_PRECHECK_SCOPES: Record<string, RateLimitScope> = {
  admin_login: "adminLogin",
  adminLogin: "adminLogin",
  account_login: "accountLogin",
  accountLogin: "accountLogin",
};

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || Array.isArray(body) || typeof body !== "object" || typeof body.scope !== "string") {
      throw badRequest("Invalid rate-limit scope");
    }
    if (!Object.hasOwn(PUBLIC_PRECHECK_SCOPES, body.scope)) {
      throw badRequest("Unsupported rate-limit scope");
    }
    if (typeof body.identifier !== "string" || !body.identifier.trim()) {
      throw badRequest("identifier is required");
    }
    const scope = PUBLIC_PRECHECK_SCOPES[body.scope];
    const identifier = [body.identifier.trim().slice(0, 120)];
    await enforceRateLimit(scope, req, identifier);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
