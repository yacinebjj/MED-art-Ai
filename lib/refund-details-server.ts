import type { MyRefund, RefundDetails } from "@/lib/refund-details";
import { sendRefundDetailsEmail } from "@/lib/email/reminders";
import { isMissingColumnError } from "@/lib/group-chat";
import { formatDZD } from "@/lib/pricing";
import { dispatchPushToUser } from "@/lib/push/dispatch";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * The student's side of a refund: which payments are being sent back to them,
 * and where to send them. Server only: billing_refund_requests is closed to
 * browsers, every read and write here is limited to the signed-in student.
 *
 * The columns come with supabase/migrations/20270109_refund_details.sql.
 * Until it has run nothing is asked of the student (`open: false`).
 */

interface RefundDetailsRow {
  id: string;
  amount: number;
  created_at: string;
  payout_rip: string | null;
  payout_holder: string | null;
}

function notOpenYet(error: { code?: string; message?: string } | null): boolean {
  return isMissingColumnError(error) || ["42P01", "PGRST205"].includes(error?.code ?? "");
}

/** The refunds this student is waiting for, oldest first. Throws when they cannot be read. */
export async function myPendingRefunds(userId: string): Promise<{ open: boolean; refunds: MyRefund[] }> {
  const { data, error } = await getSupabaseAdmin()
    .from("billing_refund_requests")
    .select("id, amount, created_at, payout_rip, payout_holder")
    .eq("user_id", userId)
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(20);
  if (error) {
    if (notOpenYet(error)) return { open: false, refunds: [] };
    throw new Error(`refund details lookup failed: ${error.message}`);
  }
  return {
    open: true,
    refunds: ((data ?? []) as RefundDetailsRow[]).map((row) => ({
      id: row.id,
      amount: row.amount,
      createdAt: row.created_at,
      details: row.payout_rip && row.payout_holder ? { rip: row.payout_rip, holder: row.payout_holder } : null,
    })),
  };
}

/**
 * Keeps where to send this student's refunds: all those not sent yet go to
 * the same account. Returns how many are concerned (0: none is waiting any
 * more). Throws when nothing could be written.
 */
export async function saveRefundDetails(userId: string, details: RefundDetails): Promise<number> {
  const { data, error } = await getSupabaseAdmin()
    .from("billing_refund_requests")
    .update({ payout_rip: details.rip, payout_holder: details.holder, payout_given_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("status", "pending")
    .select("id");
  if (error) throw new Error(`refund details write failed: ${error.message}`);
  return (data ?? []).length;
}

/** Students written to in one passage: the others come an hour later. */
const ASKED_AT_ONCE = 40;

/**
 * Writes to the students whose money is waiting for an account number, by
 * e-mail and notification, once per refund (payout_asked_at). One message
 * for all a student is owed. Returns how many students were written to.
 */
export async function askForRefundDetails({ appUrl, deadline }: { appUrl: string; deadline: number }): Promise<number> {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("billing_refund_requests")
    .select("id, user_id, amount")
    .eq("status", "pending")
    .is("payout_rip", null)
    .is("payout_asked_at", null)
    .order("created_at", { ascending: true })
    .limit(ASKED_AT_ONCE);
  if (error) {
    if (!notOpenYet(error)) console.error("[refunds] Lecture des remboursements à préciser échouée:", error.message);
    return 0;
  }
  const owed = new Map<string, { ids: string[]; amount: number }>();
  for (const row of (data ?? []) as { id: string; user_id: string; amount: number }[]) {
    const mine = owed.get(row.user_id) ?? { ids: [], amount: 0 };
    mine.ids.push(row.id);
    mine.amount += row.amount;
    owed.set(row.user_id, mine);
  }

  let asked = 0;
  for (const [userId, { ids, amount }] of Array.from(owed)) {
    if (Date.now() >= deadline) break;
    // Noted first, so that two servers never write to the same student.
    const noted = await db
      .from("billing_refund_requests")
      .update({ payout_asked_at: new Date().toISOString() })
      .in("id", ids)
      .is("payout_asked_at", null)
      .select("id");
    if (noted.error || (noted.data ?? []).length === 0) continue;
    if ((await sendRefundDetailsEmail({ userId, refundId: ids[0], amount, appUrl })) === "again") {
      await db.from("billing_refund_requests").update({ payout_asked_at: null }).in("id", ids);
      break; // The e-mail service refuses for now: everyone left waits for the next passage.
    }
    await dispatchPushToUser(userId, {
      title: `💸 ${formatDZD(amount)} à te rembourser`,
      body: "Donne ton RIP sur ta page Abonnement pour recevoir le virement.",
      url: "/dashboard/billing",
      tag: "medart:refund-details",
    });
    asked += 1;
  }
  return asked;
}
