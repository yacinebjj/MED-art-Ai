import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { errorMessage, MAX_SOURCE_CHARS } from "@/lib/course-generation-shared";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { lookupStudioContentCache, storeStudioContentCache } from "@/lib/studio-content-cache";
import { normalizeText, sha256 } from "@/lib/content-similarity";
import { STUDIO_PROMPT_CONFIG } from "@/lib/ai/studio-prompts";
import { persistExplicationChapters, rebuildExplication } from "@/lib/studio-explication-delta";
import { openExplicationReservation, takeExplicationReservation } from "@/lib/explication-reservation";
import { allowPictures } from "@/lib/explication-pictures/store";
import { quotaBlockedResponse } from "@/lib/quota-response";
import { refundGeneration, reserveGeneration } from "@/lib/subscription";
import { dispatchStudioGenerationPush } from "@/lib/push/dispatch";
import { errorCode, reportIncident } from "@/lib/military/report";

export const runtime = "nodejs";
export const maxDuration = 60; // one Supabase write + chapter split — never a slow AI call, no reason for a long budget.

/**
 * Last step of the client-driven, multi-request Explication pipeline — see
 * lib/studio-explication-delta.ts's ARCHITECTURE comment. Called exactly
 * once, ONLY when explication-part's final response carried
 * `needsFinalize: true` (a genuine fresh generation, never a cache/
 * cross-university-delta shortcut, which already self-persist). Assembles
 * every part's markdown in order, splits it into chapters, persists both the
 * assembled result and the chapter map, stores it in the cross-student
 * cache, and fires the "content is ready" push — the same persistence this
 * route's now-retired single-request predecessor
 * (app/api/studio/generate/route.ts) used to do inline.
 *
 * Body: `{ courseId, parts: string[], language?, customPrompt? }` — `parts`
 * must be every part's `partMarkdown`, in order, exactly as returned by
 * explication-part.
 *
 * WHAT MAY BE SHARED. `parts` is text sent by a browser: nothing proves it is
 * what the server wrote, and the cross-student cache serves its content to
 * every student with the same course. So it NEVER reaches that cache. For the
 * default variant the server puts the Explication back together from the
 * outputs it stored itself (rebuildExplication: no model call) — that text is
 * what is saved, returned and shared. When it cannot, the submitted text is
 * saved for this student only and nothing is shared.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  }

  const rl = rateLimit(`studio-generate-explication-finalize:${user.id}`, RATE_LIMITS.ai);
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

  const { courseId, parts, language: languageRaw, customPrompt: customPromptRaw } = (body ?? {}) as {
    courseId?: unknown;
    parts?: unknown;
    language?: unknown;
    customPrompt?: unknown;
  };
  if (typeof courseId !== "number" || !Number.isFinite(courseId)) {
    return NextResponse.json({ success: false, error: "'courseId' est requis et doit être un nombre." }, { status: 400 });
  }
  if (!Array.isArray(parts) || parts.length === 0 || !parts.every((p) => typeof p === "string" && p.trim().length > 0)) {
    return NextResponse.json({ success: false, error: "'parts' est requis (liste non vide de chaînes)." }, { status: 400 });
  }

  const language: "fr" | "en" = languageRaw === "en" ? "en" : "fr";
  const customPrompt = typeof customPromptRaw === "string" ? customPromptRaw.trim().slice(0, 2000) : "";
  const isPersonalizedVariant = language !== "fr" || customPrompt.length > 0;

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  }

  const supabase = getSupabaseAdmin();
  const { data: courseRow, error: courseRowError } = await supabase
    .from("studio_courses")
    .select("raw_text, title, curriculum_module_id, explication, explication_reservation_pending")
    .eq("id", courseId)
    .eq("user_id", user.id)
    .maybeSingle<{ raw_text: string | null; title: string | null; curriculum_module_id: number | null; explication: string | null; explication_reservation_pending: boolean | null }>();
  if (courseRowError) {
    return NextResponse.json({ success: false, error: `Lecture échouée : ${courseRowError.message}` }, { status: 500 });
  }
  if (!courseRow) {
    return NextResponse.json({ success: false, error: "Cours introuvable." }, { status: 404 });
  }

  const rebuilt = isPersonalizedVariant
    ? null
    : await rebuildExplication(courseRow.raw_text ?? "", STUDIO_PROMPT_CONFIG.explication.systemPrompt).catch((error) => {
        // The student's own generation never fails over what it could have shared.
        console.error("[explication-finalize] Reconstruction impossible, rien n'est partagé :", error);
        return null;
      });
  const explicationMarkdown = rebuilt ?? (parts as string[]).join("\n\n");
  // Same content_hash the cross-student cache and studio_courses.content_hash
  // are keyed on everywhere else — recomputed from the resolved source text
  // exactly like explication-part/route.ts did at partIndex 0, so a later
  // cache lookup for THIS exact course text lines up.
  const truncatedContext = (courseRow.raw_text ?? "").slice(0, MAX_SOURCE_CHARS);
  const contentHash = sha256(normalizeText(truncatedContext));

  // The unit explication-start reserved pays for this delivery, once. A run
  // that has none left (explication-abandon already gave it back) is charged
  // here — except the browser's retry of a finalize whose answer was lost,
  // which only saves again what is already there.
  const reservation = await takeExplicationReservation(user.id, courseId);
  const chargedHere = reservation === "none" && !courseRow.explication_reservation_pending && courseRow.explication !== explicationMarkdown;
  if (chargedHere) {
    const gate = await reserveGeneration(user);
    if (!gate.allowed) return quotaBlockedResponse(gate);
  }
  /** Nothing was saved: the unit goes back to where it was, for the browser's retry or its abandon. */
  const giveUnitBack = async () => {
    if (reservation === "taken") await openExplicationReservation(user.id, courseId);
    if (chargedHere) await refundGeneration(user.id);
  };

  // explication_reservation_pending cleared here too — see
  // supabase/schema.sql's own comment on that column: this is the success
  // path for the reservation explication-start made, so tracking for it ends
  // here, same as the two shortcut paths inside explication-start itself.
  const { error: saveError, count } = await supabase
    .from("studio_courses")
    .update(
      { explication: explicationMarkdown, content_hash: contentHash, explication_reservation_pending: false, updated_at: new Date().toISOString() },
      { count: "exact" }
    )
    .eq("id", courseId)
    .eq("user_id", user.id);
  if (saveError) {
    await giveUnitBack();
    reportIncident("SLD-STUDIO", { severity: "warning", route: "/api/studio/generate/explication-finalize", title: "Explication written but not saved", code: errorCode(saveError), facts: { tool: "explication", stage: "save" }, userId: user.id });
    return NextResponse.json({ success: false, error: `Sauvegarde échouée : ${saveError.message}` }, { status: 500 });
  }
  if (count === 0) {
    await giveUnitBack();
    return NextResponse.json({ success: false, error: "Cours introuvable." }, { status: 404 });
  }

  await Promise.all([persistExplicationChapters(courseId, explicationMarkdown), allowPictures(explicationMarkdown)]);

  // Only the server's own text (see WHAT MAY BE SHARED above), and never over
  // a copy other students are already being served.
  if (rebuilt !== null && !(await lookupStudioContentCache("explication", truncatedContext, true)).hit) {
    await storeStudioContentCache("explication", truncatedContext, rebuilt);
  }

  if (courseRow.title && courseRow.curriculum_module_id) {
    try {
      await dispatchStudioGenerationPush(user.id, courseRow.title, "explication", `/dashboard/module/${courseRow.curriculum_module_id}`);
    } catch (error) {
      console.error("[explication-finalize] Échec envoi push (non bloquant):", error);
    }
  }

  return NextResponse.json({ success: true, actionType: "explication", data: explicationMarkdown, cached: false, cacheMode: "generated" });
}
