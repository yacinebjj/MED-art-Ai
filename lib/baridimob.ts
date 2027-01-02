import { ACTIVATION_PLAN_LABELS, SINGLE_PLAN_IDS, activationPlanPrice, type SinglePlanId } from "@/lib/activation-codes";
import { formatDZD } from "@/lib/pricing";

/**
 * Paiement par BaridiMob — shapes and constants shared by the billing page,
 * the admin console and their API routes (types and plain values only: no
 * server import, safe in a client bundle).
 */

/**
 * The official BaridiMob account every student pays into (Algérie Poste RIP,
 * 20 digits): shown with a one-click copy on the billing page, and the only
 * destination the receipt check accepts (ripVerdict).
 */
export const BARIDIMOB_RIP = "00799999004006303227";

/** The three Individuel plans, exactly as sold by card and by activation code: 800 / 1 600 / 2 900 DA. */
export const BARIDIMOB_PLAN_IDS = SINGLE_PLAN_IDS;
export type BaridiPlanId = SinglePlanId;
export function isBaridiPlanId(value: unknown): value is BaridiPlanId {
  return typeof value === "string" && (BARIDIMOB_PLAN_IDS as readonly string[]).includes(value);
}

/** Under Vercel's 4.5 MB request cap; a larger photo is shrunk by the browser before it is sent. */
export const BARIDIMOB_MAX_BYTES = 4 * 1024 * 1024;
export const BARIDIMOB_MIMES = ["image/png", "image/jpeg", "image/webp"] as const;
export type BaridiMime = (typeof BARIDIMOB_MIMES)[number];

/**
 * The transfer reference printed on the BaridiMob receipt, as the student
 * copies it: upper case, letters and digits only (spaces, dashes and dots
 * dropped). One transfer can never back two receipts, however the picture
 * was re-saved or re-captured. Null when empty or not 4 to 40 characters.
 */
export function normalizeReference(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return clean.length >= 4 && clean.length <= 40 ? clean : null;
}

export type BaridiStatus = "pending" | "processing" | "activated" | "rejected" | "replaced";
export type FraudLevel = "clean" | "warning" | "suspicious";

/** One finding of the automatic check, worded for the admin (French). */
export interface ReceiptFlag {
  code: string;
  level: "danger" | "warning";
  label: string;
}

export function baridiPlanAmount(plan: BaridiPlanId): number {
  return activationPlanPrice(plan);
}

/**
 * What a validated receipt brought in: the amount recorded when it was sent
 * (today's price may change later), or the price of the plan the admin chose
 * to activate instead of the one declared.
 */
export function baridiPaidAmount(row: { plan: string | null; amount_da: number | string | null; activated_plan: string | null }): number {
  if (isBaridiPlanId(row.activated_plan) && row.activated_plan !== row.plan) return baridiPlanAmount(row.activated_plan);
  return Number(row.amount_da) || 0;
}

/** The tables of this payment are not there yet (20261216_baridimob_payments.sql has not run). */
export function isMissingSchema(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "42P01" || code === "42883" || code === "PGRST202" || code === "PGRST205";
}

export function baridiPlanLabel(plan: BaridiPlanId, language: "fr" | "en" = "fr"): string {
  return ACTIVATION_PLAN_LABELS[plan][language];
}

/** « 800 DA · 1 Mois » — the badge the admin and the student both see. */
export function baridiPlanBadge(plan: BaridiPlanId): string {
  return `${formatDZD(baridiPlanAmount(plan))} · ${ACTIVATION_PLAN_LABELS[plan].short}`;
}

/** A 20-digit RIP in groups of five, easy to read back: « 00799 99900 40063 03227 ». Anything else is shown as given. */
export function formatRip(rip: string): string {
  const digits = rip.replace(/\D/g, "");
  if (digits.length !== 20) return rip.trim();
  return digits.replace(/(\d{5})(?=\d)/g, "$1 ");
}

export type RipVerdict = "match" | "mismatch" | "unclear";

/**
 * Compares the destination read on a receipt with BARIDIMOB_RIP. A receipt
 * prints the full RIP, or only its end (CCP account and key: « 0040063032
 * clé 27 »), sometimes with hidden digits (« 007999990040****3227 »). Only a
 * readable difference is a mismatch: too few digits, or digits hidden in a
 * way that cannot be lined up, is « unclear » — never a false accusation.
 */
export function ripVerdict(raw: string | null | undefined): RipVerdict {
  if (typeof raw !== "string") return "unclear";
  const printed = raw.toUpperCase().replace(/[X•●∙·]/g, "*").replace(/[^0-9*]/g, "");
  const visible = printed.replace(/\*/g, "");
  if (!printed.includes("*")) {
    if (visible.replace(/^0+/, "").length < 10) return "unclear";
    return BARIDIMOB_RIP.endsWith(visible) ? "match" : "mismatch";
  }
  // Hidden digits: line both up from the right — only when nothing visible precedes a mask of unknown length.
  if (printed.length !== BARIDIMOB_RIP.length && /^[0-9]/.test(printed)) return "unclear";
  if (printed.length > BARIDIMOB_RIP.length || visible.length < 4) return "unclear";
  const offset = BARIDIMOB_RIP.length - printed.length;
  for (let i = 0; i < printed.length; i += 1) {
    if (printed[i] !== "*" && printed[i] !== BARIDIMOB_RIP[offset + i]) return "mismatch";
  }
  return "match";
}

/**
 * What the automatic reading found on the receipt (lib/baridimob-read.ts),
 * stored with it: status « done » (fields filled when printed), « failed »
 * (the model could not be reached: quota, timeout) or « off » (not set up).
 */
export interface BaridiReceiptRead {
  status: "done" | "failed" | "off";
  at: string;
  model?: string | null;
  /** It is a money-transfer receipt (BaridiMob / CCP). */
  receipt?: boolean | null;
  /** The receipt says the transfer succeeded (false: failed / pending). */
  success?: boolean | null;
  /** Destination RIP or account, as printed. */
  rip?: string | null;
  amount?: number | null;
  /** YYYY-MM-DD */
  date?: string | null;
  reference?: string | null;
  error?: string | null;
}

/** What the student's billing page knows about their latest receipt. */
export interface BaridiSubmissionView {
  id: string;
  status: BaridiStatus;
  plan: BaridiPlanId;
  amount: number;
  activatedPlan: BaridiPlanId | null;
  periodEnd: string | null;
  rejectReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface BaridiConfigResponse {
  success: boolean;
  available: boolean;
  account?: { rip: string; holder: string | null } | null;
  latest?: BaridiSubmissionView | null;
  prefill?: { firstName: string; lastName: string } | null;
}

/** One receipt in the admin queue. */
export interface BaridiAdminRow {
  id: string;
  userId: string;
  email: string | null;
  firstName: string;
  lastName: string;
  plan: BaridiPlanId;
  amount: number;
  reference: string | null;
  status: BaridiStatus;
  createdAt: string;
  receiptUrl: string | null;
  receiptMime: string;
  receiptBytes: number;
  width: number | null;
  height: number | null;
  fraudLevel: FraudLevel;
  flags: ReceiptFlag[];
  /** Automatic reading of the receipt; null while it runs (or if it never could). */
  read: BaridiReceiptRead | null;
  activatedPlan: BaridiPlanId | null;
  periodEnd: string | null;
  rejectReason: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  emailStatus: string | null;
}

export type BaridiAdminFilter = "pending" | "activated" | "rejected" | "all";

/**
 * Where a waiting receipt is shown in the admin queue:
 *  - ready: nothing wrong was found, and the receipt itself was read — paid
 *    into the official account, for exactly the price asked, with a reference.
 *    The admin still checks that the money arrived, then approves them together;
 *  - aside: the automatic check found something that does not add up;
 *  - check: everything else (not read, a detail to compare by eye).
 */
export type ReceiptLane = "ready" | "check" | "aside";

export function receiptLane(row: Pick<BaridiAdminRow, "status" | "fraudLevel" | "read" | "amount" | "reference">): ReceiptLane {
  if (row.fraudLevel === "suspicious") return "aside";
  const { read } = row;
  const clear =
    row.status === "pending" &&
    row.fraudLevel === "clean" &&
    read?.status === "done" &&
    read.receipt === true &&
    read.success !== false &&
    ripVerdict(read.rip) === "match" &&
    read.amount === row.amount &&
    Boolean(row.reference ?? read.reference);
  return clear ? "ready" : "check";
}

export interface BaridiAdminData {
  success: boolean;
  available: boolean;
  /** The SQL migration has not run yet. */
  missing?: "migration" | null;
  /** Receipts are read automatically (Gemini key present and not turned off). */
  autoRead?: boolean;
  rows: BaridiAdminRow[];
  counts: { pending: number; suspicious: number; activatedMonth: number; revenueMonth: number };
}
