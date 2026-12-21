"use client";

/**
 * One microphone for the whole visit, shared by the Copilots' dictation and
 * Live Voice (both Copilots).
 *
 * Every dictation used to open a new microphone stream and stop it after the
 * clip: on iOS (above all the installed app) and in Firefox, each new stream
 * is a new « Autoriser le micro ? » prompt — one per tap. Now the stream
 * opened by the first tap is kept: between uses its tracks are disabled
 * (silence, nothing recorded), and it is really closed after a few idle
 * minutes, a minute after the page is hidden (a quick trip to another tab or
 * app keeps it), when the page goes away, or — on iPhone and iPad only —
 * before anything is read aloud (iOS plays speech quietly through the
 * earpiece while a microphone is open). Live Voice gives it back the same way.
 *
 * Safari still asks again on a later visit, or after one of those closes,
 * unless the site is allowed for good: the first time that happens, the
 * caller shows how (takeMicTip).
 *
 * The analyser graph for the live waveforms shares one AudioContext too,
 * created or resumed inside the tap that starts a recording (iOS keeps a
 * context created later suspended, and allows only a few at a time).
 */

/** Idle time after which the kept stream is really closed (its tracks stopped). */
const IDLE_CLOSE_MS = 5 * 60 * 1000;
/** How long the kept stream survives the page being hidden. */
const HIDDEN_CLOSE_MS = 60 * 1000;
const GRANTED_KEY = "medart:mic-granted";

let stream: MediaStream | null = null;
let opening: Promise<MediaStream> | null = null;
let users = 0;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let pageListeners = false;
let audioContext: AudioContext | null = null;
let tipPending = false;
let tipShown = false;

export function isAppleTouch(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

async function permissionState(): Promise<PermissionState | null> {
  try {
    const status = await navigator.permissions?.query({ name: "microphone" as PermissionName });
    return status?.state ?? null;
  } catch {
    return null;
  }
}

function closeAfter(ms: number) {
  clearIdleTimer();
  idleTimer = setTimeout(closeMicNow, ms);
}

function isLive(candidate: MediaStream | null): candidate is MediaStream {
  return Boolean(candidate && candidate.getAudioTracks().some((track) => track.readyState === "live"));
}

function clearIdleTimer() {
  if (idleTimer !== null) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

/** Speech may have asked iOS for the « playback » audio session (lib/voice/speech-engine.ts): back to automatic before recording. */
function resetPlaybackAudio() {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session?.type === "playback") session.type = "auto";
  } catch {
    // No Audio Session API: nothing was changed.
  }
}

/** Closes the kept stream now (its tracks stopped) — unless a recording is using it. */
export function closeMicNow(): void {
  if (users > 0) return;
  clearIdleTimer();
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  if (audioContext && audioContext.state === "running") void audioContext.suspend().catch(() => undefined);
}

function listenToPage() {
  if (pageListeners || typeof window === "undefined") return;
  pageListeners = true;
  document.addEventListener("visibilitychange", () => {
    if (users > 0 || !stream) return;
    closeAfter(document.visibilityState === "hidden" ? HIDDEN_CLOSE_MS : IDLE_CLOSE_MS);
  });
  window.addEventListener("pagehide", closeMicNow);
}

/** Before speech is read aloud: on iPhone and iPad the kept microphone closes (speech would go to the earpiece); elsewhere it stays, silent. */
export function closeMicForSpeech(): void {
  if (isAppleTouch()) closeMicNow();
}

/**
 * Once per visit, after Safari asked for the microphone again although the
 * student had allowed it before: how to allow the site for good.
 */
export function takeMicTip(language: "fr" | "en"): { title: string; description: string } | null {
  if (!tipPending || tipShown) return null;
  tipPending = false;
  tipShown = true;
  return language === "en"
    ? {
        title: "No more microphone prompts",
        description: "In Safari, tap « aA » › Website Settings › Microphone › Allow. Installed app: Settings › Safari › Microphone › Allow.",
      }
    : {
        title: "Plus de demande d'accès au micro",
        description: "Dans Safari, touche « aA » › Réglages du site web › Microphone › Autoriser. App installée : Réglages › Safari › Microphone › Autoriser.",
      };
}

/** True when the browser already knows the student refused the microphone (no prompt would appear). */
export async function isMicBlocked(): Promise<boolean> {
  try {
    const status = await navigator.permissions?.query({ name: "microphone" as PermissionName });
    return status?.state === "denied";
  } catch {
    return false;
  }
}

/**
 * A live microphone stream: the one kept from an earlier use when there is
 * one (no new permission prompt), else a new one. Every successful call is
 * paired with one releaseMic().
 */
export async function acquireMic(): Promise<MediaStream> {
  listenToPage();
  clearIdleTimer();
  users += 1;
  resetPlaybackAudio();
  try {
    if (isLive(stream)) {
      stream.getAudioTracks().forEach((track) => {
        track.enabled = true;
      });
      return stream;
    }
    stream = null;
    // Read alongside the request, never before it: the request stays inside the tap.
    const stateBefore = isAppleTouch() && !tipShown ? permissionState() : null;
    opening ??= navigator.mediaDevices.getUserMedia({ audio: true }).finally(() => {
      opening = null;
    });
    const opened = await opening;
    stream = opened;
    opened.getAudioTracks().forEach((track) => {
      track.enabled = true;
    });
    let grantedBefore = false;
    try {
      grantedBefore = window.localStorage.getItem(GRANTED_KEY) === "1";
      window.localStorage.setItem(GRANTED_KEY, "1");
    } catch {
      /* storage blocked: no tip */
    }
    if (stateBefore && grantedBefore && (await stateBefore) === "prompt") tipPending = true;
    return opened;
  } catch (error) {
    users = Math.max(0, users - 1);
    throw error;
  }
}

/** Done with the microphone for now: it goes silent at once and closes for good after a few idle minutes (`now`: at once). */
export function releaseMic(options?: { now?: boolean }): void {
  users = Math.max(0, users - 1);
  if (users > 0 || !stream) return;
  if (options?.now) {
    closeMicNow();
    return;
  }
  stream.getAudioTracks().forEach((track) => {
    track.enabled = false;
  });
  closeAfter(typeof document !== "undefined" && document.visibilityState === "hidden" ? HIDDEN_CLOSE_MS : IDLE_CLOSE_MS);
}

/** The shared AudioContext for live level meters, resumed (call it inside the tap that starts a recording when possible). Null where Web Audio doesn't exist. */
export function sharedAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioContext || audioContext.state === "closed") {
    const Ctor: typeof AudioContext | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioContext = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioContext.state === "suspended") void audioContext.resume().catch(() => undefined);
  return audioContext;
}
