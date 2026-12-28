import { AppError } from '@/lib/domain/errors';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAtMs: number;
}

interface BucketEntry {
  count: number;
  resetAtMs: number;
}

const MAX_LOCAL_BUCKETS = 10_000;
const rlGlobal = globalThis as unknown as {
  __kaffaRateBuckets?: Map<string, BucketEntry>;
  __kaffaRlFallbackWarned?: boolean;
};
const globalBuckets = rlGlobal.__kaffaRateBuckets ?? new Map<string, BucketEntry>();
rlGlobal.__kaffaRateBuckets = globalBuckets;

function pruneExpired(nowMs: number): void {
  if (globalBuckets.size < MAX_LOCAL_BUCKETS) return;
  for (const [k, entry] of globalBuckets) {
    if (entry.resetAtMs <= nowMs) {
      globalBuckets.delete(k);
    }
  }
  while (globalBuckets.size >= MAX_LOCAL_BUCKETS) {
    const oldest = globalBuckets.keys().next().value;
    if (oldest === undefined) break;
    globalBuckets.delete(oldest);
  }
}

async function checkUpstashFixedWindow(
  key: string,
  limit: number,
  windowSec: number,
): Promise<RateLimitResult | null> {
  const baseUrl = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!baseUrl || !token || token.includes('<REDACTED>')) return null;

  try {
    const endpoint = `${baseUrl.replace(/\/$/, '')}/pipeline`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', key],
        ['EXPIRE', key, String(windowSec), 'NX'],
        ['TTL', key],
      ]),
      signal: AbortSignal.timeout(2_000),
      redirect: 'error',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{ result?: number }>;
    const count = Number(data[0]?.result ?? 0);
    const ttl = Math.max(1, Number(data[2]?.result ?? windowSec));
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetAtMs: Date.now() + ttl * 1000,
    };
  } catch {
    return null;
  }
}

export function extractClientIp(req: Request): string {
  const vercelIp = req.headers.get('x-vercel-forwarded-for')?.split(',').pop()?.trim();
  if (vercelIp && /^[0-9a-fA-F.:]+$/.test(vercelIp)) return vercelIp;
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp && /^[0-9a-fA-F.:]+$/.test(realIp)) return realIp;
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    // Prefer rightmost proxy-appended hop rather than spoofable leftmost entry
    const parts = forwarded.split(',').map((p) => p.trim()).filter(Boolean);
    const rightmost = parts[parts.length - 1];
    if (rightmost && /^[0-9a-fA-F.:]+$/.test(rightmost)) return rightmost;
  }
  return 'unknown';
}

export async function checkRateLimit(
  namespace: string,
  identifier: string,
  limit: number,
  windowSec: number,
): Promise<RateLimitResult> {
  const key = `kf:rl:${namespace}:${identifier.slice(0, 128)}`;
  const upstash = await checkUpstashFixedWindow(key, limit, windowSec);
  if (upstash) return upstash;

  if (process.env.NODE_ENV === 'production' && !rlGlobal.__kaffaRlFallbackWarned) {
    rlGlobal.__kaffaRlFallbackWarned = true;
    console.warn(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'warn',
        event: 'ratelimit_memory_fallback_in_production',
        message: 'Upstash Redis unavailable; falling back to per-isolate memory limiter',
      }),
    );
  }

  const nowMs = Date.now();
  pruneExpired(nowMs);
  const existing = globalBuckets.get(key);
  if (!existing || existing.resetAtMs <= nowMs) {
    const resetAtMs = nowMs + windowSec * 1000;
    globalBuckets.set(key, { count: 1, resetAtMs });
    return { allowed: true, remaining: limit - 1, resetAtMs };
  }
  existing.count += 1;
  return {
    allowed: existing.count <= limit,
    remaining: Math.max(0, limit - existing.count),
    resetAtMs: existing.resetAtMs,
  };
}

export async function enforceRateLimit(
  namespace: string,
  identifier: string,
  limit: number,
  windowSec: number,
): Promise<void> {
  const result = await checkRateLimit(namespace, identifier, limit, windowSec);
  if (!result.allowed) {
    throw new AppError(
      'RATE_LIMITED',
      429,
      'Too many requests. Please retry after a short pause.',
      { retryAfterSec: Math.max(1, Math.ceil((result.resetAtMs - Date.now()) / 1000)) },
    );
  }
}

export const RATE_LIMITS = {
  auth: { limit: 10, windowSec: 900 },
  checkout: { limit: 20, windowSec: 60 },
  mutation: { limit: 30, windowSec: 60 },
  webhook: { limit: 120, windowSec: 60 },
  publicRead: { limit: 120, windowSec: 60 },
  events: { limit: 60, windowSec: 60 },
  export: { limit: 15, windowSec: 600 },
} as const;
