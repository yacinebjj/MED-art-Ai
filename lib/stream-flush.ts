/**
 * Paints a streamed Copilot reply in step with the device, never more than
 * about 20 times a second.
 *
 * Every paint reads the reply so far again (cleaning, block splitting, reading
 * direction), then the browser lays out and paints what is new. Once per
 * animation frame meant 60 of those a second — 120 or 144 on fast screens —
 * and a long answer kept a phone's main thread saturated: typing and scrolling
 * stuttered while MedArt wrote. Twenty a second still reads as live, flowing
 * text: new words fade in one after the other (components/assistant/calm/word-fades.ts),
 * so each paint ripples in rather than jumping.
 *
 * One paint is one frame (2026-12-24): it runs straight from its timer, the
 * browser shows it in its next frame, and nothing else is drawn for it. And
 * where a paint takes long, the next one waits for it: the device always keeps
 * more than half of its time for the student's own gestures. Words are spread
 * over the wait (streamGap), so they flow the same.
 *
 * Code Red 2026-11-12 ("the app is heavy, it freezes").
 */

/** Minimum time between two paints of a streaming reply. */
export const STREAM_FLUSH_MIN_GAP_MS = 50;
/** The longest wait a slow device asks for: past it, words would come in lumps. */
const MAX_GAP_MS = 100;
/** The most of the device's time that painting a reply may take. */
const SHARE = 0.4;

/** One paint in this many is timed: enough to follow the device, and timing has its own price. */
const TIMED = 3;

/** What one paint costs on this device, smoothed: the page's own work, then the browser's for the frame that shows it. */
let cost = 0;
let paints = 0;

function learn(sample: number): void {
  cost = cost === 0 ? sample : cost + (sample - cost) * 0.3;
}

/** The wait between two paints on this device, right now. */
export function streamGap(): number {
  return Math.min(MAX_GAP_MS, Math.max(STREAM_FLUSH_MIN_GAP_MS, cost / SHARE));
}

let afterFrame: MessageChannel | null = null;
/** Times the browser's share of the frame about to come: from its own start (some of its work comes before the callback) to the first message that gets through after it. */
function measureFrame(began: number): void {
  if (paints++ % TIMED > 0 || typeof MessageChannel === "undefined") return;
  const painted = performance.now();
  requestAnimationFrame((frameTime) => {
    const started = Math.max(painted, Math.min(frameTime, performance.now()));
    afterFrame ??= new MessageChannel();
    afterFrame.port1.onmessage = () => learn(painted - began + performance.now() - started);
    afterFrame.port2.postMessage(null);
  });
}

export interface StreamFlusher {
  /** New text arrived: paint it for the next frame, at least the gap after the previous paint. */
  schedule(): void;
  /** Drops a pending paint — the caller paints the final state itself, or stops watching. */
  cancel(): void;
}

export function createStreamFlusher(paint: () => void): StreamFlusher {
  let frame: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastPaintAt = -Infinity;

  const run = () => {
    timer = null;
    frame = null;
    lastPaintAt = performance.now();
    paint();
    if (document.visibilityState === "visible") measureFrame(lastPaintAt);
  };

  return {
    schedule() {
      if (frame !== null || timer !== null) return;
      // Nobody is looking: painted once, as the page comes back (no frame comes to a hidden page).
      if (document.visibilityState === "hidden") frame = requestAnimationFrame(run);
      else timer = setTimeout(run, Math.max(0, streamGap() - (performance.now() - lastPaintAt)));
    },
    cancel() {
      if (frame !== null) cancelAnimationFrame(frame);
      if (timer !== null) clearTimeout(timer);
      frame = null;
      timer = null;
    },
  };
}
