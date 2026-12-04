import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/session-server";
import { RATE_LIMITS, rateLimit, retryAfterSeconds } from "@/lib/rate-limit";
import { readPaidAccessUntil } from "@/lib/subscription";
import { ATLAS_PASS_COOKIE, ATLAS_PASS_PATH } from "@/lib/atlas-access";
import { signAtlasPass } from "@/lib/atlas-pass-token";

/**
 * Atlas Zoom pass (lib/atlas-access.ts). A paid plan gets a signed, HttpOnly
 * cookie, sent only with /atlas-zoom/ requests, that middleware.ts checks
 * before serving a locked atlas — valid a few hours, never beyond the paid
 * period. Any other account gets the cookie removed.
 *
 *   200 { pro: true, expiresAt, expiresIn }
 *                                  pass set until expiresAt (server clock),
 *                                  i.e. for expiresIn ms — what the browser
 *                                  counts with, whatever its own clock says
 *                                  (both null: this server cannot sign, and
 *                                  middleware lets every atlas through rather
 *                                  than lock anyone out)
 *   200 { pro: false }             free plan: pass removed
 *   503                            plan unreadable: the pass in place, if any, is kept
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PASS_TTL_MS = 6 * 60 * 60 * 1000;

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function POST() {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Tu dois être connecté(e)." }, { status: 401, headers: NO_STORE });

  const limit = rateLimit(`atlas-pass:${user.id}`, RATE_LIMITS.mutation);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Trop de requêtes — patiente un instant." }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(retryAfterSeconds(limit)) } });
  }

  const until = await readPaidAccessUntil(user.id);
  if (until === null) {
    return NextResponse.json({ error: "Impossible de vérifier ton abonnement pour le moment. Réessaie dans un instant." }, { status: 503, headers: NO_STORE });
  }

  if (until === false) {
    const response = NextResponse.json({ pro: false }, { headers: NO_STORE });
    response.cookies.set(ATLAS_PASS_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: ATLAS_PASS_PATH, maxAge: 0 });
    return response;
  }

  const now = Date.now();
  const expiresAt = Math.min(now + PASS_TTL_MS, until);
  const token = await signAtlasPass(user.id, expiresAt);
  if (!token) {
    console.error("[atlas] cannot sign passes: no secret configured (locked atlases are served unchecked)");
    return NextResponse.json({ pro: true, expiresAt: null, expiresIn: null }, { headers: NO_STORE });
  }
  const response = NextResponse.json({ pro: true, expiresAt, expiresIn: expiresAt - now }, { headers: NO_STORE });
  response.cookies.set(ATLAS_PASS_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: ATLAS_PASS_PATH,
    maxAge: Math.max(1, Math.floor((expiresAt - now) / 1000)),
  });
  return response;
}
