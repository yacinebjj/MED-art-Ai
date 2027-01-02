import { NextRequest, NextResponse } from "next/server";
import { refundSynthesis, requirePaidPlan } from "@/lib/subscription";
import { quotaBlockedResponse } from "@/lib/quota-response";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { planModuleSynthesis, type ModuleSynthesisType } from "@/lib/module-synthesis";
import { createSynthesisRunToken } from "@/lib/synthesis-run-token";
import { openRun } from "@/lib/run-reservation";
import { parseContentLanguage } from "@/lib/ai/language-directive";

export const runtime = "nodejs";
export const maxDuration = 30;

const VALID_TYPES: ModuleSynthesisType[] = ["global_summary", "keywords_table", "medical_dictionary"];

/**
 * Step 1 of a client-driven Module Synthesis run (10-50 courses): returns
 * which selected courses still need generating, reserves ONE generation unit
 * when there is work, and hands back a signed run token for the batch and
 * assemble steps. DB-only and fast — no AI call here.
 * Body: { moduleId, courseIds, type } → { success, missingCourseIds, total, runToken }.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
    const paidGate = await requirePaidPlan(user.id);
    if (!paidGate.allowed) return quotaBlockedResponse(paidGate);

    const rl = await sharedRateLimit(`workspace-module-synthesis:${user.id}`, RATE_LIMITS.ai);
    if (!rl.allowed) {
      return NextResponse.json({ success: false, error: "Trop de requêtes — réessaie dans quelques minutes." }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } });
    }

    const { moduleId, courseIds, type, language } = ((await request.json().catch(() => null)) ?? {}) as { moduleId?: unknown; courseIds?: unknown; type?: unknown; language?: unknown };
    if (typeof moduleId !== "number" || !Array.isArray(courseIds) || courseIds.length === 0 || !courseIds.every((id) => typeof id === "number")) {
      return NextResponse.json({ success: false, error: "'moduleId' et 'courseIds' sont requis." }, { status: 400 });
    }
    if (typeof type !== "string" || !(VALID_TYPES as string[]).includes(type)) {
      return NextResponse.json({ success: false, error: "'type' invalide." }, { status: 400 });
    }
    if (!isSupabaseConfigured()) return NextResponse.json({ success: false, error: "Supabase n'est pas configuré sur le serveur." }, { status: 500 });

    const synthesisType = type as ModuleSynthesisType;
    const outcome = await planModuleSynthesis(user, moduleId, courseIds as number[], synthesisType, parseContentLanguage(language));
    if (!outcome.ok) return ("paywall" in outcome && outcome.paywall ? quotaBlockedResponse({ reason: outcome.error, paywall: outcome.paywall }, outcome.status) : NextResponse.json({ success: false, error: outcome.error }, { status: outcome.status }));

    const runToken = outcome.reserved ? createSynthesisRunToken(user.id, moduleId, synthesisType) : null;
    // No signing secret configured → no run token → the client falls back to
    // the one-shot route, which reserves its own unit: give this one back so
    // the student is charged exactly once per synthesis, never twice.
    if (outcome.reserved && !runToken) await refundSynthesis(user.id);
    if (runToken) await openRun({ kind: "summary", token: runToken, userId: user.id });
    return NextResponse.json({ success: true, missingCourseIds: outcome.missingCourseIds, total: outcome.total, runToken });
  } catch (error) {
    console.error("[workspace/module-synthesis/plan] Exception:", error);
    return NextResponse.json({ success: false, error: "Une erreur inattendue est survenue. Réessaie." }, { status: 500 });
  }
}
