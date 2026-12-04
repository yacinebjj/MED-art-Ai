/**
 * Atlas Zoom pass, browser side (lib/atlas-access.ts): asks /api/atlas/pass
 * for the signed cookie that lets a paid plan load the locked atlases. The
 * cookie itself is HttpOnly; only its expiry is known here. One request at a
 * time, renewed well before it expires (an atlas left open loads its plates
 * as the student moves through them).
 */

const RENEW_BEFORE_MS = 60 * 60 * 1000;

/**
 * pass     this browser holds a valid pass for the account (or this server checks none)
 * free     the server says the account is on the free plan: locked atlases stay locked
 * unknown  the plan could not be checked (network, server busy): a refusal is then not a verdict
 */
export type AtlasPassState = "pass" | "free" | "unknown";

let validUntil = 0;
let passOwner: string | null = null;
let pending: { userId: string; promise: Promise<AtlasPassState> } | null = null;

/**
 * The server refused a locked atlas although this tab thought it held the
 * pass (the cookie was cleared, or expired early): ask for a new one next time
 * instead of trusting what is remembered here.
 */
export function forgetAtlasPass(): void {
  validUntil = 0;
  passOwner = null;
}

export function ensureAtlasPass(userId: string | null | undefined): Promise<AtlasPassState> {
  if (!userId) return Promise.resolve("unknown");
  if (passOwner === userId && Date.now() < validUntil - RENEW_BEFORE_MS) return Promise.resolve("pass");
  if (pending?.userId === userId) return pending.promise;
  const promise: Promise<AtlasPassState> = fetch("/api/atlas/pass", { method: "POST", credentials: "same-origin", cache: "no-store" })
    .then(async (response): Promise<AtlasPassState> => {
      if (!response.ok) return "unknown";
      const body = (await response.json()) as { pro?: unknown; expiresIn?: unknown };
      if (body.pro === false) {
        validUntil = 0;
        passOwner = null;
        return "free";
      }
      if (body.pro !== true) return "unknown";
      // Counted on this device's clock from now (expiresIn), like the cookie's own Max-Age: a clock
      // set hours off never keeps an expired pass "valid" here. null: this deployment checks no
      // pass — consider it held for a while.
      validUntil = Date.now() + (typeof body.expiresIn === "number" && body.expiresIn > 0 ? body.expiresIn : 2 * RENEW_BEFORE_MS);
      passOwner = userId;
      return "pass";
    })
    .catch((): AtlasPassState => "unknown")
    .finally(() => {
      if (pending?.promise === promise) pending = null;
    });
  pending = { userId, promise };
  return promise;
}
