import { waitUntil } from "@vercel/functions";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { sniffImage } from "@/lib/baridimob-forensics";
import {
  SUPPORT_IMAGE_MAX_BYTES,
  SUPPORT_NEWS_DAYS,
  isSupportTopic,
  isUuid,
  storedContext,
  type SupportAdminData,
  type SupportAdminRow,
  type SupportCategory,
  type SupportChanged,
  type SupportContext,
  type SupportInput,
  type SupportNews,
  type SupportOverview,
  type SupportRefusal,
  type SupportStatus,
  type SupportSummary,
  type SupportTicketView,
  type SupportType,
} from "@/lib/support";

/**
 * Server side of « Support & Avis » (supabase/migrations/20261229_support_tickets.sql).
 * Students write and read back their own messages through app/api/support, the
 * team works on all of them through app/api/admin/support: both prove who is
 * asking before they call this file, the only one that touches the table and
 * the private bucket. The anti-spam limit lives in the database, where every
 * instance of the server meets it.
 */

export const SUPPORT_BUCKET = "support-screenshots";
const TABLE = "support_tickets";
const SIGNED_URL_SECONDS = 10 * 60;
const HISTORY = 30;
const PAGE = 40;
/** Decoding stops there: far above any screen, far below what would exhaust the server. */
const MAX_PIXELS = 50_000_000;

/** Never admin_note: the student's own columns only. `medical`: see MEDICAL_BEFORE. */
const VIEW_COLUMNS = "id, type, rating, category, message, status, admin_reply, replied_at, resolved_at, created_at, medical:metadata->medical";

/**
 * How a medical error is kept until 20270110_medical_reports.sql has run: the
 * database refuses the word « medical » before, so the report goes under
 * « generation », with this mark. The migration gives it its own category.
 */
const MEDICAL_BEFORE = { category: "generation", mark: { medical: true } } as const;

interface ViewRow {
  id: string;
  type: SupportType;
  rating: number | null;
  category: SupportCategory | null;
  message: string;
  status: SupportStatus;
  admin_reply: string | null;
  replied_at: string | null;
  resolved_at: string | null;
  created_at: string;
  medical?: unknown;
}

interface AdminDbRow extends ViewRow {
  user_id: string;
  /** Read through storedContext() only. */
  metadata: unknown;
  screenshot_path: string | null;
  admin_note: string | null;
  updated_at: string;
}

interface DbError {
  code?: string;
  message?: string;
  details?: string | null;
}

/** The migration has not run yet (table or function unknown to PostgreSQL or to PostgREST). */
export function isMissingSupport(error: unknown): boolean {
  return ["42P01", "42883", "PGRST202", "PGRST205"].includes((error as DbError | null)?.code ?? "");
}

function viewOf(row: ViewRow): SupportTicketView {
  return {
    id: row.id,
    type: row.type,
    rating: row.rating,
    category: row.category === MEDICAL_BEFORE.category && row.medical === true ? "medical" : row.category,
    message: row.message,
    status: row.status,
    reply: row.admin_reply,
    repliedAt: row.replied_at,
    resolvedAt: row.resolved_at,
    createdAt: row.created_at,
  };
}

// ─── the student ─────────────────────────────────────────────────────────────

/** The facts of the request itself, over what the browser said. iPadOS presents itself as a Mac; no Mac has a touch screen. */
export function withRequestFacts(context: SupportContext, userAgent: string | null, device: string): SupportContext {
  const agent = (userAgent ?? "").replace(/[^\x20-\x7e]/g, "").trim().slice(0, 320);
  return { ...context, device: context.touch ? device.replace(/^Mac\b/, "iPad") : device, ...(agent ? { userAgent: agent } : {}) };
}

/** Can this file be attached at all? Its bytes decide, never its name. */
export function pictureProblem(bytes: Uint8Array): SupportRefusal | null {
  if (bytes.byteLength > SUPPORT_IMAGE_MAX_BYTES) return "image_size";
  const facts = sniffImage(bytes);
  if (!facts) return "image_format";
  return facts.width * facts.height > MAX_PIXELS ? "image_size" : null;
}

/** The copy that is kept: upright, at most 1600×4800, and nothing left of the original file (place, phone, date). */
async function pictureCopy(bytes: Uint8Array): Promise<Buffer> {
  const { default: sharp } = await import("sharp");
  const drawn = sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: "error" }).rotate().resize({ width: 1600, height: 4800, fit: "inside", withoutEnlargement: true });
  const copy = await drawn.clone().webp({ quality: 82 }).toBuffer();
  return copy.byteLength <= SUPPORT_IMAGE_MAX_BYTES ? copy : drawn.clone().webp({ quality: 50 }).toBuffer();
}

/** False when the picture could not be kept: the message itself is already safe. */
async function attachPicture(userId: string, ticketId: string, bytes: Uint8Array): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const path = `${userId}/${ticketId}.webp`;
  try {
    const { error } = await supabase.storage.from(SUPPORT_BUCKET).upload(path, await pictureCopy(bytes), { contentType: "image/webp", upsert: true });
    if (error) throw error;
    const { error: linkError } = await supabase.from(TABLE).update({ screenshot_path: path }).eq("id", ticketId).eq("user_id", userId);
    if (linkError) throw linkError;
    return true;
  } catch (error) {
    console.error("[support] capture non enregistrée:", (error as Error | null)?.message ?? error);
    return false;
  }
}

export type SendOutcome =
  | { ok: true; ticket: SupportTicketView; screenshot: "none" | "saved" | "failed"; repeated: boolean }
  | { ok: false; reason: SupportRefusal; retryAfter?: number };

/**
 * Saves a message, then its picture: a picture that fails never costs the
 * message. The same sending received twice (double tap, answer lost on the way)
 * gives the message already saved, completed with its picture if it lacked it.
 */
export async function createTicket(userId: string, input: SupportInput, picture: Uint8Array | null): Promise<SendOutcome> {
  const supabase = getSupabaseAdmin();
  const columns = `${VIEW_COLUMNS}, screenshot_path`;
  type Saved = ViewRow & { screenshot_path: string | null };
  const insert = (category: SupportCategory | null, metadata: object) =>
    supabase
      .from(TABLE)
      .insert({
        user_id: userId,
        type: input.type,
        rating: input.rating,
        category,
        message: input.message,
        metadata,
        client_key: input.clientKey,
      })
      .select(columns)
      .single<Saved>();
  let inserted = await insert(input.category, input.context);
  // 23514: a word this database does not know yet.
  if (input.category === "medical" && inserted.error?.code === "23514") inserted = await insert(MEDICAL_BEFORE.category, { ...input.context, ...MEDICAL_BEFORE.mark });

  let row = inserted.data;
  const error = inserted.error as DbError | null;
  if (error) {
    if (error.message === "support_rate_limited") return { ok: false, reason: "limited", retryAfter: Math.max(1, Number(error.details) || 60) };
    if (isMissingSupport(error)) return { ok: false, reason: "missing" };
    if (error.code !== "23505") throw error;
    const known = await supabase.from(TABLE).select(columns).eq("user_id", userId).eq("client_key", input.clientKey).single<Saved>();
    if (known.error) throw known.error;
    row = known.data;
  }
  if (!row) throw new Error("support_tickets: no row");
  let screenshot: "none" | "saved" | "failed" = row.screenshot_path ? "saved" : "none";
  if (picture && !row.screenshot_path) screenshot = (await attachPicture(userId, row.id, picture)) ? "saved" : "failed";
  return { ok: true, ticket: viewOf(row), screenshot, repeated: Boolean(error) };
}

/**
 * A medical error is not left waiting for someone to open the console: the
 * team's own phones say it (lib/push/admin-alerts.ts). Background only: never
 * holds back the student's answer.
 */
export function alertMedicalReport({ id, message }: Pick<SupportTicketView, "id" | "message">, place?: string): void {
  const words = Array.from(message.replace(/\s+/g, " "));
  const said = words.length > 120 ? `${words.slice(0, 120).join("").trimEnd()}…` : words.join("");
  const task = import("@/lib/push/admin-alerts")
    .then(({ dispatchAdminAlert }) =>
      dispatchAdminAlert({
        title: "🩺 MedArt AI Admin — Erreur médicale signalée",
        body: [place, `« ${said} »`].filter(Boolean).join(" · "),
        url: "/admin?tab=support",
        tag: `medart-admin-medical-${id}`,
      })
    )
    .catch((error) => console.warn("[support] alerte non envoyée à l'équipe:", error instanceof Error ? error.message : error));
  try {
    waitUntil(task);
  } catch {
    /* outside Vercel the promise simply runs on */
  }
}

/** Their own messages, most recent first; null until the migration has run. */
export async function listOwnTickets(userId: string): Promise<SupportTicketView[] | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select(VIEW_COLUMNS).eq("user_id", userId).order("created_at", { ascending: false }).limit(HISTORY);
  if (error) {
    if (isMissingSupport(error)) return null;
    throw error;
  }
  return ((data ?? []) as ViewRow[]).map(viewOf);
}

/**
 * The last thing the team did for this student, for the bell of the dashboard:
 * an answer, or a problem solved. Never throws, says nothing before the
 * migration: the dashboard does not depend on it.
 */
export async function latestSupportNews(userId: string): Promise<SupportNews | null> {
  const since = Date.now() - SUPPORT_NEWS_DAYS * 86_400_000;
  try {
    const { data, error } = await getSupabaseAdmin().from(TABLE).select("id, type, replied_at, resolved_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(HISTORY);
    if (error) throw error;
    const news = ((data ?? []) as Pick<ViewRow, "id" | "type" | "replied_at" | "resolved_at">[]).flatMap((row): SupportNews[] => {
      if (row.replied_at) return [{ id: row.id, kind: "reply", at: row.replied_at }];
      return row.type === "issue" && row.resolved_at ? [{ id: row.id, kind: "resolved", at: row.resolved_at }] : [];
    });
    const latest = news.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
    return latest && Date.parse(latest.at) >= since ? latest : null;
  } catch (error) {
    if (!isMissingSupport(error)) console.error("[support] nouvelles illisibles:", (error as DbError | null)?.message ?? error);
    return null;
  }
}

// ─── the team ────────────────────────────────────────────────────────────────

/** The badge of the console: messages nobody has taken yet. */
export async function supportSummary(): Promise<SupportSummary> {
  const { count, error } = await getSupabaseAdmin().from(TABLE).select("id", { count: "exact", head: true }).eq("status", "new");
  // Before the migration this is a 404 without a body, which the client gives as « no error, no count ».
  return { available: !error && count !== null, fresh: count ?? 0 };
}

export interface SupportFilters {
  type?: SupportType;
  status?: SupportStatus;
  category?: SupportCategory;
  rating?: number;
  /** Words of the message, of the author's name or e-mail, or a reference (« #A3F9C2 »). */
  query?: string;
  /** `next` of the page before. */
  cursor?: string;
}

const EMPTY: SupportOverview = {
  counts: { feedback: { new: 0, in_progress: 0, resolved: 0 }, issue: { new: 0, in_progress: 0, resolved: 0 } },
  openCategories: {},
  stars: [0, 0, 0, 0, 0],
  topics: [],
  resolveMinutes: null,
};

const plain = (text: string): string => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function readCursor(cursor: string | undefined): { at: string; id: string } | null {
  const [at, id] = (cursor ?? "").split("~");
  return at && isUuid(id) && Number.isFinite(Date.parse(at)) ? { at, id } : null;
}

async function signedPictures(paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const { data, error } = await getSupabaseAdmin().storage.from(SUPPORT_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
  if (error) console.error("[support] liens des captures:", error.message);
  return new Map((data ?? []).flatMap((item) => (item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : [])));
}

/** Who wrote, by account: adminDirectory() of lib/admin/data.ts. */
type Directory = ReadonlyMap<string, { name: string; email: string; context: string }>;

/** One page of messages, most recent first, with their authors and the figures of the tab. */
export async function loadSupportAdmin(filters: SupportFilters, directory: Directory): Promise<SupportAdminData> {
  const supabase = getSupabaseAdmin();
  const query = filters.query?.trim();
  const words = query ? plain(query).split(/\s+/) : [];
  const authors = query
    ? Array.from(directory.entries()).flatMap(([id, person]) => (words.every((word) => plain(`${person.name} ${person.email}`).includes(word)) ? [id] : []))
    : null;
  const after = readCursor(filters.cursor);

  const [list, figures] = await Promise.all([
    supabase.rpc("support_admin_list", {
      p_type: filters.type ?? null,
      p_status: filters.status ?? null,
      p_category: filters.category ?? null,
      p_rating: filters.rating ?? null,
      p_query: query || null,
      p_user_ids: authors ? authors.slice(0, 500) : null,
      p_before: after?.at ?? null,
      p_before_id: after?.id ?? null,
      p_limit: PAGE + 1,
    }),
    supabase.rpc("support_overview"),
  ]);
  const error = list.error ?? figures.error;
  if (error) {
    if (isMissingSupport(error)) return { available: false, overview: EMPTY, rows: [], next: null };
    throw error;
  }

  const found = (list.data ?? []) as AdminDbRow[];
  const rows = found.slice(0, PAGE);
  const pictures = await signedPictures(rows.flatMap((row) => row.screenshot_path ?? []));
  const last = rows[rows.length - 1];
  const raw = figures.data as { counts: SupportOverview["counts"]; open_categories: SupportOverview["openCategories"]; stars: number[]; topics: { id: string; n: number }[]; resolve_minutes: number | null };
  return {
    available: true,
    overview: { counts: raw.counts, openCategories: raw.open_categories, stars: raw.stars, topics: raw.topics.flatMap(({ id, n }) => (isSupportTopic(id) ? [{ id, n }] : [])), resolveMinutes: raw.resolve_minutes },
    rows: rows.map((row): SupportAdminRow => {
      const author = directory.get(row.user_id);
      const { medical } = (row.metadata ?? {}) as Record<string, unknown>;
      return {
        ...viewOf({ ...row, medical }),
        userId: row.user_id,
        name: author?.name ?? "Étudiant",
        email: author?.email ?? "",
        study: author?.context ?? "",
        context: storedContext(row.metadata, row.type),
        note: row.admin_note,
        screenshotUrl: (row.screenshot_path && pictures.get(row.screenshot_path)) || null,
        updatedAt: row.updated_at,
      };
    }),
    next: found.length > PAGE && last ? `${last.created_at}~${last.id}` : null,
  };
}

export interface SupportChange {
  status?: SupportStatus;
  /** Internal: never shown to the student. */
  note?: string | null;
  /** Shown to the student in « Mes messages ». */
  reply?: string | null;
}

const REPLY_PUSH = {
  fr: { title: "MedArt AI · Support", body: "L'équipe a répondu à ton message." },
  en: { title: "MedArt AI · Support", body: "The team has answered your message." },
};

/** On the student's devices, when they accepted notifications. Background only: never holds back the admin's click. */
function tellStudent(userId: string, language: "fr" | "en"): void {
  const task = import("@/lib/push/dispatch")
    .then(({ dispatchPushToUser }) => dispatchPushToUser(userId, { ...REPLY_PUSH[language], url: "/dashboard?support=suivi" }))
    .catch((error) => console.warn("[support] notification non envoyée:", error instanceof Error ? error.message : error));
  try {
    waitUntil(task);
  } catch {
    /* outside Vercel the promise simply runs on */
  }
}

/** Null: no such message. The dates (updated, solved, answered) are kept by the database. */
export async function changeTicket(id: string, change: SupportChange): Promise<SupportChanged | null> {
  const table = () => getSupabaseAdmin().from(TABLE);
  const before = change.reply === undefined ? null : await table().select("admin_reply").eq("id", id).maybeSingle<{ admin_reply: string | null }>();
  if (before?.error) throw before.error;
  const { data, error } = await table()
    .update({
      ...(change.status ? { status: change.status } : {}),
      ...(change.note !== undefined ? { admin_note: change.note || null } : {}),
      ...(change.reply !== undefined ? { admin_reply: change.reply || null } : {}),
    })
    .eq("id", id)
    .select("id, user_id, type, status, admin_note, admin_reply, replied_at, resolved_at, updated_at, metadata")
    .maybeSingle<Omit<AdminDbRow, "message">>();
  if (error) throw error;
  if (!data) return null;
  if (data.admin_reply && before && before.data?.admin_reply !== data.admin_reply) tellStudent(data.user_id, storedContext(data.metadata, data.type).language ?? "fr");
  return { id: data.id, status: data.status, note: data.admin_note, reply: data.admin_reply, repliedAt: data.replied_at, resolvedAt: data.resolved_at, updatedAt: data.updated_at };
}
