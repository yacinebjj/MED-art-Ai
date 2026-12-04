/**
 * Atlas Zoom — who may open what. Edge-safe and client-safe (zero imports):
 * shared by middleware.ts, the /api/atlas/pass route and the hub UI.
 *
 * A free account explores Cardiologie (Le Cœur) and Pneumologie (Les
 * Poumons); every other atlas — the Tronc showcase included — is for paid
 * plans. The hub medallions and the shared fonts stay public: the free hub
 * shows every atlas, locked ones with a Pro badge.
 *
 * Server enforcement: middleware.ts refuses any file under /atlas-zoom/<slug>/
 * for a slug not listed here unless the request carries a valid Atlas pass
 * (lib/atlas-pass-token.ts), which only /api/atlas/pass issues — to paid
 * plans. A new atlas folder is therefore locked by default.
 */

/** Atlases every account may open. */
export const FREE_ATLAS_SLUGS: readonly string[] = ["coeur", "poumons"];

/** Folders under /atlas-zoom/ every account may load: the free atlases, the hub medallions, the shared fonts. */
export const PUBLIC_ATLAS_DIRS: readonly string[] = [...FREE_ATLAS_SLUGS, "_hub", "_shared"];

export function isFreeAtlas(slug: string): boolean {
  return FREE_ATLAS_SLUGS.includes(slug);
}

/** The signed pass: HttpOnly, sent only with /atlas-zoom/ requests. */
export const ATLAS_PASS_COOKIE = "medart_atlas_pass";
export const ATLAS_PASS_PATH = "/atlas-zoom";

const PLAIN_SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

/**
 * True only for the plain spelling of a file in a public folder:
 * /atlas-zoom/<public folder>/<file>, nothing percent-encoded, no dot
 * segment, no empty segment. Every file the free atlases load is spelled this
 * way; any other spelling — even of a public file — is treated as locked, so
 * the gate never has to guess how the file server will decode a path.
 */
export function isPublicAtlasPath(pathname: string): boolean {
  const segments = pathname.split("/");
  if (segments.length < 4 || segments[0] !== "" || segments[1] !== "atlas-zoom" || !PUBLIC_ATLAS_DIRS.includes(segments[2])) return false;
  return segments.slice(3).every((segment) => PLAIN_SEGMENT.test(segment));
}

/**
 * True when a request path could address an Atlas Zoom file under some
 * spelling: "atlas-zoom" appears in it once %-escapes are decoded (repeatedly;
 * a malformed escape is left as it is), whatever the case.
 */
export function mentionsAtlasZoom(pathname: string): boolean {
  let text = pathname;
  for (let round = 0; round < 3 && text.includes("%"); round++) {
    const decoded = text.replace(/%[0-9a-f]{2}/gi, (escape) => {
      try {
        return decodeURIComponent(escape);
      } catch {
        return escape;
      }
    });
    if (decoded === text) break;
    text = decoded;
  }
  return /atlas-zoom/i.test(text);
}

/**
 * The /atlas-zoom/ folder a request path addresses: percent-decoded, dot
 * segments and repeated slashes resolved the way a server would. null = not
 * under /atlas-zoom/ (or not even a valid path). Names the atlas a refused
 * page is sent back to; whether a file is public is isPublicAtlasPath's call.
 */
export function atlasDirOf(pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  // A backslash is a separator for some servers: never let it hide a "..".
  const segments: string[] = [];
  for (const segment of decoded.replace(/\\/g, "/").split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") segments.pop();
    else segments.push(segment);
  }
  if (segments[0] !== "atlas-zoom" || segments.length < 2) return null;
  return segments[1];
}
