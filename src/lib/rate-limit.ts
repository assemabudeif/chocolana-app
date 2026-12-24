import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { ApiError } from "./errors";
import { db } from "./firebase-admin";

export type RateLimitScope =
  | "adminLogin"
  | "accountLogin"
  | "adminApi"
  | "adminAnon"
  | "accountApi"
  | "accountAnon";

export interface RateLimitRule {
  max: number;
  identifierMax?: number;
  windowMs: number;
  mode: "strict_tx" | "bucket_counter";
  failOpenOnStoreError?: boolean;
  messageAr: string;
}

export const RATE_LIMIT_SCOPES: Record<RateLimitScope, RateLimitRule> = {
  adminLogin: {
    max: 5,
    identifierMax: 25,
    windowMs: 15 * 60_000,
    mode: "strict_tx",
    failOpenOnStoreError: false,
    messageAr: "تم تجاوز عدد محاولات تسجيل دخول الإدارة المسموح به. يرجى المحاولة بعد قليل.",
  },
  accountLogin: {
    max: 8,
    identifierMax: 32,
    windowMs: 15 * 60_000,
    mode: "strict_tx",
    failOpenOnStoreError: false,
    messageAr: "تم تجاوز عدد محاولات الدخول المسموح بها. يرجى الانتظار والمحاولة مجدداً.",
  },
  adminApi: {
    max: 180,
    windowMs: 60_000,
    mode: "bucket_counter",
    failOpenOnStoreError: true,
    messageAr: "تم إرسال طلبات كثيرة جداً في وقت قصير. يرجى الانتظار لحظة والمحاولة مجدداً.",
  },
  adminAnon: {
    max: 30,
    windowMs: 60_000,
    mode: "bucket_counter",
    failOpenOnStoreError: true,
    messageAr: "تم إرسال طلبات كثيرة جداً بدون صلاحية صالحة. يرجى الانتظار والمحاولة مجدداً.",
  },
  accountApi: {
    max: 120,
    windowMs: 60_000,
    mode: "bucket_counter",
    failOpenOnStoreError: true,
    messageAr: "تم إرسال طلبات كثيرة جداً لحسابك. يرجى الانتظار لحظة والمحاولة مجدداً.",
  },
  accountAnon: {
    max: 30,
    windowMs: 60_000,
    mode: "bucket_counter",
    failOpenOnStoreError: true,
    messageAr: "تم إرسال طلبات كثيرة جداً بدون جلسة صالحة. يرجى الانتظار والمحاولة مجدداً.",
  },
};

export interface RateLimitEvaluation {
  allowed: boolean;
  windowStart: number;
  nextCount: number;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimitBucket {
  docKey: string;
  max: number;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function digestKey(scope: RateLimitScope, subject: string): string {
  return sha256(`${scope}:${subject}`);
}

/**
 * Builds isolated rate-limit keys so third parties on another IP cannot exhaust
 * someone else's account quota:
 * - IP + hashed identifier uses the tight threshold (`rule.max`).
 * - Standalone hashed identifier uses a higher aggregate threshold (`identifierMax`).
 * - Pure IP fallback is used when no identifier is supplied.
 */
export function buildRateLimitBuckets(
  scope: RateLimitScope,
  ip: string,
  subjects: string[] = [],
  options: { subjectOnly?: boolean } = {},
): RateLimitBucket[] {
  const rule = RATE_LIMIT_SCOPES[scope];
  const normalizedIds = Array.from(
    new Set(subjects.map((s) => s.trim().toLowerCase()).filter(Boolean)),
  );

  if (normalizedIds.length === 0) {
    return [{ docKey: digestKey(scope, `ip:${ip}`), max: rule.max }];
  }

  const buckets: RateLimitBucket[] = [];
  for (const id of normalizedIds) {
    const idHash = sha256(id);
    if (options.subjectOnly) {
      buckets.push({ docKey: digestKey(scope, `sub:${idHash}`), max: rule.max });
    } else {
      buckets.push({ docKey: digestKey(scope, `ipsub:${ip}:${idHash}`), max: rule.max });
      if (rule.identifierMax) {
        buckets.push({ docKey: digestKey(scope, `sub:${idHash}`), max: rule.identifierMax });
      }
    }
  }
  return buckets;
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
  const currentCount =
    activeWindow && typeof data?.count === "number" && Number.isFinite(data.count)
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

/**
 * Enforces rate limits for sensitive auth, admin, and account paths.
 *
 * `bucket_counter` reuses a single fixed Firestore document per `(scope, subject)`
 * keyed by `b.docKey` (avoiding unbounded per-minute document creation) and stamps
 * `expiresAt` for Firestore TTL cleanup. Because it reads before atomic `increment`,
 * simultaneous burst requests around the quota boundary are approximate rather than
 * strictly serialized, preventing dashboard lock contention on parallel requests.
 */
export async function enforceRateLimit(
  scope: RateLimitScope,
  req: Request,
  subjects: string[] = [],
  options: { subjectOnly?: boolean } = {},
): Promise<void> {
  if (!Object.hasOwn(RATE_LIMIT_SCOPES, scope)) {
    throw new ApiError(400, "VALIDATION", "Unsupported rate-limit scope");
  }
  const rule = RATE_LIMIT_SCOPES[scope];
  const ip = getTrustedClientIp(req);
  const buckets = buildRateLimitBuckets(scope, ip, subjects, options);
  const firestore = db();
  const nowMs = Date.now();
  const expiresAt = Timestamp.fromMillis(nowMs + Math.max(rule.windowMs * 2, 10 * 60_000));

  if (rule.mode === "bucket_counter") {
    const bucketIndex = Math.floor(nowMs / rule.windowMs);
    const windowStart = bucketIndex * rule.windowMs;
    const refs = buckets.map((b) => firestore.collection("rateLimits").doc(b.docKey));

    let snaps;
    try {
      snaps = await Promise.all(refs.map((ref) => ref.get()));
    } catch (err) {
      if (rule.failOpenOnStoreError) {
        console.error(`Rate limiter read skipped (${scope}):`, err);
        return;
      }
      throw err;
    }

    const sameWindowFlags = snaps.map((snap) => snap.data()?.windowIndex === bucketIndex);
    for (let i = 0; i < snaps.length; i++) {
      if (!sameWindowFlags[i]) continue;
      const count = Number(snaps[i].data()?.count ?? 0);
      if (Number.isFinite(count) && count >= buckets[i].max) {
        throw new ApiError(429, "RATE_LIMITED", rule.messageAr);
      }
    }

    try {
      const updatedAt = Timestamp.now();
      await Promise.all(
        refs.map((ref, idx) => {
          if (sameWindowFlags[idx]) {
            return ref.set(
              {
                scope,
                windowIndex: bucketIndex,
                windowStart,
                count: FieldValue.increment(1),
                expiresAt,
                updatedAt,
              },
              { merge: true },
            );
          }
          // Window rollover happens once per window; serialize reset so concurrent
          // first-tick callers do not overwrite each other's initial counts back to 1.
          return firestore.runTransaction(async (tx) => {
            const curSnap = await tx.get(ref);
            const curData = curSnap.data();
            const alreadyRolled = curData?.windowIndex === bucketIndex;
            const prevCount = alreadyRolled && typeof curData?.count === "number" ? curData.count : 0;
            tx.set(ref, {
              scope,
              windowIndex: bucketIndex,
              windowStart,
              count: prevCount + 1,
              expiresAt,
              updatedAt,
            });
          });
        }),
      );
    } catch (err) {
      if (rule.failOpenOnStoreError) {
        console.error(`Rate limiter increment skipped (${scope}):`, err);
        return;
      }
      throw err;
    }
    return;
  }

  const refs = buckets.map((b) => firestore.collection("rateLimits").doc(b.docKey));
  await firestore.runTransaction(async (tx) => {
    const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));
    const evaluations = snaps.map((snap, idx) =>
      evaluateRateLimitWindow(snap.data(), nowMs, buckets[idx].max, rule.windowMs),
    );
    if (evaluations.some((ev) => !ev.allowed)) {
      throw new ApiError(429, "RATE_LIMITED", rule.messageAr);
    }
    evaluations.forEach((ev, idx) => {
      tx.set(refs[idx], {
        scope,
        windowStart: ev.windowStart,
        count: ev.nextCount,
        expiresAt,
        updatedAt: Timestamp.now(),
      });
    });
  });
}
