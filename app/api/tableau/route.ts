import { logActivity } from "@/lib/activity-log";
import { NextResponse } from "next/server";
import { z } from "zod";
import { waitUntil } from "@vercel/functions";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { quotaBlockedResponse } from "@/lib/quota-response";
import { MODE_TABLEAU_ENABLED } from "@/lib/feature-flags";
import { refundTableauLesson, reserveTableauLesson, type TableauLessonKind } from "@/lib/subscription";
import { reserveFreeTierCapacity, reservePlatformCapacity } from "@/lib/platform-spend-guard";
import { TABLEAU_FALLBACK_MODEL, TABLEAU_LESSON_MAX_TOKENS, TABLEAU_LESSON_PROMPT_VERSION, TABLEAU_PRIMARY_MODEL } from "@/lib/ai/tableau/models";
import { TableauLessonRepairer, repairHeader } from "@/lib/ai/tableau/schema";
import { ContinuousLessonRepairer, lessonJsonSchema, repairLessonHeader, type LessonHeader } from "@/lib/ai/tableau/lesson";
import { CONTINUOUS_HEADER, LessonStreamExtractor, type ContinuousHeaderKey } from "@/lib/ai/tableau/extract";
import { answerLanguage, buildLessonMessages } from "@/lib/ai/tableau/prompt";
import { buildNarrationMarkdown } from "@/lib/ai/tableau/narration";
import { TABLEAU_FIXTURES } from "@/lib/ai/tableau/fixtures";
import { logTableauUsage, readTableauStream, requestTableauStream, type TableauJsonMode, type TableauStreamProgress } from "@/lib/ai/tableau/openrouter-stream";
import { deleteCourseTurn, finishTableauLesson, insertTableauLesson, loadCourseExcerpts, readSourceCourseIds, saveCourseAssistantTurn, saveCourseUserTurn } from "@/lib/ai/tableau/server-store";
import { TABLEAU_BOARD, type TableauBeat, type TableauLanguage, type TableauSpeechLang, type TableauStreamEvent } from "@/lib/ai/tableau/types";
import { reportIncident } from "@/lib/military/report";

/**
 * Mode Tableau — streams one whiteboard lesson as NDJSON (one event per line:
 * start, meta, beat…, done | error; see lib/ai/tableau/types.ts): one
 * continuous lesson on one board (lib/ai/tableau/lesson.ts), no steps.
 *
 * Billing: the lesson unit is reserved (reserveTableauLesson) before any model
 * call, embedding or cache lookup, and given back only when the student
 * received nothing (zero beats) — both models failed, or the student left
 * before the first beat. Fixture replays (non-production only) skip the
 * model, the quota and the history.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The largest budget any AI route uses: the free fallback can be slow.
export const maxDuration = 300;

/** No beat from the primary model within this → switch to the fallback (only before the first beat). */
const PRIMARY_FIRST_BEAT_MS = 15_000;
const FALLBACK_FIRST_BEAT_MS = 60_000;
/** Whole generation, under maxDuration with room for the wrap-up. */
const STREAM_DEADLINE_MS = 270_000;
/** Beats held while the header is incomplete before the header is synthesized. */
const MAX_HELD_BEATS = 3;
const HISTORY_TURNS = 4;
const HISTORY_TURN_CHARS = 500;
const RETRIEVAL_HISTORY_CHARS = 500;

const NDJSON_HEADERS = {
  "Content-Type": "application/x-ndjson; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Accel-Buffering": "no",
};

const bodySchema = z.object({
  question: z.string().trim().min(1).max(600),
  surface: z.enum(["dashboard", "workspace"]),
  language: z.enum(["fr", "en"]),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(40_000) }))
    .max(60)
    .optional(),
  slug: z.string().trim().min(1).max(200).optional(),
  sourceCourseIds: z.array(z.unknown()).max(50).optional(),
  selectedText: z.string().max(1000).optional(),
  fixture: z.enum(["ic", "ph"]).optional(),
  /** The board the page can draw (TABLEAU_BOARD): a page opened before the continuous board sends none. */
  board: z.number().int().optional(),
});

type Body = z.infer<typeof bodySchema>;

const MESSAGES = {
  fr: {
    notFound: "Introuvable.",
    auth: "Tu dois être connecté(e).",
    rate: "Trop de requêtes en peu de temps. Réessaie dans quelques minutes.",
    invalid: "Requête invalide.",
    json: "Corps de requête JSON invalide.",
    reload: "MedArt vient d'être mis à jour. Recharge la page pour lancer ta leçon : elle n'a pas été décomptée.",
    capacity: "Le Mode Tableau est très demandé en ce moment. Ta leçon n'a pas été décomptée : réessaie un peu plus tard.",
    unavailable: "Le Mode Tableau n'est pas encore disponible. Réessaie un peu plus tard.",
    failed: "Le tableau n'a pas pu démarrer. Ta leçon n'a pas été décomptée : réessaie dans un instant.",
  },
  en: {
    notFound: "Not found.",
    auth: "You need to be signed in.",
    rate: "Too many requests in a short time. Try again in a few minutes.",
    invalid: "Invalid request.",
    json: "Invalid JSON body.",
    reload: "MedArt has just been updated. Reload the page to start your lesson: it was not counted.",
    capacity: "Mode Tableau is in high demand right now. This lesson was not counted: try again a little later.",
    unavailable: "Mode Tableau is not available yet. Try again a little later.",
    failed: "The board could not start. This lesson was not counted: try again in a moment.",
  },
} as const;

export async function POST(request: Request) {
  if (!MODE_TABLEAU_ENABLED) return NextResponse.json({ success: false, error: MESSAGES.fr.notFound }, { status: 404 });
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, error: MESSAGES.fr.auth }, { status: 401 });
  logActivity(user.id, "tableau");
  const limit = await sharedRateLimit(`tableau:${user.id}`, RATE_LIMITS.ai);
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

  if (body.fixture) {
    if (process.env.VERCEL_ENV === "production") return NextResponse.json({ success: false, error: text.invalid }, { status: 400 });
    return new Response(fixtureStream(body.fixture, body.language, request.signal), { headers: NDJSON_HEADERS });
  }

  // A page opened before this version could not draw the lesson: said before anything is counted.
  if (body.board !== TABLEAU_BOARD) return NextResponse.json({ success: false, error: text.reload }, { status: 409 });

  const gate = await reserveTableauLesson(user);
  if (!gate.allowed) {
    if (gate.paywall) return quotaBlockedResponse(gate);
    if (gate.unavailable) return NextResponse.json({ success: false, error: text.unavailable, unavailable: true }, { status: 503 });
    if (gate.resetsAt !== undefined) {
      // A paid account's daily cap: no paywall, the client shows when it comes back.
      return NextResponse.json({ success: false, error: gate.reason, resetsAt: gate.resetsAt }, { status: 429 });
    }
    return quotaBlockedResponse(gate, gate.retryable ? 503 : 403);
  }

  const capacity = await reservePlatformCapacity(user.id, body.language);
  if (!capacity.allowed) {
    await refundTableauLesson(user.id, gate.kind);
    return NextResponse.json({ success: false, error: capacity.reason || text.capacity }, { status: 503 });
  }

  const abort = new AbortController();
  const onAbort = () => abort.abort();
  request.signal.addEventListener("abort", onAbort);
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      abort.abort();
    },
  });
  const work = runLesson({
    userId: user.id,
    body,
    kind: gate.kind,
    quota: gate.quota,
    signal: abort.signal,
    emit: (event) => {
      if (!controller || abort.signal.aborted) return;
      try {
        controller.enqueue(encodeEvent(event));
      } catch {
        // The client is gone; the abort signal stops the work.
      }
    },
    close: () => {
      try {
        controller?.close();
      } catch {
        // Already closed or cancelled.
      }
    },
  }).finally(() => request.signal.removeEventListener("abort", onAbort));
  waitUntil(work);
  return new Response(stream, { headers: NDJSON_HEADERS });
}

const encoder = new TextEncoder();
function encodeEvent(event: TableauStreamEvent): Uint8Array {
  return encoder.encode(`${JSON.stringify(event)}\n`);
}

function compactHistory(history: Body["history"]): { role: "user" | "assistant"; content: string }[] {
  return (history ?? [])
    .slice(-HISTORY_TURNS)
    .map((turn) => ({ role: turn.role, content: turn.content.trim().slice(0, HISTORY_TURN_CHARS) }))
    .filter((turn) => turn.content);
}

type LessonRun = {
  userId: string;
  body: Body;
  kind: TableauLessonKind;
  quota: { remaining: number; cap: number; resetsAt: string | null };
  signal: AbortSignal;
  emit: (event: TableauStreamEvent) => void;
  close: () => void;
};

type AttemptResult = { kind: "ok" | "http-400" | "failed" | "aborted"; status?: number };

async function runLesson(run: LessonRun): Promise<void> {
  const { body, signal, emit } = run;
  const text = MESSAGES[body.language];
  // The app's language; a question written in Arabic gets its lesson in Arabic, as the Copilot answers it.
  const speech: TableauSpeechLang = answerLanguage(body.question, body.language).speech === "ar" ? "ar" : body.language;
  // The Atlas plates' legends are in French.
  const atlas = speech !== "en";
  const startedAt = Date.now();
  const workspaceSlug = body.surface === "workspace" && body.slug ? body.slug : null;
  const delivered: TableauBeat[] = [];
  let header: LessonHeader | null = null;
  let usedModel: string | null = null;
  let truncated = false;
  let refunded = false;

  const refund = async () => {
    if (refunded) return;
    refunded = true;
    await refundTableauLesson(run.userId, run.kind);
  };

  emit({ t: "start" });
  const lessonId = await insertTableauLesson({ userId: run.userId, surface: body.surface, courseSlug: workspaceSlug });
  if (!lessonId) {
    await refund();
    reportIncident("SLD-TABLEAU", { severity: "warning", route: "/api/tableau", title: "Board lesson could not be opened, student refunded", code: "LESSON_NOT_OPENED", facts: { surface: body.surface }, userId: run.userId });
    emit({ t: "error", message: text.failed, retryable: true, refunded: true });
    run.close();
    return;
  }
  const userTurn = workspaceSlug ? saveCourseUserTurn(run.userId, workspaceSlug, body.question) : Promise.resolve(null);
  userTurn.catch(() => undefined);

  const excerpts = workspaceSlug
    ? await loadCourseExcerpts({
        userId: run.userId,
        slug: workspaceSlug,
        sourceCourseIds: readSourceCourseIds(body.sourceCourseIds),
        query: [body.question, body.selectedText ?? ""].join("\n").slice(0, 600 + RETRIEVAL_HISTORY_CHARS).trim(),
        broadHint: body.question,
      })
    : null;
  const messages = buildLessonMessages({
    question: body.question,
    speech,
    history: body.surface === "dashboard" ? compactHistory(body.history) : undefined,
    selectedText: body.surface === "workspace" ? body.selectedText?.trim() || undefined : undefined,
    courseContext: workspaceSlug ? { excerpts } : undefined,
  });
  const deadlineAbort = new AbortController();
  const deadline = setTimeout(() => deadlineAbort.abort(), STREAM_DEADLINE_MS);

  /** One streamed call. Emits meta/beat events as they arrive. */
  const attempt = async (model: string, jsonMode: TableauJsonMode, firstBeatMs: number): Promise<AttemptResult> => {
    const local = new AbortController();
    const stop = () => local.abort();
    signal.addEventListener("abort", stop);
    deadlineAbort.signal.addEventListener("abort", stop);
    if (signal.aborted || deadlineAbort.signal.aborted) local.abort();
    let slow = false;
    const firstBeatTimer = setTimeout(() => {
      if (delivered.length === 0) {
        slow = true;
        local.abort();
      }
    }, firstBeatMs);
    const extractor = new LessonStreamExtractor<ContinuousHeaderKey>(CONTINUOUS_HEADER);
    const rawHeader: { title?: unknown; subtitle?: unknown; topic?: unknown } = {};
    const seen = new Set<ContinuousHeaderKey>();
    const held: unknown[] = [];
    let repairer: ContinuousLessonRepairer | null = null;
    const attemptStartedAt = Date.now();
    const progress: TableauStreamProgress = { contentChars: 0, reasoningChars: 0 };
    /** For the logs of an attempt that ends without a beat: what the model had sent, and when. */
    const received = () => `contenu=${progress.contentChars} raisonnement=${progress.reasoningChars} ms=${Date.now() - attemptStartedAt}`;

    const pushBeat = (rawBeat: unknown) => {
      // Only a beat sent to a student still there counts as delivered (billing, history).
      if (!repairer || signal.aborted) return;
      const beat = repairer.repairBeat(rawBeat);
      if (!beat) return;
      if (delivered.length === 0) clearTimeout(firstBeatTimer);
      emit({ t: "beat", i: delivered.length, say: beat.say, ops: beat.ops });
      delivered.push(beat);
    };
    const openHeader = () => {
      header = repairLessonHeader(rawHeader, { question: body.question, language: body.language });
      repairer = new ContinuousLessonRepairer(atlas);
      emit({ t: "meta", lessonId, title: header.title, subtitle: header.subtitle, topic: header.topic, lang: body.language, speech, quota: run.quota });
      for (const rawBeat of held.splice(0)) pushBeat(rawBeat);
    };

    try {
      const response = await requestTableauStream({
        model,
        messages,
        maxTokens: TABLEAU_LESSON_MAX_TOKENS,
        jsonMode,
        schemaName: "tableau_lesson",
        schema: lessonJsonSchema(atlas),
        signal: local.signal,
      });
      if (!response.ok || !response.body) {
        const detail = await response.text().catch(() => "");
        console.error(`[tableau] OpenRouter ${response.status} model=${model} json=${jsonMode} ms=${Date.now() - attemptStartedAt}:`, detail.slice(0, 300));
        return { kind: response.status === 400 ? "http-400" : "failed", status: response.status };
      }
      usedModel = model;
      const outcome = await readTableauStream(response.body, (chunk) => {
        for (const piece of extractor.push(chunk)) {
          if (piece.kind === "header") {
            rawHeader[piece.key] = piece.value;
            seen.add(piece.key);
            if (!repairer && seen.size === CONTINUOUS_HEADER.length) openHeader();
          } else if (piece.kind === "beat") {
            if (repairer) pushBeat(piece.value);
            else {
              held.push(piece.value);
              if (held.length >= MAX_HELD_BEATS) openHeader();
            }
          }
        }
      }, progress);
      if (!repairer && (held.length > 0 || seen.size > 0)) openHeader();
      logTableauUsage(`tableau model=${model} json=${jsonMode} v${TABLEAU_LESSON_PROMPT_VERSION}`, outcome.usage);
      if (outcome.error) console.error(`[tableau] erreur dans le flux model=${model}:`, outcome.error);
      // Truncation only describes a lesson that reached the student: a cut attempt with no beat falls through to the fallback.
      if (delivered.length === 0) console.warn(`[tableau] flux terminé sans beat model=${model} json=${jsonMode} fin=${outcome.finishReason ?? "?"} ${received()}`);
      else if (outcome.finishReason === "length") truncated = true;
      return { kind: "ok" };
    } catch (error) {
      if (signal.aborted) return { kind: "aborted" };
      if (slow) console.warn(`[tableau] aucun beat en ${firstBeatMs} ms model=${model} json=${jsonMode} ${received()}: bascule`);
      else console.error(`[tableau] échec du flux model=${model} json=${jsonMode} ${received()}:`, error instanceof Error ? error.message : error);
      if (!repairer && held.length > 0) openHeader();
      return { kind: "failed" };
    } finally {
      clearTimeout(firstBeatTimer);
      signal.removeEventListener("abort", stop);
      deadlineAbort.signal.removeEventListener("abort", stop);
    }
  };

  try {
    let result = await attempt(TABLEAU_PRIMARY_MODEL, "json_schema", PRIMARY_FIRST_BEAT_MS);
    if (result.kind === "http-400" && delivered.length === 0) result = await attempt(TABLEAU_PRIMARY_MODEL, "json_object", PRIMARY_FIRST_BEAT_MS);
    if (delivered.length === 0 && result.kind !== "aborted" && !signal.aborted && !deadlineAbort.signal.aborted) {
      const freeTier = await reserveFreeTierCapacity();
      if (freeTier.allowed) {
        usedModel = null;
        result = await attempt(TABLEAU_FALLBACK_MODEL, "json_schema", FALLBACK_FIRST_BEAT_MS);
        if (result.kind === "http-400" && delivered.length === 0) result = await attempt(TABLEAU_FALLBACK_MODEL, "json_object", FALLBACK_FIRST_BEAT_MS);
      } else {
        console.warn("[tableau] plafond du palier gratuit atteint: pas de modèle de secours");
      }
    }
  } finally {
    clearTimeout(deadline);
  }

  if (delivered.length === 0) {
    await refund();
    // A student who left before the first line is not a failure.
    if (!signal.aborted) reportIncident("SLD-TABLEAU", { severity: "warning", route: "/api/tableau", title: "Board lesson not delivered, student refunded", code: "NO_LESSON", facts: { surface: body.surface, language: body.language }, userId: run.userId });
    emit({ t: "error", message: text.failed, retryable: true, refunded: true });
  } else {
    emit({ t: "done", beats: delivered.length, truncated });
  }
  run.close();

  const finalHeader = header as LessonHeader | null;
  console.log(
    `[tableau] surface=${body.surface} model=${usedModel ?? "?"} beats=${delivered.length} truncated=${truncated} kind=${run.kind}${refunded ? " refunded" : ""} aborted=${signal.aborted} ms=${Date.now() - startedAt}`
  );
  await finishTableauLesson(lessonId, { beats: delivered.length, model: delivered.length > 0 ? usedModel : null, title: finalHeader?.title ?? null });
  if (workspaceSlug) {
    const userMessageId = await userTurn;
    if (delivered.length > 0 && finalHeader) {
      const narration = buildNarrationMarkdown({ title: finalHeader.title, beats: delivered }, [], body.language);
      await saveCourseAssistantTurn(run.userId, workspaceSlug, narration, userMessageId);
    } else if (userMessageId !== null) {
      // Nothing reached the student: no lone question left in the course's conversation.
      await deleteCourseTurn(run.userId, userMessageId);
    }
  }
}

/** Replays a prototype lesson (the older format, still played for the chapters of the Studio) with realistic delays: no model, no quota, no history. */
function fixtureStream(id: "ic" | "ph", language: TableauLanguage, signal: AbortSignal): ReadableStream<Uint8Array> {
  const { lesson } = TABLEAU_FIXTURES[id];
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: TableauStreamEvent) => {
        if (!signal.aborted) controller.enqueue(encodeEvent(event));
      };
      try {
        emit({ t: "start" });
        await wait(600);
        const header = repairHeader(lesson, { question: lesson.title, language });
        const repairer = new TableauLessonRepairer(header);
        emit({ t: "meta", lessonId: null, title: header.title, subtitle: header.subtitle, outline: header.outline, lang: language, quota: null });
        let i = 0;
        for (const rawBeat of lesson.beats) {
          if (signal.aborted) break;
          await wait(i === 0 ? 900 : 250 + Math.round(Math.random() * 450));
          const beat = repairer.repairBeat(rawBeat);
          if (beat) emit({ t: "beat", i: i++, step: beat.step, say: beat.say, ops: beat.ops });
        }
        emit({ t: "done", beats: i, truncated: false });
      } finally {
        try {
          controller.close();
        } catch {
          // Cancelled by the client.
        }
      }
    },
  });
}
