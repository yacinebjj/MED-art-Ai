import { NextRequest, NextResponse } from "next/server";
import { adminError, adminJson, requireAdmin } from "@/lib/admin/guard";
import { dispatchAdminPaymentAlert } from "@/lib/push/admin-alerts";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * POST → a test « 💰 MedArt AI Admin » payment alert to every admin device
 * (lib/push/admin-alerts.ts), from the BaridiMob tab of /admin
 * (components/admin/PaymentAlertsCard.tsx). Admins only; answers how many
 * devices were reached.
 */
const TESTS = { limit: 10, windowMs: 10 * 60 * 1000 };

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;
  if (!rateLimit(`admin-payment-alert-test:${auth.user.id}`, TESTS).allowed) {
    return adminJson({ success: false, error: "Trop de tests d'affilée — réessaie dans quelques minutes." }, 429);
  }
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY || !process.env.VAPID_SUBJECT) {
    return adminJson({ success: false, error: "Notifications push non configurées sur le serveur (clés VAPID absentes)." }, 503);
  }
  try {
    const result = await dispatchAdminPaymentAlert({ firstName: "Amine", lastName: "B", plan: "individual_monthly", test: true }, auth.user.id);
    return adminJson({ success: true, ...result });
  } catch (error) {
    return adminError("payment-alerts", error);
  }
}
