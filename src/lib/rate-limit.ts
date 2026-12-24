import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { Timestamp } from "firebase-admin/firestore";
import { ApiError } from "./errors";
import { db } from "./firebase-admin";

export type RateLimitScope =
  | "adminLogin"
  | "accountLogin"
  | "adminApi"
  | "accountApi"
  | "otpRequest"
  | "otpVerify"
  | "couponValidate";

export interface RateLimitRule {
  max: number;
  windowMs: number;
  messageAr: string;
}

export const RATE_LIMIT_SCOPES: Record<RateLimitScope, RateLimitRule> = {
  adminLogin: {
    max: 5,
    windowMs: 15 * 60_000,
    messageAr: "تم تجاوز عدد محاولات تسجيل دخول الإدارة المسموح به. يرجى المحاولة بعد قليل.",
  },
  accountLogin: {
    max: 8,
    windowMs: 15 * 60_000,
    messageAr: "تم تجاوز عدد محاولات الدخول المسموح بها. يرجى الانتظار والمحاولة مجدداً.",
  },
  adminApi: {
    max: 120,
    windowMs: 60_000,
    messageAr: "تم إرسال طلبات كثيرة جداً في وقت قصير. يرجى الانتظار لحظة والمحاولة مجدداً.",
  },
  accountApi: {
    max: 90,
    windowMs: 60_000,
    messageAr: "تم إرسال طلبات كثيرة جداً لحسابك. يرجى الانتظار لحظة والمحاولة مجدداً.",
  },
  otpRequest: {
    max: 3,
    windowMs: 10 * 60_000,
    messageAr: "تم طلب رمز التحقق عدة مرات. يرجى الانتظار قبل طلب رمز جديد.",
  },
  otpVerify: {
    max: 5,
    windowMs: 10 * 60_000,
    messageAr: "تم تجاوز عدد محاولات إدخال رمز التحقق. يرجى المحاولة لاحقاً.",
  },
  couponValidate: {
    max: 10,
    windowMs: 10 * 60_000,
    messageAr: "تم تجاوز عدد محاولات تجربة كود الخصم. يرجى المحاولة لاحقاً.",
  },
};

export interface RateLimitEvaluation {
  allowed: boolean;
  windowStart: number;
  nextCount: number;
  remaining: number;
  retryAfterSeconds: number;
}

function digestKey(scope: RateLimitScope, subject: string): string {
  return createHash("sha256").update(`${scope}:${subject}`).digest("hex");
}

export function getTrustedClientIp(req: Request): string {
  const candidates =
    process.env.VERCEL === "1"
      ? [req.headers.get("x-vercel-forwarded-for")]
      : [req.headers.get("x-vercel-forwarded-for"), req.headers.get("x-forwarded-for"), req.headers.get("x-real-ip")];

  for (const raw of candidates) {
    const first = raw?.split(",")[0]?.trim();
    if (first && isIP(first)) return first;
  }
  return "local";
}

export function evaluateRateLimitWindow(
  data: { windowStart?: unknown; count?: unknown } | undefined | null,
  nowMs: number,
  max: number,
  windowMs: number,
): RateLimitEvaluation {
  const existingStart = typeof data?.windowStart === "number" ? data.windowStart : null;
  const activeWindow = existingStart !== null && nowMs >= existingStart && nowMs - existingStart < windowMs;
  const windowStart = activeWindow ? existingStart : nowMs;
  const currentCount = activeWindow && typeof data?.count === "number" && Number.isFinite(data.count)
    ? Math.max(0, Math.floor(data.count))
    : 0;

  if (currentCount >= max) {
    const retryAfterMs = Math.max(1_000, windowStart + windowMs - nowMs);
    return {
      allowed: false,
      windowStart,
      nextCount: currentCount,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
    };
  }

  const nextCount = currentCount + 1;
  return {
    allowed: true,
    windowStart,
    nextCount,
    remaining: Math.max(0, max - nextCount),
    retryAfterSeconds: 0,
  };
}

export async function enforceRateLimit(
  scope: RateLimitScope,
  req: Request,
  subjects: string[] = [],
): Promise<void> {
  const rule = RATE_LIMIT_SCOPES[scope];
  const ip = getTrustedClientIp(req);
  const normalizedSubjects = Array.from(
    new Set([
      `ip:${ip}`,
      ...subjects
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .map((s) => `sub:${s}`),
    ]),
  );

  const firestore = db();
  const refs = normalizedSubjects.map((subject) =>
    firestore.collection("rateLimits").doc(digestKey(scope, subject)),
  );

  const nowMs = Date.now();
  await firestore.runTransaction(async (tx) => {
    const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));
    const evaluations = snaps.map((snap) =>
      evaluateRateLimitWindow(snap.data(), nowMs, rule.max, rule.windowMs),
    );
    if (evaluations.some((ev) => !ev.allowed)) {
      throw new ApiError(429, "RATE_LIMITED", rule.messageAr);
    }
    evaluations.forEach((ev, idx) => {
      tx.set(refs[idx], {
        scope,
        windowStart: ev.windowStart,
        count: ev.nextCount,
        updatedAt: Timestamp.now(),
      });
    });
  });
}
