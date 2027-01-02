import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { errorMessage, sanitizeForPostgres } from "@/lib/course-generation-shared";
import { SOURCE_FILES_BUCKET } from "@/lib/course-source-storage";
import { signFile } from "@/lib/file-links";
import { isOwnPath } from "@/lib/stored-file";
import { CourseQuotaError, createStudioCourse } from "@/lib/studio-course-create";
import { peekCourseCreation } from "@/lib/subscription";
import { quotaBlockedResponse } from "@/lib/quota-response";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { CHEAP_VISION_MODEL, extractPdfTextViaOcr, OpenRouterError } from "@/lib/ai/openrouter";
import { runThroughLedger } from "@/lib/ai/generation-ledger";
import { sha256Hex } from "@/lib/hash";
import { errorCode, reportIncident } from "@/lib/military/report";
import { studentErrorMessage } from "@/lib/plain-failure";

export const runtime = "nodejs";
// Generous but bounded — OCR processing time is OpenRouter's own
// server-side mistral-ocr engine, not something this route controls
// directly; see extractPdfTextViaOcr's own timeoutMs (240s) for the actual
// abort point. This just needs enough headroom above that for the Storage
// lookup, DB write, and response serialization.
export const maxDuration = 280;

/** In seconds: how long the link given to the OCR service opens the PDF. */
const OCR_LINK_SECONDS = 600;

/**
 * OCR fallback for a PDF that /api/upload/finalize already rejected as
 * having no real text layer (`suggestOcr: true` in that response — see its
 * own comment). Explicitly a SEPARATE, user-initiated step, not an automatic
 * retry: this is a real, billed OpenRouter call (mistral-ocr, ~$0.0002/page
 * — see extractPdfTextViaOcr's own header comment for why this approach was
 * chosen over building local PDF-rasterization + Tesseract), so the student
 * must explicitly opt in via a UI action rather than this firing silently
 * every time normal extraction comes up short.
 *
 * Body: `{ path, fileName, moduleId? }` — the SAME path/fileName finalize's
 * own response already returned; the file is already sitting in Storage
 * from the original upload, so this never needs the file re-uploaded.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  }

  const rl = rateLimit(`upload-finalize-ocr:${user.id}`, RATE_LIMITS.ai);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: "Trop de requêtes — réessaie dans quelques minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "Corps de requête JSON invalide." }, { status: 400 });
  }

  const { path, fileName, moduleId } = (body ?? {}) as { path?: unknown; fileName?: unknown; moduleId?: unknown };
  if (typeof path !== "string" || !path.trim()) {
    return NextResponse.json({ success: false, error: "'path' est requis." }, { status: 400 });
  }
  if (typeof fileName !== "string" || !fileName.trim()) {
    return NextResponse.json({ success: false, error: "'fileName' est requis." }, { status: 400 });
  }
  if (moduleId !== undefined && (typeof moduleId !== "number" || !Number.isFinite(moduleId))) {
    return NextResponse.json({ success: false, error: "'moduleId' doit être un nombre." }, { status: 400 });
  }
  // Course quota checked BEFORE the extraction work (reserved for real in createStudioCourse).
  if (typeof moduleId === "number") {
    const peek = await peekCourseCreation(user.id);
    if (!peek.allowed) return quotaBlockedResponse(peek);
  }
  if (!isOwnPath(path, user.id)) {
    return NextResponse.json({ success: false, error: "Chemin de fichier invalide." }, { status: 403 });
  }
  if (!fileName.toLowerCase().endsWith(".pdf")) {
    return NextResponse.json({ success: false, error: "L'extraction OCR n'est disponible que pour les fichiers PDF." }, { status: 400 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  }

  const supabase = getSupabaseAdmin();
  // The file's address, kept with the course (lib/stored-file.ts). The file is
  // already confirmed to exist from the original /api/upload/finalize call that
  // suggested this OCR retry.
  const { data: publicUrlData } = supabase.storage.from(SOURCE_FILES_BUCKET).getPublicUrl(path);
  const fileUrl = publicUrlData.publicUrl;

  // Content address of the PDF itself: the same polycopié (byte-identical
  // file) OCR'd for one student is not paid for again by the next — nor by a
  // retry of the same upload. Null on any download error: OCR runs as before.
  const fileDigest = await digestStoredFile(supabase, path);
  // OpenRouter's file-parser plugin fetches the PDF itself: through a link that opens it for this reading only.
  const runOcr = async () => (await extractPdfTextViaOcr(await signFile(SOURCE_FILES_BUCKET, path, OCR_LINK_SECONDS), fileName)).text;

  let text: string;
  try {
    const rawText = fileDigest
      ? await runThroughLedger(
          {
            namespace: "pdf-ocr",
            // Engine + model in the key: switching either re-OCRs instead of serving the old output.
            // CHEAP_VISION_MODEL is the value OCR_MODEL resolves to in lib/ai/openrouter.ts (read only, never changed here).
            key: { fileSha256: fileDigest, model: CHEAP_VISION_MODEL, engine: "mistral-ocr" },
            // 280s route budget, OCR call up to 240s: only a short wait for a peer is affordable.
            peerWaitMs: 25_000,
            leaseMs: 250_000,
            isValid: (value) => typeof value === "string" && value.trim().length >= 50,
          },
          runOcr
        )
      : await runOcr();
    text = sanitizeForPostgres(rawText);
  } catch (error) {
    reportIncident("SLD-INTAKE", { severity: "warning", route: "/api/upload/finalize-ocr", title: "Scanned course could not be read", code: errorCode(error), facts: { stage: "ocr" }, userId: user.id });
    if (error instanceof OpenRouterError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error("[upload/finalize-ocr] Échec extraction OCR:", error);
    return NextResponse.json({ success: false, error: studentErrorMessage(error, "file") }, { status: 502 });
  }

  if (text.length < 50) {
    return NextResponse.json(
      {
        success: false,
        error: "L'extraction OCR n'a pas trouvé de texte exploitable non plus — ce document est peut-être illisible ou vide. Essaie un autre fichier.",
      },
      { status: 422 }
    );
  }

  if (typeof moduleId === "number") {
    try {
      const course = await createStudioCourse({ userId: user.id, moduleId, title: fileName, rawText: text, sourceFileUrl: fileUrl });
      return NextResponse.json({ success: true, course, text, fileName, fileUrl });
    } catch (error) {
      if (error instanceof CourseQuotaError) return quotaBlockedResponse(error.gate);
      console.error("[upload/finalize-ocr] Échec création du cours:", error);
      reportIncident("SLD-INTAKE", { severity: "warning", route: "/api/upload/finalize-ocr", title: "Scanned course read but not created", code: errorCode(error), facts: { stage: "save" }, userId: user.id });
      return NextResponse.json({ success: false, error: studentErrorMessage(error) }, { status: 500 });
    }
  }

  return NextResponse.json({ success: true, text, fileName, fileUrl });
}

async function digestStoredFile(supabase: ReturnType<typeof getSupabaseAdmin>, path: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.storage.from(SOURCE_FILES_BUCKET).download(path);
    if (error || !data) return null;
    return sha256Hex(Buffer.from(await data.arrayBuffer()));
  } catch (error) {
    console.error("[upload/finalize-ocr] Empreinte du PDF impossible (OCR sans ledger):", errorMessage(error));
    return null;
  }
}
