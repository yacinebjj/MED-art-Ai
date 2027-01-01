import { isNetworkTrouble } from "@/lib/browser-error";
import { isChunkLoadError } from "@/lib/chunk-recovery";

/**
 * A page that breaks tells the team by itself: which page, what kind of error,
 * where in our own files, which version (read by lib/trouble.ts). Never the
 * text of the error, nor anything of what is on screen. Fetched only when there
 * is something to say (lib/tell-trouble.ts).
 *
 * Only what the app itself did counts: a cut network, an extension, what the
 * browser of another app adds to our pages are not our errors.
 */

/** The most one page says, and never the same thing twice. */
const MOST = 5;
const told = new Set<string>();

interface Trouble {
  /** The name the browser gives the error, or one of ours: « React310 », « Http500 », « FileMissing ». */
  kind?: string;
  /** The route of ours that failed to answer. */
  api?: string;
  /** Where in our files: « app/dashboard/page-…js », « 1:2345 ». */
  file?: string;
  position?: string;
  /** The reference of a failure on the server. Its text stays there. */
  digest?: string;
  /** The student is in front of an error screen. */
  blocked?: boolean;
}

function tell(trouble: Trouble): void {
  const said = JSON.stringify(trouble);
  if (told.has(said) || told.size >= MOST || typeof navigator.sendBeacon !== "function") return;
  told.add(said);
  navigator.sendBeacon("/api/trouble", JSON.stringify({ ...trouble, page: window.location.pathname, release: document.documentElement.dataset.release }));
}

/** Everything a build delivers, and its scripts. */
const delivered = () => `${window.location.origin}/_next/static/`;
const ourFiles = () => `${delivered()}chunks/`;

/** Where it started, from the first address of the trace. Null when that is not one of our files. */
function startOf(trace: string | undefined): Pick<Trouble, "file" | "position"> | null {
  for (const line of (trace ?? "").split("\n")) {
    const [, address, row, column] = /(\w[\w+.-]*:\/\/\S+?):(\d+):(\d+)\)?\s*$/.exec(line) ?? [];
    if (address) return address.startsWith(ourFiles()) ? { file: address.slice(ourFiles().length), position: `${row}:${column}` } : null;
  }
  return null;
}

/** What React repairs by itself: a page changed by a translator or an extension before it was ready. */
const REPAIRED = ["418", "419", "421", "422", "423", "425"];

/** `event`: what the window said of it, which also names the file a phone could not read. */
export function tellError(error: Error & { digest?: unknown; request?: unknown }, blocked: boolean, event?: Pick<ErrorEvent, "filename" | "lineno" | "colno">): void {
  if (typeof error.digest === "string") {
    // Anything but a number is Next.js moving the student to another page.
    if (/^\d+$/.test(error.digest)) tell({ digest: error.digest, blocked });
    return;
  }
  if (isChunkLoadError(error)) return void tellIfMissing(error.request);
  if (isNetworkTrouble(error.message)) return;

  const react = /Minified React error #(\d+)/.exec(error.message)?.[1];
  if (!blocked && react && REPAIRED.includes(react)) return;

  let start = startOf(error.stack);
  if (error.name === "SyntaxError" && !blocked) {
    // With a trace: an answer that arrived cut, or the page of a network asking to sign in. Without one: a file of ours this browser cannot read.
    if (start || !event?.filename?.startsWith(ourFiles())) return;
    start = { file: event.filename.slice(ourFiles().length), position: `${event.lineno}:${event.colno}` };
  }
  if (!start && !blocked) return;
  tell({ kind: react ? `React${react}` : error.name, ...start, blocked });
}

/** A file of the app that did not come: the network, most often. Only one the server no longer has is told. */
async function tellIfMissing(address: unknown): Promise<void> {
  if (typeof address !== "string" || !address.startsWith(delivered())) return;
  const answer = await fetch(address, { method: "HEAD", cache: "no-store" }).catch(() => null);
  if (answer?.status === 404) tell({ kind: "FileMissing", file: address.startsWith(ourFiles()) ? address.slice(ourFiles().length) : undefined, blocked: true });
}

export function tellServerFailure(route: string, status: number): void {
  tell({ api: route, kind: `Http${status}` });
}
