import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { clientIp } from "@/lib/activation-codes-server";
import { currentDeviceLabel } from "@/lib/devices";
import { logActivity } from "@/lib/activity-log";
import { SUPPORT_IMAGE_MAX_BYTES, readSupportInput, type SupportHistoryResponse, type SupportRefusal, type SupportSendResponse } from "@/lib/support";
import { alertMedicalReport, createTicket, listOwnTickets, pictureProblem, withRequestFacts } from "@/lib/support-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * « Support & Avis » for the signed-in student (identity from the session,
 * never from the body).
 *  GET  → their own messages, with their status and the team's answers.
 *  POST → multipart { payload: JSON (lib/support.ts, readSupportInput), screenshot?: image }:
 *         one opinion or one problem, checked again here and limited per
 *         student by the database (lib/support-server.ts).
 * The words shown to the student are chosen by the form, from `reason`.
 */

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" } as const;
/** First barrier, in memory: a stuck or hostile page does not even reach the database. The real limit is there. */
const PER_STUDENT = { limit: 10, windowMs: 10 * 60 * 1000 };
/** A whole campus can share one address. */
const PER_ADDRESS = { limit: 400, windowMs: 10 * 60 * 1000 };
/** The message, its context and the multipart envelope, on top of the picture. */
const MAX_BODY_BYTES = SUPPORT_IMAGE_MAX_BYTES + 128 * 1024;

const STATUS: Record<SupportRefusal, number> = {
  auth: 401,
  origin: 403,
  invalid: 400,
  type: 400,
  rating: 400,
  category: 400,
  message_short: 400,
  message_long: 400,
  image_format: 415,
  image_size: 413,
  limited: 429,
  missing: 503,
  server: 500,
};

function refuse(reason: SupportRefusal, retryAfter?: number) {
  const body: SupportSendResponse = { success: false, reason, ...(retryAfter ? { retryAfter } : {}) };
  return NextResponse.json(body, { status: STATUS[reason], headers: { ...NO_STORE, ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}) } });
}

/** A cross-site page can never write in the name of a signed-in student (cookies are SameSite=Lax too). */
function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    return [request.headers.get("host"), request.headers.get("x-forwarded-host"), request.nextUrl.host].includes(host);
  } catch {
    return false;
  }
}

function parsed(value: FormDataEntryValue | null | undefined): unknown {
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return refuse("auth");
  if (!isSupabaseConfigured()) return refuse("missing");
  try {
    const tickets = await listOwnTickets(user.id);
    return NextResponse.json({ success: true, available: tickets !== null, tickets: tickets ?? [] } satisfies SupportHistoryResponse, { headers: NO_STORE });
  } catch (error) {
    console.error("[support] GET:", (error as Error | null)?.message ?? error);
    return refuse("server");
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return refuse("origin");
  const user = await getAuthenticatedUser();
  if (!user) return refuse("auth");
  if (!isSupabaseConfigured()) return refuse("missing");

  const ip = clientIp(request.headers);
  const limited = [await sharedRateLimit(`support:${user.id}`, PER_STUDENT), ...(ip ? [await sharedRateLimit(`support-ip:${ip}`, PER_ADDRESS)] : [])].find((result) => !result.allowed);
  if (limited) return refuse("limited", retryAfterSeconds(limited));

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return refuse("image_size");
  const form = await request.formData().catch(() => null);
  const read = readSupportInput(parsed(form?.get("payload")));
  if (!read.ok) return refuse(read.reason);

  const file = form?.get("screenshot");
  let picture: Uint8Array | null = null;
  if (file instanceof Blob && file.size > 0) {
    if (file.size > SUPPORT_IMAGE_MAX_BYTES) return refuse("image_size");
    picture = new Uint8Array(await file.arrayBuffer());
    const problem = pictureProblem(picture);
    if (problem) return refuse(problem);
  }

  try {
    const context = withRequestFacts(read.input.context, request.headers.get("user-agent"), currentDeviceLabel());
    const outcome = await createTicket(user.id, { ...read.input, context }, picture);
    if (!outcome.ok) return refuse(outcome.reason, outcome.retryAfter);
    if (!outcome.repeated) {
      logActivity(user.id, read.input.type === "issue" ? "support_issue" : "support_feedback");
      if (read.input.category === "medical") alertMedicalReport(outcome.ticket, context.place);
    }
    return NextResponse.json({ success: true, ticket: outcome.ticket, screenshot: outcome.screenshot } satisfies SupportSendResponse, { headers: NO_STORE });
  } catch (error) {
    console.error("[support] POST:", (error as Error | null)?.message ?? error);
    return refuse("server");
  }
}
