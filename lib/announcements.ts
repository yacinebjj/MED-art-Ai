import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";
import type { AnnouncementTone, AnnouncementView } from "@/lib/admin/types";

/**
 * Global announcement banner (public.platform_announcements), written from
 * /admin and shown to every student by components/layout/AnnouncementBanner.
 * One active announcement at a time. Every read fails soft (null) so a
 * missing table or a database hiccup never reaches a student page.
 */

const TONES: AnnouncementTone[] = ["info", "success", "warning", "urgent"];
const COLUMNS = "id, message, tone, link_url, link_label, active, starts_at, ends_at, created_at";
const ALGIERS_OFFSET_MS = 3_600_000;

interface AnnouncementRow {
  id: string;
  message: string;
  tone: string;
  link_url: string | null;
  link_label: string | null;
  active: boolean;
  starts_at: string;
  ends_at: string | null;
  created_at: string;
}

export class AnnouncementError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function view(row: AnnouncementRow): AnnouncementView {
  return {
    id: row.id,
    message: row.message,
    tone: TONES.includes(row.tone as AnnouncementTone) ? (row.tone as AnnouncementTone) : "info",
    linkUrl: row.link_url,
    linkLabel: row.link_label,
    active: row.active,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    createdAt: row.created_at,
  };
}

const isMissing = (error: { code?: string; message?: string } | null): boolean =>
  Boolean(error && (error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(error.message ?? "")));

export async function readActiveAnnouncement(): Promise<AnnouncementView | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const nowIso = new Date().toISOString();
    const { data, error } = await getSupabaseAdmin()
      .from("platform_announcements")
      .select(COLUMNS)
      .eq("active", true)
      .lte("starts_at", nowIso)
      .order("starts_at", { ascending: false })
      .limit(5);
    if (error) return null;
    const now = Date.now();
    const row = ((data ?? []) as AnnouncementRow[]).find((r) => !r.ends_at || Date.parse(r.ends_at) > now);
    return row ? view(row) : null;
  } catch {
    return null;
  }
}

export async function listAnnouncements(): Promise<{ available: boolean; items: AnnouncementView[] }> {
  const { data, error } = await getSupabaseAdmin().from("platform_announcements").select(COLUMNS).order("created_at", { ascending: false }).limit(20);
  if (error) {
    if (isMissing(error)) return { available: false, items: [] };
    throw error;
  }
  return { available: true, items: ((data ?? []) as AnnouncementRow[]).map(view) };
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** https:// links, or an in-app path such as /dashboard/billing — nothing else. */
function safeLink(raw: string): string | null {
  if (!raw) return null;
  if (/^\/(?![/\\])[^\s\\]*$/.test(raw)) return raw.slice(0, 500);
  try {
    const url = new URL(raw);
    if (url.protocol === "https:") return url.toString().slice(0, 500);
  } catch {
    // falls through
  }
  throw new AnnouncementError("Lien invalide : utilise une adresse https://… ou un chemin /dashboard/…");
}

export async function createAnnouncement(input: Record<string, unknown>, adminId: string): Promise<void> {
  const message = text(input.message, 400);
  if (!message) throw new AnnouncementError("Le message est vide.");
  const tone = TONES.includes(input.tone as AnnouncementTone) ? (input.tone as AnnouncementTone) : "info";
  const linkUrl = safeLink(text(input.linkUrl, 500));
  const linkLabel = linkUrl ? text(input.linkLabel, 60) || "En savoir plus" : null;
  let endsAt: string | null = null;
  const endsOn = text(input.endsOn, 10);
  if (endsOn) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endsOn);
    if (!match) throw new AnnouncementError("Date de fin invalide.");
    const end = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59) - ALGIERS_OFFSET_MS;
    if (end <= Date.now()) throw new AnnouncementError("La date de fin doit être dans le futur.");
    endsAt = new Date(end).toISOString();
  }
  const supabase = getSupabaseAdmin();
  const nowIso = new Date().toISOString();
  const { error: offError } = await supabase.from("platform_announcements").update({ active: false, updated_at: nowIso }).eq("active", true);
  if (offError) {
    if (isMissing(offError)) throw new AnnouncementError("Applique d'abord la migration SQL 20261210 (table platform_announcements).", 409);
    throw offError;
  }
  const { error } = await supabase.from("platform_announcements").insert({
    message,
    tone,
    link_url: linkUrl,
    link_label: linkLabel,
    active: true,
    starts_at: nowIso,
    ends_at: endsAt,
    created_by: adminId,
  });
  if (error) throw error;
}

export async function setAnnouncementActive(id: string, active: boolean): Promise<void> {
  const supabase = getSupabaseAdmin();
  const nowIso = new Date().toISOString();
  if (active) {
    const { error: offError } = await supabase.from("platform_announcements").update({ active: false, updated_at: nowIso }).eq("active", true);
    if (offError) throw offError;
  }
  const { data, error } = await supabase.from("platform_announcements").update({ active, updated_at: nowIso }).eq("id", id).select("id");
  if (error) throw error;
  if (!Array.isArray(data) || data.length === 0) throw new AnnouncementError("Annonce introuvable.", 404);
}
