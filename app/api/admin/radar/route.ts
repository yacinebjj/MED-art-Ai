import { NextResponse, type NextRequest } from "next/server";
import { adminError, adminJson, requireAdmin } from "@/lib/admin/guard";
import { buildRadar } from "@/lib/admin/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Founder tools: anti-sharing radar, renewals, funnel, admin audit. Admin only (requireAdmin). */
export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    return adminJson({ success: true, ...(await buildRadar(request.nextUrl.origin)) });
  } catch (error) {
    return adminError("radar", error);
  }
}
