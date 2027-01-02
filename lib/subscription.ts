import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import { FREE_TRIAL, PLANS, PRO_DAILY_TABLEAU, type PlanId } from "@/lib/pricing";
import { QUOTA_CHECK_FAILED_MESSAGE } from "@/lib/quota-messages";
import { TABLEAU_QUESTIONS_PER_LESSON } from "@/lib/ai/tableau/types";
import { errorCode, reportIncident } from "@/lib/military/report";

/**
 * QUOTA ENGINE (monetization v2 — see lib/pricing.ts for the product rules).
 *
 * Every gate is an atomic check-and-increment in Postgres (reserve_* RPCs:
 * `UPDATE … WHERE used < cap RETURNING`), called BEFORE the expensive work;
 * the matching refund only undoes a reservation whose work then FAILED.
 * Deleting a course / exam / summary never gives a unit back.
 *
 * Blocked gates carry a `paywall` reason the client turns into the paywall
 * or limit screen (see lib/quota-response.ts and components/billing/PaywallProvider).
 *
 * Migration safety: until supabase/migrations/20261007_monetization.sql has
 * run, the new columns / RPCs do not exist — detected per request, and the
 * v1 behaviour is used instead of failing every request.
 */

export interface SubscriptionRow {
  user_id: string;
  email: string | null;
  plan: PlanId;
  status: "pending" | "active" | "expired" | "cancelled";
  period_start: string | null;
  period_end: string | null;
  generations_used: number;
  generations_period_start: string | null;
  highlight_messages_used: number;
  chat_messages_used: number;
  flashcards_used: number;
  remediation_used: number;
  daily_chat_messages_used: number;
  daily_chat_reset_at: string | null;
  chargily_checkout_id?: string | null;
  /** v2 counters — absent until the 20261007 migration has run. */
  courses_created_used?: number;
  exams_used?: number;
  syntheses_used?: number;
  audio_used?: number;
  audio_daily_used?: number;
  audio_daily_reset_at?: string | null;
  free_courses_used?: number;
  free_messages_used?: number;
  /** v3 (20261204_observation_free_trial.sql) — absent until that migration has run. */
  free_observations_used?: number;
  /**
   * Mode Tableau (20261206_mode_tableau.sql). Read only by readTableauColumns,
   * never by the shared V1/V2/V3 lists, so no other gate depends on them.
   */
  free_tableau_used?: number;
  tableau_daily_used?: number;
  tableau_daily_reset_at?: string | null;
}

export type PaywallReason =
  | "trial_courses"
  | "trial_messages"
  | "trial_feature"
  | "quota_courses"
  | "quota_exams"
  | "quota_syntheses"
  | "quota_audio_daily"
  | "quota_audio_monthly"
  /** Paid-plan features with a free preview: dismissible (the student stays where they are). */
  | "pro_observation"
  | "pro_atlas"
  | "pro_tableau"
  /** Read-only accounts (readOnlyRefusal): what the student created stays open, a NEW generation needs a plan. */
  | "trial_ended"
  | "plan_ended";

/** `retryable`: the gate could not reach the database — nothing was reserved, the same request can simply be replayed. */
export type GateBlocked = { allowed: false; reason: string; paywall?: PaywallReason; retryable?: boolean };
export type GateResult = { allowed: true } | GateBlocked;

const V1_COLUMNS =
  "user_id, email, plan, status, period_start, period_end, generations_used, generations_period_start, highlight_messages_used, chat_messages_used, flashcards_used, remediation_used, daily_chat_messages_used, daily_chat_reset_at, chargily_checkout_id";
const V2_COLUMNS = `${V1_COLUMNS}, courses_created_used, exams_used, syntheses_used, audio_used, audio_daily_used, audio_daily_reset_at, free_courses_used, free_messages_used`;
/** v3: read on its own level so a missing column never drops every account back to v1 (getSubscription). */
const V3_COLUMNS = `${V2_COLUMNS}, free_observations_used`;

function isMissingSchema(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "42703" || error.code === "PGRST202" || error.code === "42883" || error.code === "PGRST204" || /does not exist|could not find/i.test(error.message ?? "");
}

/** True once the v2 columns exist on this row. */
function isV2(sub: SubscriptionRow): boolean {
  return typeof sub.free_messages_used === "number";
}

/**
 * Failures that prove the statement never took effect: PostgREST could not
 * reach Postgres (PGRST000-003, e.g. a cold project rebuilding its schema
 * cache), the server was not accepting connections yet (57P03), or Postgres
 * rejected the statement and rolled its transaction back (statement timeout
 * 57014, lock not available 55P03, serialization failure 40001, deadlock
 * 40P01). Replaying even a reserve_* RPC after one of these cannot count a
 * unit twice.
 */
function isNeverExecutedError(error: { code?: string; message?: string } | null): boolean {
  const code = error?.code ?? "";
  return /^PGRST00[0-3]$/.test(code) || code === "57P03" || code === "57014" || code === "55P03" || code === "40001" || code === "40P01";
}

/**
 * Failures where retrying a READ is safe and likely to succeed: everything in
 * isNeverExecutedError, plus a connection dropped or a server restarting
 * mid-request (08xxx, 57P01/57P02) and an HTTP request that never completed
 * (no code: fetch failed, timeout, 502/504 from the gateway). Those last ones
 * are ambiguous — the request may have run before the answer was lost — so
 * they are never retried for a reservation (see withDbRetry's `idempotent`).
 */
function isTransientDbError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (isNeverExecutedError(error)) return true;
  const code = error.code ?? "";
  if (code.startsWith("08") || code === "57P01" || code === "57P02") return true;
  return !code && /fetch failed|network|timed? ?out|socket|ECONN|EPIPE|terminated|upstream|50[234]|gateway/i.test(error.message ?? "");
}

/**
 * A failed reservation whose outcome is unknown: the call may have counted
 * the unit before its answer was lost (timeout, dropped connection, gateway
 * error). Any other error — a PostgREST error response — means the
 * transaction rolled back and nothing was counted.
 */
function isUncertainOutcome(error: { code?: string; message?: string } | null): boolean {
  return isTransientDbError(error) && !isNeverExecutedError(error);
}

const DB_RETRY_DELAYS_MS = [250, 700, 1500];

/**
 * Runs a Supabase call, retrying transient failures with a short backoff.
 *
 * @param label - Names the call in the retry log line.
 * @param run - Sends the call; invoked once per attempt.
 * @param options.idempotent - false for a call that counts something
 *   (reserve_* RPCs): it is then retried only after a failure that proves it
 *   never ran (isNeverExecutedError). A timeout or a lost answer is returned
 *   as is, so the caller fails safely instead of reserving the unit twice.
 *   Default true (reads), retried on any isTransientDbError.
 * @returns The first result that is not worth retrying, or the last attempt's.
 */
async function withDbRetry<T extends { error: { code?: string; message?: string } | null }>(
  label: string,
  run: () => PromiseLike<T>,
  { idempotent = true }: { idempotent?: boolean } = {}
): Promise<T> {
  const retryable = idempotent ? isTransientDbError : isNeverExecutedError;
  for (let attempt = 0; ; attempt++) {
    let result: T;
    try {
      result = await run();
    } catch (error) {
      // supabase-js normally returns errors; a throw is a network-level failure.
      result = { data: null, error: { message: error instanceof Error ? error.message : String(error) } } as unknown as T;
    }
    if (!retryable(result.error) || attempt >= DB_RETRY_DELAYS_MS.length) return result;
    console.warn(`[subscription] ${label}: erreur transitoire (${result.error?.code || result.error?.message}), nouvel essai ${attempt + 1}/${DB_RETRY_DELAYS_MS.length}`);
    await new Promise((resolve) => setTimeout(resolve, DB_RETRY_DELAYS_MS[attempt]));
  }
}

/** Local dev skips quota counting unless MEDART_ENFORCE_QUOTAS_IN_DEV=1 (to test the paywall locally). */
function devBypass(): boolean {
  return process.env.NODE_ENV === "development" && process.env.MEDART_ENFORCE_QUOTAS_IN_DEV !== "1";
}

export async function getSubscription(userId: string): Promise<SubscriptionRow | null> {
  if (!userId || !isSupabaseConfigured()) return null;
  try {
    const supabase = getSupabaseAdmin();
    const v3 = await withDbRetry("subscriptions lookup", () => supabase.from("subscriptions").select(V3_COLUMNS).eq("user_id", userId).maybeSingle());
    if (!v3.error) return (v3.data as SubscriptionRow | null) ?? null;
    if (!isMissingSchema(v3.error)) {
      console.error("Supabase subscriptions lookup failed", v3.error);
      return null;
    }
    // 20261204_observation_free_trial.sql not run yet: every other counter still applies.
    const v2 = await withDbRetry("subscriptions lookup (v2)", () => supabase.from("subscriptions").select(V2_COLUMNS).eq("user_id", userId).maybeSingle());
    if (!v2.error) return (v2.data as SubscriptionRow | null) ?? null;
    if (!isMissingSchema(v2.error)) {
      console.error("Supabase subscriptions lookup failed", v2.error);
      return null;
    }
    const v1 = await withDbRetry("subscriptions lookup (v1)", () => supabase.from("subscriptions").select(V1_COLUMNS).eq("user_id", userId).maybeSingle());
    if (v1.error) {
      console.error("Supabase subscriptions lookup failed", v1.error);
      return null;
    }
    return (v1.data as SubscriptionRow | null) ?? null;
  } catch (error) {
    console.error("Supabase subscriptions lookup threw", error);
    return null;
  }
}

/** Every account has a row (the signup trigger creates it); this repairs one that predates it. */
export async function ensureSubscriptionRow(userId: string): Promise<SubscriptionRow | null> {
  const existing = await getSubscription(userId);
  if (existing) return existing;
  const now = new Date().toISOString();
  const { error } = await getSupabaseAdmin()
    .from("subscriptions")
    .upsert({ user_id: userId, plan: "freemium", status: "active", period_start: now, generations_period_start: now }, { onConflict: "user_id", ignoreDuplicates: true });
  if (error) console.error("Failed to create missing subscription row", error);
  return getSubscription(userId);
}

/** True only for a PAID plan currently within its billing period. */
export function isSubscriptionActive(sub: SubscriptionRow | null): boolean {
  if (!sub || sub.plan === "freemium" || sub.status !== "active" || !sub.period_end) return false;
  return new Date(sub.period_end).getTime() > Date.now();
}

/** The plan that governs quotas RIGHT NOW: a lapsed paid plan is the free tier again. */
export function resolveEffectivePlan(sub: SubscriptionRow | null): PlanId {
  if (!sub || sub.plan === "freemium") return "freemium";
  return isSubscriptionActive(sub) ? sub.plan : "freemium";
}

const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function isStale(start: string | null | undefined, periodMs: number): boolean {
  if (!start) return true;
  return Date.now() - new Date(start).getTime() >= periodMs;
}

/**
 * Lazy monthly rollover of every MONTHLY counter (never the lifetime free_*
 * ones). Cheap and correct without a cron: runs when a gate notices the
 * period is 30 days old.
 */
async function ensureFreshUsagePeriod(userId: string, sub: SubscriptionRow): Promise<SubscriptionRow> {
  if (!isStale(sub.generations_period_start, MONTH_MS)) return sub;
  const now = new Date().toISOString();
  const reset: Partial<SubscriptionRow> = { generations_used: 0, highlight_messages_used: 0, chat_messages_used: 0, flashcards_used: 0, remediation_used: 0 };
  if (isV2(sub)) Object.assign(reset, { courses_created_used: 0, exams_used: 0, syntheses_used: 0, audio_used: 0 });
  const { error } = await getSupabaseAdmin()
    .from("subscriptions")
    .update({ ...reset, generations_period_start: now, updated_at: now })
    .eq("user_id", userId);
  if (error) {
    console.error("Failed to roll over monthly quota period", error);
    return sub;
  }
  return { ...sub, ...reset, generations_period_start: now };
}

async function ensureFreshDay(userId: string, sub: SubscriptionRow, used: "daily_chat_messages_used" | "audio_daily_used" | "tableau_daily_used", resetAt: "daily_chat_reset_at" | "audio_daily_reset_at" | "tableau_daily_reset_at"): Promise<SubscriptionRow> {
  if (!isStale(sub[resetAt] ?? null, DAY_MS)) return sub;
  const now = new Date().toISOString();
  const { error } = await getSupabaseAdmin()
    .from("subscriptions")
    .update({ [used]: 0, [resetAt]: now, updated_at: now })
    .eq("user_id", userId);
  if (error) {
    console.error(`Failed to roll over ${used}`, error);
    return sub;
  }
  return { ...sub, [used]: 0, [resetAt]: now };
}

interface GateUser {
  id: string;
  created_at?: string | null;
}

const NOT_CONFIGURED: GateBlocked = { allowed: false, reason: "La vérification d'abonnement n'est pas configurée sur le serveur." };
const NO_ACCOUNT: GateBlocked = { allowed: false, reason: "Compte introuvable. Reconnecte-toi puis réessaie." };
const CHECK_FAILED: GateBlocked = { allowed: false, reason: QUOTA_CHECK_FAILED_MESSAGE, retryable: true };

/** Loads (or repairs) the row and rolls the month over. null = blocked with `fail`. */
async function loadForGate(user: GateUser): Promise<{ sub: SubscriptionRow } | { fail: GateBlocked }> {
  if (!isSupabaseConfigured()) return { fail: NOT_CONFIGURED };
  if (!user?.id) return { fail: NO_ACCOUNT };
  const raw = await ensureSubscriptionRow(user.id);
  if (!raw) return { fail: CHECK_FAILED };
  return { sub: await ensureFreshUsagePeriod(user.id, raw) };
}

type Counter = "courses_created_used" | "exams_used" | "syntheses_used" | "free_courses_used" | "free_messages_used" | "free_observations_used" | "free_tableau_used" | "tableau_daily_used";

/** The counter's migration has not run: the column is missing, or the reserve/refund functions do not know it yet. */
function isUnknownCounter(error: { code?: string; message?: string } | null): boolean {
  return isMissingSchema(error) || /unknown counter/i.test(error?.message ?? "");
}

/** « AI military chat » (/admin): what the quartermaster reports about student quotas. */
const QUOTA_UNREADABLE = "Student quota could not be checked, the request was refused";
const REFUND_LOST = "Refund could not be recorded, a student may stay charged for an undelivered answer";

/**
 * Atomic reserve on a v2 counter: true = reserved, false = cap reached, "legacy" = migration not run.
 *
 * @param options.refundUncertain - false keeps a lost call's possible unit
 *   counted instead of giving it back. For a counter capped at 1 that matters:
 *   a lost call refused at the cap while a concurrent request holds the unit
 *   would otherwise give THAT unit back and let a third request in.
 */
async function reserveCounter(userId: string, counter: Counter, cap: number, { refundUncertain = true }: { refundUncertain?: boolean } = {}): Promise<boolean | "legacy" | "error"> {
  const { data, error } = await withDbRetry(`reserve_usage_counter(${counter})`, () => getSupabaseAdmin().rpc("reserve_usage_counter", { p_user_id: userId, p_column: counter, p_cap: cap }), { idempotent: false });
  if (error) {
    if (isUnknownCounter(error)) return "legacy";
    console.error(`[subscription] reserve_usage_counter(${counter}) failed:`, error.message);
    // Every caller refuses the request on "error" and the student tries again:
    // a unit this lost call may have counted is given back first, so that
    // retry is not charged a second time (the refund stops at 0).
    if (refundUncertain && isUncertainOutcome(error)) await refundCounter(userId, counter);
    reportIncident("OFC-QUARTERMASTER", { severity: "warning", route: "lib/subscription", title: QUOTA_UNREADABLE, code: errorCode(error), facts: { counter }, userId });
    return "error";
  }
  return data !== null;
}

async function refundCounter(userId: string, counter: Counter): Promise<void> {
  if (!userId || !isSupabaseConfigured()) return;
  const { error } = await getSupabaseAdmin().rpc("refund_usage_counter", { p_user_id: userId, p_column: counter });
  if (error && !isUnknownCounter(error)) {
    console.warn(`refund_usage_counter(${counter}) failed:`, error.message);
    reportIncident("OFC-QUARTERMASTER", { severity: "warning", route: "lib/subscription", title: REFUND_LOST, code: errorCode(error), facts: { counter }, userId });
  }
}

/** The refund_<x>_used function that gives back what reserve_<x>_used counted. */
const LEGACY_REFUNDS = {
  reserve_generations_used: "refund_generations_used",
  reserve_highlight_messages_used: "refund_highlight_messages_used",
  reserve_chat_messages_used: "refund_chat_messages_used",
  reserve_remediation_used: "refund_remediation_used",
} as const;

/** Legacy (v1) monthly pools: reserve_<x>_used(p_user_id, p_cap). */
async function reserveLegacy(
  userId: string,
  rpc: keyof typeof LEGACY_REFUNDS,
  cap: number,
  exceeded: string,
  /**
   * Fair-use pools only (Studio generations, selection questions): their caps
   * are anti-abuse ceilings, not product limits, so a counter the database
   * still cannot reach after the retries lets the request through rather
   * than blocking a student over our own infrastructure hiccup.
   */
  failOpen = false
): Promise<GateResult> {
  const { data, error } = await withDbRetry(rpc, () => getSupabaseAdmin().rpc(rpc, { p_user_id: userId, p_cap: cap }), { idempotent: false });
  if (error) {
    console.error(`[subscription] ${rpc} failed${failOpen ? " (fair use — laissé passer)" : ""}:`, error.message);
    if (failOpen) return { allowed: true };
    // Refused, so the student will try again: give back a unit the lost call may have counted.
    if (isUncertainOutcome(error)) await refundLegacy(userId, LEGACY_REFUNDS[rpc]);
    reportIncident("OFC-QUARTERMASTER", { severity: "warning", route: "lib/subscription", title: QUOTA_UNREADABLE, code: errorCode(error), facts: { counter: rpc }, userId });
    return CHECK_FAILED;
  }
  return data === null ? { allowed: false, reason: exceeded } : { allowed: true };
}

async function refundLegacy(userId: string, rpc: "refund_generations_used" | "refund_highlight_messages_used" | "refund_chat_messages_used" | "refund_remediation_used"): Promise<void> {
  if (!userId || !isSupabaseConfigured()) return;
  const { error } = await getSupabaseAdmin().rpc(rpc, { p_user_id: userId });
  if (error) {
    console.warn(`${rpc} failed:`, error.message);
    reportIncident("OFC-QUARTERMASTER", { severity: "warning", route: "lib/subscription", title: REFUND_LOST, code: errorCode(error), facts: { counter: rpc }, userId });
  }
}

const TRIAL_FEATURE_REASON = "Cette fonctionnalité fait partie des formules payantes. Choisis ta formule pour la débloquer.";

// ─── Read-only accounts ──────────────────────────────────────────────────

/** The whole free trial is used, course AND messages. A paid plan that has ended comes back to this same trial. */
function trialUsedUp(sub: SubscriptionRow): boolean {
  return resolveEffectivePlan(sub) === "freemium" && isV2(sub) && (sub.free_courses_used ?? 0) >= FREE_TRIAL.courses && (sub.free_messages_used ?? 0) >= FREE_TRIAL.messages;
}

const TRIAL_ENDED: GateBlocked = {
  allowed: false,
  paywall: "trial_ended",
  reason: "Ton essai gratuit est terminé. Tes cours et tes notes restent consultables : choisis ta formule pour générer de nouveaux contenus.",
};
const PLAN_ENDED: GateBlocked = {
  allowed: false,
  paywall: "plan_ended",
  reason: "Ton abonnement est terminé. Tes cours et tes notes restent consultables : renouvelle ta formule pour générer de nouveaux contenus.",
};

/**
 * An account whose rights have ended — a trial used in full, or a paid plan
 * past its end date — is READ-ONLY: it keeps opening everything it created,
 * and only its new generations are refused, here on the server. (Before, a
 * screen that could not be closed hid the student's own courses and notes.)
 *
 * One exception: a student who subscribed before using their free course
 * still has it afterwards. A course imported since the plan ended IS that
 * free course, so generation stays open to them within the free tier.
 *
 * @returns The refusal, or null when the account may generate. Never refuses
 *   on missing data: v1 row, no end date, unreadable courses.
 */
async function readOnlyRefusal(userId: string, sub: SubscriptionRow): Promise<GateBlocked | null> {
  if (!isV2(sub) || resolveEffectivePlan(sub) !== "freemium") return null;
  const planEnd = sub.plan !== "freemium" && sub.period_end && new Date(sub.period_end).getTime() <= Date.now() ? sub.period_end : null;
  if (trialUsedUp(sub)) return planEnd ? PLAN_ENDED : TRIAL_ENDED;
  if (!planEnd) return null;
  if ((sub.free_courses_used ?? 0) > 0) {
    const { data, error } = await withDbRetry("courses since the plan ended", () => getSupabaseAdmin().from("studio_courses").select("id").eq("user_id", userId).gt("created_at", planEnd).limit(1));
    if (error || (data ?? []).length > 0) return null;
  }
  return PLAN_ENDED;
}

/** The same rule for AI routes that reserve no generation unit of their own. Counts nothing. */
export async function refuseReadOnlyAccount(user: GateUser): Promise<GateBlocked | null> {
  if (devBypass()) return null;
  const sub = await getSubscription(user.id);
  return sub ? readOnlyRefusal(user.id, sub) : null;
}

// ─── Studio generations (fair use) ───────────────────────────────────────

/**
 * Studio generations (sections, Lab, podcast, infographic, Explication…)
 * on a course the student owns. Not a product limit — the product limit is
 * the number of COURSES (reserveCourseCreation) — but a high monthly
 * fair-use ceiling against scripted abuse. Refused to a read-only account.
 */
export async function reserveGeneration(user: GateUser): Promise<GateResult> {
  const loaded = await loadForGate(user);
  if ("fail" in loaded) return loaded.fail;
  if (devBypass()) return { allowed: true };
  const readOnly = await readOnlyRefusal(user.id, loaded.sub);
  if (readOnly) return readOnly;
  const plan = PLANS[resolveEffectivePlan(loaded.sub)];
  return reserveLegacy(user.id, "reserve_generations_used", plan.courseCap, "Tu as atteint la limite d'utilisation du Studio pour ce mois-ci. Elle se recharge au début de ton prochain mois d'abonnement.", true);
}

export async function refundGeneration(userId: string): Promise<void> {
  await refundLegacy(userId, "refund_generations_used");
}

// ─── Courses (the product limit) ─────────────────────────────────────────

/**
 * One unit per course CREATED (upload, pasted text, audio → course).
 * Free trial: 1 course, once. Paid: 40, 60 or 65 per month by the plan's
 * duration (COURSES_PER_MONTH, lib/pricing.ts). Deleting a course never
 * gives the unit back; only a creation that fails is refunded.
 */
export async function reserveCourseCreation(user: GateUser): Promise<GateResult> {
  const loaded = await loadForGate(user);
  if ("fail" in loaded) return loaded.fail;
  if (devBypass()) return { allowed: true };
  const sub = loaded.sub;
  if (!isV2(sub)) return { allowed: true };
  const planId = resolveEffectivePlan(sub);
  if (planId === "freemium") {
    const r = await reserveCounter(user.id, "free_courses_used", FREE_TRIAL.courses);
    if (r === "error") return CHECK_FAILED;
    if (r === false) return { allowed: false, paywall: "trial_courses", reason: "Ton cours gratuit est déjà utilisé. Choisis ta formule pour importer d'autres cours." };
    return { allowed: true };
  }
  const cap = PLANS[planId].coursesPerMonth;
  const r = await reserveCounter(user.id, "courses_created_used", cap);
  if (r === "error") return CHECK_FAILED;
  if (r === false) return { allowed: false, paywall: "quota_courses", reason: `Tu as importé tes ${cap} cours de ce mois-ci. Ton compteur se recharge au début de ton prochain mois d'abonnement.` };
  return { allowed: true };
}

/**
 * Read-only pre-check (no reservation) so an upload route can refuse BEFORE
 * spending time on extraction / OCR. The atomic reservation still happens
 * in createStudioCourse.
 */
export async function peekCourseCreation(userId: string): Promise<GateResult> {
  if (devBypass()) return { allowed: true };
  const usage = await getUsageSnapshot(userId);
  if (!usage || !usage.enforced || usage.courses.used < usage.courses.cap) return { allowed: true };
  return usage.isTrial
    ? { allowed: false, paywall: "trial_courses", reason: "Ton cours gratuit est déjà utilisé. Choisis ta formule pour importer d'autres cours." }
    : { allowed: false, paywall: "quota_courses", reason: `Tu as importé tes ${usage.courses.cap} cours de ce mois-ci. Ton compteur se recharge au début de ton prochain mois d'abonnement.` };
}

/** Only when the course could NOT be created (never when it is deleted later). */
export async function refundCourseCreation(userId: string): Promise<void> {
  const sub = await getSubscription(userId);
  if (!sub || !isV2(sub)) return;
  await refundCounter(userId, resolveEffectivePlan(sub) === "freemium" ? "free_courses_used" : "courses_created_used");
}

// ─── Exams & module summaries ────────────────────────────────────────────

/**
 * Paid-only features (exam, module summary): checked at the ENTRY of the
 * route, before any shared cache lookup — otherwise a free account could
 * still be served an exam / summary someone else already generated.
 */
export async function requirePaidPlan(userId: string): Promise<GateResult> {
  if (devBypass()) return { allowed: true };
  const sub = await getSubscription(userId);
  if (!sub || !isV2(sub)) return { allowed: true };
  return resolveEffectivePlan(sub) === "freemium" ? { allowed: false, paywall: "trial_feature", reason: TRIAL_FEATURE_REASON } : { allowed: true };
}

async function reservePaidCounter(user: GateUser, counter: "exams_used" | "syntheses_used", capOf: (planId: PlanId) => number, paywall: PaywallReason, exceeded: (cap: number) => string): Promise<GateResult> {
  const loaded = await loadForGate(user);
  if ("fail" in loaded) return loaded.fail;
  if (devBypass()) return { allowed: true };
  const sub = loaded.sub;
  const planId = resolveEffectivePlan(sub);
  if (!isV2(sub)) {
    // Migration not run yet: the v1 shared generation pool still applies.
    return reserveLegacy(user.id, "reserve_generations_used", PLANS[planId].courseCap, "Tu as atteint la limite de ta formule pour ce mois-ci.");
  }
  if (planId === "freemium") return { allowed: false, paywall: "trial_feature", reason: TRIAL_FEATURE_REASON };
  const cap = capOf(planId);
  const r = await reserveCounter(user.id, counter, cap);
  if (r === "error") return CHECK_FAILED;
  if (r === false) return { allowed: false, paywall, reason: exceeded(cap) };
  return { allowed: true };
}

async function refundPaidCounter(userId: string, counter: "exams_used" | "syntheses_used"): Promise<void> {
  const sub = await getSubscription(userId);
  if (!sub) return;
  if (!isV2(sub)) return refundLegacy(userId, "refund_generations_used");
  await refundCounter(userId, counter);
}

/** One unit per exam actually generated (cache hits are free). 10 per month. */
export async function reserveExam(user: GateUser): Promise<GateResult> {
  return reservePaidCounter(user, "exams_used", (p) => PLANS[p].examsPerMonth, "quota_exams", (cap) => `Tu as utilisé tes ${cap} examens de ce mois-ci. Ils se rechargent au début de ton prochain mois d'abonnement.`);
}

export async function refundExam(userId: string): Promise<void> {
  await refundPaidCounter(userId, "exams_used");
}

/** One unit per module summary generated — Résumé, Mots-clés or Dictionnaire (already-cached results are free). 5 per month. */
export async function reserveSynthesis(user: GateUser): Promise<GateResult> {
  return reservePaidCounter(user, "syntheses_used", (p) => PLANS[p].synthesesPerMonth, "quota_syntheses", (cap) => `Tu as utilisé tes ${cap} résumés de module de ce mois-ci. Ils se rechargent au début de ton prochain mois d'abonnement.`);
}

export async function refundSynthesis(userId: string): Promise<void> {
  await refundPaidCounter(userId, "syntheses_used");
}

// ─── Observation médicale (one free generation, then paid plans) ─────────

const OBSERVATION_TRIAL_USED = "Ton observation gratuite est déjà utilisée. L'Observation médicale illimitée est réservée aux abonnés Pro.";
const OBSERVATION_TRIAL_UNAVAILABLE = "L'essai gratuit de l'Observation médicale n'est pas encore disponible. Réessaie un peu plus tard.";

/**
 * Observation médicale. A paid plan is not counted at all: unlimited, as
 * before. A free account gets FREE_TRIAL.observations generation in its
 * lifetime, reserved atomically BEFORE the model is called (the
 * reserve_usage_counter check-and-increment: concurrent requests can never
 * both pass), on the server — clearing the browser or switching device
 * changes nothing.
 *
 * `trial: true` = this request holds the free unit: hand it back with
 * refundObservation only when the generation failed before the student
 * received any of it. Only the request that reserved it may refund it.
 *
 * Until supabase/migrations/20261204_observation_free_trial.sql has run, the
 * free counter does not exist: free accounts are then refused (never an
 * uncounted observation) and paid plans are unaffected.
 */
export async function reserveObservation(user: GateUser): Promise<{ allowed: true; trial: boolean } | GateBlocked> {
  const loaded = await loadForGate(user);
  if ("fail" in loaded) return loaded.fail;
  if (devBypass()) return { allowed: true, trial: false };
  if (resolveEffectivePlan(loaded.sub) !== "freemium") return { allowed: true, trial: false };
  // A single lifetime unit: never give back a unit a lost call may not have counted (see reserveCounter).
  const reserved = await reserveCounter(user.id, "free_observations_used", FREE_TRIAL.observations, { refundUncertain: false });
  if (reserved === "error") return CHECK_FAILED;
  if (reserved === "legacy") {
    console.error("[subscription] free_observations_used is missing: run supabase/migrations/20261204_observation_free_trial.sql");
    return { allowed: false, reason: OBSERVATION_TRIAL_UNAVAILABLE };
  }
  if (!reserved) return { allowed: false, paywall: "pro_observation", reason: OBSERVATION_TRIAL_USED };
  return { allowed: true, trial: true };
}

/** Gives back the free unit a request reserved (`trial: true`) when its generation failed before the student received any of it. */
export async function refundObservation(userId: string): Promise<void> {
  await refundCounter(userId, "free_observations_used");
}

// ─── Mode Tableau (one free lesson, then PRO_DAILY_TABLEAU per day) ──────

const TABLEAU_MIGRATION = "supabase/migrations/20261206_mode_tableau.sql";
const TABLEAU_COLUMNS = "free_tableau_used, tableau_daily_used, tableau_daily_reset_at";
const TABLEAU_TRIAL_USED = `Le Mode Tableau est réservé à MedArt Pro : ${PRO_DAILY_TABLEAU} leçons animées par jour.`;
const TABLEAU_UNAVAILABLE = "Le Mode Tableau n'est pas encore disponible. Réessaie un peu plus tard.";
const TABLEAU_DAILY_USED = `Tu as utilisé tes ${PRO_DAILY_TABLEAU} leçons au tableau pour aujourd'hui. La suivante se recharge 24 h après ta première leçon de la journée.`;
const TABLEAU_QUESTIONS_DONE = `Cette leçon n'accepte plus de questions (${TABLEAU_QUESTIONS_PER_LESSON} au maximum, dans les 12 h). Lance une nouvelle leçon pour continuer.`;

type TableauColumns = Pick<SubscriptionRow, "free_tableau_used" | "tableau_daily_used" | "tableau_daily_reset_at">;

/** Which counter a lesson reservation used: the lifetime trial, the paid daily counter, or none (local dev). */
export type TableauLessonKind = "trial" | "daily" | "dev";
export type TableauQuotaInfo = { remaining: number; cap: number; resetsAt: string | null };
/** `unavailable`: the migration has not run (no paywall). `resetsAt`: a paid account's daily cap (no paywall either). */
export type TableauLessonGate =
  | { allowed: true; kind: TableauLessonKind; quota: TableauQuotaInfo }
  | (GateBlocked & { unavailable?: boolean; resetsAt?: string | null });

/**
 * The Mode Tableau columns, in their own select so every other gate's
 * column list stays byte-for-byte what it was. "legacy" = migration not run,
 * null = the read failed.
 */
async function readTableauColumns(userId: string): Promise<TableauColumns | "legacy" | null> {
  const { data, error } = await withDbRetry("subscriptions tableau lookup", () => getSupabaseAdmin().from("subscriptions").select(TABLEAU_COLUMNS).eq("user_id", userId).maybeSingle());
  if (error) {
    if (isMissingSchema(error)) return "legacy";
    console.error("[subscription] tableau columns lookup failed:", error.message);
    return null;
  }
  return (data as TableauColumns | null) ?? null;
}

/** When a daily window that started at `resetAt` ends (the same rolling 24 h as ensureFreshDay). */
function tableauResetsAt(resetAt: string | null | undefined): string | null {
  if (!resetAt) return null;
  const start = new Date(resetAt).getTime();
  return Number.isFinite(start) ? new Date(start + DAY_MS).toISOString() : null;
}

function tableauUnavailable(): TableauLessonGate {
  console.error(`[subscription] Mode Tableau counters are missing: run ${TABLEAU_MIGRATION}`);
  return { allowed: false, reason: TABLEAU_UNAVAILABLE, unavailable: true };
}

/**
 * Mode Tableau lesson, reserved atomically BEFORE any model call. A free
 * account gets FREE_TRIAL.tableau lesson in its lifetime (then the
 * `pro_tableau` paywall); a paid plan gets PRO_DAILY_TABLEAU per rolling day.
 * Hand the unit back with refundTableauLesson only when the student received
 * nothing (zero beats). Until the migration has run, Mode Tableau is
 * unavailable for everyone and every other gate is unaffected.
 */
export async function reserveTableauLesson(user: GateUser): Promise<TableauLessonGate> {
  const loaded = await loadForGate(user);
  if ("fail" in loaded) return loaded.fail;
  if (devBypass()) return { allowed: true, kind: "dev", quota: { remaining: PRO_DAILY_TABLEAU, cap: PRO_DAILY_TABLEAU, resetsAt: null } };
  const columns = await readTableauColumns(user.id);
  if (columns === null) return CHECK_FAILED;
  if (columns === "legacy") return tableauUnavailable();
  const sub: SubscriptionRow = { ...loaded.sub, ...columns };

  if (resolveEffectivePlan(sub) === "freemium") {
    // A single lifetime unit: never give back a unit a lost call may not have counted (see reserveCounter).
    const reserved = await reserveCounter(user.id, "free_tableau_used", FREE_TRIAL.tableau, { refundUncertain: false });
    if (reserved === "error") return CHECK_FAILED;
    if (reserved === "legacy") return tableauUnavailable();
    if (!reserved) return { allowed: false, paywall: "pro_tableau", reason: TABLEAU_TRIAL_USED };
    return { allowed: true, kind: "trial", quota: { remaining: 0, cap: FREE_TRIAL.tableau, resetsAt: null } };
  }

  const fresh = await ensureFreshDay(user.id, sub, "tableau_daily_used", "tableau_daily_reset_at");
  const reserved = await reserveCounter(user.id, "tableau_daily_used", PRO_DAILY_TABLEAU);
  if (reserved === "error") return CHECK_FAILED;
  if (reserved === "legacy") return tableauUnavailable();
  const resetsAt = tableauResetsAt(fresh.tableau_daily_reset_at);
  if (!reserved) return { allowed: false, reason: TABLEAU_DAILY_USED, resetsAt };
  const used = Math.min(PRO_DAILY_TABLEAU, (fresh.tableau_daily_used ?? 0) + 1);
  return { allowed: true, kind: "daily", quota: { remaining: PRO_DAILY_TABLEAU - used, cap: PRO_DAILY_TABLEAU, resetsAt } };
}

/** Gives back the lesson a request reserved, when the student received nothing (zero beats). */
export async function refundTableauLesson(userId: string, kind: TableauLessonKind): Promise<void> {
  if (kind === "dev") return;
  await refundCounter(userId, kind === "trial" ? "free_tableau_used" : "tableau_daily_used");
}

export interface TableauQuotaSnapshot {
  /** The migration has not run: Mode Tableau is shown as unavailable. */
  unavailable: boolean;
  plan: "free" | "pro";
  trial: { used: number; cap: number };
  daily: { used: number; cap: number; resetsAt: string | null };
  /** Lessons the student can start right now. */
  remaining: number;
  /** A free account whose trial is used: the entry opens the paywall. */
  locked: boolean;
}

/** Read-only: never reserves, never rolls a window over (an elapsed window reads as fresh). null = could not read. */
export async function readTableauQuota(userId: string): Promise<TableauQuotaSnapshot | null> {
  const trialCap = FREE_TRIAL.tableau;
  if (devBypass()) {
    return { unavailable: false, plan: "pro", trial: { used: 0, cap: trialCap }, daily: { used: 0, cap: PRO_DAILY_TABLEAU, resetsAt: null }, remaining: PRO_DAILY_TABLEAU, locked: false };
  }
  if (!userId || !isSupabaseConfigured()) return null;
  const sub = await ensureSubscriptionRow(userId);
  if (!sub) return null;
  const plan = resolveEffectivePlan(sub) === "freemium" ? "free" : "pro";
  const columns = await readTableauColumns(userId);
  if (columns === null) return null;
  if (columns === "legacy") {
    return { unavailable: true, plan, trial: { used: 0, cap: trialCap }, daily: { used: 0, cap: PRO_DAILY_TABLEAU, resetsAt: null }, remaining: 0, locked: false };
  }
  const trialUsed = Math.min(trialCap, columns.free_tableau_used ?? 0);
  const elapsed = isStale(columns.tableau_daily_reset_at ?? null, DAY_MS);
  const dailyUsed = elapsed ? 0 : Math.min(PRO_DAILY_TABLEAU, columns.tableau_daily_used ?? 0);
  const resetsAt = elapsed ? null : tableauResetsAt(columns.tableau_daily_reset_at);
  const remaining = plan === "free" ? trialCap - trialUsed : PRO_DAILY_TABLEAU - dailyUsed;
  return { unavailable: false, plan, trial: { used: trialUsed, cap: trialCap }, daily: { used: dailyUsed, cap: PRO_DAILY_TABLEAU, resetsAt }, remaining, locked: plan === "free" && remaining === 0 };
}

export type TableauQuestionGate = { allowed: true } | (GateBlocked & { unavailable?: boolean });

/**
 * One mic question during a lesson: at most TABLEAU_QUESTIONS_PER_LESSON per lesson,
 * on a lesson the student owns that started less than 12 h ago — checked
 * and counted atomically by reserve_tableau_question. Questions never use a
 * lesson unit.
 */
export async function reserveTableauQuestion(userId: string, lessonId: string): Promise<TableauQuestionGate> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;
  if (!userId) return NO_ACCOUNT;
  if (devBypass()) return { allowed: true };
  const { data, error } = await withDbRetry("reserve_tableau_question", () => getSupabaseAdmin().rpc("reserve_tableau_question", { p_lesson_id: lessonId, p_user_id: userId, p_cap: TABLEAU_QUESTIONS_PER_LESSON }), { idempotent: false });
  if (error) {
    if (isMissingSchema(error) || error.code === "42P01" || error.code === "PGRST205") {
      console.error(`[subscription] reserve_tableau_question is missing: run ${TABLEAU_MIGRATION}`);
      return { allowed: false, reason: TABLEAU_UNAVAILABLE, unavailable: true };
    }
    console.error("[subscription] reserve_tableau_question failed:", error.message);
    // Refused, so the student will ask again: give back a slot the lost call may have counted.
    if (isUncertainOutcome(error)) await refundTableauQuestion(userId, lessonId);
    return CHECK_FAILED;
  }
  if (data === null) return { allowed: false, reason: TABLEAU_QUESTIONS_DONE };
  return { allowed: true };
}

/** Gives back a question slot when both models failed to answer it. */
export async function refundTableauQuestion(userId: string, lessonId: string): Promise<void> {
  if (!userId || !isSupabaseConfigured() || devBypass()) return;
  const { error } = await getSupabaseAdmin().rpc("refund_tableau_question", { p_lesson_id: lessonId, p_user_id: userId });
  if (error && !isMissingSchema(error)) console.warn("refund_tableau_question failed:", error.message);
}

// ─── Paid-plan access (Atlas Zoom) ───────────────────────────────────────

/**
 * Paid-plan access right now, for a feature a free account only previews
 * (Atlas Zoom): when the paid period ends (ms), false on the free plan or a
 * lapsed paid plan — the very rule every quota gate applies
 * (resolveEffectivePlan) — or null when the plan could not be read: the
 * caller then lets the student retry, never locking a subscriber out over a
 * database hiccup.
 */
export async function readPaidAccessUntil(userId: string): Promise<number | false | null> {
  if (devBypass()) return Date.now() + DAY_MS;
  if (!userId || !isSupabaseConfigured()) return null;
  const sub = await ensureSubscriptionRow(userId);
  if (!sub) return null;
  if (resolveEffectivePlan(sub) === "freemium" || !sub.period_end) return false;
  const until = new Date(sub.period_end).getTime();
  return Number.isFinite(until) ? until : false;
}

// ─── Audio → Smart Notes ─────────────────────────────────────────────────

/** One unit per recorded lecture: 1 per day and 30 per month. */
export async function reserveAudioSession(user: GateUser): Promise<GateResult> {
  const loaded = await loadForGate(user);
  if ("fail" in loaded) return loaded.fail;
  if (devBypass()) return { allowed: true };
  let sub = loaded.sub;
  if (!isV2(sub)) return { allowed: true };
  const planId = resolveEffectivePlan(sub);
  if (planId === "freemium") return { allowed: false, paywall: "trial_feature", reason: TRIAL_FEATURE_REASON };
  sub = await ensureFreshDay(user.id, sub, "audio_daily_used", "audio_daily_reset_at");
  const plan = PLANS[planId];
  const { data, error } = await withDbRetry("reserve_audio_session", () => getSupabaseAdmin().rpc("reserve_audio_session", { p_user_id: user.id, p_daily_cap: plan.audioPerDay, p_monthly_cap: plan.audioPerMonth }), { idempotent: false });
  if (error) {
    if (isMissingSchema(error)) return { allowed: true };
    console.error("[subscription] reserve_audio_session failed:", error.message);
    // Refused, so the student will try again: give back a session the lost call may have counted.
    if (isUncertainOutcome(error)) await refundAudioSession(user.id);
    return CHECK_FAILED;
  }
  if (data !== null) return { allowed: true };
  if ((sub.audio_used ?? 0) >= plan.audioPerMonth) {
    return { allowed: false, paywall: "quota_audio_monthly", reason: `Tu as utilisé tes ${plan.audioPerMonth} audios de ce mois-ci. Ils se rechargent au début de ton prochain mois d'abonnement.` };
  }
  return { allowed: false, paywall: "quota_audio_daily", reason: `Tu as déjà transformé ${plan.audioPerDay} audio aujourd'hui. Reviens demain pour le suivant.` };
}

/**
 * Counts a recorded lecture ONCE, however many chunks it has: the first
 * chunk of a new upload id reserves the audio unit, later chunks (and
 * retries) of the same lecture are free.
 */
export async function claimAudioSession(user: GateUser, uploadId: string): Promise<GateResult> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from("audio_quota_sessions").insert({ user_id: user.id, upload_id: uploadId });
  if (error) {
    if (error.code === "23505") return { allowed: true }; // same lecture, already counted
    if (isMissingSchema(error) || error.code === "42P01" || error.code === "PGRST205") return { allowed: true }; // migration not run yet
    console.error("[subscription] audio_quota_sessions insert failed:", error.message);
    return CHECK_FAILED;
  }
  const gate = await reserveAudioSession(user);
  if (!gate.allowed) await supabase.from("audio_quota_sessions").delete().eq("user_id", user.id).eq("upload_id", uploadId);
  return gate;
}

export async function refundAudioSession(userId: string): Promise<void> {
  if (!userId || !isSupabaseConfigured()) return;
  const { error } = await getSupabaseAdmin().rpc("refund_audio_session", { p_user_id: userId });
  if (error && !isMissingSchema(error)) console.warn("refund_audio_session failed:", error.message);
}

// ─── MedArt Assistant & Copilot ──────────────────────────────────────────

const DAILY_PREMIUM_MESSAGES = 20;

export type AssistantTurnGate = { allowed: true; premium: boolean } | GateBlocked;

/**
 * One assistant / copilot message.
 *  - Free trial: 20 messages for the life of the account, then paywall.
 *  - Paid: 20 per day on the premium model; past that the reply is still
 *    served, silently, by the free model (`premium: false`) — never blocked.
 *  - `needsPremium: false` (small talk, see lib/chat-intent.ts): served by
 *    the free model and never spends one of a paid student's daily premium
 *    messages. A trial message still counts — the trial is a message
 *    allowance, whatever model answers.
 */
export async function reserveAssistantTurn(user: GateUser, options: { needsPremium?: boolean } = {}): Promise<AssistantTurnGate> {
  const needsPremium = options.needsPremium ?? true;
  const loaded = await loadForGate(user);
  if ("fail" in loaded) return loaded.fail;
  if (devBypass()) return { allowed: true, premium: needsPremium };
  let sub = loaded.sub;
  const planId = resolveEffectivePlan(sub);
  if (planId === "freemium" && isV2(sub)) {
    const r = await reserveCounter(user.id, "free_messages_used", FREE_TRIAL.messages);
    if (r === "error") return CHECK_FAILED;
    if (r === false) {
      return { allowed: false, paywall: "trial_messages", reason: `Tes ${FREE_TRIAL.messages} messages gratuits sont utilisés. Choisis ta formule pour continuer à discuter avec MedArt.` };
    }
    return { allowed: true, premium: needsPremium };
  }
  if (!needsPremium) return { allowed: true, premium: false };
  sub = await ensureFreshDay(user.id, sub, "daily_chat_messages_used", "daily_chat_reset_at");
  const { data, error } = await withDbRetry("reserve_daily_chat_messages_used", () => getSupabaseAdmin().rpc("reserve_daily_chat_messages_used", { p_user_id: user.id, p_cap: DAILY_PREMIUM_MESSAGES }), { idempotent: false });
  if (error) {
    console.error("[subscription] reserve_daily_chat_messages_used failed:", error.message);
    // Paid account: never block a message over a counter hiccup — just use the free model.
    return { allowed: true, premium: false };
  }
  return { allowed: true, premium: data !== null };
}

/**
 * OMNI-FIRST ROUTING (product order 2026-11-09, lib/ai/omni-routing.ts): both
 * Copilots try the free Omni model first for every message, and call a paid
 * model only when it has failed — and only for a student whose plan grants
 * one. So the gate above is split in two:
 *  - reserveAssistantAccess, up front: may this message be sent at all? A
 *    trial message is counted here exactly as reserveAssistantTurn counts it
 *    (the trial is a message allowance, whatever model answers). Nothing
 *    else is spent.
 *  - reservePremiumFallback, only once Omni has failed: spends one of a paid
 *    student's DAILY_PREMIUM_MESSAGES — which therefore now count only the
 *    replies a paid model actually wrote.
 */
export type AssistantAccess =
  | {
      allowed: true;
      /** A paid model may answer if Omni fails (false for small talk, never worth a paid call). */
      premiumEligible: boolean;
      /** Paid (and legacy) accounts: a fallback spends a daily premium message; trial and dev: already counted. */
      dailySub: SubscriptionRow | null;
    }
  | GateBlocked;

export async function reserveAssistantAccess(user: GateUser, options: { needsPremium?: boolean } = {}): Promise<AssistantAccess> {
  const needsPremium = options.needsPremium ?? true;
  const loaded = await loadForGate(user);
  if ("fail" in loaded) return loaded.fail;
  if (devBypass()) return { allowed: true, premiumEligible: needsPremium, dailySub: null };
  const sub = loaded.sub;
  if (resolveEffectivePlan(sub) === "freemium" && isV2(sub)) {
    const r = await reserveCounter(user.id, "free_messages_used", FREE_TRIAL.messages);
    if (r === "error") return CHECK_FAILED;
    if (r === false) {
      return { allowed: false, paywall: "trial_messages", reason: `Tes ${FREE_TRIAL.messages} messages gratuits sont utilisés. Choisis ta formule pour continuer à discuter avec MedArt.` };
    }
    return { allowed: true, premiumEligible: needsPremium, dailySub: null };
  }
  return { allowed: true, premiumEligible: needsPremium, dailySub: sub };
}

/** Gives back the free message reserveAssistantAccess counted, for a reply no model could write. Nothing to give back on a paid plan (nothing was counted). */
export async function refundAssistantAccess(userId: string, access: AssistantAccess): Promise<void> {
  if (access.allowed && !access.dailySub && !devBypass()) await refundCounter(userId, "free_messages_used");
}

/** Called only when the free Omni model has failed: true = a paid model may answer this message (its premium unit is now spent). */
/**
 * Read-only pre-check, no database call: can a paid model POSSIBLY stand in
 * for this message? Same eligibility as reservePremiumFallback below, plus —
 * for a paid account — today's premium counter as it was read by
 * reserveAssistantAccess (a counter whose day has rolled over counts as
 * empty). The Copilots' hedged routing (lib/ai/omni-routing.ts) only opens a
 * paid model's stream when this says yes, so a student whose premium
 * messages are used up never costs a paid call that could not be kept.
 * Never authoritative: reservePremiumFallback still makes the atomic
 * reservation when the paid model is about to answer.
 */
export function premiumFallbackMayBeAvailable(access: AssistantAccess): boolean {
  if (!access.allowed || !access.premiumEligible) return false;
  const sub = access.dailySub;
  if (!sub) return true;
  if (isStale(sub.daily_chat_reset_at ?? null, DAY_MS)) return true;
  return (sub.daily_chat_messages_used ?? 0) < DAILY_PREMIUM_MESSAGES;
}

export async function reservePremiumFallback(user: GateUser, access: AssistantAccess): Promise<boolean> {
  if (!access.allowed || !access.premiumEligible) return false;
  if (!access.dailySub) return true;
  await ensureFreshDay(user.id, access.dailySub, "daily_chat_messages_used", "daily_chat_reset_at");
  const { data, error } = await withDbRetry("reserve_daily_chat_messages_used", () => getSupabaseAdmin().rpc("reserve_daily_chat_messages_used", { p_user_id: user.id, p_cap: DAILY_PREMIUM_MESSAGES }), { idempotent: false });
  if (error) {
    console.error("[subscription] reserve_daily_chat_messages_used failed:", error.message);
    // Never block over a counter hiccup — the free chain still answers.
    return false;
  }
  return data !== null;
}

/**
 * Voice dictation (Omni-first, 2026-11-09): may Whisper stand in when the free
 * Omni model could not transcribe? Yes for any account that could get a
 * premium Copilot reply — a paid (or legacy) account, or a trial with
 * messages left. Counts nothing: the dictated question is counted when it is sent.
 */
export async function canUsePaidAudioFallback(user: GateUser): Promise<boolean> {
  const loaded = await loadForGate(user);
  if ("fail" in loaded) return false;
  if (devBypass()) return true;
  const sub = loaded.sub;
  if (resolveEffectivePlan(sub) === "freemium" && isV2(sub)) return (sub.free_messages_used ?? 0) < FREE_TRIAL.messages;
  return true;
}

/** Back-compat shim for callers that only need "premium model or not". */
export async function reserveChatMessageDaily(user: GateUser): Promise<GateResult> {
  const turn = await reserveAssistantTurn(user);
  if (!turn.allowed) return turn;
  return turn.premium ? { allowed: true } : { allowed: false, reason: "Messages premium du jour utilisés." };
}

/** Selection pool ("Ask MedArt" / translate): fair use, per month. */
export async function reserveHighlightMessage(user: GateUser): Promise<GateResult> {
  const loaded = await loadForGate(user);
  if ("fail" in loaded) return loaded.fail;
  if (devBypass()) return { allowed: true };
  const plan = PLANS[resolveEffectivePlan(loaded.sub)];
  return reserveLegacy(user.id, "reserve_highlight_messages_used", plan.highlightMessageCap, "Tu as atteint la limite de messages « sélection » de ce mois-ci.", true);
}

/** Selection pool only — for callers that did not reserve an assistant message (To-Do sub-task suggestions). */
export async function refundHighlightPool(userId: string): Promise<void> {
  await refundLegacy(userId, "refund_highlight_messages_used");
}

export async function refundHighlightMessage(userId: string): Promise<void> {
  await refundLegacy(userId, "refund_highlight_messages_used");
  await refundFreeMessageIfTrial(userId);
}

/** Legacy monthly chat pool — effectively unlimited now (paid chat is limited per day, free per lifetime). */
export async function reserveChatMessage(user: GateUser): Promise<GateResult> {
  const loaded = await loadForGate(user);
  if ("fail" in loaded) return loaded.fail;
  if (devBypass()) return { allowed: true };
  const plan = PLANS[resolveEffectivePlan(loaded.sub)];
  return reserveLegacy(user.id, "reserve_chat_messages_used", plan.chatMessageCap, "Tu as atteint la limite de messages de ce mois-ci.");
}

export async function refundChatMessage(userId: string): Promise<void> {
  await refundLegacy(userId, "refund_chat_messages_used");
  await refundFreeMessageIfTrial(userId);
}

/** A reply that failed must not cost the free trial one of its 20 messages. */
async function refundFreeMessageIfTrial(userId: string): Promise<void> {
  const sub = await getSubscription(userId);
  if (sub && isV2(sub) && resolveEffectivePlan(sub) === "freemium") await refundCounter(userId, "free_messages_used");
}

export async function reserveRemediation(user: GateUser): Promise<GateResult> {
  const loaded = await loadForGate(user);
  if ("fail" in loaded) return loaded.fail;
  if (devBypass()) return { allowed: true };
  const plan = PLANS[resolveEffectivePlan(loaded.sub)];
  if (plan.remediationCap === 0) return { allowed: false, paywall: "trial_feature", reason: TRIAL_FEATURE_REASON };
  return reserveLegacy(user.id, "reserve_remediation_used", plan.remediationCap, `Tu as atteint la limite de ${plan.remediationCap} plans de remédiation ce mois-ci.`);
}

export async function refundRemediation(userId: string): Promise<void> {
  await refundLegacy(userId, "refund_remediation_used");
}

// ─── Usage snapshot (for the UI) ─────────────────────────────────────────

export interface UsageSnapshot {
  planId: PlanId;
  isTrial: boolean;
  /** Free trial fully used (course AND messages): the account is read-only until it takes a plan (readOnlyRefusal). */
  trialExhausted: boolean;
  periodEnd: string | null;
  /** When the monthly counters next reset. */
  monthResetsAt: string | null;
  courses: { used: number; cap: number; lifetime: boolean };
  messages: { used: number; cap: number; perDay: boolean };
  exams: { used: number; cap: number };
  syntheses: { used: number; cap: number };
  audio: { usedToday: number; capPerDay: number; usedThisMonth: number; capPerMonth: number };
  /**
   * Observation médicale: `unlimited` on a paid plan; a free account has
   * `cap` generation(s) in its lifetime. `ready` is false until
   * 20261204_observation_free_trial.sql has run (the server then refuses free
   * accounts). Optional: an older server's payload has no such field.
   */
  observations?: { used: number; cap: number; unlimited: boolean; ready: boolean };
  /** False until the 20261007 migration has run. */
  enforced: boolean;
}

export async function getUsageSnapshot(userId: string): Promise<UsageSnapshot | null> {
  const raw = await getSubscription(userId);
  return raw ? usageSnapshotOf(raw) : null;
}

/** getUsageSnapshot for a row the caller has already read: no second read of the same row. */
export function usageSnapshotOf(raw: SubscriptionRow): UsageSnapshot {
  const planId = resolveEffectivePlan(raw);
  const plan = PLANS[planId];
  const isTrial = planId === "freemium";
  const monthStale = isStale(raw.generations_period_start, MONTH_MS);
  const dayStale = isStale(raw.daily_chat_reset_at, DAY_MS);
  const audioDayStale = isStale(raw.audio_daily_reset_at ?? null, DAY_MS);
  const monthly = (n: number | undefined) => (monthStale ? 0 : (n ?? 0));
  const freeCourses = raw.free_courses_used ?? 0;
  const freeMessages = raw.free_messages_used ?? 0;
  return {
    planId,
    isTrial,
    trialExhausted: trialUsedUp(raw),
    periodEnd: isTrial ? null : raw.period_end,
    monthResetsAt: raw.generations_period_start && !monthStale ? new Date(new Date(raw.generations_period_start).getTime() + MONTH_MS).toISOString() : null,
    courses: isTrial ? { used: freeCourses, cap: FREE_TRIAL.courses, lifetime: true } : { used: monthly(raw.courses_created_used), cap: plan.coursesPerMonth, lifetime: false },
    messages: isTrial
      ? { used: freeMessages, cap: FREE_TRIAL.messages, perDay: false }
      : { used: dayStale ? 0 : raw.daily_chat_messages_used, cap: plan.premiumMessagesPerDay, perDay: true },
    exams: { used: monthly(raw.exams_used), cap: plan.examsPerMonth },
    syntheses: { used: monthly(raw.syntheses_used), cap: plan.synthesesPerMonth },
    audio: { usedToday: audioDayStale ? 0 : (raw.audio_daily_used ?? 0), capPerDay: plan.audioPerDay, usedThisMonth: monthly(raw.audio_used), capPerMonth: plan.audioPerMonth },
    observations: { used: raw.free_observations_used ?? 0, cap: FREE_TRIAL.observations, unlimited: !isTrial, ready: typeof raw.free_observations_used === "number" },
    enforced: isV2(raw),
  };
}

// ─── Activation ──────────────────────────────────────────────────────────

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

/** subscription_apply_grant (supabase/migrations/20261211_subscription_grants.sql) is not there yet: the previous path takes over. */
function isGrantFunctionMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "PGRST202" || error.code === "42883" || error.code === "42P01" || error.code === "42703";
}

type ActivationParams = { userId: string; email?: string; plan: PlanId; chargilyCheckoutId: string; periodEnd?: Date };

/** The plan a student keeps when they add time to a running one: the one with more courses a month (subscription_better_plan, 20270106). */
function betterPlan(current: PlanId, bought: PlanId): PlanId {
  return (PLANS[current]?.coursesPerMonth ?? 0) > PLANS[bought].coursesPerMonth ? current : bought;
}

/**
 * Activates (or renews) a paid plan — called only from the verified
 * Chargily webhook, or for a pooled purchase / group seat that just
 * completed. A renewal while still active EXTENDS the current period
 * instead of discarding the days left, and never lowers the plan
 * (supabase/migrations/20270106_renewal_keeps_everything.sql). `periodEnd` forces the end date
 * (a Groupe member joining a leader's seats shares the leader's period).
 *
 * Once per payment (`chargilyCheckoutId`), whatever happens around it: the
 * database does it in one transaction (subscription_apply_grant: row locked,
 * the payment written once to a ledger, then the period extended), so a
 * replayed payment (redelivered webhook, takeover of a stuck claim, a
 * reconciliation) changes nothing even after newer payments, and two
 * payments confirmed at the same moment both count. Throws when the
 * activation could not be written: the caller releases its claim and the
 * payment is retried (Chargily's redelivery, the billing page's check).
 */
export async function activateSubscription(params: ActivationParams): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error("Supabase n'est pas configuré — impossible d'activer l'abonnement.");
  const months = PLANS[params.plan].durationMonths;
  if (!params.periodEnd && !(Number.isInteger(months) && months >= 1)) throw new Error(`activateSubscription: plan « ${params.plan} » has no duration`);
  // Safe to retry on a lost answer: a second run finds the payment in the ledger.
  const { data, error } = await withDbRetry("subscription_apply_grant", () =>
    getSupabaseAdmin().rpc("subscription_apply_grant", {
      p_user_id: params.userId,
      p_grant_key: params.chargilyCheckoutId,
      p_plan: params.plan,
      p_months: months,
      p_email: params.email ?? null,
      p_period_end: params.periodEnd ? params.periodEnd.toISOString() : null,
    })
  );
  if (!error) {
    const grant = (data && typeof data === "object" ? data : {}) as { applied?: unknown; plan?: unknown };
    // `plan` in the answer: 20270106 has run, and gave the regenerations back itself.
    if (grant.applied === true && grant.plan === undefined) await renewExamRegenerations(params.userId);
    return;
  }
  if (!isGrantFunctionMissing(error)) {
    console.error("Failed to activate subscription", error);
    throw error;
  }
  if (await activateSubscriptionWithoutLedger(params)) await renewExamRegenerations(params.userId);
}

/**
 * Gives a student their « Examen de module » regenerations back, with a new
 * payment or code, for as long as the database does not do it itself
 * (subscription_renew_regenerations, 20270106). Never throws: a courtesy must
 * not fail a payment.
 */
export async function renewExamRegenerations(userId: string): Promise<void> {
  try {
    const { error } = await getSupabaseAdmin().from("profiles").update({ module_exam_regenerations_used: 0 }).eq("id", userId).gt("module_exam_regenerations_used", 0);
    if (error && !isMissingSchema(error)) console.error("[subscription] exam regenerations not renewed:", error.message);
  } catch (error) {
    console.error("[subscription] exam regenerations not renewed:", error instanceof Error ? error.message : error);
  }
}

const ACTIVATION_COLUMNS = "plan, status, period_start, period_end, chargily_checkout_id, updated_at";

/**
 * activateSubscription until the 20261211 migration runs: the read-then-write
 * it always was, made safe. A failed read throws (it used to pass for « no
 * subscription », and a renewal then restarted from today, losing the days
 * left); the write only lands if the row is unchanged since it was read
 * (compare-and-set on updated_at), else it is read again and this payment
 * applied on top of what landed first (another payment, an activation code).
 * False: this payment had already been applied.
 */
async function activateSubscriptionWithoutLedger(params: ActivationParams): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const plan = PLANS[params.plan];
  for (let attempt = 0; attempt < 6; attempt++) {
    const read = await withDbRetry("subscription read before activation", () => supabase.from("subscriptions").select(ACTIVATION_COLUMNS).eq("user_id", params.userId).maybeSingle());
    if (read.error) {
      console.error("Failed to read the subscription before activating it", read.error);
      throw read.error;
    }
    const current = read.data as (SubscriptionRow & { updated_at: string | null }) | null;
    // Idempotent per payment: a webhook retry after a partial failure never extends the period twice.
    if (current?.chargily_checkout_id && current.chargily_checkout_id === params.chargilyCheckoutId) return false;
    const now = new Date();
    const currentEnd = current && isSubscriptionActive(current) && current.period_end ? new Date(current.period_end) : null;
    const periodEnd = params.periodEnd ?? addMonths(currentEnd && currentEnd > now ? currentEnd : now, plan.durationMonths);

    const base = {
      ...(params.email ? { email: params.email } : {}),
      plan: currentEnd && current ? betterPlan(current.plan, params.plan) : params.plan,
      status: "active",
      period_start: currentEnd ? current?.period_start ?? now.toISOString() : now.toISOString(),
      period_end: periodEnd.toISOString(),
      chargily_checkout_id: params.chargilyCheckoutId,
      updated_at: now.toISOString(),
    };
    // A NEW subscription starts a fresh monthly window; a renewal keeps the running one.
    const freshCounters = currentEnd
      ? {}
      : { generations_used: 0, generations_period_start: now.toISOString(), highlight_messages_used: 0, chat_messages_used: 0, flashcards_used: 0, remediation_used: 0 };
    const freshV2 = currentEnd ? {} : { courses_created_used: 0, exams_used: 0, syntheses_used: 0, audio_used: 0 };

    if (!current) {
      // No row yet (an account older than the signup trigger): created here; if another write creates it first, read again.
      let { error } = await supabase.from("subscriptions").insert({ user_id: params.userId, ...base, ...freshCounters, ...freshV2 });
      if (error && isMissingSchema(error)) ({ error } = await supabase.from("subscriptions").insert({ user_id: params.userId, ...base, ...freshCounters }));
      if (!error) return true;
      if (error.code === "23505") continue;
      console.error("Failed to activate subscription", error);
      throw error;
    }

    const readAt = current.updated_at;
    const write = (values: Record<string, unknown>) => {
      const query = supabase.from("subscriptions").update(values).eq("user_id", params.userId);
      return (readAt ? query.eq("updated_at", readAt) : query.is("updated_at", null)).select("user_id");
    };
    let { data, error } = await write({ ...base, ...freshCounters, ...freshV2 });
    if (error && isMissingSchema(error)) ({ data, error } = await write({ ...base, ...freshCounters }));
    if (error) {
      console.error("Failed to activate subscription", error);
      throw error;
    }
    if ((data?.length ?? 0) > 0) return true;
    // Another write landed since the read: read again, then apply this payment on top of it.
    await new Promise((resolve) => setTimeout(resolve, 50 + Math.floor(Math.random() * 150)));
  }
  throw new Error(`activateSubscription: the subscription of ${params.userId} kept changing — the payment is retried later`);
}
