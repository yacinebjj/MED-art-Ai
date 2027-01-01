import type { CardMemory } from "@/lib/study/card-memory";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Where the memory of the flashcards is kept (lib/study/card-memory.ts): one
 * document per course, in the table that already holds the student's synced
 * data (user_sync_documents). Only the server reads and writes it.
 */
const NAMESPACE = "card-memory";
/** The table is not in this database: nothing is remembered, nothing fails. */
const noTable = (error: { code?: string }) => error.code === "42P01" || error.code === "PGRST205";

/** Only what this file writes: a document of another shape counts as no memory. */
function asMemory(data: unknown): CardMemory {
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  return Object.fromEntries(
    Object.entries(data).filter(([, known]) => Array.isArray(known) && known.length === 3 && known.every((n) => typeof n === "number" && Number.isFinite(n)))
  ) as CardMemory;
}

/** By course. Null when it cannot be read: the cards then simply have no known order. */
export async function readCardMemory(userId: string, courseIds: number[]): Promise<Map<number, CardMemory> | null> {
  if (courseIds.length === 0) return new Map();
  const { data, error } = await getSupabaseAdmin()
    .from("user_sync_documents")
    .select("doc_key, data")
    .eq("user_id", userId)
    .eq("namespace", NAMESPACE)
    .in("doc_key", courseIds.map(String));
  if (error) {
    if (noTable(error)) return new Map();
    console.error("[card-memory] Lecture échouée:", error.code, error.message);
    return null;
  }
  return new Map(((data ?? []) as { doc_key: string; data: unknown }[]).map((row) => [Number(row.doc_key), asMemory(row.data)]));
}

export async function writeCardMemory(userId: string, byCourse: Map<number, CardMemory>): Promise<boolean> {
  const updated_at = new Date().toISOString();
  const rows = Array.from(byCourse, ([courseId, data]) => ({ user_id: userId, namespace: NAMESPACE, doc_key: String(courseId), data, deleted: false, updated_at }));
  const { error } = await getSupabaseAdmin().from("user_sync_documents").upsert(rows, { onConflict: "user_id,namespace,doc_key" });
  if (!error || noTable(error)) return true;
  console.error("[card-memory] Écriture échouée:", error.code, error.message);
  return false;
}
