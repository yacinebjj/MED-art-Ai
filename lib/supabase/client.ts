import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchFollowed, uploadFollower } from "@/lib/followed-upload";

let browserClient: SupabaseClient | undefined;

/**
 * Longest wait for a database read's answer (its headers). A read never runs
 * longer on the server (Supabase stops a statement after 8 s), so past this
 * the connection itself is dead — a 4G drop-out, a switch from Wi-Fi to 4G —
 * and the request would otherwise never settle: a spinner forever.
 */
const READ_DEADLINE_MS = 15_000;

/**
 * The browser client's fetch: a database read (GET/HEAD on /rest/v1/) with no
 * answer by READ_DEADLINE_MS fails as a dropped connection, which PostgREST's
 * client retries by itself for reads (1, 2 then 4 s apart, on a fresh request)
 * before reporting it as any network error. Writes, auth, storage and
 * functions are not touched: they wait as long as they take, as before. A file
 * whose sending is shown on screen goes through lib/followed-upload.ts.
 */
function supabaseFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
  const follower = uploadFollower(method, url);
  if (follower) return fetchFollowed(url, init ?? {}, follower);
  const parent = init?.signal ?? null;
  if ((method !== "GET" && method !== "HEAD") || !url.includes("/rest/v1/") || typeof AbortController === "undefined" || parent?.aborted) {
    return fetch(input, init);
  }
  const controller = new AbortController();
  let expired = false;
  const relay = () => controller.abort();
  parent?.addEventListener("abort", relay, { once: true });
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, READ_DEADLINE_MS);
  const settle = () => {
    clearTimeout(timer);
    parent?.removeEventListener("abort", relay);
  };
  return fetch(input, { ...init, signal: controller.signal }).then(
    (response) => {
      settle();
      return response;
    },
    (error: unknown) => {
      settle();
      // Our deadline, not the caller's own abort: reported as the dropped connection it is (retried for a read).
      if (expired && !parent?.aborted) throw new TypeError("Failed to fetch: no answer from the database");
      throw error;
    }
  );
}

/**
 * Browser-side Supabase client, authenticated with the public anon key.
 * Safe to use in "use client" components — this is what powers real
 * sign up / sign in / sign out (see providers/AuthProvider.tsx).
 *
 * Returns the SAME singleton instance on every call, across the whole app.
 * Previously every caller (AuthProvider, LoginForm, RegisterForm, the
 * Settings page, the Studio workspace page) built its own independent
 * client — each one is a full GoTrueClient with its own `autoRefreshToken`
 * background timer. Supabase's refresh tokens are single-use/rotating: two
 * independent timers in the SAME browser tab racing to refresh the SAME
 * cookie is exactly what produced the real, repeated
 * "AuthApiError: Invalid Refresh Token: Already Used" seen in this app's
 * logs — the longer a page stays open (e.g. a multi-minute Studio
 * generation), the wider the window for two timers to collide. That, not a
 * request timeout, is what made getAuthenticatedUser() intermittently see
 * no valid session. One shared client means one refresh timer per tab, so
 * this class of self-inflicted race is now structurally impossible.
 *
 * `autoRefreshToken: false` removes the SECOND actor in this race:
 * middleware.ts's updateSession() already refreshes the session cookie on
 * every single request/navigation (server-side) — that alone is enough to
 * keep the session alive for as long as the tab is actually used. Leaving
 * the browser SDK's own proactive background timer running as well means
 * two independent, uncoordinated processes (the server's per-request
 * refresh and the browser's own timer) can both try to rotate the same
 * single-use refresh token around the same moment; whichever loses gets
 * "Invalid Refresh Token: Already Used", and the browser client then
 * believes the session is dead even though it was simply refreshed
 * elsewhere a moment earlier. Explicit calls like `supabase.auth.getUser()`
 * still refresh on demand when actually needed — only the unattended
 * background timer is disabled.
 */
export function createClient(): SupabaseClient {
  if (!browserClient) {
    browserClient = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { autoRefreshToken: false }, global: { fetch: supabaseFetch } }
    );
  }
  return browserClient;
}
