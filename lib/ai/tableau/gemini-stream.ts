/**
 * Cours au Tableau Live — the streamed chapter call to Google's Gemini API
 * (server only: imported by app/api/studio/live/route.ts, never by a client
 * component).
 *
 * The key comes from the server environment only (GEMINI_API_KEY, or
 * GOOGLE_AI_API_KEY / GOOGLE_GENERATIVE_AI_API_KEY): never a NEXT_PUBLIC_
 * variable, never in the repository, never logged. Without it the route keeps
 * its OpenRouter chain unchanged.
 *
 * Plain REST + SSE, mirroring ./openrouter-stream.ts so the route reads both
 * the same way:
 *  - thinking off (thinkingBudget 0, or thinkingLevel "minimal" where a model
 *    refuses a budget): no hidden tokens before the first beat, only the
 *    visible output is billed;
 *  - JSON mode without a schema: the shared extractor and repairer already
 *    accept any deviation, and a long union schema only slows the first token;
 *  - safety thresholds set for medical teaching: anatomy, pharmacology,
 *    toxicology, sexual health or psychiatry must never be cut, while hate and
 *    harassment stay filtered at high probability. A blocked or recited answer
 *    ends the stream without beats, and the route moves to its next model.
 */
import type { ChatMessageInput } from "@/lib/ai/openrouter";
import type { TableauGeminiThinking } from "./models";
import type { TableauStreamOutcome, TableauStreamProgress } from "./openrouter-stream";

export const GEMINI_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models";

/** The server-side key — the billed (Tier 1) project's — or null when Gemini is not configured. */
export function geminiApiKey(): string | null {
  for (const name of ["GEMINI_API_KEY", "GOOGLE_AI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY"] as const) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return null;
}

/**
 * The free project's key (GEMINI_FREE_API_KEY: a Google AI Studio project
 * without billing), or null. The Copilots and Vocal try it first and keep
 * geminiApiKey() as their last resort; without it they use geminiApiKey() as
 * before.
 */
export function geminiFreeApiKey(): string | null {
  const value = process.env.GEMINI_FREE_API_KEY?.trim();
  return value ? value : null;
}

/** GEMINI_PAID_FALLBACK=off: the Copilots and Vocal never use the billed key (Cours au Tableau Live and receipts still do). */
export function geminiPaidFallbackEnabled(): boolean {
  return process.env.GEMINI_PAID_FALLBACK?.trim().toLowerCase() !== "off";
}

export const SAFETY_SETTINGS = [
  { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_ONLY_HIGH" },
  { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_ONLY_HIGH" },
  { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
] as const;

function plain(content: ChatMessageInput["content"]): string {
  return typeof content === "string" ? content : content.map((block) => block.text).join("");
}

export async function requestGeminiStream(options: {
  model: string;
  messages: ChatMessageInput[];
  maxTokens: number;
  thinking: TableauGeminiThinking;
  temperature: number;
  signal: AbortSignal;
}): Promise<Response> {
  const apiKey = geminiApiKey();
  if (!apiKey) throw new Error("GEMINI_API_KEY n'est pas configurée sur le serveur.");
  const system = options.messages
    .filter((m) => m.role === "system")
    .map((m) => plain(m.content))
    .join("\n\n");
  const contents = options.messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: plain(m.content) }] }));
  return fetch(`${GEMINI_MODELS_URL}/${encodeURIComponent(options.model)}:streamGenerateContent?alt=sse`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      contents,
      generationConfig: {
        maxOutputTokens: options.maxTokens,
        temperature: options.temperature,
        responseMimeType: "application/json",
        thinkingConfig: options.thinking,
      },
      safetySettings: SAFETY_SETTINGS,
    }),
    signal: options.signal,
    cache: "no-store",
  });
}

type GeminiChunk = {
  error?: { message?: unknown; status?: unknown };
  promptFeedback?: { blockReason?: unknown };
  usageMetadata?: unknown;
  candidates?: { finishReason?: unknown; content?: { parts?: { text?: unknown; thought?: unknown }[] } }[];
};

/** Gemini's finish reasons, in the OpenRouter words the route already reads ("length": cut by the token cap). */
function finishWord(reason: string): string {
  if (reason === "MAX_TOKENS") return "length";
  if (reason === "STOP") return "stop";
  return reason.toLowerCase();
}

/** Reads the SSE body, calling `onContent` for each visible text part, until the stream ends. */
export async function readGeminiStream(
  body: ReadableStream<Uint8Array>,
  onContent: (text: string) => void,
  progress?: TableauStreamProgress
): Promise<TableauStreamOutcome> {
  const outcome: TableauStreamOutcome = { finishReason: null, usage: null, error: null };
  const decoder = new TextDecoder();
  let buffer = "";
  const handle = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let chunk: GeminiChunk;
    try {
      chunk = JSON.parse(payload) as GeminiChunk;
    } catch {
      return;
    }
    if (chunk.error) outcome.error = typeof chunk.error.message === "string" ? chunk.error.message : "stream error";
    if (typeof chunk.promptFeedback?.blockReason === "string") {
      outcome.error = `blocked: ${chunk.promptFeedback.blockReason}`;
      outcome.finishReason = "blocked";
    }
    if (chunk.usageMetadata) outcome.usage = chunk.usageMetadata;
    const candidate = chunk.candidates?.[0];
    if (typeof candidate?.finishReason === "string") outcome.finishReason = finishWord(candidate.finishReason);
    for (const part of candidate?.content?.parts ?? []) {
      if (typeof part.text !== "string" || !part.text) continue;
      if (part.thought === true) {
        if (progress) progress.reasoningChars += part.text.length;
        continue;
      }
      if (progress) progress.contentChars += part.text.length;
      onContent(part.text);
    }
  };
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) handle(line);
  }
  buffer += decoder.decode();
  if (buffer) handle(buffer);
  return outcome;
}

/** Public list prices (USD per million tokens, standard paid tier from 2027), for the cost estimate in the logs only. */
const PRICES: Record<string, { input: number; output: number }> = {
  "gemini-3.8-flash": { input: 1.5, output: 7.5 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
};

/** One log line per call, with the tokens Gemini reports and an estimated cost. */
export function logGeminiUsage(label: string, model: string, usage: unknown): void {
  if (!usage || typeof usage !== "object") {
    console.log(`[gemini:usage] ${label} — aucune donnée d'usage retournée par Gemini.`);
    return;
  }
  const u = usage as { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; totalTokenCount?: number };
  const price = PRICES[model];
  const input = u.promptTokenCount ?? 0;
  const output = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
  const cost = price ? (input * price.input + output * price.output) / 1_000_000 : null;
  console.log(`[gemini:usage] ${label}:`, JSON.stringify({ ...u, ...(cost !== null ? { estimated_cost_usd: Number(cost.toFixed(5)) } : {}) }));
}
