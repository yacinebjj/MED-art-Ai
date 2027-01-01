import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { PLANS, type PlanId } from "@/lib/pricing";
import { activationPlanPrice, isActivationPlanId } from "@/lib/activation-codes";
import { baridiPaidAmount, isMissingSchema, type BaridiStatus } from "@/lib/baridimob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One line of « Historique des paiements » (app/dashboard/(shell)/billing/page.tsx). */
interface Invoice {
  id: string;
  /** How the student paid: card (Chargily), BaridiMob transfer, or cash for an activation code. */
  method: "card" | "baridimob" | "code";
  reference: string;
  planId: string;
  planLabel: string;
  amount: number;
  currency: string;
  status: "pending" | "paid" | "failed" | "canceled" | "rejected";
  createdAt: string;
  paidAt: string | null;
}

interface PaymentRow {
  id: string;
  plan: string;
  amount: number;
  currency: string;
  chargily_checkout_id: string;
  status: "pending" | "paid" | "failed" | "canceled";
  created_at: string;
  updated_at: string;
}

interface ReceiptRow {
  id: string;
  plan: string;
  amount_da: number;
  activated_plan: string | null;
  reference: string | null;
  status: BaridiStatus;
  created_at: string;
  reviewed_at: string | null;
}

interface CodeRow {
  id: string;
  code: string;
  plan: string;
  redeemed_at: string | null;
}

const LIMIT = 50;
const planLabel = (plan: string) => (plan in PLANS ? PLANS[plan as PlanId].label : plan);

function fromCard(row: PaymentRow): Invoice {
  return {
    id: row.id,
    method: "card",
    reference: row.chargily_checkout_id,
    planId: row.plan,
    planLabel: planLabel(row.plan),
    amount: row.amount,
    currency: row.currency.toUpperCase(),
    status: row.status,
    createdAt: row.created_at,
    paidAt: row.status === "paid" ? row.updated_at : null,
  };
}

function fromReceipt(row: ReceiptRow): Invoice {
  const plan = row.activated_plan ?? row.plan;
  return {
    id: `baridimob:${row.id}`,
    method: "baridimob",
    // Without the transfer's own reference, the number of the receipt in the app.
    reference: row.reference ?? row.id.slice(0, 8).toUpperCase(),
    planId: plan,
    planLabel: planLabel(plan),
    amount: baridiPaidAmount(row),
    currency: "DZD",
    status: row.status === "activated" ? "paid" : row.status === "rejected" ? "rejected" : "pending",
    createdAt: row.created_at,
    paidAt: row.status === "activated" ? row.reviewed_at : null,
  };
}

function fromCode(row: CodeRow): Invoice | null {
  if (!row.redeemed_at || !isActivationPlanId(row.plan)) return null;
  return {
    id: `code:${row.id}`,
    method: "code",
    reference: row.code,
    planId: row.plan,
    planLabel: planLabel(row.plan),
    amount: activationPlanPrice(row.plan),
    currency: "DZD",
    status: "paid",
    createdAt: row.redeemed_at,
    paidAt: row.redeemed_at,
  };
}

/**
 * GET /api/billing/invoices — everything the signed-in student paid with,
 * newest first: cards (the `payments` table, confirmed by the webhook),
 * BaridiMob transfers and activation codes bought with cash. Read-only; never
 * exposes raw_payload nor the pictures of receipts. `partial`: one of the
 * last two could not be read, and the page says so.
 */
export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ success: true, invoices: [] });
  }

  const supabase = getSupabaseAdmin();
  const [cards, receipts, codes] = await Promise.all([
    supabase
      .from("payments")
      .select("id, plan, amount, currency, chargily_checkout_id, status, created_at, updated_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(LIMIT),
    supabase
      .from("baridimob_payments")
      .select("id, plan, amount_da, activated_plan, reference, status, created_at, reviewed_at")
      .eq("user_id", user.id)
      .neq("status", "replaced")
      .order("created_at", { ascending: false })
      .limit(LIMIT),
    supabase
      .from("activation_codes")
      .select("id, code, plan, redeemed_at")
      .eq("redeemed_by", user.id)
      .eq("status", "redeemed")
      .order("redeemed_at", { ascending: false })
      .limit(LIMIT),
  ]);

  if (cards.error) {
    console.error("[billing/invoices] Lecture échouée:", cards.error.message);
    return NextResponse.json({ success: false, error: "Historique indisponible pour le moment." }, { status: 500 });
  }
  let partial = false;
  for (const { error } of [receipts, codes]) {
    // A table that does not exist yet: no one has paid that way.
    if (!error || isMissingSchema(error)) continue;
    console.error("[billing/invoices] Lecture échouée:", error.message);
    partial = true;
  }

  const invoices = [
    ...((cards.data ?? []) as PaymentRow[]).map(fromCard),
    ...((receipts.data ?? []) as ReceiptRow[]).map(fromReceipt),
    ...((codes.data ?? []) as CodeRow[]).map(fromCode).filter((invoice): invoice is Invoice => invoice !== null),
  ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  return NextResponse.json({ success: true, invoices, partial });
}
