import { waitUntil } from "@vercel/functions";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";

/**
 * Fire-and-forget activity journal read by the /admin console.
 *
 * Never awaited, never throws, never delays a student's request: the insert
 * is started and handed to waitUntil, the route carries on at once. If the
 * table is missing (migration 20261210 not applied yet) or the database
 * errors, logging pauses itself instead of retrying on every request.
 */
const MISSING_TABLE_PAUSE_MS = 10 * 60_000;
const ERROR_PAUSE_MS = 60_000;
const MAX_META_KEYS = 6;
const MAX_META_TEXT = 140;

let pausedUntil = 0;

function pause(error: unknown): void {
  const code = (error as { code?: unknown } | null)?.code;
  const missing = code === "42P01" || code === "PGRST205" || code === "PGRST204";
  pausedUntil = Date.now() + (missing ? MISSING_TABLE_PAUSE_MS : ERROR_PAUSE_MS);
  console.warn(
    `[activity-log] journal en pause — ${missing ? "table activity_events absente (migration 20261210 à appliquer)" : `erreur ${String(code ?? "inconnue")}`}`
  );
}

function compact(meta: Record<string, unknown> | undefined): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!meta) return out;
  let kept = 0;
  for (const [key, value] of Object.entries(meta)) {
    if (kept >= MAX_META_KEYS) break;
    if (typeof value === "string") {
      const text = value.replace(/\s+/g, " ").trim();
      if (!text) continue;
      out[key] = text.slice(0, MAX_META_TEXT);
    } else if (typeof value === "number" && Number.isFinite(value)) {
      out[key] = value;
    } else if (typeof value === "boolean") {
      out[key] = value;
    } else {
      continue;
    }
    kept += 1;
  }
  return out;
}

export function logActivity(userId: string | null | undefined, kind: string, meta?: Record<string, unknown>): void {
  if (!userId || Date.now() < pausedUntil) return;
  try {
    if (!isSupabaseConfigured()) return;
    const insert = getSupabaseAdmin()
      .from("activity_events")
      .insert({ user_id: userId, kind: kind.slice(0, 64), meta: compact(meta) });
    waitUntil(
      Promise.resolve(insert).then(({ error }) => {
        if (error) pause(error);
      }, pause)
    );
  } catch {
    // The journal must never reach the student's request.
  }
}
