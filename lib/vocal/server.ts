import { NextResponse } from "next/server";
import type { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  VOCAL_BUCKET,
  VOCAL_DAY_MS,
  VOCAL_STALE_MS,
  isVocalKind,
  vocalPartPaths,
  type VocalJob,
  type VocalJobSummary,
  type VocalQuota,
  type VocalStatus,
} from "@/lib/vocal/shared";

/** Server half of the vocal feature (routes + pipeline): row mapping, storage cleanup, shared responses. */

export type Supabase = ReturnType<typeof getSupabaseAdmin>;

/**
 * Prefix of `model` on results written by the word-for-word pipeline (transcript first). The shared
 * cache only ever serves these: explanations made before it (from cut, sped-up audio) are never reused.
 */
export const VOCAL_RESULT_VERSION = "stt2:";

export const VOCAL_COLUMNS =
  "id, user_id, status, stage, kind, topic, file_name, file_size, parts, title, error, model, counts_quota, charged_at, source_seconds, processed_seconds, created_at, updated_at, completed_at";

export interface VocalRow {
  id: string;
  user_id: string;
  status: string;
  stage: string | null;
  kind: string;
  topic: string | null;
  file_name: string | null;
  file_size: number | null;
  parts: number | null;
  title: string | null;
  error: string | null;
  model: string | null;
  counts_quota: boolean | null;
  charged_at: string | null;
  source_seconds: number | null;
  processed_seconds: number | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  result_md?: string | null;
}

const STATUSES: readonly VocalStatus[] = ["uploading", "processing", "done", "failed"];

export function toVocalSummary(row: VocalRow): VocalJobSummary {
  return {
    id: row.id,
    status: (STATUSES as readonly string[]).includes(row.status) ? (row.status as VocalStatus) : "failed",
    stage: row.stage,
    kind: isVocalKind(row.kind) ? row.kind : "td",
    topic: row.topic,
    fileName: row.file_name,
    fileSize: Number(row.file_size ?? 0),
    title: row.title,
    error: row.error,
    cached: row.model === "cache",
    sourceSeconds: row.source_seconds,
    processedSeconds: row.processed_seconds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export function toVocalJob(row: VocalRow): VocalJob {
  return { ...toVocalSummary(row), resultMd: row.result_md ?? null };
}

/** The migration (supabase/migrations/20261212_vocal_sessions.sql) hasn't been run yet. */
export function isVocalSchemaMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (["42P01", "42883", "PGRST202", "PGRST205"].includes(error.code ?? "")) return true;
  const message = (error.message ?? "").toLowerCase();
  return message.includes("vocal_") && (message.includes("does not exist") || message.includes("could not find"));
}

export function vocalSetupResponse() {
  return NextResponse.json({ success: false, setup: true, error: "Le module Vocal est en cours d'activation — réessaie un peu plus tard." }, { status: 503 });
}

export function vocalBlockedResponse(block: { reason?: string; next_at?: string | null }) {
  switch (block.reason) {
    case "busy":
      return NextResponse.json({ success: false, reason: "busy", error: "Un vocal est déjà en cours d'analyse — attends qu'il se termine." }, { status: 409 });
    case "state":
      return NextResponse.json({ success: false, reason: "state", error: "Ce vocal est déjà lancé ou terminé." }, { status: 409 });
    case "attempts":
      return NextResponse.json({ success: false, reason: "attempts", nextAt: block.next_at ?? null, error: "Trop d'essais en 24 h — réessaie plus tard." }, { status: 429 });
    default:
      return NextResponse.json({ success: false, reason: "quota", nextAt: block.next_at ?? null, error: "Tu as déjà utilisé ton vocal des dernières 24 h." }, { status: 429 });
  }
}

/** Best effort: the slices are only needed until the pipeline has read them. */
export async function removeVocalAudio(supabase: Supabase, userId: string, jobId: string, parts: number | null | undefined): Promise<void> {
  const paths = vocalPartPaths(userId, jobId, parts ?? 0);
  if (!paths.length) return;
  try {
    await supabase.storage.from(VOCAL_BUCKET).remove(paths);
  } catch {
    /* an orphan slice is harmless (private bucket) */
  }
}

export async function ensureVocalBucket(supabase: Supabase): Promise<void> {
  try {
    await supabase.storage.createBucket(VOCAL_BUCKET, { public: false, fileSizeLimit: 10 * 1024 * 1024 });
  } catch {
    /* already exists */
  }
}

/** A "processing" job with no heartbeat for VOCAL_STALE_MS died mid-flight: failed, refunded, audio removed. */
export async function settleStaleVocalJob(supabase: Supabase, row: VocalRow): Promise<VocalRow> {
  if (row.status !== "processing" || Date.now() - Date.parse(row.updated_at) < VOCAL_STALE_MS) return row;
  const now = new Date().toISOString();
  const error = "Le traitement a été interrompu (délai dépassé). Essai non décompté — relance ton vocal.";
  const { error: updateError } = await supabase
    .from("vocal_jobs")
    .update({ status: "failed", stage: null, error, counts_quota: false, charged_at: null, updated_at: now })
    .eq("id", row.id)
    .eq("status", "processing")
    .lt("updated_at", new Date(Date.now() - VOCAL_STALE_MS).toISOString());
  if (updateError) return row;
  await removeVocalAudio(supabase, row.user_id, row.id, row.parts);
  return { ...row, status: "failed", stage: null, error, counts_quota: false, charged_at: null, updated_at: now };
}

export function vocalQuotaFrom(rows: VocalRow[], unlimited: boolean): VocalQuota {
  const now = Date.now();
  const busy = rows.some((row) => row.status === "processing" && now - Date.parse(row.updated_at) < VOCAL_STALE_MS);
  if (unlimited) return { unlimited: true, nextAt: null, busy };
  let next = 0;
  for (const row of rows) {
    if (row.status !== "done" || !row.counts_quota || !row.charged_at) continue;
    const at = Date.parse(row.charged_at) + VOCAL_DAY_MS;
    if (at > now && at > next) next = at;
  }
  return { unlimited: false, nextAt: next ? new Date(next).toISOString() : null, busy };
}
