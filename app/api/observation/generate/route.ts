import { logActivity } from "@/lib/activity-log";
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { fetchOpenRouterWithRetry } from "@/lib/ai/openrouter";
import { RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { isFilled, templateFor } from "@/lib/observation/template";
import { OBSERVATION_MAX_TOKENS, OBSERVATION_SYSTEM_PROMPT, buildObservationUserMessage, sanitizeObservationValues } from "@/lib/observation/prompt";
import {
  OBSERVATION_FALLBACK_MODEL,
  OBSERVATION_PRIMARY_MODEL,
  OBSERVATION_PROVIDER,
  OBSERVATION_TEMPERATURE,
  estimateObservationCost,
} from "@/lib/observation/config";
import { OBS_STREAM_DONE, OBS_STREAM_ERROR, OBS_TRIAL_HEADER } from "@/lib/observation/stream-protocol";
import { refundObservation, reserveObservation } from "@/lib/subscription";
import { quotaBlockedResponse } from "@/lib/quota-response";

/**
 * Observation médicale — turns a student's bedside notes into the written
 * observation, streamed as plain text (see lib/observation/stream-protocol.ts
 * for how the stream ends). Self-contained: its own prompt, model routing and
 * stream handling; it shares only the authenticated-user lookup, the
 * per-student rate limiter, the hardened OpenRouter fetch and the plan gate
 * with the rest of the app.
 *
 * Plan gate (lib/subscription.ts reserveObservation): unlimited on a paid
 * plan; a free account gets ONE generation in its lifetime, reserved
 * atomically in the database before the model is called. That unit is given
 * back only when the student received nothing — the model could not be
 * reached, or the stream failed (or came back empty) before its first word.
 * Never when the student stops or leaves: they may have read it already.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A complete observation is 2,000–3,000 tokens: ~20–40 s on the primary
// model, more if OpenRouter has to fall back to another provider or model.
export const maxDuration = 120;

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const UPSTREAM_TIMEOUT_MS = 115_000;
/** The largest legitimate request (every field of a template at its cap) is well under this. */
const MAX_BODY_CHARS = 200_000;
/** Below this many filled fields (the setting aside) there is nothing to write up. */
const MIN_FILLED_FIELDS = 3;

const STRIP_MARKERS = new RegExp(`[${OBS_STREAM_DONE}${OBS_STREAM_ERROR}]`, "g");

function upstreamMessage(status: number): string {
  if (status === 429) return "Le service de rédaction est très sollicité. Réessaie dans une minute.";
  if (status === 400 || status === 413) return "L'observation est trop longue pour être rédigée d'un coup. Raccourcis les textes les plus longs.";
  return "La rédaction n'a pas pu démarrer. Réessaie dans un instant.";
}

interface UsageFrame {
  prompt_tokens?: number;
  completion_tokens?: number;
  cost?: number;
}

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Tu dois être connecté(e)." }, { status: 401 });
  }
  logActivity(user.id, "observation");

  const limit = await sharedRateLimit(`observation:${user.id}`, RATE_LIMITS.ai);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Trop d'observations générées d'un coup — patiente un instant." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(limit)) } }
    );
  }

  let body: { terrainId?: unknown; values?: unknown };
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_CHARS) {
      return NextResponse.json({ error: "L'observation est trop longue. Raccourcis les textes les plus longs." }, { status: 413 });
    }
    body = JSON.parse(raw) ?? {};
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  const template = typeof body.terrainId === "string" ? templateFor(body.terrainId) : null;
  if (!template) {
    return NextResponse.json({ error: "Terrain de stage inconnu." }, { status: 400 });
  }

  const values = sanitizeObservationValues(template, body.values);
  const filled = template.sections
    .filter((section) => section.part !== "cadre")
    .reduce((count, section) => count + section.fields.filter((field) => isFilled(values[field.id])).length, 0);
  if (filled < MIN_FILLED_FIELDS) {
    return NextResponse.json({ error: "Remplis au moins le motif, l'histoire de la maladie et quelques éléments d'examen." }, { status: 400 });
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.error("[observation] OPENROUTER_API_KEY manquante.");
    return NextResponse.json({ error: "La rédaction est momentanément indisponible." }, { status: 503 });
  }

  // Last check before the model is called: a refused or invalid request above never uses the free generation.
  const gate = await reserveObservation(user);
  if (!gate.allowed) return quotaBlockedResponse(gate);
  /** Tells the page this request touched the free observation, so it refreshes the account's usage. */
  const trialHeaders: Record<string, string> = gate.trial ? { [OBS_TRIAL_HEADER]: "1" } : {};
  let refunded = false;
  /** Gives the free generation back (once) — only while the student has received nothing. */
  const refundTrial = async () => {
    if (!gate.trial || refunded) return;
    refunded = true;
    await refundObservation(user.id);
  };

  const upstreamAbort = new AbortController();
  const timeout = setTimeout(() => upstreamAbort.abort(), UPSTREAM_TIMEOUT_MS);
  const startedAt = Date.now();

  let upstream: Response;
  try {
    upstream = await fetchOpenRouterWithRetry(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.APP_URL || "https://www.medartai.com",
        "X-Title": "Med Art AI",
      },
      body: JSON.stringify({
        models: [OBSERVATION_PRIMARY_MODEL, OBSERVATION_FALLBACK_MODEL],
        messages: [
          { role: "system", content: OBSERVATION_SYSTEM_PROMPT },
          { role: "user", content: buildObservationUserMessage(template, values) },
        ],
        max_tokens: OBSERVATION_MAX_TOKENS,
        temperature: OBSERVATION_TEMPERATURE,
        // Both models can think before answering: off, the observation is a
        // rewrite, not a puzzle (and it was evaluated that way).
        reasoning: { enabled: false },
        provider: OBSERVATION_PROVIDER,
        stream: true,
        stream_options: { include_usage: true },
        usage: { include: true },
      }),
      signal: upstreamAbort.signal,
    });
  } catch (error) {
    clearTimeout(timeout);
    const timedOut = error instanceof Error && error.name === "AbortError";
    console.error(`[observation] upstream ${timedOut ? "timeout" : "fetch failed"}`, timedOut ? "" : error);
    await refundTrial();
    return NextResponse.json({ error: upstreamMessage(timedOut ? 504 : 502) }, { status: timedOut ? 504 : 502, headers: trialHeaders });
  }

  if (!upstream.ok || !upstream.body) {
    clearTimeout(timeout);
    const detail = await upstream.text().catch(() => "");
    console.error(`[observation] upstream error ${upstream.status}`, detail.slice(0, 500));
    await refundTrial();
    return NextResponse.json({ error: upstreamMessage(upstream.status) }, { status: upstream.status === 429 ? 503 : 502, headers: trialHeaders });
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  let model = "";
  let finishReason = "";
  let usage: UsageFrame | null = null;
  let streamError = "";
  let ended = false;
  /** At least one word of the observation reached the student. */
  let delivered = false;

  const finish = (controller: ReadableStreamDefaultController<Uint8Array>, outcome: string) => {
    if (ended) return;
    ended = true;
    clearTimeout(timeout);
    if (outcome === "done") controller.enqueue(encoder.encode(OBS_STREAM_DONE));
    else controller.enqueue(encoder.encode(`${OBS_STREAM_ERROR}${outcome}`));
    controller.close();
    const promptTokens = usage?.prompt_tokens ?? 0;
    const completionTokens = usage?.completion_tokens ?? 0;
    const cost = typeof usage?.cost === "number" ? usage.cost : estimateObservationCost(model, promptTokens, completionTokens);
    console.log(
      `[observation] terrain=${template.terrain.id} model=${model || "?"} finish=${finishReason || "?"} prompt=${promptTokens} completion=${completionTokens} cost=$${cost === null ? "?" : cost.toFixed(6)}${typeof usage?.cost === "number" ? "" : " (estimate)"} ms=${Date.now() - startedAt}${gate.trial ? ` trial=${refunded ? "refunded" : "used"}` : ""}`
    );
  };

  /**
   * Ends the stream. A free generation that delivered nothing is given back
   * first — awaited while the stream is still open, so the function cannot be
   * frozen halfway through the refund.
   */
  const settle = async (controller: ReadableStreamDefaultController<Uint8Array>, outcome: string) => {
    if (ended) return;
    if (!delivered) await refundTrial();
    finish(controller, outcome);
  };

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      // Read until at least one text delta is ready (or the stream ends),
      // so every pull hands the browser something to render.
      for (;;) {
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await reader.read();
        } catch (error) {
          const timedOut = upstreamAbort.signal.aborted;
          console.error(`[observation] stream ${timedOut ? "timeout" : "read failed"}`, timedOut ? "" : error);
          await settle(controller, "La rédaction a été interrompue. Réessaie : tes notes sont conservées.");
          return;
        }
        if (chunk.done) {
          if (streamError) await settle(controller, "La rédaction a été interrompue. Réessaie : tes notes sont conservées.");
          else if (finishReason === "length") await settle(controller, "L'observation a dépassé la longueur maximale. Raccourcis les textes les plus longs et relance.");
          else await settle(controller, "done");
          return;
        }
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        let emitted = false;
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue; // ": OPENROUTER PROCESSING" keep-alives
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          let json: {
            model?: string;
            error?: { message?: string };
            usage?: UsageFrame;
            choices?: { delta?: { content?: unknown }; finish_reason?: string | null }[];
          };
          try {
            json = JSON.parse(payload);
          } catch {
            continue;
          }
          if (json.error) {
            streamError = json.error.message || "erreur";
            console.error("[observation] upstream error mid-stream", streamError.slice(0, 300));
          }
          if (json.model && !model) model = json.model;
          if (json.usage) usage = json.usage;
          const choice = json.choices?.[0];
          if (choice?.finish_reason) finishReason = choice.finish_reason;
          const delta = choice?.delta?.content;
          if (typeof delta === "string" && delta) {
            const clean = delta.replace(STRIP_MARKERS, "");
            if (clean) {
              controller.enqueue(encoder.encode(clean));
              emitted = true;
              delivered = true;
            }
          }
        }
        if (emitted) return;
      }
    },
    cancel() {
      // The student left or pressed "Arrêter": stop paying for tokens nobody reads.
      ended = true;
      clearTimeout(timeout);
      upstreamAbort.abort();
      reader.cancel().catch(() => undefined);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
      ...trialHeaders,
    },
  });
}
