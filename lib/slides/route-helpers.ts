import { waitUntil } from "@vercel/functions";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { ficheCourseText } from "@/lib/infographic-fiche-key";

/** Shared by the two Studio « Slides » routes. */

/** The student's own course (ownership checked), or null. */
export async function loadSlidesCourse(userId: string, courseId: number): Promise<{ title: string; text: string | null } | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("studio_courses")
    .select("title, raw_text, explication")
    .eq("id", courseId)
    .eq("user_id", userId)
    .maybeSingle<{ title: string | null; raw_text: string | null; explication: string | null }>();
  if (error) throw new Error(`lecture du cours : ${error.message}`);
  return data ? { title: (data.title ?? "").trim() || "Cours", text: ficheCourseText(data) } : null;
}

const HEARTBEAT_MS = 15_000;
const NDJSON_HEADERS = { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" };

export type Emit = (line: Record<string, unknown>) => void;

/**
 * A long job answered as NDJSON: a heartbeat every 15 s, the job's own lines,
 * then its `{"type":"result"}` line. The job goes on when the student leaves:
 * what it produces is stored, and found again on the next visit.
 */
export function streamJob(job: (emit: Emit) => Promise<Record<string, unknown>>): Response {
  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  const emit: Emit = (line) => {
    try {
      controller?.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
    } catch {
      controller = null;
    }
  };
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      controller = null;
    },
  });
  emit({ type: "heartbeat" });
  const beat = setInterval(() => emit({ type: "heartbeat" }), HEARTBEAT_MS);
  const run = job(emit)
    .catch((error): Record<string, unknown> => {
      console.error("[studio-slides]", error instanceof Error ? error.message : error);
      return { success: false, status: 500 };
    })
    .then((result) => {
      emit({ type: "result", ...result });
      try {
        controller?.close();
      } catch {
        // The student already left.
      }
    })
    .finally(() => clearInterval(beat));
  waitUntil(run);
  return new Response(stream, { headers: NDJSON_HEADERS });
}
