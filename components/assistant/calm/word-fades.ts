import { streamGap } from "@/lib/stream-flush";

/**
 * When and how the words of a reply being written appear: each one starts
 * after the one before it, whatever the network does, and fades to its end.
 *
 * The fades run on the browser's compositor alone. As CSS animations with a
 * delay, each word woke the page three times: told to start, starting, ended.
 * With sixty words a second the whole page was gone through at every frame,
 * for as long as MedArt wrote. Here a word's wait is part of its fade, its
 * start is given, and what is over is put away with the next words, in a frame
 * that is drawn anyway: the page works when words arrive, never in between.
 */

/** A word's fade. */
export const WORD_FADE_MS = 220;
const MIN_STEP_MS = 4;
const MAX_STEP_MS = 18;
/** Words less than two frames apart share one fade, in the middle of their starts: none is ever a frame early or late. */
const TOGETHER_MS = 32;
/** A fade ends with the next words — by itself only when none come this long after it. */
const LINGER_MS = 300;

/** An element's ref, always the same function for the same words (React calls it once): the fade starts as they join the page. */
export type ShowRef = (element: HTMLElement | null) => void;

/** Words that start together: one element, one fade. */
export interface WordGroup {
  first: number;
  /** The middle of their starts. */
  at: number;
  count: number;
  show: ShowRef;
}

/** What a word was given: it keeps it for as long as it is on the page. */
export interface GivenWord {
  at: number;
  /** From the moment it was given (a callout, a formula: --d in app/copilot-calm.css). */
  delay: number;
  group: WordGroup | null;
}

/** The words of one block, by rank, and the refs of what comes with them (a list item's mark, a table's row). */
export interface GivenBlock {
  words: GivenWord[];
  shows: Map<string, ShowRef>;
}

/** One reply's clock. */
export interface WordClock {
  /** When the last word given so far starts. */
  last: number;
  blocks: Map<number, GivenBlock>;
  /** The fades under way, and when each is over on its own clock. */
  fades: Map<Animation, number>;
}

export const createWordClock = (): WordClock => ({ last: 0, blocks: new Map(), fades: new Map() });

/** From one word to the next: those of one arrival are spread over the wait until the next one. */
export const wordStep = (fresh: number): number => Math.min(MAX_STEP_MS, Math.max(MIN_STEP_MS, streamGap() / Math.max(1, fresh)));

/** The time of the frame that will show what joins the page now. */
function nextFrameTime(): number {
  const now = performance.now();
  const timeline = typeof document === "undefined" ? null : document.timeline?.currentTime;
  // Where that clock only moves with the frames, it can be old.
  return typeof timeline === "number" ? Math.max(timeline, now - 16) : now;
}

/** A ref that fades its element in from `moment.at`, or its ::before alone (a list item's mark). */
export function showFrom(clock: WordClock, moment: { at: number }, { easing = "linear", mark = false }: { easing?: string; mark?: boolean } = {}): ShowRef {
  return (element) => {
    if (!element || typeof element.animate !== "function") return;
    if (mark && (typeof KeyframeEffect === "undefined" || !("pseudoElement" in KeyframeEffect.prototype))) return;
    const start = nextFrameTime();
    const late = start - moment.at;
    // Its element was built again after its fade.
    if (late >= WORD_FADE_MS) return;
    const from = Math.max(0, late / WORD_FADE_MS);
    const wait = Math.max(0, -late);
    const over = wait + WORD_FADE_MS * (1 - from);
    const duration = over + LINGER_MS;
    const fade = element.animate([{ opacity: from }, { opacity: from, offset: wait / duration, easing }, { opacity: 1, offset: over / duration }, { opacity: 1 }], {
      duration,
      fill: "backwards",
      ...(mark ? { pseudoElement: "::before" } : {}),
    });
    // Its start is given: left to be found, the browser draws one more frame to tell it.
    fade.startTime = start;
    clock.fades.set(fade, over);
  };
}

/** The group of a word that starts at `at`: the one before it, when they start together. */
export function groupAt(clock: WordClock, at: number, before: WordGroup | null): WordGroup {
  if (before && at - before.first < TOGETHER_MS) {
    before.count++;
    before.at += (at - before.at) / before.count;
    return before;
  }
  const group: WordGroup = { first: at, at, count: 1, show: () => undefined };
  group.show = showFrom(clock, group);
  return group;
}

/** Puts away the fades that are over. Called as words join the page, before it is painted. */
export function endFades(clock: WordClock): void {
  clock.fades.forEach((over, fade) => {
    if (Number(fade.currentTime ?? 0) < over) return;
    clock.fades.delete(fade);
    fade.cancel();
  });
}

/** How long until the last word given so far has finished appearing. */
export const wordsLeftMs = (clock: WordClock): number => Math.max(0, clock.last + WORD_FADE_MS - performance.now());
