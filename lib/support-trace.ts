import { currentInstallEnvironment } from "@/lib/pwa-install";
import type { SupportContext, SupportFailure } from "@/lib/support";
import { pageOf } from "@/lib/support-page";
import { tellServerFailure } from "@/lib/tell-trouble";

/**
 * What a support message says of the moment it was written, noted in the
 * browser as the student goes (components/support/SupportHost.tsx) and sent
 * only with a message, after they were shown it: the last pages, the last
 * script error, the last API calls that failed. A few short lines in memory —
 * nothing is stored, and the text of an error never leaves on its own. The
 * failures come from the browser's own record of the page's requests (Chrome,
 * Edge, Firefox; a browser that does not give their status sends none): `fetch`
 * is left alone. A route that broke is also told at once, by its name only
 * (lib/tell-trouble.ts).
 */

const KEPT = 3;
/** What went wrong longer ago has nothing to do with the message. */
const RECENT_MS = 15 * 60_000;

const trail: string[] = [];
const failures: { path: string; status: number; at: number }[] = [];
let lastError: { text: string; at: number } | null = null;

export function noteVisit(address: string): void {
  const page = pageOf(address);
  if (!page || page === trail[0]) return;
  trail.unshift(page);
  trail.length = Math.min(trail.length, KEPT + 1);
}

/** Also called by the error screen (components/layout/RouteErrorFallback.tsx): a page that breaks while it is drawn says nothing to the window. */
export function noteError(reason: unknown): void {
  const text = reason instanceof Error ? `${reason.name}: ${reason.message}` : typeof reason === "string" ? reason : "";
  // The browser's own noise, and what a student did themselves (leaving a page cancels its requests).
  if (!text || /ResizeObserver loop|^AbortError|^Script error/.test(text)) return;
  // An address in a message keeps its path only.
  lastError = { text: text.replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, "$1"), at: Date.now() };
}

function noteFailure(entry: PerformanceEntry): void {
  const status = Number((entry as PerformanceEntry & { responseStatus?: number }).responseStatus);
  if (!(status >= 400)) return;
  const url = new URL(entry.name, window.location.href);
  if (url.origin !== window.location.origin || !/^\/api\/(?!(?:support|trouble)\b)/.test(url.pathname)) return;
  tellServerFailure(url.pathname, status);
  failures.unshift({ path: url.pathname, status, at: Date.now() });
  failures.length = Math.min(failures.length, KEPT);
}

/** Starts taking note; the function it gives back stops. */
export function watchTrouble(): () => void {
  const onError = (event: ErrorEvent) => noteError(event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent) => noteError(event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  let observer: PerformanceObserver | null = null;
  try {
    observer = new PerformanceObserver((list) => list.getEntries().forEach(noteFailure));
    observer.observe({ type: "resource", buffered: true });
  } catch {
    // An older browser: the message simply goes without it.
  }
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    observer?.disconnect();
  };
}

const two = (value: number) => String(value).padStart(2, "0");

/** The date and time on this device: « 2026-12-29 14:05 ». */
export function localTime(now = new Date()): string {
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`;
}

/** The context of a message, as of now. */
export function currentContext(known: Pick<SupportContext, "language" | "place" | "about" | "reference">): SupportContext {
  const page = pageOf(`${window.location.pathname}${window.location.search}`);
  const { standalone, inAppBrowser } = currentInstallEnvironment();
  const recent = <T extends { at: number }>(item: T | null) => item !== null && Date.now() - item.at < RECENT_MS;
  let timeZone: string | undefined;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    // Not given by this browser.
  }
  return {
    ...known,
    page,
    trail: trail.filter((visited) => visited !== page).slice(0, KEPT),
    viewport: `${window.innerWidth}×${window.innerHeight}`,
    screen: `${window.screen.width}×${window.screen.height}`,
    pixelRatio: window.devicePixelRatio,
    theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
    opened: standalone ? "installed" : inAppBrowser ? "in_app" : "browser",
    touch: navigator.maxTouchPoints > 0,
    online: navigator.onLine,
    localTime: localTime(),
    timeZone,
    error: recent(lastError) ? lastError?.text : undefined,
    failures: failures.filter(recent).map(({ path, status, at }): SupportFailure => ({ path, status, ago: Math.round((Date.now() - at) / 1000) })),
  };
}
