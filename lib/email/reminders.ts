import { PLANS, formatDZD, type PlanId } from "@/lib/pricing";
import { daysLeft, endDateLabel, endMomentLabel } from "@/lib/subscription-ending";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { isEmailConfigured, sendEmail } from "./resend";
import { firstNameOf, refundDetailsEmail, subscriptionEndingEmail, type RenderedEmail } from "./templates";

/**
 * The e-mails of the hourly jobs (lib/hourly-jobs.ts). Nothing here throws.
 *
 * "again": the e-mail service refused for now (unreachable, daily limit), the
 * same message may be tried later. "done": it went out, or will never go out
 * to this address. Nothing to send from a deployment without an e-mail key.
 */
export type MailOutcome = "done" | "again";

async function mailStudent(userId: string, idempotencyKey: string, tag: string, write: (firstName: string | null) => RenderedEmail): Promise<MailOutcome> {
  if (!isEmailConfigured()) return "done";
  try {
    const { data, error } = await getSupabaseAdmin().auth.admin.getUserById(userId);
    if (error || !data?.user) {
      console.error(`[email] ${tag}: could not load user ${userId}:`, error?.message ?? "not found");
      return error && (error.status === undefined || error.status >= 500 || error.status === 429) ? "again" : "done";
    }
    if (!data.user.email) return "done";
    const result = await sendEmail({ to: data.user.email, ...write(firstNameOf(data.user.user_metadata?.full_name)), idempotencyKey, tag });
    if (result.ok) return "done";
    // Any other refusal (wrong address, sender not verified) would be the same in an hour.
    return /^4(?!29)\d\d /.test(result.reason) ? "done" : "again";
  } catch (error) {
    console.error(`[email] ${tag} failed:`, error instanceof Error ? error.message : error);
    return "again";
  }
}

export function sendSubscriptionEndingEmail(input: { userId: string; plan: PlanId; periodEnd: string; step: number; appUrl: string }): Promise<MailOutcome> {
  const left = daysLeft(input.periodEnd, new Date());
  return mailStudent(input.userId, `ending-${input.userId}-${Date.parse(input.periodEnd)}-${input.step}`, "subscription_ending", (firstName) =>
    subscriptionEndingEmail({
      firstName,
      planLabel: PLANS[input.plan].label,
      daysLeft: left,
      until: left <= 1 ? endMomentLabel(input.periodEnd, "fr") : endDateLabel(input.periodEnd, "fr"),
      appUrl: input.appUrl,
    })
  );
}

export function sendRefundDetailsEmail(input: { userId: string; refundId: string; amount: number; appUrl: string }): Promise<MailOutcome> {
  return mailStudent(input.userId, `refund-details-${input.refundId}`, "refund_details", (firstName) =>
    refundDetailsEmail({ firstName, amountLabel: formatDZD(input.amount), appUrl: input.appUrl })
  );
}
