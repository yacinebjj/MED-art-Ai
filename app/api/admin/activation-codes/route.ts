import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/supabase/session-server";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { isBillingAdmin } from "@/lib/billing-pools";
import { ACTIVATION_PLAN_IDS, MAX_CODES_PER_BATCH, MAX_CODES_PER_PLAN, packSize, perPlan, type ActivationCodeStatus } from "@/lib/activation-codes";
import { ActivationAdminError, createActivationBatch, loadActivationDashboard, revokeActivationBatch, revokeActivationCode } from "@/lib/activation-codes-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin desk of the activation codes (app/dashboard/(shell)/admin/codes).
 * Admins = lib/admin/access.ts (the founder + MEDART_ADMIN_EMAILS), as for the refunds desk.
 *  GET  ?q=&batch=&status=&limit=  counters, batches, codes (with their proof of activation)
 *  POST { action: "create", name, partner, counts }      a new batch (30/30/30 by default; group prices by whole packs)
 *  POST { action: "revoke_code", codeId, reason }        one code still available
 *  POST { action: "revoke_batch", batchId, reason }      every code of a batch still available
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function guard(): Promise<{ email: string } | NextResponse> {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  if (!isBillingAdmin(user)) return NextResponse.json({ success: false, error: "Accès réservé à l'administration." }, { status: 403 });
  if (!isSupabaseConfigured()) return NextResponse.json({ success: false, error: "Supabase n'est pas configuré." }, { status: 500 });
  return { email: user.email ?? "admin" };
}

function fail(error: unknown): NextResponse {
  if (error instanceof ActivationAdminError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  console.error("[admin/activation-codes]", error);
  return NextResponse.json({ success: false, error: "Erreur inattendue — réessaie." }, { status: 500 });
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export async function GET(request: NextRequest) {
  const auth = await guard();
  if (auth instanceof NextResponse) return auth;
  const params = request.nextUrl.searchParams;
  const batch = params.get("batch");
  const rawStatus = params.get("status");
  const status: ActivationCodeStatus | "all" = rawStatus === "available" || rawStatus === "redeemed" || rawStatus === "revoked" ? rawStatus : "all";
  const limit = Math.min(1000, Math.max(1, Math.floor(Number(params.get("limit"))) || 300));
  try {
    const dashboard = await loadActivationDashboard({ q: params.get("q") ?? "", batchId: batch && UUID.test(batch) ? batch : null, status, limit });
    return NextResponse.json({ success: true, ...dashboard }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  const auth = await guard();
  if (auth instanceof NextResponse) return auth;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    if (body?.action === "create") {
      const name = text(body.name, 120);
      const partner = text(body.partner, 120);
      if (!name || !partner) return NextResponse.json({ success: false, error: "Le nom du lot et le partenaire sont requis." }, { status: 400 });
      const raw = (body.counts && typeof body.counts === "object" ? body.counts : {}) as Record<string, unknown>;
      const counts = perPlan(() => 0);
      for (const plan of ACTIVATION_PLAN_IDS) {
        // A desk opened before the packs existed sends the three Individual plans only.
        const n = Number(raw[plan] ?? 0);
        if (!Number.isInteger(n) || n < 0 || n > MAX_CODES_PER_PLAN) {
          return NextResponse.json({ success: false, error: `Entre 0 et ${MAX_CODES_PER_PLAN} codes par plan.` }, { status: 400 });
        }
        if (n % packSize(plan) !== 0) {
          return NextResponse.json({ success: false, error: "Un pack de groupe se crée entier (5 ou 10 tickets)." }, { status: 400 });
        }
        counts[plan] = n;
      }
      const total = ACTIVATION_PLAN_IDS.reduce((sum, plan) => sum + counts[plan], 0);
      if (total < 1) {
        return NextResponse.json({ success: false, error: "Le lot doit contenir au moins un code." }, { status: 400 });
      }
      if (total > MAX_CODES_PER_BATCH) {
        return NextResponse.json({ success: false, error: `Un lot contient ${MAX_CODES_PER_BATCH} codes au maximum : fais-en deux.` }, { status: 400 });
      }
      const created = await createActivationBatch({ name, partner, counts, admin: auth.email });
      return NextResponse.json({ success: true, ...created });
    }
    if (body?.action === "revoke_code") {
      const codeId = typeof body.codeId === "string" && UUID.test(body.codeId) ? body.codeId : null;
      if (!codeId) return NextResponse.json({ success: false, error: "Code invalide." }, { status: 400 });
      await revokeActivationCode(codeId, auth.email, text(body.reason, 300));
      return NextResponse.json({ success: true });
    }
    if (body?.action === "revoke_batch") {
      const batchId = typeof body.batchId === "string" && UUID.test(body.batchId) ? body.batchId : null;
      if (!batchId) return NextResponse.json({ success: false, error: "Lot invalide." }, { status: 400 });
      const revoked = await revokeActivationBatch(batchId, auth.email, text(body.reason, 300));
      return NextResponse.json({ success: true, revoked });
    }
    return NextResponse.json({ success: false, error: "Action inconnue." }, { status: 400 });
  } catch (error) {
    return fail(error);
  }
}
