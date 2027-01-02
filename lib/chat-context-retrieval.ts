/**
 * Question-specific chunk retrieval for course-scoped chat
 * (app/api/courses/chat/route.ts) — the ONLY source of course context that
 * route is allowed to use (see its own "no raw_text, ever" rule). Reuses the
 * SAME chunk+embedding infrastructure already built for Cross-University
 * Chunk Caching (studio_course_chunks) and the legacy Smart Clone pipeline
 * (course_source_chunks) — no new indexing pipeline, no new migration.
 *
 * Cosine similarity is computed IN-PROCESS, not via a SQL RPC: a course has
 * a few dozen chunks, 120 at most (lib/studio-course-index.ts), so ranking
 * them in JS after one batched fetch is simpler than a new RPC and cheap at
 * that scale. A course left unprepared when it was created is finished here,
 * before its first answer.
 *
 * Fails open by construction — returns `null` on any missing index, DB
 * error, or embedding-call failure. `null` means "no course context block at
 * all, model answers from general medical knowledge", and the student is told
 * so (app/api/courses/chat/route.ts) — there is no fallback
 * to full raw text anywhere in this codebase; this function's return value
 * is a hard ceiling on how much course text a chat turn can ever send.
 */

import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { getEmbedding } from "@/lib/ai/embeddings";
import { isWholeIndex, missingPieces } from "@/lib/studio-course-index";

/**
 * "Top-3 chirurgical" — 3 chunks × ~2200 chars (lib/search/source-chunking.ts's
 * TARGET_CHUNK_CHARS) is ~6,600 characters (~1,700-2,000 tokens), a hard,
 * deliberate cut from the previous TOP_K=6 (~13,000 chars) specifically to
 * keep this route's input-token floor low regardless of course size —
 * targeting the single most relevant slice of the course precisely, rather
 * than a broader-but-noisier spread. A tighter K also means a more focused,
 * less diluted retrieval signal for the model to actually answer from.
 */
const TOP_K = 3;

/**
 * A genuinely broad question ("résume-moi tout le cours", "fais-moi un plan
 * de révision") is exactly the case where TOP_K=6 by similarity-to-the-
 * question can under-cover the material — a diffuse/generic question embeds
 * diffusely, so ranking against it doesn't reliably surface the right
 * breadth. This used to fall back to the FULL course text — strictly
 * forbidden now (see app/api/courses/chat/route.ts's own "no raw_text,
 * ever" rule, added after ~$0.03-0.04/message reports traced back to
 * exactly that fallback). Widened retrieval (TOP_K_BROAD chunks instead of
 * TOP_K) is the bounded compromise: meaningfully more coverage for a genuine
 * "résumé"-style ask, while staying a small, fixed multiple of one chunk's
 * size — never the unbounded whole document. Keyword-based, not exhaustive.
 */
const BROAD_QUESTION_PATTERN =
  /r[ée]sum[ée]|l'ensemble|tout le cours|vue d'ensemble|plan de r[ée]vision|synth[èe]se compl[èe]te|de a [àa] z|dans sa globalit[ée]/i;
const TOP_K_BROAD = 6; // same halving as TOP_K's 6→3 cut, kept proportionally wider for genuine "résumé" asks.

/** Exported so lib/chat-model-routing.ts can route a broad question to the stronger model without duplicating this regex — it's synthesizing across more chunks (TOP_K_BROAD), which warrants the more capable tier. */
export function isBroadQuestion(question: string): boolean {
  return BROAD_QUESTION_PATTERN.test(question);
}

/**
 * "Micro-chunking" for the CHAT's consumption of a chunk, applied HERE at
 * the retrieval/serving layer — deliberately NOT by shrinking
 * lib/search/source-chunking.ts's TARGET_CHUNK_CHARS (~2200 chars), which is
 * the SAME chunk size Cross-University Chunk Caching's CHUNK_MATCH_THRESHOLD
 * (0.85, lib/studio-explication-delta.ts) was empirically validated against,
 * and which also shapes the Explication-generation "Extrait N" prompts
 * (lib/course-generation-shared.ts). Shrinking that shared constant would
 * silently change chunk granularity for BOTH of those unrelated features —
 * invalidating a threshold that was checked against real matched text, and
 * altering generation behavior nobody asked to touch in this pass. A stored
 * chunk still gets built at ~2200 chars; only what the CHAT model actually
 * reads from it is cut down here, to ~350-400 tokens (~1,300-1,600 chars at
 * French's ~3.5-4 chars/token). 3 chunks × ~1,400 chars ≈ 1,050-1,200 tokens
 * of course context — comfortably inside the session's <1,500-token input
 * target once the (now-tiny) persona and the question itself are added.
 */
const MAX_CHUNK_CHARS_FOR_CHAT = 1400;

/**
 * Hybrid Validation Layer — for a Workspace course whose "Explication
 * Ultra-Détaillée" already exists (studio_course_explication_chapters,
 * populated by lib/studio-explication-delta.ts whenever that section is
 * generated — see that file's own comment on which code paths populate it),
 * a retrieved slot is upgraded from the plain raw chunk to that chunk's
 * polished, clinically-structured Explication chapter (found via
 * source_chunk_indices, the SAME link already stored when the chapter was
 * generated — no new embedding call, no new migration), PLUS a small raw-
 * text "micro-anchor" from the original chunk it was built from.
 *
 * This is NOT the literal "ground every chat answer in the Explication
 * instead of the source" design that was proposed and explicitly declined —
 * that risked the model's own prior elaboration silently becoming the new
 * "ground truth", with no way to catch a drift back against the actual
 * course material. Keeping a real raw-text anchor alongside the polished
 * text, with an explicit "the anchor wins on conflict" instruction (see
 * lib/chat-system-prompt.ts), is what makes this a genuine safety net
 * rather than a compounding-error risk — never the sole source.
 *
 * Falls back to the plain raw chunk (unchanged prior behavior) whenever: no
 * Explication exists yet for this course (a student can still open chat
 * before ever touching Studio), a chunk isn't referenced by any chapter, or
 * this is the legacy course_source_chunks path (no chapter concept there).
 *
 * Budgeted to roughly the SAME per-slot size as a plain chunk (1400 chars)
 * — this upgrades WHAT a slot contains, it does not add a 4th thing to the
 * budget already fixed by TOP_K.
 */
const EXPLICATION_SLOT_CHARS = 1000;
const ANCHOR_SLOT_CHARS = 350;

/**
 * Hard-cuts `text` at `maxChars`, but backs off to the last sentence-ending
 * punctuation within that budget when one exists reasonably close to the
 * cut point (within the last 30%) — a plain hard cut mid-sentence still
 * reads as a broken thought to the model; this keeps the truncated chunk
 * self-contained without meaningfully changing the token budget.
 */
function truncateToBudget(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const lastBoundary = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("? "), slice.lastIndexOf("! "), slice.lastIndexOf("\n"));
  if (lastBoundary >= maxChars * 0.7) return slice.slice(0, lastBoundary + 1).trim();
  return slice.trim();
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

interface ChunkRow {
  content: string;
  embedding: number[] | string;
  chunk_index?: number;
}

interface ExplicationChapterRow {
  heading: string;
  content: string;
  source_chunk_indices: number[] | null;
}

/** pgvector columns sometimes come back as a string ("[0.1,0.2,...]") depending on the client/driver path — normalizes either shape to a real number[]. */
function toEmbeddingArray(value: number[] | string): number[] {
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Per-instance cache of a course's indexed chunks, embeddings already parsed
 * (2026-11-21, Copilot latency work). Every Workspace message used to
 * re-download ALL of its course's chunks with their 1536-float embeddings
 * (~19 KB of JSON text each) and re-parse
 * them, before it could rank a single one — a student's follow-up questions
 * paid that again and again for the same, unchanging rows.
 *
 * Safe to cache: once a course is whole, its chunks are never rewritten
 * (lib/studio-course-index.ts). One that is not whole yet is never cached, so
 * what is prepared a moment later is picked up on the very next message. Bounded in
 * time (CHUNK_CACHE_TTL_MS) and size (CHUNK_CACHE_MAX_COURSES and
 * CHUNK_CACHE_MAX_CHUNKS, oldest evicted first). The chapters of the Explication are NOT cached: they are
 * rewritten when an Explication is (re)generated, and their query is light.
 *
 * Holds only what the database already returned for a course id: the
 * ownership check that guards every read stays in app/api/courses/chat
 * (every request), never here.
 */
const CHUNK_CACHE_TTL_MS = 15 * 60 * 1000;
const CHUNK_CACHE_MAX_COURSES = 64;
/** About 20 MB of numbers: what 64 courses of 25 chunks took. */
const CHUNK_CACHE_MAX_CHUNKS = 1_600;

interface CachedChunk {
  content: string;
  chunkIndex: number | undefined;
  embedding: number[];
}

const chunkCache = new Map<string, { expiresAt: number; chunks: CachedChunk[] }>();

function readChunkCache(key: string): CachedChunk[] | null {
  const hit = chunkCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    chunkCache.delete(key);
    return null;
  }
  // Re-insert: Map order doubles as least-recently-used order.
  chunkCache.delete(key);
  chunkCache.set(key, hit);
  return hit.chunks;
}

function writeChunkCache(key: string, chunks: CachedChunk[]): void {
  if (chunks.length === 0) return;
  chunkCache.delete(key);
  chunkCache.set(key, { expiresAt: Date.now() + CHUNK_CACHE_TTL_MS, chunks });
  let held = Array.from(chunkCache.values()).reduce((total, course) => total + course.chunks.length, 0);
  while (chunkCache.size > CHUNK_CACHE_MAX_COURSES || held > CHUNK_CACHE_MAX_CHUNKS) {
    const oldest = chunkCache.entries().next().value;
    if (oldest === undefined) break;
    chunkCache.delete(oldest[0]);
    held -= oldest[1].chunks.length;
  }
}

/** A course's chunks (cached, see above). Throws on a database error — callers fail open. */
async function loadChunks(source: ChunkSource): Promise<CachedChunk[]> {
  const key = "studioCourseId" in source ? `studio:${source.studioCourseId}` : `legacy:${source.legacyCourseSlug}`;
  const cached = readChunkCache(key);
  if (cached) return cached;
  const supabase = getSupabaseAdmin();
  const { data, error } =
    "studioCourseId" in source
      ? await supabase.from("studio_course_chunks").select("content, embedding, chunk_index").eq("course_id", source.studioCourseId)
      : await supabase.from("course_source_chunks").select("content, embedding").eq("course_slug", source.legacyCourseSlug);
  if (error) throw new Error(error.message);
  let rows = (data ?? []) as ChunkRow[];
  let whole = true;
  if ("studioCourseId" in source && !isWholeIndex(rows.map((row) => row.chunk_index ?? 0))) {
    const missing = await missingPieces(source.studioCourseId, new Map(rows.map((row) => [row.chunk_index ?? 0, row.content])));
    whole = missing.whole;
    const ready = new Set(missing.pieces.map((piece) => piece.chunk_index));
    rows = [...rows.filter((row) => !ready.has(row.chunk_index ?? 0)), ...missing.pieces];
  }
  const chunks = rows.map((row) => ({ content: row.content, chunkIndex: row.chunk_index, embedding: toEmbeddingArray(row.embedding) }));
  if (whole) writeChunkCache(key, chunks);
  return chunks;
}

/** For tests: forget every cached course. */
export function clearChunkCacheForTests(): void {
  chunkCache.clear();
}

export interface RetrievalOptions {
  /**
   * The question's embedding, already requested by the caller — lets the
   * route start that call (the slowest step, a round trip to OpenRouter)
   * alongside its own ownership check instead of after it.
   */
  embedding?: Promise<number[]>;
}

export type ChunkSource = { studioCourseId: number } | { legacyCourseSlug: string };

/**
 * Returns the top-K most relevant chunks' text (joined), or `null` if this
 * course has no indexed chunks yet or anything failed along the way — every
 * `null` case means "caller answers from general medical knowledge, with NO
 * course context block at all". It is NOT a license to fall back to the full
 * course text anywhere upstream — that fallback no longer exists in this
 * codebase, by strict product rule (see this route's own callers).
 */
export async function retrieveRelevantContext(question: string, source: ChunkSource, broadHint?: string, options: RetrievalOptions = {}): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  // `broadHint` (the student's current message alone) decides breadth when
  // given — `question` may carry history text, and a "résumé" in a PREVIOUS
  // answer must not widen THIS turn's retrieval.
  const topK = BROAD_QUESTION_PATTERN.test(broadHint ?? question) ? TOP_K_BROAD : TOP_K;

  try {
    const supabase = getSupabaseAdmin();
    // All three at once since 2026-11-21 (Copilot latency work). They used to
    // be chained — chunks first, and the embedding (a real, paid OpenRouter
    // call) only once chunks were known to exist, so an unindexed course
    // never paid for a wasted embedding. That saving is a few millionths of
    // a dollar (text-embedding-3-small, one short query) and only for a
    // course caught in the brief window before it is indexed, while the
    // chaining cost EVERY Workspace message a full embedding round trip on
    // its critical path — the trade was reversed on purpose. The embedding
    // promise is caught here so an unindexed course (nothing to rank) never
    // leaves it rejected and unobserved.
    const embeddingPromise = options.embedding ?? getEmbedding(question);
    embeddingPromise.catch(() => undefined);
    const chapterPromise =
      "studioCourseId" in source
        ? // A network-level failure here only costs the polished chapters (raw chunks are used), never the whole context.
          Promise.resolve(supabase.from("studio_course_explication_chapters").select("heading, content, source_chunk_indices").eq("course_id", source.studioCourseId)).catch(
            (chapterError: unknown) => ({ data: null, error: { message: chapterError instanceof Error ? chapterError.message : String(chapterError) } })
          )
        : Promise.resolve(null);
    let chunks: CachedChunk[];
    try {
      chunks = await loadChunks(source);
    } catch (chunkError) {
      console.error("[chat-context-retrieval] Échec lecture des chunks (fail-open, aucun contexte de cours):", chunkError instanceof Error ? chunkError.message : chunkError);
      return null;
    }
    if (chunks.length === 0) return null; // not indexed yet — no context, don't fail.

    const [questionEmbedding, chapterFetch] = await Promise.all([embeddingPromise, chapterPromise]);

    const ranked = chunks
      .map((row) => ({ content: row.content, chunkIndex: row.chunkIndex, similarity: cosineSimilarity(questionEmbedding, row.embedding) }))
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, topK);

    if (ranked.length === 0) return null;

    // Hybrid Validation Layer (see EXPLICATION_SLOT_CHARS's own comment) —
    // only attempted for Workspace courses, and only actually used per-slot
    // when that specific chunk is referenced by an already-generated
    // Explication chapter. Already fetched above, concurrently with the
    // embedding call.
    let chapterByChunkIndex: Map<number, ExplicationChapterRow> | null = null;
    if ("studioCourseId" in source && chapterFetch) {
      const { data: chapterData, error: chapterError } = chapterFetch;
      if (chapterError) {
        console.error("[chat-context-retrieval] Échec lecture chapitres d'Explication (fail-open, chunks bruts utilisés):", chapterError.message);
      } else if (chapterData && chapterData.length > 0) {
        chapterByChunkIndex = new Map();
        for (const chapter of chapterData as ExplicationChapterRow[]) {
          for (const idx of chapter.source_chunk_indices ?? []) {
            if (!chapterByChunkIndex.has(idx)) chapterByChunkIndex.set(idx, chapter);
          }
        }
      }
    }

    const slots = ranked.map((r) => {
      const chapter = chapterByChunkIndex && r.chunkIndex !== undefined ? chapterByChunkIndex.get(r.chunkIndex) : undefined;
      if (!chapter) return truncateToBudget(r.content, MAX_CHUNK_CHARS_FOR_CHAT);

      const polished = truncateToBudget(chapter.content, EXPLICATION_SLOT_CHARS);
      const anchor = truncateToBudget(r.content, ANCHOR_SLOT_CHARS);
      return `[Explication déjà validée — "${chapter.heading}"]\n${polished}\n\n[Extrait source original — référence de contrôle]\n${anchor}`;
    });

    return slots.join("\n\n---\n\n");
  } catch (error) {
    console.error("[chat-context-retrieval] Échec récupération (fail-open, aucun contexte de cours):", error instanceof Error ? error.message : error);
    return null;
  }
}

interface LabeledExplicationChapterRow extends ExplicationChapterRow {
  course_id: number;
}

/**
 * Workspace variant of retrieveRelevantContext for one OR several Workspace
 * courses at once (the sources the student checked in the Sources panel).
 * Same guarantees as the single-course function above — fixed top-K budget,
 * the same per-slot truncation and Hybrid Validation Layer, fail-open to
 * `null`, never the full raw text — with two differences:
 *  - chunks from every listed course are ranked together, so the top-K
 *    slots go to whichever course actually answers the question best;
 *  - every slot is prefixed with `[Source : "<course title>"]`, which is
 *    what lets the model attribute a citation to the right course (see
 *    WORKSPACE_STRUCTURED_FORMAT_INSTRUCTION) and the client verify it.
 * `courses` MUST already be ownership-checked by the caller — this reads
 * through the service-role client, which bypasses RLS.
 */
export async function retrieveRelevantContextForStudioCourses(
  question: string,
  courses: { id: number; title: string }[],
  broadHint?: string,
  options: RetrievalOptions = {}
): Promise<string | null> {
  if (!isSupabaseConfigured() || courses.length === 0) return null;
  const isBroad = BROAD_QUESTION_PATTERN.test(broadHint ?? question);
  // One extra slot per additional course (capped at the broad budget) so a
  // second checked source isn't always crowded out by the first.
  const topK = isBroad ? TOP_K_BROAD : Math.min(TOP_K + courses.length - 1, TOP_K_BROAD);
  const courseIds = courses.map((c) => c.id);
  const titleById = new Map(courses.map((c) => [c.id, c.title]));

  try {
    const supabase = getSupabaseAdmin();
    // Everything at once, each course's chunks from the per-instance cache
    // (see loadChunks) — was one chunk query, THEN the embedding + chapters.
    const embeddingPromise = options.embedding ?? getEmbedding(question);
    embeddingPromise.catch(() => undefined);
    const chapterPromise = Promise.resolve(
      supabase.from("studio_course_explication_chapters").select("heading, content, source_chunk_indices, course_id").in("course_id", courseIds)
    ).catch((chapterError: unknown) => ({ data: null, error: { message: chapterError instanceof Error ? chapterError.message : String(chapterError) } }));
    let perCourse: { courseId: number; chunks: CachedChunk[] }[];
    try {
      perCourse = await Promise.all(courseIds.map(async (courseId) => ({ courseId, chunks: await loadChunks({ studioCourseId: courseId }) })));
    } catch (chunkError) {
      console.error("[chat-context-retrieval] Échec lecture des chunks multi-sources (fail-open):", chunkError instanceof Error ? chunkError.message : chunkError);
      return null;
    }
    const data = perCourse.flatMap(({ courseId, chunks }) => chunks.map((chunk) => ({ ...chunk, courseId })));
    if (data.length === 0) return null;

    const [questionEmbedding, chapterFetch] = await Promise.all([embeddingPromise, chapterPromise]);

    const ranked = data
      .map((row) => ({
        content: row.content,
        chunkIndex: row.chunkIndex,
        courseId: row.courseId,
        similarity: cosineSimilarity(questionEmbedding, row.embedding),
      }))
      .sort((a, b) => b.similarity - a.similarity)
      // The same polycop imported into two checked courses yields identical
      // chunks — without this, duplicates would take the slots meant for the
      // other sources.
      .filter((row, index, all) => all.findIndex((other) => other.content === row.content) === index)
      .slice(0, topK);

    if (ranked.length === 0) return null;

    const chapterByKey = new Map<string, LabeledExplicationChapterRow>();
    if (chapterFetch.error) {
      console.error("[chat-context-retrieval] Échec lecture chapitres multi-sources (fail-open, chunks bruts utilisés):", chapterFetch.error.message);
    } else {
      for (const chapter of (chapterFetch.data ?? []) as LabeledExplicationChapterRow[]) {
        for (const idx of chapter.source_chunk_indices ?? []) {
          const key = `${chapter.course_id}:${idx}`;
          if (!chapterByKey.has(key)) chapterByKey.set(key, chapter);
        }
      }
    }

    // Two retrieved chunks can map to the same Explication chapter — its
    // polished text is emitted once; later slots fall back to their raw chunk.
    const emittedChapters = new Set<LabeledExplicationChapterRow>();
    const slots = ranked.map((r) => {
      const header = `[Source : "${titleById.get(r.courseId) ?? "Cours"}"]`;
      const mappedChapter = r.chunkIndex !== undefined ? chapterByKey.get(`${r.courseId}:${r.chunkIndex}`) : undefined;
      const chapter = mappedChapter && !emittedChapters.has(mappedChapter) ? mappedChapter : undefined;
      if (chapter) emittedChapters.add(chapter);
      if (!chapter) return `${header}\n${truncateToBudget(r.content, MAX_CHUNK_CHARS_FOR_CHAT)}`;

      const polished = truncateToBudget(chapter.content, EXPLICATION_SLOT_CHARS);
      const anchor = truncateToBudget(r.content, ANCHOR_SLOT_CHARS);
      return `${header}\n[Explication déjà validée — "${chapter.heading}"]\n${polished}\n\n[Extrait source original — référence de contrôle]\n${anchor}`;
    });

    return slots.join("\n\n---\n\n");
  } catch (error) {
    console.error("[chat-context-retrieval] Échec récupération multi-sources (fail-open):", error instanceof Error ? error.message : error);
    return null;
  }
}
