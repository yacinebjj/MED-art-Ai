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
 * minutes, as soon as the page is hidden, or before anything is read aloud
 * (iOS plays speech quietly through the earpiece while a microphone is open).
 *
 * The analyser graph for the live waveforms shares one AudioContext too,
 * created or resumed inside the tap that starts a recording (iOS keeps a
 * context created later suspended, and allows only a few at a time).
 */

/** Idle time after which the kept stream is really closed (its tracks stopped). */
const IDLE_CLOSE_MS = 3 * 60 * 1000;

let stream: MediaStream | null = null;
let opening: Promise<MediaStream> | null = null;
let users = 0;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let pageListeners = false;
let audioContext: AudioContext | null = null;

function isLive(candidate: MediaStream | null): candidate is MediaStream {
  return Boolean(candidate && candidate.getAudioTracks().some((track) => track.readyState === "live"));
}

function clearIdleTimer() {
  if (idleTimer !== null) {
    clearTimeout(idleTimer);
    idleTimer = null;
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
    if (document.visibilityState === "hidden") closeMicNow();
  });
  window.addEventListener("pagehide", closeMicNow);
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
  try {
    if (isLive(stream)) {
      stream.getAudioTracks().forEach((track) => {
        track.enabled = true;
      });
      return stream;
    }
    stream = null;
    opening ??= navigator.mediaDevices.getUserMedia({ audio: true }).finally(() => {
      opening = null;
    });
    const opened = await opening;
    stream = opened;
    opened.getAudioTracks().forEach((track) => {
      track.enabled = true;
    });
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
  clearIdleTimer();
  idleTimer = setTimeout(closeMicNow, IDLE_CLOSE_MS);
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
