import { sendSubscriptionEndingEmail } from "@/lib/email/reminders";
import { isPlanId } from "@/lib/pricing";
import { dispatchPushToUser } from "@/lib/push/dispatch";
import { daysLeft, endDateLabel, endMomentLabel } from "@/lib/subscription-ending";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * « Il te reste 7, 3, 1 jours »: a notification on the student's devices and an
 * e-mail, each step once. The bell of the app (NotificationCenter) says the
 * same from the same dates, and needs nothing of this.
 *
 * Who was reminded is kept in the database
 * (supabase/migrations/20270108_subscription_reminders.sql), which hands each
 * reminder out once. Until it has run, nothing is sent: without a memory, the
 * same student would be written to every hour.
 */

interface ReminderRow {
  user_id: string;
  plan: string;
  period_end: string;
  days_before: number;
  /** False: only its e-mail is tried again, the notification went out the first time. */
  first_time: boolean;
}

const TAKEN_AT_ONCE = 20;
/** Two at a time: the e-mail service refuses more than a few per second. */
const LANES = 2;

async function take(again: boolean): Promise<ReminderRow[]> {
  const { data, error } = await getSupabaseAdmin().rpc("subscription_reminders_take", { p_limit: TAKEN_AT_ONCE, p_again: again });
  if (error) {
    if (!["42P01", "42883", "PGRST202", "PGRST205"].includes(error.code ?? "")) console.error("[reminders] Lecture des abonnements échouée:", error.message);
    return [];
  }
  return (data ?? []) as ReminderRow[];
}

/** Puts an e-mail back on the list for the next passage. */
async function mailLater(row: ReminderRow): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("subscription_reminders")
    .update({ mail_again: true })
    .eq("user_id", row.user_id)
    .eq("period_end", row.period_end)
    .eq("days_before", row.days_before);
  if (error) console.error("[reminders] E-mail non remis en attente:", error.message);
}

async function notify(row: ReminderRow): Promise<void> {
  const left = daysLeft(row.period_end, new Date());
  const lastDay = left <= 1;
  await dispatchPushToUser(row.user_id, {
    title: lastDay ? "⏳ Il te reste moins de 24 heures" : `⏳ Il te reste ${left} jours`,
    body: `Ton abonnement se termine le ${lastDay ? endMomentLabel(row.period_end, "fr") : endDateLabel(row.period_end, "fr")}. Renouvelle-le : le temps qui te reste s'ajoute.`,
    url: "/dashboard/billing",
    tag: "medart:subscription-ending",
  });
}

/** Sends what is due, and stops at `deadline`: what was not handed out waits for the next passage. Returns how many students were reminded. */
export async function sendSubscriptionReminders({ appUrl, deadline }: { appUrl: string; deadline: number }): Promise<number> {
  let reminded = 0;
  // Once the e-mail service refuses, the others of this passage wait with it.
  let mailDown = false;
  let first = true;
  while (Date.now() < deadline) {
    const rows = (await take(first)).filter((row) => isPlanId(row.plan));
    first = false;
    if (rows.length === 0) break;
    let next = 0;
    const lane = async () => {
      while (next < rows.length) {
        const row = rows[next++];
        try {
          if (row.first_time) {
            await notify(row);
            reminded += 1;
          }
          const mail =
            mailDown || !isPlanId(row.plan)
              ? "again"
              : await sendSubscriptionEndingEmail({ userId: row.user_id, plan: row.plan, periodEnd: row.period_end, step: row.days_before, appUrl });
          if (mail === "again") {
            mailDown = true;
            await mailLater(row);
          }
        } catch (error) {
          console.error("[reminders] Élève ignoré après une erreur:", error instanceof Error ? error.message : error);
        }
      }
    };
    await Promise.all(Array.from({ length: LANES }, lane));
  }
  return reminded;
}
