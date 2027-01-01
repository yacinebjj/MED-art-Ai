"use client";

import { createClient } from "@/lib/supabase/client";
import { fetchFollowed, followUpload, type UploadFollower } from "@/lib/followed-upload";
import { RELAY_PIECE_BYTES, relayUploadId } from "@/lib/upload-relay";
import { fileFingerprint, forgetUpload, hasStartedUploads, rememberUpload, startedUpload, type StartedUpload } from "@/lib/upload-resume";
import type { StudioCourseSummary } from "@/types/studio-course";

export interface UploadedDocument {
  text: string;
  fileName: string;
  fileUrl: string | null;
  /** The file's place in storage (under the student's own folder): the Copilots send it so Gemini can read the PDF itself. */
  path?: string;
  /** Only present when `moduleId` was passed to uploadDocumentDirect — the server created the studio_courses row directly, avoiding a second round-trip that would resend this same (possibly large) text back to this app's own server. */
  course?: StudioCourseSummary;
}

/** What the screen can say while a file is on its way. */
export interface UploadProgress {
  /** "sending": `sent` of `total` bytes have left; "waiting": the connection dropped, the sending goes on by itself when it is back; "reading": the file is there, its text is being read. */
  phase: "sending" | "waiting" | "reading";
  sent: number;
  total: number;
}

export interface UploadOptions {
  onProgress?: (progress: UploadProgress) => void;
  /** The student's « Annuler »: the sending stops and rejects with UploadCancelledError. */
  signal?: AbortSignal;
}

/** The student stopped the sending themselves: nothing to report as a failure. */
export class UploadCancelledError extends Error {
  constructor() {
    super("Envoi annulé.");
    this.name = "UploadCancelledError";
  }
}

/**
 * Thrown instead of a plain Error when /api/upload/finalize detected a
 * PDF with no real text layer (a scanned/rasterized document) AND a real
 * OCR fallback is available for it (see app/api/upload/finalize-ocr/route.ts).
 * `path`/`fileName` are exactly what that fallback route needs — the file is
 * already sitting in Storage from this same upload, no re-upload needed.
 * Callers (UploadModal) can `instanceof` this to offer a one-click "Essayer
 * l'OCR" action instead of a dead-end error.
 */
export class OcrSuggestedError extends Error {
  path: string;
  fileName: string;
  constructor(message: string, path: string, fileName: string) {
    super(message);
    this.name = "OcrSuggestedError";
    this.path = path;
    this.fileName = fileName;
  }
}

/**
 * Direct-to-storage document upload — the browser uploads the raw file
 * bytes straight to Supabase Storage (via a short-lived signed URL this app
 * requests for it), completely bypassing this app's own Next.js Route
 * Handlers for the actual file transfer. This is the real fix for large
 * course PDFs failing to upload: Vercel enforces a hard ~4.5 MB request-body
 * ceiling on every Node.js Function on every plan, with no way to raise it
 * from application code — a route that receives the file bytes directly (the
 * old /api/upload) can declare whatever size limit it wants, but Vercel
 * rejects anything over that ceiling before the route's own code ever runs.
 * A signed Storage upload has no such limit (subject only to Supabase's own
 * project-level Storage limits, which are far more generous).
 *
 * Replaces the old single `POST /api/upload` (multipart body) call with
 * three small steps, none of which ever carries the file bytes through this
 * app's own server except the final, server-to-server download in step 3
 * (which isn't bound by the request-body limit either — that's an outbound
 * call this server makes to Supabase, not an inbound request from a
 * browser):
 *   1. POST /api/upload/sign — ask for a signed upload URL/token for this
 *      file's future path.
 *   2. supabase.storage.uploadToSignedUrl(...) — the browser's own upload,
 *      straight to Supabase, using the anon-key client (the token itself is
 *      the authorization; no bucket RLS write policy is needed for this).
 *   3. POST /api/upload/finalize — tell the server the upload is done; it
 *      downloads the file from Storage, extracts its text, and returns it.
 *
 * On a slow line, step 2 changes road: one long request would be stopped
 * before its end and start again from zero. The file then leaves in small
 * pieces through MedArt's own server (lib/upload-relay.ts), each kept as soon
 * as it arrives: a cut costs one piece, the sending goes on by itself when the
 * network is back, and the same file chosen again after the page was closed
 * goes on from there (lib/upload-resume.ts).
 *
 * Returns the exact same shape the old /api/upload did ({text, fileName,
 * fileUrl}), so every caller's downstream logic (creating a studio_courses
 * row, feeding text to the Assistant, etc.) needs no changes beyond calling
 * this instead of doing its own `fetch("/api/upload", {body: formData})`.
 */
// Every step below gets its own explicit AbortController timeout — without
// this, a stalled network call (dropped wifi mid-upload, a stuck signed-URL
// PUT) left the modal's spinner running FOREVER with zero feedback: the
// single biggest production complaint about this pipeline ("the UI either
// hangs or throws an error"). A clean timeout error at least always resolves
// into something the student can read and retry.
const SIGN_TIMEOUT_MS = 20_000;
// Scales with file size at a conservative ~256 KB/s floor (worse than most
// real mobile connections) — a flat timeout would either be too short for a
// large file on a slow connection or absurdly long for a tiny one. Clamped
// to [60s, 10min] so neither extreme is unreasonable.
function storageUploadTimeoutMs(fileSizeBytes: number): number {
  const estimated = (fileSizeBytes / (256 * 1024)) * 1000;
  return Math.min(Math.max(estimated, 60_000), 600_000);
}
// Comfortably under finalize/route.ts's own 300s maxDuration, giving its
// internal 120s extraction timeout, the Storage download, and the DB writes
// real room to finish rather than racing them.
const FINALIZE_TIMEOUT_MS = 280_000;

/**
 * fetch() + response.json(), both inside the SAME AbortSignal window.
 * IMPORTANT: fetch()'s own returned promise resolves as soon as response
 * HEADERS arrive — the body is a separate stream consumed afterward by
 * .json(). An earlier version of this helper cleared the abort timer the
 * instant fetch() itself settled, which left the subsequent .json() body
 * read completely unguarded: a connection that stalled mid-body (after
 * headers, before the full JSON arrived — a large finalize response on a
 * degraded mobile connection is exactly this shape) could hang forever with
 * zero timeout, reproducing the exact "UI hangs with no feedback" bug this
 * whole file exists to fix. Racing response.json() itself against a second
 * abort-aware rejection closes that gap.
 */
async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  timeoutMessage: string,
  request: (url: string, init: RequestInit) => Promise<Response> = (to, options) => fetch(to, options)
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout>;
  // ONE timeout, covering fetch() (headers) AND response.json() (body) as a
  // single window — aborting the controller also cancels the underlying
  // network request when the timeout fires during the fetch() phase itself.
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new Error(timeoutMessage));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([
      (async () => {
        const res = await request(url, { ...init, signal: controller.signal });
        const data = await res.json().catch(() => ({}));
        return { ok: res.ok, status: res.status, data: data as Record<string, unknown> };
      })(),
      timeoutPromise,
    ]);
    return result;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error(timeoutMessage);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId!);
  }
}

interface SignedTarget {
  bucket: string;
  path: string;
  token: string;
}

/** Step 1: where this file may go, for the next two hours. */
async function signUpload(signUrl: string, signBody: Record<string, unknown>, file: File): Promise<SignedTarget> {
  const signOutcome = await fetchJsonWithTimeout(
    signUrl,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileName: file.name, fileSize: file.size, ...signBody }) },
    SIGN_TIMEOUT_MS,
    "La préparation de l'envoi a pris trop de temps — vérifie ta connexion puis réessaie."
  );
  const signData = signOutcome.data;
  if (
    !signOutcome.ok ||
    signData?.success !== true ||
    typeof signData.bucket !== "string" ||
    typeof signData.path !== "string" ||
    typeof signData.token !== "string"
  ) {
    throw new Error(typeof signData?.error === "string" ? signData.error : "Impossible de préparer l'envoi du fichier.");
  }
  return { bucket: signData.bucket, path: signData.path, token: signData.token };
}

/**
 * Steps 1-2 of the direct-to-storage pipeline, shared by every caller: ask
 * `signUrl` for a signed upload URL, then PUT the file straight to Supabase
 * Storage — or in pieces, on a line too slow for that, or when pieces of this
 * very file already arrived. Returns where it landed; the caller's own
 * finalize/analyze step takes it from there.
 */
export async function uploadFileToSignedStorage(signUrl: string, signBody: Record<string, unknown>, file: File, options: UploadOptions = {}): Promise<{ bucket: string; path: string }> {
  const sign = () => signUpload(signUrl, signBody, file);
  const started = file.size > RELAY_PIECE_BYTES && hasStartedUploads() ? startedUpload(await resumeKey(signUrl, file)) : null;
  const target = await sign();
  if (options.signal?.aborted) throw new UploadCancelledError();
  options.onProgress?.({ phase: "sending", sent: 0, total: file.size });
  if (!started?.uploadId && !isTooSlowFor(file.size) && (await sendDirect(target, file, options))) return { bucket: target.bucket, path: target.path };
  const { bucket, path } = await relayUpload(target, file, sign, signUrl, started, options);
  return { bucket, path };
}

/** One storage area per signing route: the same file sent to another one is another sending. */
const resumeKey = async (signUrl: string, file: File): Promise<string> => `${signUrl}|${(await fileFingerprint(file)).key}`;

/** The pace of the last sending (bytes per ms), and when: the next file doesn't have to find out again that the line is slow. */
let lastPace: { bytesPerMs: number; at: number } | null = null;
const PACE_KNOWN_FOR_MS = 10 * 60 * 1000;
/** How often the pace of a direct sending is looked at, and over how long: a few seconds without news are nothing. */
const PACE_CHECK_MS = 4_000;
const PACE_LOOKS = 3;

/** One request of this length would take more than half of the time it is given: pieces are safer. */
function isTooSlowFor(bytes: number): boolean {
  if (bytes <= RELAY_PIECE_BYTES || !lastPace || Date.now() - lastPace.at > PACE_KNOWN_FOR_MS) return false;
  return bytes / lastPace.bytesPerMs > storageUploadTimeoutMs(bytes) / 2;
}

/**
 * Step 2, directly: the browser PUTs the file to Storage. A failure where
 * Storage never answered (the browser's "Failed to fetch": a network that
 * can't reach supabase.co, a Storage incident — Code Red 2026-11-13) gets
 * two more tries, then the relay: the same bytes, the same signed token,
 * carried by MedArt's own server (app/api/upload/relay). A real answer from
 * Storage (too large, refused…) is final, as before.
 *
 * Returns false when the relay has to take over: no answer, or a pace at
 * which the file can't arrive in the time it is given.
 */
async function sendDirect({ bucket, path, token }: SignedTarget, file: File, options: UploadOptions): Promise<boolean> {
  const supabase = createClient();
  for (let attempt = 0; attempt <= DIRECT_RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) await pause(DIRECT_RETRY_DELAYS_MS[attempt - 1], options.signal);
    const stop = new AbortController();
    const cancel = () => stop.abort();
    options.signal?.addEventListener("abort", cancel);
    let sent = 0;
    const unfollow = followUpload(path, {
      signal: stop.signal,
      onSent: (bytes, all) => {
        sent = Math.min(file.size, Math.round((bytes / Math.max(all, 1)) * file.size));
        options.onProgress?.({ phase: "sending", sent, total: file.size });
      },
    });
    let paceTimer: ReturnType<typeof setInterval>;
    const tooSlow = new Promise<"slow">((resolve) => {
      if (file.size <= RELAY_PIECE_BYTES) return;
      const startedAt = Date.now();
      const looks = [{ at: startedAt, sent: 0 }];
      paceTimer = setInterval(() => {
        const now = Date.now();
        looks.push({ at: now, sent });
        // Nothing to say at the first look: a browser counts what it has buffered as sent.
        if (looks.length < 3 || sent >= file.size) return;
        const before = looks[Math.max(0, looks.length - 1 - PACE_LOOKS)];
        lastPace = { bytesPerMs: Math.max((sent - before.sent) / Math.max(now - before.at, 1), 0.001), at: now };
        const expected = now - startedAt + (file.size - sent) / lastPace.bytesPerMs;
        const limit = storageUploadTimeoutMs(file.size);
        if (expected > limit || (expected > limit / 2 && sent < file.size / 4)) resolve("slow");
      }, PACE_CHECK_MS);
    });
    let uploadTimeoutId: ReturnType<typeof setTimeout>;
    const uploadTimeout = new Promise<"timeout">((resolve) => {
      uploadTimeoutId = setTimeout(() => resolve("timeout"), storageUploadTimeoutMs(file.size));
    });
    let outcome: { error: StorageErrorLike | null } | "timeout" | "slow";
    try {
      outcome = await Promise.race([supabase.storage.from(bucket).uploadToSignedUrl(path, token, file), uploadTimeout, tooSlow]);
    } catch (error) {
      outcome = { error: { name: error instanceof Error ? error.name : "Error", message: error instanceof Error ? error.message : String(error) } };
    } finally {
      clearTimeout(uploadTimeoutId!);
      clearInterval(paceTimer!);
      options.signal?.removeEventListener("abort", cancel);
      unfollow();
    }
    if (options.signal?.aborted) throw new UploadCancelledError();
    // A stalled or crawling direct upload: stopped for good, so it takes nothing of the line from the relay, which takes over.
    if (outcome === "timeout" || outcome === "slow") {
      stop.abort();
      return false;
    }
    const uploadError = outcome.error;
    if (!uploadError) return true;
    const message = uploadError.message ?? "";
    // An earlier try landed although the browser never heard back: the file is already there.
    if (attempt > 0 && /already exists|duplicate/i.test(message)) return true;
    if (isTransientFailure(uploadError)) continue;
    if (/exceeded|too large|maximum allowed size|payload too large/i.test(message)) {
      throw new Error("Ce fichier dépasse la taille maximale autorisée par le stockage — essaie un fichier plus léger.");
    }
    throw new Error(`L'envoi du fichier a échoué : ${message || "erreur inconnue."}`);
  }
  return false;
}

/** Waits between direct tries when Storage never answered (a blip, a dropped connection). */
const DIRECT_RETRY_DELAYS_MS = [1_200, 3_500];

/** Waits before a piece that did not arrive leaves again. */
const PIECE_RETRY_DELAYS_MS = [1_200, 3_500, 8_000, 15_000];

/** A phone without any network: how long the sending waits for it before handing back (what already left is kept). */
const OFFLINE_WAIT_MS = 10 * 60 * 1000;

/** Generous: a relay request carries up to 3.5 MB through MedArt's server, which uploads it in turn. */
const RELAY_TIMEOUT_MS = 120_000;

interface StorageErrorLike {
  name?: string;
  message: string;
  /** HTTP status of a StorageApiError (an answer Storage did send). */
  status?: number;
}

/** Waits, unless the student cancels meanwhile. `until` ends the wait early. */
function pause(ms: number, signal?: AbortSignal, until?: "online"): Promise<void> {
  return new Promise((resolve, reject) => {
    const settle = (end: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      if (until) window.removeEventListener(until, over);
      end();
    };
    const over = () => settle(resolve);
    const cancel = () => settle(() => reject(new UploadCancelledError()));
    const timer = setTimeout(over, ms);
    if (signal?.aborted) return cancel();
    signal?.addEventListener("abort", cancel);
    if (until) window.addEventListener(until, over);
  });
}

/** Not the file's fault: Storage never answered (supabase-js wraps a failed fetch() as a StorageUnknownError), or answered with a server error. */
function isTransientFailure(error: StorageErrorLike): boolean {
  if (error.name === "StorageUnknownError") return true;
  if (typeof error.status === "number" && error.status >= 500) return true;
  return /failed to fetch|networkerror|network error|load failed|network request failed|fetch failed|err_/i.test(error.message ?? "");
}

const CONTENT_TYPES_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

/** A relay request that failed. `lost`: nothing is wrong with the file, the same request may simply leave again. */
class RelayError extends Error {
  constructor(
    message: string,
    readonly lost: boolean,
    /** What the server asks for (app/api/upload/relay, « Remedy »). */
    readonly code?: string
  ) {
    super(message);
    this.name = "RelayError";
  }
}

const LOST_MESSAGE = "Connexion perdue pendant l'envoi du fichier — vérifie ta connexion puis réessaie.";
const KEPT_MESSAGE = "La connexion est trop faible pour finir l'envoi. Ce qui est déjà parti est gardé : réessaie, l'envoi reprendra où il s'est arrêté.";

type RelayMode = "whole" | "part" | "status" | "complete";

/** One relay request; a failure that never reached MedArt's server reads as a connection problem, never as "Failed to fetch". */
async function relayRequestOnce(mode: RelayMode, headers: Record<string, string>, body: BodyInit, follower: UploadFollower): Promise<Record<string, unknown>> {
  let outcome: Awaited<ReturnType<typeof fetchJsonWithTimeout>>;
  const tooLong = "L'envoi du fichier a pris trop de temps — vérifie ta connexion (ou réessaie avec un fichier plus léger).";
  try {
    outcome = await fetchJsonWithTimeout(`/api/upload/relay?mode=${mode}`, { method: "POST", headers, body }, RELAY_TIMEOUT_MS, tooLong, (url, init) => fetchFollowed(url, init, follower));
  } catch (error) {
    if (follower.signal?.aborted) throw new UploadCancelledError();
    if (error instanceof TypeError) throw new RelayError(LOST_MESSAGE, true);
    throw new RelayError(error instanceof Error ? error.message : tooLong, true);
  }
  if (!outcome.ok || outcome.data?.success !== true) {
    const message = typeof outcome.data?.error === "string" ? outcome.data.error : "L'envoi du fichier a échoué — réessaie dans un instant.";
    throw new RelayError(message, outcome.status === 429 || outcome.status >= 500, typeof outcome.data?.code === "string" ? outcome.data.code : undefined);
  }
  return outcome.data;
}

/** The same, sent again when it got lost: after a wait, or as soon as the phone has a network again. */
async function relayRequest(mode: RelayMode, headers: Record<string, string>, body: BodyInit, follower: UploadFollower = {}, onWait?: () => void): Promise<Record<string, unknown>> {
  for (let lost = 0; ; lost++) {
    if (navigator.onLine === false) {
      onWait?.();
      await pause(OFFLINE_WAIT_MS, follower.signal, "online");
      if (navigator.onLine === false) throw new RelayError(LOST_MESSAGE, true);
    }
    try {
      return await relayRequestOnce(mode, headers, body, follower);
    } catch (error) {
      if (!(error instanceof RelayError) || !error.lost || lost >= PIECE_RETRY_DELAYS_MS.length) throw error;
      onWait?.();
      await pause(PIECE_RETRY_DELAYS_MS[lost], follower.signal);
    }
  }
}

const JSON_HEADERS = { "content-type": "application/json" };

/** Step 2 through MedArt's own server (app/api/upload/relay): whole when it fits one piece, else in pieces assembled there. */
async function relayUpload(target: SignedTarget, file: File, sign: () => Promise<SignedTarget>, signUrl: string, started: StartedUpload | null, options: UploadOptions): Promise<SignedTarget> {
  const { signal } = options;
  const contentType = file.type || CONTENT_TYPES_BY_EXTENSION[file.name.split(".").pop()?.toLowerCase() ?? ""] || "application/octet-stream";
  const total = file.size;
  const progress = (phase: UploadProgress["phase"], sent: number) => options.onProgress?.({ phase, sent: Math.min(sent, total), total });
  if (total <= RELAY_PIECE_BYTES) {
    await relayRequest(
      "whole",
      {
        "content-type": "application/octet-stream",
        "x-upload-bucket": target.bucket,
        "x-upload-path": encodeURIComponent(target.path),
        "x-upload-token": target.token,
        "x-upload-content-type": contentType,
      },
      file,
      { signal, onSent: (sent) => progress("sending", sent) },
      () => progress("waiting", 0)
    );
    return target;
  }

  const fingerprint = await fileFingerprint(file);
  const key = `${signUrl}|${fingerprint.key}`;
  const parts = Math.ceil(total / RELAY_PIECE_BYTES);
  const sizeOf = (index: number) => Math.min(RELAY_PIECE_BYTES, total - index * RELAY_PIECE_BYTES);
  const uploadId = started?.uploadId ?? relayUploadId();
  const arrived = new Set<number>();
  const soFar = () => Array.from(arrived).reduce((sum, index) => sum + sizeOf(index), 0);
  /** What the server already has of this sending. Unknown: everything leaves again, which is always right. */
  const lookUp = async () => {
    arrived.clear();
    const { parts: there } = await relayRequest("status", JSON_HEADERS, JSON.stringify({ uploadId }), { signal }, () => progress("waiting", 0));
    for (const part of Array.isArray(there) ? (there as { index?: unknown; size?: unknown }[]) : []) {
      if (typeof part.index === "number" && part.index < parts && part.size === sizeOf(part.index)) arrived.add(part.index);
    }
  };

  try {
    if (started?.uploadId) await lookUp();
    rememberUpload(key, { uploadId });
    for (let attempt = 0; ; attempt++) {
      for (let index = 0; index < parts; index++) {
        if (arrived.has(index)) continue;
        const before = soFar();
        const from = Date.now();
        await relayRequest(
          "part",
          { "content-type": "application/octet-stream", "x-upload-id": uploadId, "x-upload-part": String(index), "x-upload-parts": String(parts) },
          file.slice(index * RELAY_PIECE_BYTES, index * RELAY_PIECE_BYTES + sizeOf(index)),
          { signal, onSent: (sent) => progress("sending", before + Math.min(sent, sizeOf(index))) },
          () => progress("waiting", before)
        );
        arrived.add(index);
        lastPace = { bytesPerMs: sizeOf(index) / Math.max(Date.now() - from, 1), at: Date.now() };
        progress("sending", soFar());
      }
      try {
        const { bucket, path, token } = target;
        const sha256 = fingerprint.content ? fingerprint.key : undefined;
        await relayRequest("complete", JSON_HEADERS, JSON.stringify({ bucket, path, token, uploadId, parts, size: total, contentType, sha256 }), { signal }, () => progress("waiting", total));
        forgetUpload(key);
        return target;
      } catch (error) {
        const code = error instanceof RelayError ? error.code : undefined;
        // Pieces that no longer add up to this file: the next try starts from fresh ones.
        if (code === "corrupt") forgetUpload(key);
        if (attempt > 0 || (code !== "expired" && code !== "incomplete")) throw error;
        if (code === "expired") target = await sign();
        else await lookUp();
      }
    }
  } catch (error) {
    if (error instanceof RelayError && error.lost && arrived.size > 0) throw new Error(KEPT_MESSAGE);
    throw error;
  }
}

const SIGN_COURSE_URL = "/api/upload/sign";

export async function uploadDocumentDirect(file: File, moduleId?: number, options: UploadOptions = {}): Promise<UploadedDocument> {
  const key = resumeKey(SIGN_COURSE_URL, file);
  const send = async () => (await uploadFileToSignedStorage(SIGN_COURSE_URL, {}, file, options)).path;
  const read = async (from: string) => {
    options.onProgress?.({ phase: "reading", sent: file.size, total: file.size });
    return fetchJsonWithTimeout(
      "/api/upload/finalize",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: from, fileName: file.name, ...(moduleId !== undefined ? { moduleId } : {}) }),
      },
      FINALIZE_TIMEOUT_MS,
      "L'extraction du document a pris trop de temps — le fichier est peut-être trop volumineux ou trop complexe. Réessaie, ou essaie un autre fichier."
    );
  };

  // This very file already arrived, and only its reading never answered: it doesn't leave twice.
  const waiting = hasStartedUploads() ? startedUpload(await key)?.path : undefined;
  let path = waiting ?? (await send());
  void key.then((known) => rememberUpload(known, { path }));
  let finalizeOutcome = await read(path);
  if (waiting && finalizeOutcome.status === 404) {
    forgetUpload(await key);
    path = await send();
    finalizeOutcome = await read(path);
  }
  if (finalizeOutcome.ok && finalizeOutcome.data?.success === true) forgetUpload(await key);
  const finalizeData = finalizeOutcome.data;
  if (!finalizeOutcome.ok || finalizeData?.success !== true) {
    const message = typeof finalizeData?.error === "string" ? finalizeData.error : "L'extraction du document a échoué.";
    if (finalizeData?.suggestOcr === true && typeof finalizeData.path === "string" && typeof finalizeData.fileName === "string") {
      throw new OcrSuggestedError(message, finalizeData.path, finalizeData.fileName);
    }
    throw new Error(message);
  }

  return {
    text: finalizeData.text as string,
    fileName: finalizeData.fileName as string,
    fileUrl: (finalizeData.fileUrl as string | null | undefined) ?? null,
    path,
    course: finalizeData.course as StudioCourseSummary | undefined,
  };
}

// OCR (mistral-ocr via OpenRouter) genuinely takes longer than normal
// extraction — real per-page server-side processing, not something this
// client controls. Comfortably under finalize-ocr/route.ts's own 280s
// maxDuration.
const FINALIZE_OCR_TIMEOUT_MS = 260_000;

/**
 * Explicit, student-initiated retry via OCR after uploadDocumentDirect threw
 * an OcrSuggestedError — a real, billed OpenRouter call (see
 * app/api/upload/finalize-ocr/route.ts's own header comment), so this is
 * never triggered automatically. `path`/`fileName` come straight from that
 * error; no re-upload needed, the file is already in Storage.
 */
export async function retryUploadWithOcr(path: string, fileName: string, moduleId?: number): Promise<UploadedDocument> {
  const outcome = await fetchJsonWithTimeout(
    "/api/upload/finalize-ocr",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path, fileName, ...(moduleId !== undefined ? { moduleId } : {}) }),
    },
    FINALIZE_OCR_TIMEOUT_MS,
    "L'extraction OCR a pris trop de temps — réessaie dans un instant, ou essaie un autre fichier."
  );
  const data = outcome.data;
  if (!outcome.ok || data?.success !== true) {
    throw new Error(typeof data?.error === "string" ? data.error : "L'extraction OCR a échoué.");
  }
  return {
    text: data.text as string,
    fileName: data.fileName as string,
    fileUrl: (data.fileUrl as string | null | undefined) ?? null,
    course: data.course as StudioCourseSummary | undefined,
  };
}
