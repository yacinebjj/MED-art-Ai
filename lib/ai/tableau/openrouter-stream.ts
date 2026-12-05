/**
 * Mode Tableau — the streamed lesson call to OpenRouter (server only).
 *
 * Uses the shared hardened fetch (fetchOpenRouterWithRetry) and reads only
 * `delta.content`: reasoning deltas are counted for the logs, never shown,
 * and the extractor skips a leaked <think> block before the JSON. Thinking is
 * switched off on every call (TABLEAU_REASONING): the primary model thinks by
 * default otherwise. Never sends temperature or top_p: with
 * provider.require_parameters a parameter a model does not list would leave
 * no provider.
 */
import { fetchOpenRouterWithRetry, OpenRouterError, type ChatMessageInput } from "@/lib/ai/openrouter";
import { TABLEAU_REASONING } from "./models";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

export type TableauJsonMode = "json_schema" | "json_object";

export async function requestTableauStream(options: {
  model: string;
  messages: ChatMessageInput[];
  maxTokens: number;
  jsonMode: TableauJsonMode;
  schemaName: string;
  schema: Record<string, unknown>;
  signal: AbortSignal;
}): Promise<Response> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new OpenRouterError("OPENROUTER_API_KEY n'est pas configurée sur le serveur.", 500);
  return fetchOpenRouterWithRetry(OPENROUTER_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.APP_URL || "http://localhost:3000",
      "X-Title": "Med Art AI",
    },
    body: JSON.stringify({
      model: options.model,
      messages: options.messages,
      max_tokens: options.maxTokens,
      reasoning: TABLEAU_REASONING,
      stream: true,
      response_format:
        options.jsonMode === "json_schema"
          ? { type: "json_schema", json_schema: { name: options.schemaName, strict: true, schema: options.schema } }
          : { type: "json_object" },
      provider: { require_parameters: true },
      usage: { include: true },
    }),
    signal: options.signal,
  });
}

export type TableauStreamOutcome = {
  finishReason: string | null;
  usage: unknown;
  /** An error the provider reported inside the stream. */
  error: string | null;
};

/** What a stream has carried so far. Updated as it is read, so an aborted read still reports it. */
export type TableauStreamProgress = { contentChars: number; reasoningChars: number };

type StreamChunk = {
  error?: { message?: unknown };
  usage?: unknown;
  choices?: { finish_reason?: unknown; delta?: { content?: unknown; reasoning?: unknown } }[];
};

/** Reads the SSE body, calling `onContent` for each content delta, until the stream ends. */
export async function readTableauStream(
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
    let chunk: StreamChunk;
    try {
      chunk = JSON.parse(payload) as StreamChunk;
    } catch {
      return;
    }
    if (chunk.error) outcome.error = typeof chunk.error.message === "string" ? chunk.error.message : "stream error";
    if (chunk.usage) outcome.usage = chunk.usage;
    const choice = chunk.choices?.[0];
    if (typeof choice?.finish_reason === "string") outcome.finishReason = choice.finish_reason;
    const reasoning = choice?.delta?.reasoning;
    if (progress && typeof reasoning === "string") progress.reasoningChars += reasoning.length;
    const content = choice?.delta?.content;
    if (typeof content === "string" && content) {
      if (progress) progress.contentChars += content.length;
      onContent(content);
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

/** Same log line as lib/ai/openrouter.ts's usage log, so the existing log searches find it. */
export function logTableauUsage(label: string, usage: unknown): void {
  if (!usage) {
    console.log(`[openrouter:usage] ${label} — aucune donnée d'usage retournée par OpenRouter.`);
    return;
  }
  console.log(`[openrouter:usage] ${label}:`, JSON.stringify(usage));
}
