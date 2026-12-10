import { NextResponse } from "next/server";
import { adminError, adminJson, requireAdmin } from "@/lib/admin/guard";
import { buildPayments } from "@/lib/admin/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Unified registry: Chargily payments and activation-code redemptions. Admin only (requireAdmin). */
export async function GET() {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    return adminJson({ success: true, ...(await buildPayments()) });
  } catch (error) {
    return adminError("payments", error);
  }
}
