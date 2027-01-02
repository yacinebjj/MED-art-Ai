/**
 * BROWSER-ONLY orchestration of "Audio to Smart Notes" for recordings of up
 * to 2 hours and more, built so that no single request ever has to last
 * long, and nothing is lost when one fails:
 *
 *   STREAMING decode (lib/audio/streaming-decode.ts — never the whole file in
 *   memory) ─▶ each 4-min chunk as soon as it is decoded, 3 in parallel:
 *        signed URL ─▶ PUT straight to Supabase Storage
 *        ─▶ transcribe (server downloads it; tiny JSON request)
 *   ─▶ POST /process → { jobId } (background job) ─▶ poll /status
 *
 * - Every chunk retries up to 4 times with backoff (honours Retry-After).
 * - Finished chunks are checkpointed in localStorage per file fingerprint:
 *   re-running the same file (after a network drop, a closed tab, a
 *   reload) resumes from the first missing chunk — already-transcribed
 *   minutes are never re-uploaded nor re-billed.
 */

import { createClient } from "@/lib/supabase/client";
import { CHUNK_SECONDS } from "@/lib/audio/browser-chunking";
import { buildTimestampedTranscript } from "@/lib/lecture-transcript";
import { AiRunGovernor, classifyUpstreamStatus } from "@/lib/ai-run-governor";
import { generateId } from "@/lib/generate-id";
import { isNetworkTrouble, shownError } from "@/lib/browser-error";

export type PipelineStage = "decoding" | "transcribing" | "analyzing";

export interface PipelineProgress {
  stage: PipelineStage;
  /** 0..1 over the whole pipeline. */
  ratio: number;
  label: string;
  chunksDone?: number;
  chunksTotal?: number;
}

interface ChunkResult {
  text: string;
  audioUrl: string;
}

interface Checkpoint {
  uploadId: string;
  total: number;
  results: Record<string, ChunkResult>;
  savedAt: number;
}

const CONCURRENCY = 3;
const MAX_ATTEMPTS = 4;
const CHECKPOINT_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const UPLOAD_TIMEOUT_MS = 120_000;
/** Whole-transcription budget: a 2-hour lecture needs ~5-10 min; past this, stop and let the student resume. */
const TRANSCRIPTION_BUDGET_MS = 25 * 60_000;
/** Consecutive upstream failures (429/5xx/network) that stop the run at once instead of retrying into the void. */
const TRANSCRIPTION_BREAKER_THRESHOLD = 5;
/** Longest the client waits on the notes job before treating it as stuck (server stale threshold is 6 min). */
const NOTES_POLL_BUDGET_MS = 8 * 60_000;

export class LecturePipelineError extends Error {
  /** True when some chunks are checkpointed: re-running the same file resumes. */
  resumable: boolean;
  constructor(message: string, resumable: boolean) {
    super(message);
    this.name = "LecturePipelineError";
    this.resumable = resumable;
  }
}

function checkpointKey(file: File): string {
  return `medart:lecture-progress:${file.name}:${file.size}:${file.lastModified}`;
}

function readCheckpoint(file: File): Checkpoint | null {
  try {
    const raw = window.localStorage.getItem(checkpointKey(file));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Checkpoint;
    if (!parsed.uploadId || typeof parsed.total !== "number" || Date.now() - parsed.savedAt > CHECKPOINT_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCheckpoint(file: File, checkpoint: Checkpoint): void {
  try {
    window.localStorage.setItem(checkpointKey(file), JSON.stringify({ ...checkpoint, savedAt: Date.now() }));
  } catch {
    // Storage full or blocked: the run continues, it just cannot be resumed.
  }
}

export function clearLectureCheckpoint(file: File): void {
  try {
    window.localStorage.removeItem(checkpointKey(file));
  } catch {
    // ignore
  }
}

/** How many chunks of this file are already transcribed (for a "Reprendre" hint before starting). */
export function checkpointedChunkCount(file: File): number {
  return Object.keys(readCheckpoint(file)?.results ?? {}).length;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(id);
      reject(new DOMException("Annulé", "AbortError"));
    });
  });

/** `work`, or the student's cancellation if it comes first. */
function unlessCancelled<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(new DOMException("Annulé", "AbortError"));
    if (signal.aborted) return cancel();
    signal.addEventListener("abort", cancel, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener("abort", cancel));
  });
}

class HttpError extends Error {
  status: number;
  retryAfterMs: number | null;
  constructor(message: string, status: number, retryAfterMs: number | null = null) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

async function postJson<T>(url: string, payload: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal });
  const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string } & T;
  if (!res.ok || !data.success) {
    const retryAfter = Number(res.headers.get("Retry-After"));
    throw new HttpError(data.error ?? "Le serveur n'a pas pu répondre.", res.status, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : null);
  }
  return data;
}

function isRetryable(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") return false;
  if (error instanceof HttpError) return error.status >= 500 || [404, 408, 409, 425, 429].includes(error.status);
  return true; // network errors, timeouts, storage hiccups
}

async function uploadAndTranscribe(blob: Blob, uploadId: string, index: number, signal: AbortSignal): Promise<ChunkResult> {
  const signed = await postJson<{ bucket: string; path: string; token: string }>("/api/lecture-notes/upload-url", { uploadId, chunkIndex: index }, signal);

  const supabase = createClient();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error("Envoi du segment trop lent — nouvelle tentative.")), UPLOAD_TIMEOUT_MS);
  });
  try {
    const { error } = await Promise.race([supabase.storage.from(signed.bucket).uploadToSignedUrl(signed.path, signed.token, blob, { contentType: "audio/wav", upsert: true }), timeout]);
    if (error) {
      console.warn(`[audio] Envoi du segment ${index + 1} échoué :`, error.message);
      throw new Error(isNetworkTrouble(error.message) ? error.message : `L'envoi du segment ${index + 1} a échoué.`);
    }
  } finally {
    clearTimeout(timeoutId);
  }

  const result = await postJson<{ text: string; audioUrl: string }>("/api/lecture-notes/transcribe-chunk", { uploadId, chunkIndex: index }, signal);
  return { text: result.text ?? "", audioUrl: result.audioUrl };
}

/**
 * Decodes, uploads and transcribes `file`. Resolves with the timestamped
 * transcript and the ordered chunk URLs (the saved recording).
 */
export async function transcribeLecture(
  file: File,
  options: { onProgress: (p: PipelineProgress) => void; onPeaks?: (peaks: number[], durationSec: number) => void; signal: AbortSignal }
): Promise<{ transcript: string; audioUrls: string[]; durationSec: number }> {
  const { onProgress, onPeaks, signal } = options;
  onProgress({ stage: "decoding", ratio: 0.02, label: "Décodage progressif de l'audio…" });
  // Loaded on demand: the demuxer (mp4box) stays out of the page's first load.
  const { AudioFormatError, streamLectureChunks } = await import("@/lib/audio/streaming-decode");

  // Same file (fingerprint) = same deterministic chunk grid: a checkpoint is
  // reused as-is, so a relaunch skips every chunk already transcribed.
  const checkpoint: Checkpoint = readCheckpoint(file) ?? { uploadId: generateId(), total: 0, results: {}, savedAt: Date.now() };
  let estimatedTotal = Math.max(checkpoint.total, 1);
  let produced = 0;
  let done = Object.keys(checkpoint.results).length;
  let cut = false;
  const report = () => {
    const total = Math.max(estimatedTotal, produced, done, 1);
    onProgress({
      stage: "transcribing",
      ratio: 0.04 + 0.88 * Math.min(1, done / total),
      label: cut
        ? `Ta connexion est coupée${done > 0 ? ` : ${done} segment(s) sur ${total} déjà sauvegardé(s)` : ""}. Je continue dès qu'elle revient.`
        : `Transcription Whisper — segment ${Math.min(done + 1, total)}/${total} (${Math.round((done / total) * 100)}%)`,
      chunksDone: done,
      chunksTotal: total,
    });
  };

  // Run governor (lib/ai-run-governor.ts): global budget, adaptive
  // concurrency on 429/503, and a circuit breaker so a saturated or down
  // transcription provider stops the run quickly — every finished chunk stays
  // checkpointed, so "Reprendre" only redoes what is missing.
  const governor = new AiRunGovernor({
    deadlineMs: TRANSCRIPTION_BUDGET_MS,
    maxConcurrency: CONCURRENCY,
    breakerThreshold: TRANSCRIPTION_BREAKER_THRESHOLD,
    minAttemptWindowMs: 30_000,
    stallMs: 8 * 60_000,
    onCut: (isCut) => {
      cut = isCut;
      report();
    },
  });
  signal.addEventListener("abort", () => governor.finish(), { once: true });
  const outcome: { failure: unknown } = { failure: null };

  async function processChunk(index: number, blob: Blob): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      if (signal.aborted) throw new DOMException("Annulé", "AbortError");
      if (!(await governor.acquire())) {
        if (signal.aborted) throw new DOMException("Annulé", "AbortError");
        outcome.failure = new Error(
          governor.stopped === "overload"
            ? "Le service de transcription est saturé en ce moment."
            : governor.stopped === "network"
              ? "Ta connexion est coupée, j'ai mis la transcription en pause."
              : "La transcription prend plus de temps que prévu, je l'ai mise en pause."
        );
        return;
      }
      try {
        checkpoint.results[String(index)] = await uploadAndTranscribe(blob, checkpoint.uploadId, index, signal);
        governor.reportSuccess();
        writeCheckpoint(file, checkpoint);
        done++;
        report();
        return;
      } catch (error) {
        const upstream = error instanceof HttpError ? classifyUpstreamStatus(error.status) : error instanceof DOMException ? null : "network";
        // The student's connection had gone: the segment leaves again now that it is back, and this was none of its tries.
        if (upstream === "network" && (await unlessCancelled(governor.connectionBack(), signal))) {
          attempt--;
          continue;
        }
        if (upstream) governor.reportUpstreamFailure(upstream, error instanceof HttpError && error.retryAfterMs ? error.retryAfterMs / 1000 : null);
        if (attempt >= MAX_ATTEMPTS || !isRetryable(error)) {
          outcome.failure = error;
          return;
        }
        // Overload pauses are applied by the governor on the next acquire().
        if (upstream !== "overload") await sleep(Math.min(1500 * 2 ** (attempt - 1), 30_000), signal);
      } finally {
        governor.release();
      }
    }
  }

  // Decode → upload pipelining: chunks are transcribed while later ones are
  // still decoding; at most CONCURRENCY uploads in flight, and the decoder
  // itself waits (back-pressure) when chunks are produced faster than sent.
  const inFlight = new Set<Promise<void>>();
  let summary = { durationSec: 0, peaks: [] as number[] };
  try {
    const stream = streamLectureChunks(file, {
      signal,
      onEstimate: (count) => {
        estimatedTotal = Math.max(count, produced);
        report();
      },
    });
    for (;;) {
      const step = await stream.next();
      if (step.done) {
        summary = step.value;
        break;
      }
      const chunk = step.value;
      produced = Math.max(produced, chunk.index + 1);
      if (outcome.failure) break;
      if (checkpoint.results[String(chunk.index)]) continue; // already transcribed in an earlier run
      while (inFlight.size >= CONCURRENCY) await Promise.race(inFlight);
      const task: Promise<void> = processChunk(chunk.index, chunk.blob).finally(() => inFlight.delete(task));
      inFlight.add(task);
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    outcome.failure =
      error instanceof AudioFormatError
        ? error
        : new Error("Ce fichier audio n'a pas pu être décodé. Vérifie qu'il s'agit bien d'un enregistrement (M4A, MP3, WAV, OGG, WEBM).");
  }
  await Promise.all(inFlight);
  governor.finish();

  const total = produced;
  checkpoint.total = total;
  if (total > 0) writeCheckpoint(file, checkpoint);
  if (summary.durationSec > 0) onPeaks?.(summary.peaks, summary.durationSec);

  const failure = outcome.failure;
  if (failure) {
    if (failure instanceof DOMException && failure.name === "AbortError") throw failure;
    const message = shownError(failure, "Erreur inconnue.");
    const saved = Object.keys(checkpoint.results).length;
    throw new LecturePipelineError(
      saved > 0 ? `${message} — ${saved} segment(s) sauvegardé(s) : relance pour reprendre là où ça s'est arrêté.` : message,
      saved > 0
    );
  }

  const ordered = Array.from({ length: total }, (_, i) => checkpoint.results[String(i)]);
  if (ordered.some((r) => !r)) throw new LecturePipelineError("Certains segments manquent — relance pour les compléter.", true);
  return {
    transcript: buildTimestampedTranscript(ordered.map((r, i) => ({ startSec: i * CHUNK_SECONDS, text: r.text }))),
    audioUrls: ordered.map((r) => r.audioUrl),
    durationSec: summary.durationSec || total * CHUNK_SECONDS,
  };
}

/** Starts (or relaunches, with `jobId`) the background extraction job. */
export async function startNotesJob(payload: { title: string; transcript: string; audioUrls: string[] } | { jobId: number }): Promise<{ jobId: number; status: string }> {
  return postJson<{ jobId: number; status: string }>("/api/lecture-notes/process", payload);
}

export class StaleJobError extends Error {
  jobId: number;
  constructor(jobId: number) {
    super("L'analyse s'est interrompue côté serveur. Relance-la : ta transcription est sauvegardée, rien n'est perdu.");
    this.jobId = jobId;
  }
}

/** Polls the job until it is done; resolves with the Smart Notes. */
export async function waitForNotes(jobId: number, options: { signal: AbortSignal; onTick?: (elapsedMs: number) => void }): Promise<string> {
  const started = Date.now();
  for (let i = 0; ; i++) {
    // Bounded: a job the status endpoint never reports as finished is treated
    // as stuck — the caller then offers the one-click relaunch.
    if (Date.now() - started > NOTES_POLL_BUDGET_MS) throw new StaleJobError(jobId);
    await sleep(i === 0 ? 2500 : 4000, options.signal);
    options.onTick?.(Date.now() - started);
    let data: { status?: string; smartNotes?: string | null; error?: string | null; stale?: boolean; success?: boolean };
    try {
      const res = await fetch(`/api/lecture-notes/status?jobId=${jobId}`, { cache: "no-store", signal: options.signal });
      data = await res.json();
      if (!res.ok || !data.success) continue; // transient — keep polling
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      continue; // offline for a moment: the job keeps running server-side
    }
    if (data.status === "done" && data.smartNotes) return data.smartNotes;
    if (data.status === "failed") throw new Error(data.error ?? "L'analyse IA a échoué.");
    if (data.stale) throw new StaleJobError(jobId);
  }
}
