import { GROUP_SIZE, PLANS, PROMO_SIZE, type PlanId } from "@/lib/pricing";

/**
 * Codes d'activation (paiement en espèces chez un partenaire) — what the
 * student's form, the server and the admin desk share. No server import:
 * safe in client code. The codes themselves are drawn by the server
 * (lib/activation-codes-server.ts) and live only in the database
 * (supabase/migrations/20261208_activation_codes.sql) — never in the repo.
 *
 * Format MED-XXXX-XXXX-XXXX: 11 random characters and a check character,
 * from a 31-character alphabet without look-alikes (no 0/O, no 1/I/L). The
 * check character (weighted sum modulo 31, a prime) catches every single
 * mistyped character and every swap of two characters before the server is
 * even asked.
 */

/** Sold one by one: the three Individual plans. Also what BaridiMob sells (lib/baridimob.ts). */
export const SINGLE_PLAN_IDS = ["individual_monthly", "individual_quad", "individual_annual"] as const satisfies readonly PlanId[];
export type SinglePlanId = (typeof SINGLE_PLAN_IDS)[number];

/**
 * Sold by whole packs at the group price (5 or 10 tickets, one per student:
 * 20270107_group_codes.sql refuses a second ticket of a pack on one account).
 */
export const PACK_PLAN_IDS = ["group_monthly", "group_quad", "group_annual", "promo_monthly", "promo_quad", "promo_annual"] as const satisfies readonly PlanId[];
export type PackPlanId = (typeof PACK_PLAN_IDS)[number];

/** The plans sold with a code, in the order of the partner's sheet. */
export const ACTIVATION_PLAN_IDS = [...SINGLE_PLAN_IDS, ...PACK_PLAN_IDS] as const;
export type ActivationPlanId = SinglePlanId | PackPlanId;

const packLabel = (size: number, duration: { fr: string; en: string; short: string }) => ({
  fr: `Groupe de ${size} · ${duration.fr}`,
  en: `Group of ${size} · ${duration.en}`,
  short: `Pack ${size} · ${duration.short}`,
});
const MONTH = { fr: "1 Mois", en: "1 Month", short: "1 Mois" };
const QUAD = { fr: "4 Mois", en: "4 Months", short: "4 Mois" };
const YEAR = { fr: `Année (${PLANS.individual_annual.durationMonths} mois)`, en: `Year (${PLANS.individual_annual.durationMonths} months)`, short: `${PLANS.individual_annual.durationMonths} Mois` };

export const ACTIVATION_PLAN_LABELS: Record<ActivationPlanId, { fr: string; en: string; short: string }> = {
  individual_monthly: { fr: "Individuel 1 Mois", en: "Individual 1 Month", short: "1 Mois" },
  individual_quad: { fr: "Individuel 4 Mois", en: "Individual 4 Months", short: "4 Mois" },
  // The app's year is the 8-study-month plan (lib/pricing.ts, « Année (8 mois) »): said on every label, the short one included.
  individual_annual: { fr: `Individuel ${YEAR.fr}`, en: `Individual ${YEAR.en}`, short: YEAR.short },
  group_monthly: packLabel(GROUP_SIZE, MONTH),
  group_quad: packLabel(GROUP_SIZE, QUAD),
  group_annual: packLabel(GROUP_SIZE, YEAR),
  promo_monthly: packLabel(PROMO_SIZE, MONTH),
  promo_quad: packLabel(PROMO_SIZE, QUAD),
  promo_annual: packLabel(PROMO_SIZE, YEAR),
};

/** Tickets sold together: 5 or 10 for a group price, 1 otherwise. */
export function packSize(plan: ActivationPlanId): number {
  const tier = PLANS[plan].tier;
  return tier === "group" ? GROUP_SIZE : tier === "promo" ? PROMO_SIZE : 1;
}

/** Ticket n° `seq` of a pack plan: its pack, and its place in it (both from 1). */
export function packPlace(plan: ActivationPlanId, seq: number): { pack: number; place: number } {
  const size = packSize(plan);
  return { pack: Math.floor((seq - 1) / size) + 1, place: ((seq - 1) % size) + 1 };
}

/** The price of ONE ticket: the plan's price per person. */
export function activationPlanPrice(plan: ActivationPlanId): number {
  return PLANS[plan].priceDZD;
}

export function activationPlanMonths(plan: ActivationPlanId): number {
  return PLANS[plan].durationMonths;
}

/** One value per plan sold with a code. */
export function perPlan<T>(make: (plan: ActivationPlanId) => T): Record<ActivationPlanId, T> {
  return Object.fromEntries(ACTIVATION_PLAN_IDS.map((plan) => [plan, make(plan)])) as Record<ActivationPlanId, T>;
}

/** The standard partner batch: 30 codes per Individual plan (90), no pack. */
export const DEFAULT_BATCH_COUNTS: Record<ActivationPlanId, number> = perPlan((plan) => (packSize(plan) === 1 ? 30 : 0));
export const MAX_CODES_PER_PLAN = 300;
/** As activation_create_batch checks it. */
export const MAX_CODES_PER_BATCH = 1000;

export const ACTIVATION_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const ACTIVATION_PREFIX = "MED";
export const CODE_BODY_LENGTH = 12;

export function isActivationPlanId(value: unknown): value is ActivationPlanId {
  return typeof value === "string" && (ACTIVATION_PLAN_IDS as readonly string[]).includes(value);
}

/** What was typed → the code's 12-character body: upper case, separators and spaces out, the MED prefix out (other characters kept, to be reported). */
export function codeBody(input: string): string {
  const clean = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return clean.length === ACTIVATION_PREFIX.length + CODE_BODY_LENGTH && clean.startsWith(ACTIVATION_PREFIX) ? clean.slice(ACTIVATION_PREFIX.length) : clean;
}

/** What the student is typing → the body so far: as codeBody, the MED prefix dropped once more than a body was typed, at most 12 characters. */
export function bodyFromInput(input: string): string {
  const clean = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const body = clean.length > CODE_BODY_LENGTH && clean.startsWith(ACTIVATION_PREFIX) ? clean.slice(ACTIVATION_PREFIX.length) : clean;
  return body.slice(0, CODE_BODY_LENGTH);
}

/** "ABCDEFGHJKMN" → "ABCD-EFGH-JKMN" (a partial body too). */
export function formatCodeBody(body: string): string {
  return (body.match(/.{1,4}/g) ?? []).join("-");
}

export function formatActivationCode(body: string): string {
  return `${ACTIVATION_PREFIX}-${formatCodeBody(body)}`;
}

/**
 * Where a printed ticket leads: the subscription page with its code already
 * typed (after signing in, if needed). Not `?code=`: the sign-in library reads
 * that name as a sign-in being finished.
 */
export function activationLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}/dashboard/billing?ticket=${encodeURIComponent(code)}`;
}

/**
 * Σ weight × value, the weights counted from the right of the full body (the
 * check character weighs 1, the first character 12). Modulo 31 — a prime —
 * every weight and every difference of two weights is invertible: a single
 * wrong character or any two swapped characters always change the sum.
 */
function weightedSum(chars: string, lastWeight: number): number {
  let sum = 0;
  for (let i = 0; i < chars.length; i += 1) sum += (chars.length - 1 - i + lastWeight) * ACTIVATION_ALPHABET.indexOf(chars.charAt(i));
  return sum;
}

/** The check character of an 11-character payload. */
export function checkCharacter(payload: string): string {
  const n = ACTIVATION_ALPHABET.length;
  return ACTIVATION_ALPHABET.charAt((n - (weightedSum(payload, 2) % n)) % n);
}

export function isChecksumValid(body: string): boolean {
  return weightedSum(body, 1) % ACTIVATION_ALPHABET.length === 0;
}

/** empty · partial (still typing) · foreign (a character no code has) · checksum (mistyped) · valid. */
export type CodeShape = "empty" | "partial" | "foreign" | "checksum" | "valid";

export function codeShape(body: string): CodeShape {
  if (!body) return "empty";
  if (/[^2-9A-HJKMNP-Z]/.test(body) || body.length > CODE_BODY_LENGTH) return "foreign";
  if (body.length < CODE_BODY_LENGTH) return "partial";
  return isChecksumValid(body) ? "valid" : "checksum";
}

// ─── Admin desk views ──────────────────────────────────────────────────────

export type ActivationCodeStatus = "available" | "redeemed" | "revoked";

export interface ActivationCounts {
  total: number;
  available: number;
  redeemed: number;
  revoked: number;
}

export function emptyCounts(): ActivationCounts {
  return { total: 0, available: 0, redeemed: 0, revoked: 0 };
}

export interface ActivationBatchView {
  id: string;
  name: string;
  partner: string;
  createdBy: string;
  createdAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
  totals: ActivationCounts;
  byPlan: Record<ActivationPlanId, ActivationCounts>;
}

export interface ActivationCodeView {
  id: string;
  batchId: string;
  code: string;
  plan: ActivationPlanId;
  seq: number;
  status: ActivationCodeStatus;
  createdAt: string;
  redeemedAt: string | null;
  redeemedBy: string | null;
  redeemedEmail: string | null;
  redeemedName: string | null;
  redeemedIp: string | null;
  redeemedUserAgent: string | null;
  previousPeriodEnd: string | null;
  newPeriodEnd: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
}

export interface ActivationDashboard {
  stats: ActivationCounts & { failedAttempts24h: number };
  batches: ActivationBatchView[];
  codes: ActivationCodeView[];
  /** More codes match than were returned. */
  truncated: boolean;
}
