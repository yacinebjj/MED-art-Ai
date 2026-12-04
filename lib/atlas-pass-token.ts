/**
 * Atlas Zoom pass — a stateless, signed cookie value proving that a paid plan
 * was verified for this account until `expiresAt`:
 *
 *   v1.<expiresAt ms>.<user id>.<HMAC-SHA256, base64url>
 *
 * Issued only by app/api/atlas/pass (after the plan check), verified by
 * middleware.ts before any locked /atlas-zoom/ file is served — without a
 * database call, so the edge never joins the session refresh race.
 *
 * Web Crypto only: runs on the Edge runtime (middleware) and on Node (the
 * route). Same secret convention as lib/synthesis-run-token.ts, under its own
 * derivation label: a key that signs a pass signs nothing else.
 */

const VERSION = "v1";
const LABEL = "medart-atlas-pass:";
const encoder = new TextEncoder();

let cachedKey: { secret: string; key: Promise<CryptoKey> } | null = null;

function secret(): string | null {
  return process.env.SYNTHESIS_RUN_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? null;
}

/** True when this server can sign and verify passes at all. */
export function atlasPassConfigured(): boolean {
  return Boolean(secret());
}

function hmacKey(value: string): Promise<CryptoKey> {
  if (cachedKey?.secret === value) return cachedKey.key;
  const key = crypto.subtle
    .digest("SHA-256", encoder.encode(LABEL + value))
    .then((raw) => crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]));
  cachedKey = { secret: value, key };
  return key;
}

function toBase64Url(bytes: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): ArrayBuffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4));
    const buffer = new ArrayBuffer(binary.length);
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return buffer;
  } catch {
    return null;
  }
}

function signedPart(expiresAt: number, userId: string): string {
  return `${VERSION}.${expiresAt}.${userId}`;
}

const USER_ID_RE = /^[0-9a-f-]{36}$/i;

/** The cookie value for `userId` until `expiresAt` (ms), or null when no secret is configured. */
export async function signAtlasPass(userId: string, expiresAt: number): Promise<string | null> {
  const value = secret();
  if (!value || !USER_ID_RE.test(userId) || !Number.isSafeInteger(expiresAt)) return null;
  const payload = signedPart(expiresAt, userId);
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(value), encoder.encode(payload));
  return `${payload}.${toBase64Url(signature)}`;
}

export type AtlasPassCheck =
  /** Valid and unexpired: the user id it was issued to. */
  | { valid: true; userId: string }
  /** Missing, malformed, forged or expired. */
  | { valid: false; reason: "missing" | "malformed" | "signature" | "expired" }
  /** This server has no secret: nothing can be verified. */
  | { valid: null };

export async function verifyAtlasPass(token: string | undefined | null, now: number = Date.now()): Promise<AtlasPassCheck> {
  const value = secret();
  if (!value) return { valid: null };
  if (!token) return { valid: false, reason: "missing" };
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) return { valid: false, reason: "malformed" };
  const [, expiresRaw, userId, signatureText] = parts;
  const expiresAt = Number(expiresRaw);
  if (!/^\d{1,16}$/.test(expiresRaw) || !Number.isSafeInteger(expiresAt) || !USER_ID_RE.test(userId)) return { valid: false, reason: "malformed" };
  const signature = fromBase64Url(signatureText);
  if (!signature || signature.byteLength !== 32) return { valid: false, reason: "malformed" };
  // crypto.subtle.verify compares in constant time.
  const authentic = await crypto.subtle.verify("HMAC", await hmacKey(value), signature, encoder.encode(signedPart(expiresAt, userId)));
  if (!authentic) return { valid: false, reason: "signature" };
  if (expiresAt <= now) return { valid: false, reason: "expired" };
  return { valid: true, userId };
}
