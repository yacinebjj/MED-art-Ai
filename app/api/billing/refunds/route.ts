import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { RATE_LIMITS, retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { readRefundDetails } from "@/lib/refund-details";
import { myPendingRefunds, saveRefundDetails } from "@/lib/refund-details-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIGNED_OUT = { success: false, error: "Tu dois être connecté(e)." };
const NOT_CONFIGURED = { success: false, error: "Supabase n'est pas configuré." };

/** GET: the signed-in student's refunds not sent yet, and the account they gave for them. */
export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json(SIGNED_OUT, { status: 401 });
  if (!isSupabaseConfigured()) return NextResponse.json(NOT_CONFIGURED, { status: 500 });
  try {
    return NextResponse.json({ success: true, ...(await myPendingRefunds(user.id)) });
  } catch (error) {
    console.error("[billing/refunds] read failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, error: "Tes remboursements n'ont pas pu être lus. Réessaie dans un instant." }, { status: 503 });
  }
}

/** POST { rip, holder }: where to send every refund of this student that is still waiting. */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json(SIGNED_OUT, { status: 401 });
  if (!isSupabaseConfigured()) return NextResponse.json(NOT_CONFIGURED, { status: 500 });
  const rl = await sharedRateLimit(`billing-refund-details:${user.id}`, RATE_LIMITS.mutation);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: "Trop de requêtes — réessaie dans quelques minutes." },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds(rl)) } }
    );
  }
  const body = (await request.json().catch(() => null)) as { rip?: unknown; holder?: unknown } | null;
  const read = readRefundDetails(body?.rip, body?.holder);
  if ("problem" in read) return NextResponse.json({ success: false, error: read.problem }, { status: 400 });
  try {
    const saved = await saveRefundDetails(user.id, read.details);
    if (saved === 0) return NextResponse.json({ success: false, error: "Aucun remboursement n'est en attente sur ton compte." }, { status: 409 });
    return NextResponse.json({ success: true, details: read.details });
  } catch (error) {
    console.error("[billing/refunds] write failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, error: "Ton RIP n'a pas pu être enregistré. Réessaie dans un instant." }, { status: 503 });
  }
}
