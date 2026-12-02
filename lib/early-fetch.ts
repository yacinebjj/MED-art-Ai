/**
 * Early GETs: a request started the moment a page knows it will need it,
 * handed over to the code that asks for the same URL a little later.
 *
 * The module workspace knows at mount which course the student will reopen
 * (lib/reading/workspace-state.ts, or a ?course= link), but its loading code
 * only asks for that course once the module's course list has arrived, and
 * for the course's conversation once the course has: three round trips in a
 * row before "Reprendre" shows anything. Started early, the course and its
 * conversation travel alongside the list instead.
 *
 * Each early response is used once, and only while fresh (still arriving, or
 * received at most MAX_AGE_MS ago). A failed or non-OK one is never handed
 * over: the caller makes its own request, exactly as it would have without
 * this — a session refresh racing the page's other first requests can't turn
 * into an error on screen.
 */

const MAX_AGE_MS = 10_000;

interface EarlyEntry {
  response: Promise<Response | null>;
  /** When the response arrived (null while it is still on its way). */
  settledAt: number | null;
}

const early = new Map<string, EarlyEntry>();

function isFresh(entry: EarlyEntry): boolean {
  return entry.settledAt === null || Date.now() - entry.settledAt <= MAX_AGE_MS;
}

function release(entry: EarlyEntry): void {
  void entry.response.then((res) => res?.body?.cancel().catch(() => undefined));
}

/** Starts a plain GET for `url` now (no-op if a fresh one is already waiting). */
export function startEarlyFetch(url: string): void {
  if (typeof window === "undefined") return;
  // Responses nobody took in time are dropped (and their bodies released).
  early.forEach((entry, key) => {
    if (isFresh(entry)) return;
    early.delete(key);
    release(entry);
  });
  if (early.has(url)) return;
  const entry: EarlyEntry = { response: Promise.resolve(null), settledAt: null };
  entry.response = fetch(url).then(
    (res) => {
      entry.settledAt = Date.now();
      if (res.ok) return res;
      void res.body?.cancel().catch(() => undefined);
      return null;
    },
    () => {
      entry.settledAt = Date.now();
      return null;
    }
  );
  early.set(url, entry);
  // Not taken in time (the course turned out not to be the one reopened): dropped, body released.
  void entry.response.then(() =>
    window.setTimeout(() => {
      if (early.get(url) !== entry) return;
      early.delete(url);
      release(entry);
    }, MAX_AGE_MS + 1_000)
  );
}

/** The early response for `url` if it is fresh and OK (taken: never handed out twice), else a new GET. */
export async function fetchWithEarly(url: string): Promise<Response> {
  const entry = early.get(url);
  if (entry) {
    early.delete(url);
    if (isFresh(entry)) {
      const res = await entry.response;
      if (res) return res;
    } else {
      release(entry);
    }
  }
  return fetch(url);
}
