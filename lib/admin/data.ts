import { waitUntil } from "@vercel/functions";
import type { User } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { dailyGenerationCeiling } from "@/lib/platform-spend-guard";
import { isBillingAdmin } from "@/lib/billing-pools";
import { ensureSubscriptionRow } from "@/lib/subscription";
import { PLANS, type PlanId } from "@/lib/pricing";
import { activationPlanPrice, isActivationPlanId } from "@/lib/activation-codes";
import { baridiPaidAmount, type BaridiStatus } from "@/lib/baridimob";
import { logActivity } from "@/lib/activity-log";
import { activityInfo, labToolLabel, type ActivityGroup } from "@/lib/activity-kinds";
import {
  FILIERE_LABEL,
  type BillingEntry,
  type DeviceKind,
  type FeedItem,
  type Filiere,
  type JournalEntry,
  type LiveData,
  type OverviewData,
  type PayStatus,
  type PaymentEntry,
  type PaymentsData,
  type RadarContact,
  type RadarData,
  type RadarSharing,
  type RevenueBy,
  type StudentDetail,
  type StudentRow,
  type StudentsData,
  type YearOption,
} from "@/lib/admin/types";

/**
 * Data layer of the /admin command center. Server only, service_role only,
 * and only ever reached through requireAdmin() (lib/admin/guard.ts).
 *
 * Every read is defensive: a missing table (migration not applied yet) or a
 * failing secondary query degrades one panel, never the whole console.
 */

const db = () => getSupabaseAdmin();

export const DAY_MS = 86_400_000;
/** Algeria is UTC+1 all year round (no DST). */
const ALGIERS_OFFSET_MS = 3_600_000;
const PAGE = 1000;
const ONLINE_WINDOW_MS = 15 * 60_000;
const CORE_TTL_MS = 30_000;

// ─── small helpers ───────────────────────────────────────────────────────────

export const algiersDayStart = (t: number): number => Math.floor((t + ALGIERS_OFFSET_MS) / DAY_MS) * DAY_MS - ALGIERS_OFFSET_MS;
export const algiersDayKey = (t: number): string => new Date(t + ALGIERS_OFFSET_MS).toISOString().slice(0, 10);
function algiersMonthStart(t: number): number {
  const d = new Date(t + ALGIERS_OFFSET_MS);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - ALGIERS_OFFSET_MS;
}

const toMs = (value: unknown): number => {
  if (typeof value !== "string" || !value) return 0;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : 0;
};
const isoOf = (t: number): string => new Date(t).toISOString();
const isoOrNull = (t: number): string | null => (t > 0 ? new Date(t).toISOString() : null);
const str = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const num = (value: unknown): number => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};
const norm = (value: string): string => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const DATE_FR = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Algiers" });
const dateFr = (t: number): string => DATE_FR.format(new Date(t));

export function isMissingRelation(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null;
  const code = typeof e?.code === "string" ? e.code : "";
  if (["42P01", "42883", "PGRST202", "PGRST205"].includes(code)) return true;
  return typeof e?.message === "string" && /does not exist|could not find the (table|function)/i.test(e.message);
}

// Supabase query builders, untyped like getSupabaseAdmin() itself.
type AnyQuery = any;

/** Reads every row of a query, 1000 at a time (PostgREST caps a response at 1000 rows). */
async function pageAll<T>(make: () => AnyQuery, max = 60_000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await make().range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (Array.isArray(data) ? data : []) as T[];
    for (const row of rows) out.push(row);
    if (rows.length < PAGE) break;
  }
  return out;
}

async function softAll<T>(label: string, make: () => AnyQuery, max?: number): Promise<T[]> {
  try {
    return await pageAll<T>(make, max);
  } catch (error) {
    if (!isMissingRelation(error)) console.warn(`[admin] ${label}`, error);
    return [];
  }
}

async function rowsOf<T>(label: string, query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  try {
    const { data, error } = await query;
    if (error) {
      if (!isMissingRelation(error)) console.warn(`[admin] ${label}`, error);
      return [];
    }
    return (Array.isArray(data) ? data : []) as T[];
  } catch (error) {
    console.warn(`[admin] ${label}`, error);
    return [];
  }
}

/** Rows, or null when the relation does not exist yet (activity journal before its migration). */
async function rowsOrNull<T>(label: string, query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[] | null> {
  try {
    const { data, error } = await query;
    if (error) {
      if (isMissingRelation(error)) return null;
      console.warn(`[admin] ${label}`, error);
      return [];
    }
    return (Array.isArray(data) ? data : []) as T[];
  } catch (error) {
    console.warn(`[admin] ${label}`, error);
    return [];
  }
}

async function countOf(label: string, query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number | null> {
  try {
    const { count, error } = await query;
    if (error) {
      if (!isMissingRelation(error)) console.warn(`[admin] ${label}`, error);
      return null;
    }
    return count ?? 0;
  } catch {
    return null;
  }
}

export function planLabel(plan: string | null | undefined): string {
  if (!plan || plan === "freemium") return "Gratuit";
  return PLANS[plan as PlanId]?.label ?? plan;
}

// ─── people ──────────────────────────────────────────────────────────────────

interface ProfileRow {
  id: string;
  specialty_id: number | null;
  academic_year_id: number | null;
  university: string | null;
  trial_ends_at: string | null;
}
interface YearRow {
  id: number;
  specialty_id: number;
  level: number;
  name: string;
}
interface SubRow {
  user_id: string;
  plan: string;
  status: string;
  period_start: string | null;
  period_end: string | null;
  generations_used: number | null;
  chargily_checkout_id: string | null;
  updated_at: string | null;
}
interface DeviceRow {
  user_id: string;
  device_id: string;
  label: string | null;
  created_at: string;
  last_seen_at: string | null;
}

interface Person {
  id: string;
  name: string;
  short: string;
  first: string;
  email: string;
  phone: string | null;
  filiere: Filiere;
  yearId: number | null;
  yearLevel: number | null;
  yearLabel: string;
  yearShort: string;
  context: string;
  university: string;
  wilaya: string;
  createdMs: number;
  lastSignInMs: number;
  lastSeenMs: number;
  confirmed: boolean;
  suspended: boolean;
  isAdmin: boolean;
}

interface Core {
  at: number;
  people: Person[];
  byId: Map<string, Person>;
  subs: Map<string, SubRow>;
  devices: Map<string, DeviceRow[]>;
  yearOptions: YearOption[];
}

const WILAYAS = [
  "Adrar", "Chlef", "Laghouat", "Oum El Bouaghi", "Batna", "Béjaïa", "Biskra", "Béchar", "Blida", "Bouira",
  "Tamanrasset", "Tébessa", "Tlemcen", "Tiaret", "Tizi Ouzou", "Alger", "Djelfa", "Jijel", "Sétif", "Saïda",
  "Skikda", "Sidi Bel Abbès", "Annaba", "Guelma", "Constantine", "Médéa", "Mostaganem", "M'Sila", "Mascara", "Ouargla",
  "Oran", "El Bayadh", "Illizi", "Bordj Bou Arréridj", "Boumerdès", "El Tarf", "Tindouf", "Tissemsilt", "El Oued", "Khenchela",
  "Souk Ahras", "Tipaza", "Mila", "Aïn Defla", "Naâma", "Aïn Témouchent", "Ghardaïa", "Relizane", "Timimoun", "Bordj Badji Mokhtar",
  "Ouled Djellal", "Béni Abbès", "In Salah", "In Guezzam", "Touggourt", "Djanet", "El M'Ghair", "El Meniaa",
];
const words = (value: string): string => ` ${norm(value).replace(/[^a-z0-9]+/g, " ").trim()} `;
const WILAYA_KEYS = WILAYAS.map((name) => ({ name, key: words(name) })).sort((a, b) => b.key.length - a.key.length);

export function wilayaOf(university: string): string {
  if (!university) return "";
  const hay = words(university);
  return WILAYA_KEYS.find(({ key }) => hay.includes(key))?.name ?? "";
}

function filiereOf(value: string | null | undefined): Filiere {
  const n = norm(value ?? "");
  if (n.startsWith("pharma")) return "pharmacie";
  if (n.startsWith("dent")) return "dentaire";
  if (n.startsWith("med")) return "medecine";
  return "autre";
}

function levelOf(label: string): number | null {
  const match = /(\d)/.exec(label);
  return match ? Number(match[1]) : null;
}

function yearShortOf(level: number | null, label: string): string {
  const n = norm(label);
  if (n.includes("residan")) return "Résidanat";
  if (n.includes("intern")) return "Internat";
  if (level && level >= 1) return level === 1 ? "1re année" : `${level}e année`;
  return label ? label : "Année ?";
}

function capitalize(word: string): string {
  return word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word;
}

function shortNameOf(full: string): { short: string; first: string } {
  const parts = full.split(/[\s._-]+/).filter(Boolean);
  const first = capitalize(parts[0] ?? full);
  if (parts.length < 2) return { short: first, first };
  return { short: `${first} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`, first };
}

const isMobileLabel = (label: string | null): boolean => /iphone|ipad|android|mobile|ios/i.test(label ?? "");

function deviceFamily(label: string | null): string {
  const l = (label ?? "").toLowerCase();
  if (l.includes("iphone")) return "iPhone";
  if (l.includes("ipad")) return "iPad";
  if (l.includes("android")) return "Android";
  if (l.includes("windows")) return "Windows";
  if (l.includes("mac")) return "Mac";
  if (l.includes("linux") || l.includes("chrome os")) return "Linux";
  return "Autre";
}

async function listAllUsers(): Promise<User[]> {
  const out: User[] = [];
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await db().auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw error;
    const users = (data?.users ?? []) as User[];
    for (const user of users) out.push(user);
    if (users.length < PAGE) break;
  }
  return out;
}

function personOf(
  user: User,
  profile: ProfileRow | undefined,
  yearById: Map<number, YearRow>,
  specialtyName: Map<number, string>,
  devices: DeviceRow[] | undefined,
  now: number
): Person {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const email = user.email ?? "";
  const fullName = str(meta.full_name) || str(meta.name);
  const name = fullName || email.split("@")[0] || "Étudiant";
  const { short, first } = shortNameOf(name);
  const year = profile?.academic_year_id != null ? yearById.get(profile.academic_year_id) : undefined;
  const specialty =
    (profile?.specialty_id != null ? specialtyName.get(profile.specialty_id) : undefined) ??
    (year ? specialtyName.get(year.specialty_id) : undefined);
  const filiere = filiereOf(specialty ?? str(meta.specialty));
  const yearLabel = year?.name ?? str(meta.academic_year);
  const yearLevel = year?.level ?? levelOf(yearLabel);
  const yearShort = yearShortOf(yearLevel, yearLabel);
  const university = str(profile?.university) || str(meta.university);
  const lastSignInMs = toMs(user.last_sign_in_at);
  const lastSeenMs = Math.max(lastSignInMs, ...(devices ?? []).map((d) => toMs(d.last_seen_at)));
  const bannedUntil = toMs((user as unknown as { banned_until?: string | null }).banned_until ?? null);
  return {
    id: user.id,
    name,
    short,
    first,
    email,
    phone: str(user.phone) || str(meta.phone) || null,
    filiere,
    yearId: year?.id ?? null,
    yearLevel,
    yearLabel,
    yearShort,
    context: filiere === "autre" ? yearShort : `${yearShort} ${FILIERE_LABEL[filiere]}`,
    university,
    wilaya: wilayaOf(university),
    createdMs: toMs(user.created_at),
    lastSignInMs,
    lastSeenMs,
    confirmed: Boolean(user.email_confirmed_at),
    suspended: bannedUntil > now,
    isAdmin: isBillingAdmin(user),
  };
}

async function buildCore(): Promise<Core> {
  const now = Date.now();
  const [users, profiles, years, specialties, subs, devices] = await Promise.all([
    listAllUsers(),
    pageAll<ProfileRow>(() => db().from("profiles").select("id, specialty_id, academic_year_id, university, trial_ends_at").order("id")),
    softAll<YearRow>("years", () => db().from("curriculum_academic_years").select("id, specialty_id, level, name").order("id")),
    softAll<{ id: number; name: string }>("specialties", () => db().from("curriculum_specialties").select("id, name").order("id")),
    pageAll<SubRow>(() =>
      db()
        .from("subscriptions")
        .select("user_id, plan, status, period_start, period_end, generations_used, chargily_checkout_id, updated_at")
        .order("user_id")
    ),
    softAll<DeviceRow>("devices", () =>
      db().from("user_devices").select("user_id, device_id, label, created_at, last_seen_at").order("user_id").order("device_id")
    ),
  ]);

  const specialtyName = new Map(specialties.map((s) => [s.id, s.name] as const));
  const yearById = new Map(years.map((y) => [y.id, y] as const));
  const profileById = new Map(profiles.map((p) => [p.id, p] as const));
  const subsByUser = new Map<string, SubRow>();
  for (const sub of subs) {
    const previous = subsByUser.get(sub.user_id);
    if (!previous || toMs(sub.updated_at) > toMs(previous.updated_at)) subsByUser.set(sub.user_id, sub);
  }
  const devicesByUser = new Map<string, DeviceRow[]>();
  for (const device of devices) {
    const list = devicesByUser.get(device.user_id);
    if (list) list.push(device);
    else devicesByUser.set(device.user_id, [device]);
  }

  const people = users.map((u) => personOf(u, profileById.get(u.id), yearById, specialtyName, devicesByUser.get(u.id), now));
  const yearOptions: YearOption[] = years
    .map((y) => ({ id: y.id, level: y.level, label: y.name, filiere: filiereOf(specialtyName.get(y.specialty_id)) }))
    .sort((a, b) => a.filiere.localeCompare(b.filiere) || a.level - b.level);

  return { at: now, people, byId: new Map(people.map((p) => [p.id, p] as const)), subs: subsByUser, devices: devicesByUser, yearOptions };
}

let coreCache: { at: number; promise: Promise<Core> } | null = null;

/** Accounts, profiles, subscriptions and devices — shared by every panel, kept 30 s per instance. */
function loadCore(maxAgeMs = CORE_TTL_MS): Promise<Core> {
  const now = Date.now();
  if (coreCache && now - coreCache.at < maxAgeMs) return coreCache.promise;
  const entry = { at: now, promise: buildCore() };
  coreCache = entry;
  entry.promise.catch(() => {
    if (coreCache === entry) coreCache = null;
  });
  return entry.promise;
}

export function invalidateAdminCache(): void {
  coreCache = null;
}

/** Every account by its id, as the console names it: who wrote a support message (lib/support-server.ts). */
export async function adminDirectory(): Promise<ReadonlyMap<string, Pick<Person, "name" | "email" | "context">>> {
  return (await loadCore()).byId;
}

function classify(sub: SubRow | undefined, now: number): { status: PayStatus; active: boolean } {
  if (!sub) return { status: "free", active: false };
  const end = toMs(sub.period_end);
  const ref = sub.chargily_checkout_id ?? "";
  const active = sub.plan !== "freemium" && sub.status === "active" && end > now;
  if (active) {
    if (ref.startsWith("activation-code:")) return { status: "code", active };
    if (ref.startsWith("admin-grant:")) return { status: "admin", active };
    if (ref.startsWith("baridimob:")) return { status: "baridimob", active };
    return { status: "chargily", active };
  }
  return { status: sub.plan !== "freemium" || ref !== "" ? "expired" : "free", active: false };
}

function deviceSummary(list: DeviceRow[] | undefined): { kind: DeviceKind | null; count: number } {
  if (!list?.length) return { kind: null, count: 0 };
  let mobile = false;
  let desktop = false;
  for (const device of list) {
    if (isMobileLabel(device.label)) mobile = true;
    else desktop = true;
  }
  return { kind: mobile && desktop ? "both" : mobile ? "mobile" : "desktop", count: list.length };
}

interface Rollup {
  events: number;
  lastAt: number;
}

async function activityRollup(sinceMs: number): Promise<Map<string, Rollup> | null> {
  try {
    const rows = await pageAll<{ user_id: string; events: unknown; last_at: string | null }>(() =>
      db().rpc("admin_activity_rollup", { p_since: isoOf(sinceMs) }).order("user_id")
    );
    return new Map(rows.map((r) => [r.user_id, { events: num(r.events), lastAt: toMs(r.last_at) }] as const));
  } catch (error) {
    if (!isMissingRelation(error)) console.warn("[admin] activity rollup", error);
    return null;
  }
}

async function activityKinds(sinceMs: number): Promise<{ kind: string; events: number }[] | null> {
  const rows = await rowsOrNull<{ kind: string; events: unknown }>("activity kinds", db().rpc("admin_activity_kinds", { p_since: isoOf(sinceMs) }));
  return rows ? rows.map((r) => ({ kind: String(r.kind), events: num(r.events) })) : null;
}

function studentRow(person: Person, core: Core, rollup: Map<string, Rollup> | null, now: number): StudentRow {
  const sub = core.subs.get(person.id);
  const { status } = classify(sub, now);
  const activity = rollup?.get(person.id);
  const lastActive = Math.max(person.lastSeenMs, activity?.lastAt ?? 0);
  const device = deviceSummary(core.devices.get(person.id));
  return {
    id: person.id,
    name: person.name,
    email: person.email,
    phone: person.phone,
    filiere: person.filiere,
    yearId: person.yearId,
    yearLevel: person.yearLevel,
    yearLabel: person.yearLabel,
    yearShort: person.yearShort,
    university: person.university,
    wilaya: person.wilaya,
    status,
    plan: sub?.plan ?? "freemium",
    planLabel: planLabel(sub?.plan),
    periodEnd: sub?.period_end ?? null,
    ai30: rollup ? activity?.events ?? 0 : null,
    generationsUsed: num(sub?.generations_used),
    createdAt: isoOrNull(person.createdMs) ?? "",
    lastActiveAt: isoOrNull(lastActive),
    online: lastActive >= now - ONLINE_WINDOW_MS,
    device: device.kind,
    deviceCount: device.count,
    suspended: person.suspended,
    confirmed: person.confirmed,
    isAdmin: person.isAdmin,
  };
}

// ─── payments ────────────────────────────────────────────────────────────────

const PAYMENT_COLUMNS =
  "id, user_id, plan, amount, currency, status, chargily_checkout_id, created_at, updated_at, m1:raw_payload->data->>payment_method, m2:raw_payload->>payment_method, paid_at:raw_payload->medart_settlement->>claimed_at";

interface PaymentRow {
  id: string | number;
  user_id: string | null;
  plan: string | null;
  amount: number | string | null;
  currency: string | null;
  status: string | null;
  chargily_checkout_id: string | null;
  created_at: string | null;
  updated_at: string | null;
  m1: string | null;
  m2: string | null;
  paid_at: string | null;
}

interface CodeRow {
  id: string;
  code?: string | null;
  plan: string | null;
  duration_months: number | null;
  batch_id?: string | null;
  redeemed_at: string | null;
  redeemed_by: string | null;
  new_period_end?: string | null;
}

function methodOf(row: PaymentRow): string {
  const raw = norm(str(row.m1) || str(row.m2));
  if (raw.includes("edahabia") || raw.includes("dahabia")) return "Edahabia";
  if (raw.includes("cib")) return "CIB";
  return raw ? raw.toUpperCase() : "Chargily";
}

/** A BaridiMob receipt: its money counts from the day it was validated. */
interface ReceiptRow {
  id: string;
  user_id: string;
  plan: string;
  amount_da: number | string | null;
  activated_plan: string | null;
  period_end: string | null;
  reference: string | null;
  status: BaridiStatus;
  created_at: string;
  reviewed_at: string | null;
}

const RECEIPT_COLUMNS = "id, user_id, plan, amount_da, activated_plan, period_end, reference, status, created_at, reviewed_at";
const receiptStatus = (row: ReceiptRow): string => (row.status === "activated" ? "paid" : row.status === "rejected" ? "rejected" : "pending");
const receiptAt = (row: ReceiptRow): number => (row.status === "activated" || row.status === "rejected" ? toMs(row.reviewed_at) : 0) || toMs(row.created_at);

/** A code brought in the price it is sold at; the partner's commission, if any, is not known here. */
const codeAmount = (plan: string | null): number => (isActivationPlanId(plan) ? activationPlanPrice(plan) : 0);

const paidAtOf = (row: PaymentRow): number => toMs(row.paid_at) || toMs(row.updated_at) || toMs(row.created_at);

function codeLabel(row: CodeRow): string {
  const months = num(row.duration_months);
  return months ? `${planLabel(row.plan)} · ${months} mois` : planLabel(row.plan);
}

// ─── overview ────────────────────────────────────────────────────────────────

let lastPrune = 0;

/** Keeps the journal at 180 days, at most twice a day per instance, in the background. */
function pruneJournal(now: number): void {
  if (now - lastPrune < 12 * 3_600_000) return;
  lastPrune = now;
  try {
    const query = db().from("activity_events").delete().lt("created_at", isoOf(now - 180 * DAY_MS));
    waitUntil(Promise.resolve(query).then(() => undefined, () => undefined));
  } catch {
    // never blocks the overview
  }
}

export async function buildOverview(): Promise<OverviewData> {
  const now = Date.now();
  const today = algiersDayStart(now);
  const month = algiersMonthStart(now);
  const seriesStart = today - 29 * DAY_MS;

  const [core, paid, receipts, codes, generations, assistant, kindsMonth, kindsToday] = await Promise.all([
    loadCore(),
    softAll<PaymentRow>("overview payments", () => db().from("payments").select(PAYMENT_COLUMNS).eq("status", "paid").order("created_at")),
    softAll<ReceiptRow>("overview receipts", () => db().from("baridimob_payments").select(RECEIPT_COLUMNS).eq("status", "activated").order("created_at")),
    softAll<CodeRow>("overview codes", () =>
      db().from("activation_codes").select("id, plan, duration_months, redeemed_at, redeemed_by").eq("status", "redeemed").order("redeemed_at")
    ),
    rowsOrNull<{ usage_date: string; real_generation_count: unknown }>(
      "generation usage",
      // Thirty days at least, for the busiest of them.
      db().from("platform_daily_generation_usage").select("usage_date, real_generation_count").gte("usage_date", algiersDayKey(Math.min(month, seriesStart)))
    ),
    rowsOrNull<{ usage_date: string; request_count: unknown }>(
      "assistant usage",
      db().from("dashboard_assistant_daily_usage").select("usage_date, request_count").gte("usage_date", algiersDayKey(month))
    ),
    activityKinds(month),
    activityKinds(today),
  ]);
  if (kindsMonth) pruneJournal(now);

  const students = core.people.filter((p) => !p.isAdmin);
  const result: OverviewData = {
    generatedAt: isoOf(now),
    activityLog: kindsMonth !== null,
    students: { total: students.length, today: 0, week: 0, month: 0 },
    presence: { online: 0, today: 0, week: 0 },
    paid: { active: 0, chargily: 0, code: 0, baridimob: 0, admin: 0, conversion: 0, expiringSoon: 0 },
    revenue: { total: 0, month: 0, today: 0, paymentsMonth: 0, codesMonth: 0, edahabia: 0, cib: 0, monthBy: { card: 0, baridimob: 0, code: 0 } },
    ai: {
      generationsToday: null,
      generationsMonth: null,
      generationsPeak: null,
      dailyCeiling: dailyGenerationCeiling(),
      assistantToday: null,
      assistantMonth: null,
      eventsToday: kindsToday ? kindsToday.reduce((s, k) => s + k.events, 0) : null,
      eventsMonth: kindsMonth ? kindsMonth.reduce((s, k) => s + k.events, 0) : null,
      top: [],
    },
    years: [],
    series: Array.from({ length: 30 }, (_, i) => ({ day: algiersDayKey(seriesStart + i * DAY_MS + 12 * 3_600_000), signups: 0, payments: 0, revenue: 0, codes: 0 })),
  };
  const slot = (t: number): number => (t >= seriesStart ? Math.floor((algiersDayStart(t) - seriesStart) / DAY_MS) : -1);

  const years = new Map<string, OverviewData["years"][number] & { order: number }>();
  for (const p of students) {
    if (p.createdMs >= today) result.students.today += 1;
    if (p.createdMs >= now - 7 * DAY_MS) result.students.week += 1;
    if (p.createdMs >= month) result.students.month += 1;
    if (p.lastSeenMs >= now - ONLINE_WINDOW_MS) result.presence.online += 1;
    if (p.lastSeenMs >= today) result.presence.today += 1;
    if (p.lastSeenMs >= now - 7 * DAY_MS) result.presence.week += 1;

    const sub = core.subs.get(p.id);
    const { status, active } = classify(sub, now);
    if (active) {
      result.paid.active += 1;
      if (status === "chargily" || status === "code" || status === "baridimob" || status === "admin") result.paid[status] += 1;
      if (toMs(sub?.period_end) - now <= 5 * DAY_MS) result.paid.expiringSoon += 1;
    }

    const i = slot(p.createdMs);
    if (i >= 0 && i < 30) result.series[i].signups += 1;

    const key = p.yearShort || "Année ?";
    const bucket = years.get(key) ?? { key, label: key, total: 0, medecine: 0, pharmacie: 0, dentaire: 0, autre: 0, order: p.yearLevel ?? 99 };
    bucket.total += 1;
    bucket[p.filiere] += 1;
    if (p.yearLevel != null) bucket.order = Math.min(bucket.order, p.yearLevel);
    years.set(key, bucket);
  }
  result.paid.conversion = students.length ? result.paid.active / students.length : 0;
  result.years = Array.from(years.values())
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
    .map((b) => ({ key: b.key, label: b.label, total: b.total, medecine: b.medecine, pharmacie: b.pharmacie, dentaire: b.dentaire, autre: b.autre }));

  const received = (at: number, amount: number, by: keyof RevenueBy) => {
    result.revenue.total += amount;
    if (at >= month) {
      result.revenue.month += amount;
      result.revenue.monthBy[by] += amount;
      if (by === "code") result.revenue.codesMonth += 1;
      else result.revenue.paymentsMonth += 1;
    }
    if (at >= today) result.revenue.today += amount;
    const i = slot(at);
    if (i < 0 || i >= 30) return;
    result.series[i].revenue += amount;
    if (by === "code") result.series[i].codes += 1;
    else result.series[i].payments += 1;
  };
  for (const payment of paid) {
    received(paidAtOf(payment), num(payment.amount), "card");
    const method = methodOf(payment);
    if (method === "Edahabia") result.revenue.edahabia += 1;
    else if (method === "CIB") result.revenue.cib += 1;
  }
  for (const receipt of receipts) received(receiptAt(receipt), baridiPaidAmount(receipt), "baridimob");
  for (const code of codes) received(toMs(code.redeemed_at), codeAmount(code.plan), "code");

  // Both counters start again at midnight UTC (lib/platform-spend-guard.ts), 1 a.m. in Algeria.
  const todayKey = isoOf(now).slice(0, 10);
  if (generations) {
    const days = generations.map((r) => ({ day: String(r.usage_date).slice(0, 10), count: num(r.real_generation_count) }));
    result.ai.generationsMonth = days.filter((d) => d.day >= algiersDayKey(month)).reduce((s, d) => s + d.count, 0);
    result.ai.generationsToday = days.filter((d) => d.day === todayKey).reduce((s, d) => s + d.count, 0);
    result.ai.generationsPeak = days.reduce<OverviewData["ai"]["generationsPeak"]>((peak, d) => (d.count > (peak?.count ?? 0) ? d : peak), null);
  }
  if (assistant) {
    result.ai.assistantMonth = assistant.reduce((s, r) => s + num(r.request_count), 0);
    result.ai.assistantToday = assistant.filter((r) => String(r.usage_date).slice(0, 10) === todayKey).reduce((s, r) => s + num(r.request_count), 0);
  }
  if (kindsMonth) {
    result.ai.top = kindsMonth.slice(0, 8).map((k) => ({ kind: k.kind, label: activityInfo(k.kind).label, count: k.events }));
  }
  return result;
}

// ─── directory ───────────────────────────────────────────────────────────────

const sortByRecent = (a: StudentRow, b: StudentRow): number =>
  (toMs(b.lastActiveAt) || toMs(b.createdAt)) - (toMs(a.lastActiveAt) || toMs(a.createdAt));

export async function buildStudents(): Promise<StudentsData> {
  const now = Date.now();
  const [core, rollup] = await Promise.all([loadCore(), activityRollup(now - 30 * DAY_MS)]);
  const rows = core.people.map((p) => studentRow(p, core, rollup, now)).sort(sortByRecent);
  return { generatedAt: isoOf(now), rows, years: core.yearOptions, activityLog: rollup !== null };
}

// ─── student detail ──────────────────────────────────────────────────────────

interface EventRow {
  id: number | string;
  user_id?: string;
  kind: string;
  meta: Record<string, unknown> | null;
  created_at: string;
}

function eventDetail(meta: Record<string, unknown> | null): string | undefined {
  if (!meta) return undefined;
  const parts: string[] = [];
  const title = str(meta.title);
  if (title) parts.push(`« ${title} »`);
  for (const key of ["year", "plan", "level", "language"]) {
    const value = meta[key];
    if (typeof value === "string" || typeof value === "number") parts.push(String(value));
  }
  if (typeof meta.days === "number") parts.push(`+${meta.days} j`);
  if (typeof meta.until === "string") parts.push(`jusqu'au ${meta.until}`);
  const by = str(meta.by);
  if (by) parts.push(`par ${by}`);
  return parts.length ? parts.join(" · ") : undefined;
}

export async function buildStudentDetail(userId: string): Promise<StudentDetail | null> {
  const now = Date.now();
  let core = await loadCore();
  if (!core.byId.has(userId)) core = await loadCore(0);
  const person = core.byId.get(userId);
  if (!person) return null;

  const q = db();
  const since30 = isoOf(now - 30 * DAY_MS);
  const head = { count: "exact" as const, head: true };
  const [
    authRes,
    subRows,
    payments,
    receipts,
    codes,
    refunds,
    failedCodes30,
    devices,
    replacements,
    events,
    courses,
    exams,
    lab,
    lessons,
    notes,
    chat,
    courseCount,
    examCount,
    labCount,
    chatCount,
    qcmCount,
    eventCount,
    rollup,
  ] = await Promise.all([
    q.auth.admin.getUserById(userId),
    rowsOf<Record<string, unknown>>("detail sub", q.from("subscriptions").select("*").eq("user_id", userId).order("updated_at", { ascending: false }).limit(1)),
    rowsOf<PaymentRow>("detail payments", q.from("payments").select(PAYMENT_COLUMNS).eq("user_id", userId).order("created_at", { ascending: false }).limit(100)),
    rowsOf<ReceiptRow>(
      "detail receipts",
      q.from("baridimob_payments").select(RECEIPT_COLUMNS).eq("user_id", userId).neq("status", "replaced").order("created_at", { ascending: false }).limit(50)
    ),
    rowsOf<CodeRow>(
      "detail codes",
      q.from("activation_codes").select("id, code, plan, duration_months, batch_id, redeemed_at, redeemed_by, new_period_end").eq("redeemed_by", userId).order("redeemed_at", { ascending: false }).limit(50)
    ),
    rowsOf<Record<string, unknown>>("detail refunds", q.from("billing_refund_requests").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(20)),
    countOf("detail attempts", q.from("activation_code_attempts").select("*", head).eq("user_id", userId).neq("outcome", "success").gte("created_at", since30)),
    rowsOf<DeviceRow>("detail devices", q.from("user_devices").select("user_id, device_id, label, created_at, last_seen_at").eq("user_id", userId)),
    rowsOf<{ id: string | number; created_at: string }>(
      "detail replacements",
      q.from("user_device_replacements").select("id, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(50)
    ),
    rowsOrNull<EventRow>("detail events", q.from("activity_events").select("id, kind, meta, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(300)),
    rowsOf<{ id: string | number; title: string | null; subject: string | null; status: string | null; created_at: string }>(
      "detail courses",
      q.from("user_courses").select("id, title, subject, status, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(100)
    ),
    rowsOf<{ id: string | number; score: number | null; total_questions: number | null; created_at: string }>(
      "detail exams",
      q.from("user_exam_attempts").select("id, score, total_questions, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(100)
    ),
    rowsOf<{ id: string | number; tool_type: string | null; title: string | null; first_opened_at: string | null }>(
      "detail lab",
      q.from("user_lab_history").select("id, tool_type, title, first_opened_at").eq("user_id", userId).order("first_opened_at", { ascending: false }).limit(150)
    ),
    rowsOf<{ id: string | number; title: string | null; created_at: string }>(
      "detail tableau",
      q.from("tableau_lessons").select("id, title, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(50)
    ),
    rowsOf<{ id: string | number; title: string | null; status: string | null; created_at: string }>(
      "detail notes",
      q.from("lecture_notes_jobs").select("id, title, status, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(50)
    ),
    rowsOf<{ id: string | number; content: string | null; created_at: string }>(
      "detail chat",
      q.from("course_chat_history").select("id, content, created_at").eq("user_id", userId).eq("role", "user").order("created_at", { ascending: false }).limit(40)
    ),
    countOf("count courses", q.from("user_courses").select("*", head).eq("user_id", userId)),
    countOf("count exams", q.from("user_exam_attempts").select("*", head).eq("user_id", userId)),
    countOf("count lab", q.from("user_lab_history").select("*", head).eq("user_id", userId)),
    countOf("count chat", q.from("course_chat_history").select("*", head).eq("user_id", userId).eq("role", "user")),
    countOf("count qcm", q.from("qcm_attempts").select("*", head).eq("user_id", userId)),
    countOf("count events", q.from("activity_events").select("*", head).eq("user_id", userId)),
    activityRollup(now - 30 * DAY_MS),
  ]);

  const authUser = authRes.data?.user ?? null;
  const studentCore = { ...core, devices: new Map(core.devices).set(userId, devices) };
  const student = studentRow(person, studentCore, rollup, now);
  if (authUser) {
    const bannedUntil = toMs((authUser as unknown as { banned_until?: string | null }).banned_until ?? null);
    student.suspended = bannedUntil > now;
  }

  const sub = subRows[0];
  const subscription: StudentDetail["subscription"] = sub
    ? {
        plan: str(sub.plan),
        planLabel: planLabel(str(sub.plan)),
        status: str(sub.status),
        periodStart: str(sub.period_start) || null,
        periodEnd: str(sub.period_end) || null,
        generationsUsed: num(sub.generations_used),
        chatUsed: sub.chat_messages_used == null ? null : num(sub.chat_messages_used),
        highlightUsed: sub.highlight_messages_used == null ? null : num(sub.highlight_messages_used),
        reference: str(sub.chargily_checkout_id) || null,
      }
    : null;

  const billing: BillingEntry[] = [
    ...payments.map((p) => ({
      id: `p:${p.id}`,
      kind: "chargily" as const,
      at: isoOf(paidAtOf(p) || now),
      amount: p.amount == null ? null : num(p.amount),
      status: str(p.status) || "pending",
      method: methodOf(p),
      planLabel: planLabel(p.plan),
      ref: str(p.chargily_checkout_id),
      expiresAt: null,
    })),
    ...receipts.map((b) => ({
      id: `b:${b.id}`,
      kind: "baridimob" as const,
      at: isoOf(receiptAt(b) || now),
      amount: baridiPaidAmount(b),
      status: receiptStatus(b),
      method: "BaridiMob",
      planLabel: planLabel(b.activated_plan ?? b.plan),
      ref: str(b.reference),
      expiresAt: str(b.period_end) || null,
    })),
    ...codes.map((c) => ({
      id: `c:${c.id}`,
      kind: "code" as const,
      at: isoOf(toMs(c.redeemed_at) || now),
      amount: codeAmount(c.plan) || null,
      status: "redeemed",
      method: "Code",
      planLabel: codeLabel(c),
      ref: str(c.code),
      expiresAt: str(c.new_period_end) || null,
    })),
    ...refunds.map((r) => ({
      id: `r:${String(r.id ?? Math.random())}`,
      kind: "refund" as const,
      at: isoOf(toMs(r.created_at) || now),
      amount: r.amount == null ? null : num(r.amount),
      status: str(r.status) || "pending",
      method: "Remboursement",
      planLabel: str(r.reason),
      ref: "",
      expiresAt: null,
    })),
  ].sort((a, b) => toMs(b.at) - toMs(a.at));

  const journal: JournalEntry[] = [];
  const push = (at: number, group: ActivityGroup, title: string, detail?: string) => {
    if (at > 0) journal.push({ at: isoOf(at), group, title, detail: detail || undefined });
  };
  push(person.createdMs, "account", "Inscription", person.email);
  for (const e of events ?? []) {
    const info = activityInfo(e.kind);
    push(toMs(e.created_at), info.group, info.label, eventDetail(e.meta));
  }
  for (const c of courses) push(toMs(c.created_at), "course", "Cours importé", [str(c.title), str(c.subject)].filter(Boolean).join(" · "));
  for (const x of exams) {
    const total = num(x.total_questions);
    push(toMs(x.created_at), "exam", "Examen blanc terminé", total ? `Score ${num(x.score)}/${total}` : undefined);
  }
  for (const l of lab) push(toMs(l.first_opened_at), "ia", `${labToolLabel(l.tool_type)} ouvert`, str(l.title));
  for (const t of lessons) push(toMs(t.created_at), "ia", "Leçon Mode Tableau", str(t.title));
  for (const n of notes) push(toMs(n.created_at), "course", "Notes de cours (audio)", [str(n.title), str(n.status)].filter(Boolean).join(" · "));
  for (const m of chat) push(toMs(m.created_at), "copilot", "Question au Copilot", str(m.content).slice(0, 160));
  for (const b of billing) {
    const amount = b.amount == null ? "" : `${Math.round(b.amount).toLocaleString("fr-FR")} DZD`;
    if (b.kind === "chargily") push(toMs(b.at), "billing", b.status === "paid" ? "Paiement Chargily" : `Paiement ${b.status}`, [amount, b.method, b.planLabel].filter(Boolean).join(" · "));
    // The activity journal already tells the receipts sent, validated and refused; without it, only the validated ones are told here.
    else if (b.kind === "baridimob") {
      if (events === null && b.status === "paid") push(toMs(b.at), "billing", "Paiement BaridiMob validé", [amount, b.planLabel].filter(Boolean).join(" · "));
    }
    else if (b.kind === "code") push(toMs(b.at), "billing", "Code d'activation utilisé", [b.ref, b.planLabel].filter(Boolean).join(" · "));
    else push(toMs(b.at), "billing", "Demande de remboursement", [amount, b.status].filter(Boolean).join(" · "));
  }
  for (const r of replacements) push(toMs(r.created_at), "account", "Appareil remplacé");
  journal.sort((a, b) => toMs(b.at) - toMs(a.at));

  return {
    generatedAt: isoOf(now),
    student,
    auth: {
      createdAt: isoOrNull(person.createdMs) ?? "",
      lastSignInAt: authUser?.last_sign_in_at ?? isoOrNull(person.lastSignInMs),
      confirmedAt: authUser?.email_confirmed_at ?? null,
      providers: Array.isArray(authUser?.app_metadata?.providers) ? (authUser?.app_metadata?.providers as string[]) : [],
      bannedUntil: str((authUser as unknown as { banned_until?: string | null } | null)?.banned_until ?? "") || null,
    },
    subscription,
    billing,
    devices: devices
      .map((d) => ({ id: d.device_id, label: str(d.label) || "Appareil", kind: isMobileLabel(d.label) ? ("mobile" as const) : ("desktop" as const), createdAt: d.created_at, lastSeenAt: d.last_seen_at }))
      .sort((a, b) => toMs(b.lastSeenAt) - toMs(a.lastSeenAt)),
    replacements30: replacements.filter((r) => toMs(r.created_at) >= now - 30 * DAY_MS).length,
    failedCodes30: failedCodes30 ?? 0,
    counters: { courses: courseCount ?? courses.length, exams: examCount ?? exams.length, lab: labCount ?? lab.length, events: eventCount, chat: chatCount ?? chat.length, qcm: qcmCount },
    journal: journal.slice(0, 500),
    years: core.yearOptions,
  };
}

// ─── admin actions ───────────────────────────────────────────────────────────

export class AdminActionError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const GRANTABLE_PLANS: PlanId[] = ["individual_monthly", "individual_quad", "individual_annual"];

async function latestSub(userId: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await db().from("subscriptions").select("*").eq("user_id", userId).order("updated_at", { ascending: false }).limit(1);
  if (error) throw error;
  return (Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined) ?? null;
}

function subIsActive(sub: Record<string, unknown> | null, now: number): boolean {
  return Boolean(sub && sub.plan !== "freemium" && sub.status === "active" && toMs(sub.period_end) > now);
}

async function targetUser(userId: string): Promise<User> {
  const { data, error } = await db().auth.admin.getUserById(userId);
  if (error || !data?.user) throw new AdminActionError("Étudiant introuvable.", 404);
  return data.user;
}

export async function runStudentAction(userId: string, body: Record<string, unknown>, admin: { id: string; email: string }): Promise<string> {
  const now = Date.now();
  const nowIso = isoOf(now);
  const supa = db();
  try {
    switch (body.action) {
      case "extend": {
        const days = Math.floor(num(body.days));
        const until = str(body.until);
        const planRaw = str(body.plan);
        if (planRaw && !GRANTABLE_PLANS.includes(planRaw as PlanId)) throw new AdminActionError("Formule invalide.");
        if (!until && !(days >= 1 && days <= 730)) throw new AdminActionError("Durée invalide (1 à 730 jours).");
        await targetUser(userId);
        let sub = await latestSub(userId);
        if (!sub) {
          await ensureSubscriptionRow(userId);
          sub = await latestSub(userId);
        }
        if (!sub) throw new AdminActionError("Impossible de créer l'abonnement de cet étudiant.", 500);
        const active = subIsActive(sub, now);
        let newEnd: number;
        if (until) {
          const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(until);
          if (!match) throw new AdminActionError("Date invalide.");
          newEnd = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59) - ALGIERS_OFFSET_MS;
          if (!(newEnd > now)) throw new AdminActionError("La date doit être dans le futur.");
          if (newEnd > now + 3 * 366 * DAY_MS) throw new AdminActionError("Date trop lointaine (3 ans maximum).");
        } else {
          newEnd = (active ? toMs(sub.period_end) : now) + days * DAY_MS;
        }
        const plan = planRaw || (active ? str(sub.plan) : "individual_monthly");
        const patch: Record<string, unknown> = { plan, status: "active", period_end: isoOf(newEnd), updated_at: nowIso };
        if (!active) {
          Object.assign(patch, {
            period_start: nowIso,
            chargily_checkout_id: `admin-grant:${nowIso}`,
            generations_used: 0,
            generations_period_start: nowIso,
            highlight_messages_used: 0,
            chat_messages_used: 0,
          });
        } else if (!sub.period_start) {
          patch.period_start = nowIso;
        }
        const { error } = await supa.from("subscriptions").update(patch).eq("user_id", userId);
        if (error) throw error;
        logActivity(userId, "admin_extend", { by: admin.email, plan: planLabel(plan), until: dateFr(newEnd), days: until ? undefined : days });
        return `Abonnement actif jusqu'au ${dateFr(newEnd)}.`;
      }
      case "revoke": {
        const sub = await latestSub(userId);
        if (!subIsActive(sub, now)) throw new AdminActionError("Aucun abonnement actif à révoquer.");
        const { error } = await supa.from("subscriptions").update({ period_end: nowIso, updated_at: nowIso }).eq("user_id", userId);
        if (error) throw error;
        logActivity(userId, "admin_revoke", { by: admin.email, plan: planLabel(str(sub?.plan)) });
        return "Abonnement révoqué : l'accès payant s'arrête maintenant.";
      }
      case "set_year": {
        const yearId = Math.floor(num(body.yearId));
        if (!(yearId > 0)) throw new AdminActionError("Année invalide.");
        const { data: year, error: yearError } = await supa.from("curriculum_academic_years").select("id, specialty_id, level, name").eq("id", yearId).maybeSingle();
        if (yearError) throw yearError;
        if (!year) throw new AdminActionError("Année introuvable.", 404);
        const { data: updated, error } = await supa
          .from("profiles")
          .update({ specialty_id: (year as YearRow).specialty_id, academic_year_id: (year as YearRow).id })
          .eq("id", userId)
          .select("id");
        if (error) throw error;
        if (!Array.isArray(updated) || updated.length === 0) throw new AdminActionError("Profil introuvable.", 404);
        logActivity(userId, "admin_set_year", { by: admin.email, year: (year as YearRow).name });
        return `Année d'étude : ${(year as YearRow).name}.`;
      }
      case "suspend":
      case "unsuspend": {
        const suspend = body.action === "suspend";
        if (suspend && userId === admin.id) throw new AdminActionError("Tu ne peux pas suspendre ton propre compte.");
        const target = await targetUser(userId);
        if (suspend && isBillingAdmin(target)) throw new AdminActionError("Impossible de suspendre un administrateur.");
        const { error } = await supa.auth.admin.updateUserById(userId, { ban_duration: suspend ? "876000h" : "none" });
        if (error) throw error;
        logActivity(userId, suspend ? "admin_suspend" : "admin_unsuspend", { by: admin.email });
        return suspend ? "Compte suspendu : plus aucune nouvelle connexion (session en cours coupée sous 1 h max)." : "Compte réactivé.";
      }
      default:
        throw new AdminActionError("Action inconnue.");
    }
  } finally {
    invalidateAdminCache();
  }
}

// ─── payments registry ───────────────────────────────────────────────────────

export async function buildPayments(): Promise<PaymentsData> {
  const now = Date.now();
  const month = algiersMonthStart(now);
  const [core, payments, receipts, codes] = await Promise.all([
    loadCore(),
    softAll<PaymentRow>("registry payments", () => db().from("payments").select(PAYMENT_COLUMNS).order("created_at", { ascending: false })),
    softAll<ReceiptRow>("registry receipts", () =>
      db().from("baridimob_payments").select(RECEIPT_COLUMNS).neq("status", "replaced").order("created_at", { ascending: false })
    ),
    softAll<CodeRow>("registry codes", () =>
      db()
        .from("activation_codes")
        .select("id, code, plan, duration_months, batch_id, redeemed_at, redeemed_by, new_period_end")
        .eq("status", "redeemed")
        .order("redeemed_at", { ascending: false })
    ),
  ]);

  const who = (userId: string | null) => {
    const p = userId ? core.byId.get(userId) : undefined;
    return { name: p?.name ?? "Compte supprimé", email: p?.email ?? "", context: p?.context ?? "" };
  };
  const totals: PaymentsData["totals"] = {
    revenue: 0,
    revenueMonth: 0,
    revenueBy: { card: 0, baridimob: 0, code: 0 },
    paid: 0,
    pending: 0,
    failed: 0,
    codes: codes.length,
    codesMonth: 0,
    edahabia: 0,
    cib: 0,
    baridimob: 0,
  };
  const received = (at: number, amount: number, by: keyof RevenueBy) => {
    totals.revenue += amount;
    totals.revenueBy[by] += amount;
    if (at >= month) totals.revenueMonth += amount;
  };
  const rows: PaymentEntry[] = [];

  for (const p of payments) {
    const status = str(p.status) || "pending";
    const at = status === "paid" ? paidAtOf(p) : toMs(p.created_at) || paidAtOf(p);
    const method = methodOf(p);
    const amount = p.amount == null ? null : num(p.amount);
    if (status === "paid") {
      totals.paid += 1;
      received(at, amount ?? 0, "card");
      if (method === "Edahabia") totals.edahabia += 1;
      else if (method === "CIB") totals.cib += 1;
    } else if (status === "pending") totals.pending += 1;
    else if (status === "failed" || status === "canceled") totals.failed += 1;
    const sub = p.user_id ? core.subs.get(p.user_id) : undefined;
    rows.push({
      id: `p:${p.id}`,
      kind: "chargily",
      userId: p.user_id,
      ...who(p.user_id),
      amount,
      method: status === "paid" ? method : "Chargily",
      status,
      plan: str(p.plan),
      planLabel: planLabel(p.plan),
      at: isoOf(at || now),
      expiresAt: status === "paid" ? sub?.period_end ?? null : null,
      ref: str(p.chargily_checkout_id),
    });
  }
  for (const b of receipts) {
    const status = receiptStatus(b);
    const at = receiptAt(b);
    const amount = baridiPaidAmount(b);
    if (status === "paid") {
      totals.paid += 1;
      totals.baridimob += 1;
      received(at, amount, "baridimob");
    } else if (status === "pending") totals.pending += 1;
    else totals.failed += 1;
    const plan = b.activated_plan ?? b.plan;
    rows.push({
      id: `b:${b.id}`,
      kind: "baridimob",
      userId: b.user_id,
      ...who(b.user_id),
      amount,
      method: "BaridiMob",
      status,
      plan,
      planLabel: planLabel(plan),
      at: isoOf(at || now),
      expiresAt: str(b.period_end) || null,
      ref: str(b.reference),
    });
  }
  for (const c of codes) {
    const at = toMs(c.redeemed_at);
    if (at >= month) totals.codesMonth += 1;
    received(at, codeAmount(c.plan), "code");
    rows.push({
      id: `c:${c.id}`,
      kind: "code",
      userId: c.redeemed_by,
      ...who(c.redeemed_by),
      amount: codeAmount(c.plan) || null,
      method: "Code",
      status: "redeemed",
      plan: str(c.plan),
      planLabel: codeLabel(c),
      at: isoOf(at || now),
      expiresAt: str(c.new_period_end) || null,
      ref: str(c.code),
    });
  }
  rows.sort((a, b) => toMs(b.at) - toMs(a.at));
  return { generatedAt: isoOf(now), rows, totals };
}

// ─── live feed ───────────────────────────────────────────────────────────────

export async function buildLive(): Promise<LiveData> {
  const now = Date.now();
  let core = await loadCore();
  const q = db();
  const [events, payments, codes, courses] = await Promise.all([
    rowsOrNull<EventRow>("live events", q.from("activity_events").select("id, user_id, kind, meta, created_at").not("kind", "like", "admin_%").order("created_at", { ascending: false }).limit(60)),
    rowsOf<PaymentRow>("live payments", q.from("payments").select(PAYMENT_COLUMNS).eq("status", "paid").order("updated_at", { ascending: false }).limit(25)),
    rowsOf<CodeRow>("live codes", q.from("activation_codes").select("id, plan, duration_months, redeemed_at, redeemed_by").eq("status", "redeemed").order("redeemed_at", { ascending: false }).limit(25)),
    rowsOf<{ id: string | number; user_id: string; title: string | null; created_at: string }>(
      "live courses",
      q.from("user_courses").select("id, user_id, title, created_at").order("created_at", { ascending: false }).limit(25)
    ),
  ]);

  const ids = [...(events ?? []).map((e) => e.user_id), ...payments.map((p) => p.user_id), ...codes.map((c) => c.redeemed_by), ...courses.map((c) => c.user_id)];
  if (ids.some((id) => id && !core.byId.has(id))) core = await loadCore(10_000);

  const items: FeedItem[] = [];
  const add = (id: string, at: number, userId: string | null | undefined, text: string, group: ActivityGroup) => {
    if (!(at > 0)) return;
    const p = userId ? core.byId.get(userId) : undefined;
    if (p?.isAdmin) return;
    items.push({ id, at: isoOf(at), userId: userId ?? null, who: p?.short ?? "Nouvel étudiant", context: p?.context ?? "", text, group });
  };
  for (const e of events ?? []) {
    const info = activityInfo(e.kind);
    const title = str(e.meta?.title);
    add(`e:${e.id}`, toMs(e.created_at), e.user_id, title ? `${info.verb} — « ${title} »` : info.verb, info.group);
  }
  for (const p of payments) {
    const method = methodOf(p);
    add(`p:${p.id}`, paidAtOf(p), p.user_id, `a payé ${Math.round(num(p.amount)).toLocaleString("fr-FR")} DZD via Chargily${method === "Chargily" ? "" : ` (${method})`}`, "billing");
  }
  for (const c of codes) add(`c:${c.id}`, toMs(c.redeemed_at), c.redeemed_by, `a activé un code d'accès (${codeLabel(c)})`, "billing");
  for (const c of courses) add(`u:${c.id}`, toMs(c.created_at), c.user_id, c.title ? `a importé un cours « ${str(c.title).slice(0, 80)} »` : "a importé un cours", "course");
  const recentSignups = core.people.filter((p) => !p.isAdmin && p.createdMs >= now - 14 * DAY_MS).sort((a, b) => b.createdMs - a.createdMs).slice(0, 25);
  for (const p of recentSignups) add(`s:${p.id}`, p.createdMs, p.id, "vient de s'inscrire", "account");

  items.sort((a, b) => toMs(b.at) - toMs(a.at));
  return { generatedAt: isoOf(now), activityLog: events !== null, items: items.slice(0, 90) };
}

// ─── radar (founder tools) ───────────────────────────────────────────────────

function contactOf(p: Person, sub: SubRow | undefined, days: number, message: string): RadarContact {
  return {
    userId: p.id,
    name: p.name,
    email: p.email,
    context: p.context,
    planLabel: planLabel(sub?.plan),
    periodEnd: sub?.period_end ?? null,
    days,
    lastActiveAt: isoOrNull(p.lastSeenMs),
    message,
  };
}

export async function buildRadar(origin: string): Promise<RadarData> {
  const now = Date.now();
  const since30 = now - 30 * DAY_MS;
  const since7 = now - 7 * DAY_MS;
  const q = db();
  const [core, replacements, attempts, roll24, roll7, roll30, cohortCourses, cohortLab, audit] = await Promise.all([
    loadCore(),
    softAll<{ user_id: string; created_at: string }>("radar replacements", () =>
      q.from("user_device_replacements").select("user_id, created_at").gte("created_at", isoOf(since30)).order("created_at")
    ),
    softAll<{ user_id: string | null; outcome: string }>("radar attempts", () =>
      q.from("activation_code_attempts").select("user_id, outcome, created_at").gte("created_at", isoOf(since7)).neq("outcome", "success").order("created_at")
    ),
    activityRollup(now - DAY_MS),
    activityRollup(since7),
    activityRollup(since30),
    softAll<{ user_id: string }>("radar courses", () => q.from("user_courses").select("user_id, created_at").gte("created_at", isoOf(since30)).order("created_at")),
    softAll<{ user_id: string }>("radar lab", () => q.from("user_lab_history").select("user_id, first_opened_at").gte("first_opened_at", isoOf(since30)).order("first_opened_at")),
    rowsOrNull<EventRow>("radar audit", q.from("activity_events").select("id, user_id, kind, meta, created_at").like("kind", "admin_%").order("created_at", { ascending: false }).limit(60)),
  ]);

  const replacementsBy = new Map<string, number>();
  for (const r of replacements) replacementsBy.set(r.user_id, (replacementsBy.get(r.user_id) ?? 0) + 1);
  const failedBy = new Map<string, number>();
  for (const a of attempts) if (a.user_id) failedBy.set(a.user_id, (failedBy.get(a.user_id) ?? 0) + 1);

  const students = core.people.filter((p) => !p.isAdmin);
  const sharing: RadarSharing[] = [];
  const renewSoon: RadarContact[] = [];
  const lapsed: RadarContact[] = [];
  const dormant: RadarContact[] = [];
  const billingUrl = `${origin}/dashboard/billing`;

  for (const p of students) {
    const devices = core.devices.get(p.id) ?? [];
    const reasons: string[] = [];
    let score = 0;
    const replaced = replacementsBy.get(p.id) ?? 0;
    if (replaced >= 2) {
      score += Math.min(4, replaced);
      reasons.push(`${replaced} remplacements d'appareil en 30 j`);
    }
    const families = Array.from(new Set(devices.map((d) => deviceFamily(d.label))));
    if (families.includes("iPhone") && families.includes("Android")) {
      score += 2;
      reasons.push("iPhone + Android sur le même compte");
    }
    if (devices.length >= 3) {
      score += 1;
      reasons.push(`${devices.length} appareils enregistrés (${families.join(", ")})`);
    }
    const liveNow = devices.filter((d) => toMs(d.last_seen_at) >= now - ONLINE_WINDOW_MS).length;
    if (liveNow >= 2) {
      score += 2;
      reasons.push(`${liveNow} appareils actifs en même temps`);
    }
    const burst = roll24?.get(p.id)?.events ?? 0;
    const previousDaily = Math.max(1, ((roll7?.get(p.id)?.events ?? 0) - burst) / 6);
    if (burst >= 30) {
      score += 2;
      reasons.push(`${burst} lancements IA en 24 h`);
    } else if (burst >= 15 && burst >= 3 * previousDaily) {
      score += 1;
      reasons.push(`Pic : ${burst} lancements IA en 24 h (×${Math.round(burst / previousDaily)} vs sa moyenne)`);
    }
    const failed = failedBy.get(p.id) ?? 0;
    if (failed >= 3) {
      score += failed >= 5 ? 2 : 1;
      reasons.push(`${failed} codes refusés en 7 j`);
    }
    const sub = core.subs.get(p.id);
    const { status, active } = classify(sub, now);
    if (score >= 2) sharing.push({ userId: p.id, name: p.name, email: p.email, context: p.context, status, score, reasons, devices: devices.length });

    const end = toMs(sub?.period_end);
    if (active && end - now <= 7 * DAY_MS) {
      const days = Math.max(0, Math.ceil((end - now) / DAY_MS));
      renewSoon.push(
        contactOf(
          p,
          sub,
          days,
          `Salam ${p.first} 👋\nTon abonnement MedArt AI (${planLabel(sub?.plan)}) se termine le ${dateFr(end)}${days <= 1 ? "" : ` (dans ${days} jours)`}.\nPour garder tes Résumés, QCM, Cartes mentales et le Copilot sans interruption, renouvelle-le en 1 minute ici : ${billingUrl}\nBonnes révisions ! — L'équipe MedArt AI`
        )
      );
    } else if (!active && status === "expired" && end > 0 && end >= now - 14 * DAY_MS) {
      const days = Math.max(0, Math.floor((now - end) / DAY_MS));
      lapsed.push(
        contactOf(
          p,
          sub,
          days,
          `Salam ${p.first} 👋\nTon abonnement MedArt AI s'est terminé le ${dateFr(end)}. Tes cours et tes générations t'attendent toujours : réactive ton accès en 1 minute ici : ${billingUrl}\nOn reste dispo si tu as la moindre question. — L'équipe MedArt AI`
        )
      );
    }
    const lastActive = Math.max(p.lastSeenMs, roll30?.get(p.id)?.lastAt ?? 0);
    if (active && lastActive > 0 && lastActive < now - 7 * DAY_MS) {
      const days = Math.floor((now - lastActive) / DAY_MS);
      dormant.push(
        contactOf(
          p,
          sub,
          days,
          `Salam ${p.first} 👋\nOn ne t'a pas vu sur MedArt AI depuis ${days} jours — ton abonnement reste actif jusqu'au ${dateFr(end)}.\nImporte ton prochain cours et lance un Résumé ou un QCM en 30 secondes : ${origin}/dashboard\nBon courage pour tes révisions ! — L'équipe MedArt AI`
        )
      );
    }
  }

  const cohort = students.filter((p) => p.createdMs >= since30);
  const cohortIds = new Set(cohort.map((p) => p.id));
  const imported = new Set(cohortCourses.map((r) => r.user_id).filter((id) => cohortIds.has(id)));
  const usedAi = new Set(cohortLab.map((r) => r.user_id).filter((id) => cohortIds.has(id)));
  for (const p of cohort) {
    if ((roll30?.get(p.id)?.events ?? 0) > 0 || num(core.subs.get(p.id)?.generations_used) > 0) usedAi.add(p.id);
  }
  const paidCohort = cohort.filter((p) => classify(core.subs.get(p.id), now).status !== "free").length;

  return {
    generatedAt: isoOf(now),
    activityLog: roll30 !== null,
    sharing: sharing.sort((a, b) => b.score - a.score).slice(0, 60),
    renewSoon: renewSoon.sort((a, b) => a.days - b.days),
    lapsed: lapsed.sort((a, b) => a.days - b.days),
    dormant: dormant.sort((a, b) => b.days - a.days).slice(0, 80),
    funnel: { windowDays: 30, cohort: cohort.length, imported: imported.size, usedAi: usedAi.size, paid: paidCohort },
    audit: (audit ?? []).map((e) => {
      const p = e.user_id ? core.byId.get(e.user_id) : undefined;
      return {
        at: e.created_at,
        label: activityInfo(e.kind).label,
        target: p ? `${p.name}${p.email ? ` (${p.email})` : ""}` : "Compte supprimé",
        detail: eventDetail(e.meta) ?? "",
      };
    }),
  };
}
