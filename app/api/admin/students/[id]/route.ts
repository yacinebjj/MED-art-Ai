import { NextResponse, type NextRequest } from "next/server";
import { adminError, adminJson, requireAdmin } from "@/lib/admin/guard";
import { AdminActionError, buildStudentDetail, runStudentAction } from "@/lib/admin/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One student's file (profile, billing, devices, chronological journal) and
 * the admin actions on it. Admin only (requireAdmin).
 *  POST { action: "extend", days?: 1-730, until?: "YYYY-MM-DD", plan? }
 *  POST { action: "revoke" } | { action: "set_year", yearId } | { action: "suspend" } | { action: "unsuspend" }
 */
export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  if (!UUID.test(params.id)) return adminJson({ success: false, error: "Identifiant invalide." }, 400);
  try {
    const detail = await buildStudentDetail(params.id);
    if (!detail) return adminJson({ success: false, error: "Étudiant introuvable." }, 404);
    return adminJson({ success: true, ...detail });
  } catch (error) {
    return adminError("student", error);
  }
}

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;
  if (!UUID.test(params.id)) return adminJson({ success: false, error: "Identifiant invalide." }, 400);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.action !== "string") return adminJson({ success: false, error: "Action manquante." }, 400);
  try {
    const message = await runStudentAction(params.id, body, { id: auth.user.id, email: auth.email });
    const detail = await buildStudentDetail(params.id);
    return adminJson({ success: true, message, detail });
  } catch (error) {
    if (error instanceof AdminActionError) return adminJson({ success: false, error: error.message }, error.status);
    return adminError("student-action", error);
  }
}
