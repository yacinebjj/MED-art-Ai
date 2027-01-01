/**
 * The unit reserved for an Explication run, and its single settlement.
 *
 * explication-start reserves ONE generation unit; explication-abandon may give
 * it back. The only link between the two used to be the course's own
 * `explication_reservation_pending` flag, which is not proof enough.
 *
 * Each reservation is now also one row of `ai_generation_ledger`, a table only
 * the server can read or write (RLS on, no policy). Settling a reservation —
 * finalize (unit used) or abandon (unit given back) — DELETES its row, and a
 * delete returns a given row to one caller only: one reservation, one
 * settlement, however many requests race for it.
 *
 * The flag is still kept up to date, and still decides alone where that table
 * does not exist ("missing": 20261008_ai_generation_ledger.sql not run). The
 * other half of the fix makes `studio_courses` read-only for browsers:
 * supabase/migrations/20261223_studio_courses_client_read_only.sql.
 */

import { randomBytes } from "crypto";
import { refundGeneration } from "@/lib/subscription";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const TABLE = "ai_generation_ledger";
/** Its own bucket: never mixed with stored AI outputs, whose keys are hashes of their content. */
const NAMESPACE = "explication-run";
/** Far beyond a run (45 minutes at most in the browser). An abandoned row expires, and the ledger sweeps it. */
const LIFETIME_MS = 24 * 60 * 60_000;
/** Past this a run that was neither finished nor abandoned never will be: page closed, or no network left to say so. */
const UNFINISHED_AFTER_MS = 3 * 60 * 60_000;
/** Settled by one visit of the hourly clock; the next one goes on. */
const SETTLED_AT_ONCE = 100;

/** "missing": the table does not exist. "error": the database could not answer. */
type Unverifiable = "missing" | "error";

function unverifiable(where: string, error: { code?: string; message?: string }): Unverifiable {
  if (error.code === "42P01" || error.code === "PGRST205") return "missing";
  console.error(`[explication-reservation:${where}]`, error.message);
  return "error";
}

function runId(userId: string, courseId: number): string {
  return `${userId}:${courseId}`;
}

/** Records the unit just reserved for this course. Best effort: without its row a run still works, only its refund is lost. */
export async function openExplicationReservation(userId: string, courseId: number): Promise<void> {
  const row = {
    key: randomBytes(32).toString("hex"),
    namespace: NAMESPACE,
    status: "ready",
    value: { run: runId(userId, courseId) },
    expires_at: new Date(Date.now() + LIFETIME_MS).toISOString(),
  };
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { error } = await getSupabaseAdmin().from(TABLE).insert(row);
    // 23505: the first attempt was stored, only its answer was lost.
    if (!error || error.code === "23505" || unverifiable("open", error) === "missing") return;
  }
}

export type ExplicationReservation = { state: "open"; key: string; calls: number } | { state: "none" | Unverifiable };

/** This student's outstanding reservation for this course (the least used one, if two tabs each opened one). */
export async function findExplicationReservation(userId: string, courseId: number): Promise<ExplicationReservation> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("key, hits")
    .eq("namespace", NAMESPACE)
    .eq("value->>run", runId(userId, courseId))
    .gt("expires_at", new Date().toISOString())
    .order("hits", { ascending: true })
    .limit(1)
    .maybeSingle<{ key: string; hits: number }>();
  if (error) return { state: unverifiable("find", error) };
  return data ? { state: "open", key: data.key, calls: data.hits } : { state: "none" };
}

/** Counts one part request against its reservation. */
export async function countReservationCall(key: string): Promise<void> {
  const { error } = await getSupabaseAdmin().rpc("ai_ledger_record_hit", { p_key: key });
  if (error) console.error("[explication-reservation:count]", error.message);
}

/** Settles ONE reservation of this student for this course. "taken" is returned once per reservation, never twice. */
export async function takeExplicationReservation(userId: string, courseId: number): Promise<"taken" | "none" | Unverifiable> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const reservation = await findExplicationReservation(userId, courseId);
    if (reservation.state !== "open") return reservation.state;
    const { data, error } = await getSupabaseAdmin().from(TABLE).delete().eq("key", reservation.key).select("key");
    if (error) return unverifiable("take", error);
    if ((data ?? []).length > 0) return "taken";
    // Settled by another request in between: look for another one.
  }
  return "none";
}

/**
 * Gives back the units of the runs whose browser never came back to end them,
 * exactly as explication-abandon would have: the row is deleted first, so a
 * unit is given back once whoever else settles it. Called by the hourly jobs.
 *
 * @returns How many units were given back.
 */
export async function giveBackUnfinishedExplications(now = new Date()): Promise<number> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from(TABLE)
    .select("key, run:value->>run")
    .eq("namespace", NAMESPACE)
    .gt("expires_at", now.toISOString())
    .lt("created_at", new Date(now.getTime() - UNFINISHED_AFTER_MS).toISOString())
    .limit(SETTLED_AT_ONCE)
    .returns<{ key: string; run: string | null }[]>();
  if (error) {
    unverifiable("unfinished", error);
    return 0;
  }
  let givenBack = 0;
  for (const { key, run } of data ?? []) {
    const [userId, courseId] = (run ?? "").split(":");
    if (!userId || !courseId) continue;
    const { data: settled, error: failure } = await admin.from(TABLE).delete().eq("key", key).select("key");
    if (failure) unverifiable("settle", failure);
    if (failure || (settled ?? []).length === 0) continue;
    await admin.from("studio_courses").update({ explication_reservation_pending: false }).eq("id", Number(courseId)).eq("user_id", userId).eq("explication_reservation_pending", true);
    await refundGeneration(userId);
    givenBack++;
  }
  return givenBack;
}
