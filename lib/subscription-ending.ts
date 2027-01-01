/**
 * When a student is told that their subscription is about to end. Shared by
 * the bell (NotificationCenter), the notification and the e-mail
 * (lib/subscription-reminders.ts), so that the three always agree.
 */

const DAY_MS = 86_400_000;

/** Days before the end: one reminder each. Same steps in supabase/migrations/20270108_subscription_reminders.sql. */
export const REMINDER_DAYS = [7, 3, 1] as const;
export type ReminderDays = (typeof REMINDER_DAYS)[number];

/** Days left, counted as on the subscription page (rounded up: 20 hours left is 1). Zero once it is over. */
export function daysLeft(endsAt: string, now: Date): number {
  const end = new Date(endsAt).getTime();
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - now.getTime()) / DAY_MS)) : 0;
}

/** The reminder whose day has come, the closest one: null more than 7 days before the end, and once it is over. */
export function reminderDue(endsAt: string, now: Date): ReminderDays | null {
  const left = daysLeft(endsAt, now);
  if (left === 0) return null;
  let due: ReminderDays | null = null;
  for (const days of REMINDER_DAYS) if (left <= days) due = days;
  return due;
}

const ALGIERS = "Africa/Algiers";

/** « 4 janvier 2027 » / “4 January 2027”. */
export function endDateLabel(endsAt: string, language: "fr" | "en"): string {
  return new Date(endsAt).toLocaleDateString(language === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: ALGIERS });
}

/** The same with the time, for the last day. */
export function endMomentLabel(endsAt: string, language: "fr" | "en"): string {
  const date = new Date(endsAt).toLocaleDateString(language === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "long", timeZone: ALGIERS });
  const time = new Date(endsAt).toLocaleTimeString(language === "en" ? "en-GB" : "fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: ALGIERS });
  return language === "en" ? `${date} at ${time}` : `${date} à ${time}`;
}
