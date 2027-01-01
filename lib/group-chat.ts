import { NextResponse } from "next/server";
import { plainFailure } from "@/lib/plain-failure";
import type { getSupabaseAdmin } from "@/lib/supabase/server";

/** Storage bucket of every group attachment, stored as `${groupId}/${uuid}.${ext}`. */
export const CHAT_MEDIA_BUCKET = "chat_media";

/**
 * Shared "is this user an accepted member of this group" gate — every group
 * chat route that reads/writes chat_messages or serves group details needs
 * exactly this check, done here once instead of duplicated per route file.
 * Mirrors (and is the actual enforcement for, since these routes use the
 * service-role client) the RLS policy on chat_messages/chat_members.
 */
export async function assertAcceptedMember(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  groupId: string,
  userId: string
): Promise<{ ok: true } | { ok: false; response: NextResponse }> {
  const { data, error } = await supabase
    .from("chat_members")
    .select("status")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    return { ok: false, response: NextResponse.json({ success: false, error: plainFailure("read", error) }, { status: 500 }) };
  }
  if (!data || data.status !== "accepted") {
    return { ok: false, response: NextResponse.json({ success: false, error: "Tu n'es pas membre accepté(e) de ce groupe." }, { status: 403 }) };
  }
  return { ok: true };
}

/**
 * Postgres "undefined_column" (42703) / PostgREST "column not found in
 * schema cache" (PGRST204). The live database can lag behind
 * supabase/schema.sql (a migration not run yet) — group routes must DEGRADE
 * (drop the optional feature) instead of failing whole: a missing
 * chat_members.last_read_at once made GET /api/groups fail on every call,
 * so every group looked deleted.
 */
export function isMissingColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42703" || error.code === "PGRST204" || /column .* does not exist|could not find the .* column/i.test(error.message ?? "");
}
