import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { retryAfterSeconds } from "@/lib/rate-limit";
import { sharedRateLimit } from "@/lib/rate-limit-shared";
import { ACTIVATION_PLAN_LABELS, codeBody, codeShape, formatActivationCode } from "@/lib/activation-codes";
import { clientIp, displayNameOf, redeemActivationCode } from "@/lib/activation-codes-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST { code } — a student activates the code bought in cash from a
 * partner. Their identity (id, e-mail, name), address and browser come from
 * the session and the request, never from the body; the database does the
 * rest in one transaction (activation_redeem_code: lock, brute-force
 * lock-out, single use, subscription extended, proof recorded).
 */

/** Per student, before the database's own lock-out (8 wrong codes an hour). Per address, far wider: a mobile operator puts a whole town behind one. */
const PER_STUDENT = { limit: 12, windowMs: 10 * 60 * 1000 };
const PER_ADDRESS = { limit: 400, windowMs: 10 * 60 * 1000 };

const STATUS: Record<string, number> = { format: 400, checksum: 400, invalid: 404, used: 409, already_yours: 409, pack: 409, revoked: 410, locked: 429 };

function refuse(reason: string, extra: Record<string, unknown> = {}, headers?: HeadersInit) {
  return NextResponse.json({ success: false, reason, ...extra }, { status: STATUS[reason] ?? 500, headers });
}

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ success: false, reason: "auth" }, { status: 401 });

  const ip = clientIp(request.headers);
  const own = await sharedRateLimit(`activation-redeem:${user.id}`, PER_STUDENT);
  const limited = own.allowed && ip ? await sharedRateLimit(`activation-redeem-ip:${ip}`, PER_ADDRESS) : own;
  if (!limited.allowed) {
    const retryAfter = retryAfterSeconds(limited);
    return refuse("locked", { retryAfterSeconds: retryAfter, network: own.allowed }, { "Retry-After": String(retryAfter) });
  }

  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  const typed = typeof body?.code === "string" ? body.code.slice(0, 64) : "";
  const shape = codeShape(codeBody(typed));
  if (shape !== "valid") return refuse(shape === "checksum" ? "checksum" : "format");
  if (!isSupabaseConfigured()) return NextResponse.json({ success: false, reason: "server" }, { status: 500 });

  try {
    const outcome = await redeemActivationCode({
      code: formatActivationCode(codeBody(typed)),
      userId: user.id,
      email: user.email ?? null,
      name: displayNameOf(user),
      ip,
      userAgent: request.headers.get("user-agent")?.slice(0, 400) ?? null,
    });
    if (outcome.ok && outcome.plan && outcome.periodEnd) {
      return NextResponse.json({
        success: true,
        plan: outcome.plan,
        planLabel: ACTIVATION_PLAN_LABELS[outcome.plan].fr,
        periodEnd: outcome.periodEnd,
        durationMonths: outcome.durationMonths ?? null,
        extended: outcome.extended === true,
        keptPlan: outcome.keptPlan ?? null,
      });
    }
    switch (outcome.reason) {
      case "already_yours":
        return refuse("already_yours", { plan: outcome.plan ?? null, periodEnd: outcome.periodEnd ?? null });
      case "locked": {
        const retryAfter = outcome.retryAfterSeconds ?? 3600;
        return refuse("locked", { retryAfterSeconds: retryAfter, network: outcome.network === true }, { "Retry-After": String(retryAfter) });
      }
      case "invalid":
        return refuse("invalid", { attemptsLeft: outcome.attemptsLeft ?? null });
      case "used":
      case "revoked":
      case "format":
      case "pack":
        return refuse(outcome.reason);
      default:
        return NextResponse.json({ success: false, reason: "server" }, { status: 500 });
    }
  } catch (error) {
    console.error("[activation/redeem] Activation impossible:", error instanceof Error ? error.message : error);
    return NextResponse.json({ success: false, reason: "server" }, { status: 500 });
  }
}
