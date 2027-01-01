import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { PROGRAM_TEXT_CHARS } from "@/lib/ai/study-planner-prompts";
import { sanitizeForPostgres } from "@/lib/course-generation-shared";
import { extractDocumentText } from "@/lib/document-extraction";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { isOwnPath } from "@/lib/stored-file";
import { ensureProgramBucket, PROGRAM_BUCKET, programFormat, programPath, tooLarge } from "@/lib/study-planner/program-file";
import { plainFailure, studentErrorMessage } from "@/lib/plain-failure";

export const runtime = "nodejs"; // officeparser needs the Node runtime, not edge.
// Large image-heavy PDFs need more parsing time — see app/api/upload/route.ts's
// own comment for why (this is still subject to whatever hard ceiling the
// hosting platform enforces regardless of what's declared here).
export const maxDuration = 300;

const MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

async function uploadSourceFile(userId: string, buffer: Buffer, fileName: string, extension: string): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const supabase = getSupabaseAdmin();
    await ensureProgramBucket(supabase);

    const path = programPath(userId, fileName);
    const { error: uploadError } = await supabase.storage
      .from(PROGRAM_BUCKET)
      .upload(path, buffer, { contentType: MIME_TYPES[extension] ?? "application/octet-stream", upsert: false });
    if (uploadError) throw uploadError;

    return addressOf(path);
  } catch (error) {
    console.error("[study-planner/upload] Échec de l'upload vers Supabase Storage (non bloquant):", error);
    return null;
  }
}

/** What names the file in the plan (lib/stored-file.ts): it does not open it. */
const addressOf = (path: string) => getSupabaseAdmin().storage.from(PROGRAM_BUCKET).getPublicUrl(path).data.publicUrl;

/** The file the browser has sent straight to storage (./sign/route.ts), or the answer to give when it cannot be had. */
async function sentFile(request: NextRequest, userId: string): Promise<{ fileName: string; path: string } | NextResponse> {
  let body: { path?: unknown; fileName?: unknown };
  try {
    body = ((await request.json()) ?? {}) as typeof body;
  } catch (error) {
    return NextResponse.json({ success: false, error: plainFailure("request", error) }, { status: 400 });
  }
  const { path, fileName } = body;
  if (typeof path !== "string" || typeof fileName !== "string" || !fileName.trim()) {
    return NextResponse.json({ success: false, error: "Aucun fichier reçu." }, { status: 400 });
  }
  if (!isOwnPath(path, userId)) return NextResponse.json({ success: false, error: "Chemin de fichier invalide." }, { status: 403 });
  if (!isSupabaseConfigured()) return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  return { fileName, path };
}

/**
 * Upload for the Study Planner's "Programme officiel (Optionnel)" dropzone.
 * Body: `{ path, fileName }`, the file already in storage (step 2 after
 * ./sign/route.ts), or the file itself (FormData) from a page opened before
 * that existed: the host refuses those over ~4.5 MB.
 * PDF/DOCX/PPTX/TXT go through the same text-extraction pipeline as
 * /api/upload (kept as a separate route/bucket rather than reused directly,
 * so this feature's storage lifecycle never gets coupled to the Studio's).
 * Images (jpg/png/webp) are accepted and stored, but NOT parsed — there is
 * no OCR pipeline anywhere in this app today, so pretending to extract text
 * from an image would silently hand the AI generator empty/garbage context.
 * `imageOnly: true` tells the frontend to show an honest notice instead of
 * claiming the program was read.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  }

  const rl = rateLimit(`study-planner-upload:${user.id}`, RATE_LIMITS.mutation);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: "Trop de requêtes — réessaie dans quelques minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } }
    );
  }

  let sent: { fileName: string; path: string } | null = null;
  let file: File | null = null;
  if (request.headers.get("content-type")?.includes("application/json")) {
    const found = await sentFile(request, user.id);
    if (found instanceof NextResponse) return found;
    sent = found;
  } else {
    try {
      const entry = (await request.formData()).get("file");
      file = entry instanceof File ? entry : null;
    } catch (error) {
      return NextResponse.json({ success: false, error: plainFailure("request", error) }, { status: 400 });
    }
  }
  const fileName = sent?.fileName ?? file?.name;
  if (!fileName) return NextResponse.json({ success: false, error: "Aucun fichier reçu." }, { status: 400 });
  const format = programFormat(fileName);
  if ("problem" in format) return NextResponse.json({ success: false, error: format.problem }, { status: 400 });
  const size = file && tooLarge(file.size);
  if (size) return NextResponse.json({ success: false, error: size }, { status: 413 });

  // A picture is kept, not read: when it is already in storage there is nothing left to do but check it is there.
  const source = sent ? (await getSupabaseAdmin().storage.from(PROGRAM_BUCKET).download(sent.path)).data : file;
  if (!source) {
    return NextResponse.json({ success: false, error: "Le fichier envoyé est introuvable. Renvoie-le." }, { status: 404 });
  }
  const buffer = Buffer.from(await source.arrayBuffer());

  let text = "";
  if (!format.image) {
    try {
      // Only what the generation will read: a whole book would travel twice over the student's line for nothing.
      text = sanitizeForPostgres(await extractDocumentText(buffer, format.extension)).slice(0, PROGRAM_TEXT_CHARS);
    } catch (error) {
      console.error(`[study-planner/upload] Échec de l'extraction ${format.extension}:`, error);
      return NextResponse.json({ success: false, error: studentErrorMessage(error, "file") }, { status: 422 });
    }
  }

  const fileUrl = sent ? addressOf(sent.path) : await uploadSourceFile(user.id, buffer, fileName, format.extension);

  return NextResponse.json({ success: true, text, fileName, fileUrl, imageOnly: format.image });
}
