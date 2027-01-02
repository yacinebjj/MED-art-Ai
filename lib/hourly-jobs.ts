import { expireOverduePools } from "@/lib/billing-pools";
import { giveBackUnfinishedExplications } from "@/lib/explication-reservation";
import { dispatchFlashcardPushToAllUsers } from "@/lib/push/dispatch";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { askForRefundDetails } from "@/lib/refund-details-server";
import { giveBackUnfinishedRuns } from "@/lib/run-reservation";
import { sendSubscriptionReminders } from "@/lib/subscription-reminders";

/**
 * What must happen on time without anyone asking for it: groups past their
 * deadline, lessons, exams and summaries never finished whose unit goes back,
 * refunds waiting for an account number, subscriptions about to end, flashcard
 * reminders.
 *
 * Two clocks start it, and the first of the hour does the work for everyone:
 *   - the students themselves: an open dashboard rings app/api/clock once an
 *     hour (hooks/useSiteClock.ts). Nothing to set up;
 *   - an outside clock, when there is one: app/api/push/dispatch with
 *     CRON_SECRET. It also covers the hours when nobody is on the site.
 *
 * Each job protects itself against being run twice, so that a doubt about the
 * hour never sends a student the same message again.
 */

/** A little under an hour, so that a clock ringing every hour is never refused. */
const ONCE_AN_HOUR = { limit: 1, windowMs: 55 * 60 * 1000 };

/** True for the one caller who is to run this hour's jobs. */
export async function takeThisHour(): Promise<boolean> {
  return (await sharedRateLimit("hourly-jobs", ONCE_AN_HOUR)).allowed;
}

/** Nothing rings on a student's phone at night: Algiers time, the same all year (UTC+1). */
export function isQuietHour(now: Date): boolean {
  const hour = (now.getUTCHours() + 1) % 24;
  return hour < 8 || hour >= 22;
}

export interface HourlyReport {
  poolsExpired: number;
  unitsGivenBack: number;
  refundsAsked: number;
  subscriptionsReminded: number;
  usersNotified: number;
  devicesNotified: number;
}

/** The functions that run this may last 60 seconds: nothing new is started past this point. */
const TIME_BUDGET_MS = 45_000;
/** What is left to the flashcards whatever the subscriptions took. */
const KEPT_FOR_FLASHCARDS_MS = 20_000;

/** One job failing never stops the next. */
async function attempt<T>(name: string, otherwise: T, job: () => Promise<T>): Promise<T> {
  try {
    return await job();
  } catch (error) {
    console.error(`[hourly] ${name} failed:`, error instanceof Error ? error.message : error);
    return otherwise;
  }
}

export async function runHourlyJobs(appUrl: string, now = new Date()): Promise<HourlyReport> {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const report: HourlyReport = { poolsExpired: 0, unitsGivenBack: 0, refundsAsked: 0, subscriptionsReminded: 0, usersNotified: 0, devicesNotified: 0 };
  report.poolsExpired = await attempt("groups past their deadline", 0, expireOverduePools);
  report.unitsGivenBack = await attempt("unfinished lessons", 0, () => giveBackUnfinishedExplications(now));
  report.unitsGivenBack += await attempt("unfinished exams and summaries", 0, () => giveBackUnfinishedRuns(now));
  if (isQuietHour(now)) return report;

  const messagesUntil = deadline - KEPT_FOR_FLASHCARDS_MS;
  report.refundsAsked = await attempt("refund details", 0, () => askForRefundDetails({ appUrl, deadline: messagesUntil }));
  report.subscriptionsReminded = await attempt("subscription reminders", 0, () => sendSubscriptionReminders({ appUrl, deadline: messagesUntil }));
  const flashcards = await attempt("flashcard reminders", { usersNotified: 0, devicesNotified: 0 }, () => dispatchFlashcardPushToAllUsers({ until: deadline }));
  return { ...report, ...flashcards };
}
