import { wavFile } from "./wav";

/**
 * The page's one player for the backup voice.
 *
 * Phones only let a sound start inside a tap, unless its <audio> element was
 * already used in one: so there is a single element, never made again, and
 * allowSound() is called at the top of every tap that may lead to speech,
 * before anything is awaited. A file played this way also gets through what
 * mutes the browser's own voices: an iPad or an iPhone in silent mode, a
 * tablet without a French voice, an in-app browser without any.
 */

export type StopReason =
  /** The browser wants a tap first. */
  | "blocked"
  /** The device stopped it: a call, headphones unplugged, another app. */
  | "held"
  /** The file could not be played. */
  | "failed";

export interface PlayEvents {
  started(): void;
  ended(): void;
  stopped(reason: StopReason): void;
}

export interface Playing {
  /** Seconds heard so far. */
  readonly at: number;
  stop(): void;
}

let element: HTMLAudioElement | null = null;
/** Counts the sounds asked for: a late event of an earlier one is not the present one's. */
let turn = 0;
let busy = false;
/** A tap has let the element play. */
let allowed = false;
let silence: string | null = null;

function player(): HTMLAudioElement | null {
  if (element || typeof Audio === "undefined") return element;
  element = new Audio();
  element.preload = "auto";
  // iPhone and iPad: in the page, never in a player of its own.
  element.setAttribute("playsinline", "");
  element.setAttribute("webkit-playsinline", "");
  return element;
}

/** A twentieth of a second of nothing. */
function silentFile(): string {
  silence ??= URL.createObjectURL(new Blob([wavFile(new Int16Array(400), 8000)], { type: "audio/wav" }));
  return silence;
}

/**
 * Inside a tap, and before anything is awaited: from then on the player may
 * start on its own. `now`: the backup voice itself is about to speak, so the
 * element really plays (a silent file); otherwise it is only loaded, which is
 * enough and never cuts the device's own voice.
 */
export function allowSound(now = false): void {
  const audio = player();
  if (!audio || busy || (allowed && !now)) return;
  allowed = true;
  try {
    audio.onplaying = audio.onended = audio.onerror = audio.onpause = null;
    audio.src = silentFile();
    if (!now) return audio.load();
    audio.play()?.catch((error: { name?: string }) => {
      // Not in a tap after all: the next one will do it. (Aborted: the voice has already taken over.)
      if (error?.name === "NotAllowedError") allowed = false;
    });
  } catch {
    allowed = false;
  }
}

/** Plays a sound file in the place of whatever the player was playing. */
export function playSound(url: string, events: PlayEvents): Playing {
  const audio = player();
  const mine = ++turn;
  let begun = false;
  const over = (tell: () => void) => {
    if (turn !== mine) return;
    turn++;
    busy = false;
    tell();
  };
  if (!audio) {
    void Promise.resolve().then(() => over(() => events.stopped("failed")));
    return { at: 0, stop: () => over(() => undefined) };
  }
  busy = true;
  audio.onplaying = () => {
    if (turn !== mine || begun) return;
    begun = true;
    events.started();
  };
  audio.onended = () => over(events.ended);
  audio.onerror = () => over(() => events.stopped("failed"));
  audio.onpause = () => {
    // Its own end pauses it too.
    if (!begun || audio.ended) return;
    over(() => {
      // Let go: the lock screen's own « play » would start it again without the lesson.
      empty(audio);
      events.stopped("held");
    });
  };
  try {
    audio.src = url;
    audio.play()?.catch((error: { name?: string }) => {
      if (error?.name === "AbortError") return;
      if (error?.name === "NotAllowedError") allowed = false;
      over(() => events.stopped(error?.name === "NotAllowedError" ? "blocked" : "failed"));
    });
  } catch {
    void Promise.resolve().then(() => over(() => events.stopped("failed")));
  }
  return {
    get at() {
      return turn === mine ? audio.currentTime : 0;
    },
    stop: () =>
      over(() => {
        try {
          audio.pause();
        } catch {
          // Nothing was playing.
        }
      }),
  };
}

function empty(audio: HTMLAudioElement): void {
  audio.onplaying = audio.onended = audio.onerror = audio.onpause = null;
  try {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  } catch {
    // Already gone with the page.
  }
}

/** The board closes: the sound stops and its file is let go. The element stays, with what the taps allowed it. */
export function releaseSound(): void {
  if (!element) return;
  turn++;
  busy = false;
  empty(element);
}
