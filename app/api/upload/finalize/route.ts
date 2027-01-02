import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { errorMessage, sanitizeForPostgres } from "@/lib/course-generation-shared";
import { ACCEPTED_DOCUMENT_EXTENSIONS, extractDocumentText } from "@/lib/document-extraction";
import { SOURCE_FILES_BUCKET } from "@/lib/course-source-storage";
import { isOwnPath } from "@/lib/stored-file";
import { CourseQuotaError, createStudioCourse } from "@/lib/studio-course-create";
import { peekCourseCreation } from "@/lib/subscription";
import { quotaBlockedResponse } from "@/lib/quota-response";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { errorCode, reportIncident } from "@/lib/military/report";
import { studentErrorMessage } from "@/lib/plain-failure";

export const runtime = "nodejs"; // officeparser needs the Node runtime, not edge.
export const maxDuration = 300; // a large/image-heavy PDF can take a while to parse — see app/api/upload/route.ts's own identical comment.

/**
 * Turns a raw extraction error into an actionable French message instead of
 * whatever raw string officeparser/pdfjs-dist happened to throw — "bulletproof
 * error handling" per the production report this fixes: a crash should never
 * just surface a cryptic internal error with no next step for the student.
 * Pattern-matched against known, real failure classes (see
 * lib/document-extraction.ts's own investigation comments); anything
 * unrecognized returns the raw message: it is reported, and the student reads a plain sentence instead.
 */
function classifyExtractionError(error: unknown): string {
  const raw = errorMessage(error);
  const lower = raw.toLowerCase();
  if (lower.includes("trop de temps")) {
    return raw; // already the clear, specific timeout message from extractDocumentText.
  }
  if (lower.includes("password") || lower.includes("encrypted") || lower.includes("mot de passe")) {
    return "Ce fichier est protégé par un mot de passe — retire la protection puis réessaie.";
  }
  if (
    lower.includes("end of central directory") ||
    lower.includes("invalid xml") ||
    lower.includes("failed to open zip") ||
    lower.includes("corrupt")
  ) {
    return "Ce fichier semble corrompu ou dans un format invalide — essaie de le réexporter puis réessaie.";
  }
  return raw;
}

/**
 * Step 2 of the direct-to-storage upload pipeline (see app/api/upload/sign
 * for step 1). The browser has already PUT the file bytes straight to
 * Supabase Storage using the signed URL from step 1 — this route never
 * receives the file body itself, only a tiny JSON pointer to where it
 * already lives, so it's never subject to Vercel's ~4.5 MB request-body
 * ceiling regardless of how large the actual file is. Downloads the file
 * SERVER-TO-SERVER from Storage (not bound by that same request-body limit
 * — it's an outbound/inbound call between this server and Supabase, not an
 * incoming client request), extracts its text exactly like the legacy
 * /api/upload route did, and returns the identical response shape
 * ({success, text, fileName, fileUrl}) so nothing downstream of this call
 * (app/dashboard/module/[id]/page.tsx's handleFileSelected, the Assistant's
 * handlePdfFileChosen) needs to change beyond how they get here.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  }

  const rl = rateLimit(`upload-finalize:${user.id}`, RATE_LIMITS.ai);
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
  // Optional — when the caller already knows which curriculum module this
  // upload belongs to (the Studio workspace flow), pass it here and this
  // route creates the studio_courses row directly, server-to-server, instead
  // of returning the (possibly large) extracted text for the browser to turn
  // around and POST straight back to /api/studio/courses. That round-trip
  // would reintroduce, one hop later, the exact request-body-size problem
  // this whole direct-to-storage pipeline exists to avoid — a huge course's
  // extracted text is exactly the kind of payload that could itself approach
  // Vercel's ~4.5 MB request-body ceiling. Absent for callers that only want
  // the extracted text with no course row at all (the Assistant's "Importer
  // un PDF" attachment flow).
  if (moduleId !== undefined && (typeof moduleId !== "number" || !Number.isFinite(moduleId))) {
    return NextResponse.json({ success: false, error: "'moduleId' doit être un nombre." }, { status: 400 });
  }
  // Every uploaded file's path is namespaced `${userId}/...` (see
  // buildSourceFilePath) — this is the one check standing in for real
  // Storage-level RLS on the download side, refusing to finalize a path
  // that doesn't belong to the caller even if they somehow guessed/leaked
  // another student's object path.
  if (!isOwnPath(path, user.id)) {
    return NextResponse.json({ success: false, error: "Chemin de fichier invalide." }, { status: 403 });
  }

  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (!ACCEPTED_DOCUMENT_EXTENSIONS.includes(extension)) {
    return NextResponse.json(
      { success: false, error: `Format non supporté (reçu : ".${extension}"). Formats acceptés : PDF, DOCX, PPTX, TXT.` },
      { status: 400 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  }

  const supabase = getSupabaseAdmin();
  const fileUrl = supabase.storage.from(SOURCE_FILES_BUCKET).getPublicUrl(path).data.publicUrl;

  if (typeof moduleId === "number") {
    // The same file announced again: its course is there, and only the answer was lost on the way to the phone.
    const { data: existing } = await supabase
      .from("studio_courses")
      .select("id, title, created_at, raw_text")
      .eq("user_id", user.id)
      .eq("curriculum_module_id", moduleId)
      .eq("source_file_url", fileUrl)
      .limit(1);
    const [course] = (existing ?? []) as { id: number; title: string; created_at: string; raw_text: string | null }[];
    if (course?.raw_text) {
      return NextResponse.json({ success: true, course: { id: course.id, title: course.title, createdAt: course.created_at }, text: course.raw_text, fileName, fileUrl });
    }
    // Course quota checked BEFORE the extraction work (reserved for real in createStudioCourse).
    const peek = await peekCourseCreation(user.id);
    if (!peek.allowed) return quotaBlockedResponse(peek);
  }

  const { data: fileBlob, error: downloadError } = await supabase.storage.from(SOURCE_FILES_BUCKET).download(path);
  if (downloadError || !fileBlob) {
    console.error("[upload/finalize] Échec téléchargement depuis Storage:", downloadError);
    reportIncident("SLD-INTAKE", { severity: "warning", route: "/api/upload/finalize", title: "Course file announced by the browser but not found in storage", code: "FILE_NOT_FOUND", facts: { format: extension }, userId: user.id });
    return NextResponse.json(
      { success: false, error: "Le fichier envoyé est introuvable (l'envoi a peut-être échoué ou expiré — réessaie)." },
      { status: 404 }
    );
  }

  let text: string;
  try {
    const buffer = Buffer.from(await fileBlob.arrayBuffer());
    text = sanitizeForPostgres(await extractDocumentText(buffer, extension));
  } catch (error) {
    console.error(`[upload/finalize] Échec de l'extraction ${extension}:`, error);
    // A protected or damaged file is the file's fault (classified wording), never an anomaly of ours.
    const classified = classifyExtractionError(error);
    const unrecognized = classified === errorMessage(error);
    if (unrecognized) {
      reportIncident("SLD-INTAKE", { severity: "warning", route: "/api/upload/finalize", title: "Text of a course file could not be read", code: "EXTRACTION_FAILED", facts: { format: extension }, userId: user.id });
    }
    return NextResponse.json({ success: false, error: unrecognized ? studentErrorMessage(error, "file") : classified }, { status: 422 });
  }

  if (text.length < 50) {
    // PDF-only: a real, cheap OCR fallback exists (see
    // app/api/upload/finalize-ocr/route.ts) for exactly this case — a
    // scanned/photographed/rasterized-slide PDF with no real text layer.
    // `suggestOcr` + the already-uploaded `path`/`fileName` let the client
    // offer a one-click retry via OCR WITHOUT re-uploading the file (it's
    // already sitting in Storage from this same request). Not offered for
    // DOCX/PPTX/TXT — the OCR engine used here is PDF-specific, and a
    // genuinely empty/near-empty DOCX or TXT isn't a "scanned document",
    // it's just an empty file.
    const suggestOcr = extension === "pdf";
    return NextResponse.json(
      {
        success: false,
        error: suggestOcr
          ? "Le contenu est trop court ou illisible — ce PDF est peut-être un document scanné/image sans texte réel (l'extraction automatique ne fonctionne alors pas). Tu peux tenter une extraction OCR (peut prendre 1 à 2 minutes)."
          : "Le contenu est trop court ou illisible — vérifie que le fichier contient bien du texte, puis réessaie.",
        suggestOcr,
        ...(suggestOcr ? { path, fileName } : {}),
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
      console.error("[upload/finalize] Échec création du cours:", error);
      reportIncident("SLD-INTAKE", { severity: "warning", route: "/api/upload/finalize", title: "Course read but not created", code: errorCode(error), facts: { stage: "save" }, userId: user.id });
      return NextResponse.json({ success: false, error: studentErrorMessage(error) }, { status: 500 });
    }
  }

  return NextResponse.json({ success: true, text, fileName, fileUrl });
}
