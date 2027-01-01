import { NextRequest, NextResponse } from "next/server";
import { runHourlyJobs, takeThisHour } from "@/lib/hourly-jobs";
import { studentErrorMessage } from "@/lib/plain-failure";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * The outside clock of the hourly jobs (lib/hourly-jobs.ts), optional: the
 * students' own visits already start them (app/api/clock). One calling this
 * route covers the hours when nobody is on the site:
 *   - Vercel Cron: add to vercel.json —
 *     { "crons": [{ "path": "/api/push/dispatch", "schedule": "0 * * * *" }] }
 *     (Vercel automatically sends `Authorization: Bearer $CRON_SECRET` when
 *     CRON_SECRET is set as an env var — check your plan's minimum cron
 *     interval before assuming hourly is available.)
 *   - Any other host: an external cron/uptime service (GitHub Actions
 *     scheduled workflow, cron-job.org, etc.) hitting this URL once an hour
 *     with that same header.
 * See app/api/push/dispatch-self for the reminder a student's own open tab
 * asks for itself.
 */
/** Vercel Cron calls with GET (and the same Bearer CRON_SECRET header). */
export async function GET(request: NextRequest) {
  return POST(request);
}

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ success: false, error: "CRON_SECRET n'est pas configurée sur le serveur." }, { status: 500 });
  }

  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ success: false, error: "Non autorisé." }, { status: 401 });
  }

  try {
    // Already done within the hour, by a visit or an earlier call.
    if (!(await takeThisHour())) return NextResponse.json({ success: true, alreadyDone: true, usersNotified: 0, devicesNotified: 0 });
    const appUrl = (process.env.APP_URL || request.nextUrl.origin).replace(/\/+$/, "");
    return NextResponse.json({ success: true, ...(await runHourlyJobs(appUrl)) });
  } catch (error) {
    console.error("[push/dispatch] Erreur non gérée:", error);
    return NextResponse.json({ success: false, error: studentErrorMessage(error) }, { status: 500 });
  }
}
