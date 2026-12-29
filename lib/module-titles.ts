import { getSupabaseAdmin } from "@/lib/supabase/server";

/** As long as the other copies of this reference data (app/api/curriculum/route.ts). */
const TTL_MS = 60 * 60_000;
const known = new Map<number, { title: string; expiresAt: number }>();

/**
 * Titles of these curriculum modules, by id. Server only.
 *
 * Shared reference data, the same for every student: once this server instance has read a title it keeps it for an
 * hour, and only the missing ones are asked of the database. An id without a row is asked for again each time.
 */
export async function readModuleTitles(ids: number[]): Promise<{ titles: Map<number, string>; error: string | null }> {
  const now = Date.now();
  const titles = new Map<number, string>();
  const missing: number[] = [];
  for (const id of ids) {
    const entry = known.get(id);
    if (entry && entry.expiresAt > now) titles.set(id, entry.title);
    else missing.push(id);
  }
  if (missing.length === 0) return { titles, error: null };

  const { data, error } = await getSupabaseAdmin().from("curriculum_modules").select("id, title").in("id", missing);
  for (const row of (data ?? []) as { id: number; title: string }[]) {
    titles.set(row.id, row.title);
    known.set(row.id, { title: row.title, expiresAt: now + TTL_MS });
  }
  return { titles, error: error?.message ?? null };
}
