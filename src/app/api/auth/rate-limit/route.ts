import { badRequest, errorResponse } from "@/lib/errors";
import { enforceRateLimit, type RateLimitScope } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

// Advisory pre-check endpoint for browser Firebase Auth forms (sign-in/register/reset).
// Authoritative protection is enforced server-side in requireAdmin, requireCustomer,
// and server OTP/coupon handlers.
const PUBLIC_PRECHECK_SCOPES: Record<string, RateLimitScope> = {
  admin_login: "adminLogin",
  adminLogin: "adminLogin",
  account_login: "accountLogin",
  accountLogin: "accountLogin",
  otp_request: "otpRequest",
  otpRequest: "otpRequest",
  otp_verify: "otpVerify",
  otpVerify: "otpVerify",
  coupon: "couponValidate",
  couponValidate: "couponValidate",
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
    const scope = PUBLIC_PRECHECK_SCOPES[body.scope];
    const identifier =
      typeof body.identifier === "string" && body.identifier.trim()
        ? [body.identifier.trim().slice(0, 120)]
        : [];
    await enforceRateLimit(scope, req, identifier);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
