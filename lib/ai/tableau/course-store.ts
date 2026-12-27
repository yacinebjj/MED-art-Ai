/**
 * Cours au Tableau Live — the saved chapters (table studio_live_chapters,
 * supabase/migrations/20261206_studio_live.sql). Server only, service role.
 *
 * A chapter is reused only for the same split of the course (`source_hash`)
 * and, after the first one, for the same run as the first chapter (`run_id`):
 * a regenerated course replaces its chapters one by one, as they are played.
 *
 * Shared cache (supabase/migrations/20261210_studio_live_shared_cache.sql):
 * a complete chapter is also stamped with its `chapter_hash`
 * (course.ts chapterFingerprint), so a student who imports the same course
 * gets it copied instead of written again. Until that column exists, every
 * call here behaves exactly as before.
 */
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import type { TableauLanguage, TableauLesson } from "./types";

const TABLE = "studio_live_chapters";

/** `missing`: the table is not there yet (migration not run) — the feature says it is coming. */
export type StoreFailure = { ok: false; missing: boolean };

function failure(where: string, error: { code?: string; message?: string } | null): StoreFailure {
  const missing = error?.code === "PGRST205" || error?.code === "42P01";
  if (!missing) console.error(`[studio-live] ${where}:`, { code: error?.code, message: error?.message });
  return { ok: false, missing };
}

function readLesson(value: unknown): TableauLesson | null {
  if (!value || typeof value !== "object") return null;
  const lesson = value as Partial<TableauLesson>;
  const ok =
    typeof lesson.title === "string" &&
    typeof lesson.subtitle === "string" &&
    Array.isArray(lesson.outline) &&
    lesson.outline.length === 4 &&
    Array.isArray(lesson.beats) &&
    lesson.beats.length > 0;
  return ok ? (lesson as TableauLesson) : null;
}

export type ChapterLookup = { ok: true; firstRun: string | null; saved: { runId: string; lesson: TableauLesson } | null } | StoreFailure;

/** This chapter as saved, and the run of the course's first chapter (null: the course was never started). */
export async function lookupChapter(p: { userId: string; courseId: number; lang: TableauLanguage; hash: string; chapter: number }): Promise<ChapterLookup> {
  if (!isSupabaseConfigured()) return { ok: false, missing: true };
  try {
    const db = getSupabaseAdmin();
    const row = (chapter: number, columns: string) =>
      db
        .from(TABLE)
        .select(columns)
        .eq("user_id", p.userId)
        .eq("course_id", p.courseId)
        .eq("lang", p.lang)
        .eq("source_hash", p.hash)
        .eq("chapter", chapter)
        .maybeSingle<{ run_id: string; lesson?: unknown }>();
    const [own, first] = await Promise.all([row(p.chapter, "run_id, lesson"), p.chapter === 0 ? null : row(0, "run_id")]);
    const error = own.error ?? first?.error ?? null;
    if (error) return failure("lecture du chapitre", error);
    const lesson = own.data ? readLesson(own.data.lesson) : null;
    const firstRun = p.chapter === 0 ? (own.data?.run_id ?? null) : (first?.data?.run_id ?? null);
    return { ok: true, firstRun, saved: own.data && lesson ? { runId: own.data.run_id, lesson } : null };
  } catch (error) {
    return failure("lecture du chapitre", { message: error instanceof Error ? error.message : String(error) });
  }
}

export async function saveChapter(p: {
  userId: string;
  courseId: number;
  lang: TableauLanguage;
  hash: string;
  chapter: number;
  runId: string;
  lesson: TableauLesson;
  model: string | null;
  /** Shared with every student of the same course text (null: this copy is not shared). */
  chapterHash?: string | null;
}): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  try {
    // jsonb refuses \u0000: a stray NUL from the model must not cost the chapter.
    const lesson = JSON.parse(JSON.stringify(p.lesson).replace(/\\u0000/g, "")) as TableauLesson;
    const row = {
      user_id: p.userId,
      course_id: p.courseId,
      lang: p.lang,
      chapter: p.chapter,
      run_id: p.runId,
      source_hash: p.hash,
      lesson,
      model: p.model,
      created_at: new Date().toISOString(),
    };
    const upsert = (values: typeof row & { chapter_hash?: string | null }) =>
      getSupabaseAdmin().from(TABLE).upsert(values, { onConflict: "user_id,course_id,lang,chapter" });
    let { error } = sharedReady() ? await upsert({ ...row, chapter_hash: p.chapterHash ?? null }) : await upsert(row);
    if (error && sharedColumnMissing(error)) ({ error } = await upsert(row));
    if (error) {
      failure("enregistrement du chapitre", error);
      return false;
    }
    return true;
  } catch (error) {
    failure("enregistrement du chapitre", { message: error instanceof Error ? error.message : String(error) });
    return false;
  }
}

export type CourseStatus = { ok: true; saved: Record<TableauLanguage, number>; at: Record<TableauLanguage, string | null> } | StoreFailure;

/** Per language: how many chapters of the current run are saved (0 = never started), and when the last of them was written. */
export async function courseStatus(p: { userId: string; courseId: number; hash: string; chapters: number }): Promise<CourseStatus> {
  if (!isSupabaseConfigured()) return { ok: false, missing: true };
  try {
    const { data, error } = await getSupabaseAdmin().from(TABLE).select("lang, chapter, run_id, created_at").eq("user_id", p.userId).eq("course_id", p.courseId).eq("source_hash", p.hash);
    if (error) return failure("état du cours", error);
    const rows = (data ?? []) as unknown as { lang: string; chapter: number; run_id: string; created_at: string }[];
    const saved: Record<TableauLanguage, number> = { fr: 0, en: 0 };
    const at: Record<TableauLanguage, string | null> = { fr: null, en: null };
    for (const lang of ["fr", "en"] as const) {
      const first = rows.find((r) => r.lang === lang && r.chapter === 0);
      if (!first) continue;
      const run = rows.filter((r) => r.lang === lang && r.run_id === first.run_id && r.chapter < p.chapters);
      saved[lang] = run.length;
      at[lang] = run.reduce((latest, r) => (Date.parse(r.created_at) > Date.parse(latest) ? r.created_at : latest), first.created_at);
    }
    return { ok: true, saved, at };
  } catch (error) {
    return failure("état du cours", { message: error instanceof Error ? error.message : String(error) });
  }
}

/** The shared column is not there yet (migration not run): checked again every 10 minutes, so running it needs no redeploy. */
let sharedMissingUntil = 0;
const SHARED_RECHECK_MS = 10 * 60_000;

function sharedReady(): boolean {
  return Date.now() >= sharedMissingUntil;
}

function sharedColumnMissing(error: { code?: string; message?: string }): boolean {
  const missing = error.code === "42703" || error.code === "PGRST204" || /chapter_hash/.test(error.message ?? "");
  if (missing) sharedMissingUntil = Date.now() + SHARED_RECHECK_MS;
  return missing;
}

/** A chapter already written for the same course text, language and prompt version, by any student; null when none (or not available). */
export async function lookupSharedChapter(chapterHash: string): Promise<{ lesson: TableauLesson; model: string | null } | null> {
  if (!isSupabaseConfigured() || !sharedReady()) return null;
  try {
    const { data, error } = await getSupabaseAdmin()
      .from(TABLE)
      .select("lesson, model")
      .eq("chapter_hash", chapterHash)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<{ lesson: unknown; model: string | null }>();
    if (error) {
      if (!sharedColumnMissing(error)) console.error("[studio-live] cache partagé:", { code: error.code, message: error.message });
      return null;
    }
    const lesson = data ? readLesson(data.lesson) : null;
    return lesson ? { lesson, model: data?.model ?? null } : null;
  } catch (error) {
    console.error("[studio-live] cache partagé:", error instanceof Error ? error.message : error);
    return null;
  }
}
