import { createHash } from "crypto";
import { waitUntil } from "@vercel/functions";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import type { UnitCode } from "@/lib/military/units";

/**
 * How a unit reports a verified failure to « AI military chat ».
 *
 * Called at the very spot where the failure is already decided, and nothing
 * else: never awaited, never throws, never delays or changes a student's
 * request, never calls an AI. The first report of a problem leaves at once;
 * the same problem repeating is counted in memory and sent as one write per
 * pause. If the table does not exist yet (migration 20261224 not run) or the
 * database errors, reporting stands down by itself.
 *
 * What leaves: fixed English sentences, short codes and short facts. Never an
 * error message, a question, a course, an address, a key; a student is only
 * ever a one-way hash, used by the database to count how many are affected.
 */
const FIRST_PAUSE_MS = 5_000;
const MAX_PAUSE_MS = 20_000;
const WRITE_TIMEOUT_MS = 5_000;
const NOT_DEPLOYED_PAUSE_MS = 10 * 60_000;
const ERROR_PAUSE_MS = 60_000;
const HEARTBEAT_EVERY_MS = 10 * 60_000;
/** Different problems followed at the same time by one server instance. */
const MAX_PROBLEMS = 40;
const MAX_FACTS = 6;
/** Different cases counted on one dispatch (its context holds 2000 characters). */
const MAX_VARIANTS = 20;

export interface Incident {
  severity: "critical" | "warning";
  /** Where: the API route, or the server module. */
  route: string;
  /** What, as one fixed English sentence without a full stop. Never built from an error message. */
  title: string;
  /** Short code: errorCode(error), or a fixed one. */
  code: string;
  /** Short facts (tool, stage…). Anything that looks like an address, a key or a sentence is dropped. */
  facts?: Record<string, string | number | boolean | null | undefined>;
  /**
   * Short name of the case behind the problem (tool, language, cause). The
   * facts above only tell the latest occurrence; the dispatch also keeps
   * « seen_<case> », how many times each case came since it was opened.
   */
  variant?: string;
  userId?: string | null;
  /** Daily ceilings: one dispatch per UTC day rather than one until resolved. */
  daily?: boolean;
}

interface Batch {
  occurrences: number;
  students: Set<string>;
  /** Of the latest occurrence. */
  facts: Incident["facts"];
  variants: Map<string, number>;
}

const waiting = new Map<string, Batch>();
let standDownUntil = 0;
let nextHeartbeatAt = 0;

/** The version in production, when the host exposes it (Vercel system variables). */
export function productionCommit(): string | null {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.trim().toLowerCase() ?? "";
  return /^[0-9a-f]{7,40}$/.test(sha) ? sha : null;
}

/** Real production only: a preview deployment or a developer's machine never reports. */
function onDuty(): boolean {
  if (Date.now() < standDownUntil) return false;
  if (process.env.NODE_ENV !== "production") return false;
  if ((process.env.VERCEL_ENV ?? "production") !== "production") return false;
  return isSupabaseConfigured();
}

/** PostgREST / Postgres: the table or the function does not exist (yet). */
export function isNotDeployed(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && ["42P01", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(code);
}

function standDown(error: unknown): void {
  const missing = isNotDeployed(error);
  standDownUntil = Date.now() + (missing ? NOT_DEPLOYED_PAUSE_MS : ERROR_PAUSE_MS);
  console.warn(
    `[military] reporting paused — ${missing ? "registry not deployed (migration 20261224 to run)" : `error ${String((error as { code?: unknown } | null)?.code ?? "unknown")}`}`
  );
}

/** A short code for a failure, from its type only — its message is never read. */
export function errorCode(error: unknown): string {
  if (!error || typeof error !== "object") return "UNCLASSIFIED";
  const { name, status, code, truncated } = error as { name?: unknown; status?: unknown; code?: unknown; truncated?: unknown };
  if (truncated === true) return "REPLY_TRUNCATED";
  if (name === "AbortError" || name === "TimeoutError") return "TIMEOUT";
  if (typeof status === "number" && status >= 100 && status < 600) return `HTTP_${Math.trunc(status)}`;
  if (typeof code === "string" && /^(PGRST\d{3}|[0-9A-Z]{5})$/.test(code)) return `DB_${code}`;
  if (typeof code === "string" && /^[A-Z_]{4,40}$/.test(code)) return code;
  return "UNCLASSIFIED";
}

function safeFacts(facts: Incident["facts"]): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(facts ?? {})) {
    if (Object.keys(out).length >= MAX_FACTS) break;
    if (!/^[a-z_]{2,32}$/.test(key)) continue;
    if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) out[key] = value;
    // Short plain words only: no address (@), nothing that could be a key or an id (long, with digits or capitals).
    else if (typeof value === "string" && /^[\w .:/-]{1,48}$/.test(value) && (/^[a-z_]+$/.test(value) || !/[\w-]{24,}/.test(value))) out[key] = value;
  }
  return out;
}

function hash(text: string, length: number): string {
  return createHash("sha256").update(text).digest("hex").slice(0, length);
}

function background(work: Promise<void>): void {
  try {
    waitUntil(work);
  } catch {
    /* outside Vercel the promise simply runs on */
  }
}

/**
 * The cases of a problem and how many times each came. A report replaces the
 * whole context of its dispatch: what is already counted there is read first,
 * then added to. A resolved dispatch starts again from zero, like its own
 * counters. Unreadable: the report leaves anyway, with the new cases only.
 */
async function seen(fingerprint: string, variants: Map<string, number>): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  if (variants.size === 0) return counts;
  const { data } = await getSupabaseAdmin()
    .from("ai_military_dispatches")
    .select("status, sanitized_context")
    .eq("fingerprint", fingerprint)
    .abortSignal(AbortSignal.timeout(WRITE_TIMEOUT_MS))
    .maybeSingle<{ status: string; sanitized_context: Record<string, unknown> }>();
  if (data && data.status !== "resolved") {
    for (const [key, value] of Object.entries(data.sanitized_context)) if (key.startsWith("seen_") && typeof value === "number") counts[key] = value;
  }
  variants.forEach((times, variant) => {
    const key = `seen_${variant}`;
    if (key in counts || Object.keys(counts).length < MAX_VARIANTS) counts[key] = (counts[key] ?? 0) + times;
  });
  return counts;
}

/** First report at once; then one write per pause while the same problem keeps coming; then silence. */
async function send(fingerprint: string, unit: UnitCode, incident: Incident): Promise<void> {
  try {
    for (let pause = FIRST_PAUSE_MS; ; pause = Math.min(pause * 2, MAX_PAUSE_MS)) {
      const batch = waiting.get(fingerprint);
      if (!batch || batch.occurrences === 0) return;
      waiting.set(fingerprint, { occurrences: 0, students: new Set(), facts: batch.facts, variants: new Map() });
      const { error } = await getSupabaseAdmin()
        .rpc("ai_military_report", {
          p_fingerprint: fingerprint,
          p_unit_code: unit,
          p_severity: incident.severity,
          p_route: incident.route,
          p_error_code: incident.code,
          p_title: incident.title,
          p_context: { ...safeFacts(batch.facts), ...(await seen(fingerprint, batch.variants)) },
          p_commit_sha: productionCommit(),
          p_occurrences: batch.occurrences,
          p_affected_keys: Array.from(batch.students),
        })
        .abortSignal(AbortSignal.timeout(WRITE_TIMEOUT_MS));
      if (error) return standDown(error);
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  } catch (error) {
    standDown(error);
  } finally {
    waiting.delete(fingerprint);
  }
}

export function reportIncident(unit: UnitCode, incident: Incident): void {
  try {
    if (!onDuty()) return;
    const day = incident.daily ? new Date().toISOString().slice(0, 10) : "";
    const fingerprint = `incident:${hash([unit, incident.route, incident.code, incident.title, day].join("|"), 40)}`;
    const student = incident.userId ? hash(`${fingerprint}:${incident.userId}`, 16) : null;
    const batch = waiting.get(fingerprint);
    if (batch) {
      batch.occurrences += 1;
      if (student) batch.students.add(student);
      batch.facts = incident.facts;
      if (incident.variant) batch.variants.set(incident.variant, (batch.variants.get(incident.variant) ?? 0) + 1);
      return;
    }
    if (waiting.size >= MAX_PROBLEMS) return;
    waiting.set(fingerprint, { occurrences: 1, students: new Set(student ? [student] : []), facts: incident.facts, variants: new Map(incident.variant ? [[incident.variant, 1]] : []) });
    background(send(fingerprint, unit, incident));
  } catch {
    // A report never reaches the student's request.
  }
}

/**
 * Headquarters heartbeat: which version is in production and with which daily
 * ceiling. The 08:00 salute is written inside the database, which cannot know
 * either. At most one tiny write per 10 minutes and per server instance.
 */
export function reportHeartbeat(dailyCeiling: number): void {
  try {
    if (Date.now() < nextHeartbeatAt || !onDuty()) return;
    nextHeartbeatAt = Date.now() + HEARTBEAT_EVERY_MS;
    background(
      Promise.resolve(
        getSupabaseAdmin()
          .rpc("ai_military_heartbeat", { p_commit_sha: productionCommit(), p_ceiling: Math.trunc(dailyCeiling) })
          .abortSignal(AbortSignal.timeout(WRITE_TIMEOUT_MS))
      ).then(({ error }) => {
        if (error) standDown(error);
      }, standDown)
    );
  } catch {
    // Same rule: never reaches the student's request.
  }
}
