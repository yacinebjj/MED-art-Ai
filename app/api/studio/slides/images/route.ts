import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { errorCode, reportIncident } from "@/lib/military/report";
import { draw } from "@/lib/slides/draw";
import { streamJob } from "@/lib/slides/route-helpers";
import { DECK_ID_RE } from "@/lib/slides/schema";
import { claimSheet, failSheet, readAssets, saveSheet } from "@/lib/slides/store";

/**
 * Studio « Slides » — draws the one illustration sheet of a deck.
 *
 * POST {courseId, deckId}, for a deck of the signed-in student whose texts
 * were already ordered and paid for by /api/studio/slides: nothing more is
 * counted. The first request takes the deck's only image call for good; any
 * other one, now or later, is answered "claimed" and costs nothing.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.object({ courseId: z.number().int().positive(), deckId: z.string().regex(DECK_ID_RE) });

const refuse = (error: string, status: number, headers?: Record<string, string>) => NextResponse.json({ success: false, error }, { status, headers });

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return refuse("Tu dois être connecté(e).", 401);
  const limit = rateLimit(`studio-slides-images:${user.id}`, RATE_LIMITS.ai);
  if (!limit.allowed) return refuse("Trop de requêtes en peu de temps. Réessaie dans quelques minutes.", 429, { "Retry-After": String(retryAfterSeconds(limit)) });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse("Requête invalide.", 400);
  if (!isSupabaseConfigured()) return refuse("Stockage indisponible.", 503);

  const ref = { userId: user.id, ...parsed.data };
  let sheet;
  try {
    sheet = await readAssets(ref);
    if (!sheet) return refuse("Slides introuvables.", 404);
    if (!(await claimSheet(ref))) return NextResponse.json({ success: true, sheet: "claimed" });
  } catch (error) {
    console.error("[studio-slides] planche :", error instanceof Error ? error.message : error);
    return refuse("Stockage indisponible.", 503);
  }

  const ordered = sheet;
  return streamJob(async () => {
    try {
      const { pictures, telemetry } = await draw(ordered);
      await saveSheet(ref, pictures, telemetry);
      return { success: true, sheet: "ready" };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[studio-slides] planche non livrée (deck=${ref.deckId}) :`, message);
      reportIncident("SLD-STUDIO", { severity: "warning", route: "/api/studio/slides/images", title: "Studio slides sheet not drawn, the deck shows its own diagrams", code: errorCode(error), facts: { tool: "slides" }, userId: user.id });
      await failSheet(ref, message.slice(0, 200)).catch(() => undefined);
      return { success: true, sheet: "failed" };
    }
  });
}
