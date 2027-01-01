import { createHash } from "node:crypto";
import { rateLimit, type RateLimitConfig, type RateLimitResult } from "@/lib/rate-limit";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";

/**
 * A limit counted once for the whole site, in the database
 * (supabase/migrations/20270101_shared_rate_limits.sql): « 12 tries in 10
 * minutes » is 12 tries, however many copies of the server answer and
 * whatever is released meanwhile.
 *
 * For what costs money or protects a code or a payment. What a page sends by
 * itself, many times over (pictures, notes being written, the parts of a long
 * Explication, already counted by their own reservation), stays on
 * lib/rate-limit.ts alone.
 *
 * This copy's own count comes first: it refuses without asking the database,
 * and it stands in when the database cannot answer or has not run the
 * migration yet. A request is never refused because counting failed.
 */
export async function sharedRateLimit(key: string, config: RateLimitConfig): Promise<RateLimitResult> {
  const own = rateLimit(key, config);
  if (!own.allowed) return own;
  return (await countForEveryone(key, config)) ?? own;
}

const RETRY_MISSING_AFTER = 5 * 60 * 1000;
let missingUntil = 0;

async function countForEveryone(key: string, { limit, windowMs }: RateLimitConfig): Promise<RateLimitResult | null> {
  if (!isSupabaseConfigured() || Date.now() < missingUntil) return null;
  try {
    const { data, error } = await getSupabaseAdmin().rpc("rate_limit_hit", {
      // A fingerprint: neither the account nor the address is written down.
      p_key: createHash("sha256").update(key).digest("hex"),
      p_window_ms: windowMs,
    });
    if (error) {
      if (["42P01", "42883", "PGRST202", "PGRST205"].includes(error.code ?? "")) missingUntil = Date.now() + RETRY_MISSING_AFTER;
      else console.error("[rate-limit] Compteur partagé indisponible (compteur local utilisé):", error.message);
      return null;
    }
    const row = (Array.isArray(data) ? data[0] : data) as { requests_used?: unknown; reset_in_ms?: unknown } | null;
    const used = Number(row?.requests_used);
    const resetIn = Number(row?.reset_in_ms);
    if (!Number.isFinite(used) || used < 1 || !Number.isFinite(resetIn)) return null;
    return { allowed: used <= limit, remaining: Math.max(0, limit - used), resetAt: Date.now() + resetIn };
  } catch (error) {
    console.error("[rate-limit] Compteur partagé indisponible (compteur local utilisé):", error instanceof Error ? error.message : error);
    return null;
  }
}
