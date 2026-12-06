/**
 * Cours au Tableau Live — the saved chapters (table studio_live_chapters,
 * supabase/migrations/20261206_studio_live.sql). Server only, service role.
 *
 * A chapter is reused only for the same split of the course (`source_hash`)
 * and, after the first one, for the same run as the first chapter (`run_id`):
 * a regenerated course replaces its chapters one by one, as they are played.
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
}): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  try {
    // jsonb refuses \u0000: a stray NUL from the model must not cost the chapter.
    const lesson = JSON.parse(JSON.stringify(p.lesson).replace(/\\u0000/g, "")) as TableauLesson;
    const { error } = await getSupabaseAdmin()
      .from(TABLE)
      .upsert(
        {
          user_id: p.userId,
          course_id: p.courseId,
          lang: p.lang,
          chapter: p.chapter,
          run_id: p.runId,
          source_hash: p.hash,
          lesson,
          model: p.model,
          created_at: new Date().toISOString(),
        },
        { onConflict: "user_id,course_id,lang,chapter" }
      );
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

export type CourseStatus = { ok: true; saved: Record<TableauLanguage, number> } | StoreFailure;

/** Per language: how many chapters of the current run are saved (0 = never started). */
export async function courseStatus(p: { userId: string; courseId: number; hash: string; chapters: number }): Promise<CourseStatus> {
  if (!isSupabaseConfigured()) return { ok: false, missing: true };
  try {
    const { data, error } = await getSupabaseAdmin().from(TABLE).select("lang, chapter, run_id").eq("user_id", p.userId).eq("course_id", p.courseId).eq("source_hash", p.hash);
    if (error) return failure("état du cours", error);
    const rows = (data ?? []) as unknown as { lang: string; chapter: number; run_id: string }[];
    const saved: Record<TableauLanguage, number> = { fr: 0, en: 0 };
    for (const lang of ["fr", "en"] as const) {
      const first = rows.find((r) => r.lang === lang && r.chapter === 0);
      if (first) saved[lang] = rows.filter((r) => r.lang === lang && r.run_id === first.run_id && r.chapter < p.chapters).length;
    }
    return { ok: true, saved };
  } catch (error) {
    return failure("état du cours", { message: error instanceof Error ? error.message : String(error) });
  }
}
