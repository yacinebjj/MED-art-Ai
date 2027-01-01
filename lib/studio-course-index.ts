import { waitUntil } from "@vercel/functions";
import { getEmbedding } from "@/lib/ai/embeddings";
import { buildSourceChunks } from "@/lib/search/source-chunking";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * A course prepared for the questions asked about it (the Workspace's Copilot,
 * Tableau Live): cut into pieces, each saved with its embedding in
 * studio_course_chunks. Prepared as soon as the course is created; one left
 * unprepared, or half prepared, is finished at the first question about it
 * (lib/chat-context-retrieval.ts). Server only.
 *
 * The pieces are saved from the last to the first: whatever stops the work, a
 * hole is left below a saved piece, and isWholeIndex sees it without reading
 * the course again.
 */
export interface CoursePiece {
  chunk_index: number;
  content: string;
  embedding: number[];
}

/** About 250 000 characters. A longer course is kept in pieces spread from its first page to its last. */
const MAX_PIECES = 120;
/** Courses prepared before 2027 stop there, whatever their length: one that has exactly this many is compared with its text. */
const FORMER_MAX_PIECES = 25;
const EMBEDDINGS_AT_ONCE = 8;
/** How long an answer waits for its course to be finished. The work itself goes on. */
const ANSWER_WAITS_MS = 6_000;
const SECOND_TRY_AFTER_MS = 1_000;
/** After a failure, the next questions of this minute are not made to wait for another. */
const TRY_AGAIN_AFTER_MS = 60_000;

export function coursePieces(rawText: string): string[] {
  const pieces = buildSourceChunks(rawText, Infinity);
  if (pieces.length <= MAX_PIECES) return pieces;
  return Array.from({ length: MAX_PIECES }, (_, i) => pieces[Math.round((i * (pieces.length - 1)) / (MAX_PIECES - 1))]);
}

/** Every piece is there, from the first to the last — as far as their numbers tell. */
export function isWholeIndex(indexes: readonly number[]): boolean {
  return indexes.length > 0 && indexes.length !== FORMER_MAX_PIECES && Math.max(...indexes) === indexes.length - 1;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The embeddings of these pieces. One that is refused is asked for once more; all refused, the service is down. */
async function embed(pieces: Omit<CoursePiece, "embedding">[]): Promise<CoursePiece[]> {
  const ask = async (some: typeof pieces) =>
    (await Promise.all(some.map((piece) => getEmbedding(piece.content).then((embedding) => ({ ...piece, embedding }), () => null)))).filter((piece): piece is CoursePiece => piece !== null);
  const done = await ask(pieces);
  if (done.length === 0 || done.length === pieces.length) return done;
  await pause(SECOND_TRY_AFTER_MS);
  return [...done, ...(await ask(pieces.filter((piece) => !done.some((other) => other.chunk_index === piece.chunk_index))))];
}

interface Work {
  /** Filled as the pieces are saved. */
  added: CoursePiece[];
  /** Whether the course is now whole. */
  whole: Promise<boolean>;
}

/** The courses being prepared by this server instance: questions asked together share the work. */
const atWork = new Map<number, Work>();
const failedUntil = new Map<number, number>();

interface CourseText {
  rawText: string;
  userId: string;
}

async function readCourse(courseId: number): Promise<CourseText> {
  const { data, error } = await getSupabaseAdmin().from("studio_courses").select("raw_text, user_id").eq("id", courseId).maybeSingle<{ raw_text: string | null; user_id: string }>();
  if (error) throw new Error(error.message);
  return { rawText: data?.raw_text ?? "", userId: data?.user_id ?? "" };
}

async function universityOf(userId: string): Promise<string | null> {
  const { data } = await getSupabaseAdmin().from("profiles").select("university").eq("id", userId).maybeSingle<{ university: string | null }>();
  return data?.university ?? null;
}

/** The pieces already saved: number → words. */
async function readPresent(courseId: number): Promise<ReadonlyMap<number, string>> {
  const { data, error } = await getSupabaseAdmin().from("studio_course_chunks").select("chunk_index, content").eq("course_id", courseId);
  if (error) throw new Error(error.message);
  return new Map(((data ?? []) as Omit<CoursePiece, "embedding">[]).map((piece) => [piece.chunk_index, piece.content]));
}

async function finish(courseId: number, text: CourseText | undefined, saved: ReadonlyMap<number, string> | undefined, added: CoursePiece[]): Promise<boolean> {
  const [{ rawText, userId }, present] = await Promise.all([text ?? readCourse(courseId), saved ?? readPresent(courseId)]);
  const missing = coursePieces(rawText)
    .map((content, chunk_index) => ({ chunk_index, content }))
    .filter((piece) => present.get(piece.chunk_index) !== piece.content)
    .reverse();
  if (missing.length === 0) return present.size > 0;

  const university = await universityOf(userId);
  for (let from = 0; from < missing.length; from += EMBEDDINGS_AT_ONCE) {
    const pieces = await embed(missing.slice(from, from + EMBEDDINGS_AT_ONCE));
    // Nothing came back: the rest would only fail as well. And without the very last piece, the others would look whole.
    if (pieces.length === 0 || (from === 0 && !pieces.some((piece) => piece.chunk_index === missing[0].chunk_index))) break;
    const { error } = await getSupabaseAdmin()
      .from("studio_course_chunks")
      .upsert(pieces.map((piece) => ({ course_id: courseId, university_tag: university, ...piece })), { onConflict: "course_id,chunk_index" });
    if (error) throw new Error(error.message);
    added.push(...pieces);
  }
  if (added.length < missing.length) console.error(`[course-index] course ${courseId}: ${missing.length - added.length} piece(s) of ${missing.length} still to prepare`);
  return added.length === missing.length;
}

/** Prepares what the course lacks; its words and its saved pieces are read when they are not given. Goes on after the answer; never throws. */
export function prepareCourse(courseId: number, text?: CourseText, saved?: ReadonlyMap<number, string>): Work {
  const shared = atWork.get(courseId);
  if (shared) return shared;
  const added: CoursePiece[] = [];
  const whole = finish(courseId, text, saved, added)
    .catch((error: unknown) => {
      console.error(`[course-index] course ${courseId} not prepared:`, error instanceof Error ? error.message : error);
      return false;
    })
    .then((done) => {
      atWork.delete(courseId);
      if (done) failedUntil.delete(courseId);
      else failedUntil.set(courseId, Date.now() + TRY_AGAIN_AFTER_MS);
      return done;
    });
  const work = { added, whole };
  atWork.set(courseId, work);
  waitUntil(whole);
  return work;
}

/**
 * The pieces an answer is missing, prepared now: all of them, or what is ready
 * once the answer has waited long enough.
 */
export async function missingPieces(courseId: number, saved: ReadonlyMap<number, string>): Promise<{ pieces: CoursePiece[]; whole: boolean }> {
  if ((failedUntil.get(courseId) ?? 0) > Date.now()) return { pieces: [], whole: false };
  const work = prepareCourse(courseId, undefined, saved);
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const whole = await Promise.race([work.whole, new Promise<boolean>((resolve) => (waiting = setTimeout(resolve, ANSWER_WAITS_MS, false)))]);
  clearTimeout(waiting);
  return { pieces: [...work.added], whole };
}
