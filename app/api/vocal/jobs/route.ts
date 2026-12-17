import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { isAdminEmail } from "@/lib/admin/access";
import { VOCAL_BUCKET, VOCAL_PART_BYTES, isVocalKind, vocalFileProblem, vocalPartPaths, type VocalKind } from "@/lib/vocal/shared";
import {
  VOCAL_COLUMNS,
  VOCAL_RESULT_VERSION,
  ensureVocalBucket,
  isVocalSchemaMissing,
  removeVocalAudio,
  settleStaleVocalJob,
  toVocalJob,
  toVocalSummary,
  vocalBlockedResponse,
  vocalQuotaFrom,
  vocalSetupResponse,
  type Supabase,
  type VocalRow,
} from "@/lib/vocal/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA_RE = /^[0-9a-f]{64}$/;
const NO_STORE = { "Cache-Control": "no-store" };

function fail(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status });
}

function clean(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim().slice(0, max);
  return text || null;
}

/**
 * GET            → the student's recent vocals + their 24 h quota.
 * GET ?id=…      → one vocal with its explanation (partial while it's being written).
 * POST           → reserve a vocal: instant copy if the same recording was already
 *                  explained, else one signed upload slot per 5 MB slice (the bytes
 *                  go browser → Storage, never through this function).
 */
export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return fail("Tu dois être connecté(e).", 401);
  if (!isSupabaseConfigured()) return fail("Supabase n'est pas configuré sur le serveur.", 500);
  const supabase = getSupabaseAdmin();

  const id = request.nextUrl.searchParams.get("id");
  if (id) {
    if (!UUID_RE.test(id)) return fail("Identifiant invalide.", 400);
    const { data, error } = await supabase.from("vocal_jobs").select(`${VOCAL_COLUMNS}, result_md`).eq("id", id).eq("user_id", user.id).maybeSingle<VocalRow>();
    if (error) return isVocalSchemaMissing(error) ? vocalSetupResponse() : fail("Erreur serveur — réessaie.", 500);
    if (!data) return fail("Vocal introuvable.", 404);
    const row = await settleStaleVocalJob(supabase, data);
    return NextResponse.json({ success: true, job: toVocalJob(row) }, { headers: NO_STORE });
  }

  const unlimited = isAdminEmail(user.email);
  const { data, error } = await supabase
    .from("vocal_jobs")
    .select(VOCAL_COLUMNS)
    .eq("user_id", user.id)
    .neq("status", "uploading")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    if (isVocalSchemaMissing(error)) return NextResponse.json({ success: true, setup: true, jobs: [], quota: { unlimited, nextAt: null, busy: false } }, { headers: NO_STORE });
    return fail("Erreur serveur — réessaie.", 500);
  }
  const rows = await Promise.all(((data ?? []) as VocalRow[]).map((row) => settleStaleVocalJob(supabase, row)));
  return NextResponse.json({ success: true, jobs: rows.map(toVocalSummary), quota: vocalQuotaFrom(rows, unlimited) }, { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return fail("Tu dois être connecté(e).", 401);
  const limit = rateLimit(`vocal-jobs:${user.id}`, RATE_LIMITS.mutation);
  if (!limit.allowed) {
    return NextResponse.json({ success: false, error: "Trop de requêtes — réessaie dans quelques minutes." }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds(limit)) } });
  }
  if (!isSupabaseConfigured()) return fail("Supabase n'est pas configuré sur le serveur.", 500);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return fail("Requête invalide.", 400);
  const fileName = clean(body.fileName, 180) ?? "audio";
  const mimeType = clean(body.mimeType, 100) ?? "";
  const fileSize = typeof body.fileSize === "number" && Number.isInteger(body.fileSize) ? body.fileSize : 0;
  const problem = vocalFileProblem({ name: fileName, type: mimeType, size: fileSize });
  if (problem) return fail(problem, 400);
  const kind: VocalKind = isVocalKind(body.kind) ? body.kind : "td";
  const topic = clean(body.topic, 120);
  const sha256 = typeof body.sha256 === "string" && SHA_RE.test(body.sha256) ? body.sha256 : null;
  const supabase = getSupabaseAdmin();

  // 1. Same recording already explained (by anyone): instant and free, yet still the student's 1 vocal / 24 h
  //    (admins excepted). A student whose vocal is already used skips this and gets step 2's "blocked" answer.
  const unlimited = isAdminEmail(user.email);
  if (sha256 && (unlimited || !(await hasChargedVocal(supabase, user.id)))) {
    const cached = await copyCachedResult(supabase, user.id, sha256, { fileName, fileSize, mimeType, kind, topic }, !unlimited);
    if (cached === "setup") return vocalSetupResponse();
    if (cached) return NextResponse.json({ success: true, cached: true, jobId: cached });
  }

  // 2. Atomic reservation (advisory lock per student): 1 vocal / 24 h, one at a time.
  const jobId = randomUUID();
  const parts = Math.ceil(fileSize / VOCAL_PART_BYTES);
  const { data, error } = await supabase.rpc("vocal_reserve_job", {
    p_user_id: user.id,
    p_job_id: jobId,
    p_kind: kind,
    p_topic: topic,
    p_file_name: fileName,
    p_file_size: fileSize,
    p_mime_type: mimeType || null,
    p_parts: parts,
    p_unlimited: isAdminEmail(user.email),
  });
  if (error) return isVocalSchemaMissing(error) ? vocalSetupResponse() : fail("Erreur serveur — réessaie.", 500);
  const reserved = data as { ok?: boolean; reason?: string; next_at?: string | null; abandoned?: { id: string; parts: number }[] } | null;
  if (!reserved?.ok) return vocalBlockedResponse(reserved ?? {});
  for (const old of reserved.abandoned ?? []) await removeVocalAudio(supabase, user.id, old.id, old.parts);

  // 3. One signed upload slot per slice.
  const paths = vocalPartPaths(user.id, jobId, parts);
  let uploads = await signUploads(supabase, paths);
  if (!uploads) {
    await ensureVocalBucket(supabase);
    uploads = await signUploads(supabase, paths);
  }
  if (!uploads) {
    await supabase.from("vocal_jobs").delete().eq("id", jobId);
    return fail("Stockage audio indisponible — réessaie dans un instant.", 503);
  }
  return NextResponse.json({ success: true, jobId, bucket: VOCAL_BUCKET, partBytes: VOCAL_PART_BYTES, uploads });
}

async function signUploads(supabase: Supabase, paths: string[]): Promise<{ path: string; token: string }[] | null> {
  const signed = await Promise.all(paths.map((key) => supabase.storage.from(VOCAL_BUCKET).createSignedUploadUrl(key, { upsert: true })));
  if (signed.some((item) => item.error || !item.data?.token)) return null;
  return signed.map((item, index) => ({ path: item.data?.path ?? paths[index], token: item.data?.token ?? "" }));
}

async function copyCachedResult(
  supabase: Supabase,
  userId: string,
  sha256: string,
  meta: { fileName: string; fileSize: number; mimeType: string; kind: VocalKind; topic: string | null },
  counted: boolean
): Promise<string | "setup" | null> {
  // Only server-computed hashes (lib/vocal/pipeline.ts) are ever stored: a client can't plant a fake result.
  const { data: hit, error } = await supabase
    .from("vocal_jobs")
    .select("title, result_md")
    .eq("audio_sha256", sha256)
    .eq("status", "done")
    .like("model", `${VOCAL_RESULT_VERSION}%`)
    .not("result_md", "is", null)
    .order("completed_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ title: string | null; result_md: string | null }>();
  if (error) return isVocalSchemaMissing(error) ? "setup" : null;
  if (!hit?.result_md) return null;
  const id = randomUUID();
  const now = new Date().toISOString();
  const { error: insertError } = await supabase.from("vocal_jobs").insert({
    id,
    user_id: userId,
    status: "done",
    kind: meta.kind,
    topic: meta.topic,
    file_name: meta.fileName,
    file_size: meta.fileSize,
    mime_type: meta.mimeType || null,
    parts: 0,
    audio_sha256: sha256,
    counts_quota: counted,
    charged_at: counted ? now : null,
    model: "cache",
    title: hit.title,
    result_md: hit.result_md,
    completed_at: now,
    updated_at: now,
  });
  return insertError ? null : id;
}

/** A vocal already charged to this student in the last 24 h (running or done). On error, answer yes: fail closed. */
async function hasChargedVocal(supabase: Supabase, userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("vocal_jobs")
    .select("id")
    .eq("user_id", userId)
    .eq("counts_quota", true)
    .in("status", ["processing", "done"])
    .gt("charged_at", new Date(Date.now() - 86_400_000).toISOString())
    .limit(1);
  return Boolean(error) || (data?.length ?? 0) > 0;
}
