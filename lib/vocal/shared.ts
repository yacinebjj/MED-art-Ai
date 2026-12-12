/**
 * Vocal du prof — what the browser (components/vocal/*) and the server
 * (app/api/vocal/*, lib/vocal/pipeline.ts) must agree on. No server imports.
 */

/** Ceiling on the recording: checked in the browser, at reservation, and on the bytes actually stored. */
export const VOCAL_MAX_BYTES = 100 * 1024 * 1024;
/** The browser sends the file in slices of this size (one signed upload each): no object ever nears a Storage size ceiling. */
export const VOCAL_PART_BYTES = 5 * 1024 * 1024;
export const VOCAL_BUCKET = "vocal-sessions";
/** A "processing" job silent this long was killed mid-flight: shown as failed, never charged. */
export const VOCAL_STALE_MS = 6 * 60 * 1000;
export const VOCAL_DAY_MS = 24 * 60 * 60 * 1000;

export const VOCAL_EXTENSIONS = ["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "webm", "amr", "3gp", "3gpp", "flac", "mp4", "mpeg", "mpga", "wma", "aiff", "aif", "caf"] as const;
export const VOCAL_ACCEPT = `audio/*,${VOCAL_EXTENSIONS.map((ext) => `.${ext}`).join(",")}`;

export type VocalKind = "td" | "cours" | "discussion";
export const VOCAL_KINDS: readonly { id: VocalKind; fr: string; en: string }[] = [
  { id: "td", fr: "TD", en: "Tutorial" },
  { id: "cours", fr: "Cours", en: "Lecture" },
  { id: "discussion", fr: "Discussion", en: "Discussion" },
];

export function isVocalKind(value: unknown): value is VocalKind {
  return value === "td" || value === "cours" || value === "discussion";
}

export type VocalStatus = "uploading" | "processing" | "done" | "failed";

export interface VocalJobSummary {
  id: string;
  status: VocalStatus;
  /** queued → optimizing → listening → writing while processing. */
  stage: string | null;
  kind: VocalKind;
  topic: string | null;
  fileName: string | null;
  fileSize: number;
  title: string | null;
  error: string | null;
  cached: boolean;
  sourceSeconds: number | null;
  processedSeconds: number | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface VocalJob extends VocalJobSummary {
  /** The explanation (partial while status is "processing" and stage "writing"). */
  resultMd: string | null;
}

export interface VocalQuota {
  unlimited: boolean;
  /** When the next vocal may start (ISO); null = available now. */
  nextAt: string | null;
  busy: boolean;
}

export function vocalExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} Mo`;
}

/** Why this file can't be sent (French), or null when it can. */
export function vocalFileProblem(file: { name: string; type: string; size: number }): string | null {
  if (!file.size) return "Ce fichier est vide.";
  if (file.size > VOCAL_MAX_BYTES) return `Fichier trop lourd (${formatMegabytes(file.size)}) — maximum 100 Mo.`;
  const type = (file.type || "").toLowerCase();
  const audioType = type.startsWith("audio/") || type === "video/mp4" || type === "video/webm" || type === "video/3gpp" || type === "application/ogg";
  if (!audioType && !(VOCAL_EXTENSIONS as readonly string[]).includes(vocalExtension(file.name))) {
    return "Format non reconnu — envoie un fichier audio (MP3, M4A, WAV, OGG, OPUS, WEBM, AAC…).";
  }
  return null;
}

/** Storage keys of a job's slices, in order. */
export function vocalPartPaths(userId: string, jobId: string, parts: number): string[] {
  return Array.from({ length: Math.max(0, parts) }, (_, index) => `${userId}/${jobId}/${String(index).padStart(3, "0")}.part`);
}
