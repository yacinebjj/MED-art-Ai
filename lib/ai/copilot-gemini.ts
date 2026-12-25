/**
 * The Copilots' first models: Google's Gemini API, called from the server
 * (server only: imported by app/api/dashboard-assistant and
 * app/api/courses/chat, never by a client component).
 *
 *  1. gemini-3.5-flash-lite with thinking at its minimum (thinkingLevel
 *     "minimal"; this model answers 400 to a thinkingBudget): the fastest first
 *     word and the lightest use of the free tier's quotas.
 *  2. gemini-3.8-flash with thinking off (thinkingBudget 0), only once the
 *     first has failed: a 429 quota, a server error, a refused key, a stream
 *     that errors, ends empty or stays silent.
 *  3. Then the routes' OpenRouter race, unchanged (lib/ai/omni-routing.ts), as
 *     one more candidate (afterGeminiCandidate).
 *
 * Keys: the free project's (geminiFreeApiKey: GEMINI_FREE_API_KEY) runs 1 and
 * 2; the billed Tier 1 key (geminiApiKey: GEMINI_API_KEY) only runs them
 * again AFTER the OpenRouter race, as the last resort (or as a late net when
 * nothing has written a word for a long while; GEMINI_PAID_FALLBACK=off: never).
 * Without a free key, 1 and 2 run on the Tier 1 key, before OpenRouter, as
 * before.
 *
 * Free tier, so frugal: never two Gemini calls for one message at once (the
 * second model only starts once the first has failed), and a model that
 * answered 429, refused the key or is down is held for a while on that key
 * (holdAfter): during that time it is skipped without a request, so one
 * exhausted quota does not cost every student a failed call first.
 *
 * The keys come from the server environment only: never a NEXT_PUBLIC_
 * variable, never in the repository, never logged, never sent to the page.
 * Without any key the routes keep their OpenRouter race as before.
 *
 * The student's file (an image, a PDF or audio: lib/copilot-attachments.ts)
 * travels as an inlineData part on their last turn, read by the model itself.
 */
import type { ChatMessageInput } from "@/lib/ai/openrouter";
import type { HistoryBudget } from "@/lib/chat-history";
import { RaceFailedError, raceFirstToken, type FirstTokenCandidate, type RaceAttempt } from "@/lib/ai/first-token-race";
import { GEMINI_MODELS_URL, SAFETY_SETTINGS, geminiApiKey, geminiFreeApiKey, geminiPaidFallbackEnabled, logGeminiUsage, readGeminiStream } from "@/lib/ai/tableau/gemini-stream";
import type { SpokenLanguage } from "@/lib/voice/spoken-language";
import { createReplyCleaner } from "@/lib/strip-reasoning";
import { isOwnPdfPath } from "@/lib/copilot-attachments";
import { SOURCE_FILES_BUCKET } from "@/lib/course-source-storage";
import { MAX_UPLOAD_FILE_BYTES } from "@/lib/upload-limits";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { reportIncident } from "@/lib/military/report";

export const COPILOT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const COPILOT_GEMINI_FALLBACK_MODEL = "gemini-3.8-flash";

/** A file as Gemini reads it: its type and its bytes in base64. */
export type GeminiMedia = { mimeType: string; data: string };

/**
 * How much of the conversation Gemini is sent: the paid fallback's frugal
 * window (lib/chat-history.ts), not the free OpenRouter models' 120,000
 * characters — the free tier counts input tokens per minute.
 */
export const GEMINI_HISTORY_BUDGET: HistoryBudget = { verbatimChars: 32_000, turnChars: 12_000, memoryChars: 8_000 };

/** Which key a Copilot call uses: the free project's, or the billed Tier 1 key (the last resort). */
type GeminiTier = "free" | "paid";

function copilotKey(tier: GeminiTier): string | null {
  if (tier === "free") return geminiFreeApiKey();
  return geminiPaidFallbackEnabled() ? geminiApiKey() : null;
}

/**
 * Whether the Copilots call Gemini: a server key is set, and the Copilot
 * switch is not off (COPILOT_GEMINI=off sends them straight back to their
 * OpenRouter race, without touching Cours au Tableau Live's use of the key).
 */
export function geminiCopilotEnabled(): boolean {
  return (copilotKey("free") !== null || copilotKey("paid") !== null) && process.env.COPILOT_GEMINI?.trim().toLowerCase() !== "off";
}

/** Image types Gemini reads inline (a GIF is left to the OpenRouter models). */
const GEMINI_IMAGE_TYPES: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", jpg: "image/jpeg", webp: "image/webp" };

/** A base64 image data URL (already validated by the route) as an inline part, or null when Gemini cannot read its type. */
export function imageMediaFromDataUrl(dataUrl: string): GeminiMedia | null {
  const match = /^data:image\/([a-z]+);base64,([A-Za-z0-9+/]+=*)$/i.exec(dataUrl);
  const mimeType = match ? GEMINI_IMAGE_TYPES[match[1].toLowerCase()] : undefined;
  return match && mimeType ? { mimeType, data: match[2] } : null;
}

export class GeminiCopilotError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Flash-Lite refuses a thinking budget (400): its lowest level instead. Flash: thinking off. */
function thinkingConfig(model: string): { thinkingLevel: "minimal" } | { thinkingBudget: number } {
  return model.includes("flash-lite") ? { thinkingLevel: "minimal" } : { thinkingBudget: 0 };
}

// ── Holds: a model that cannot answer is skipped for a while ──────────────
// Per server instance (no shared store needed: at worst each instance makes
// one failed call before it holds the model too).
const holds = new Map<string, number>();
const MIN_HOLD_MS = 5_000;
const MAX_HOLD_MS = 60 * 60_000;
const KEY_OR_MODEL_HOLD_MS = 15 * 60_000;
const DAILY_QUOTA_HOLD_MS = 15 * 60_000;
const SERVER_ERROR_HOLD_MS = 10_000;

function isHeld(model: string): boolean {
  const until = holds.get(model);
  if (until === undefined) return false;
  if (until > Date.now()) return true;
  holds.delete(model);
  return false;
}

function hold(model: string, ms: number, why: string): void {
  const clamped = Math.min(Math.max(ms, MIN_HOLD_MS), MAX_HOLD_MS);
  const until = Date.now() + clamped;
  if (until <= (holds.get(model) ?? 0)) return;
  holds.set(model, until);
  console.warn(`[copilot:gemini] ${model} mis en pause ${Math.round(clamped / 1000)} s (${why}).`);
}

/** After a refused call: how long the model is skipped. A 400 about this request alone holds nothing. */
function holdAfter(model: string, status: number, detail: string): void {
  if (status === 429) {
    const delay = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(detail);
    const perDay = /PerDay/i.test(detail);
    const ms = delay ? Number(delay[1]) * 1000 : 60_000;
    hold(model, perDay ? Math.max(ms, DAILY_QUOTA_HOLD_MS) : ms, perDay ? "quota du jour" : "quota");
  } else if (status === 401 || status === 403 || status === 404 || (status === 400 && /API_KEY_INVALID|API key not valid/i.test(detail))) {
    hold(model, KEY_OR_MODEL_HOLD_MS, `HTTP ${status}`);
    reportIncident("SLD-SUPPLY", { severity: "warning", route: "lib/ai/copilot-gemini", title: "Primary Copilot engine refuses our key or its model, the Copilots run on their support engines", code: `HTTP_${status}`, facts: { provider: "google", model } });
  } else if (status >= 500) {
    hold(model, SERVER_ERROR_HOLD_MS, `HTTP ${status}`);
  }
}

// ── Request ───────────────────────────────────────────────────────────────
type GeminiPart = { text: string } | { inlineData: GeminiMedia };
type GeminiContent = { role: "user" | "model"; parts: GeminiPart[] };

function plain(content: ChatMessageInput["content"]): string {
  if (typeof content === "string") return content;
  return content.map((block) => (typeof block.text === "string" ? block.text : "")).join("");
}

/**
 * The generateContent body for the Copilot: the system messages joined into
 * systemInstruction, the turns as user / model contents (two turns in a row
 * from the same side merged, a leading model turn dropped), the files first on
 * the student's last turn. No temperature: Gemini 3 models are tuned for their
 * default.
 */
export function geminiRequestBody(messages: ChatMessageInput[], media: GeminiMedia[], model: string, maxTokens: number) {
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => plain(m.content).trim())
    .filter(Boolean)
    .join("\n\n");
  const contents: GeminiContent[] = [];
  for (const message of messages) {
    if (message.role === "system") continue;
    const text = plain(message.content);
    if (!text.trim()) continue;
    const role = message.role === "assistant" ? "model" : "user";
    const previous = contents[contents.length - 1];
    if (previous && previous.role === role) previous.parts.push({ text });
    else contents.push({ role, parts: [{ text }] });
  }
  while (contents.length > 0 && contents[0].role === "model") contents.shift();
  const last = contents[contents.length - 1];
  if (media.length > 0 && last?.role === "user") last.parts.unshift(...media.map((m): GeminiPart => ({ inlineData: m })));
  return {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents,
    generationConfig: { maxOutputTokens: maxTokens, thinkingConfig: thinkingConfig(model) },
    safetySettings: SAFETY_SETTINGS,
  };
}

// ── Stream ────────────────────────────────────────────────────────────────
/** A whole answer never streams longer than this (the routes have 300 s in all). */
const GEMINI_REQUEST_TIMEOUT_MS = 240_000;

/** Finish reasons that cut an answer short, with the line the student sees then. */
const CUT_SHORT: Record<string, string> = {
  length: "_(Réponse coupée par la limite de longueur : écris « continue » pour la suite.)_",
  safety: "_(Réponse interrompue par le filtre du modèle : reformule ta question si besoin.)_",
  recitation: "_(Réponse interrompue par le modèle : reformule ta question si besoin.)_",
  blocklist: "_(Réponse interrompue par le filtre du modèle : reformule ta question si besoin.)_",
  prohibited_content: "_(Réponse interrompue par le filtre du modèle : reformule ta question si besoin.)_",
  spii: "_(Réponse interrompue par le filtre du modèle : reformule ta question si besoin.)_",
  other: "_(Réponse interrompue par le modèle : redemande la suite si besoin.)_",
};

/** The same notes in the reply's locked language (French otherwise). */
const CUT_SHORT_IN: Record<Exclude<SpokenLanguage, "fr">, { length: string; other: string }> = {
  en: { length: "_(Reply cut at the length limit: write “continue” for the rest.)_", other: "_(Reply interrupted by the model: rephrase your question if needed.)_" },
  ar: { length: "_(توقّفت الإجابة عند حدّ الطول: اكتب « تابع » لإكمالها.)_", other: "_(أوقف النموذج الإجابة: أعد صياغة سؤالك إن لزم.)_" },
  dz: { length: "_(الجواب حبس عند الحد تاع الطول: اكتب « كمّل » باش نكمّلك.)_", other: "_(الموديل حبس الجواب: عاود اكتب سؤالك بطريقة أخرى إذا لزم.)_" },
};

function cutShortNote(reason: string, language: SpokenLanguage | undefined): string | undefined {
  const french = CUT_SHORT[reason];
  if (!french || !language || language === "fr") return french;
  return reason === "length" ? CUT_SHORT_IN[language].length : CUT_SHORT_IN[language].other;
}

/** An answer cut inside a code block (a schema being drawn) gets its fence closed before the note. */
function closingFence(text: string): string {
  const fences = text.match(/^\s{0,3}```/gm);
  return fences && fences.length % 2 === 1 ? "\n```\n" : "";
}

/** One Copilot request for Gemini: its messages and the student's files (a PDF may still be loading from storage). */
export interface GeminiRequest {
  messages: ChatMessageInput[];
  media: GeminiMedia[];
  /** The language the reply is locked to (lib/ai/copilot-brain.ts copilotLanguageLock): a cut-short note is written in it. */
  language?: SpokenLanguage;
}

/**
 * Both Copilots' ceiling on Gemini: twice the free models' — the longest
 * answer that still streams to its end inside GEMINI_REQUEST_TIMEOUT_MS and
 * the routes' 300 s at Flash-Lite speed (the models allow 65,536).
 */
export const GEMINI_COPILOT_MAX_TOKENS = 24_576;

interface GeminiCallInput {
  /** Log label: the route. */
  label: string;
  /** Never rejects (the routes build it from loaders that resolve null on failure). */
  request: Promise<GeminiRequest>;
  maxTokens: number;
}

async function openGeminiStream(tier: GeminiTier, model: string, input: GeminiCallInput, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const apiKey = copilotKey(tier);
  if (!apiKey) throw new GeminiCopilotError("Gemini n'est pas configuré sur le serveur.", 503);
  // Held per key: the free project's exhausted quota never holds the Tier 1 key, and the reverse.
  const held = `${tier}:${model}`;
  if (isHeld(held)) throw new GeminiCopilotError(`${model} est en pause (quota ou erreur récente).`, 429);
  const { messages, media, language } = await input.request;
  if (signal.aborted) throw new GeminiCopilotError("Appel annulé.", 499);

  // One controller for the whole call: the race's signal (this model lost, or the request was refused), the client leaving, or the time limit.
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  const deadline = setTimeout(abort, GEMINI_REQUEST_TIMEOUT_MS);
  const release = () => {
    clearTimeout(deadline);
    signal.removeEventListener("abort", abort);
  };

  const startedAt = Date.now();
  let response: Response;
  try {
    response = await fetch(`${GEMINI_MODELS_URL}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(geminiRequestBody(messages, media, model, input.maxTokens)),
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (error) {
    release();
    throw error;
  }
  if (!response.ok || !response.body) {
    release();
    const detail = await response.text().catch(() => "");
    holdAfter(held, response.status, detail);
    console.error(`[copilot:gemini] ${input.label} ${tier} ${model} HTTP ${response.status} ms=${Date.now() - startedAt}:`, detail.replace(/\s+/g, " ").slice(0, 300));
    throw new GeminiCopilotError(`Gemini ${model} a répondu ${response.status}.`, response.status || 502);
  }

  const body = response.body;
  const encoder = new TextEncoder();
  let cancelled = false;
  let written = "";
  const source = new ReadableStream<Uint8Array>({
    start(stream) {
      void readGeminiStream(body, (text) => {
        if (cancelled) return;
        written += text;
        stream.enqueue(encoder.encode(text));
      }).then(
        (outcome) => {
          release();
          logGeminiUsage(`copilot ${input.label} ${tier} model=${model} ms=${Date.now() - startedAt} finish=${outcome.finishReason ?? "-"}`, model, outcome.usage);
          if (cancelled) return;
          if (!written.trim()) {
            stream.error(new GeminiCopilotError(outcome.error ?? `Gemini ${model} n'a rien écrit (${outcome.finishReason ?? "fin inattendue"}).`, 502));
            return;
          }
          const note = outcome.finishReason ? cutShortNote(outcome.finishReason, language) : undefined;
          if (note) stream.enqueue(encoder.encode(`${closingFence(written)}\n\n${note}`));
          stream.close();
        },
        (error) => {
          release();
          if (!cancelled) stream.error(error);
        }
      );
    },
    cancel() {
      cancelled = true;
      release();
      controller.abort();
    },
  });
  return source.pipeThrough(createReplyCleaner());
}

// ── Candidates for lib/ai/first-token-race.ts ─────────────────────────────
/** A start time that never comes: the candidate only runs when the one before it has failed. */
function promotionOnly(): Promise<number> {
  return new Promise<number>(() => undefined);
}

export interface GeminiCopilotInput extends GeminiCallInput {
  /** May this message be answered at all (the route's access gate)? Gemini is never called before it says yes. */
  gate: Promise<boolean>;
  /** A file is joined: the model reads it before its first word, so it gets more time. */
  hasFile: boolean;
}

/** Gemini's candidates around the routes' OpenRouter race: `first` before it, `last` after it. */
export interface GeminiCopilotCandidates {
  first: FirstTokenCandidate[];
  last: FirstTokenCandidate[];
}

export const NO_GEMINI_CANDIDATES: GeminiCopilotCandidates = { first: [], last: [] };

/** Past this long without a word, the Tier 1 key joins as a late net (nothing free has answered). */
const PAID_LATE_NET_MS = 30_000;
const PAID_LATE_NET_FILE_MS = 90_000;

/**
 * Flash-Lite at once, then Flash once Flash-Lite has failed — on the free key;
 * the same two on the Tier 1 key after the OpenRouter race. Without a free
 * key: the Tier 1 pair first, as before. None without any key.
 */
export function geminiCopilotCandidates(input: GeminiCopilotInput): GeminiCopilotCandidates {
  if (!geminiCopilotEnabled()) return NO_GEMINI_CANDIDATES;
  // Read only by a model that runs: a held model or a refused message never awaits it.
  input.request.catch(() => undefined);
  const pair = (tier: GeminiTier, startAfterMs: number, suffix: string): FirstTokenCandidate[] => [
    {
      label: `gemini-lite${suffix}`,
      startAfterMs,
      firstTokenTimeoutMs: input.hasFile ? 40_000 : 12_000,
      gate: input.gate,
      open: (signal) => openGeminiStream(tier, COPILOT_GEMINI_MODEL, input, signal),
    },
    {
      label: `gemini-flash${suffix}`,
      startAfterMs: promotionOnly(),
      firstTokenTimeoutMs: input.hasFile ? 45_000 : 15_000,
      gate: input.gate,
      open: (signal) => openGeminiStream(tier, COPILOT_GEMINI_FALLBACK_MODEL, input, signal),
    },
  ];
  const paid = copilotKey("paid") !== null;
  if (copilotKey("free") === null) return { first: pair("paid", 0, ""), last: [] };
  return { first: pair("free", 0, ""), last: paid ? pair("paid", input.hasFile ? PAID_LATE_NET_FILE_MS : PAID_LATE_NET_MS, "-t1") : [] };
}

/** The inner race's result, kept for the route's log line. */
export interface InnerRaceRecord {
  label: string | null;
  attempts: RaceAttempt[];
}

/** A text message whose Gemini models are still silent after this long also gets the OpenRouter race, as a late safety net. */
const OPENROUTER_LATE_NET_MS = 20_000;

/**
 * The routes' OpenRouter race as ONE more candidate after Gemini: started when
 * both Gemini models have failed, or, for a message without a file, as a late
 * safety net when they stay silent (OPENROUTER_LATE_NET_MS; a file takes Gemini
 * longer to read, and its OpenRouter models are paid). `build` is only called
 * then, so the free-tier capacity it reserves is never spent on a message
 * Gemini answered. An inner failure rethrows the inner race's last error (its
 * status included).
 */
export function afterGeminiCandidate(options: {
  build: () => FirstTokenCandidate[];
  hasFile: boolean;
  record: (record: InnerRaceRecord) => void;
}): FirstTokenCandidate {
  return {
    label: "openrouter",
    startAfterMs: options.hasFile ? promotionOnly() : OPENROUTER_LATE_NET_MS,
    // The inner race has its own per-model limits; this only bounds the whole.
    firstTokenTimeoutMs: 120_000,
    open: async (signal) => {
      const inner = raceFirstToken(options.build());
      const abort = () => inner.abort();
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
      try {
        const outcome = await inner.promise;
        options.record({ label: outcome.label, attempts: outcome.attempts });
        return outcome.stream;
      } catch (error) {
        if (error instanceof RaceFailedError) {
          options.record({ label: null, attempts: error.attempts });
          throw error.lastError ?? error;
        }
        throw error;
      } finally {
        signal.removeEventListener("abort", abort);
      }
    },
  };
}

/** The outer race's attempts with the inner race's in place of its "openrouter" entry, on the same clock. */
export function withInnerAttempts(outer: RaceAttempt[], inner: InnerRaceRecord | null): RaceAttempt[] {
  if (!inner) return outer;
  const host = outer.find((a) => a.label === "openrouter");
  const offset = host?.startedAtMs ?? 0;
  const shift = (ms: number | null) => (ms === null ? null : ms + offset);
  return [
    ...outer.filter((a) => a !== host),
    ...inner.attempts.map((a) => ({ ...a, label: `or:${a.label}`, startedAtMs: shift(a.startedAtMs), settledAtMs: shift(a.settledAtMs) })),
  ];
}

// ── Files ─────────────────────────────────────────────────────────────────
/**
 * The PDF a student uploaded (lib/upload-client.ts), read from storage for
 * Gemini: only under their own folder, within the upload ceiling, and only a
 * real PDF. null on any doubt (the route then keeps the extracted text).
 */
export async function loadOwnPdf(path: unknown, userId: string): Promise<GeminiMedia | null> {
  if (!isOwnPdfPath(path, userId) || !isSupabaseConfigured()) return null;
  try {
    const { data, error } = await getSupabaseAdmin().storage.from(SOURCE_FILES_BUCKET).download(path);
    if (error || !data || data.size > MAX_UPLOAD_FILE_BYTES) return null;
    const bytes = Buffer.from(await data.arrayBuffer());
    if (!bytes.subarray(0, 1024).includes("%PDF-")) return null;
    return { mimeType: "application/pdf", data: bytes.toString("base64") };
  } catch (error) {
    console.error("[copilot:gemini] Lecture du PDF impossible:", error instanceof Error ? error.message : error);
    return null;
  }
}
