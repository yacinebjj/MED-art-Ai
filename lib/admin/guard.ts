import { NextResponse, type NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import { getSessionUser } from "@/lib/supabase/session-server";
import { isSupabaseConfigured } from "@/lib/supabase/server";
import { isBillingAdmin } from "@/lib/billing-pools";

/**
 * Server-side lock of every /api/admin/** route of the command center.
 * Identity comes from Supabase Auth (verified session), admin rights from
 * MEDART_ADMIN_EMAILS (isBillingAdmin → lib/admin/access.ts). Only once
 * both pass may a route touch the service_role client.
 */
export const ADMIN_NO_STORE = { "Cache-Control": "private, no-store, max-age=0" } as const;

export function adminJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: ADMIN_NO_STORE });
}

export interface AdminIdentity {
  user: User;
  email: string;
}

function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // same-origin fetches from older browsers; cookies are SameSite=Lax anyway
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const allowed = [request.headers.get("host"), request.headers.get("x-forwarded-host"), request.nextUrl.host].filter(Boolean);
  return allowed.includes(host);
}

export async function requireAdmin(request?: NextRequest): Promise<AdminIdentity | NextResponse> {
  if (request && request.method !== "GET" && request.method !== "HEAD" && !sameOrigin(request)) {
    return adminJson({ success: false, error: "Origine refusée." }, 403);
  }
  // Session only: the student device limit never locks an admin out of the console.
  const user = await getSessionUser();
  if (!user) return adminJson({ success: false, error: "Tu dois être connecté(e)." }, 401);
  if (!isBillingAdmin(user)) return adminJson({ success: false, error: "Accès réservé à l'administration." }, 403);
  if (!isSupabaseConfigured()) return adminJson({ success: false, error: "Supabase n'est pas configuré." }, 500);
  return { user, email: user.email ?? "admin" };
}

export function adminError(scope: string, error: unknown): NextResponse {
  console.error(`[admin/${scope}]`, error);
  return adminJson({ success: false, error: "Erreur inattendue — réessaie." }, 500);
}
