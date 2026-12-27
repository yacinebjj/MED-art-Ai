import { NextResponse } from "next/server";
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
import { courseContent } from "@/lib/slides/cache-key";
import { createDeck } from "@/lib/slides/create";
import { loadSlidesCourse, streamJob } from "@/lib/slides/route-helpers";
import { lockCourse, readSlides, removeCourseDecks, unlockCourse } from "@/lib/slides/store";

/**
 * Studio « Slides » — a course as an illustrated deck of 12 to 22 slides, in
 * French, the same one for every student who has the same course
 * (lib/slides/create.ts).
 *
 * GET ?courseId= : the course's deck and the creation under way, if any.
 * POST {courseId} : gives the course its deck: plain JSON when it is already
 * made, else NDJSON (see streamJob). One Studio generation, reserved first
 * and given back when no deck comes. The line {"type":"assets"} says that
 * the illustrations are known: the browser then asks /images for the sheet,
 * which is drawn while the slides are written. A course that has its slides
 * is answered 409 "exists", whoever asks and however: nothing is written
 * again, nothing is counted.
 * DELETE ?courseId= : takes the deck off the student's course.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Under this, a course cannot fill twelve slides without inventing. */
const MIN_COURSE_CHARS = 600;

/** `ui`: the language of the messages, never of the deck. A tab opened before still sends the deck's language: it is ignored. */
const bodySchema = z.object({ courseId: z.number().int().positive(), ui: z.enum(["fr", "en"]).optional() });

const MESSAGES = {
  fr: {
    auth: "Tu dois être connecté(e).",
    rate: "Trop de requêtes en peu de temps. Réessaie dans quelques minutes.",
    invalid: "Requête invalide.",
    notFound: "Cours introuvable.",
    short: "Ce cours est trop court pour en faire des slides : il faut au moins une page de texte.",
    running: "Tes slides sont déjà en cours de création.",
    exists: "Ce cours a déjà ses slides.",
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
    exists: "This course already has its slides.",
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
  const { courseId, ui } = parsed.data;
  const text = MESSAGES[ui ?? "fr"];

  let creation;
  try {
    const course = await loadSlidesCourse(user.id, courseId);
    if (!course) return refuse(text.notFound, 404);
    const content = courseContent(course.text ?? "");
    if (content.length < MIN_COURSE_CHARS) return refuse(text.short, 422);
    creation = await createDeck({
      userId: user.id,
      courseId,
      content,
      billing: { reserve: () => reserveGeneration(user), refund: () => refundGeneration(user.id), capacity: reservePlatformCapacity },
      onFailure: (step, error) =>
        reportIncident("SLD-STUDIO", { severity: "warning", route: "/api/studio/slides", title: "Studio slides not delivered", code: failureOf(error).cause, facts: { tool: "slides", step }, userId: user.id }),
    });
  } catch (error) {
    console.error("[studio-slides] création :", error instanceof Error ? error.message : error);
    return refuse(text.storage, 503);
  }

  switch (creation.state) {
    case "running":
      return refuse(text.running, 409);
    case "exists":
      return NextResponse.json({ success: false, code: "exists", error: text.exists }, { status: 409 });
    case "refused":
      return quotaBlockedResponse(creation.gate);
    case "full":
      return refuse(creation.reason || text.capacity, 503);
    case "ready":
      logActivity(user.id, "slides");
      return NextResponse.json({ success: true, deckId: creation.deckId });
    case "making": {
      const { deckId, finish } = creation;
      logActivity(user.id, "slides");
      return streamJob(async (emit) => ((await finish(emit)) ? { success: true, deckId } : { success: false, status: 502, error: text.failed }));
    }
  }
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
    // Under the course's lock: a creation that is starting must not lose it, nor its link.
    if (!(await lockCourse(user.id, courseId))) return refuse(MESSAGES.fr.running, 409);
    const { complete } = await removeCourseDecks(user.id, courseId);
    await unlockCourse(user.id, courseId);
    return complete ? NextResponse.json({ success: true }) : refuse(MESSAGES.fr.storage, 503);
  } catch (error) {
    console.error("[studio-slides] suppression :", error instanceof Error ? error.message : error);
    return refuse(MESSAGES.fr.storage, 503);
  }
}
