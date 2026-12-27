import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { quotaBlockedResponse } from "@/lib/quota-response";
import { refundGeneration, reserveGeneration } from "@/lib/subscription";
import { reservePlatformCapacity } from "@/lib/platform-spend-guard";
import { failureOf } from "@/lib/ai/failure-cause";
import { logActivity } from "@/lib/activity-log";
import { reportIncident } from "@/lib/military/report";
import { SLIDES_LANGUAGES } from "@/lib/slides/constants";
import { loadSlidesCourse, streamJob } from "@/lib/slides/route-helpers";
import { lockCourse, newDeckId, readSlides, removeCourseDecks, removeDeck, saveAssets, saveDeck, startDeck, sweepDecks, unlockCourse } from "@/lib/slides/store";
import { writeDeck, writeOutline, type DeckSource } from "@/lib/slides/write";

/**
 * Studio « Slides » — a course as an illustrated deck of 12 to 22 slides.
 *
 * GET ?courseId= : the course's deck and the generation under way, if any.
 * POST {courseId, language} : writes a deck (NDJSON, see streamJob). One
 * Studio generation, reserved before the first model call and given back when
 * no deck is delivered; one generation at a time per course. The line
 * {"type":"assets"} says that the illustrations are known: the browser then
 * asks /images for the sheet, which is drawn while the slides are written.
 * DELETE ?courseId= : removes the deck and every file of it.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Whole text generation, and its first step, under maxDuration with room for the storage. */
const DEADLINE_MS = 262_000;
const OUTLINE_MS = 168_000;
/** Under this, a course cannot fill twelve slides without inventing. */
const MIN_COURSE_CHARS = 600;

const bodySchema = z.object({ courseId: z.number().int().positive(), language: z.enum(SLIDES_LANGUAGES), ui: z.enum(["fr", "en"]).optional() });

const MESSAGES = {
  fr: {
    auth: "Tu dois être connecté(e).",
    rate: "Trop de requêtes en peu de temps. Réessaie dans quelques minutes.",
    invalid: "Requête invalide.",
    notFound: "Cours introuvable.",
    short: "Ce cours est trop court pour en faire des slides : il faut au moins une page de texte.",
    running: "Tes slides sont déjà en cours de création.",
    capacity: "MedArt AI est très demandé en ce moment. Rien n'a été décompté : réessaie un peu plus tard.",
    storage: "Le stockage des slides ne répond pas. Rien n'a été décompté : réessaie dans un instant.",
    failed: "Tes slides n'ont pas pu être créés. Rien n'a été décompté : réessaie dans un instant.",
  },
  en: {
    auth: "You need to be signed in.",
    rate: "Too many requests in a short time. Try again in a few minutes.",
    invalid: "Invalid request.",
    notFound: "Course not found.",
    short: "This course is too short to become slides: it needs at least one page of text.",
    running: "Your slides are already being created.",
    capacity: "MedArt AI is in high demand right now. Nothing was counted: try again a little later.",
    storage: "Slide storage is not responding. Nothing was counted: try again in a moment.",
    failed: "Your slides could not be created. Nothing was counted: try again in a moment.",
  },
} as const;

const refuse = (error: string, status: number, headers?: Record<string, string>) => NextResponse.json({ success: false, error }, { status, headers });

function courseIdOf(request: Request): number | null {
  const id = Number(new URL(request.url).searchParams.get("courseId"));
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function GET(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return refuse(MESSAGES.fr.auth, 401);
  const courseId = courseIdOf(request);
  if (!courseId) return refuse(MESSAGES.fr.invalid, 400);
  if (!isSupabaseConfigured()) return refuse(MESSAGES.fr.storage, 503);
  try {
    // The path only ever holds the signed-in student's id: nobody reads someone else's deck.
    const status = await readSlides(user.id, courseId);
    return NextResponse.json({ success: true, ...status }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[studio-slides] lecture :", error instanceof Error ? error.message : error);
    return refuse(MESSAGES.fr.storage, 503);
  }
}

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return refuse(MESSAGES.fr.auth, 401);
  const limit = rateLimit(`studio-slides:${user.id}`, RATE_LIMITS.ai);
  if (!limit.allowed) return refuse(MESSAGES.fr.rate, 429, { "Retry-After": String(retryAfterSeconds(limit)) });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(MESSAGES.fr.invalid, 400);
  const { courseId, language, ui } = parsed.data;
  const text = MESSAGES[ui ?? "fr"];

  let course;
  try {
    course = await loadSlidesCourse(user.id, courseId);
  } catch (error) {
    console.error("[studio-slides]", error instanceof Error ? error.message : error);
    return refuse(text.storage, 503);
  }
  if (!course) return refuse(text.notFound, 404);
  if (!course.text || course.text.trim().length < MIN_COURSE_CHARS) return refuse(text.short, 422);
  const source: Omit<DeckSource, "fresh"> = { language, title: course.title, text: course.text };

  let locked = false;
  let fresh = false;
  try {
    locked = await lockCourse(user.id, courseId);
    if (!locked) return refuse(text.running, 409);
    // The same deck asked again is a new version, not the same answer replayed.
    fresh = (await readSlides(user.id, courseId)).current?.deck.language === language;
  } catch (error) {
    if (locked) await unlockCourse(user.id, courseId);
    console.error("[studio-slides] stockage :", error instanceof Error ? error.message : error);
    return refuse(text.storage, 503);
  }

  const gate = await reserveGeneration(user).catch(async (error) => {
    await unlockCourse(user.id, courseId);
    throw error;
  });
  if (!gate.allowed) {
    await unlockCourse(user.id, courseId);
    return quotaBlockedResponse(gate);
  }
  const capacity = await reservePlatformCapacity();
  if (!capacity.allowed) {
    await Promise.all([refundGeneration(user.id), unlockCourse(user.id, courseId)]);
    return refuse(capacity.reason || text.capacity, 503);
  }
  logActivity(user.id, "slides");

  return streamJob(async (emit) => {
    const startedAt = Date.now();
    const ref = { userId: user.id, courseId, deckId: newDeckId() };
    let step = "storage";
    try {
      await startDeck(ref, language);
      step = "outline";
      const outline = await writeOutline({ ...source, fresh }, startedAt + OUTLINE_MS);
      const outlineMs = Date.now() - startedAt;
      step = "storage";
      await saveAssets(ref, outline.sheet);
      emit({ type: "assets", deckId: ref.deckId });
      step = "slides";
      const { deck, fallbacks, removedFigures } = await writeDeck({ ...source, fresh }, outline, ref.deckId, startedAt + DEADLINE_MS);
      step = "storage";
      await saveDeck(ref, deck);
      console.log(
        `[studio-slides] deck=${ref.deckId} langue=${language} module=${deck.module} slides=${deck.slides.length} modèles=${new Set(deck.slides.map((slide) => slide.template)).size} replis=${fallbacks} chiffres_retirés=${removedFigures} caractères=${source.text.length} plan_ms=${outlineMs} ms=${Date.now() - startedAt}`
      );
      waitUntil(sweepDecks(ref));
      return { success: true, deckId: ref.deckId };
    } catch (error) {
      console.error(`[studio-slides] échec (${step}) après ${Math.round((Date.now() - startedAt) / 1000)}s :`, error instanceof Error ? error.message : error);
      await refundGeneration(user.id);
      await removeDeck(ref);
      reportIncident("SLD-STUDIO", { severity: "warning", route: "/api/studio/slides", title: "Studio slides not delivered", code: failureOf(error).cause, facts: { tool: "slides", step, language }, userId: user.id });
      return { success: false, status: 502, error: text.failed };
    } finally {
      await unlockCourse(user.id, courseId);
    }
  });
}

export async function DELETE(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return refuse(MESSAGES.fr.auth, 401);
  const limit = rateLimit(`studio-slides-delete:${user.id}`, RATE_LIMITS.mutation);
  if (!limit.allowed) return refuse(MESSAGES.fr.rate, 429, { "Retry-After": String(retryAfterSeconds(limit)) });
  const courseId = courseIdOf(request);
  if (!courseId) return refuse(MESSAGES.fr.invalid, 400);
  if (!isSupabaseConfigured()) return refuse(MESSAGES.fr.storage, 503);
  try {
    // Under the course's lock: a generation that is starting must not lose it, nor its first files.
    if (!(await lockCourse(user.id, courseId))) return refuse(MESSAGES.fr.running, 409);
    const { complete } = await removeCourseDecks(user.id, courseId);
    // The lock is one of the course's files: it left with them.
    if (complete) return NextResponse.json({ success: true });
    await unlockCourse(user.id, courseId);
    return refuse(MESSAGES.fr.storage, 503);
  } catch (error) {
    console.error("[studio-slides] suppression :", error instanceof Error ? error.message : error);
    return refuse(MESSAGES.fr.storage, 503);
  }
}
