/**
 * The unit reserved for a module exam or a module summary, and its single
 * outcome: the student receives what was generated, or the unit goes back.
 * Never both, never neither, whichever servers answer and however often the
 * browser asks.
 *
 * Each run (plan, batches, assemble) is one row of `ai_generation_ledger`, a
 * table only the server can read or write, named after the run's token. Its
 * state leaves "open" through one conditional update, which a single request
 * can win. A run whose browser never came back is settled by the hourly jobs.
 *
 * Where that table does not exist (20261008_ai_generation_ledger.sql not run),
 * or has never heard of the run, each server decides from its own memory.
 * lib/explication-reservation.ts is the same thing for a lesson.
 */

import { createHash } from "crypto";
import { refundRegeneration } from "@/lib/exam-generation";
import { refundExam, refundSynthesis } from "@/lib/subscription";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const TABLE = "ai_generation_ledger";
/** Its own bucket: never mixed with stored AI outputs, whose keys are hashes of their content. */
const NAMESPACE = "module-run";
/** A settled run is remembered far longer than its token can be used (30 minutes); the ledger then sweeps it. */
const LIFETIME_MS = 24 * 60 * 60_000;
/** Past this nothing of a run can still be going on: its token lives 30 minutes, its longest request 5. */
const UNFINISHED_AFTER_MS = 60 * 60_000;
/** Settled by one visit of the hourly clock; the next one goes on. */
const SETTLED_AT_ONCE = 100;

export interface ModuleRun {
  kind: "exam" | "summary";
  token: string;
  userId: string;
  /** A regenerated exam also used one of the student's regenerations. */
  isVariation?: boolean;
}

/** "delivering" and "refunding": settled, and on the way to "delivered" or "refunded". */
export type RunState = "open" | "delivering" | "delivered" | "refunding" | "refunded";
type Settled = Exclude<RunState, "open">;

/** The unit went back to the student, or is on its way. */
export const isGivenBack = (state: string): boolean => state === "refunding" || state === "refunded";

interface SavedRun {
  state: RunState;
  kind: ModuleRun["kind"];
  user: string;
  variation: boolean;
  exam?: string;
}

/** The id an exam is stored under, drawn from its run: a run cannot store two, and asking for it again finds it. */
export function examIdOf(token: string): string {
  const hex = createHash("sha256").update(`exam:${token}`).digest("hex");
  // Laid out as the ids the database draws itself.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${"89ab"[parseInt(hex[16], 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const keyOf = (run: ModuleRun) => createHash("sha256").update(`run:${run.token}`).digest("hex");

const saved = (run: ModuleRun, state: RunState): SavedRun => ({
  state,
  kind: run.kind,
  user: run.userId,
  variation: run.isVariation === true,
  ...(run.kind === "exam" && { exam: examIdOf(run.token) }),
});

const isMissingTable = (error: { code?: string }) => error.code === "42P01" || error.code === "PGRST205";

function unreachable(where: string, error: { message?: string }): "unreachable" {
  console.error(`[run-reservation:${where}]`, error.message);
  return "unreachable";
}

/** What this server alone knows: the runs the table has no row for. */
const remembered = new Map<string, { state: Settled; at: number }>();

function settleHere(token: string, to: Settled): "won" | Settled {
  const now = Date.now();
  remembered.forEach(({ at }, other) => {
    if (now - at > UNFINISHED_AFTER_MS) remembered.delete(other);
  });
  const known = remembered.get(token);
  if (known) return known.state;
  remembered.set(token, { state: to, at: now });
  return "won";
}

/** True when the row was in one of these states: it then is in the new one, and nobody else's update can say the same. */
async function move(key: string, from: RunState[], to: SavedRun): Promise<boolean | "unreachable"> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .update({ value: to, updated_at: new Date().toISOString() })
    .eq("key", key)
    .in("value->>state", from)
    .select("key");
  if (error) return isMissingTable(error) ? false : unreachable("move", error);
  return (data ?? []).length > 0;
}

async function rowState(key: string): Promise<RunState | "none" | "unreachable"> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("state:value->>state").eq("key", key).maybeSingle<{ state: RunState }>();
  if (error) return isMissingTable(error) ? "none" : unreachable("read", error);
  return data?.state ?? "none";
}

/** Records the unit just reserved. Best effort: without its row, a run is still settled once by each server. */
export async function openRun(run: ModuleRun): Promise<void> {
  const row = { key: keyOf(run), namespace: NAMESPACE, status: "ready", value: saved(run, "open"), expires_at: new Date(Date.now() + LIFETIME_MS).toISOString() };
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { error } = await getSupabaseAdmin().from(TABLE).insert(row);
    // 23505: the first attempt was stored, only its answer was lost.
    if (!error || error.code === "23505" || isMissingTable(error)) return;
    unreachable("open", error);
  }
}

/** Where a run stands. "unreachable": the database cannot say. */
export async function runState(run: ModuleRun): Promise<RunState | "unreachable"> {
  const state = await rowState(keyOf(run));
  return state === "none" ? (remembered.get(run.token)?.state ?? "open") : state;
}

/** Settles an open run: "won" for one request only, otherwise how it already stands. */
export async function settleRun(run: ModuleRun, to: Settled): Promise<"won" | Settled | "unreachable"> {
  const key = keyOf(run);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const moved = await move(key, ["open"], saved(run, to));
    if (moved === "unreachable") return moved;
    if (moved) return "won";
    const state = await rowState(key);
    if (state === "none") return settleHere(run.token, to);
    if (state !== "open") return state;
    // Opened again in between, by a request whose exam could not be stored.
  }
  return "unreachable";
}

/** The end of what settleRun began; "open": nothing could be delivered, and the run can be assembled again or given back. */
export async function concludeRun(run: ModuleRun, to: "delivered" | "refunded" | "open"): Promise<void> {
  const here = remembered.get(run.token);
  if (here) {
    if (to === "open") remembered.delete(run.token);
    else here.state = to;
    return;
  }
  const conclude = () => move(keyOf(run), ["delivering", "refunding"], saved(run, to));
  if ((await conclude()) === "unreachable") await conclude();
}

async function giveBack({ kind, user, variation }: SavedRun): Promise<void> {
  if (kind === "summary") return refundSynthesis(user);
  await refundExam(user);
  if (variation) await refundRegeneration(getSupabaseAdmin(), user);
}

/** Gives the reserved unit back, unless the run is settled already. */
export async function refundRun(run: ModuleRun): Promise<"won" | Settled | "unreachable"> {
  const turn = await settleRun(run, "refunding");
  if (turn !== "won") return turn;
  await giveBack(saved(run, "refunding"));
  await concludeRun(run, "refunded");
  return "won";
}

/**
 * Settles the runs whose browser never came back: page closed, or no network
 * left to say so. An exam that was stored is the student's; otherwise the
 * unit goes back. Called by the hourly jobs.
 *
 * @returns How many units were given back.
 */
export async function giveBackUnfinishedRuns(now = new Date()): Promise<number> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from(TABLE)
    .select("key, value")
    .eq("namespace", NAMESPACE)
    .in("value->>state", ["open", "delivering", "refunding"])
    .lt("created_at", new Date(now.getTime() - UNFINISHED_AFTER_MS).toISOString())
    .limit(SETTLED_AT_ONCE)
    .returns<{ key: string; value: SavedRun }[]>();
  if (error) {
    if (!isMissingTable(error)) unreachable("unfinished", error);
    return 0;
  }
  let givenBack = 0;
  for (const { key, value } of data ?? []) {
    if (value.exam) {
      const exam = await admin.from("module_generated_exams").select("id").eq("id", value.exam).eq("user_id", value.user).maybeSingle();
      if (exam.error) {
        unreachable("exam", exam.error);
        continue;
      }
      if (exam.data) {
        await move(key, [value.state], { ...value, state: "delivered" });
        continue;
      }
    }
    if ((await move(key, [value.state], { ...value, state: "refunding" })) !== true) continue;
    await giveBack(value);
    await move(key, ["refunding"], { ...value, state: "refunded" });
    givenBack++;
  }
  return givenBack;
}
