import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants as fsConstants, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import ffmpegStaticPath from "ffmpeg-static";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { reservePlatformCapacity } from "@/lib/platform-spend-guard";
import { VOCAL_BUCKET, VOCAL_MAX_BYTES, isVocalKind, vocalPartPaths, type VocalKind } from "@/lib/vocal/shared";
import { VOCAL_NO_CONTENT, VOCAL_SYSTEM_PROMPT, buildVocalUserText } from "@/lib/vocal/prompt";
import { removeVocalAudio, type Supabase } from "@/lib/vocal/server";

/**
 * Vocal du prof — the background job behind app/api/vocal/process:
 *   Storage slices → SHA-256 (shared cache: a recording is only ever paid
 *   once) → ffmpeg (16 kHz mono, pauses out, ×1.65, 16 kb/s) → Google AI
 *   Studio only: free tier first, paid tier on 429 / 5xx → Markdown streamed
 *   into the row.
 * Any failure marks the job failed AND refunds it (counts_quota=false).
 */

/** Whole job, under the route's maxDuration (300 s). */
const RUN_BUDGET_MS = 280_000;
const FFMPEG_TIMEOUT_MS = 100_000;
/** 90 min of optimized audio ≈ 2 h 30 of class: bounds tokens, time and the inline payload (16 kb/s → ≤ 11 Mo). */
const MAX_PROCESSED_SECONDS = 90 * 60;
const MAX_OUTPUT_TOKENS = 28_000;
const FIRST_TOKEN_TIMEOUT_MS = 75_000;
/** A model that dies after writing this much keeps its text (flagged incomplete) instead of starting over. */
const KEEP_PARTIAL_CHARS = 6_000;
const SAVE_EVERY_MS = 2_500;
/** Google AI Studio free tier (GEMINI_API_KEY), lowest latency first: each model has its own free quota. */
const FREE_MODELS = ["gemini-2.5-flash-lite", "gemini-3.5-flash-lite"] as const;
/** Low-cost paid tier (GEMINI_PAID_API_KEY, a billing-enabled AI Studio key; VOCAL_PAID_MODEL overrides): only after a 429 / 5xx / timeout. */
const PAID_MODEL = "gemini-3.5-flash-lite";
/**
 * 16 kHz mono first (every later filter handles 1/6 of the samples), rumble
 * cut, pauses > 1 s dropped (0.35 s kept so speech stays natural; -36 dB
 * spares quiet questions from the back of the room), loud and quiet voices
 * evened out, then ×1.65 without changing pitch.
 */
const AUDIO_FILTER = [
  "aformat=sample_fmts=fltp:sample_rates=16000:channel_layouts=mono",
  "highpass=f=70",
  "silenceremove=start_periods=1:start_duration=0.2:start_threshold=-36dB:stop_periods=-1:stop_duration=1:stop_threshold=-36dB:stop_silence=0.35:detection=rms",
  "dynaudnorm=f=200:g=11:m=12",
  "atempo=1.65",
].join(",");

class VocalError extends Error {}

/** An upstream failure; retryable = quota (429) or availability (5xx, 404 retired model). Timeouts and network drops are retryable too. */
class UpstreamError extends Error {
  retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.retryable = retryable;
  }
}

interface JobRow {
  id: string;
  user_id: string;
  status: string;
  kind: string;
  topic: string | null;
  file_name: string | null;
  parts: number | null;
}

export async function runVocalJob(jobId: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  const deadline = Date.now() + RUN_BUDGET_MS;
  const { data: job } = await supabase
    .from("vocal_jobs")
    .select("id, user_id, status, kind, topic, file_name, parts")
    .eq("id", jobId)
    .maybeSingle<JobRow>();
  if (!job || job.status !== "processing") return;

  const touch = async (patch: Record<string, unknown>): Promise<void> => {
    await supabase.from("vocal_jobs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", jobId).eq("status", "processing");
  };
  let work: string | null = null;
  const files: string[] = [];

  try {
    await touch({ stage: "optimizing" });
    work = await fs.mkdtemp(path.join(os.tmpdir(), "vocal-"));
    const input = path.join(work, "source");
    const output = path.join(work, "optimized.mp3");
    files.push(input, output);

    const sha = await downloadTo(supabase, job, input);
    await touch({ audio_sha256: sha });
    if (await reuseCachedResult(supabase, jobId, sha)) return;

    const audio = await optimizeAudio(input, output, deadline);
    await fs.unlink(input).catch(() => undefined);
    await touch({ stage: "listening", source_seconds: audio.sourceSeconds, processed_seconds: audio.processedSeconds });
    const base64 = (await fs.readFile(output)).toString("base64");

    let lastSave = 0;
    const generated = await generateExplanation({
      kind: isVocalKind(job.kind) ? job.kind : "td",
      topic: job.topic,
      base64,
      deadline,
      onText: (text) => {
        const now = Date.now();
        if (now - lastSave < SAVE_EVERY_MS) return;
        lastSave = now;
        void touch({ stage: "writing", result_md: cleanResult(text) }).catch(() => undefined);
      },
    });

    let text = cleanResult(generated.text);
    if (text.length < 300 && text.includes(VOCAL_NO_CONTENT)) {
      throw new VocalError("Aucun contenu médical exploitable n'a été détecté dans cet audio.");
    }
    if (audio.truncated) text = noteAfterTitle(text, "> ⚠️ **التسجيل طويل بزاف:** تعالجت أوّل ساعتين و نص تقريباً من الحصة (الحد الأقصى).");
    if (generated.incomplete) text += "\n\n> ⚠️ **ملاحظة:** الشرح توقّف قبل النهاية (حدّ تقني) — الأجزاء لي فوق كاملين.";

    const now = new Date().toISOString();
    const { error } = await supabase
      .from("vocal_jobs")
      .update({ status: "done", stage: null, error: null, result_md: text, title: extractTitle(text) ?? job.file_name, model: generated.model, completed_at: now, updated_at: now })
      .eq("id", jobId)
      .eq("status", "processing");
    if (error) throw new Error(error.message);
  } catch (error) {
    const message = error instanceof VocalError ? error.message : "Erreur technique pendant l'analyse.";
    console.error(`[vocal] job ${jobId} failed:`, error instanceof Error ? error.message : error);
    await supabase
      .from("vocal_jobs")
      .update({ status: "failed", stage: null, error: `${message} Essai non décompté.`, counts_quota: false, charged_at: null, updated_at: new Date().toISOString() })
      .eq("id", jobId)
      .eq("status", "processing");
  } finally {
    for (const file of files) await fs.unlink(file).catch(() => undefined);
    if (work) await fs.rmdir(work).catch(() => undefined);
    await removeVocalAudio(supabase, job.user_id, job.id, job.parts);
  }
}

/** Slices → one file on disk, hashed on the way (the server hash is the only cache key ever written). */
async function downloadTo(supabase: Supabase, job: JobRow, file: string): Promise<string> {
  const paths = vocalPartPaths(job.user_id, job.id, job.parts ?? 0);
  if (!paths.length) throw new VocalError("Aucun audio reçu — renvoie le fichier.");
  const chunks: Buffer[] = new Array(paths.length);
  let next = 0;
  let total = 0;
  const worker = async () => {
    while (next < paths.length) {
      const index = next++;
      const { data, error } = await supabase.storage.from(VOCAL_BUCKET).download(paths[index]);
      if (error || !data) throw new VocalError("Une partie de l'audio est manquante — renvoie le fichier.");
      const chunk = Buffer.from(await data.arrayBuffer());
      total += chunk.length;
      if (total > VOCAL_MAX_BYTES) throw new VocalError("Fichier trop volumineux (maximum 100 Mo).");
      chunks[index] = chunk;
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, paths.length) }, worker));

  const hash = createHash("sha256");
  const handle = await fs.open(file, "w");
  try {
    for (const chunk of chunks) {
      hash.update(chunk);
      await handle.write(chunk);
    }
  } finally {
    await handle.close();
  }
  return hash.digest("hex");
}

/** Same bytes already explained (any student): copy, refund, done — no model call at all. */
async function reuseCachedResult(supabase: Supabase, jobId: string, sha: string): Promise<boolean> {
  const { data: hit } = await supabase
    .from("vocal_jobs")
    .select("title, result_md")
    .eq("audio_sha256", sha)
    .eq("status", "done")
    .neq("id", jobId)
    .not("result_md", "is", null)
    .order("completed_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ title: string | null; result_md: string | null }>();
  if (!hit?.result_md) return false;
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("vocal_jobs")
    .update({ status: "done", stage: null, title: hit.title, result_md: hit.result_md, model: "cache", counts_quota: false, charged_at: null, completed_at: now, updated_at: now })
    .eq("id", jobId)
    .eq("status", "processing");
  return !error;
}

interface OptimizedAudio {
  sourceSeconds: number | null;
  processedSeconds: number;
  truncated: boolean;
}

async function optimizeAudio(input: string, output: string, deadline: number): Promise<OptimizedAudio> {
  const timeout = Math.min(FFMPEG_TIMEOUT_MS, deadline - Date.now() - 90_000);
  if (timeout < 20_000) throw new VocalError("Le serveur est trop chargé — réessaie dans un instant.");
  const binary = await ffmpegBinary();
  const args = ["-hide_banner", "-nostdin", "-y", "-threads", "0", "-i", input, "-vn", "-sn", "-dn", "-map_metadata", "-1", "-af", AUDIO_FILTER, "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-compression_level", "9", "-b:a", "16k", "-threads", "0", "-t", String(MAX_PROCESSED_SECONDS), "-f", "mp3", output];
  const { code, stderr, timedOut } = await runProcess(binary, args, timeout);
  if (timedOut) throw new VocalError("Audio trop long à préparer — essaie un enregistrement plus court.");
  if (code !== 0) {
    console.error("[vocal] ffmpeg failed:", stderr.slice(-600));
    throw new VocalError("Audio illisible ou corrompu — vérifie le fichier (MP3, M4A, WAV…).");
  }
  const durations = clockValues(stderr, /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g);
  const times = clockValues(stderr, /time=\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g);
  const processed = times.length ? times[times.length - 1] : 0;
  if (processed < 20) throw new VocalError("Enregistrement trop court ou silencieux.");
  return {
    sourceSeconds: durations.length ? Math.round(durations[0]) : null,
    processedSeconds: Math.round(processed),
    truncated: processed >= MAX_PROCESSED_SECONDS - 5,
  };
}

function clockValues(text: string, pattern: RegExp): number[] {
  const values: number[] = [];
  for (const match of text.matchAll(pattern)) values.push(Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]));
  return values;
}

function runProcess(binary: string, args: string[], timeoutMs: number): Promise<{ code: number | null; stderr: string; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
      if (stderr.length > 120_000) stderr = stderr.slice(0, 20_000) + stderr.slice(-60_000);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      console.error("[vocal] ffmpeg spawn failed:", error.message);
      reject(new VocalError("Moteur audio indisponible sur le serveur."));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stderr, timedOut });
    });
  });
}

let resolvedBinary: string | null = null;

/** ffmpeg-static's binary (shipped with the route by next.config's outputFileTracingIncludes); copied to /tmp if it lost its exec bit. */
async function ffmpegBinary(): Promise<string> {
  if (resolvedBinary) return resolvedBinary;
  const candidates = [process.env.FFMPEG_PATH, ffmpegStaticPath, path.join(process.cwd(), "node_modules", "ffmpeg-static", "ffmpeg")].filter(
    (candidate): candidate is string => typeof candidate === "string" && candidate.length > 0
  );
  for (const candidate of candidates) {
    try {
      await fs.access(candidate, fsConstants.X_OK);
      resolvedBinary = candidate;
      return candidate;
    } catch {
      /* not executable here — try a copy */
    }
    try {
      await fs.access(candidate, fsConstants.R_OK);
      const copy = path.join(os.tmpdir(), "medart-ffmpeg");
      await fs.copyFile(candidate, copy);
      await fs.chmod(copy, 0o755);
      resolvedBinary = copy;
      return copy;
    } catch {
      /* next candidate */
    }
  }
  throw new VocalError("Moteur audio indisponible sur le serveur.");
}

interface Generated {
  text: string;
  model: string;
  incomplete: boolean;
}

/**
 * Google AI Studio only. Free tier first (GEMINI_API_KEY); the paid tier
 * (GEMINI_PAID_API_KEY) only when the free tier answered 429 / 5xx or timed
 * out — never after a bad request, a block or an empty answer (those fail the
 * job, refunded, without spending anything).
 */
async function generateExplanation(options: { kind: VocalKind; topic: string | null; base64: string; deadline: number; onText: (text: string) => void }): Promise<Generated> {
  const userText = buildVocalUserText(options.kind, options.topic);
  const freeKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || "";
  const paidKey = process.env.GEMINI_PAID_API_KEY || "";
  const routes: { model: string; key: string; paid: boolean }[] = [];
  if (freeKey && process.env.VOCAL_GEMINI !== "off") for (const model of FREE_MODELS) routes.push({ model, key: freeKey, paid: false });
  if (paidKey) routes.push({ model: process.env.VOCAL_PAID_MODEL || PAID_MODEL, key: paidKey, paid: true });

  const failures: string[] = [];
  let saturated = true;
  let paidAllowed = false; // the paid key only ever follows a free-tier 429 / 5xx / timeout
  for (const route of routes) {
    const label = route.paid ? `paid:${route.model}` : route.model;
    const budget = options.deadline - Date.now() - 6_000;
    if (budget < 40_000) {
      failures.push(`${label}: out of time`);
      break;
    }
    if (route.paid) {
      if (!paidAllowed) {
        failures.push("paid tier: skipped (no free-tier 429 / 5xx / timeout)");
        break;
      }
      const capacity = await reservePlatformCapacity().catch(() => ({ allowed: false }));
      if (!capacity.allowed) {
        failures.push("paid tier: platform capacity reached");
        break;
      }
    }
    const sink = { text: "" };
    try {
      const finish = await streamGemini(route.model, route.key, userText, options.base64, budget, sink, options.onText);
      const text = sink.text.trim();
      if (text.length >= 200 || text.includes(VOCAL_NO_CONTENT)) return { text, model: label, incomplete: finish === "length" };
      failures.push(`${label}: empty answer`);
      saturated = false;
      break;
    } catch (error) {
      failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      if (sink.text.trim().length >= KEEP_PARTIAL_CHARS) return { text: sink.text.trim(), model: label, incomplete: true };
      if (error instanceof UpstreamError && !error.retryable) {
        saturated = false;
        break;
      }
      // A 404 (retired model) only moves on to the next free model: it never unlocks the paid key.
      paidAllowed = !(error instanceof UpstreamError && error.message.startsWith("HTTP 404"));
    }
  }
  console.error("[vocal] no model answered:", failures.join(" | ") || "no Gemini key configured");
  throw new VocalError(saturated ? "Les modèles d'IA sont saturés en ce moment — réessaie dans quelques minutes." : "L'IA n'a pas pu analyser cet audio — réessaie ou vérifie le fichier.");
}

type ChunkReader = (json: unknown) => { text?: string; finish?: string | null; error?: string; code?: number };

function streamGemini(model: string, key: string, userText: string, base64: string, budgetMs: number, sink: { text: string }, onText: (text: string) => void) {
  // Thinking off (thinkingBudget 0) for the fastest first token; Gemini 3.x Flash-Lite answers 400 to a budget, so its lowest level instead.
  const thinkingConfig = model.startsWith("gemini-3") && model.includes("flash-lite") ? { thinkingLevel: "minimal" } : { thinkingBudget: 0 };
  return streamSse(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
    { "Content-Type": "application/json", "x-goog-api-key": key },
    {
      systemInstruction: { parts: [{ text: VOCAL_SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ inlineData: { mimeType: "audio/mp3", data: base64 } }, { text: userText }] }],
      generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, temperature: 0.35, thinkingConfig },
    },
    budgetMs,
    sink,
    onText,
    (json) => {
      const record = json as {
        error?: { message?: string; code?: number };
        promptFeedback?: { blockReason?: string };
        candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
      };
      if (record.error) return { error: record.error.message || "Gemini error", code: record.error.code };
      if (record.promptFeedback?.blockReason) return { error: `blocked: ${record.promptFeedback.blockReason}`, code: 400 };
      const candidate = record.candidates?.[0];
      const text = (candidate?.content?.parts ?? [])
        .filter((part) => !part.thought && typeof part.text === "string")
        .map((part) => part.text)
        .join("");
      return { text, finish: candidate?.finishReason ?? null };
    }
  );
}

/** One SSE stream, text appended to `sink` as it arrives. "length" = cut by the token cap (or no finish reason seen). */
async function streamSse(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  budgetMs: number,
  sink: { text: string },
  onText: (text: string) => void,
  read: ChunkReader
): Promise<"stop" | "length"> {
  const controller = new AbortController();
  const hardTimer = setTimeout(() => controller.abort(), budgetMs);
  const firstTokenTimer = setTimeout(() => {
    if (!sink.text) controller.abort();
  }, Math.min(FIRST_TOKEN_TIMEOUT_MS, budgetMs));
  try {
    const response = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: controller.signal });
    if (!response.ok || !response.body) {
      const detail = await response.text().catch(() => "");
      throw new UpstreamError(`HTTP ${response.status} ${detail.slice(0, 200)}`, response.status === 429 || response.status === 404 || response.status >= 500);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finish: string | null = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        let json: unknown;
        try {
          json = JSON.parse(payload);
        } catch {
          continue;
        }
        const chunk = read(json);
        if (chunk.error) throw new UpstreamError(chunk.error, chunk.code === 429 || (chunk.code ?? 0) >= 500);
        if (chunk.text) {
          sink.text += chunk.text;
          onText(sink.text);
        }
        if (chunk.finish) finish = chunk.finish;
      }
    }
    const reason = (finish ?? "").toUpperCase();
    if (reason === "STOP" || reason === "END_TURN") return "stop";
    if (!reason || reason === "MAX_TOKENS" || reason === "LENGTH") return "length";
    throw new UpstreamError(`finish ${finish}`, false);
  } finally {
    clearTimeout(hardTimer);
    clearTimeout(firstTokenTimer);
  }
}

function cleanResult(raw: string): string {
  let text = raw.trim().replace(/^```(?:markdown|md)?\s*\n/i, "").replace(/\n```\s*$/, "");
  const title = text.search(/^#\s/m);
  if (title > 0 && title < 400) text = text.slice(title);
  return text.trim();
}

function noteAfterTitle(markdown: string, note: string): string {
  const newline = markdown.indexOf("\n");
  return markdown.startsWith("#") && newline > 0 ? `${markdown.slice(0, newline)}\n\n${note}\n${markdown.slice(newline)}` : `${note}\n\n${markdown}`;
}

function extractTitle(markdown: string): string | null {
  const match = markdown.match(/^#\s+(.+)$/m);
  const title = match ? match[1].replace(/[*_`#>]/g, "").trim().slice(0, 160) : "";
  return title || null;
}
