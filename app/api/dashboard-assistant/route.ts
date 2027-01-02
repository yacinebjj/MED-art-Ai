import { logActivity } from "@/lib/activity-log";
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { OpenRouterError, CHAT_MODEL, ECONOMY_MODEL, type ChatMessageInput } from "@/lib/ai/openrouter";
import { COPILOT_HEDGE_MS, buildCopilotCandidates, withPaidFallbackBrevity } from "@/lib/ai/omni-routing";
import { RaceFailedError, raceFirstToken } from "@/lib/ai/first-token-race";
import { createCopilotTimer } from "@/lib/ai/copilot-timing";
import { isSmallTalk } from "@/lib/chat-intent";

// ── Vision (images in the assistant) ────────────────────────────────────
// Images go first to the free multimodal PRIMARY_FREE_OMNI, then (paid
// fallback) to ECONOMY_MODEL — the free text chain can't see them. The
// client downsizes to ~1568 px JPEG first; this cap keeps the whole JSON body
// under the platform's ~4.5 MB request ceiling.

const VISION_SYSTEM_ADDENDUM = `L'étudiant joint une IMAGE médicale (schéma, coupe histologique, ECG, radiographie, photo clinique, capture de QCM…). Analyse-la avec méthode :
1. Identifie ce que montre l'image (type d'examen / de document, structures ou éléments visibles).
2. Décris les éléments clés observés, précisément et sans extrapoler au-delà de ce qui est visible.
3. Donne l'interprétation la plus probable, puis les diagnostics différentiels pertinents et ce qui permettrait de trancher.
4. S'il s'agit d'un QCM, résous-le en justifiant chaque proposition.
5. Termine par les points à retenir pour l'examen.
Si l'image est illisible ou insuffisante, dis-le clairement plutôt que d'inventer. Rappelle, quand c'est une situation clinique réelle, que cela ne remplace pas l'avis d'un médecin.`;

type VisionPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
import { RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { reserveFreeTierCapacity, type PlatformCapacityResult } from "@/lib/platform-spend-guard";
import { premiumFallbackMayBeAvailable, refundAssistantAccess, reserveAssistantAccess, reservePremiumFallback, type AssistantAccess } from "@/lib/subscription";
import { refundFailedReply } from "@/lib/ai/reply-refund";
import { quotaBlockedResponse } from "@/lib/quota-response";
import { MODES_WITHOUT_PICTURES, isAssistantMode, isAssistantStyle } from "@/lib/assistant-modes";
import {
  buildAssistantSystemPrompt,
  DASHBOARD_ASSISTANT_SYSTEM_PROMPT,
  DASHBOARD_ASSISTANT_SYSTEM_PROMPT_DETAILED,
  DASHBOARD_ASSISTANT_SYSTEM_PROMPT_GEMINI,
} from "@/lib/ai/assistant-prompts";
import { MEDICAL_IMAGE_DIRECTIVE } from "@/lib/ai/medical-image-directive";
import { COPILOT_ATTACHMENT_DIRECTIVE, COPILOT_SVG_DIRECTIVE, copilotLanguageLock } from "@/lib/ai/copilot-brain";
import { conversationLanguage } from "@/lib/conversation-language";
import { NO_DRAWING_RULE, wantsDrawing, withoutDrawings } from "@/lib/ai/drawing-gate";
import { isSpokenLanguage } from "@/lib/voice/spoken-language";
import {
  GEMINI_HISTORY_BUDGET,
  NO_GEMINI_CANDIDATES,
  afterGeminiCandidate,
  geminiCopilotCandidates,
  geminiCopilotEnabled,
  imageMediaFromDataUrl,
  loadOwnPdf,
  withInnerAttempts,
  type GeminiMedia,
  type GeminiRequest,
  type InnerRaceRecord,
  GEMINI_COPILOT_MAX_TOKENS,
} from "@/lib/ai/copilot-gemini";
import { copilotImagesNote, openRouterAudioFormat, parseCopilotAudio, parseCopilotImages } from "@/lib/copilot-attachments";
import { compactSvgForHistory } from "@/lib/svg-blocks";
import { FREE_MODEL_HISTORY_BUDGET, PAID_FALLBACK_HISTORY_BUDGET, normalizeChatHistory, selectHistory, type SelectedHistory } from "@/lib/chat-history";
import { isReplyId } from "@/lib/copilot-background";
import { streamReplyInBackground } from "@/lib/copilot-background-store";
import { COPILOT_MESSAGE_MAX_CHARS } from "@/lib/chat-constants";
import { errorCode, reportIncident } from "@/lib/military/report";
import { plainFailure } from "@/lib/plain-failure";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Raised from 60 alongside MAX_OUTPUT_TOKENS below (1000 -> 8192) — a free-
// tier endpoint isn't necessarily prioritized the way a paid call is, so a
// genuinely long reply can take meaningfully longer to finish streaming.
// Without more wall-clock headroom here, Vercel's own function timeout
// could still cut a long reply off mid-stream even though MAX_OUTPUT_TOKENS
// itself would have allowed it to finish — same failure the token-side fix
// is meant to remove, just from the platform side instead of ours. 300 s
// (was 120 s) since 2026-11-09: the free models are now asked for exhaustive
// answers (lib/ai/answer-depth.ts), so a slower free endpoint may need more
// than two minutes to stream one — same value as
// app/api/courses/chat/route.ts; lib/copilot-reply-runner.ts's recovery
// windows follow it.
export const maxDuration = 300;

/**
 * Dashboard Assistant — a general-purpose chat surface for the dashboard
 * home (outside any course/module), distinct from app/api/assistant/route.ts
 * (the paid MedArt Assistant, Haiku-routed). Also distinct from
 * app/api/courses/chat/route.ts (the Workspace course chat) — that route
 * shares the exact same DeepSeek-then-free tiering logic (see its own header
 * comment) but is a separate feature with its own RAG/context and its own
 * share of the SAME account-wide free-tier request ceiling
 * (lib/platform-spend-guard.ts's reserveFreeTierCapacity).
 *
 * MODEL ROUTING — Omni-first since 2026-11-09 (product order; see
 * lib/ai/omni-routing.ts): every message, text or image, goes first to the
 * free multimodal PRIMARY_FREE_OMNI (12,288-token ceiling). Only if it fails
 * does a paid model answer — CHAT_MODEL for text, ECONOMY_MODEL for an image
 * — for a student whose plan grants it (reservePremiumFallback, which spends
 * one of the daily premium messages shared with app/api/courses/chat/route.ts
 * only then), capped at 500 tokens and asked for a short answer. A text
 * message then still has the rest of FREE_MODEL_CHAIN as a zero-cost
 * safety net.
 *
 * HEDGED since 2026-11-21 (see the race at the end of POST): the order is
 * the same, but a silent Omni no longer holds the student for 25 s before
 * the paid fallback is even asked — after COPILOT_HEDGE_MS the paid model
 * runs alongside it and the first to write answers. Every request logs where
 * its time went (`[copilot:timing]`, lib/ai/copilot-timing.ts).
 *
 * FREE_MODEL_CHAIN lives in lib/ai/openrouter.ts (shared with courses/chat
 * and lib/cache-prewarming.ts) — see that constant's own comment for the
 * live verification (2026-08-29) behind these exact ids.
 */
const MAX_MESSAGE_CHARS = COPILOT_MESSAGE_MAX_CHARS;
// History: the whole conversation since 2026-11-09 (product order, "Master
// Copilot Surgery") — no longer its last 20 messages. lib/chat-history.ts
// reads it and gives each model what its budget holds: the recent turns word
// for word, everything older as a condensed memory in the system prompt.

// Proactive Wikimedia images (lib/ai/medical-image-directive.ts, free models
// only) — never in MODES_WITHOUT_PICTURES: QCM and flashcards are formats of
// their own, and a progressive clinical case must not give its diagnosis away.
// "Importer un PDF" is text-only, so it works fine here. Bounded the same
// way app/api/assistant/route.ts bounds it.
const MAX_DOCUMENT_CHARS = 12000;
// Free-tier models are NOT run through this app's hybrid model router or
// reasoning-effort caps (lib/chat-model-routing.ts) — those exist to manage
// PAID per-token cost, which doesn't apply here at all, so there is no
// reason to cap this route's completion length for spend the way every
// paid route in this app does. Raised from 1000 to 8192, then to
// 12,288 on 2026-12-09, on explicit request — real students were seeing long,
// genuinely-needed explanations cut off mid-sentence (Arabic and Darija spend
// more tokens per word, and hidden reasoning counts too). Both models in
// FREE_MODEL_CHAIN support far more than this (verified live:
// nemotron-3.5-lightning up to 65,536 completion tokens, laguna-s-2.1 up to
// 32,768) — 12,288 is a deliberate, generous ceiling (~8,000 French words),
// not "as high as technically possible": a literal unbounded cap mostly just
// raises worst-case latency (see maxDuration above) without any real student
// needing more than this for a single reply.
const MAX_OUTPUT_TOKENS = 12_288;

// Paid fallback ceiling (CHAT_MODEL for text, ECONOMY_MODEL for an image):
// PAID_FALLBACK_MAX_TOKENS (800; 500 from 2026-11-09) — product order, short and
// cheap. It replaced the per-quick-action ceilings of 2026-10-12 (700-3000)
// and the 2500 of image questions; the answer is asked to be short on that
// path (withPaidFallbackBrevity) so it ends where it should. The free models
// keep MAX_OUTPUT_TOKENS above (no cost).

// 0.3, aligned on app/api/courses/chat/route.ts (was 0.5 here): same model,
// but medical answers need precision over variety — a lower temperature
// gives a more stable structure and fewer invented details. The free chain
// below also gets `reasoning: { effort: "low" }` like the course chat, so a
// reasoning model can't burn the output budget on hidden thinking and
// truncate the visible answer.
const ANSWER_TEMPERATURE = 0.3;

// Base persona, concise version (a paid fallback) — see
// DASHBOARD_ASSISTANT_SYSTEM_PROMPT's own comment in lib/ai/assistant-prompts.ts
// (modeled on the course chat's prompt). The free models get
// DASHBOARD_ASSISTANT_SYSTEM_PROMPT_DETAILED (see buildRequest below).
const SYSTEM_PROMPT = DASHBOARD_ASSISTANT_SYSTEM_PROMPT;

export async function POST(request: NextRequest) {
  const timer = createCopilotTimer("dashboard");
  const user = await getAuthenticatedUser();
  timer.mark("auth");
  if (!user) {
    return NextResponse.json({ error: "Tu dois être connecté(e)." }, { status: 401 });
  }
  logActivity(user.id, "copilot_dashboard");

  // Per-student throttle — separate from RATE_LIMITS.ai (shared by PAID
  // routes): this route has no per-student dollar budget to protect, only
  // the shared daily free-tier ceiling reserved below, which one student
  // alone must not be able to exhaust.
  const rl = await sharedRateLimit(`dashboard-assistant:${user.id}`, RATE_LIMITS.freeAssistant);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Trop de messages d'un coup — patiente quelques secondes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    return NextResponse.json({ error: plainFailure("request", error) }, { status: 400 });
  }

  const { message, history, messages: historyAlias, image, images, audio, document, mode, style, stepByStep, replyId, language, spokenLanguage } = (body ?? {}) as {
    message?: unknown;
    /** The conversation so far, oldest first: [{ role: "user" | "assistant", content }] (lib/chat-history.ts). */
    history?: unknown;
    /** The same, under the name most chat APIs use — read when `history` is absent. */
    messages?: unknown;
    /** The page's id for this reply: with it, the reply is carried on to its end if the student leaves, and kept for them to collect (lib/copilot-background.ts). */
    replyId?: unknown;
    language?: unknown;
    /** The language the message was dictated in (lib/voice/spoken-language.ts): validated, then the reply is locked to it. */
    spokenLanguage?: unknown;
    /** Quick-action chip / answer-style / step-by-step toggles from the assistant UI — each validated against a whitelist below (lib/assistant-modes.ts); an unknown value is ignored, never echoed into the prompt. */
    mode?: unknown;
    style?: unknown;
    stepByStep?: unknown;
    /** Inline images ({ dataUrl }, up to five; `image`: the older one-image form) — read by a free multimodal model only (see the vision branch below). */
    image?: unknown;
    images?: unknown;
    /** An audio file or voice note ({ dataUrl, fileName }, lib/copilot-attachments.ts): heard by Gemini, else by a multimodal OpenRouter model. */
    audio?: unknown;
    /** The extracted text ({ fileName, text }) — folded into the prompt like app/api/assistant/route.ts's own document support — and, for a PDF, its storage `path`: Gemini then reads the file itself. */
    document?: unknown;
  };

  if (typeof message !== "string" || !message.trim()) {
    return NextResponse.json({ error: "Le champ 'message' est requis." }, { status: 400 });
  }
  if (message.length > MAX_MESSAGE_CHARS) {
    return NextResponse.json(
      { error: `Ton message est trop long (${message.length} caractères, max ${MAX_MESSAGE_CHARS}). Raccourcis-le et réessaie.` },
      { status: 400 }
    );
  }
  const parsedImages = parseCopilotImages({ image, images });
  if (!parsedImages.ok) return NextResponse.json({ error: parsedImages.error }, { status: parsedImages.status });
  const imageDataUrls = parsedImages.dataUrls;
  const hasImages = imageDataUrls.length > 0;
  const imagesNote = copilotImagesNote(imageDataUrls.length);

  let audioClip: (GeminiMedia & { fileName: string }) | null = null;
  if (audio !== undefined) {
    const candidate = (audio ?? {}) as { dataUrl?: unknown; fileName?: unknown };
    const parsed = hasImages ? null : parseCopilotAudio(candidate.dataUrl);
    if (!parsed) {
      return NextResponse.json(
        { error: "Audio non pris en charge : un seul fichier par message, 2,5 Mo au plus (MP3, M4A, AAC, OGG, OPUS, WAV, WEBM ou FLAC)." },
        { status: 400 }
      );
    }
    audioClip = { ...parsed, fileName: typeof candidate.fileName === "string" ? candidate.fileName.slice(0, 200) : "audio" };
  }

  let documentAttachment: { fileName: string; text: string; path: string | null } | null = null;
  if (document !== undefined) {
    const candidate = document as { fileName?: unknown; text?: unknown; path?: unknown };
    if (typeof candidate.fileName !== "string" || typeof candidate.text !== "string") {
      return NextResponse.json({ error: "Document invalide." }, { status: 400 });
    }
    documentAttachment = {
      fileName: candidate.fileName.slice(0, 200),
      text: candidate.text.slice(0, MAX_DOCUMENT_CHARS),
      // Checked against the student's own folder by loadOwnPdf before anything is read.
      path: typeof candidate.path === "string" ? candidate.path : null,
    };
  }

  // The whole conversation, read once (lib/chat-history.ts): failed replies
  // and empty bubbles left out, student → Copilot turns alternating. A schema
  // the Copilot drew earlier travels as one line naming it, not as its code.
  const conversation = normalizeChatHistory(Array.isArray(history) ? history : historyAlias).map((turn) =>
    turn.role === "assistant" ? { ...turn, content: compactSvgForHistory(turn.content) } : turn
  );

  // Drawings only on request (lib/ai/drawing-gate.ts): no schema directive, a rule against them, and none let through to the student or the saved reply.
  const allowDrawings = wantsDrawing(message);
  const visible = (reply: ReadableStream<Uint8Array>) => (allowDrawings ? reply : reply.pipeThrough(withoutDrawings()));

  // Every successful answer goes out through here. With a reply id from the
  // page, the model's stream outlives the student's connection (an iPhone app
  // switch, a closed tab) and the reply waits for them in their sync store.
  // A reply that breaks off on the model's side gives its free message back.
  const deliver = (stream: ReadableStream<Uint8Array>, access: AssistantAccess) => {
    const reply = refundFailedReply(visible(stream), () => {
      reportIncident("SLD-COPILOT", { severity: "warning", route: "/api/dashboard-assistant", title: "Dashboard Copilot answer broke off before the end", code: "REPLY_BROKEN", userId: user.id });
      return refundAssistantAccess(user.id, access);
    });
    return new NextResponse(isReplyId(replyId) ? streamReplyInBackground(reply, { userId: user.id, replyId, language: language === "en" ? "en" : "fr" }) : reply, {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no", "Server-Timing": timer.serverTiming() },
    });
  };

  const promptOptions = {
    mode: isAssistantMode(mode) ? mode : undefined,
    style: isAssistantStyle(style) ? style : undefined,
    stepByStep: stepByStep === true,
  };
  // The strict language mirror, locked in code for every message (lib/ai/copilot-brain.ts): the language it was dictated in, else the one its words are written in,
  // else — for a short follow-up (« Plus de détail ») or a bare term — the conversation's (lib/conversation-language.ts), and only without one the app's English. Last word of the system prompt.
  const spoken = isSpokenLanguage(spokenLanguage);
  const replyLanguage = spoken ? spokenLanguage : conversationLanguage(message, conversation, language === "en" ? "en" : undefined);
  const closingRules = [allowDrawings ? "" : NO_DRAWING_RULE, replyLanguage ? copilotLanguageLock(replyLanguage, spoken) : ""].filter(Boolean).join("\n\n");

  // Dynamic system prompts (product order 2026-11-09, lib/ai/answer-depth.ts):
  // the same request in two versions, each sent only to the models it is
  // meant for — the DETAILED persona (exhaustive, no length limit, the depth
  // directive, and the proactive Wikimedia images) to the free models, the
  // CONCISE one (its length target, plus the short-answer note added at call
  // time) to a paid fallback. A quick action or a style the student chose is
  // added to both. The conversation travels as messages (the recent turns)
  // and, past the model's budget, as a condensed memory at the end of the
  // system prompt (lib/chat-history.ts). An image travels as an image_url
  // part on the student's last turn, with the vision method right after the
  // persona.
  // Gemini (`gemini` set) reads the student's files itself, as inline parts
  // on the last turn (lib/ai/copilot-gemini.ts): no image_url part, and no
  // extracted text when it has the PDF.
  const buildRequest = (basePrompt: string, conversationSlice: SelectedHistory, gemini: { nativePdf: boolean; hasMedia: boolean } | null = null): ChatMessageInput[] => {
    const systemPrompt = buildAssistantSystemPrompt(basePrompt, promptOptions);
    const request: ChatMessageInput[] = [
      { role: "system", content: [systemPrompt, conversationSlice.memory, closingRules].filter(Boolean).join("\n\n") },
      ...(documentAttachment && !gemini?.nativePdf
        ? [
            {
              role: "system" as const,
              content: `Voici le contenu extrait du document que l'étudiant vient d'importer ("${documentAttachment.fileName}") — utilise-le comme contexte pour répondre à sa question ci-dessous quand c'est pertinent :\n"""\n${documentAttachment.text}\n"""`,
            },
          ]
        : []),
      ...conversationSlice.recent.map((turn): ChatMessageInput => ({ role: turn.role, content: turn.content })),
      { role: "user", content: message },
    ];
    if (gemini) return gemini.hasMedia ? [request[0], { role: "system", content: COPILOT_ATTACHMENT_DIRECTIVE + imagesNote }, ...request.slice(1)] : request;
    if (audioClip) {
      return [
        request[0],
        { role: "system", content: COPILOT_ATTACHMENT_DIRECTIVE },
        ...request.slice(1, -1),
        {
          role: "user",
          content: [
            { type: "text", text: message },
            { type: "input_audio", input_audio: { data: audioClip.data, format: openRouterAudioFormat(audioClip.mimeType) } },
          ],
        } as unknown as ChatMessageInput,
      ];
    }
    if (!hasImages) return request;
    return [
      request[0],
      { role: "system", content: VISION_SYSTEM_ADDENDUM + imagesNote },
      ...request.slice(1, -1),
      {
        role: "user",
        content: [{ type: "text", text: message }, ...imageDataUrls.map((url): VisionPart => ({ type: "image_url", image_url: { url } }))] as VisionPart[],
      } as unknown as ChatMessageInput,
    ];
  };
  // Images: not for a question about the student's own image, nor in the quick actions of MODES_WITHOUT_PICTURES.
  const illustrate = !hasImages && !(promptOptions.mode && MODES_WITHOUT_PICTURES.has(promptOptions.mode));
  const freeModelMessages = buildRequest(
    illustrate ? `${DASHBOARD_ASSISTANT_SYSTEM_PROMPT_DETAILED}\n\n${MEDICAL_IMAGE_DIRECTIVE}` : DASHBOARD_ASSISTANT_SYSTEM_PROMPT_DETAILED,
    selectHistory(conversation, FREE_MODEL_HISTORY_BUDGET)
  );
  const paidModelMessages = buildRequest(SYSTEM_PROMPT, selectHistory(conversation, PAID_FALLBACK_HISTORY_BUDGET));

  // ── Gates, then the hedged model race (2026-11-21) ──────────────────────
  // The gates keep their order and their meaning, strictly one after the
  // other (each reserves a counter): the access gate (may this message be
  // sent, may a paid model stand in — monetization v2: free trial = 20
  // messages for life, then paywall; paid = 20 premium messages a day, spent
  // only when a paid model actually answers; small talk — lib/chat-intent.ts
  // — never worth a paid call; an image or an audio file always may), then
  // the shared external free-tier ceiling (reserveFreeTierCapacity's own
  // comment).
  //
  // GEMINI FIRST since 2026-12-11 (lib/ai/copilot-gemini.ts), when the server
  // holds its key: gemini-3.5-flash-lite (thinking "minimal"), then
  // gemini-3.8-flash (thinking off) once it has failed — never both at once —,
  // with the student's file read natively (image, PDF, audio). Behind them,
  // as one more candidate, the OpenRouter race below, unchanged; its
  // free-tier capacity is then only reserved if it starts.
  //
  // The OpenRouter race (lib/ai/first-token-race.ts, candidates in
  // lib/ai/omni-routing.ts's buildCopilotCandidates) is set up ALONGSIDE the
  // gates, each model opening as soon as its own gate said yes:
  //  1. PRIMARY_FREE_OMNI, for every message, text, image or audio (12,288
  //     tokens: free), the moment the free-tier capacity is reserved — never
  //     before: a free request counts against OpenRouter's account-wide limits
  //     even when cancelled.
  //  2. The paid model — CHAT_MODEL for text, ECONOMY_MODEL for an image or
  //     audio, 800 tokens, a short answer asked for — for a student whose plan
  //     grants it, as soon as Omni has failed OR after COPILOT_HEDGE_MS of Omni
  //     silence; the first of the two to write wins, the other is cancelled.
  //     The daily premium message is reserved only when the paid model is
  //     about to answer.
  //  3. Text only: FREE_MODEL_CHAIN, the zero-cost safety net, once every
  //     model before it has failed (or as a late net if they all stay silent).
  // A model erroring (saturation, a provider hiccup, a 429) is the EXPECTED,
  // routine case on free endpoints, not an exceptional one.
  // Images are read at zero cost, always: Gemini's free tier, then the free
  // Omni model — never the paid fallback (premium ineligible, so no paid
  // candidate is ever built for them, and no premium message is spent).
  const accessPromise = reserveAssistantAccess(user, { needsPremium: !hasImages && (Boolean(audioClip) || !isSmallTalk(message)) });
  // Reserved once: with the race when OpenRouter answers first, only when its race starts when it stands behind Gemini.
  const capacity: { promise: Promise<PlatformCapacityResult> | null } = { promise: null };
  const reserveCapacity = () => (capacity.promise ??= accessPromise.then((gate) => (gate.allowed ? reserveFreeTierCapacity() : { allowed: false })));
  let paidCommitRefused = false;
  const openRouterCandidates = () =>
    buildCopilotCandidates({
      freeMessages: freeModelMessages,
      paidMessages: withPaidFallbackBrevity(paidModelMessages),
      freeCapacity: reserveCapacity().then((result) => result.allowed, () => false),
      paidAllowed: accessPromise.then((gate) => premiumFallbackMayBeAvailable(gate), () => false),
      commitPaid: async () => {
        const reserved = await reservePremiumFallback(user, await accessPromise);
        if (!reserved) paidCommitRefused = true;
        return reserved;
      },
      // Gemini's hidden thinking capped (uncapped, it billed 965 reasoning tokens for one question, live 2026-10-12);
      // CHAT_MODEL (qwen3.7-flash) is a hybrid thinking model — reasoning switched OFF explicitly.
      paid: hasImages || audioClip ? { model: ECONOMY_MODEL, reasoning: { effort: "low" } } : { model: CHAT_MODEL, reasoning: { enabled: false } },
      temperature: ANSWER_TEMPERATURE,
      freeChainMaxTokens: MAX_OUTPUT_TOKENS,
      includeFreeChain: !hasImages && !audioClip,
      hedgeMs: COPILOT_HEDGE_MS,
    });

  const imageMedia = imageDataUrls.map((url) => imageMediaFromDataUrl(url));
  const fileAttached = Boolean(hasImages || audioClip || documentAttachment?.path);
  const inner: { record: InnerRaceRecord | null } = { record: null };
  // A GIF stays with the OpenRouter models: Gemini does not read that type inline.
  const geminiCandidates =
    geminiCopilotEnabled() && imageMedia.every(Boolean)
      ? geminiCopilotCandidates({
          label: "dashboard",
          request: (documentAttachment?.path ? loadOwnPdf(documentAttachment.path, user.id) : Promise.resolve(null)).then((pdf): GeminiRequest => {
            const media = [...imageMedia, audioClip ? { mimeType: audioClip.mimeType, data: audioClip.data } : null, pdf].filter((m): m is GeminiMedia => m !== null);
            // Schemas (COPILOT_SVG_DIRECTIVE) wherever images may go, and for a question about the student's own file.
            const drawSchemas = !(promptOptions.mode && MODES_WITHOUT_PICTURES.has(promptOptions.mode));
            const prompt = [DASHBOARD_ASSISTANT_SYSTEM_PROMPT_GEMINI, illustrate ? MEDICAL_IMAGE_DIRECTIVE : "", drawSchemas && allowDrawings ? COPILOT_SVG_DIRECTIVE : ""].filter(Boolean).join("\n\n");
            return { messages: buildRequest(prompt, selectHistory(conversation, GEMINI_HISTORY_BUDGET), { nativePdf: pdf !== null, hasMedia: media.length > 0 }), media, language: replyLanguage ?? undefined };
          }),
          maxTokens: GEMINI_COPILOT_MAX_TOKENS,
          gate: accessPromise.then((gate) => gate.allowed, () => false),
          hasFile: fileAttached,
        })
      : NO_GEMINI_CANDIDATES;
  const race = raceFirstToken(
    geminiCandidates.first.length > 0
      ? [
          ...geminiCandidates.first,
          afterGeminiCandidate({
            build: openRouterCandidates,
            hasFile: fileAttached,
            record: (record) => {
              inner.record = record;
            },
          }),
          ...geminiCandidates.last,
        ]
      : openRouterCandidates()
  );

  let access: AssistantAccess;
  try {
    access = await accessPromise;
  } catch (error) {
    race.abort();
    throw error;
  }
  timer.mark("access");
  if (!access.allowed) {
    race.abort();
    timer.log("quota-blocked");
    return quotaBlockedResponse(access);
  }
  const reservedCapacity = capacity.promise ? await capacity.promise : null;
  if (reservedCapacity) timer.mark("capacity");

  try {
    const outcome = await race.promise;
    timer.mark("first_token");
    timer.log(`ok:${outcome.label}${inner.record?.label ? `/${inner.record.label}` : ""}`, withInnerAttempts(outcome.attempts, inner.record));
    return deliver(outcome.stream, access);
  } catch (error) {
    const lastError = error instanceof RaceFailedError ? error.lastError : error;
    timer.mark("failed");
    timer.log("all-failed", error instanceof RaceFailedError ? withInnerAttempts(error.attempts, inner.record) : undefined);
    // No answer: the free message counted by the gate is given back, whatever the reason below.
    await refundAssistantAccess(user.id, access);
    const undelivered = (kind: string) =>
      reportIncident("SLD-COPILOT", { severity: "warning", route: "/api/dashboard-assistant", title: "Dashboard Copilot answer not delivered, no engine could reply", code: errorCode(lastError), facts: { message: kind }, userId: user.id });

    if (hasImages) {
      undelivered("image");
      // No free text model can stand in for an image (and no paid one reads them).
      console.error("[dashboard-assistant] Analyse d'image échouée:", lastError instanceof Error ? lastError.message : lastError);
      return NextResponse.json(
        { error: imageDataUrls.length > 1 ? "L'analyse des images n'a pas pu aboutir. Réessaie dans un instant." : "L'analyse de l'image n'a pas pu aboutir. Réessaie dans un instant." },
        { status: 502 }
      );
    }
    if (audioClip) {
      // Nor for an audio file.
      console.error("[dashboard-assistant] Analyse audio échouée:", lastError instanceof Error ? lastError.message : lastError);
      if (access.premiumEligible && access.dailySub && (paidCommitRefused || !premiumFallbackMayBeAvailable(access))) {
        return NextResponse.json(
          { error: "Tu as utilisé toutes tes analyses avancées du jour (audio compris). Elles se rechargent demain — tu peux continuer en texte d'ici là." },
          { status: 429 }
        );
      }
      undelivered("audio");
      return NextResponse.json({ error: "L'écoute de l'audio n'a pas pu aboutir. Réessaie dans un instant." }, { status: 502 });
    }

    undelivered("text");
    const capacityResult = reservedCapacity ?? (capacity.promise ? await capacity.promise.catch(() => null) : null);
    if (capacityResult && !capacityResult.allowed) {
      return NextResponse.json({ error: capacityResult.reason }, { status: 503 });
    }

    // Gemini, Omni, the paid fallback (when granted) and every free model
    // failed — the ONLY case the student sees an error. A paid model is never
    // called past the one fallback its plan grants.
    const status = upstreamStatus(lastError);
    console.error("[dashboard-assistant] Tous les modèles gratuits ont échoué:", lastError instanceof Error ? lastError.message : lastError);
    return NextResponse.json(
      { error: "L'assistant gratuit est momentanément indisponible (forte demande) — réessaie dans une minute." },
      { status: status >= 400 && status < 600 ? status : 503 }
    );
  }
}

/** The HTTP status a failed model call carried (OpenRouterError, or the race's own timeout / empty-stream errors), 503 otherwise. */
function upstreamStatus(error: unknown): number {
  if (error instanceof OpenRouterError) return error.status;
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : 503;
}
