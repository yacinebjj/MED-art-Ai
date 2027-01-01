import { NextRequest, NextResponse } from "next/server";
import { plainFailure } from "@/lib/plain-failure";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { ensureProgramBucket, PROGRAM_BUCKET, programFormat, programPath, tooLarge } from "@/lib/study-planner/program-file";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * Step 1 of joining a programme to a study plan: where the browser may send
 * the file (lib/upload-client.ts), as app/api/upload/sign does for a course.
 * Step 2 is POST /api/study-planner/upload with the returned `path`.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  const rl = rateLimit(`study-planner-sign:${user.id}`, RATE_LIMITS.mutation);
  if (!rl.allowed) {
    return NextResponse.json({ success: false, error: "Trop de requêtes. Réessaie dans quelques minutes." }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } });
  }

  let body: { fileName?: unknown; fileSize?: unknown };
  try {
    body = ((await request.json()) ?? {}) as typeof body;
  } catch (error) {
    return NextResponse.json({ success: false, error: plainFailure("request", error) }, { status: 400 });
  }
  const { fileName, fileSize } = body;
  if (typeof fileName !== "string" || !fileName.trim() || typeof fileSize !== "number" || !Number.isFinite(fileSize) || fileSize <= 0) {
    return NextResponse.json({ success: false, error: "Aucun fichier reçu." }, { status: 400 });
  }
  const format = programFormat(fileName);
  if ("problem" in format) return NextResponse.json({ success: false, error: format.problem }, { status: 400 });
  const size = tooLarge(fileSize);
  if (size) return NextResponse.json({ success: false, error: size }, { status: 413 });
  if (!isSupabaseConfigured()) return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });

  try {
    const supabase = getSupabaseAdmin();
    await ensureProgramBucket(supabase);
    const { data, error } = await supabase.storage.from(PROGRAM_BUCKET).createSignedUploadUrl(programPath(user.id, fileName));
    if (error) throw error;
    return NextResponse.json({ success: true, path: data.path, token: data.token, bucket: PROGRAM_BUCKET });
  } catch (error) {
    console.error("[study-planner/upload/sign]", error);
    return NextResponse.json({ success: false, error: "Impossible de préparer l'envoi du fichier. Réessaie dans un instant." }, { status: 500 });
  }
}
