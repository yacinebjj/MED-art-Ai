import { NextResponse } from "next/server";
import { adminError, adminJson, requireAdmin } from "@/lib/admin/guard";
import { buildLive } from "@/lib/admin/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Live feed of the latest student actions. Admin only (requireAdmin). */
export async function GET() {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    return adminJson({ success: true, ...(await buildLive()) });
  } catch (error) {
    return adminError("live", error);
  }
}
