import { NextRequest, NextResponse } from "next/server";
import { adminDirectory } from "@/lib/admin/data";
import { adminError, adminJson, requireAdmin } from "@/lib/admin/guard";
import { SUPPORT_NOTE_MAX, SUPPORT_REPLY_MAX, cleanText, countChars, isSupportCategory, isSupportStatus, isSupportType, isUuid } from "@/lib/support";
import { changeTicket, isMissingSupport, loadSupportAdmin, supportSummary, type SupportChange, type SupportFilters } from "@/lib/support-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * « Support & Avis » of the command center — admin only (requireAdmin: verified
 * session + admin e-mail, same-origin for writes).
 *  GET  ?type=&status=&category=&rating=&q=&cursor= → one page of messages (pictures through
 *       10-minute signed links) and the figures of the tab; ?summary=1 → just the badge.
 *  POST { id, status?, note?, reply? } → changes what is given, nothing else: the state, the
 *       internal note, the answer the student reads (an empty text removes it).
 */

const MIGRATION_MESSAGE = "La migration Support & Avis n'a pas encore été exécutée sur Supabase (supabase/migrations/20261229_support_tickets.sql).";

function filtersOf(params: URLSearchParams): SupportFilters {
  const [type, status, category, rating] = ["type", "status", "category", "rating"].map((name) => params.get(name));
  return {
    type: isSupportType(type) ? type : undefined,
    status: isSupportStatus(status) ? status : undefined,
    category: isSupportCategory(category) ? category : undefined,
    rating: /^[1-5]$/.test(rating ?? "") ? Number(rating) : undefined,
    query: cleanText(params.get("q") ?? "").replace(/\s+/g, " ").slice(0, 80) || undefined,
    cursor: params.get("cursor") ?? undefined,
  };
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  const params = request.nextUrl.searchParams;
  try {
    if (params.get("summary") === "1") return adminJson(await supportSummary());
    return adminJson(await loadSupportAdmin(filtersOf(params), await adminDirectory()));
  } catch (error) {
    return adminError("support", error);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (auth instanceof NextResponse) return auth;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!isUuid(body?.id)) return adminJson({ success: false, error: "Message invalide." }, 400);

  const change: SupportChange = {};
  if (body.status !== undefined) {
    if (!isSupportStatus(body.status)) return adminJson({ success: false, error: "Statut invalide." }, 400);
    change.status = body.status;
  }
  for (const [field, max, name] of [
    ["note", SUPPORT_NOTE_MAX, "La note interne"],
    ["reply", SUPPORT_REPLY_MAX, "La réponse"],
  ] as const) {
    const value = body[field];
    if (value === undefined) continue;
    if (value !== null && typeof value !== "string") return adminJson({ success: false, error: `${name} est invalide.` }, 400);
    const text = cleanText(value ?? "");
    if (countChars(text) > max) return adminJson({ success: false, error: `${name} dépasse ${max} caractères.` }, 400);
    change[field] = text || null;
  }
  if (Object.keys(change).length === 0) return adminJson({ success: false, error: "Rien à modifier." }, 400);

  try {
    const ticket = await changeTicket(body.id, change);
    if (!ticket) return adminJson({ success: false, error: "Message introuvable — actualise la liste." }, 404);
    return adminJson({ success: true, ticket });
  } catch (error) {
    if (isMissingSupport(error)) return adminJson({ success: false, error: MIGRATION_MESSAGE }, 503);
    return adminError("support", error);
  }
}
