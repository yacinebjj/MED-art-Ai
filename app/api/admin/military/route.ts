import { NextResponse, type NextRequest } from "next/server";
import { adminError, adminJson, requireAdmin } from "@/lib/admin/guard";
import { acknowledgement, answer, commandOf } from "@/lib/military/commands";
import { isNotDeployed, productionCommit, reportHeartbeat } from "@/lib/military/report";
import { COMMAND_COOLDOWN_MS, PRESIDENT, PRESIDENT_CODE, type Dispatch, type MilitaryExchange, type MilitaryOverview, type MilitaryResponse } from "@/lib/military/units";
import { dailyGenerationCeiling } from "@/lib/platform-spend-guard";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * « AI military chat » (/admin?tab=military): the dispatches, the state of the
 * posts, the President's decisions. Admin only (requireAdmin: 401 / 403); the
 * tables themselves are closed to every browser (RLS, service_role only).
 * Nothing here acts on the product: a status, a dated note and the answer of a
 * unit, no more. Answers are plain code over the same figures (no AI); their
 * fingerprint never touches the one of the 08:00 salute (daily_salute:<date>).
 */
const TABLE = "ai_military_dispatches";
/** Everything but affected_keys: the one-way hashes that count students never leave the database. */
const COLUMNS =
  "id, message_type, unit_role, unit_code, corps, severity, status, route, error_code, title, body_en, sanitized_context, occurrence_count, affected_users_count, recurrence_count, commit_sha, first_seen_at, last_seen_at, acknowledged_at, resolved_at";
const FEED_LIMIT = 200;
const MAX_ORDER_CHARS = 2_000;
const STATUS_AFTER = new Map<unknown, Dispatch["status"]>([
  ["acknowledge", "acknowledged"],
  ["resolve", "resolved"],
  ["reopen", "new"],
]);
const NOT_DEPLOYED = "The registry does not exist yet: run supabase/migrations/20261224_ai_military_chat.sql in the Supabase SQL editor.";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;
  const db = getSupabaseAdmin();
  try {
    // The counter on the navigation entry.
    if (request.nextUrl.searchParams.get("summary") === "1") {
      const { data, error } = await db.from(TABLE).select("severity").eq("message_type", "incident").neq("status", "resolved").limit(FEED_LIMIT);
      if (error && !isNotDeployed(error)) throw error;
      const open = (data ?? []) as Pick<Dispatch, "severity">[];
      return adminJson({ success: true, critical: open.filter((d) => d.severity === "critical").length, warning: open.filter((d) => d.severity === "warning").length });
    }

    const ceiling = dailyGenerationCeiling();
    const situation = { success: true as const, commit: productionCommit(), ceiling };
    const [overview, recent, open] = await Promise.all([
      db.rpc("ai_military_overview"),
      db.from(TABLE).select(COLUMNS).order("last_seen_at", { ascending: false }).limit(FEED_LIMIT),
      // An open incident or order is always listed, however old.
      db.from(TABLE).select(COLUMNS).in("message_type", ["incident", "commander_note"]).neq("status", "resolved").order("last_seen_at", { ascending: false }).limit(FEED_LIMIT),
    ]);
    const error = overview.error ?? recent.error ?? open.error;
    if (error) {
      if (!isNotDeployed(error)) throw error;
      return adminJson({ ...situation, deployed: false, overview: null, dispatches: [] } satisfies MilitaryResponse);
    }
    reportHeartbeat(ceiling);
    const byId = new Map<number, Dispatch>();
    for (const row of [...(recent.data ?? []), ...(open.data ?? [])] as unknown as Dispatch[]) byId.set(row.id, row);
    return adminJson({ ...situation, deployed: true, overview: overview.data as MilitaryOverview, dispatches: Array.from(byId.values()) } satisfies MilitaryResponse);
  } catch (error) {
    return adminError("military", error);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;
  const body = (await request.json().catch(() => null)) as { action?: unknown; ids?: unknown; text?: unknown; nonce?: unknown } | null;
  const db = getSupabaseAdmin();
  try {
    if (body?.action === "note") {
      const text =
        typeof body.text === "string"
          ? body.text
              .replace(/\r\n?/g, "\n")
              .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
              .trim()
          : "";
      if (!text) return adminJson({ success: false, error: "The order is empty." }, 400);
      if (text.length > MAX_ORDER_CHARS) return adminJson({ success: false, error: `The order is too long (${MAX_ORDER_CHARS} characters at most).` }, 400);
      // One order per press of the button, even sent twice.
      if (typeof body.nonce !== "string" || !/^[\w-]{8,64}$/.test(body.nonce)) return adminJson({ success: false, error: "Invalid request." }, 400);
      return await exchange(text, body.nonce);
    }

    const status = STATUS_AFTER.get(body?.action);
    const ids = Array.isArray(body?.ids) ? body.ids.filter((id): id is number => Number.isSafeInteger(id) && Number(id) > 0) : [];
    if (!status || ids.length === 0 || ids.length > FEED_LIMIT) return adminJson({ success: false, error: "Invalid request." }, 400);
    const { data, error } = await db.from(TABLE).update({ status }).in("id", ids).select("id");
    if (error) throw error;
    return adminJson({ success: true, updated: data?.length ?? 0 });
  } catch (error) {
    return isNotDeployed(error) ? adminJson({ success: false, error: NOT_DEPLOYED }, 503) : adminError("military", error);
  }
}

/** Records the President's message and the answer of the unit in one write: both, or neither. */
async function exchange(text: string, nonce: string) {
  const db = getSupabaseAdmin();
  const command = commandOf(text);
  const message = `${command ? "command" : "commander_note"}:${nonce}`;
  const fingerprints = [message, `reply:${message}`];
  let at = new Date().toISOString();
  let reply = acknowledgement(at);

  if (command) {
    const [overview, previous, open] = await Promise.all([
      db.rpc("ai_military_overview"),
      db.from(TABLE).select("fingerprint, first_seen_at").like("fingerprint", "command:%").order("first_seen_at", { ascending: false }).limit(1),
      db.from(TABLE).select(COLUMNS).eq("message_type", "incident").neq("status", "resolved").order("severity").order("last_seen_at", { ascending: false }).limit(FEED_LIMIT),
    ]);
    const error = overview.error ?? previous.error ?? open.error;
    if (error) throw error;
    const situation = overview.data as MilitaryOverview;
    at = situation.generated_at;
    // Both times come from the database clock. The same press sent again is not a second command.
    const last = previous.data?.[0] as { fingerprint: string; first_seen_at: string } | undefined;
    if (last && last.fingerprint !== message && Date.parse(at) - Date.parse(last.first_seen_at) < COMMAND_COOLDOWN_MS) {
      return adminJson({ success: false, error: `Stand by, Sir: one command every ${COMMAND_COOLDOWN_MS / 1000} seconds.` }, 429);
    }
    reply = answer(command, {
      overview: situation,
      open: (open.data ?? []) as unknown as Dispatch[],
      ceiling: dailyGenerationCeiling(),
      commit: productionCommit() ?? situation.production.commit_sha,
    });
  }

  // An order stays open until the President resolves it; a command and an answer leave nothing to decide.
  const closed = { status: "resolved", resolved_at: at };
  const common = { message_type: "commander_note", severity: "info", sanitized_context: command ? { command } : {}, commit_sha: productionCommit(), first_seen_at: at, last_seen_at: at };
  const rows = [
    {
      ...common,
      ...(command ? closed : { status: "new", resolved_at: null }),
      fingerprint: fingerprints[0],
      unit_role: "command",
      unit_code: PRESIDENT_CODE,
      corps: "HIGH COMMAND",
      title: `${command ? "Command" : "Order"} of ${PRESIDENT}`,
      body_en: text,
    },
    { ...common, ...closed, fingerprint: fingerprints[1], ...reply },
  ];
  const written = await db.from(TABLE).upsert(rows, { onConflict: "fingerprint", ignoreDuplicates: true }).select(COLUMNS);
  if (written.error) throw written.error;
  let dispatches = written.data as unknown as Dispatch[];
  if (dispatches.length < rows.length) {
    // Already recorded by an earlier attempt of the same press.
    const recorded = await db.from(TABLE).select(COLUMNS).in("fingerprint", fingerprints).order("id");
    if (recorded.error) throw recorded.error;
    dispatches = recorded.data as unknown as Dispatch[];
  }
  return adminJson({ success: true, dispatches } satisfies MilitaryExchange);
}
