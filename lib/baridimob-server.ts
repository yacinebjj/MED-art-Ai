import { randomUUID } from "crypto";
import { waitUntil } from "@vercel/functions";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { activateSubscription } from "@/lib/subscription";
import { logActivity } from "@/lib/activity-log";
import { isEmailConfigured, sendEmail } from "@/lib/email/resend";
import { baridimobActivatedEmail, baridimobRejectedEmail } from "@/lib/email/templates";
import { PLANS, formatDZD } from "@/lib/pricing";
import { levelOf, scanReceipt, sha256Hex } from "@/lib/baridimob-forensics";
import { autoReadEnabled, readFlags, readReceiptImage } from "@/lib/baridimob-read";
import { removeStorageObjects } from "@/lib/storage-cleanup";
import {
  BARIDIMOB_RIP,
  baridiPaidAmount,
  baridiPlanAmount,
  baridiPlanLabel,
  isBaridiPlanId,
  isMissingSchema,
  normalizeReference,
  type BaridiAdminData,
  type BaridiAdminFilter,
  type BaridiAdminRow,
  type BaridiPlanId,
  type BaridiReceiptRead,
  type BaridiStatus,
  type BaridiSubmissionView,
  type FraudLevel,
  type ReceiptFlag,
} from "@/lib/baridimob";

/**
 * Server side of « Payer par BaridiMob » (supabase/migrations/20261216_baridimob_payments.sql).
 * Students send a receipt (app/api/billing/baridimob); the admin activates or
 * rejects it (app/api/admin/baridimob). Only the service role touches the
 * table and the private bucket. Activation goes through activateSubscription
 * with the grant key « baridimob:<id> »: idempotent, it stacks on a running
 * plan like a card payment, and a receipt can never activate twice.
 */

export const BARIDIMOB_BUCKET = "baridimob-receipts";
const TABLE = "baridimob_payments";
const GRANT_PREFIX = "baridimob:";
/** An activation that died mid-way (function killed) may be taken over after this long; the ledger makes the retry safe. */
const STALE_CLAIM_MS = 2 * 60 * 1000;
/** Signed receipt links handed to the admin console. */
const SIGNED_URL_SECONDS = 10 * 60;
const EMAIL_TIMEOUT_MS = 8000;
/** The receipt form on the billing page (components/billing/BaridiMobPanel.tsx). */
const RESUBMIT_PATH = "/dashboard/billing#payer-baridimob";

const VIEW_COLUMNS = "id, status, plan, amount_da, activated_plan, period_end, reject_reason, created_at, reviewed_at";
const ADMIN_COLUMNS =
  "id, user_id, email, first_name, last_name, plan, amount_da, reference, status, created_at, receipt_path, receipt_mime, receipt_bytes, receipt_width, receipt_height, fraud_level, fraud_flags, receipt_read, activated_plan, period_end, reject_reason, reviewed_by, reviewed_at, email_status, claimed_at";

interface ViewRow {
  id: string;
  status: BaridiStatus;
  plan: string;
  amount_da: number;
  activated_plan: string | null;
  period_end: string | null;
  reject_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
}

interface AdminDbRow extends ViewRow {
  user_id: string;
  email: string | null;
  first_name: string;
  last_name: string;
  reference: string | null;
  receipt_path: string;
  receipt_mime: string;
  receipt_bytes: number;
  receipt_width: number | null;
  receipt_height: number | null;
  fraud_level: FraudLevel;
  fraud_flags: unknown;
  receipt_read: unknown;
  reviewed_by: string | null;
  email_status: string | null;
  claimed_at: string | null;
}

interface MatchRow {
  id: string;
  user_id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  status: BaridiStatus;
  created_at: string;
  receipt_sha256: string;
  reference: string | null;
  receipt_read: unknown;
  reject_reason: string | null;
}

const MATCH_COLUMNS = "id, user_id, email, first_name, last_name, status, created_at, receipt_sha256, reference, receipt_read, reject_reason";

export class BaridiError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    /** « duplicate »: the admin may go ahead all the same, knowingly. */
    readonly code?: "duplicate"
  ) {
    super(message);
    this.name = "BaridiError";
  }
}

/** The official account students pay into; the holder's name (optional env BARIDIMOB_HOLDER) helps them check it in BaridiMob. */
export function baridiAccount(): { rip: string; holder: string | null } {
  const holder = (process.env.BARIDIMOB_HOLDER ?? "").trim();
  return { rip: BARIDIMOB_RIP, holder: holder ? holder.slice(0, 120) : null };
}

function asPlan(value: unknown, fallback: BaridiPlanId = "individual_monthly"): BaridiPlanId {
  return isBaridiPlanId(value) ? value : fallback;
}

function viewOf(row: ViewRow): BaridiSubmissionView {
  return {
    id: row.id,
    status: row.status,
    plan: asPlan(row.plan),
    amount: row.amount_da,
    activatedPlan: isBaridiPlanId(row.activated_plan) ? row.activated_plan : null,
    periodEnd: row.period_end,
    rejectReason: row.reject_reason,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at,
  };
}

/** A stored reading, re-checked field by field (jsonb written by this module, never trusted blindly). */
function readOf(value: unknown): BaridiReceiptRead | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (raw.status !== "done" && raw.status !== "failed" && raw.status !== "off") return null;
  const text = (field: unknown, max: number) => (typeof field === "string" && field ? field.slice(0, max) : null);
  const bool = (field: unknown) => (typeof field === "boolean" ? field : null);
  return {
    status: raw.status,
    at: text(raw.at, 40) ?? "",
    model: text(raw.model, 60),
    receipt: bool(raw.receipt),
    success: bool(raw.success),
    rip: text(raw.rip, 48),
    amount: typeof raw.amount === "number" && Number.isFinite(raw.amount) ? raw.amount : null,
    date: text(raw.date, 10),
    reference: text(raw.reference, 40),
    error: text(raw.error, 60),
  };
}

const LONG_DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });

function fmtWhen(iso: string): string {
  const at = Date.parse(iso);
  return Number.isFinite(at) ? LONG_DATE.format(at) : iso;
}

/** « Amina Benali (amina@…) » — who sent the receipt a new one duplicates. */
function whoOf(match: MatchRow): string {
  const name = [match.first_name, match.last_name].filter(Boolean).join(" ").trim();
  if (name && match.email) return `${name} (${match.email})`;
  return name || match.email || "un autre compte";
}

/* ─── student ───────────────────────────────────────────────────────────── */

/** The student's latest receipt (a replaced one never shows). `missing`: the migration has not run yet. */
export async function latestSubmission(userId: string): Promise<{ view: BaridiSubmissionView | null; missing: boolean }> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select(VIEW_COLUMNS)
    .eq("user_id", userId)
    .neq("status", "replaced")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    if (isMissingSchema(error)) return { view: null, missing: true };
    throw error;
  }
  return { view: data ? viewOf(data as ViewRow) : null, missing: false };
}

export interface SubmitInput {
  userId: string;
  email: string | null;
  firstName: string;
  lastName: string;
  plan: BaridiPlanId;
  bytes: Uint8Array;
  /** Transfer reference typed by the student (normalizeReference), checked against every other receipt. */
  reference: string | null;
  /** The browser had to shrink or convert the original (over 4 MB, HEIC…): its metadata could not be checked. */
  recompressed: boolean;
  replace: boolean;
}

export type SubmitOutcome =
  | { ok: true; view: BaridiSubmissionView }
  | { ok: false; reason: "format" | "dimensions" | "pending" | "processing" | "missing" | "storage" | "server" };

/**
 * Earlier receipts with the same file (SHA-256 of the bytes) or the same
 * transfer reference — two indexed lookups in one request. A re-saved or
 * re-captured picture changes the file, never the reference printed on it.
 */
async function matchesFor(sha256: string | null, reference: string | null): Promise<MatchRow[]> {
  // Plain [0-9a-f] / [A-Z0-9] values only: safe inside a PostgREST filter. The reference is looked up
  // both as typed by students and as read on their receipts.
  const parts = [
    ...(sha256 ? [`receipt_sha256.eq.${sha256}`] : []),
    ...(reference ? [`reference.eq.${reference}`, `receipt_read->>reference.eq.${reference}`] : []),
  ];
  if (!parts.length) return [];
  const filter = parts.join(",");
  const { data, error } = await getSupabaseAdmin().from(TABLE).select(MATCH_COLUMNS).or(filter).order("created_at", { ascending: false }).limit(20);
  if (error) {
    if (!isMissingSchema(error)) console.error("[baridimob] matches:", error.message);
    return [];
  }
  return (data ?? []) as MatchRow[];
}

/** Duplicate / reuse findings, one line per kind (the latest match named, the others counted). */
function duplicateFlags(matches: MatchRow[], userId: string, sha256: string | null, reference: string | null): ReceiptFlag[] {
  const found = new Map<string, { flag: ReceiptFlag; more: number }>();
  const add = (code: string, level: ReceiptFlag["level"], label: string) => {
    const seen = found.get(code);
    if (seen) seen.more += 1;
    else found.set(code, { flag: { code, level, label }, more: 0 });
  };
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i];
    const sameFile = sha256 !== null && match.receipt_sha256 === sha256;
    const sameReference = reference !== null && (match.reference === reference || readOf(match.receipt_read)?.reference === reference);
    const when = fmtWhen(match.created_at);
    if (match.user_id !== userId) {
      if (sameFile) add("dup_exact", "danger", `Fichier identique au reçu envoyé par ${whoOf(match)} le ${when}.`);
      else if (sameReference) add("dup_reference", "danger", `Référence ${reference} déjà déclarée par ${whoOf(match)} le ${when} : un virement ne paie qu'un seul compte.`);
    } else if (match.status === "activated") {
      if (sameFile) add("reused", "danger", `Ce même fichier a déjà servi à activer un abonnement (reçu du ${when}).`);
      else if (sameReference) add("reused_reference", "danger", `Cette référence a déjà servi à activer un abonnement (reçu du ${when}).`);
    } else if (match.status === "rejected") {
      const motive = match.reject_reason ? ` (motif : ${match.reject_reason})` : "";
      if (sameFile) add("reused_rejected", "danger", `Ce même fichier avait déjà été refusé le ${when}${motive}.`);
      else if (sameReference) add("resent_rejected", "warning", `Même référence qu'un reçu refusé le ${when}${motive} : nouvel envoi du même virement.`);
    }
    // The student's own pending / replaced receipts: a re-upload, not a fraud.
  }
  const flags: ReceiptFlag[] = [];
  found.forEach(({ flag, more }) => flags.push(more ? { ...flag, label: `${flag.label} (+${more} autre${more > 1 ? "s" : ""})` } : flag));
  return flags;
}

async function ensureBucket(): Promise<void> {
  try {
    await getSupabaseAdmin().storage.createBucket(BARIDIMOB_BUCKET, {
      public: false,
      fileSizeLimit: 5 * 1024 * 1024,
      allowedMimeTypes: ["image/png", "image/jpeg", "image/webp"],
    });
  } catch {
    /* already there */
  }
}

async function uploadReceipt(path: string, bytes: Uint8Array, mime: string): Promise<boolean> {
  const storage = getSupabaseAdmin().storage.from(BARIDIMOB_BUCKET);
  const body = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { error } = await storage.upload(path, body, { contentType: mime, upsert: false, cacheControl: "3600" });
    if (!error) return true;
    console.error("[baridimob] upload:", error.message);
    if (attempt === 0 && /not.?found|bucket/i.test(error.message)) await ensureBucket();
    else if (attempt === 0) continue;
  }
  return false;
}

async function removeReceipt(path: string): Promise<void> {
  try {
    await getSupabaseAdmin().storage.from(BARIDIMOB_BUCKET).remove([path]);
  } catch {
    /* an orphan file in a private bucket harms no one */
  }
}

/**
 * A deleted account (lib/account-deletion.ts). Its validated payments stay
 * whole, for accounting. Of its other receipts only the fingerprint and the
 * reference stay, without the picture, the name or the e-mail: that is what
 * keeps one transfer from paying two accounts. Returns false when something
 * was left behind.
 */
export async function forgetUnpaidReceipts(userId: string): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const unpaid = ["rejected", "replaced"];
  const { data, error } = await supabase.from(TABLE).select("receipt_path").eq("user_id", userId).in("status", unpaid);
  if (error) return isMissingSchema(error);
  if ((data ?? []).length === 0) return true;
  const files = await removeStorageObjects(supabase, BARIDIMOB_BUCKET, (data as { receipt_path: string }[]).map((row) => row.receipt_path));
  const { error: notErased } = await supabase
    .from(TABLE)
    .update({ email: null, first_name: "Compte", last_name: "supprimé", updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .in("status", unpaid);
  if (notErased) console.error("[baridimob] forget:", notErased.message);
  return files.complete && !notErased;
}

export async function submitReceipt(input: SubmitInput): Promise<SubmitOutcome> {
  const scan = scanReceipt(input.bytes);
  if (!scan) return { ok: false, reason: "format" };
  const { width, height, mime } = scan.facts;
  if (Math.min(width, height) < 100 || Math.max(width, height) > 12000) return { ok: false, reason: "dimensions" };

  const sha256 = sha256Hex(input.bytes);
  const reference = normalizeReference(input.reference);
  const supabase = getSupabaseAdmin();

  const [matches, rejected] = await Promise.all([
    matchesFor(sha256, reference),
    supabase.from(TABLE).select("id", { count: "exact", head: true }).eq("user_id", input.userId).eq("status", "rejected"),
  ]);
  const flags = [...duplicateFlags(matches, input.userId, sha256, reference), ...scan.flags];
  if (input.recompressed) {
    flags.push({ code: "recompressed", level: "warning", label: "Converti par le navigateur avant l'envoi (photo lourde ou HEIC) : métadonnées d'origine non vérifiables." });
  }
  const rejectedCount = rejected.count ?? 0;
  if (rejectedCount > 0) {
    flags.push({ code: "prior_rejections", level: "warning", label: `${rejectedCount} reçu${rejectedCount > 1 ? "s" : ""} déjà refusé${rejectedCount > 1 ? "s" : ""} pour ce compte.` });
  }

  const id = randomUUID();
  const extension = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const path = `${input.userId}/${id}.${extension}`;
  if (!(await uploadReceipt(path, input.bytes, mime))) return { ok: false, reason: "storage" };

  const amount = baridiPlanAmount(input.plan);
  const { data, error } = await supabase.rpc("baridimob_submit", {
    p_id: id,
    p_user_id: input.userId,
    p_email: input.email,
    p_first_name: input.firstName,
    p_last_name: input.lastName,
    p_plan: input.plan,
    p_amount: amount,
    p_path: path,
    p_mime: mime,
    p_bytes: input.bytes.byteLength,
    p_width: width,
    p_height: height,
    p_sha256: sha256,
    p_reference: reference,
    p_level: levelOf(flags),
    p_flags: flags,
    p_replace: input.replace,
  });
  if (error) {
    await removeReceipt(path);
    if (isMissingSchema(error)) return { ok: false, reason: "missing" };
    // Two sends racing past the lock (unique index): the other one won.
    if ((error as { code?: string }).code === "23505") return { ok: false, reason: "pending" };
    console.error("[baridimob] submit:", error.message);
    return { ok: false, reason: "server" };
  }
  const outcome = (data ?? {}) as { ok?: boolean; reason?: string };
  if (!outcome.ok) {
    await removeReceipt(path);
    return { ok: false, reason: outcome.reason === "processing" ? "processing" : "pending" };
  }

  logActivity(input.userId, "baridimob_submit", { plan: input.plan, amount, level: levelOf(flags) });
  if (autoReadEnabled()) {
    // The student gets their answer now; the reading lands in the admin queue a few seconds later.
    const task = applyReceiptRead({ id, userId: input.userId, plan: input.plan, typedReference: reference, bytes: input.bytes, mime }).catch((error) => {
      console.error("[baridimob] read:", error instanceof Error ? error.message : error);
    });
    try {
      waitUntil(task);
    } catch {
      /* outside Vercel the promise simply runs on */
    }
  }
  const now = new Date().toISOString();
  return {
    ok: true,
    view: { id, status: "pending", plan: input.plan, amount, activatedPlan: null, periodEnd: null, rejectReason: null, createdAt: now, reviewedAt: null },
  };
}

interface ReadTarget {
  id: string;
  userId: string;
  plan: BaridiPlanId;
  typedReference: string | null;
  bytes: Uint8Array;
  mime: string;
}

/**
 * Reads the receipt (one model call), adds what it shows to the receipt's
 * findings — destination RIP, amount, date, and the printed reference checked
 * against every other receipt — and stores the reading. A new reading
 * replaces the previous one's findings (codes « read_… »), nothing else.
 */
async function applyReceiptRead(target: ReadTarget): Promise<AdminDbRow | null> {
  const read = await readReceiptImage(target.bytes, target.mime);
  const found = readFlags(read, target.plan, target.typedReference);
  if (read.status === "done" && read.reference && read.reference !== target.typedReference) {
    const matches = (await matchesFor(null, read.reference)).filter((match) => match.id !== target.id);
    const duplicates = duplicateFlags(matches, target.userId, null, read.reference);
    for (let i = 0; i < duplicates.length; i += 1) found.push({ ...duplicates[i], code: `read_${duplicates[i].code}` });
  }
  const supabase = getSupabaseAdmin();
  const current = await supabase.from(TABLE).select("fraud_flags").eq("id", target.id).maybeSingle();
  if (current.error || !current.data) {
    if (current.error) console.error("[baridimob] read row:", current.error.message);
    return null;
  }
  const flags = [...flagsOf((current.data as { fraud_flags: unknown }).fraud_flags).filter((flag) => !flag.code.startsWith("read_")), ...found];
  const { data, error } = await supabase
    .from(TABLE)
    .update({ receipt_read: read, fraud_flags: flags, fraud_level: levelOf(flags), updated_at: new Date().toISOString() })
    .eq("id", target.id)
    .select(ADMIN_COLUMNS)
    .maybeSingle();
  if (error) {
    console.error("[baridimob] read save:", error.message);
    return null;
  }
  return (data as AdminDbRow | null) ?? null;
}

/* ─── admin ─────────────────────────────────────────────────────────────── */

function flagsOf(value: unknown): ReceiptFlag[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is ReceiptFlag => Boolean(item) && typeof (item as ReceiptFlag).label === "string" && typeof (item as ReceiptFlag).code === "string")
    .map((item) => ({ code: item.code, level: item.level === "danger" ? "danger" : "warning", label: item.label }));
}

function adminRowOf(row: AdminDbRow, url: string | null): BaridiAdminRow {
  return {
    id: row.id,
    userId: row.user_id,
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    plan: asPlan(row.plan),
    amount: row.amount_da,
    reference: row.reference ?? null,
    status: row.status,
    createdAt: row.created_at,
    receiptUrl: url,
    receiptMime: row.receipt_mime,
    receiptBytes: row.receipt_bytes,
    width: row.receipt_width,
    height: row.receipt_height,
    fraudLevel: row.fraud_level,
    flags: flagsOf(row.fraud_flags),
    read: readOf(row.receipt_read),
    activatedPlan: isBaridiPlanId(row.activated_plan) ? row.activated_plan : null,
    periodEnd: row.period_end,
    rejectReason: row.reject_reason,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    emailStatus: row.email_status,
  };
}

async function signedUrls(paths: string[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (!paths.length) return urls;
  try {
    const { data, error } = await getSupabaseAdmin().storage.from(BARIDIMOB_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
    if (error) throw error;
    for (let i = 0; i < (data ?? []).length; i += 1) {
      const item = data[i];
      if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
    }
  } catch (error) {
    console.error("[baridimob] signed urls:", error instanceof Error ? error.message : error);
  }
  return urls;
}

/** First instant of the current month in Algiers (UTC+1, no daylight saving). */
function algiersMonthStart(now = Date.now()): string {
  const local = new Date(now + 3_600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - 3_600_000).toISOString();
}

const EMPTY_COUNTS: BaridiAdminData["counts"] = { pending: 0, suspicious: 0, activatedMonth: 0, revenueMonth: 0 };

export async function loadBaridiAdmin(filter: BaridiAdminFilter): Promise<BaridiAdminData> {
  const supabase = getSupabaseAdmin();
  let query = supabase.from(TABLE).select(ADMIN_COLUMNS);
  if (filter === "pending") query = query.in("status", ["pending", "processing"]).order("created_at", { ascending: true }).limit(150);
  else if (filter === "activated") query = query.eq("status", "activated").order("reviewed_at", { ascending: false }).limit(80);
  else if (filter === "rejected") query = query.eq("status", "rejected").order("reviewed_at", { ascending: false }).limit(80);
  else query = query.neq("status", "replaced").order("created_at", { ascending: false }).limit(100);

  const monthStart = algiersMonthStart();
  const [list, pending, suspicious, month] = await Promise.all([
    query,
    supabase.from(TABLE).select("id", { count: "exact", head: true }).in("status", ["pending", "processing"]),
    supabase.from(TABLE).select("id", { count: "exact", head: true }).in("status", ["pending", "processing"]).eq("fraud_level", "suspicious"),
    supabase.from(TABLE).select("plan, amount_da, activated_plan").eq("status", "activated").gte("reviewed_at", monthStart).limit(5000),
  ]);
  if (list.error) {
    if (isMissingSchema(list.error)) return { success: true, available: false, missing: "migration", autoRead: autoReadEnabled(), rows: [], counts: EMPTY_COUNTS };
    throw list.error;
  }
  const rows = (list.data ?? []) as AdminDbRow[];
  const urls = await signedUrls(rows.map((row) => row.receipt_path));
  const monthRows = (month.data ?? []) as Array<{ plan: string; amount_da: number; activated_plan: string | null }>;
  return {
    success: true,
    available: true,
    missing: null,
    autoRead: autoReadEnabled(),
    rows: rows.map((row) => adminRowOf(row, urls.get(row.receipt_path) ?? null)),
    counts: {
      pending: pending.count ?? 0,
      suspicious: suspicious.count ?? 0,
      activatedMonth: monthRows.length,
      revenueMonth: monthRows.reduce((sum, row) => sum + baridiPaidAmount(row), 0),
    },
  };
}

/** The nav badge of the admin console: two head counts, no rows, no signed links. */
export async function baridiSummary(): Promise<{ success: true; available: boolean; pending: number; suspicious: number }> {
  const supabase = getSupabaseAdmin();
  const [pending, suspicious] = await Promise.all([
    supabase.from(TABLE).select("id", { count: "exact", head: true }).in("status", ["pending", "processing"]),
    supabase.from(TABLE).select("id", { count: "exact", head: true }).in("status", ["pending", "processing"]).eq("fraud_level", "suspicious"),
  ]);
  if (pending.error) {
    if (isMissingSchema(pending.error)) return { success: true, available: false, pending: 0, suspicious: 0 };
    throw pending.error;
  }
  return { success: true, available: true, pending: pending.count ?? 0, suspicious: suspicious.count ?? 0 };
}

async function readRow(id: string): Promise<AdminDbRow | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select(ADMIN_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return (data as AdminDbRow | null) ?? null;
}

/** Why an action found nothing to act on. */
function refusal(row: AdminDbRow | null): BaridiError {
  if (!row) return new BaridiError("Reçu introuvable — actualise la liste.", 404);
  switch (row.status) {
    case "activated":
      return new BaridiError("Ce reçu a déjà été activé.", 409);
    case "rejected":
      return new BaridiError("Ce reçu a déjà été refusé.", 409);
    case "replaced":
      return new BaridiError("L'étudiant a remplacé ce reçu par un nouveau — actualise la liste.", 409);
    default:
      return new BaridiError("Activation déjà en cours pour ce reçu — patiente quelques secondes puis actualise.", 409);
  }
}

/**
 * Takes the receipt for this admin: pending → processing in one conditional
 * update (two clicks, two admins: one wins). An activation that died mid-way
 * (processing for over 2 minutes) is taken over — with the plan it started
 * with, so the ledger key always means the same grant.
 */
async function claim(id: string, plan: BaridiPlanId, admin: string): Promise<{ row: AdminDbRow; plan: BaridiPlanId } | null> {
  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();
  const fresh = await supabase
    .from(TABLE)
    .update({ status: "processing", claimed_at: now, activated_plan: plan, reviewed_by: admin, updated_at: now })
    .eq("id", id)
    .eq("status", "pending")
    .select(ADMIN_COLUMNS)
    .maybeSingle();
  if (fresh.error) throw fresh.error;
  if (fresh.data) return { row: fresh.data as AdminDbRow, plan };
  const staleBefore = new Date(Date.now() - STALE_CLAIM_MS).toISOString();
  const stale = await supabase
    .from(TABLE)
    .update({ claimed_at: now, reviewed_by: admin, updated_at: now })
    .eq("id", id)
    .eq("status", "processing")
    .lt("claimed_at", staleBefore)
    .select(ADMIN_COLUMNS)
    .maybeSingle();
  if (stale.error) throw stale.error;
  if (!stale.data) return null;
  const row = stale.data as AdminDbRow;
  return { row, plan: asPlan(row.activated_plan, plan) };
}

function withTimeout<T>(task: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([task, new Promise<T>((resolve) => (timer = setTimeout(() => resolve(fallback), ms)))]).finally(() => clearTimeout(timer));
}

export interface EmailReport {
  ok: boolean;
  status: string;
}

async function sendActivationEmail(row: AdminDbRow, plan: BaridiPlanId, periodEnd: string | null, origin: string, retry: boolean): Promise<EmailReport> {
  if (!row.email) return { ok: false, status: "no_email" };
  if (!isEmailConfigured()) return { ok: false, status: "not_configured" };
  const rendered = baridimobActivatedEmail({
    firstName: row.first_name?.trim().split(/\s+/)[0] || null,
    planLabel: baridiPlanLabel(plan),
    amountLabel: formatDZD(baridiPlanAmount(plan)),
    periodEnd,
    features: PLANS[plan].features,
    appUrl: (process.env.APP_URL || origin).replace(/\/+$/, ""),
  });
  const result = await withTimeout(
    sendEmail({
      to: row.email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: retry ? `baridimob-${row.id}-${Date.now()}` : `baridimob-${row.id}`,
      tag: "baridimob_activated",
    }),
    EMAIL_TIMEOUT_MS,
    { ok: false as const, reason: "timeout" }
  );
  return result.ok ? { ok: true, status: "sent" } : { ok: false, status: `failed:${result.reason}`.slice(0, 120) };
}

async function sendRejectionEmail(row: AdminDbRow, origin: string): Promise<EmailReport> {
  if (!row.email) return { ok: false, status: "no_email" };
  if (!isEmailConfigured()) return { ok: false, status: "not_configured" };
  const rendered = baridimobRejectedEmail({
    firstName: row.first_name?.trim().split(/\s+/)[0] || null,
    planLabel: baridiPlanLabel(asPlan(row.plan)),
    amountLabel: formatDZD(row.amount_da),
    reason: row.reject_reason,
    resubmitUrl: `${(process.env.APP_URL || origin).replace(/\/+$/, "")}${RESUBMIT_PATH}`,
  });
  const result = await withTimeout(
    sendEmail({
      to: row.email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: `baridimob-rejected-${row.id}`,
      tag: "baridimob_rejected",
    }),
    EMAIL_TIMEOUT_MS,
    { ok: false as const, reason: "timeout" }
  );
  return result.ok ? { ok: true, status: "sent" } : { ok: false, status: `failed:${result.reason}`.slice(0, 120) };
}

/** The refusal on the student's own devices. Background only, loaded on demand: a missing push setup or a dead subscription is logged, nothing more. */
function pushRejection(row: AdminDbRow): void {
  const task = import("@/lib/push/dispatch")
    .then(({ dispatchPushToUser }) =>
      dispatchPushToUser(row.user_id, {
        title: "Reçu BaridiMob non validé",
        body: row.reject_reason ? `Motif : ${row.reject_reason} — envoie un nouveau reçu.` : "Envoie un nouveau reçu depuis ta page Abonnement.",
        url: RESUBMIT_PATH,
      })
    )
    .catch((error) => console.warn("[baridimob] notification de refus non envoyée:", error instanceof Error ? error.message : error));
  try {
    waitUntil(task);
  } catch {
    /* outside Vercel the promise simply runs on */
  }
}

async function recordEmail(id: string, report: EmailReport): Promise<void> {
  const { error } = await getSupabaseAdmin().from(TABLE).update({ email_status: report.status, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) console.error("[baridimob] email status:", error.message);
}

export interface ActionResult {
  row: BaridiAdminRow;
  email?: EmailReport;
  /** The plan actually activated (a resumed activation keeps the plan it started with). */
  plan?: BaridiPlanId;
}

/**
 * The same transfer, already used: another receipt with the same file or the
 * same reference that was activated (or is being activated) in the meantime.
 * The findings stored with a receipt date from when it was sent; this looks
 * again at the moment that counts.
 */
async function alreadyPaidFor(id: string): Promise<MatchRow | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("status, receipt_sha256, reference, receipt_read").eq("id", id).maybeSingle();
  if (error) throw error;
  const row = data as Pick<MatchRow, "status" | "receipt_sha256" | "reference" | "receipt_read"> | null;
  // Anything but a receipt still waiting is not a new activation: `claim` answers for it.
  if (row?.status !== "pending") return null;
  const references = [...new Set([row.reference, readOf(row.receipt_read)?.reference ?? null])];
  const found = await Promise.all(references.map((reference, i) => matchesFor(i === 0 ? row.receipt_sha256 : null, normalizeReference(reference))));
  return found.flat().find((match) => match.id !== id && (match.status === "activated" || match.status === "processing")) ?? null;
}

/** `force`: the admin was shown the duplicate and keeps the last word. */
export async function activateReceipt(id: string, wanted: BaridiPlanId, admin: string, origin: string, force = false): Promise<ActionResult> {
  const twin = force ? null : await alreadyPaidFor(id);
  if (twin) {
    throw new BaridiError(`Ce virement a déjà activé un abonnement : même reçu ou même référence que ${whoOf(twin)}, le ${fmtWhen(twin.created_at)}. Rien n'a été activé.`, 409, "duplicate");
  }
  const claimed = await claim(id, wanted, admin);
  if (!claimed) throw refusal(await readRow(id));
  const { row, plan } = claimed;
  const supabase = getSupabaseAdmin();

  try {
    await activateSubscription({ userId: row.user_id, email: row.email ?? undefined, plan, chargilyCheckoutId: `${GRANT_PREFIX}${row.id}` });
  } catch (error) {
    console.error("[baridimob] activation:", error instanceof Error ? error.message : error);
    const release = await supabase
      .from(TABLE)
      .update({ status: "pending", claimed_at: null, activated_plan: null, reviewed_by: null, updated_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("status", "processing");
    if (release.error) console.error("[baridimob] release:", release.error.message);
    throw new BaridiError("L'activation n'a pas abouti (base de données) — rien n'a été activé, réessaie.", 502);
  }

  const sub = await supabase.from("subscriptions").select("period_end").eq("user_id", row.user_id).maybeSingle();
  const periodEnd = (sub.data as { period_end: string | null } | null)?.period_end ?? null;
  const now = new Date().toISOString();
  const done = await supabase
    .from(TABLE)
    .update({ status: "activated", activated_plan: plan, period_end: periodEnd, reviewed_by: admin, reviewed_at: now, claimed_at: null, updated_at: now })
    .eq("id", row.id)
    .eq("status", "processing")
    .select(ADMIN_COLUMNS)
    .maybeSingle();
  if (done.error || !done.data) {
    // The plan IS active (ledger); only the receipt's own status lagged. A retry finishes it without granting twice.
    console.error("[baridimob] finalize:", done.error?.message ?? "row moved");
    throw new BaridiError("Abonnement activé, mais le reçu n'a pas pu être marqué « activé » — clique à nouveau dans 2 minutes pour terminer (aucune double activation possible).", 502);
  }

  logActivity(row.user_id, "baridimob_activated", { plan, amount: baridiPlanAmount(plan), by: admin });
  const email = await sendActivationEmail(row, plan, periodEnd, origin, false);
  await recordEmail(row.id, email);
  const final = { ...(done.data as AdminDbRow), email_status: email.status };
  return { row: adminRowOf(final, null), email, plan };
}

export async function rejectReceipt(id: string, reason: string, admin: string, origin: string): Promise<ActionResult> {
  const now = new Date().toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .update({ status: "rejected", reject_reason: reason || null, reviewed_by: admin, reviewed_at: now, claimed_at: null, updated_at: now })
    .eq("id", id)
    .eq("status", "pending")
    .select(ADMIN_COLUMNS)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw refusal(await readRow(id));
  const row = data as AdminDbRow;
  logActivity(row.user_id, "baridimob_rejected", { reason: reason || null, by: admin });
  // The refusal stands. Telling the student comes after it: whatever fails there is reported to the admin, never thrown.
  pushRejection(row);
  const email = await sendRejectionEmail(row, origin).catch((error): EmailReport => {
    console.error("[baridimob] rejection e-mail:", error instanceof Error ? error.message : error);
    return { ok: false, status: "failed:unexpected" };
  });
  await recordEmail(row.id, email).catch(() => undefined);
  return { row: adminRowOf({ ...row, email_status: email.status }, null), email };
}

export async function resendActivationEmail(id: string, origin: string): Promise<ActionResult> {
  const row = await readRow(id);
  if (!row || row.status !== "activated") throw new BaridiError("Seul un reçu activé peut renvoyer l'e-mail de confirmation.", 409);
  const plan = asPlan(row.activated_plan, asPlan(row.plan));
  const email = await sendActivationEmail(row, plan, row.period_end, origin, true);
  await recordEmail(row.id, email);
  return { row: adminRowOf({ ...row, email_status: email.status }, null), email };
}

/** « Relire le reçu » — one more model call, on the admin's click only (a reading that failed or a doubt). */
export async function rereadReceipt(id: string): Promise<ActionResult> {
  if (!autoReadEnabled()) throw new BaridiError("Lecture automatique désactivée : clé Gemini absente ou BARIDIMOB_AUTO_READ=off.", 409);
  const row = await readRow(id);
  if (!row) throw refusal(null);
  const file = await getSupabaseAdmin().storage.from(BARIDIMOB_BUCKET).download(row.receipt_path);
  if (file.error || !file.data) throw new BaridiError("Fichier du reçu introuvable dans le stockage.", 404);
  const updated = await applyReceiptRead({
    id: row.id,
    userId: row.user_id,
    plan: asPlan(row.plan),
    typedReference: row.reference,
    bytes: new Uint8Array(await file.data.arrayBuffer()),
    mime: row.receipt_mime,
  });
  if (!updated) throw new BaridiError("Lecture impossible pour le moment — réessaie dans un instant.", 502);
  return { row: adminRowOf(updated, null) };
}
