import { NextResponse } from "next/server";
import { adminError, adminJson, requireAdmin } from "@/lib/admin/guard";
import { buildOverview } from "@/lib/admin/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** KPIs, 30-day curves and year distribution of the command center. Admin only (requireAdmin). */
export async function GET() {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    return adminJson({ success: true, ...(await buildOverview()) });
  } catch (error) {
    return adminError("overview", error);
  }
}
