import { atlasDocument, atlasFirstPlate, type AtlasEntry } from "./atlas-catalog";
import { isFreeAtlas } from "@/lib/atlas-access";
import { ensureAtlasPass, forgetAtlasPass, type AtlasPassState } from "./atlas-pass";

/** The atlas file is not deployed (yet): the viewer shows "Bientôt disponible", never a 404. */
export class AtlasMissingError extends Error {
  constructor(slug: string) {
    super(`Atlas "${slug}" introuvable`);
    this.name = "AtlasMissingError";
  }
}

/** The atlas is for paid plans and this account has no pass (lib/atlas-access.ts): the viewer offers Pro. */
export class AtlasLockedError extends Error {
  constructor(slug: string) {
    super(`Atlas "${slug}" réservé aux abonnés Pro`);
    this.name = "AtlasLockedError";
  }
}

// One request per atlas per visit: a medallion hovered a second ago opens instantly.
// A failed load is forgotten so "Réessayer" really retries. A locked atlas is
// remembered per account: another account signed in on this tab starts afresh.
const documents = new Map<string, Promise<string>>();
const warmedPlates = new Set<string>();

/**
 * Added to every atlas: on a phone, nothing around a plate is written under
 * 12 px. What is written on a plate itself belongs to the picture and grows
 * with the zoom.
 */
const READABLE_ON_PHONES =
  "<style>@media (max-width:760px){.hint small,.lvb,.lvb em,.sbar,.brand em,.crumb .path,.card .chip,.card .nav,.trap span,.rail .tick em,.lv .t em,.lv .n,.tis b,.pl b,.gh,.gh b{font-size:12px}" +
  ".card .chip{letter-spacing:.08em}" +
  ".gh{letter-spacing:0;text-transform:none;white-space:nowrap}}" +
  "@media (max-width:760px),(max-height:520px){.grp .pl i{left:1px;top:1px;min-width:15px;height:15px;font-size:12px}}</style>";

/**
 * The atlas page. A locked atlas first makes sure this browser holds the
 * account's Atlas pass (components/atlas/atlas-pass.ts). The server refuses
 * it (403) without one: AtlasLockedError when the account is on the free
 * plan — a plain, retryable error when the plan could not be checked, so a
 * subscriber is never shown the paywall over a network hiccup.
 */
export function loadAtlasDocument(slug: string, userId?: string | null): Promise<string> {
  const free = isFreeAtlas(slug);
  const cacheKey = free ? slug : `${userId ?? ""}:${slug}`;
  let pending = documents.get(cacheKey);
  if (!pending) {
    let pass: AtlasPassState = "pass";
    pending = (free ? Promise.resolve<AtlasPassState>("pass") : ensureAtlasPass(userId))
      .then((state) => {
        pass = state;
        return fetch(atlasDocument(slug), { credentials: "same-origin" });
      })
      .then(async (response) => {
        if (response.status === 404) throw new AtlasMissingError(slug);
        if (response.status === 403) {
          if (pass === "free") throw new AtlasLockedError(slug);
          // Refused despite a pass this tab remembered: "Réessayer" asks the server for a fresh one.
          if (pass === "pass") forgetAtlasPass();
          throw new Error("HTTP 403 (Atlas pass not confirmed)");
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const html = await response.text();
        // A missing file can also come back as an HTML error page with a 200 (e.g. a proxy):
        // the real atlas always carries its engine hook.
        if (!html.includes("__atlas")) throw new AtlasMissingError(slug);
        return html + READABLE_ON_PHONES;
      });
    documents.set(cacheKey, pending);
    pending.catch(() => documents.delete(cacheKey));
  }
  return pending;
}

/**
 * Hover / focus / touch on a medallion: fetch the atlas page and its first plate ahead of the click. The plate URL
 * is the one the page itself preloads (content-hashed by scripts/atlas-versions.mjs, cached a year), so the atlas
 * finds it in the browser cache when it opens; it is only downloaded here, the atlas decodes it off the main thread.
 * Only for an atlas this account can open (the hub never warms a locked one).
 */
export function warmAtlas(atlas: AtlasEntry, userId?: string | null): void {
  if (!atlas.available) return;
  loadAtlasDocument(atlas.slug, userId)
    .then((html) => {
      const plate = /<link rel="preload" href="([^"]+)" as="fetch"/.exec(html)?.[1] ?? atlasFirstPlate(atlas);
      if (warmedPlates.has(plate)) return;
      warmedPlates.add(plate);
      fetch(plate, { credentials: "same-origin" })
        .then((response) => response.blob())
        .catch(() => warmedPlates.delete(plate));
    })
    .catch(() => undefined);
}
