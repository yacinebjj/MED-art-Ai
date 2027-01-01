/**
 * « Support & Avis »: what the student's form (components/support), its server
 * (app/api/support, lib/support-server.ts) and the admin console
 * (components/admin/SupportTab.tsx) share — the vocabulary, the limits, and the
 * one check every message goes through. Plain data and pure functions, safe in
 * any bundle. The database holds the same limits
 * (supabase/migrations/20261229_support_tickets.sql, and
 * 20270110_medical_reports.sql for the medical errors).
 */

import { pageOf } from "@/lib/support-page";

export const SUPPORT_TYPES = ["feedback", "issue"] as const;
export type SupportType = (typeof SUPPORT_TYPES)[number];

export const SUPPORT_STATUSES = ["new", "in_progress", "resolved"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

/** "medical" first: of all a student can tell us, something false in a lesson matters most. */
export const SUPPORT_CATEGORIES = ["medical", "bug", "generation", "audio", "account", "billing", "other"] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

/** What a report points at: words the app copies from the screen. One on a whole lesson has only its name (`place`). */
export const SUPPORT_ABOUT_KINDS = ["passage", "question", "answer", "case"] as const;
export interface SupportAbout {
  kind: (typeof SUPPORT_ABOUT_KINDS)[number];
  text: string;
}
/** Enough for a question, its choices and its correction. */
export const SUPPORT_ABOUT_MAX = 1800;
/** The database takes 8,000 bytes of context in all; an Arabic letter weighs two, an emoji four. */
const ABOUT_MAX_BYTES = 3600;

/** What an opinion is about: quick tags, next to the stars. */
export const SUPPORT_TOPICS = ["copilot", "explication", "resume", "qcm", "cases", "tableau", "slides", "flashcards", "exams", "design", "speed", "price"] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];
export const SUPPORT_MAX_TOPICS = 5;

/** Counted in characters as a person sees them typed (code points), like char_length() in the database. */
export const SUPPORT_MESSAGE_MIN = 10;
export const SUPPORT_MESSAGE_MAX = 2000;
export const SUPPORT_NOTE_MAX = 4000;
export const SUPPORT_REPLY_MAX = 2000;

/** One picture per message. The browser shrinks it first; the server makes its own copy. */
export const SUPPORT_IMAGE_MAX_BYTES = 3 * 1024 * 1024;

/** An answer older than this is no longer news. */
export const SUPPORT_NEWS_DAYS = 14;

/** Why a message was not taken. */
export type SupportRefusal =
  | "auth"
  | "origin"
  | "invalid"
  | "type"
  | "rating"
  | "category"
  | "message_short"
  | "message_long"
  | "image_format"
  | "image_size"
  | "limited"
  | "missing"
  | "server";

export interface SupportFailure {
  /** Path of the API call that failed, without its parameters. */
  path: string;
  status: number;
  /** Seconds between the failure and the message. */
  ago: number;
}

/**
 * The technical context sent with a message (`metadata` in the database). The
 * browser proposes it, cleanContext() keeps what it knows, and the server adds
 * what it sees itself (device, userAgent). Shown to the student before sending.
 */
export interface SupportContext {
  /** Where the student was: « /dashboard/module/12?course=345 ». */
  page?: string;
  /** The course open on that page. */
  place?: string;
  /** The pages just before, most recent first. */
  trail?: string[];
  /** Usable area and whole screen, in CSS pixels: « 390×844 ». */
  viewport?: string;
  screen?: string;
  pixelRatio?: number;
  theme?: "light" | "dark";
  language?: "fr" | "en";
  /** Installed as an app, in a browser tab, or inside another app (Instagram, Facebook…). */
  opened?: "installed" | "browser" | "in_app";
  touch?: boolean;
  online?: boolean;
  /** Date and time on the student's device, with its time zone. */
  localTime?: string;
  timeZone?: string;
  /** The last script error the page met. */
  error?: string;
  /** The last API calls that failed, most recent first. */
  failures?: SupportFailure[];
  /** « Code de référence » of the error screen the message was sent from. */
  reference?: string;
  /** What the report points at, as it was on screen. */
  about?: SupportAbout;
  /** Quick tags of an opinion. */
  topics?: SupportTopic[];
  /** Added by the server, from the request itself. */
  device?: string;
  userAgent?: string;
}

/** A message as its author sees it: never the team's internal note. */
export interface SupportTicketView {
  id: string;
  type: SupportType;
  rating: number | null;
  category: SupportCategory | null;
  message: string;
  status: SupportStatus;
  reply: string | null;
  repliedAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

/** What GET /api/support answers. */
export interface SupportHistoryResponse {
  success: boolean;
  /** false until the migration has run. */
  available: boolean;
  tickets: SupportTicketView[];
}

/** What POST /api/support answers. */
export type SupportSendResponse =
  | {
      success: true;
      ticket: SupportTicketView;
      /** "failed": the message is in, its picture is not. */
      screenshot: "none" | "saved" | "failed";
    }
  | { success: false; reason: SupportRefusal; retryAfter?: number };

/** What the bell of the dashboard tells a student: the team answered, or solved their problem. */
export interface SupportNews {
  id: string;
  kind: "reply" | "resolved";
  at: string;
}

export interface SupportAdminRow extends SupportTicketView {
  userId: string;
  name: string;
  email: string;
  /** « 3e année · Médecine » */
  study: string;
  context: SupportContext;
  note: string | null;
  /** Private picture, through a link signed for 10 minutes. */
  screenshotUrl: string | null;
  updatedAt: string;
}

/** What an action of the team changed, to refresh the message on screen. */
export type SupportChanged = Pick<SupportAdminRow, "id" | "status" | "note" | "reply" | "repliedAt" | "resolvedAt" | "updatedAt">;

export interface SupportOverview {
  counts: Record<SupportType, Record<SupportStatus, number>>;
  /** Problems not solved yet, by category. */
  openCategories: Partial<Record<SupportCategory, number>>;
  /** Opinions of the last 30 days: how many of 1, 2, 3, 4 and 5 stars. */
  stars: number[];
  topics: { id: SupportTopic; n: number }[];
  /** Median time from a problem to its « Résolu », over 30 days. */
  resolveMinutes: number | null;
}

export interface SupportAdminData {
  /** false until the migration has run: everything else is then empty. */
  available: boolean;
  overview: SupportOverview;
  rows: SupportAdminRow[];
  /** Pass it back as « cursor » for the older messages; null at the end. */
  next: string | null;
}

export interface SupportSummary {
  available: boolean;
  /** Messages nobody has taken yet: the badge of the tab. */
  fresh: number;
}

/** « #A3F9C2 »: what the student and the team can quote to each other. */
export const ticketReference = (id: string): string => `#${id.slice(0, 6).toUpperCase()}`;

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === "string" && (list as readonly string[]).includes(value);
export const isSupportType = (value: unknown): value is SupportType => oneOf(SUPPORT_TYPES, value);
export const isSupportStatus = (value: unknown): value is SupportStatus => oneOf(SUPPORT_STATUSES, value);
export const isSupportCategory = (value: unknown): value is SupportCategory => oneOf(SUPPORT_CATEGORIES, value);
export const isSupportTopic = (value: unknown): value is SupportTopic => oneOf(SUPPORT_TOPICS, value);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

// ─── text ────────────────────────────────────────────────────────────────────

/** A character PostgreSQL cannot store, or that nobody typed: controls (tab and new line stay) and halves of an emoji. */
function unwanted(char: string): boolean {
  const code = char.codePointAt(0)!;
  return (code < 32 && code !== 9 && code !== 10) || (code >= 127 && code < 160) || (code >= 0xd800 && code <= 0xdfff);
}

const charsOf = (text: string): string[] => Array.from(text).filter((char) => !unwanted(char));

/** A long text as it is stored: one kind of new line, never more than one blank line in a row, no blank edges. */
export function cleanText(value: unknown): string {
  if (typeof value !== "string") return "";
  return charsOf(value.replace(/\r\n?/g, "\n"))
    .join("")
    .split("\n")
    .map((part) => part.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const countChars = (text: string): number => Array.from(text).length;

/** One short line, cut at `max` characters. */
function line(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = charsOf(value.slice(0, max * 8).replace(/\s+/g, " "))
    .slice(0, max)
    .join("")
    .trim();
  return clean || undefined;
}

/** Bytes of a character once stored, in JSON. */
function weight(char: string): number {
  const code = char.codePointAt(0)!;
  if (code < 128) return '"\\\n\t'.includes(char) ? 2 : 1;
  return code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
}

/** The words a report points at, as they are kept: « … » where they were cut. Read twice, they come out the same. */
export function cutAbout(value: string): string {
  const chars = Array.from(cleanText(value.slice(0, SUPPORT_ABOUT_MAX * 4)));
  let bytes = 0;
  let kept = 0;
  while (kept < chars.length && kept < SUPPORT_ABOUT_MAX && (bytes += weight(chars[kept])) <= ABOUT_MAX_BYTES) kept += 1;
  return kept === chars.length ? chars.join("") : `${chars.slice(0, kept).join("").trimEnd()}…`;
}

// ─── context ─────────────────────────────────────────────────────────────────

const SIZE = /^\d{2,5}×\d{2,5}$/;
const size = (value: unknown): string | undefined => (typeof value === "string" && SIZE.test(value) ? value : undefined);
const flag = (value: unknown): boolean | undefined => (typeof value === "boolean" ? value : undefined);
const choice = <T extends string>(list: readonly T[], value: unknown): T | undefined => (oneOf(list, value) ? value : undefined);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value.slice(0, 20) : []);

function failuresOf(value: unknown): SupportFailure[] {
  return list(value).flatMap((item) => {
    const { path, status, ago } = (item ?? {}) as Record<string, unknown>;
    const call = pageOf(path)?.split("?")[0];
    if (!call || !Number.isInteger(status) || Number(status) < 400 || Number(status) > 599) return [];
    return [{ path: call.slice(0, 120), status: Number(status), ago: Math.max(0, Math.min(86_400, Math.round(Number(ago)) || 0)) }];
  });
}

function aboutOf(value: unknown): SupportAbout | undefined {
  const { kind, text } = (value ?? {}) as Record<string, unknown>;
  const known = choice(SUPPORT_ABOUT_KINDS, kind);
  const words = typeof text === "string" ? cutAbout(text) : "";
  return known && words ? { kind: known, text: words } : undefined;
}

function drop<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined && !(Array.isArray(item) && item.length === 0))) as T;
}

/**
 * Keeps, from what a browser sent, only the facts this file knows, each in its
 * own shape and length: whatever comes in, what goes out is small and harmless.
 * `topics` belongs to an opinion only, `about` to a problem only. `device` and
 * `userAgent` are left to the server.
 */
export function cleanContext(value: unknown, type: SupportType): SupportContext {
  const raw = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const ratio = Number(raw.pixelRatio);
  return drop<SupportContext>({
    page: pageOf(raw.page),
    place: line(raw.place, 160),
    trail: list(raw.trail).flatMap((item) => pageOf(item) ?? []).slice(0, 3),
    viewport: size(raw.viewport),
    screen: size(raw.screen),
    pixelRatio: ratio > 0 && ratio <= 10 ? Math.round(ratio * 100) / 100 : undefined,
    theme: choice(["light", "dark"], raw.theme),
    language: choice(["fr", "en"], raw.language),
    opened: choice(["installed", "browser", "in_app"], raw.opened),
    touch: flag(raw.touch),
    online: flag(raw.online),
    localTime: typeof raw.localTime === "string" && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(raw.localTime) ? raw.localTime : undefined,
    timeZone: typeof raw.timeZone === "string" && /^[\w+/-]{1,48}$/.test(raw.timeZone) ? raw.timeZone : undefined,
    error: line(raw.error, 240),
    failures: failuresOf(raw.failures).slice(0, 3),
    reference: typeof raw.reference === "string" && /^[\w-]{1,64}$/.test(raw.reference) ? raw.reference : undefined,
    about: type === "issue" ? aboutOf(raw.about) : undefined,
    topics: type === "feedback" ? Array.from(new Set(list(raw.topics).filter(isSupportTopic))).slice(0, SUPPORT_MAX_TOPICS) : undefined,
  });
}

/**
 * The same, read back for the team: an account can write its own row without
 * going through the server, so nothing of that column is taken for granted.
 */
export function storedContext(value: unknown, type: SupportType): SupportContext {
  const { device, userAgent } = (value ?? {}) as Record<string, unknown>;
  return drop<SupportContext>({ ...cleanContext(value, type), device: line(device, 120), userAgent: line(userAgent, 320) });
}

// ─── the one check ───────────────────────────────────────────────────────────

export interface SupportInput {
  type: SupportType;
  rating: number | null;
  category: SupportCategory | null;
  message: string;
  /** Drawn by the browser for this sending: the same one, sent twice, is one message. */
  clientKey: string;
  context: SupportContext;
}

/** What is missing in a message, in the order the form shows it; null when it can go. */
export function supportProblem(draft: { type: unknown; rating: unknown; category: unknown; message: unknown }): SupportRefusal | null {
  if (!isSupportType(draft.type)) return "type";
  if (draft.type === "feedback" && !(Number.isInteger(draft.rating) && Number(draft.rating) >= 1 && Number(draft.rating) <= 5)) return "rating";
  if (draft.type === "issue" && !isSupportCategory(draft.category)) return "category";
  // Far too long: not worth reading.
  if (typeof draft.message === "string" && draft.message.length > SUPPORT_MESSAGE_MAX * 10) return "message_long";
  const length = countChars(cleanText(draft.message));
  if (length < SUPPORT_MESSAGE_MIN) return "message_short";
  return length > SUPPORT_MESSAGE_MAX ? "message_long" : null;
}

/** Reads what a browser sent. Whatever does not belong to the kind of message (a rating on a problem…) is dropped. */
export function readSupportInput(value: unknown): { ok: true; input: SupportInput } | { ok: false; reason: SupportRefusal } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, reason: "invalid" };
  const raw = value as Record<string, unknown>;
  const reason = supportProblem({ type: raw.type, rating: raw.rating, category: raw.category, message: raw.message });
  if (reason) return { ok: false, reason };
  if (!isUuid(raw.clientKey)) return { ok: false, reason: "invalid" };
  const type = raw.type as SupportType;
  return {
    ok: true,
    input: {
      type,
      rating: type === "feedback" ? Number(raw.rating) : null,
      category: type === "issue" ? (raw.category as SupportCategory) : null,
      message: cleanText(raw.message),
      clientKey: raw.clientKey.toLowerCase(),
      context: cleanContext(raw.context, type),
    },
  };
}
