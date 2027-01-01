/**
 * « Signed out » and « the sign-in service is down » are two different things.
 *
 * Every API route answers 401 when getAuthenticatedUser() gives it nobody.
 * When the reason is an outage of Supabase Auth, the server leaves this short
 * marker beside the 401 (lib/supabase/session-server.ts), and the page's fetch
 * wrapper (components/billing/PaywallProvider.tsx) tells the student the truth
 * instead of sending them to sign in again. Nobody gets in without being
 * checked: only the words change.
 *
 * Client-safe: no secret, nothing about the student.
 */
export const AUTH_OUTAGE_COOKIE = "medart-auth-outage";
/** In seconds: the life of the marker. The requests of one page load, not the next visit. */
export const AUTH_OUTAGE_SECONDS = 15;

/** Whether the 401 just received came from an outage. */
export function isAuthOutage(): boolean {
  try {
    return document.cookie.split("; ").includes(`${AUTH_OUTAGE_COOKIE}=1`);
  } catch {
    return false;
  }
}

/** What the page receives in place of that 401. */
export function authOutageResponse(english: boolean): Response {
  const error = english
    ? "The sign-in service isn't answering right now. You are still signed in: try again in a moment."
    : "Le service de connexion ne répond pas pour le moment. Tu es toujours connecté(e) : réessaie dans un instant.";
  return new Response(JSON.stringify({ success: false, error, code: "auth_unavailable" }), {
    status: 503,
    headers: { "Content-Type": "application/json", "Retry-After": "15" },
  });
}
