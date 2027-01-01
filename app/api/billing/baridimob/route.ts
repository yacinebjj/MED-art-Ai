import { NextRequest, NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { clientIp, displayNameOf } from "@/lib/activation-codes-server";
import { BARIDIMOB_MAX_BYTES, isBaridiPlanId, normalizeReference, type BaridiConfigResponse, type BaridiPlanId } from "@/lib/baridimob";
import { baridiAccount, latestSubmission, submitReceipt } from "@/lib/baridimob-server";
import { errorCode, reportIncident } from "@/lib/military/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * « Payer par BaridiMob » for the signed-in student (identity from the
 * session, never from the body).
 *  GET  → is it offered, the official account to pay (BARIDIMOB_RIP) and
 *         the student's latest receipt.
 *  POST → multipart { plan, firstName, lastName, receipt, reference?, recompressed?, replace? }:
 *         stores the receipt in the private bucket, runs the zero-token
 *         check and queues it for the admin (lib/baridimob-server.ts).
 * Hidden (available: false) until the SQL migration has run: the card and
 * activation-code flows never depend on it.
 */

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" } as const;
const PER_STUDENT = { limit: 6, windowMs: 10 * 60 * 1000 };
/** Far wider than one student's: a mobile operator puts a whole town behind one address. */
const PER_ADDRESS = { limit: 200, windowMs: 10 * 60 * 1000 };
/** Multipart overhead on top of the file itself. */
const MAX_BODY_BYTES = BARIDIMOB_MAX_BYTES + 256 * 1024;

const STATUS: Record<string, number> = {
  origin: 403,
  file: 400,
  plan: 400,
  name: 400,
  size: 413,
  format: 415,
  dimensions: 422,
  pending: 409,
  processing: 409,
  locked: 429,
  unavailable: 503,
  missing: 503,
  storage: 502,
  server: 500,
};

function reply(body: Record<string, unknown>, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

function refuse(reason: string, headers?: Record<string, string>) {
  return reply({ success: false, reason }, STATUS[reason] ?? 500, headers);
}

/** A cross-site page can never post a receipt for a signed-in student (cookies are SameSite=Lax too). */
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

/** Names as typed: no control characters, single spaces, 80 characters at most. */
function cleanName(value: FormDataEntryValue | null): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/** « Amina Benali » → Prénom « Amina », Nom « Benali » (the student corrects it if needed). */
function splitName(full: string | null): { firstName: string; lastName: string } | null {
  if (!full) return null;
  const parts = full.trim().split(/\s+/);
  if (!parts[0]) return null;
  return { firstName: parts[0].slice(0, 80), lastName: parts.slice(1).join(" ").slice(0, 80) };
}

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return reply({ success: false, available: false }, 401);
  if (!isSupabaseConfigured()) return reply({ success: true, available: false } satisfies BaridiConfigResponse);
  try {
    const { view, missing } = await latestSubmission(user.id);
    if (missing) return reply({ success: true, available: false } satisfies BaridiConfigResponse);
    return reply({ success: true, available: true, account: baridiAccount(), latest: view, prefill: splitName(displayNameOf(user)) } satisfies BaridiConfigResponse);
  } catch (error) {
    console.error("[billing/baridimob] GET:", error instanceof Error ? error.message : error);
    return reply({ success: false, available: false }, 500);
  }
}

/**
 * « 💰 MedArt AI Admin — Nouveau paiement » on the admins' phones
 * (lib/push/admin-alerts.ts), once the receipt is saved. Background only and
 * loaded on demand: a missing push setup, a failed import or a dead
 * subscription is logged and never reaches the student's answer.
 */
function alertAdmins(alert: { firstName: string; lastName: string; plan: BaridiPlanId; submissionId: string }): void {
  try {
    const task = import("@/lib/push/admin-alerts")
      .then(({ dispatchAdminPaymentAlert }) => dispatchAdminPaymentAlert(alert))
      .catch((error) => console.warn("[billing/baridimob] alerte admin non envoyée:", error instanceof Error ? error.message : error));
    try {
      waitUntil(task);
    } catch {
      /* outside Vercel the promise simply runs on */
    }
  } catch {
    /* the alert never touches the student's answer */
  }
}

/** « AI military chat » (/admin): a student who has paid cannot hand in the proof. */
const RECEIPT_LOST = "BaridiMob receipt could not be handed in";
const RECEIPT_LOST_PHONE = "Un étudiant n'a pas pu envoyer son reçu BaridiMob : le serveur ne l'a pas enregistré.";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return refuse("origin");
  const user = await getAuthenticatedUser();
  if (!user) return reply({ success: false, reason: "auth" }, 401);
  if (!isSupabaseConfigured()) return refuse("unavailable");

  const ip = clientIp(request.headers);
  const limited = [await sharedRateLimit(`baridimob-submit:${user.id}`, PER_STUDENT), ...(ip ? [await sharedRateLimit(`baridimob-submit-ip:${ip}`, PER_ADDRESS)] : [])].find((result) => !result.allowed);
  if (limited) return refuse("locked", { "Retry-After": String(retryAfterSeconds(limited)) });

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return refuse("size");
  const form = await request.formData().catch(() => null);
  if (!form) return refuse("file");

  const receipt = form.get("receipt");
  if (!(receipt instanceof Blob) || receipt.size === 0) return refuse("file");
  if (receipt.size > BARIDIMOB_MAX_BYTES) return refuse("size");
  const plan = form.get("plan");
  if (!isBaridiPlanId(plan)) return refuse("plan");
  const firstName = cleanName(form.get("firstName"));
  const lastName = cleanName(form.get("lastName"));
  if (!firstName || !lastName) return refuse("name");
  const referenceField = form.get("reference");

  try {
    const outcome = await submitReceipt({
      userId: user.id,
      email: user.email ?? null,
      firstName,
      lastName,
      plan,
      bytes: new Uint8Array(await receipt.arrayBuffer()),
      reference: typeof referenceField === "string" ? normalizeReference(referenceField.slice(0, 120)) : null,
      recompressed: form.get("recompressed") === "1",
      replace: form.get("replace") === "1",
    });
    if (!outcome.ok) {
      if (outcome.reason === "storage" || outcome.reason === "missing" || outcome.reason === "server") {
        reportIncident("OFC-PAYMASTER", { severity: "critical", route: "/api/billing/baridimob", title: RECEIPT_LOST, code: `RECEIPT_${outcome.reason.toUpperCase()}`, userId: user.id, each: user.id, phone: RECEIPT_LOST_PHONE });
      }
      return refuse(outcome.reason);
    }
    alertAdmins({ firstName, lastName, plan, submissionId: outcome.view.id });
    return reply({ success: true, submission: outcome.view });
  } catch (error) {
    console.error("[billing/baridimob] POST:", error instanceof Error ? error.message : error);
    reportIncident("OFC-PAYMASTER", { severity: "critical", route: "/api/billing/baridimob", title: RECEIPT_LOST, code: errorCode(error), userId: user.id, each: user.id, phone: RECEIPT_LOST_PHONE });
    return refuse("server");
  }
}
