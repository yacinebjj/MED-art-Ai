import { randomUUID } from "crypto";
import { ACCEPTED_DOCUMENT_EXTENSIONS } from "@/lib/document-extraction";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { MAX_UPLOAD_FILE_BYTES } from "@/lib/upload-limits";

/**
 * The official programme a student may join to their study plan: a private
 * file, one folder per student. The browser sends it straight to storage
 * (app/api/study-planner/upload/sign), as it does for a course: through a
 * route, anything over ~4.5 MB would be refused by the host.
 */
export const PROGRAM_BUCKET = "study-plan-sources";

const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp"];

/** The extension of an accepted file, or what to tell the student. */
export function programFormat(fileName: string): { extension: string; image: boolean } | { problem: string } {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  const image = IMAGE_EXTENSIONS.includes(extension);
  if (image || ACCEPTED_DOCUMENT_EXTENSIONS.includes(extension)) return { extension, image };
  return { problem: `Format non supporté (reçu : ".${extension}"). Formats acceptés : PDF, DOCX, PPTX, TXT, JPG, PNG, WEBP.` };
}

/** What to tell the student about a file over the limit; null when it fits. */
export function tooLarge(bytes: number): string | null {
  const mb = (size: number) => size / (1024 * 1024);
  return bytes > MAX_UPLOAD_FILE_BYTES ? `Fichier trop volumineux (${mb(bytes).toFixed(1)} Mo, max ${mb(MAX_UPLOAD_FILE_BYTES)} Mo).` : null;
}

export const programPath = (userId: string, fileName: string): string => `${userId}/${randomUUID()}-${fileName.replace(/[^a-zA-Z0-9.\-_]/g, "_")}`;

/** The bucket itself holds the size limit: the bytes of a direct sending never pass through us. */
export async function ensureProgramBucket(supabase: ReturnType<typeof getSupabaseAdmin>): Promise<void> {
  const { data: buckets } = await supabase.storage.listBuckets();
  const existing = buckets?.find((bucket: { name: string; public: boolean; file_size_limit?: number | null }) => bucket.name === PROGRAM_BUCKET);
  if (existing) {
    if (existing.file_size_limit === MAX_UPLOAD_FILE_BYTES) return;
    const { error } = await supabase.storage.updateBucket(PROGRAM_BUCKET, { public: existing.public, fileSizeLimit: MAX_UPLOAD_FILE_BYTES });
    if (error) console.error("[study-planner] Limite de taille du stockage non posée (non bloquant):", error.message);
    return;
  }
  const { error } = await supabase.storage.createBucket(PROGRAM_BUCKET, { public: false, fileSizeLimit: MAX_UPLOAD_FILE_BYTES });
  // Another sending can create it at the same moment: not a failure.
  if (error && !/already exists/i.test(error.message)) throw error;
}
