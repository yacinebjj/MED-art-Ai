import { fetchWithDeadline } from "@/lib/fetch-deadline";

/** A tiny public file. Asked with HEAD, which the service worker leaves alone: an answer comes from the site, never from the phone. */
const PROBE = "/manifest.json";
/** Past this the network is taken for gone: on a dead connection a request can stay silent for minutes. */
const ANSWER_WITHIN_MS = 8_000;

/** Whether the site can be reached right now. Any answer will do, even an error page: it came through. */
export async function siteAnswers(): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  try {
    await fetchWithDeadline(PROBE, { method: "HEAD", cache: "no-store" }, ANSWER_WITHIN_MS);
    return true;
  } catch {
    return false;
  }
}
