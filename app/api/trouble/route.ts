import type { NextRequest } from "next/server";
import { clientIp } from "@/lib/activation-codes-server";
import { reportIncident } from "@/lib/military/report";
import { rateLimit } from "@/lib/rate-limit";
import { getSessionUser } from "@/lib/supabase/session-server";
import { incidentOf } from "@/lib/trouble";

export const runtime = "nodejs";

/** A page says five things at most (lib/trouble-report.ts), and a whole class can share one address. */
const LIMIT = { limit: 30, windowMs: 10 * 60 * 1000 };
const MAX_LENGTH = 1_500;

/**
 * POST /api/trouble — a page that broke, told by the browser by itself. It
 * reads no answer: there is never one. Signed in or not, the sign-in page can
 * break too; a student is only ever counted (lib/military/report.ts).
 */
export async function POST(request: NextRequest) {
  try {
    if (await worthReading(request)) {
      const incident = incidentOf(JSON.parse(await request.text()), request.headers.get("user-agent") ?? "");
      if (incident) reportIncident("SLD-SCREEN", { ...incident, userId: (await getSessionUser())?.id });
    }
  } catch {
    // Not something one of our pages writes.
  }
  return new Response(null, { status: 204 });
}

async function worthReading(request: NextRequest): Promise<boolean> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_LENGTH) return false;
  if ((request.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin") return false;
  return rateLimit(`trouble:${clientIp(request.headers) ?? "unknown"}`, LIMIT).allowed;
}
