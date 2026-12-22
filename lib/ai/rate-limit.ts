import { createClient as createSupabaseAdmin } from "@supabase/supabase-js";

type Bucket = {
  timestamps: number[];
};

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 2000;

export function getRateLimitClientKey(req: Request, userId?: string | null): string {
  if (userId) return `user:${userId}`;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  return `ip:${forwarded || realIp || "anonymous"}`;
}

/**
 * Synchronous in-memory sliding-window rate limiter (used as local fallback and in unit tests).
 */
export function checkInMemoryAiRateLimit(
  scope: string,
  clientKey: string,
  opts: { limit: number; windowMs: number }
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const key = `${scope}:${clientKey}`;

  if (buckets.size > MAX_BUCKETS) {
    for (const [k, b] of buckets.entries()) {
      if (b.timestamps.every((ts) => now - ts >= opts.windowMs)) {
        buckets.delete(k);
      }
    }
  }

  const bucket = buckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < opts.windowMs);

  if (bucket.timestamps.length >= opts.limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((opts.windowMs - (now - oldest)) / 1000));
    buckets.set(key, bucket);
    return { allowed: false, retryAfterSec };
  }

  bucket.timestamps.push(now);
  buckets.set(key, bucket);
  return { allowed: true, retryAfterSec: 0 };
}

let cachedAdmin: ReturnType<typeof createSupabaseAdmin> | null = null;
function getServiceAdmin() {
  if (cachedAdmin) return cachedAdmin;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  cachedAdmin = createSupabaseAdmin(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedAdmin;
}

/**
 * Distributed sliding-window rate limiter backed by Supabase Postgres (`check_ai_rate_limit`),
 * gracefully falling back to process-local memory when service credentials are unavailable.
 */
export async function checkAiRateLimit(
  scope: string,
  clientKey: string,
  opts: { limit: number; windowMs: number }
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const admin = getServiceAdmin();
  if (admin) {
    try {
      const { data, error } = await admin.rpc("check_ai_rate_limit", {
        p_scope: scope,
        p_client_key: clientKey,
        p_limit: opts.limit,
        p_window_ms: opts.windowMs,
      } as never);
      const row = (Array.isArray(data) ? data[0] : data) as
        | { allowed?: boolean; retry_after_sec?: number }
        | null;
      if (!error && row && typeof row.allowed === "boolean") {
        return {
          allowed: row.allowed,
          retryAfterSec: Math.max(0, Number(row.retry_after_sec ?? 0)),
        };
      }
    } catch {
      // Fall back to in-memory limiter if RPC is unavailable.
    }
  }
  if (process.env.NODE_ENV === "production") throw new Error("Rate limiter unavailable");
  return checkInMemoryAiRateLimit(scope, clientKey, opts);
}
