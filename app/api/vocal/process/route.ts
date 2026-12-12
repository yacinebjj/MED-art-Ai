import { NextRequest, NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { isAdminEmail } from "@/lib/admin/access";
import { runVocalJob } from "@/lib/vocal/pipeline";
import { VOCAL_BUCKET } from "@/lib/vocal/shared";
import { isVocalSchemaMissing, vocalBlockedResponse, vocalSetupResponse } from "@/lib/vocal/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The background analysis (download → ffmpeg → model stream) lives on through waitUntil up to this ceiling.
export const maxDuration = 300;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Body `{ jobId }` once every slice is in Storage: claims the job atomically
 * (vocal_claim_job — double clicks and second tabs get 409), answers 202 at
 * once and runs lib/vocal/pipeline.ts in the background. The client polls
 * GET /api/vocal/jobs?id=….
 */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  const limit = rateLimit(`vocal-process:${user.id}`, RATE_LIMITS.mutation);
  if (!limit.allowed) {
    return NextResponse.json({ success: false, error: "Trop de requêtes — réessaie dans quelques minutes." }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds(limit)) } });
  }
  if (!isSupabaseConfigured()) return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });

  const body = (await request.json().catch(() => null)) as { jobId?: unknown } | null;
  const jobId = typeof body?.jobId === "string" ? body.jobId : "";
  if (!UUID_RE.test(jobId)) return NextResponse.json({ success: false, error: "Identifiant de vocal invalide." }, { status: 400 });
  const supabase = getSupabaseAdmin();

  const { data: job, error: jobError } = await supabase
    .from("vocal_jobs")
    .select("id, status, parts")
    .eq("id", jobId)
    .eq("user_id", user.id)
    .maybeSingle<{ id: string; status: string; parts: number }>();
  if (jobError) return isVocalSchemaMissing(jobError) ? vocalSetupResponse() : NextResponse.json({ success: false, error: "Erreur serveur — réessaie." }, { status: 500 });
  if (!job) return NextResponse.json({ success: false, error: "Vocal introuvable — renvoie le fichier." }, { status: 404 });
  if (job.status !== "uploading") return vocalBlockedResponse({ reason: "state" });

  // Every slice must be stored before an attempt is spent.
  const { data: stored } = await supabase.storage.from(VOCAL_BUCKET).list(`${user.id}/${jobId}`, { limit: 200 });
  if ((stored?.length ?? 0) < job.parts) return NextResponse.json({ success: false, error: "L'envoi n'est pas complet — renvoie le fichier." }, { status: 400 });

  const { data, error } = await supabase.rpc("vocal_claim_job", { p_user_id: user.id, p_job_id: jobId, p_unlimited: isAdminEmail(user.email) });
  if (error) return isVocalSchemaMissing(error) ? vocalSetupResponse() : NextResponse.json({ success: false, error: "Erreur serveur — réessaie." }, { status: 500 });
  const claim = data as { ok?: boolean; reason?: string; next_at?: string | null } | null;
  if (!claim?.ok) return vocalBlockedResponse(claim ?? {});

  waitUntil(runVocalJob(jobId).catch((crash) => console.error("[vocal] pipeline crashed:", crash)));
  return NextResponse.json({ success: true, jobId, status: "processing" }, { status: 202 });
}
