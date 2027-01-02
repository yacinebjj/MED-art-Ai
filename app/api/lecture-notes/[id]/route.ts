import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { plainFailure } from "@/lib/plain-failure";
import { shownRecordings } from "@/lib/file-links";

export const runtime = "nodejs";

function parseJobId(rawId: string): number | null {
  const id = Number(rawId);
  return Number.isFinite(id) ? id : null;
}

interface LectureNotesJobRow {
  id: number;
  title: string;
  audio_urls: string[];
  transcript: string | null;
  smart_notes: string | null;
  status: "processing" | "done" | "failed";
  updated_at: string;
}

/**
 * Powers reopening a saved note (app/dashboard/audio-workspace/page.tsx's
 * "Notes récentes" list -> ?jobId=... view mode) — the job's `audio_urls`/
 * `smart_notes` were already written by app/api/lecture-notes/process; this
 * is simply the first read-back this feature has ever had (previously
 * nothing in the codebase ever queried `lecture_notes_jobs` after creation,
 * which is the whole reason a saved note appeared to "disappear").
 */
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  }

  const id = parseJobId(params.id);
  if (id === null) {
    return NextResponse.json({ success: false, error: "Identifiant invalide." }, { status: 400 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  }

  const supabase = getSupabaseAdmin();
  // .eq("user_id", ...) — same isolation as PATCH below: a student can only
  // ever read back their OWN job by id, never another student's by guessing.
  const { data: job, error } = await supabase
    .from("lecture_notes_jobs")
    .select("id, title, audio_urls, transcript, smart_notes, status, updated_at")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle<LectureNotesJobRow>();

  if (error) {
    console.error("[lecture-notes/[id]:get] Échec lecture Supabase:", error);
    return NextResponse.json({ success: false, error: plainFailure("read", error) }, { status: 500 });
  }
  if (!job) {
    return NextResponse.json({ success: false, error: "Note introuvable." }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    job: {
      id: job.id,
      title: job.title,
      audioUrls: await shownRecordings(job.audio_urls, user.id),
      transcript: job.transcript,
      smartNotes: job.smart_notes,
      status: job.status,
      updatedAt: job.updated_at,
    },
  });
}

/**
 * Powers the "Sauvegarder" button on the Audio to Smart Notes workspace
 * (app/dashboard/audio-workspace/page.tsx). The note is already persisted
 * the moment app/api/lecture-notes/process succeeds (status "done", real
 * row in `lecture_notes_jobs`) — this endpoint's real job is letting the
 * student rename it before confirming, not the persistence itself.
 */
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  }

  const rl = rateLimit(`lecture-notes-patch:${user.id}`, RATE_LIMITS.mutation);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: "Trop de requêtes — réessaie dans quelques minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } }
    );
  }

  const id = parseJobId(params.id);
  if (id === null) {
    return NextResponse.json({ success: false, error: "Identifiant invalide." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    return NextResponse.json({ success: false, error: plainFailure("request", error) }, { status: 400 });
  }

  const { title } = (body ?? {}) as { title?: unknown };
  if (typeof title !== "string" || !title.trim()) {
    return NextResponse.json({ success: false, error: "'title' est requis." }, { status: 400 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  }

  const supabase = getSupabaseAdmin();
  // .eq("user_id", ...) on the UPDATE itself is what stops one student from renaming another's note by guessing an id.
  const { error, count } = await supabase
    .from("lecture_notes_jobs")
    .update({ title: title.trim().slice(0, 200), updated_at: new Date().toISOString() }, { count: "exact" })
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    console.error("[lecture-notes/[id]:patch] Échec update Supabase:", error);
    return NextResponse.json({ success: false, error: plainFailure("save", error) }, { status: 500 });
  }
  if (count === 0) {
    return NextResponse.json({ success: false, error: "Note introuvable." }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}
