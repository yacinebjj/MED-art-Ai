import { logActivity } from "@/lib/activity-log";
import { NextRequest, NextResponse } from "next/server";
import { requirePaidPlan } from "@/lib/subscription";
import { quotaBlockedResponse } from "@/lib/quota-response";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { runModuleSynthesis, MIN_COURSES_REQUIRED } from "@/lib/module-synthesis";
import { WRITE_CONFLICT, retryOnWriteConflict, updateIfUnchanged } from "@/lib/supabase/compare-and-set";
import { parseContentLanguage, type ContentLanguage } from "@/lib/ai/language-directive";
import { plainFailure } from "@/lib/plain-failure";

export const runtime = "nodejs";
export const maxDuration = 300;

interface StoredGlobalSummary {
  text: string;
  generatedAt: string;
  courseIds: number[];
  /** Only on English summaries (absent = French, like every summary saved before languages existed). */
  language?: ContentLanguage;
}

interface ProfileGlobalSummaryRow {
  module_global_summaries: Record<string, StoredGlobalSummary> | null;
}

function parseModuleId(rawId: string): number | null {
  const id = Number(rawId);
  return Number.isFinite(id) ? id : null;
}

/**
 * "Résumé global du module" — synthesizes physiopathology/clinical
 * connections ACROSS every course the student picks in one module, not a
 * per-course summary. Persisted on `profiles.module_global_summaries`, a
 * jsonb map keyed by module id (as a string, since JSON object keys always
 * are) — same "extend `profiles` with a new column" pattern this app has
 * used all along for per-user, per-module state (flashcard/weakness toggles,
 * remediation plan), rather than a new table PostgREST won't reliably see.
 *
 * GET  -> cached read, never calls the AI (mirrors
 *         app/api/study/remediation-plan/route.ts's own contract).
 * POST -> the real generation — body { courseIds: number[] } — now delegates
 *         to lib/module-synthesis.ts's shared pipeline (the SAME per-course,
 *         cross-student cache app/api/workspace/module-synthesis uses)
 *         instead of its own bespoke, always-fresh, full-raw-text call. Two
 *         students selecting the same courses now share the cost through
 *         EITHER entry point. The request/response CONTRACT with the
 *         frontend (GlobalSummaryModal.tsx) is unchanged — only what
 *         happens behind POST changed.
 */
export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  }

  const moduleId = parseModuleId(params.id);
  if (moduleId === null) {
    return NextResponse.json({ success: false, error: "Identifiant de module invalide." }, { status: 400 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("profiles")
    .select("module_global_summaries")
    .eq("id", user.id)
    .maybeSingle<ProfileGlobalSummaryRow>();

  if (error) {
    console.error("[modules/global-summary:get] Échec lecture Supabase:", error);
    return NextResponse.json({ success: false, error: plainFailure("read", error) }, { status: 500 });
  }

  const summary = data?.module_global_summaries?.[String(moduleId)] ?? null;
  return NextResponse.json({ success: true, summary });
}

async function handlePost(request: NextRequest, { params }: { params: { id: string } }): Promise<NextResponse> {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  }
  logActivity(user.id, "global_summary");
  const paidGate = await requirePaidPlan(user.id);
  if (!paidGate.allowed) return quotaBlockedResponse(paidGate);

  const rl = await sharedRateLimit(`modules-global-summary:${user.id}`, RATE_LIMITS.ai);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: "Trop de requêtes — réessaie dans quelques minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } }
    );
  }

  const moduleId = parseModuleId(params.id);
  if (moduleId === null) {
    return NextResponse.json({ success: false, error: "Identifiant de module invalide." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    return NextResponse.json({ success: false, error: plainFailure("request", error) }, { status: 400 });
  }

  const { courseIds, language: rawLanguage } = (body ?? {}) as { courseIds?: unknown; language?: unknown };
  const language = parseContentLanguage(rawLanguage);
  if (!Array.isArray(courseIds) || courseIds.length === 0 || !courseIds.every((id) => typeof id === "number")) {
    return NextResponse.json({ success: false, error: "'courseIds' est requis (tableau d'identifiants non vide)." }, { status: 400 });
  }
  if (courseIds.length < MIN_COURSES_REQUIRED) {
    return NextResponse.json(
      { success: false, error: `Sélectionne au moins ${MIN_COURSES_REQUIRED} cours pour générer le résumé global (actuellement ${courseIds.length}).` },
      { status: 400 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });
  }

  const outcome = await runModuleSynthesis(user, moduleId, courseIds, "global_summary", { language });
  if (!outcome.ok) {
    return ("paywall" in outcome && outcome.paywall ? quotaBlockedResponse({ reason: outcome.error, paywall: outcome.paywall }, outcome.status) : NextResponse.json({ success: false, error: outcome.error }, { status: outcome.status }));
  }

  const generatedAt = new Date().toISOString();
  const result: StoredGlobalSummary = {
    text: outcome.result.content,
    generatedAt,
    courseIds,
    ...(language === "en" ? { language } : {}),
  };

  const supabase = getSupabaseAdmin();
  // Read-modify-write: this is a jsonb MAP keyed by module id, so a plain
  // column-level `update` would clobber every OTHER module's already-saved
  // summary if we didn't merge it in first. Hence: never write after a
  // failed read (the merge base would be an empty map — every other module's
  // summary erased), and compare-and-set (lib/supabase/compare-and-set.ts) so
  // two summaries finishing together don't erase each other.
  //
  // Fail-open on persistence throughout: the summary was generated
  // successfully — still return it even if it won't survive a reload.
  const saved = await retryOnWriteConflict(async () => {
    const { data: profileRow, error: readError } = await supabase
      .from("profiles")
      .select("module_global_summaries")
      .eq("id", user.id)
      .maybeSingle<ProfileGlobalSummaryRow>();
    if (readError || !profileRow) {
      console.error("[modules/global-summary:post] Lecture avant sauvegarde échouée (fail-open, rien n'est écrit):", readError ?? "profil introuvable");
      return false;
    }
    const existingMap = profileRow.module_global_summaries ?? {};
    const updatedMap = { ...existingMap, [String(moduleId)]: result };

    const written = await updateIfUnchanged(
      supabase.from("profiles").update({ module_global_summaries: updatedMap }).eq("id", user.id),
      "module_global_summaries",
      profileRow.module_global_summaries,
      "jsonb",
      "id"
    );
    if (written === WRITE_CONFLICT) return WRITE_CONFLICT;
    if (written.error) {
      console.error("[modules/global-summary:post] Échec sauvegarde (fail-open):", written.error);
      return false;
    }
    return true;
  });
  if (saved === WRITE_CONFLICT) {
    console.error("[modules/global-summary:post] Sauvegarde abandonnée après conflits répétés (fail-open).");
  }

  return NextResponse.json({ success: true, summary: result });
}

/**
 * Defensive top-level backstop — see app/api/workspace/module-synthesis/
 * route.ts's own comment for the full rationale; this route shares the same
 * runModuleSynthesis pipeline and the same class of risk.
 */
export async function POST(request: NextRequest, context: { params: { id: string } }): Promise<NextResponse> {
  try {
    return await handlePost(request, context);
  } catch (error) {
    console.error("[modules/global-summary:post] Exception non interceptée:", error);
    return NextResponse.json({ success: false, error: "Une erreur inattendue est survenue. Réessaie." }, { status: 500 });
  }
}
