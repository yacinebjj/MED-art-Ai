import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { refundGeneration } from "@/lib/subscription";
import { takeExplicationReservation } from "@/lib/explication-reservation";
import { errorMessage } from "@/lib/course-generation-shared";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { reportIncident } from "@/lib/military/report";

export const runtime = "nodejs";

/**
 * Called by the browser (lib/studio-explication-client.ts) EXACTLY ONCE per
 * generation attempt — ONLY after explication-start/route.ts confirmed
 * `reserved: true` AND the subsequent part loop / finalize ultimately failed
 * for good. Refunds the ONE quota unit explication-start reserved.
 *
 * This is a real, internet-reachable, authenticated endpoint, so it cannot
 * simply trust "the client says refund me" — a well-behaved client only ever
 * calls this when it has definitive proof of a reservation (see
 * lib/studio-explication-client.ts's own contract), but nothing stops a
 * request crafted OUTSIDE that client from hitting this route directly to
 * claim a refund it never earned. An earlier version of this route defended
 * against that with a check that turned out to be BYPASSABLE — "refuse to
 * refund if this course's `explication` column is already populated" is
 * true of every course that simply hasn't had Explication generated yet
 * (explication IS NULL until a first successful generation), so ANY of a
 * caller's own never-generated courses (or even a nonexistent courseId)
 * passed it, letting a direct call refund a unit that was never reserved at
 * all — confirmed by an adversarial code review of this exact route.
 *
 * A second version checked and cleared a PER-COURSE flag set by
 * explication-start (`explication_reservation_pending`). A column of the
 * course itself is not proof enough to give a unit back.
 *
 * The refund now rests on lib/explication-reservation.ts: explication-start
 * writes one server-only row per reserved unit, keyed on the user AND the
 * course, and this route must DELETE that row to refund. No row — never
 * reserved, someone else's course, already finalized, already refunded —
 * means no refund, whatever the flag says; a duplicate or concurrent call
 * finds the row already gone. The flag alone still decides only where the
 * row's table does not exist (migration not run).
 *
 * Still rate-limited like every other AI-adjacent route, as defense in
 * depth, though the reservation check alone is sufficient to close the
 * exploit — a rate limit is no longer load-bearing for correctness here.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  }

  const rl = rateLimit(`studio-generate-explication-abandon:${user.id}`, RATE_LIMITS.ai);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: "Trop de requêtes — réessaie dans quelques minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    return NextResponse.json({ success: false, error: `Corps de requête JSON invalide : ${errorMessage(error)}` }, { status: 400 });
  }
  const { courseId } = (body ?? {}) as { courseId?: unknown };
  if (typeof courseId !== "number" || !Number.isFinite(courseId)) {
    return NextResponse.json({ success: false, error: "'courseId' est requis et doit être un nombre." }, { status: 400 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  }

  // THE security check: for one reserved unit, only one call ever gets "taken".
  const settlement = await takeExplicationReservation(user.id, courseId);

  const supabase = getSupabaseAdmin();
  const { count, error } = await supabase
    .from("studio_courses")
    .update({ explication_reservation_pending: false }, { count: "exact" })
    .eq("id", courseId)
    .eq("user_id", user.id)
    .eq("explication_reservation_pending", true);
  if (error) console.error("[explication-abandon] Échec nettoyage du marqueur de réservation:", error.message);

  // The database could not say whether a unit is outstanding: nothing is refunded on a doubt.
  if (settlement === "error" || (settlement === "missing" && error)) {
    return NextResponse.json({ success: false, error: "Vérification de la réservation impossible pour le moment." }, { status: 500 });
  }
  const refundable = settlement === "taken" || (settlement === "missing" && Boolean(count));
  if (!refundable) {
    // No outstanding reservation for this course — nothing to refund. Not
    // an error: an honest client can legitimately reach this state (e.g. a
    // slow finalize succeeding server-side just as the client's own timeout
    // independently fires abandon), and should not see a scary failure for
    // what is, from the student's perspective, actually a successful
    // generation.
    return NextResponse.json({ success: true, refunded: false });
  }

  await refundGeneration(user.id);
  // Only reached for a unit really reserved and never delivered: the browser gave up after all its retries.
  reportIncident("SLD-STUDIO", { severity: "warning", route: "/api/studio/generate/explication-abandon", title: "Explication not delivered after every retry, student refunded", code: "EXPLICATION_ABANDONED", facts: { tool: "explication" }, userId: user.id });
  return NextResponse.json({ success: true, refunded: true });
}
