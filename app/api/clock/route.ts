import { NextRequest, NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { runHourlyJobs, takeThisHour } from "@/lib/hourly-jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The jobs run after the answer (waitUntil), within this.
export const maxDuration = 60;

/**
 * POST: « one hour has passed », said by an open dashboard
 * (hooks/useSiteClock.ts). The first student of the hour starts the jobs of
 * the whole site (lib/hourly-jobs.ts) and gets an answer at once; the others
 * change nothing. What runs never depends on who rang.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, error: "Tu dois être connecté(e)." }, { status: 401 });
  if (!isSupabaseConfigured() || !(await takeThisHour())) return NextResponse.json({ success: true, started: false });
  const appUrl = (process.env.APP_URL || request.nextUrl.origin).replace(/\/+$/, "");
  waitUntil(
    runHourlyJobs(appUrl).then((report) => console.log("[hourly] done", JSON.stringify(report))),
  );
  return NextResponse.json({ success: true, started: true }, { status: 202 });
}
