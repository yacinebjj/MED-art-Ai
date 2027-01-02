import { NextResponse } from "next/server";
import { z } from "zod";
import { waitUntil } from "@vercel/functions";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { MODE_TABLEAU_ENABLED } from "@/lib/feature-flags";
import { refundTableauQuestion, reserveTableauQuestion } from "@/lib/subscription";
import { reserveFreeTierCapacity, reservePlatformCapacity } from "@/lib/platform-spend-guard";
import { callOpenRouter, OpenRouterError, type OpenRouterResponseFormat } from "@/lib/ai/openrouter";
import { TABLEAU_FALLBACK_MODEL, TABLEAU_PRIMARY_MODEL, TABLEAU_QUESTION_MAX_TOKENS, TABLEAU_REASONING } from "@/lib/ai/tableau/models";
import { TABLEAU_ANSWER_JSON_SCHEMA, repairAnswer } from "@/lib/ai/tableau/schema";
import { answerLanguage, buildAnswerMessages } from "@/lib/ai/tableau/prompt";
import { markupToPlain } from "@/lib/ai/tableau/text";
import { loadCourseExcerpts, readSourceCourseIds, saveCourseAssistantTurn, saveCourseUserTurn } from "@/lib/ai/tableau/server-store";
import type { TableauAnswer } from "@/lib/ai/tableau/types";

/**
 * Mode Tableau — answers one mic question asked during a lesson, as JSON.
 * At most 5 per lesson, on a lesson the student owns and started less than
 * 12 h ago (reserve_tableau_question, before any model call). A question never
 * uses a lesson unit; its slot is given back when both models failed.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// A detailed answer (TABLEAU_QUESTION_MAX_TOKENS): 55 s, then 50 s on the free fallback, both within maxDuration.
const PRIMARY_TIMEOUT_MS = 55_000;
const FALLBACK_TIMEOUT_MS = 50_000;

const bodySchema = z.object({
  lessonId: z.string().uuid(),
  question: z.string().trim().min(1).max(300),
  language: z.enum(["fr", "en"]),
  context: z.object({
    title: z.string().max(200),
    /** The headings already on the board. */
    parts: z.array(z.string().max(120)).max(24).optional(),
    /** Sent by a page opened before the continuous board: the names of its four parts. */
    outline: z.array(z.string().max(120)).max(4).optional(),
    spoken: z.string().max(1500),
  }),
  slug: z.string().trim().min(1).max(200).optional(),
  sourceCourseIds: z.array(z.unknown()).max(50).optional(),
});

const MESSAGES = {
  fr: {
    failed: "Je n'ai pas pu répondre à ta question. Elle n'a pas été décomptée : repose-la dans un instant.",
    capacity: "Le Mode Tableau est très demandé en ce moment. Ta question n'a pas été décomptée : repose-la un peu plus tard.",
  },
  en: {
    failed: "I couldn't answer your question. It was not counted: ask again in a moment.",
    capacity: "Mode Tableau is in high demand right now. Your question was not counted: ask again a little later.",
  },
} as const;

const SCHEMA_FORMAT: OpenRouterResponseFormat = { type: "json_schema", json_schema: { name: "tableau_answer", strict: true, schema: TABLEAU_ANSWER_JSON_SCHEMA } };
const OBJECT_FORMAT: OpenRouterResponseFormat = { type: "json_object" };

/** The JSON object in a reply (tolerates a code fence or text around it). */
function parseObject(reply: string): unknown {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(reply.slice(start, end + 1));
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  if (!MODE_TABLEAU_ENABLED) return NextResponse.json({ success: false, error: "Introuvable." }, { status: 404 });
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  const limit = await sharedRateLimit(`tableau-question:${user.id}`, RATE_LIMITS.ai);
  if (!limit.allowed) {
    return NextResponse.json(
      { success: false, error: "Trop de questions en peu de temps. Réessaie dans quelques minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(limit)) } }
    );
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "Corps de requête JSON invalide." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ success: false, error: "Requête invalide." }, { status: 400 });
  const body = parsed.data;
  const text = MESSAGES[body.language];
  // Answered in the question's own language (darija, Arabic, English, French), whatever the lesson's.
  const reply = answerLanguage(body.question, body.language);

  const gate = await reserveTableauQuestion(user.id, body.lessonId);
  if (!gate.allowed) {
    return NextResponse.json({ success: false, error: gate.reason, ...(gate.unavailable ? { unavailable: true } : {}) }, { status: gate.retryable || gate.unavailable ? 503 : 429 });
  }

  const capacity = await reservePlatformCapacity(undefined, body.language);
  if (!capacity.allowed) {
    await refundTableauQuestion(user.id, body.lessonId);
    return NextResponse.json({ success: false, error: capacity.reason || text.capacity }, { status: 503 });
  }

  const excerpts = body.slug
    ? await loadCourseExcerpts({
        userId: user.id,
        slug: body.slug,
        sourceCourseIds: readSourceCourseIds(body.sourceCourseIds),
        query: `${body.question}\n${body.context.title}`,
        broadHint: body.question,
      })
    : null;
  const messages = buildAnswerMessages({
    question: body.question,
    reply,
    lesson: { title: body.context.title, parts: body.context.parts ?? body.context.outline ?? [], spoken: body.context.spoken },
    courseExcerpts: excerpts,
  });

  const ask = async (model: string, timeoutMs: number): Promise<TableauAnswer | null> => {
    for (const responseFormat of [SCHEMA_FORMAT, OBJECT_FORMAT]) {
      try {
        // Thinking off (TABLEAU_REASONING): the student is waiting mid-lesson, and thinking would share the answer's token budget.
        const reply = await callOpenRouter(messages, { model, maxTokens: TABLEAU_QUESTION_MAX_TOKENS, bypassMock: true, responseFormat, reasoning: TABLEAU_REASONING, timeoutMs });
        const answer = repairAnswer(parseObject(reply), body.question);
        if (answer) return answer;
        console.warn(`[tableau/question] réponse inutilisable model=${model}`);
        return null;
      } catch (error) {
        // A provider that rejects the schema answers 400: retry once with plain JSON mode.
        if (error instanceof OpenRouterError && error.status === 400 && responseFormat === SCHEMA_FORMAT) continue;
        console.error(`[tableau/question] échec model=${model}:`, error instanceof Error ? error.message : error);
        return null;
      }
    }
    return null;
  };

  let answer = await ask(TABLEAU_PRIMARY_MODEL, PRIMARY_TIMEOUT_MS);
  if (!answer) {
    const freeTier = await reserveFreeTierCapacity();
    if (freeTier.allowed) answer = await ask(TABLEAU_FALLBACK_MODEL, FALLBACK_TIMEOUT_MS);
  }
  if (!answer) {
    await refundTableauQuestion(user.id, body.lessonId);
    return NextResponse.json({ success: false, error: text.failed, refunded: true }, { status: 502 });
  }

  answer.lang = reply.speech;

  if (body.slug) {
    const slug = body.slug;
    const reply = [answer.say, ...answer.lines.map((line) => `- ${markupToPlain(line.text)}`)].join("\n\n");
    waitUntil(
      (async () => {
        const userMessageId = await saveCourseUserTurn(user.id, slug, body.question);
        await saveCourseAssistantTurn(user.id, slug, reply, userMessageId);
      })()
    );
  }

  return NextResponse.json({ success: true, answer }, { headers: { "Cache-Control": "no-store" } });
}
