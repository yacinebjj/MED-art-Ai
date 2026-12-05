/**
 * Mode Tableau — server-side bookkeeping and course context. Server only
 * (service-role Supabase client).
 *
 * Course context follows app/api/courses/chat/route.ts exactly: a Workspace
 * course (`studio-course-{id}`) is read only after an ownership check, and
 * every failure fails open to "no course context" — never an error that
 * could tell whether a course id exists.
 */
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { sanitizeForPostgres } from "@/lib/course-generation-shared";
import { retrieveRelevantContext, retrieveRelevantContextForStudioCourses } from "@/lib/chat-context-retrieval";
import { getEmbedding } from "@/lib/ai/embeddings";
import { MAX_CHAT_SOURCE_COURSES } from "@/lib/chat-constants";
import type { TableauSurface } from "./types";

/** Unique positive integers, as the chat route reads `sourceCourseIds`. */
export function readSourceCourseIds(value: unknown): number[] {
  return Array.isArray(value) ? Array.from(new Set(value.filter((id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0))) : [];
}

/**
 * The most relevant excerpts of the student's course(s) for `query`, or null
 * (not owned, nothing indexed, nothing relevant, or any failure).
 */
export async function loadCourseExcerpts(params: { userId: string; slug: string; sourceCourseIds: number[]; query: string; broadHint: string }): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const supabase = getSupabaseAdmin();
    const studioIdMatch = params.slug.match(/^studio-course-(\d+)$/);
    const embedding = getEmbedding(params.query);
    embedding.catch(() => undefined);
    if (studioIdMatch) {
      const activeId = Number(studioIdMatch[1]);
      const requestedIds = [activeId, ...params.sourceCourseIds.filter((id) => id !== activeId)].slice(0, MAX_CHAT_SOURCE_COURSES);
      const { data: ownedRows } = await supabase.from("studio_courses").select("id, title").in("id", requestedIds).eq("user_id", params.userId);
      const owned = (ownedRows ?? []) as { id: number; title: string }[];
      if (!owned.some((row) => row.id === activeId)) return null;
      owned.sort((a, b) => requestedIds.indexOf(a.id) - requestedIds.indexOf(b.id));
      return await retrieveRelevantContextForStudioCourses(params.query, owned, params.broadHint, { embedding });
    }
    return await retrieveRelevantContext(params.query, { legacyCourseSlug: params.slug }, params.broadHint, { embedding });
  } catch (error) {
    console.error("[tableau] Échec récupération contextuelle (fail-open, leçon sans contexte de cours):", error instanceof Error ? error.message : error);
    return null;
  }
}

/** The lesson's bookkeeping row; its id is the lessonId questions are counted against. null = could not be written. */
export async function insertTableauLesson(params: { userId: string; surface: TableauSurface; courseSlug: string | null }): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("tableau_lessons")
      .insert({ user_id: params.userId, surface: params.surface, course_slug: params.courseSlug })
      .select("id")
      .single();
    if (error) {
      console.error("[tableau] Échec création de la leçon:", { code: error.code, message: error.message });
      return null;
    }
    return (data as { id: string }).id;
  } catch (error) {
    console.error("[tableau] Échec création de la leçon:", error instanceof Error ? error.message : error);
    return null;
  }
}

export async function finishTableauLesson(lessonId: string, result: { beats: number; model: string | null; title: string | null }): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const { error } = await getSupabaseAdmin()
    .from("tableau_lessons")
    .update({ beats: result.beats, model: result.model, title: result.title === null ? null : sanitizeForPostgres(result.title) })
    .eq("id", lessonId);
  if (error) console.error("[tableau] Échec mise à jour de la leçon:", { code: error.code, message: error.message });
}

/** The student's turn in the Workspace history, written up front like the chat route does. null = not saved (not fatal). */
export async function saveCourseUserTurn(userId: string, courseSlug: string, content: string): Promise<number | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("course_chat_history")
      .insert({ user_id: userId, course_slug: courseSlug, role: "user", content: sanitizeForPostgres(content) })
      .select("id")
      .single();
    if (error) {
      console.error("[tableau] Échec sauvegarde message utilisateur:", { code: error.code, message: error.message });
      return null;
    }
    return (data as { id: number }).id;
  } catch (error) {
    console.error("[tableau] Échec sauvegarde message utilisateur:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** A lesson that delivered nothing: the student saw no lesson, so its question leaves the Workspace history too. */
export async function deleteCourseTurn(userId: string, messageId: number): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const { error } = await getSupabaseAdmin().from("course_chat_history").delete().eq("id", messageId).eq("user_id", userId);
    if (error) console.error("[tableau] Échec suppression du message utilisateur:", { code: error.code, message: error.message });
  } catch (error) {
    console.error("[tableau] Échec suppression du message utilisateur:", error instanceof Error ? error.message : error);
  }
}

/**
 * The assistant's turn, written after the fact. Same race check as the chat
 * route: if « Nouvelle conversation » deleted the student's turn meanwhile,
 * the reply is dropped instead of resurrecting a lone message.
 */
export async function saveCourseAssistantTurn(userId: string, courseSlug: string, content: string, userMessageId: number | null): Promise<void> {
  if (!isSupabaseConfigured() || !content.trim()) return;
  try {
    const supabase = getSupabaseAdmin();
    if (userMessageId !== null) {
      const { count, error: checkError } = await supabase.from("course_chat_history").select("id", { count: "exact", head: true }).eq("id", userMessageId);
      if (!checkError && count === 0) return;
    }
    const { error } = await supabase
      .from("course_chat_history")
      .insert({ user_id: userId, course_slug: courseSlug, role: "assistant", content: sanitizeForPostgres(content) });
    if (error) console.error("[tableau] Échec sauvegarde réponse assistant:", { code: error.code, message: error.message });
  } catch (error) {
    console.error("[tableau] Erreur inattendue pendant la persistance:", error instanceof Error ? error.message : error);
  }
}
