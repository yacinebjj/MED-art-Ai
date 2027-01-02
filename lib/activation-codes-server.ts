import { randomInt } from "crypto";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { renewExamRegenerations } from "@/lib/subscription";
import { isPlanId, PLANS, type PlanId } from "@/lib/pricing";
import {
  ACTIVATION_ALPHABET,
  ACTIVATION_PLAN_IDS,
  CODE_BODY_LENGTH,
  checkCharacter,
  emptyCounts,
  formatActivationCode,
  isActivationPlanId,
  perPlan,
  type ActivationBatchView,
  type ActivationCodeStatus,
  type ActivationCodeView,
  type ActivationCounts,
  type ActivationDashboard,
  type ActivationPlanId,
} from "@/lib/activation-codes";

/**
 * Server side of the activation codes (supabase/migrations/20261208_activation_codes.sql).
 * Every write goes through a SECURITY DEFINER function, called with the
 * service role only: the student's identity comes from the session, never
 * from the request.
 */

export class ActivationAdminError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
    this.name = "ActivationAdminError";
  }
}

const MIGRATION_MISSING = "La migration des codes d'activation n'a pas encore été exécutée sur Supabase (supabase/migrations/20261208_activation_codes.sql).";

/** The packs (group prices) need their own migration: until then the plan check of the table refuses them. */
const PACKS_MIGRATION_MISSING = "Les packs de groupe demandent une migration qui n'a pas encore été exécutée sur Supabase (supabase/migrations/20270107_group_codes.sql). Les codes individuels, eux, fonctionnent.";

function isMissingSchema(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "42P01" || code === "42883" || code === "PGRST202" || code === "PGRST205";
}

function adminError(error: unknown): ActivationAdminError {
  console.error("[activation-codes]", error);
  if ((error as { code?: string } | null)?.code === "23514") return new ActivationAdminError(PACKS_MIGRATION_MISSING, 503);
  return isMissingSchema(error) ? new ActivationAdminError(MIGRATION_MISSING, 503) : new ActivationAdminError("Erreur de base de données — réessaie.", 500);
}

/** The client's address as Vercel reports it (its own header first: a client cannot forge it). */
export function clientIp(headers: Headers): string | null {
  const raw = headers.get("x-vercel-forwarded-for") ?? headers.get("x-forwarded-for") ?? headers.get("x-real-ip");
  const first = raw?.split(",")[0]?.trim();
  return first ? first.slice(0, 64) : null;
}

/** The student's name as their account holds it, for the proof of activation. */
export function displayNameOf(user: { user_metadata?: Record<string, unknown> | null }): string | null {
  const meta = user.user_metadata ?? {};
  for (const key of ["full_name", "name"]) {
    const value = meta[key];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 120);
  }
  return null;
}

/** 11 characters from the operating system's CSPRNG, then the check character. */
function randomCodeBody(): string {
  let payload = "";
  for (let i = 0; i < CODE_BODY_LENGTH - 1; i += 1) payload += ACTIVATION_ALPHABET.charAt(randomInt(ACTIVATION_ALPHABET.length));
  return payload + checkCharacter(payload);
}

/** A whole batch in one transaction; drawn again if a code ever collides with an existing one. */
export async function createActivationBatch(input: { name: string; partner: string; counts: Record<ActivationPlanId, number>; admin: string }): Promise<{ batchId: string; total: number }> {
  const supabase = getSupabaseAdmin();
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const seen = new Set<string>();
    const codes: { code: string; plan: ActivationPlanId; seq: number; duration_months: number }[] = [];
    for (const plan of ACTIVATION_PLAN_IDS) {
      for (let seq = 1; seq <= input.counts[plan]; seq += 1) {
        let code = formatActivationCode(randomCodeBody());
        while (seen.has(code)) code = formatActivationCode(randomCodeBody());
        seen.add(code);
        codes.push({ code, plan, seq, duration_months: PLANS[plan].durationMonths });
      }
    }
    const { data, error } = await supabase.rpc("activation_create_batch", { p_name: input.name, p_partner: input.partner, p_admin: input.admin, p_codes: codes });
    if (!error && typeof data === "string") return { batchId: data, total: codes.length };
    lastError = error;
    if ((error as { code?: string } | null)?.code !== "23505") break;
  }
  throw adminError(lastError);
}

/** `pack`: this account already used another ticket of the same group pack. */
export type RedeemReason = "format" | "invalid" | "used" | "revoked" | "locked" | "already_yours" | "pack";

export interface RedeemOutcome {
  ok: boolean;
  reason?: RedeemReason;
  plan?: ActivationPlanId;
  periodEnd?: string;
  durationMonths?: number;
  extended?: boolean;
  retryAfterSeconds?: number;
  attemptsLeft?: number;
  /** The plan the student has now, when it is not the code's: a better one still running was kept. */
  keptPlan?: PlanId;
  /** `locked` because of the internet address (shared by many phones), not of this student. */
  network?: boolean;
}

const REDEEM_REASONS: readonly RedeemReason[] = ["format", "invalid", "used", "revoked", "locked", "already_yours", "pack"];

/** One activation, atomically (activation_redeem_code). Throws on a database error — the transaction then changed nothing. */
export async function redeemActivationCode(input: { code: string; userId: string; email: string | null; name: string | null; ip: string | null; userAgent: string | null }): Promise<RedeemOutcome> {
  const { data, error } = await getSupabaseAdmin().rpc("activation_redeem_code", {
    p_code: input.code,
    p_user_id: input.userId,
    p_email: input.email,
    p_name: input.name,
    p_ip: input.ip,
    p_user_agent: input.userAgent,
  });
  if (error) throw error;
  const row = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const reason = REDEEM_REASONS.find((value) => value === row.reason);
  // `plan_in_force` in the answer: 20270106 has run, and gave the exam regenerations back itself.
  if (row.ok === true && row.plan_in_force === undefined) await renewExamRegenerations(input.userId);
  return {
    ok: row.ok === true,
    reason,
    plan: isActivationPlanId(row.plan) ? row.plan : undefined,
    periodEnd: typeof row.period_end === "string" ? row.period_end : undefined,
    durationMonths: typeof row.duration_months === "number" ? row.duration_months : undefined,
    extended: row.extended === true,
    retryAfterSeconds: typeof row.retry_after_seconds === "number" ? row.retry_after_seconds : undefined,
    attemptsLeft: typeof row.attempts_left === "number" ? row.attempts_left : undefined,
    keptPlan: typeof row.plan_in_force === "string" && row.plan_in_force !== row.plan && isPlanId(row.plan_in_force) ? row.plan_in_force : undefined,
    network: row.scope === "network",
  };
}

const CODE_COLUMNS =
  "id, batch_id, code, plan, seq, status, created_at, redeemed_at, redeemed_by, redeemed_email, redeemed_name, redeemed_ip, redeemed_user_agent, previous_period_end, new_period_end, revoked_at, revoked_by, revoke_reason";

/** A search typed in the desk, safe inside a PostgREST or=() filter. */
function searchTerm(q: string): string {
  return q.normalize("NFKC").replace(/["\\(),*%:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

function str(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function toCodeView(row: Record<string, unknown>): ActivationCodeView | null {
  if (!isActivationPlanId(row.plan) || typeof row.id !== "string" || typeof row.code !== "string") return null;
  const status = row.status === "redeemed" || row.status === "revoked" ? row.status : "available";
  return {
    id: row.id,
    batchId: String(row.batch_id),
    code: row.code,
    plan: row.plan,
    seq: Number(row.seq) || 0,
    status,
    createdAt: String(row.created_at),
    redeemedAt: str(row.redeemed_at),
    redeemedBy: str(row.redeemed_by),
    redeemedEmail: str(row.redeemed_email),
    redeemedName: str(row.redeemed_name),
    redeemedIp: str(row.redeemed_ip),
    redeemedUserAgent: str(row.redeemed_user_agent),
    previousPeriodEnd: str(row.previous_period_end),
    newPeriodEnd: str(row.new_period_end),
    revokedAt: str(row.revoked_at),
    revokedBy: str(row.revoked_by),
    revokeReason: str(row.revoke_reason),
  };
}

function addTo(counts: ActivationCounts, status: string, n: number): void {
  counts.total += n;
  if (status === "available" || status === "redeemed" || status === "revoked") counts[status] += n;
}

/** Everything the admin desk shows: live counters, every batch with its counts, and the codes matching the filters. */
export async function loadActivationDashboard(filters: { q: string; batchId: string | null; status: ActivationCodeStatus | "all"; limit: number }): Promise<ActivationDashboard> {
  const supabase = getSupabaseAdmin();
  let codesQuery = supabase.from("activation_codes").select(CODE_COLUMNS);
  // Activated codes: the latest activations first. Otherwise batch by batch, by duration, then number.
  codesQuery =
    filters.status === "redeemed"
      ? codesQuery.order("redeemed_at", { ascending: false })
      : codesQuery.order("created_at", { ascending: false }).order("duration_months").order("seq");
  codesQuery = codesQuery.limit(filters.limit + 1);
  if (filters.batchId) codesQuery = codesQuery.eq("batch_id", filters.batchId);
  if (filters.status !== "all") codesQuery = codesQuery.eq("status", filters.status);
  const term = searchTerm(filters.q);
  if (term) {
    const anyOf = ["code", "redeemed_email", "redeemed_name", "redeemed_by"].map((column) => `${column}.ilike."%${term}%"`);
    // A code typed with or without its dashes ("abcd efgh", "MEDABCD…"): its characters in order, dashes optional.
    const compact = term.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (compact.length >= 4 && compact.length <= 15) anyOf.push(`code.imatch."${compact.split("").join("-?")}"`);
    codesQuery = codesQuery.or(anyOf.join(","));
  }
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const [batchesRes, countsRes, codesRes, attemptsRes] = await Promise.all([
    supabase.from("activation_code_batches").select("id, name, partner, created_by, created_at, revoked_at, revoke_reason").order("created_at", { ascending: false }).limit(500),
    supabase.rpc("activation_code_counts"),
    codesQuery,
    supabase.from("activation_code_attempts").select("id", { count: "exact", head: true }).in("outcome", ["invalid", "used", "revoked"]).gte("created_at", since),
  ]);
  for (const res of [batchesRes, countsRes, codesRes]) if (res.error) throw adminError(res.error);

  const stats = emptyCounts();
  const perBatch = new Map<string, { totals: ActivationCounts; byPlan: Record<ActivationPlanId, ActivationCounts> }>();
  for (const row of (countsRes.data ?? []) as { batch_id: string; plan: string; status: string; total: number | string }[]) {
    const n = Number(row.total) || 0;
    addTo(stats, row.status, n);
    let entry = perBatch.get(row.batch_id);
    if (!entry) {
      entry = { totals: emptyCounts(), byPlan: perPlan(emptyCounts) };
      perBatch.set(row.batch_id, entry);
    }
    addTo(entry.totals, row.status, n);
    if (isActivationPlanId(row.plan)) addTo(entry.byPlan[row.plan], row.status, n);
  }

  const batches: ActivationBatchView[] = ((batchesRes.data ?? []) as Record<string, unknown>[]).map((row) => {
    const id = String(row.id);
    const entry = perBatch.get(id);
    return {
      id,
      name: String(row.name ?? ""),
      partner: String(row.partner ?? ""),
      createdBy: String(row.created_by ?? ""),
      createdAt: String(row.created_at ?? ""),
      revokedAt: str(row.revoked_at),
      revokeReason: str(row.revoke_reason),
      totals: entry?.totals ?? emptyCounts(),
      byPlan: entry?.byPlan ?? perPlan(emptyCounts),
    };
  });

  const rows = ((codesRes.data ?? []) as Record<string, unknown>[]).map(toCodeView).filter((view): view is ActivationCodeView => view !== null);
  return {
    stats: { ...stats, failedAttempts24h: attemptsRes.error ? 0 : attemptsRes.count ?? 0 },
    batches,
    codes: rows.slice(0, filters.limit),
    truncated: rows.length > filters.limit,
  };
}

export async function revokeActivationCode(codeId: string, admin: string, reason: string): Promise<void> {
  const { data, error } = await getSupabaseAdmin().rpc("activation_revoke_code", { p_code_id: codeId, p_admin: admin, p_reason: reason });
  if (error) throw adminError(error);
  const row = (data ?? {}) as { ok?: boolean; reason?: string };
  if (row.ok) return;
  throw new ActivationAdminError(
    row.reason === "redeemed"
      ? "Ce code a déjà été activé : il ne peut plus être révoqué (sa preuve d'activation reste dans l'historique)."
      : row.reason === "revoked"
        ? "Ce code est déjà révoqué."
        : "Code introuvable.",
    409
  );
}

export async function revokeActivationBatch(batchId: string, admin: string, reason: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin().rpc("activation_revoke_batch", { p_batch_id: batchId, p_admin: admin, p_reason: reason });
  if (error) throw adminError(error);
  const row = (data ?? {}) as { ok?: boolean; revoked?: number };
  if (!row.ok) throw new ActivationAdminError("Lot introuvable.", 404);
  return Number(row.revoked) || 0;
}
