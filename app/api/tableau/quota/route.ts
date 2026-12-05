import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { MODE_TABLEAU_ENABLED } from "@/lib/feature-flags";
import { QUOTA_CHECK_FAILED_MESSAGE } from "@/lib/quota-messages";
import { readTableauQuota } from "@/lib/subscription";

/**
 * Mode Tableau — what the student can start right now, for the Copilot
 * entries. Read-only: never reserves anything (the lesson route does).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!MODE_TABLEAU_ENABLED) return NextResponse.json({ success: false, error: "Introuvable." }, { status: 404 });
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  const quota = await readTableauQuota(user.id);
  if (!quota) return NextResponse.json({ success: false, error: QUOTA_CHECK_FAILED_MESSAGE, retryable: true }, { status: 503, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ enabled: true, ...quota }, { headers: { "Cache-Control": "no-store" } });
}
