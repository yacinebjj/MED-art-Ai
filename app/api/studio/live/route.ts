import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { waitUntil } from "@vercel/functions";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { quotaBlockedResponse } from "@/lib/quota-response";
import { refundGeneration, reserveGeneration } from "@/lib/subscription";
import { reserveFreeTierCapacity, reservePlatformCapacity } from "@/lib/platform-spend-guard";
import {
  TABLEAU_COURSE_MODEL,
  TABLEAU_FALLBACK_MODEL,
  TABLEAU_GEMINI_FALLBACK_MODEL,
  TABLEAU_GEMINI_MODEL,
  TABLEAU_GEMINI_TEMPERATURE,
  tableauGeminiThinking,
  TABLEAU_PROMPT_VERSION,
} from "@/lib/ai/tableau/models";
import { TABLEAU_CHAPTER_JSON_SCHEMA, TableauLessonRepairer, repairHeader, type TableauHeader } from "@/lib/ai/tableau/schema";
import { LessonStreamExtractor, type LessonHeaderKey } from "@/lib/ai/tableau/extract";
import { buildChapterMessages, chapterSystemLength } from "@/lib/ai/tableau/prompt";
import { CHAPTER_BOARDS, chapterBudget, chapterFingerprint, previousTail, splitCourse } from "@/lib/ai/tableau/course";
import { courseStatus, lookupChapter, lookupSharedChapter, saveChapter } from "@/lib/ai/tableau/course-store";
import { finishTableauLesson, insertTableauLesson } from "@/lib/ai/tableau/server-store";
import { logTableauUsage, readTableauStream, requestTableauStream, type TableauJsonMode, type TableauStreamProgress } from "@/lib/ai/tableau/openrouter-stream";
import { geminiApiKey, logGeminiUsage, readGeminiStream, requestGeminiStream } from "@/lib/ai/tableau/gemini-stream";
import type { TableauBeat, TableauLanguage, TableauLesson, TableauStreamEvent } from "@/lib/ai/tableau/types";
import { reportIncident } from "@/lib/military/report";

/**
 * Cours au Tableau Live (Studio) — the student's whole Studio course,
 * explained word by word on the board, one chapter per request, as the Mode
 * Tableau NDJSON stream (start, meta, beat…, done | error).
 *
 * GET ?courseId= : the course's chapter count and, per language, how many
 * chapters are saved and when the last one was written. POST {courseId, language, chapter, regenerate?} : one
 * chapter, replayed from studio_live_chapters when saved, written otherwise.
 *
 * Billing: a course costs ONE Studio generation (reserveGeneration), reserved
 * when its first chapter is written (a new course, or « Régénérer ») and given
 * back when that chapter delivers nothing. The following chapters of that run
 * are written on demand at no extra charge, once each; a saved chapter
 * replays for free, forever. Every chapter's output is capped
 * (lib/ai/tableau/course.ts) so a whole course stays within its fixed cost
 * ceiling. A chapter keeps being written and is saved even if the student
 * closes the board meanwhile: what was paid for is never lost.
 *
 * Models: Gemini Flash then Flash-Lite when the server holds a Gemini key
 * (lib/ai/tableau/gemini-stream.ts), then the OpenRouter chain. A chapter the
 * student never had, already written for the same course text by another
 * student, is copied from the shared cache instead (no model, no platform
 * capacity); only complete chapters from the main models are shared.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The free fallback can be slow.
export const maxDuration = 300;

/** No beat from the model within this → the next model (only before the first beat). */
const PRIMARY_FIRST_BEAT_MS = 20_000;
const FALLBACK_FIRST_BEAT_MS = 60_000;
/** Whole generation, under maxDuration with room for the wrap-up. */
const STREAM_DEADLINE_MS = 270_000;
/** Beats held while the header is incomplete before the header is synthesized. */
const MAX_HELD_BEATS = 3;

const NDJSON_HEADERS = {
  "Content-Type": "application/x-ndjson; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Accel-Buffering": "no",
};

const bodySchema = z.object({
  courseId: z.number().int().positive(),
  language: z.enum(["fr", "en"]),
  chapter: z.number().int().min(0).max(63),
  regenerate: z.boolean().optional(),
});

const MESSAGES = {
  fr: {
    auth: "Tu dois être connecté(e).",
    rate: "Trop de requêtes en peu de temps. Réessaie dans quelques minutes.",
    invalid: "Requête invalide.",
    json: "Corps de requête JSON invalide.",
    notFound: "Cours introuvable.",
    empty: "Ce cours ne contient pas encore de texte à expliquer.",
    restart: "Relance le cours depuis le début.",
    capacity: "Le tableau est très demandé en ce moment. Rien n'a été décompté : réessaie un peu plus tard.",
    unavailable: "Le Cours au Tableau Live arrive très bientôt. Réessaie un peu plus tard.",
    failed: "Ce chapitre n'a pas pu démarrer. Rien n'a été décompté : réessaie dans un instant.",
    unread: "Ce cours n'a pas pu être vérifié. Réessaie dans un instant.",
    chapter: "Chapitre",
  },
  en: {
    auth: "You need to be signed in.",
    rate: "Too many requests in a short time. Try again in a few minutes.",
    invalid: "Invalid request.",
    json: "Invalid JSON body.",
    notFound: "Course not found.",
    empty: "This course has no text to explain yet.",
    restart: "Start the course again from the beginning.",
    capacity: "The board is in high demand right now. Nothing was counted: try again a little later.",
    unavailable: "Live Board Course is coming very soon. Try again a little later.",
    failed: "This chapter could not start. Nothing was counted: try again in a moment.",
    unread: "This course could not be checked. Try again in a moment.",
    chapter: "Chapter",
  },
} as const;

type Base = { userId: string; courseId: number; lang: TableauLanguage; chapter: number; chapters: string[]; hash: string; courseTitle: string };
type Out = { signal: AbortSignal; emit: (event: TableauStreamEvent) => void; close: () => void };

/** The student's own course (ownership checked), or null. */
async function loadCourse(userId: string, courseId: number): Promise<{ title: string; text: string } | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("studio_courses")
    .select("raw_text, title")
    .eq("id", courseId)
    .eq("user_id", userId)
    .maybeSingle<{ raw_text: string | null; title: string | null }>();
  if (error) {
    console.error("[studio-live] lecture du cours:", { code: error.code, message: error.message });
    return null;
  }
  return data ? { title: (data.title ?? "").trim() || "Cours", text: data.raw_text ?? "" } : null;
}

export async function GET(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, error: MESSAGES.fr.auth }, { status: 401 });
  const courseId = Number(new URL(request.url).searchParams.get("courseId"));
  if (!Number.isSafeInteger(courseId) || courseId <= 0) return NextResponse.json({ success: false, error: MESSAGES.fr.invalid }, { status: 400 });
  const course = await loadCourse(user.id, courseId);
  if (!course) return NextResponse.json({ success: false, error: MESSAGES.fr.notFound }, { status: 404 });
  const { chapters, hash } = splitCourse(course.text);
  const status = chapters.length > 0 ? await courseStatus({ userId: user.id, courseId, hash, chapters: chapters.length }) : null;
  // Not read is not "nothing saved": the page asks again.
  if (status && !status.ok && !status.missing) return NextResponse.json({ success: false, error: MESSAGES.fr.unread }, { status: 503 });
  return NextResponse.json(
    {
      success: true,
      chapters: chapters.length,
      available: !status || status.ok,
      saved: status?.ok ? status.saved : { fr: 0, en: 0 },
      at: status?.ok ? status.at : { fr: null, en: null },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, error: MESSAGES.fr.auth }, { status: 401 });
  const limit = await sharedRateLimit(`studio-live:${user.id}`, RATE_LIMITS.ai);
  if (!limit.allowed) {
    return NextResponse.json({ success: false, error: MESSAGES.fr.rate }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds(limit)) } });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: MESSAGES.fr.json }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ success: false, error: MESSAGES.fr.invalid }, { status: 400 });
  const body = parsed.data;
  const text = MESSAGES[body.language];

  const course = await loadCourse(user.id, body.courseId);
  if (!course) return NextResponse.json({ success: false, error: text.notFound }, { status: 404 });
  const { chapters, hash } = splitCourse(course.text);
  if (chapters.length === 0) return NextResponse.json({ success: false, error: text.empty }, { status: 422 });
  if (body.chapter >= chapters.length) return NextResponse.json({ success: false, error: text.invalid }, { status: 400 });

  const lookup = await lookupChapter({ userId: user.id, courseId: body.courseId, lang: body.language, hash, chapter: body.chapter });
  if (!lookup.ok) {
    return NextResponse.json({ success: false, error: lookup.missing ? text.unavailable : text.failed, unavailable: lookup.missing }, { status: 503 });
  }

  const base: Base = { userId: user.id, courseId: body.courseId, lang: body.language, chapter: body.chapter, chapters, hash, courseTitle: course.title };
  const regenerate = body.chapter === 0 && body.regenerate === true;
  const saved = lookup.saved;
  if (saved && !regenerate && (body.chapter === 0 || saved.runId === lookup.firstRun)) {
    return streamResponse(request, (out) => replayChapter({ ...base, ...out, lesson: saved.lesson }));
  }

  let runId: string;
  let charged = false;
  if (body.chapter === 0) {
    const gate = await reserveGeneration(user);
    if (!gate.allowed) return quotaBlockedResponse(gate);
    charged = true;
    runId = randomUUID();
  } else {
    // A later chapter belongs to a course already started (and paid for).
    if (!lookup.firstRun) return NextResponse.json({ success: false, error: text.restart }, { status: 409 });
    runId = lookup.firstRun;
  }
  // Never for « Régénérer », nor for a chapter the student already had (a regenerated run writes it anew).
  const chapterHash = chapterFingerprint(chapters, body.chapter, body.language);
  const shared = !saved && !regenerate ? await lookupSharedChapter(chapterHash) : null;
  if (shared) return streamResponse(request, (out) => copySharedChapter({ ...base, ...out, runId, chapterHash, shared }));
  // A course already started goes on: only its first chapter is something new.
  const capacity = await reservePlatformCapacity(body.chapter === 0 ? user.id : undefined, body.language);
  if (!capacity.allowed) {
    if (charged) await refundGeneration(user.id);
    return NextResponse.json({ success: false, error: capacity.reason || text.capacity }, { status: 503 });
  }
  return streamResponse(request, (out) => generateChapter({ ...base, ...out, runId, charged, chapterHash }));
}

function streamResponse(request: Request, work: (out: Out) => Promise<void>): Response {
  const gone = new AbortController();
  const onAbort = () => gone.abort();
  request.signal.addEventListener("abort", onAbort);
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      gone.abort();
    },
  });
  const job = work({
    signal: gone.signal,
    emit: (event) => {
      if (!controller || gone.signal.aborted) return;
      try {
        controller.enqueue(encodeEvent(event));
      } catch {
        // The student left: the chapter is still finished and saved.
      }
    },
    close: () => {
      try {
        controller?.close();
      } catch {
        // Already closed or cancelled.
      }
    },
  })
    .catch((error) => console.error("[studio-live]", error instanceof Error ? error.message : error))
    .finally(() => request.signal.removeEventListener("abort", onAbort));
  waitUntil(job);
  return new Response(stream, { headers: NDJSON_HEADERS });
}

const encoder = new TextEncoder();
function encodeEvent(event: TableauStreamEvent): Uint8Array {
  return encoder.encode(`${JSON.stringify(event)}\n`);
}

/** A saved chapter: no model, no quota. A fresh lesson row lets the student ask questions at the mic. */
async function replayChapter(run: Base & Out & { lesson: TableauLesson }): Promise<void> {
  const { lesson } = run;
  run.emit({ t: "start" });
  const lessonId = await insertTableauLesson({ userId: run.userId, surface: "workspace", courseSlug: null });
  run.emit({ t: "meta", lessonId, title: lesson.title, subtitle: lesson.subtitle, outline: lesson.outline, lang: run.lang, quota: null, chapter: run.chapter, chapters: run.chapters.length });
  lesson.beats.forEach((beat, i) => run.emit({ t: "beat", i, step: beat.step, say: beat.say, ops: beat.ops, ...(beat.board ? { board: beat.board } : {}) }));
  run.emit({ t: "done", beats: lesson.beats.length, truncated: false });
  run.close();
  if (lessonId) await finishTableauLesson(lessonId, { beats: lesson.beats.length, model: null, title: lesson.title });
}

/** The same chapter of the same course, written for another student: copied into this student's run (saved before "done", like a written chapter), then replayed. */
async function copySharedChapter(run: Base & Out & { runId: string; chapterHash: string; shared: { lesson: TableauLesson; model: string | null } }): Promise<void> {
  const { lesson, model } = run.shared;
  const saved = await saveChapter({ userId: run.userId, courseId: run.courseId, lang: run.lang, hash: run.hash, chapter: run.chapter, runId: run.runId, lesson, model, chapterHash: run.chapterHash });
  console.log(`[studio-live] chapitre=${run.chapter + 1}/${run.chapters.length} cache partagé model=${model ?? "?"} beats=${lesson.beats.length} saved=${saved}`);
  await replayChapter({ ...run, lesson });
}

type ModelCall = { provider: "gemini"; model: string } | { provider: "openrouter"; model: string; jsonMode: TableauJsonMode };

async function generateChapter(run: Base & Out & { runId: string; charged: boolean; chapterHash: string }): Promise<void> {
  const text = MESSAGES[run.lang];
  const startedAt = Date.now();
  const delivered: TableauBeat[] = [];
  let header: TableauHeader | null = null;
  let usedModel: string | null = null;
  let truncated = false;
  let brokenOff = false;

  run.emit({ t: "start" });
  // The lesson row of the mic questions (app/api/tableau/question): without it the chapter still plays.
  const lessonId = await insertTableauLesson({ userId: run.userId, surface: "workspace", courseSlug: null });
  const budget = chapterBudget(chapterSystemLength(run.lang), run.chapters);
  const messages = buildChapterMessages({
    courseTitle: run.courseTitle,
    chapter: run.chapter,
    chapters: run.chapters.length,
    text: run.chapters[run.chapter] ?? "",
    previous: previousTail(run.chapters, run.chapter),
    beats: budget.beats,
    language: run.lang,
  });
  const label = `${text.chapter} ${run.chapter + 1}/${run.chapters.length}`;
  const deadline = new AbortController();
  const deadlineTimer = setTimeout(() => deadline.abort(), STREAM_DEADLINE_MS);

  /** One streamed call, emitting meta and beats as they arrive. "json": the JSON mode was refused, try the other one. */
  const attempt = async (call: ModelCall, firstBeatMs: number): Promise<"ok" | "json" | "failed"> => {
    const { model } = call;
    const tag = call.provider === "gemini" ? `gemini model=${model}` : `model=${model} json=${call.jsonMode}`;
    const local = new AbortController();
    const stop = () => local.abort();
    deadline.signal.addEventListener("abort", stop);
    if (deadline.signal.aborted) local.abort();
    let slow = false;
    const firstBeatTimer = setTimeout(() => {
      if (delivered.length === 0) {
        slow = true;
        local.abort();
      }
    }, firstBeatMs);
    const extractor = new LessonStreamExtractor();
    const rawHeader: { title?: unknown; subtitle?: unknown; outline?: unknown } = {};
    const seen = new Set<LessonHeaderKey>();
    const held: unknown[] = [];
    let repairer: TableauLessonRepairer | null = null;
    const attemptStartedAt = Date.now();
    const progress: TableauStreamProgress = { contentChars: 0, reasoningChars: 0 };
    const received = () => `contenu=${progress.contentChars} raisonnement=${progress.reasoningChars} ms=${Date.now() - attemptStartedAt}`;

    const pushBeat = (rawBeat: unknown) => {
      if (!repairer) return;
      const beat = repairer.repairBeat(rawBeat);
      if (!beat) return;
      if (delivered.length === 0) clearTimeout(firstBeatTimer);
      run.emit({ t: "beat", i: delivered.length, step: beat.step, say: beat.say, ops: beat.ops, ...(beat.board ? { board: beat.board } : {}) });
      delivered.push(beat);
    };
    const openHeader = () => {
      const repaired = repairHeader(rawHeader, { question: run.courseTitle, language: run.lang });
      const subtitle = `${label} · ${repaired.subtitle}`;
      const next: TableauHeader = { ...repaired, subtitle: subtitle.length <= 60 ? subtitle : label };
      header = next;
      repairer = new TableauLessonRepairer(next, CHAPTER_BOARDS);
      run.emit({ t: "meta", lessonId, title: next.title, subtitle: next.subtitle, outline: next.outline, lang: run.lang, quota: null, chapter: run.chapter, chapters: run.chapters.length });
      for (const rawBeat of held.splice(0)) pushBeat(rawBeat);
    };

    try {
      const response =
        call.provider === "gemini"
          ? await requestGeminiStream({
              model,
              messages,
              maxTokens: budget.maxTokens,
              thinking: tableauGeminiThinking(model),
              temperature: TABLEAU_GEMINI_TEMPERATURE,
              signal: local.signal,
            })
          : await requestTableauStream({
              model,
              messages,
              maxTokens: budget.maxTokens,
              jsonMode: call.jsonMode,
              schemaName: "tableau_lesson",
              schema: TABLEAU_CHAPTER_JSON_SCHEMA,
              signal: local.signal,
            });
      if (!response.ok || !response.body) {
        const detail = await response.text().catch(() => "");
        console.error(`[studio-live] ${call.provider === "gemini" ? "Gemini" : "OpenRouter"} ${response.status} ${tag} ms=${Date.now() - attemptStartedAt}:`, detail.slice(0, 300));
        return call.provider === "openrouter" && (response.status === 400 || response.status === 404) ? "json" : "failed";
      }
      usedModel = model;
      const outcome = await (call.provider === "gemini" ? readGeminiStream : readTableauStream)(
        response.body,
        (chunk) => {
          for (const piece of extractor.push(chunk)) {
            if (piece.kind === "header") {
              rawHeader[piece.key] = piece.value;
              seen.add(piece.key);
              if (!repairer && seen.size === 3) openHeader();
            } else if (piece.kind === "beat") {
              if (repairer) pushBeat(piece.value);
              else {
                held.push(piece.value);
                if (held.length >= MAX_HELD_BEATS) openHeader();
              }
            }
          }
        },
        progress
      );
      if (!repairer && (held.length > 0 || seen.size > 0)) openHeader();
      if (call.provider === "gemini") logGeminiUsage(`studio-live ${tag} v${TABLEAU_PROMPT_VERSION}`, model, outcome.usage);
      else logTableauUsage(`studio-live ${tag} v${TABLEAU_PROMPT_VERSION}`, outcome.usage);
      if (outcome.error) console.error(`[studio-live] erreur dans le flux ${tag}:`, outcome.error);
      if (delivered.length === 0) console.warn(`[studio-live] flux terminé sans beat ${tag} fin=${outcome.finishReason ?? "?"} ${received()}`);
      else if (outcome.finishReason === "length") truncated = true;
      return "ok";
    } catch (error) {
      if (slow) console.warn(`[studio-live] aucun beat en ${firstBeatMs} ms ${tag} ${received()}: bascule`);
      else console.error(`[studio-live] échec du flux ${tag} ${received()}:`, error instanceof Error ? error.message : error);
      if (!repairer && held.length > 0) openHeader();
      if (delivered.length > 0) brokenOff = true;
      return "failed";
    } finally {
      clearTimeout(firstBeatTimer);
      deadline.signal.removeEventListener("abort", stop);
    }
  };

  const tryModel = async (model: string, firstBeatMs: number): Promise<void> => {
    if ((await attempt({ provider: "openrouter", model, jsonMode: "json_schema" }, firstBeatMs)) === "json" && delivered.length === 0) {
      await attempt({ provider: "openrouter", model, jsonMode: "json_object" }, firstBeatMs);
    }
  };

  try {
    if (geminiApiKey()) {
      for (const model of [TABLEAU_GEMINI_MODEL, TABLEAU_GEMINI_FALLBACK_MODEL]) {
        if (delivered.length > 0 || deadline.signal.aborted) break;
        await attempt({ provider: "gemini", model }, PRIMARY_FIRST_BEAT_MS);
      }
    }
    if (delivered.length === 0 && !deadline.signal.aborted) await tryModel(TABLEAU_COURSE_MODEL, PRIMARY_FIRST_BEAT_MS);
    if (delivered.length === 0 && !deadline.signal.aborted) {
      const freeTier = await reserveFreeTierCapacity();
      if (freeTier.allowed) {
        usedModel = null;
        await tryModel(TABLEAU_FALLBACK_MODEL, FALLBACK_FIRST_BEAT_MS);
      } else {
        console.warn("[studio-live] plafond du palier gratuit atteint : pas de modèle de secours");
      }
    }
  } finally {
    clearTimeout(deadlineTimer);
  }

  const finalHeader = header as TableauHeader | null;
  const model = usedModel as string | null;
  let saved = false;
  // Only a complete chapter from the main models goes to the shared cache.
  const shared = delivered.length > 0 && !truncated && !brokenOff && model !== null && model !== TABLEAU_FALLBACK_MODEL;
  if (delivered.length > 0 && finalHeader) {
    // A chapter cut by a failure is written again next time (free, same run) — except the first one, already paid for.
    if (!brokenOff || run.chapter === 0) {
      const lesson: TableauLesson = { title: finalHeader.title, subtitle: finalHeader.subtitle, outline: finalHeader.outline, beats: delivered };
      // Saved before "done": the next chapter, requested as soon as this one is complete, finds the run.
      saved = await saveChapter({ userId: run.userId, courseId: run.courseId, lang: run.lang, hash: run.hash, chapter: run.chapter, runId: run.runId, lesson, model, chapterHash: shared ? run.chapterHash : null });
    }
    run.emit({ t: "done", beats: delivered.length, truncated: truncated || brokenOff });
  } else {
    if (run.charged) await refundGeneration(run.userId);
    reportIncident("SLD-TABLEAU", { severity: "warning", route: "/api/studio/live", title: "Studio board chapter not delivered", code: "NO_CHAPTER", facts: { language: run.lang, chapter: run.chapter + 1 }, userId: run.userId });
    run.emit({ t: "error", message: text.failed, retryable: true, refunded: run.charged });
  }
  run.close();
  console.log(
    `[studio-live] chapitre=${run.chapter + 1}/${run.chapters.length} model=${model ?? "?"} beats=${delivered.length} max=${budget.maxTokens} truncated=${truncated} coupé=${brokenOff} saved=${saved} partagé=${saved && shared}${run.charged && delivered.length === 0 ? " remboursé" : ""} parti=${run.signal.aborted} ms=${Date.now() - startedAt}`
  );
  if (lessonId) await finishTableauLesson(lessonId, { beats: delivered.length, model: delivered.length > 0 ? model : null, title: finalHeader?.title ?? null });
}
