/**
 * Guards a streamed answer (the Workspace and Dashboard Copilots) against a
 * connection that died without a word — 4G drop-out, Wi-Fi → 4G switch: no
 * byte, no error, and the reply would sit on "writing…" forever. No byte for
 * STREAM_IDLE_TIMEOUT_MS aborts the request; the caller tells that apart from
 * the student's own Stop through `tripped`.
 */

/**
 * Above the longest legitimate silence: the server's first-token chain waits
 * at most ~45 s before the first word (lib/ai/omni-routing.ts), and words then
 * flow without pause.
 */
export const STREAM_IDLE_TIMEOUT_MS = 90_000;

/** After a check that ran late (phone locked, app switched): time for the connection to hand over what it buffered. */
const RESUME_GRACE_MS = 10_000;

/** A check this late means the page was frozen, which proves nothing about the connection. */
const LATE_CHECK_MS = 5_000;

export const STREAM_CUT_MESSAGE = "La connexion a été coupée avant la fin de la réponse. Vérifie ton réseau puis réessaie.";

/**
 * What a reply that failed leaves in its bubble: everything already received,
 * then the "⚠️ …" line under it — that line alone when nothing had arrived. A
 * code block (a schema being drawn) cut open is closed first: it would
 * swallow the line.
 */
export function failedReplyText(received: string, error: string): string {
  const text = received.trimEnd();
  if (!text) return `⚠️ ${error}`;
  const openFence = (text.match(/^\s{0,3}```/gm)?.length ?? 0) % 2 === 1;
  return `${text}${openFence ? "\n```" : ""}\n\n⚠️ ${error}`;
}

export interface StreamWatchdog {
  /** A chunk arrived: the connection is alive. */
  touch(): void;
  /** The stream is over (finished, failed or stopped): stop watching. */
  dispose(): void;
  /** True once the watchdog aborted the request. */
  readonly tripped: boolean;
}

export function watchStream(controller: AbortController, idleMs: number = STREAM_IDLE_TIMEOUT_MS): StreamWatchdog {
  let tripped = false;
  let disposed = false;
  let graceUsed = false;
  let lastChunkAt = Date.now();
  let dueAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  // One timer for the whole stream, not one per chunk: each check re-arms for
  // whatever is left of the idle window.
  function schedule(ms: number): void {
    dueAt = Date.now() + ms;
    timer = setTimeout(check, ms);
  }

  function check(): void {
    timer = null;
    if (disposed || controller.signal.aborted) return;
    const now = Date.now();
    const silentFor = now - lastChunkAt;
    if (silentFor < idleMs) {
      schedule(idleMs - silentFor);
      return;
    }
    if (!graceUsed && now - dueAt > LATE_CHECK_MS) {
      graceUsed = true;
      schedule(RESUME_GRACE_MS);
      return;
    }
    tripped = true;
    controller.abort();
  }

  schedule(idleMs);

  return {
    touch() {
      lastChunkAt = Date.now();
      graceUsed = false;
    },
    dispose() {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
    get tripped() {
      return tripped;
    },
  };
}
