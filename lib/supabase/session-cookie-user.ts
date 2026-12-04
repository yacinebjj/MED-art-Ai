/**
 * Edge-safe, zero imports: which account the Supabase session cookie on this
 * request belongs to, read WITHOUT verifying it — for one job only: telling
 * whether a signed Atlas pass (lib/atlas-pass-token.ts) was issued to the
 * account now signed in on this browser (a pass left behind by a paid account
 * must not serve the next person who signs in on the same browser).
 *
 * @supabase/ssr 0.5 stores the session as `sb-<project ref>-auth-token`,
 * split into `.0`, `.1`… when long, as JSON or "base64-" + base64url(JSON).
 * The JSON is the session ({ access_token, user: { id } … }); older helpers
 * stored an array whose first item is the access token.
 */

export interface SessionCookieUsers {
  /** A session cookie is present at all. */
  present: boolean;
  /** The user ids read from it (normally exactly one). */
  ids: string[];
  /** A session cookie could not be read (unknown format): the caller must not conclude anything from `ids`. */
  unreadable: boolean;
}

const SESSION_COOKIE_RE = /^(sb-[A-Za-z0-9_-]+?-auth-token)(?:\.(\d{1,2}))?$/;
const BASE64_PREFIX = "base64-";

function base64UrlToText(text: string): string {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function jwtSubject(token: unknown): string | null {
  if (typeof token !== "string") return null;
  const payload = token.split(".")[1];
  if (!payload) return null;
  const claims = JSON.parse(base64UrlToText(payload)) as { sub?: unknown };
  return typeof claims.sub === "string" ? claims.sub : null;
}

function userIdOf(raw: string): string | null {
  const text = raw.startsWith(BASE64_PREFIX) ? base64UrlToText(raw.slice(BASE64_PREFIX.length)) : decodeURIComponent(raw);
  const session: unknown = JSON.parse(text);
  if (Array.isArray(session)) return jwtSubject(session[0]);
  if (!session || typeof session !== "object") return null;
  const { user, access_token: accessToken } = session as { user?: { id?: unknown }; access_token?: unknown };
  if (user && typeof user.id === "string") return user.id;
  return jwtSubject(accessToken);
}

export function sessionCookieUsers(cookies: readonly { name: string; value: string }[]): SessionCookieUsers {
  const sessions = new Map<string, { whole?: string; chunks: Map<number, string> }>();
  for (const { name, value } of cookies) {
    const match = SESSION_COOKIE_RE.exec(name);
    if (!match) continue;
    const entry = sessions.get(match[1]) ?? { chunks: new Map<number, string>() };
    if (match[2] === undefined) entry.whole = value;
    else entry.chunks.set(Number(match[2]), value);
    sessions.set(match[1], entry);
  }
  const result: SessionCookieUsers = { present: sessions.size > 0, ids: [], unreadable: false };
  for (const { whole, chunks } of sessions.values()) {
    // Normally one or the other. Both (a leftover from an older write): either may be the live
    // one, so both count — this check exists to protect subscribers, never to lock one out.
    const candidates: string[] = [];
    if (whole !== undefined) candidates.push(whole);
    if (chunks.size > 0) {
      let joined = "";
      for (let index = 0; chunks.has(index); index++) joined += chunks.get(index);
      candidates.push(joined);
    }
    let read = false;
    for (const raw of candidates) {
      try {
        const id = raw ? userIdOf(raw) : null;
        if (id) {
          result.ids.push(id);
          read = true;
        }
      } catch {
        // Unknown format: see `unreadable`.
      }
    }
    if (!read) result.unreadable = true;
  }
  return result;
}
