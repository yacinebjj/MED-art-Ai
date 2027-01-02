import { NextRequest, NextResponse } from "next/server";
import { adminError, adminJson, requireAdmin } from "@/lib/admin/guard";
import { invalidateAdminCache } from "@/lib/admin/data";
import { isBaridiPlanId, isMissingSchema, type BaridiAdminFilter } from "@/lib/baridimob";
import { BaridiError, activateReceipt, baridiSummary, loadBaridiAdmin, rejectReceipt, rereadReceipt, resendActivationEmail } from "@/lib/baridimob-server";
import { sharedRateLimit } from "@/lib/rate-limit-shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * BaridiMob queue of the command center — admin only (requireAdmin: verified
 * session + admin e-mail, same-origin for writes).
 *  GET  ?filter=pending|activated|rejected|all → receipts (10-minute signed links) and counters;
 *       ?summary=1 → just the two counters of the nav badge.
 *  POST { action: "activate", id, plan, force? } → one-click activation + confirmation e-mail; refused (409, code
 *         « duplicate ») when the same transfer already activated an account, unless the admin insists (force);
 *       { action: "reject", id, reason? } → refusal + e-mail and notification to the student ; { action: "resend_email", id } ;
 *       { action: "reread", id } → reads the receipt again (one model call).
 */

const FILTERS: BaridiAdminFilter[] = ["pending", "activated", "rejected", "all"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIGRATION_MESSAGE = "La migration BaridiMob n'a pas encore été exécutée sur Supabase (supabase/migrations/20261216_baridimob_payments.sql).";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  const asked = request.nextUrl.searchParams.get("filter") as BaridiAdminFilter | null;
  const filter = asked && FILTERS.includes(asked) ? asked : "pending";
  try {
    if (request.nextUrl.searchParams.get("summary") === "1") return adminJson(await baridiSummary());
    return adminJson(await loadBaridiAdmin(filter));
  } catch (error) {
    return adminError("baridimob", error);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;
  const body = (await request.json().catch(() => null)) as { action?: unknown; id?: unknown; plan?: unknown; reason?: unknown; force?: unknown } | null;
  const id = typeof body?.id === "string" && UUID.test(body.id) ? body.id : null;
  if (!id) return adminJson({ success: false, error: "Reçu invalide." }, 400);
  const origin = request.nextUrl.origin;

  try {
    if (body?.action === "activate") {
      if (!isBaridiPlanId(body.plan)) return adminJson({ success: false, error: "Formule invalide." }, 400);
      const result = await activateReceipt(id, body.plan, auth.email, origin, body.force === true);
      invalidateAdminCache();
      return adminJson({ success: true, ...result });
    }
    if (body?.action === "reject") {
      const reason = typeof body.reason === "string" ? body.reason.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300) : "";
      return adminJson({ success: true, ...(await rejectReceipt(id, reason, auth.email, origin)) });
    }
    if (body?.action === "resend_email") {
      return adminJson({ success: true, ...(await resendActivationEmail(id, origin)) });
    }
    if (body?.action === "reread") {
      if (!(await sharedRateLimit(`baridimob-reread:${id}`, { limit: 3, windowMs: 10 * 60 * 1000 })).allowed) {
        return adminJson({ success: false, error: "Déjà relu plusieurs fois — réessaie dans quelques minutes." }, 429);
      }
      return adminJson({ success: true, ...(await rereadReceipt(id)) });
    }
    return adminJson({ success: false, error: "Action inconnue." }, 400);
  } catch (error) {
    if (error instanceof BaridiError) return adminJson({ success: false, error: error.message, code: error.code ?? null }, error.status);
    if (isMissingSchema(error)) return adminJson({ success: false, error: MIGRATION_MESSAGE }, 503);
    return adminError("baridimob", error);
  }
}
