import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants as fsConstants, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import ffmpegStaticPath from "ffmpeg-static";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { geminiApiKey, geminiFreeApiKey, geminiPaidFallbackEnabled } from "@/lib/ai/tableau/gemini-stream";
import { reservePlatformCapacity } from "@/lib/platform-spend-guard";
import { VOCAL_BUCKET, VOCAL_MAX_BYTES, isVocalKind, vocalPartPaths, type VocalKind } from "@/lib/vocal/shared";
import { VOCAL_NO_CONTENT, VOCAL_NO_SPEECH, VOCAL_SYSTEM_PROMPT, VOCAL_TRANSCRIBE_PROMPT, buildTranscribeUserText, buildVocalUserText } from "@/lib/vocal/prompt";
import { VOCAL_RESULT_VERSION, removeVocalAudio, type Supabase } from "@/lib/vocal/server";
import { errorCode, reportIncident } from "@/lib/military/report";
import { failureOf, withFailure } from "@/lib/ai/failure-cause";

/**
 * Vocal du prof — the background job behind app/api/vocal/process:
 *   Storage slices → SHA-256 (shared cache: a recording is only ever paid
 *   once) → ffmpeg (16 kHz mono, levels evened out — nothing cut, nothing sped
 *   up) in parts of ≤ 30 min → each part transcribed word for word, in
 *   parallel (paced to the free tier's tokens per minute) → the Darija
 *   explanation written from that transcript alone → explanation + full
 *   transcript into the row.
 * Google AI Studio only: the free project's key first (GEMINI_FREE_API_KEY);
 * the billed Tier 1 key (GEMINI_API_KEY) only after a free-tier 429 / 5xx /
 * timeout — or alone while no free key is set —, only for a recording it can
 * finish, and never beyond MAX_COST_USD for the whole recording.
 * Any failure marks the job failed AND refunds it (counts_quota=false).
 */

/** Whole job, under the route's maxDuration (300 s). */
const RUN_BUDGET_MS = 280_000;
const FFMPEG_TIMEOUT_MS = 100_000;
/** Time kept for the explanation once the transcript is in. */
const WRITE_RESERVE_MS = 60_000;
/** 2 h 30 of class at most (the rest is cut, with a note). */
const MAX_AUDIO_SECONDS = 150 * 60;
/** Parts transcribed separately and in parallel: short audio keeps the model word for word, and each request stays small (32 kb/s → ≤ 7 Mo). */
const PART_SECONDS = 30 * 60;
const MAX_OUTPUT_TOKENS = 28_000;
/** Transcript room per minute of audio (dense French / Darija lecturing runs ~250-350 tokens a minute). */
const TRANSCRIPT_TOKENS_PER_MINUTE = 500;
const FIRST_TOKEN_TIMEOUT_MS = 75_000;
/** A model that dies after writing this much of the explanation keeps its text (flagged incomplete) instead of starting over. */
const KEEP_PARTIAL_CHARS = 6_000;
const SAVE_EVERY_MS = 2_500;
/** Fewer intelligible words than this in the whole recording: nothing to explain (fails, refunded). */
const MIN_HEARD_WORDS = 5;
/** The free project (GEMINI_FREE_API_KEY): 3.5 Flash-Lite, then 2.5 Flash-Lite where the project still has it (its own free quota). */
const FREE_MODELS = ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"] as const;
/** The billed Tier 1 key (GEMINI_API_KEY), cheapest output first; VOCAL_PAID_MODEL replaces the list. */
const PAID_MODELS = ["gemini-2.5-flash-lite", "gemini-3.5-flash-lite"] as const;
/** Audio tokens one job starts per minute: the free project allows 250K a minute per model, shared with the Copilots. */
const PART_TOKENS_PER_MINUTE = 180_000;
/** A free-tier per-minute 429 that clears within this is waited out once (a daily quota never is). */
const MAX_RETRY_WAIT_MS = 45_000;
/** Hard ceiling, in USD, on what one recording may cost on the paid key (the free tier costs nothing). */
const MAX_COST_USD = (() => {
  const value = Number(process.env.VOCAL_MAX_COST_USD);
  return process.env.VOCAL_MAX_COST_USD && Number.isFinite(value) && value >= 0 ? value : 0.02;
})();
/** Gemini API paid tier (standard), USD per 1M tokens. Models not listed are priced high so the ceiling still holds. */
const PRICES: Record<string, { text: number; audio: number; output: number }> = {
  "gemini-2.5-flash-lite": { text: 0.1, audio: 0.3, output: 0.4 },
  "gemini-3.5-flash-lite": { text: 0.3, audio: 0.3, output: 2.5 },
};
const UNKNOWN_PRICE = { text: 1, audio: 2, output: 10 };
/** Gemini counts audio at 32 tokens per second. */
const AUDIO_TOKENS_PER_SECOND = 32;
/**
 * What the model hears: 16 kHz mono, rumble cut, levels evened out slowly (a
 * far, soft professor comes up by as much as +26 dB without the room noise
 * pumping). Nothing is removed and nothing is sped up: every word reaches the
 * model. silencedetect only measures (the audio passes through it untouched).
 */
const AUDIO_FILTER = [
  "aformat=sample_fmts=fltp:sample_rates=16000:channel_layouts=mono",
  "highpass=f=70",
  "silencedetect=n=-70dB:d=2",
  "dynaudnorm=f=500:g=31:p=0.9:m=20",
].join(",");

class VocalError extends Error {
  /** `ours`: the server or the AI failed, not the recording (told to « AI military chat », /admin). */
  constructor(message: string, readonly ours = false) {
    super(message);
  }
}

/** An upstream failure; retryable = quota (429) or availability (5xx, 404 retired model). Timeouts and network drops are retryable too. */
class UpstreamError extends Error {
  retryable: boolean;
  /** A per-minute quota's own retry delay (never set for a daily quota). */
  retryAfterMs?: number;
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

/** What the paid key has cost this recording so far (reserved before each call, settled from the usage Gemini reports), and the paid models allowed for it. */
interface Spend {
  usd: number;
  /** The paid models that can finish the whole recording within MAX_COST_USD (set once its length is known). */
  paidModels: string[];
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
  const spend: Spend = { usd: 0, paidModels: [] };

  try {
    await touch({ stage: "optimizing" });
    work = await fs.mkdtemp(path.join(os.tmpdir(), "vocal-"));
    const input = path.join(work, "source");

    const sha = await downloadTo(supabase, job, input);
    await touch({ audio_sha256: sha });
    if (await reuseCachedResult(supabase, jobId, sha)) return;

    let lastSave = 0;
    const result = await transcribeAndExplain({
      input,
      work,
      kind: isVocalKind(job.kind) ? job.kind : "td",
      topic: job.topic,
      deadline,
      spend,
      onStage: (stage, extra) => touch({ stage, ...extra }),
      onText: (text) => {
        const now = Date.now();
        if (now - lastSave < SAVE_EVERY_MS) return;
        lastSave = now;
        void touch({ stage: "writing", result_md: cleanResult(text) }).catch(() => undefined);
      },
    });
    console.log(`[vocal] job ${jobId}: ${Math.round(result.processedSeconds / 60)} min in ${result.parts} part(s) → ${result.model}, paid spend $${spend.usd.toFixed(4)}`);

    const now = new Date().toISOString();
    const { error } = await supabase
      .from("vocal_jobs")
      .update({ status: "done", stage: null, error: null, result_md: result.text, title: extractTitle(result.text) ?? job.file_name, model: result.model, completed_at: now, updated_at: now })
      .eq("id", jobId)
      .eq("status", "processing");
    if (error) throw new Error(error.message);
  } catch (error) {
    const message = error instanceof VocalError ? error.message : "Erreur technique pendant l'analyse.";
    console.error(`[vocal] job ${jobId} failed:`, error instanceof Error ? error.message : error);
    if (!(error instanceof VocalError) || error.ours) {
      reportIncident("SLD-INTAKE", { severity: "warning", route: "lib/vocal/pipeline", title: "Voice recording not processed, attempt not counted", code: error instanceof VocalError ? "ENGINE_UNAVAILABLE" : errorCode(error), facts: { stage: "recording", ...failureOf(error) }, userId: job.user_id });
    }
    // The launch is given back only when the paid key cost nothing (1e-6: rounding left by refunded reservations).
    await supabase
      .from("vocal_jobs")
      .update({ status: "failed", stage: null, error: `${message} Essai non décompté.`, counts_quota: false, charged_at: null, ...((error instanceof VocalError && !error.ours) || spend.usd > 1e-6 ? {} : { claimed_at: null }), updated_at: new Date().toISOString() })
      .eq("id", jobId)
      .eq("status", "processing");
  } finally {
    if (work) await fs.rm(work, { recursive: true, force: true }).catch(() => undefined);
    await removeVocalAudio(supabase, job.user_id, job.id, job.parts);
  }
}

export interface Explained {
  /** Explanation + full transcript (Markdown). */
  text: string;
  /** VOCAL_RESULT_VERSION + the models that listened > the model that wrote. */
  model: string;
  sourceSeconds: number | null;
  processedSeconds: number;
  parts: number;
}

/**
 * The recording on disk → the student's document. No database in here (runVocalJob owns the row):
 * prepare the audio, transcribe every part word for word, then write the explanation from that text.
 */
export async function transcribeAndExplain(options: {
  input: string;
  work: string;
  kind: VocalKind;
  topic: string | null;
  deadline: number;
  spend: Spend;
  onStage: (stage: "listening" | "writing", extra?: Record<string, unknown>) => Promise<void>;
  onText: (text: string) => void;
}): Promise<Explained> {
  const audio = await prepareAudio(options.input, options.work, options.deadline);
  await fs.unlink(options.input).catch(() => undefined);
  await options.onStage("listening", { source_seconds: audio.sourceSeconds, processed_seconds: Math.round(audio.processedSeconds) });
  // The paid key only for a recording it can finish within the ceiling: never a partial spend on a job that can't complete.
  options.spend.paidModels = paidFinishers(audio);

  const heard = await transcribeParts(audio.parts, options.deadline - WRITE_RESERVE_MS, options.spend);
  const transcript = heard.texts.filter(Boolean).join("\n\n");
  const words = countWords(transcript);
  if (words < MIN_HEARD_WORDS) {
    throw new VocalError("Aucune parole intelligible n'a été détectée dans cet enregistrement (silence, bruit ou fichier abîmé).");
  }

  await options.onStage("writing");
  const generated = await callGemini({
    what: "explanation",
    system: VOCAL_SYSTEM_PROMPT,
    parts: [{ text: buildVocalUserText(options.kind, options.topic, transcript) }],
    audioTokens: 0,
    textTokens: Math.ceil((VOCAL_SYSTEM_PROMPT.length + transcript.length) / 2) + 500,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    minPaidOutputTokens: 4_000,
    transcription: false,
    deadline: options.deadline,
    minBudgetMs: 40_000,
    keepPartialChars: KEEP_PARTIAL_CHARS,
    spend: options.spend,
    accept: (text) => text.length >= 200 || text.includes(VOCAL_NO_CONTENT),
    onText: options.onText,
  });

  let text = cleanResult(generated.text);
  if (text.length < 300 && text.includes(VOCAL_NO_CONTENT)) {
    throw new VocalError("Aucun contenu médical exploitable n'a été détecté dans cet audio.");
  }
  const inaudible = (transcript.match(/\[inaudible\]/g) ?? []).length;
  if (inaudible >= 5 && inaudible * 6 > words) {
    text = noteAfterTitle(text, "> ⚠️ **بزاف ديال المقاطع ما تسمعوش مليح** — تكتبو [inaudible] و ما تخترع حتى كلمة في بلاصتهم. (La prochaine fois, rapproche le téléphone du prof.)");
  }
  if (audio.truncated) text = noteAfterTitle(text, "> ⚠️ **التسجيل طويل بزاف:** تعالجت أوّل ساعتين و نص تقريباً من الحصة (الحد الأقصى).");
  text = noteAfterTitle(text, "> 📝 **التفريغ الكامل كلمة بكلمة (transcription intégrale)** راهو في آخر الوثيقة.");
  if (generated.incomplete) text += "\n\n> ⚠️ **ملاحظة:** الشرح توقّف قبل النهاية (حدّ تقني) — الأجزاء لي فوق كاملين، و التفريغ الكامل تحت.";
  text += `\n\n${transcriptSection(heard.texts, audio.parts)}`;

  return {
    text,
    model: `${VOCAL_RESULT_VERSION}${heard.models.join("+")}>${generated.model}`,
    sourceSeconds: audio.sourceSeconds,
    processedSeconds: audio.processedSeconds,
    parts: audio.parts.length,
  };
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
    .like("model", `${VOCAL_RESULT_VERSION}%`)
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

interface AudioPart {
  file: string;
  /** Offset in the recording, in seconds. */
  start: number;
  seconds: number;
}

interface PreparedAudio {
  parts: AudioPart[];
  sourceSeconds: number | null;
  processedSeconds: number;
  truncated: boolean;
}

/** Any format ffmpeg reads (phones, WhatsApp, recorders, browsers, video files) → MP3 parts of ≤ 30 min, every second kept. */
async function prepareAudio(input: string, work: string, deadline: number): Promise<PreparedAudio> {
  const timeout = Math.min(FFMPEG_TIMEOUT_MS, deadline - Date.now() - 150_000);
  if (timeout < 20_000) throw new VocalError("Le serveur est trop chargé — réessaie dans un instant.", true);
  const binary = await ffmpegBinary();
  // 32 kb/s keeps speech up to ~7 kHz (sibilants, French medical terms); the model is billed per second, not per byte.
  const args = ["-hide_banner", "-nostdin", "-y", "-threads", "0", "-i", input, "-vn", "-sn", "-dn", "-map_metadata", "-1", "-af", AUDIO_FILTER, "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-compression_level", "5", "-b:a", "32k", "-t", String(MAX_AUDIO_SECONDS), "-f", "segment", "-segment_time", String(PART_SECONDS), "-reset_timestamps", "1", path.join(work, "part%03d.mp3")];
  const { code, stderr, timedOut } = await runProcess(binary, args, timeout);
  if (timedOut) throw new VocalError("Audio trop long à préparer — essaie un enregistrement plus court.");
  if (code !== 0) {
    console.error("[vocal] ffmpeg failed:", stderr.slice(-600));
    throw new VocalError("Audio illisible ou corrompu — vérifie le fichier (MP3, M4A, WAV…).");
  }
  const durations = clockValues(stderr, /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g);
  const times = clockValues(stderr, /time=\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g);
  const processed = times.length ? times[times.length - 1] : 0;
  if (processed < 2) throw new VocalError("Enregistrement vide ou trop court.");
  if (processed - silentSeconds(stderr, processed) < 1) throw new VocalError("Enregistrement silencieux — aucune voix n'a été captée.");
  const names = (await fs.readdir(work)).filter((name) => /^part\d{3}\.mp3$/.test(name)).sort();
  const parts = names
    .map((name, index) => ({ file: path.join(work, name), start: index * PART_SECONDS, seconds: Math.min(PART_SECONDS, processed - index * PART_SECONDS) }))
    .filter((part) => part.seconds >= 0.5);
  if (!parts.length) throw new VocalError("Audio illisible ou corrompu — vérifie le fichier (MP3, M4A, WAV…).");
  return {
    parts,
    sourceSeconds: durations.length ? Math.round(durations[0]) : null,
    processedSeconds: processed,
    truncated: processed >= MAX_AUDIO_SECONDS - 5,
  };
}

/** Total digital silence reported by silencedetect (a silence still open at the end runs to the end). */
function silentSeconds(stderr: string, end: number): number {
  let total = 0;
  let open: number | null = null;
  for (const match of stderr.matchAll(/silence_(start|end):\s*(-?\d+(?:\.\d+)?)/g)) {
    const at = Number(match[2]);
    if (match[1] === "start") open = Math.max(0, at);
    else if (open !== null) {
      total += Math.max(0, at - open);
      open = null;
    }
  }
  if (open !== null) total += Math.max(0, end - open);
  return total;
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
      reject(new VocalError("Moteur audio indisponible sur le serveur.", true));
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
  throw new VocalError("Moteur audio indisponible sur le serveur.", true);
}

interface Generated {
  text: string;
  model: string;
  incomplete: boolean;
}

interface GeminiUsage {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  promptTokensDetails?: { modality?: string; tokenCount?: number }[];
}

interface Sink {
  text: string;
  usage?: GeminiUsage;
}

interface CallOptions {
  /** For the logs. */
  what: string;
  system: string;
  parts: unknown[];
  /** Input size, for the paid-tier price check. */
  audioTokens: number;
  textTokens: number;
  maxOutputTokens: number;
  /** The paid key is only used when the ceiling still leaves room for at least this much output. */
  minPaidOutputTokens: number;
  /** Word-for-word transcription (greedy where the model allows it) or the explanation. */
  transcription: boolean;
  deadline: number;
  minBudgetMs: number;
  keepPartialChars: number;
  spend: Spend;
  accept: (text: string) => boolean;
  onText?: (text: string) => void;
  /** Set when the job has already failed elsewhere (another part): no further request, free or paid. */
  signal?: AbortSignal;
}

/** The billed Tier 1 key (GEMINI_PAID_API_KEY is an older name for it), or null: none set, or GEMINI_PAID_FALLBACK=off. */
function paidKey(): string | null {
  if (!geminiPaidFallbackEnabled()) return null;
  return process.env.GEMINI_PAID_API_KEY?.trim() || geminiApiKey();
}

/** The paid models whose lowest possible cost for the whole recording (every part at its minimum transcript, the shortest explanation) is within the ceiling, cheapest first. */
function paidFinishers(audio: PreparedAudio): string[] {
  const minutes = audio.processedSeconds / 60;
  const models = process.env.VOCAL_PAID_MODEL ? [process.env.VOCAL_PAID_MODEL] : [...PAID_MODELS];
  return models.filter((model) => {
    const price = PRICES[model] ?? UNKNOWN_PRICE;
    const listen = audio.parts.reduce(
      (sum, part) => sum + (Math.ceil(part.seconds * AUDIO_TOKENS_PER_SECOND) + 64) * price.audio + 1_200 * price.text + (Math.ceil((part.seconds / 60) * 350) + 256) * price.output,
      0
    );
    const write = (Math.ceil(VOCAL_SYSTEM_PROMPT.length / 2) + 500 + Math.ceil(minutes * 350)) * price.text + 4_000 * price.output;
    return (listen + write) / 1e6 <= MAX_COST_USD;
  });
}

/** Every part of the recording, word for word, all parts at once. */
async function transcribeParts(parts: AudioPart[], deadline: number, spend: Spend): Promise<{ texts: string[]; models: string[] }> {
  // One part failing fails the job: the others stop at once (nothing more spent on it).
  const stop = new AbortController();
  const pace = paceTokens(PART_TOKENS_PER_MINUTE);
  const heard = await Promise.all(
    parts.map(async (part, index) => {
      try {
        const minutes = part.seconds / 60;
        const audioTokens = Math.ceil(part.seconds * AUDIO_TOKENS_PER_SECOND) + 64;
        // Up to 1 h 30 starts at once; a longer recording's next parts wait for the next minute (no 429 against itself).
        await pace(audioTokens);
        const data = (await fs.readFile(part.file)).toString("base64");
        const answer = await callGemini({
          what: `part ${index + 1}/${parts.length}`,
          system: VOCAL_TRANSCRIBE_PROMPT,
          parts: [{ inlineData: { mimeType: "audio/mp3", data } }, { text: buildTranscribeUserText(index + 1, parts.length, clock(part.start), clock(part.start + part.seconds)) }],
          audioTokens,
          textTokens: 1_200,
          maxOutputTokens: Math.ceil(minutes * TRANSCRIPT_TOKENS_PER_MINUTE) + 1_024,
          minPaidOutputTokens: Math.ceil(minutes * 350) + 256,
          transcription: true,
          deadline,
          minBudgetMs: 30_000,
          keepPartialChars: Number.POSITIVE_INFINITY,
          spend,
          accept: (text) => text.length > 0,
          signal: stop.signal,
        });
        const text = cleanTranscript(answer.text);
        return { text: text && answer.incomplete ? `${text} […]` : text, model: answer.model };
      } catch (error) {
        stop.abort();
        throw error;
      }
    })
  );
  return { texts: heard.map((part) => part.text), models: Array.from(new Set(heard.map((part) => part.model))) };
}

/** Starts in order, never more than `perMinute` tokens started within any 60 s (the first always starts at once). */
function paceTokens(perMinute: number): (tokens: number) => Promise<void> {
  const started: { at: number; tokens: number }[] = [];
  let queue: Promise<void> = Promise.resolve();
  return (tokens) => {
    queue = queue.then(async () => {
      for (;;) {
        const now = Date.now();
        const recent = started.filter((entry) => now - entry.at < 60_000);
        if (!recent.length || recent.reduce((sum, entry) => sum + entry.tokens, 0) + tokens <= perMinute) {
          started.push({ at: now, tokens });
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, recent[0].at + 60_000 - now + 250));
      }
    });
    return queue;
  };
}

/**
 * Google AI Studio only. The free project's key first (GEMINI_FREE_API_KEY);
 * the billed Tier 1 key only when the free tier answered 429 / 5xx or timed
 * out (or alone while no free key is set) — never after a bad request or a
 * block (those fail the job, refunded, without spending anything) — and only
 * while the recording's paid cost stays within MAX_COST_USD (its output is
 * capped to what the ceiling still allows).
 */
async function callGemini(options: CallOptions): Promise<Generated> {
  const freeKey = geminiFreeApiKey();
  const billedKey = paidKey();
  const routes: { model: string; key: string; paid: boolean }[] = [];
  if (freeKey && process.env.VOCAL_GEMINI !== "off") for (const model of FREE_MODELS) routes.push({ model, key: freeKey, paid: false });
  if (billedKey) for (const model of options.spend.paidModels) routes.push({ model, key: billedKey, paid: true });
  if (!routes.length) {
    console.error(`[vocal] ${options.what}: no route`, billedKey ? `(no paid model can finish this recording within $${MAX_COST_USD})` : "(no Gemini key)");
    throw new VocalError(billedKey ? "Enregistrement trop long pour être traité en ce moment — réessaie plus tard ou envoie un extrait plus court." : "L'IA n'est pas disponible sur le serveur pour le moment.", !billedKey);
  }

  const failures: string[] = [];
  let saturated = true;
  // The paid key only follows a free-tier 429 / 5xx / timeout — or runs alone while no free key is set.
  let paidAllowed = !routes.some((route) => !route.paid);
  const retried = new Set<number>();
  for (let index = 0; index < routes.length; index++) {
    const route = routes[index];
    if (options.signal?.aborted) throw new VocalError("Transcription interrompue.");
    const label = route.paid ? `paid:${route.model}` : route.model;
    const budget = options.deadline - Date.now() - 6_000;
    if (budget < options.minBudgetMs) {
      failures.push(`${label}: out of time`);
      break;
    }
    let maxOutputTokens = options.maxOutputTokens;
    let reserved = 0;
    if (route.paid) {
      if (!paidAllowed) {
        failures.push("paid tier: skipped (no free-tier 429 / 5xx / timeout)");
        break;
      }
      const price = PRICES[route.model] ?? UNKNOWN_PRICE;
      const inputUsd = (options.audioTokens * price.audio + options.textTokens * price.text) / 1e6;
      const affordable = Math.floor(((MAX_COST_USD - options.spend.usd - inputUsd) / price.output) * 1e6);
      if (affordable < options.minPaidOutputTokens) {
        failures.push(`${label}: over the $${MAX_COST_USD} ceiling per recording`);
        continue;
      }
      maxOutputTokens = Math.min(maxOutputTokens, affordable);
      // Reserved before any await: parts running in parallel can never overshoot the ceiling together.
      reserved = inputUsd + (maxOutputTokens * price.output) / 1e6;
      options.spend.usd += reserved;
      const capacity = await reservePlatformCapacity().catch(() => ({ allowed: false }));
      if (!capacity.allowed) {
        options.spend.usd -= reserved;
        failures.push("paid tier: platform capacity reached");
        break;
      }
    }
    const sink: Sink = { text: "" };
    try {
      const finish = await streamGemini(route.model, route.key, options, maxOutputTokens, budget, sink);
      if (route.paid) settleSpend(options.spend, route.model, reserved, sink.usage);
      const text = sink.text.trim();
      if (options.accept(text)) return { text, model: label, incomplete: finish === "length" };
      failures.push(`${label}: empty answer`);
      saturated = false;
    } catch (error) {
      if (route.paid) {
        // Refused before reading anything (HTTP error): nothing billed. Otherwise the reservation stands unless Gemini reported its usage.
        if (error instanceof UpstreamError && error.message.startsWith("HTTP ")) options.spend.usd -= reserved;
        else settleSpend(options.spend, route.model, reserved, sink.usage);
      }
      failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      if (sink.text.trim().length >= options.keepPartialChars) return { text: sink.text.trim(), model: label, incomplete: true };
      if (error instanceof UpstreamError && !error.retryable) {
        saturated = false;
        break;
      }
      // A 404 (retired model) only moves on to the next model: it never unlocks the paid key.
      if (!route.paid && !(error instanceof UpstreamError && error.message.startsWith("HTTP 404"))) paidAllowed = true;
      // A free-tier per-minute limit clears within seconds: waited out once (never a daily quota) rather than paid for or failed.
      const wait = error instanceof UpstreamError ? error.retryAfterMs : undefined;
      if (!route.paid && wait !== undefined && wait <= MAX_RETRY_WAIT_MS && !retried.has(index) && options.deadline - Date.now() - wait - 6_000 >= options.minBudgetMs) {
        retried.add(index);
        await new Promise((resolve) => setTimeout(resolve, wait + 500));
        index--;
      }
    }
  }
  console.error(`[vocal] ${options.what}: no model answered:`, failures.join(" | ") || "no Gemini key configured");
  throw withFailure(new VocalError(saturated ? "Les modèles d'IA sont saturés en ce moment — réessaie dans quelques minutes." : "L'IA n'a pas pu analyser cet audio — réessaie ou vérifie le fichier.", saturated), { cause: failures.map((f) => (/HTTP \d{3}|abort|skipped|ceiling|capacity|out of time/.exec(f)?.[0] ?? "other").replace("HTTP ", "")).join("/") });
}

/** A paid call's reservation → what Gemini reports it used (no report: the reservation stands, so the ceiling errs on the safe side). */
function settleSpend(spend: Spend, model: string, reserved: number, usage: GeminiUsage | undefined): void {
  if (!usage) return;
  const price = PRICES[model] ?? UNKNOWN_PRICE;
  const prompt = usage.promptTokenCount ?? 0;
  const details = usage.promptTokensDetails;
  const audio = details ? Math.min(prompt, details.reduce((sum, detail) => sum + (detail.modality === "AUDIO" ? detail.tokenCount ?? 0 : 0), 0)) : 0;
  const promptUsd = details ? audio * price.audio + (prompt - audio) * price.text : prompt * Math.max(price.audio, price.text);
  const output = (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0);
  spend.usd += (promptUsd + output * price.output) / 1e6 - reserved;
}

type ChunkReader = (json: unknown) => { text?: string; finish?: string | null; error?: string; code?: number; usage?: GeminiUsage };

function streamGemini(model: string, key: string, options: CallOptions, maxOutputTokens: number, budgetMs: number, sink: Sink) {
  // Thinking off (thinkingBudget 0) for the fastest first token; Gemini 3.x Flash-Lite answers 400 to a budget, so its lowest level instead.
  const gemini3 = model.startsWith("gemini-3");
  const thinkingConfig = gemini3 && model.includes("flash-lite") ? { thinkingLevel: "minimal" } : { thinkingBudget: 0 };
  // Transcription is greedy where that is safe; Gemini 3 is meant to run at its default temperature (lower values can make it loop).
  const temperature = options.transcription ? (gemini3 ? null : 0) : 0.35;
  return streamSse(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
    { "Content-Type": "application/json", "x-goog-api-key": key },
    {
      systemInstruction: { parts: [{ text: options.system }] },
      contents: [{ role: "user", parts: options.parts }],
      generationConfig: { maxOutputTokens, ...(temperature === null ? {} : { temperature }), thinkingConfig },
    },
    budgetMs,
    options.signal,
    sink,
    options.onText ?? (() => undefined),
    (json) => {
      const record = json as {
        error?: { message?: string; code?: number };
        promptFeedback?: { blockReason?: string };
        candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
        usageMetadata?: GeminiUsage;
      };
      if (record.error) return { error: record.error.message || "Gemini error", code: record.error.code };
      if (record.promptFeedback?.blockReason) return { error: `blocked: ${record.promptFeedback.blockReason}`, code: 400 };
      const candidate = record.candidates?.[0];
      const text = (candidate?.content?.parts ?? [])
        .filter((part) => !part.thought && typeof part.text === "string")
        .map((part) => part.text)
        .join("");
      return { text, finish: candidate?.finishReason ?? null, usage: record.usageMetadata };
    }
  );
}

/** One SSE stream, text appended to `sink` as it arrives. "length" = cut by the token cap (or no finish reason seen). */
async function streamSse(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  budgetMs: number,
  signal: AbortSignal | undefined,
  sink: Sink,
  onText: (text: string) => void,
  read: ChunkReader
): Promise<"stop" | "length"> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel);
  if (signal?.aborted) controller.abort();
  const hardTimer = setTimeout(() => controller.abort(), budgetMs);
  const firstTokenTimer = setTimeout(() => {
    if (!sink.text) controller.abort();
  }, Math.min(FIRST_TOKEN_TIMEOUT_MS, budgetMs));
  try {
    const response = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: controller.signal });
    if (!response.ok || !response.body) {
      const detail = await response.text().catch(() => "");
      const error = new UpstreamError(`HTTP ${response.status} ${detail.slice(0, 200)}`, response.status === 429 || response.status === 404 || response.status >= 500);
      const delay = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(detail);
      if (response.status === 429 && delay && !/PerDay/i.test(detail)) error.retryAfterMs = Math.ceil(Number(delay[1]) * 1000);
      throw error;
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
        if (chunk.usage) sink.usage = chunk.usage;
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
    signal?.removeEventListener("abort", cancel);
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

/** One part's raw transcript → clean text: no NO_SPEECH, one spelling of [inaudible], loops collapsed, no stray Markdown titles. */
function cleanTranscript(raw: string): string {
  let text = raw
    .trim()
    .replace(/^```[a-z]*[ \t]*\n?/i, "")
    .replace(/\n?```\s*$/, "")
    .trim();
  if (text.length < 40 && text.includes(VOCAL_NO_SPEECH)) return "";
  text = text.split(VOCAL_NO_SPEECH).join(" ");
  text = text.replace(/\[\s*(?:inaudible|inaudibles|incompr[ée]hensibles?|inintelligibles?|unintelligible|indistinct)\s*\]/gi, "[inaudible]");
  // A looping model repeats one word, one sentence or one paragraph over and over: keep it once.
  text = text.replace(/(^|\s)(\S+)(?:\s+\2){5,}(?=\s|$)/g, "$1$2");
  const paragraphs: string[] = [];
  for (const paragraph of text.split(/\n\s*\n/)) {
    const clean = collapseRepeatedSentences(paragraph.trim());
    if (clean && sentenceKey(clean) !== sentenceKey(paragraphs[paragraphs.length - 1] ?? "")) paragraphs.push(clean);
  }
  return paragraphs.join("\n\n").replace(/^(\s*)#/gm, "$1\\#").trim();
}

/** Said twice can be on purpose; the same sentence three times in a row and more is the model looping. */
function collapseRepeatedSentences(paragraph: string): string {
  const sentences = paragraph.match(/[^.!?؟\n]+[.!?؟]*\s*/g);
  if (!sentences || sentences.length < 3 || sentences.join("") !== paragraph) return paragraph;
  const kept: string[] = [];
  for (let i = 0; i < sentences.length; ) {
    const key = sentenceKey(sentences[i]);
    let j = i + 1;
    while (j < sentences.length && key && sentenceKey(sentences[j]) === key) j++;
    kept.push(...sentences.slice(i, j - i >= 3 ? i + 1 : j));
    i = j;
  }
  return kept.join("").trim();
}

function sentenceKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s.,;:!?؟،…"'«»()[\]\-–—]+/g, " ")
    .trim();
}

function countWords(text: string): number {
  return text
    .replace(/\[inaudible\]/g, " ")
    .replace(/Étudiant\s*:/g, " ")
    .split(/\s+/)
    .filter((word) => /[0-9A-Za-zÀ-ÿ\u0600-\u06FF]/.test(word)).length;
}

/** The full transcript after the explanation, part by part with its place in the recording. */
function transcriptSection(texts: string[], parts: AudioPart[]): string {
  const body = parts
    .map((part, index) => {
      const text = texts[index] || "*(صمت أو كلام ما يتسمعش — aucun passage intelligible)*";
      return parts.length > 1 ? `**⏱️ ${clock(part.start)} → ${clock(part.start + part.seconds)}**\n\n${text}` : text;
    })
    .join("\n\n");
  return [
    "---",
    "",
    "## 📝 التفريغ الكامل — Transcription intégrale (mot à mot)",
    "",
    "> Ce que l'enregistrement contient, tel quel (français, darija, arabe), sans reformulation. « [inaudible] » = passage que l'IA n'a pas entendu clairement : rien n'a été inventé à sa place.",
    "",
    body,
  ].join("\n");
}

/** 0 → "00:00", 5400 → "1:30:00". */
function clock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const rest = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${minutes}:${rest}` : `${minutes}:${rest}`;
}

