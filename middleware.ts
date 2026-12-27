import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { AUDIO_SMART_NOTES_API, AUDIO_SMART_NOTES_ENABLED, AUDIO_SMART_NOTES_PAGE, INFOGRAPHIC_API, INFOGRAPHIC_ENABLED, SLIDES_API, SLIDES_ENABLED } from "@/lib/feature-flags";
import { STUDY_GROUPS_ENABLED } from "@/lib/features";
import { DEVICE_COOKIE, DEVICE_COOKIE_OPTIONS, DEVICE_ID_RE } from "@/lib/device-cookie";
import { ATLAS_PASS_COOKIE, atlasDirOf, isPublicAtlasPath, mentionsAtlasZoom } from "@/lib/atlas-access";
import { verifyAtlasPass } from "@/lib/atlas-pass-token";
import { sessionCookieUsers } from "@/lib/supabase/session-cookie-user";

/** A Supabase Auth PKCE code. */
const AUTH_CODE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every study-group API route lives under this prefix (app/api/groups/**). */
const STUDY_GROUPS_API = "/api/groups";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Atlas Zoom files (lib/atlas-access.ts), under any spelling of their path:
  // decided here, before anything else and without any Supabase call — never
  // part of the refresh race below.
  if (mentionsAtlasZoom(pathname)) return atlasGate(request);

  // Withdrawn features (lib/feature-flags.ts). The API branch returns before
  // any Supabase call, so it never joins the refresh-token race described below.
  // Study groups (lib/features.ts): the pages already redirect while the flag is
  // off, and the API answers 404 too, so a hidden feature cannot be driven by
  // hand (creating groups, uploading media, inviting members).
  if (pathname === STUDY_GROUPS_API || pathname.startsWith(`${STUDY_GROUPS_API}/`)) {
    if (STUDY_GROUPS_ENABLED) return NextResponse.next();
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (pathname.startsWith(AUDIO_SMART_NOTES_API)) {
    if (AUDIO_SMART_NOTES_ENABLED) return NextResponse.next();
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (pathname.startsWith(INFOGRAPHIC_API)) {
    if (INFOGRAPHIC_ENABLED) return NextResponse.next();
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (pathname.startsWith(SLIDES_API)) {
    if (SLIDES_ENABLED) return NextResponse.next();
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!AUDIO_SMART_NOTES_ENABLED && pathname.startsWith(AUDIO_SMART_NOTES_PAGE)) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // Supabase Auth falls back to the Site URL (/?code=…) when a sign-in's redirect isn't on its allow list:
  // finish the Google/Apple/e-mail sign-in at /auth/callback instead of leaving the student logged out on
  // the landing page. Only a Supabase auth code (a UUID) is taken — no other `code` parameter.
  if (pathname === "/" && AUTH_CODE_RE.test(request.nextUrl.searchParams.get("code") ?? "")) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/callback";
    return NextResponse.redirect(url);
  }

  const response = await updateSession(request);
  return withDeviceCookie(request, response);
}

/**
 * Atlas Zoom: the free atlases, the hub medallions and the shared fonts are
 * public under their plain path (isPublicAtlasPath); any other path that could
 * reach an /atlas-zoom/ file needs the signed pass that /api/atlas/pass gives
 * paid plans, issued to the account signed in on this browser (a pass left
 * behind by another account serves nobody).
 */
async function atlasGate(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  if (isPublicAtlasPath(pathname)) return NextResponse.next();

  const pass = await verifyAtlasPass(request.cookies.get(ATLAS_PASS_COOKIE)?.value);
  if (pass.valid === null) {
    // No signing secret on this deployment: nothing can be verified. Subscribers are never locked out over it.
    console.error("[atlas] pass secret missing: locked atlases are served unchecked");
    return NextResponse.next();
  }
  if (pass.valid) {
    const session = sessionCookieUsers(request.cookies.getAll());
    // A session cookie in a format this code cannot read proves nothing either way: the signed pass decides.
    if (session.ids.includes(pass.userId) || (session.ids.length === 0 && session.unreadable)) return NextResponse.next();
  }

  // The full-page atlas (index.html), opened from a link: back to the hub, which explains and offers Pro.
  const dir = atlasDirOf(pathname);
  if (dir && /^[a-z0-9-]{1,40}$/.test(dir) && /\.html?$/i.test(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard/atlas";
    url.search = `?organe=${dir}`;
    return NextResponse.redirect(url);
  }
  return new NextResponse("Atlas réservé aux abonnés Pro.", {
    status: 403,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}

/**
 * Every browser gets its device id on its first page load (lib/devices.ts,
 * 2-device limit) — BEFORE the app fires its parallel startup API calls,
 * so they all carry the same id instead of each minting their own.
 */
function withDeviceCookie(request: NextRequest, response: NextResponse): NextResponse {
  const existing = request.cookies.get(DEVICE_COOKIE)?.value;
  if (existing && DEVICE_ID_RE.test(existing)) return response;
  response.cookies.set(DEVICE_COOKIE, crypto.randomUUID(), DEVICE_COOKIE_OPTIONS);
  return response;
}

export const config = {
  matcher: [
    /*
     * Run on every PAGE load except static assets, so the auth cookie stays
     * fresh across navigations — the redirect-to-/login logic in
     * updateSession only actually triggers for /dashboard/** and /study.
     *
     * Deliberately excludes /api/** : every API route already does its own
     * auth check via getAuthenticatedUser() (lib/supabase/session-server.ts),
     * which refreshes the session itself when needed. Having middleware ALSO
     * refresh on every API call was a second, un-deduplicated refresh path
     * racing against the route handler's own — confirmed live in this app's
     * logs as the cause of "Invalid Refresh Token: Already Used" (two
     * concurrent requests each independently rotating the same single-use
     * token). Middleware's redirect behavior never applied to /api/** paths
     * anyway (they don't start with /dashboard or /study), so excluding them
     * loses no functionality while removing the race's other half.
     *
     * Static files from public/ are excluded too. /sw.js, /manifest.json,
     * /pdf.worker.min.mjs (1.3 MB), videos and models used to run the full
     * session refresh on every request that carried the cookie, delaying
     * them and adding more racers for the single-use refresh token. Same for
     * /offline.html, which the service worker fetches in the background (the
     * Atlas Zoom .html files still meet atlasGate through their own entry below).
     */
    "/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|js|mjs|json|webmanifest|txt|xml|html|glb|mp4|webm|mp3|woff2?|ttf|css|map)$).*)",
    // Atlas Zoom files, plates and fonts included: the Pro gate (atlasGate) — never reaches updateSession.
    // Any path containing "atlas-zoom", not only /atlas-zoom/…: every spelling of an atlas file must meet the gate.
    "/(.*atlas-zoom.*)",
    // Feature-flag gate only (see above) — never reaches updateSession.
    "/api/lecture-notes/:path*",
    "/api/lecture-notes",
    "/api/studio/infographic/:path*",
    "/api/studio/infographic",
    "/api/studio/slides/:path*",
    "/api/studio/slides",
    "/api/groups/:path*",
    "/api/groups",
  ],
};
