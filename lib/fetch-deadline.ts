/**
 * A ceiling on how long the browser waits for one long API answer.
 *
 * A request on a connection that died without a word (4G drop-out, a switch
 * from Wi-Fi to 4G, iOS freezing the tab in the background) never settles by
 * itself: no error, no answer, a spinner forever. Past the route's own
 * maxDuration the server cannot answer anyway, so the deadline turns that wait
 * into a clean error: loading states end and the buttons come back.
 */

/** Thrown when the deadline passed; callers show its message as they show any error's. */
export class RequestDeadlineError extends Error {
  constructor() {
    super("La connexion a été interrompue avant la réponse. Vérifie ton réseau puis réessaie.");
    this.name = "RequestDeadlineError";
  }
}

/** A route's `maxDuration` (seconds) → the client's deadline (ms): that, plus the way there and back. */
export function deadlineFor(maxDurationSeconds: number): number {
  return (maxDurationSeconds + 25) * 1000;
}

/**
 * `fetch` that gives up after `timeoutMs`. The timer stays armed once the
 * headers arrive, so it also covers reading the body (aborting a request that
 * already finished does nothing). A caller's own `init.signal` still aborts as
 * before, and is not reported as a deadline.
 */
export function fetchWithDeadline(input: RequestInfo | URL, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const parent = init.signal ?? null;
  const relay = () => controller.abort();
  if (parent) {
    if (parent.aborted) controller.abort();
    else parent.addEventListener("abort", relay, { once: true });
  }
  const timer = setTimeout(() => {
    parent?.removeEventListener("abort", relay);
    controller.abort();
  }, timeoutMs);
  return fetch(input, { ...init, signal: controller.signal }).catch((error: unknown) => {
    clearTimeout(timer);
    parent?.removeEventListener("abort", relay);
    if (controller.signal.aborted && !parent?.aborted) throw new RequestDeadlineError();
    throw error;
  });
}
