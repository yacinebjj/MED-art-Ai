import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { drawPictures } from "@/lib/explication-pictures/draw";
import { withoutMarkers } from "@/lib/explication-pictures/markers";
import { planPictures, type PictureOrder } from "@/lib/explication-pictures/plan";
import { LESSON_KEY_RE, claimPictures, failPictures, readPictures, readPlan, savePictures, savePlan } from "@/lib/explication-pictures/store";
import { EXPLICATION_PICTURES_API, EXPLICATION_PICTURES_ENABLED } from "@/lib/feature-flags";
import { errorCode, reportIncident } from "@/lib/military/report";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { streamJob } from "@/lib/slides/route-helpers";

/**
 * The twenty illustrations of a Studio Explication.
 *
 * GET ?lesson={sha256 of the text}: where they are, and the pictures with
 * their places once they are there. The key can only be made by who has the
 * lesson under their eyes, and tells nothing about it.
 *
 * POST {courseId}: draws them, for an explanation of the signed-in student's
 * own course that has just been generated (its generation was counted there,
 * nothing more is counted here). Two steps in one job: the plan (which
 * twenty, where, lib/explication-pictures/plan.ts), then the one image call,
 * cut into twenty pictures (draw.ts). The first request takes it for good;
 * any other one is told where it is and costs nothing.
 *
 * Nothing here can touch the lesson: it is already saved and on screen.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The whole job, then its plan: the image call gets the rest. */
const JOB_MS = 285_000;
const PLAN_MS = 105_000;

const bodySchema = z.object({ courseId: z.number().int().positive() });

const refuse = (error: string, status: number, headers?: Record<string, string>) => NextResponse.json({ success: false, error }, { status, headers });
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function GET(request: Request) {
  if (!EXPLICATION_PICTURES_ENABLED) return refuse("Introuvable.", 404);
  const user = await getAuthenticatedUser();
  if (!user) return refuse("Tu dois être connecté(e).", 401);
  const lesson = new URL(request.url).searchParams.get("lesson") ?? "";
  if (!LESSON_KEY_RE.test(lesson)) return refuse("Requête invalide.", 400);
  if (!isSupabaseConfigured()) return refuse("Stockage indisponible.", 503);
  try {
    return NextResponse.json({ success: true, ...(await readPictures(lesson)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[explication-images] lecture :", messageOf(error));
    return refuse("Stockage indisponible.", 503);
  }
}

/** The text of the student's own explanation, or null. */
async function loadLesson(userId: string, courseId: number): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().from("studio_courses").select("explication").eq("id", courseId).eq("user_id", userId).maybeSingle<{ explication: string | null }>();
  if (error) throw new Error(`lecture du cours : ${error.message}`);
  return data?.explication?.trim() ? withoutMarkers(data.explication) : null;
}

async function orderPictures(lesson: string, deadlineAt: number): Promise<PictureOrder[]> {
  const orders = await planPictures(lesson, deadlineAt);
  await savePlan(lesson, orders);
  return orders;
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  if (!EXPLICATION_PICTURES_ENABLED) return refuse("Introuvable.", 404);
  const user = await getAuthenticatedUser();
  if (!user) return refuse("Tu dois être connecté(e).", 401);
  const limit = rateLimit(`explication-images:${user.id}`, RATE_LIMITS.ai);
  if (!limit.allowed) return refuse("Trop de requêtes en peu de temps. Réessaie dans quelques minutes.", 429, { "Retry-After": String(retryAfterSeconds(limit)) });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse("Requête invalide.", 400);
  if (!isSupabaseConfigured()) return refuse("Stockage indisponible.", 503);

  let lesson: string | null;
  let claim: Awaited<ReturnType<typeof claimPictures>>;
  try {
    lesson = await loadLesson(user.id, parsed.data.courseId);
    if (!lesson) return refuse("Explication introuvable.", 404);
    claim = await claimPictures(lesson);
  } catch (error) {
    console.error("[explication-images] commande :", messageOf(error));
    return refuse("Stockage indisponible.", 503);
  }
  const { state, sheet } = claim;
  if (sheet === null) return NextResponse.json({ success: true, state });

  const text = lesson;
  return streamJob(async () => {
    try {
      const orders = (await readPlan(text)) ?? (await orderPictures(text, startedAt + PLAN_MS));
      await savePictures(text, sheet, orders, await drawPictures(orders, startedAt + JOB_MS));
      return { success: true, state: "ready" };
    } catch (error) {
      const message = messageOf(error);
      console.error("[explication-images] illustrations non livrées, l'explication reste en texte :", message);
      reportIncident("SLD-STUDIO", { severity: "warning", route: EXPLICATION_PICTURES_API, title: "Explication illustrations not drawn, the lesson stays text only", code: errorCode(error), facts: { tool: "explication", stage: "illustrations" }, userId: user.id });
      await failPictures(text, sheet, message.slice(0, 200)).catch(() => undefined);
      return { success: true, state: "failed" };
    }
  });
}
