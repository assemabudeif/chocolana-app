export type ClientRateLimitScope = "admin_login" | "account_login" | "otp_request" | "otp_verify" | "coupon";

export type RateLimitPrecheckResult =
  | { ok: true }
  | { ok: false; status: number; message: string };

/**
 * Advisory client pre-check before Firebase Web SDK sign-in/reset/register calls.
 * Note: Because browser clients communicate directly with Firebase Auth Identity Toolkit,
 * this pre-check is advisory UX rate limiting only. Authoritative enforcement runs on
 * server routes (`requireAdmin`, `requireCustomer`, OTP, and coupon endpoints);
 * Firebase App Check / Identity Platform blocking functions can harden client auth later.
 */
export async function precheckAuthRateLimit(
  scope: ClientRateLimitScope,
  identifier?: string,
): Promise<RateLimitPrecheckResult> {
  try {
    const res = await fetch("/api/auth/rate-limit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope, ...(identifier ? { identifier } : {}) }),
      cache: "no-store",
    });
    if (res.status === 429) {
      const payload = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      return {
        ok: false,
        status: 429,
        message:
          payload?.error?.message ||
          "تم تجاوز عدد المحاولات المسموح بها. يرجى الانتظار والمحاولة لاحقاً.",
      };
    }
    return { ok: true };
  } catch {
    return { ok: true };
  }
}
