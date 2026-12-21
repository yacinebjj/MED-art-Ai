"use client";

import { closeMicForSpeech, isAppleTouch } from "@/lib/voice/mic";

/**
 * How MedArt speaks with the device's own voices — Copilot read-aloud (both
 * Copilots), Live Voice, the Synthèse cards, a Workspace selection and Mode
 * Tableau all go through speakUtterance(). The ways a student heard nothing,
 * without any error on screen, that it closes:
 *  - Chrome garbage-collects an utterance no one holds: its `end` never
 *    comes, so the reading stopped after one sentence and the button stayed
 *    on « Arrêter » (every utterance is held until it ends);
 *  - an engine left paused (Live Voice's pause, a tab sent to the
 *    background) queues every new utterance without a sound (resumed before
 *    each one);
 *  - speak() right after cancel() is dropped by Chrome on Android and by
 *    some Safari versions (a short wait after a real cancel only — the first
 *    utterance still starts inside the tap, as iOS requires);
 *  - iPhone and iPad: a microphone left open after a dictation sends speech
 *    to the earpiece (closed first, unless a recording uses it), and the
 *    ring/silent switch mutes the page (« playback » audio session, iOS 17+).
 * Engines that never start or fail (no voice for the language, an in-app
 * browser) are reported with an actionable message (speechProblemMessage).
 */

export type SpeechProblem = "unsupported" | "in-app" | "no-voice" | "no-start" | "not-allowed" | "failed";
export type InAppBrowser = "instagram" | "facebook" | "messenger" | "tiktok" | "snapchat" | "webview";

/** After a cancel that stopped something, before the next speak(). */
export const CANCEL_SETTLE_MS = 120;

export function speechAvailable(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

/** The social apps' built-in browsers (and bare WebViews), where speech is often missing or mute. */
export function inAppBrowser(userAgent?: string): InAppBrowser | null {
  const ua = userAgent ?? (typeof navigator === "undefined" ? "" : navigator.userAgent);
  if (/Instagram/i.test(ua)) return "instagram";
  if (/MessengerForiOS|Orca-Android|MessengerLite/i.test(ua)) return "messenger";
  if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(ua)) return "facebook";
  if (/musical_ly|Bytedance|TikTok/i.test(ua)) return "tiktok";
  if (/Snapchat/i.test(ua)) return "snapchat";
  if (/Android/i.test(ua) && /;\s*wv\)/i.test(ua)) return "webview";
  if (/iPhone|iPad|iPod/i.test(ua) && /AppleWebKit/i.test(ua) && !/Safari\//i.test(ua)) return "webview";
  return null;
}

function platform(): "ios" | "android" | "desktop" {
  if (typeof navigator === "undefined") return "desktop";
  if (isAppleTouch()) return "ios";
  return /Android/i.test(navigator.userAgent) ? "android" : "desktop";
}

const held = new Set<SpeechSynthesisUtterance>();
let lastCancelAt = 0;

/** iPhone and iPad (iOS 17+): sound through the speaker even when the ring/silent switch is on. Reset before a recording (lib/voice/mic.ts). */
export function preferPlaybackAudio(): void {
  if (!isAppleTouch()) return;
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session && session.type !== "playback") session.type = "playback";
  } catch {
    // An engine without the Audio Session API: the switch keeps its say (speechProblemMessage tells how).
  }
}

/** Before speech, as early as possible (in the tap): mic closed on iPhone, speaker session, engine not left paused. */
export function prepareSpeech({ keepMic = false }: { keepMic?: boolean } = {}): void {
  if (!speechAvailable()) return;
  // A microphone kept open on purpose (Live Voice listens while it speaks) keeps its audio route too.
  if (!keepMic) {
    closeMicForSpeech();
    preferPlaybackAudio();
  }
  try {
    window.speechSynthesis.resume();
  } catch {
    // Nothing to resume on this engine.
  }
}

/** Stops everything queued; the next speakUtterance() then leaves the engine a moment if something was really stopped. */
export function cancelSpeech(): void {
  if (!speechAvailable()) return;
  try {
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) lastCancelAt = Date.now();
    synth.cancel();
  } catch {
    // Some engines throw while tearing down; nothing to recover.
  }
}

/**
 * Speaks `utterance`, held until it ends. Synchronous (inside the tap) unless
 * a cancel just stopped something. A throw from the engine surfaces as the
 * utterance's own `error` event, so its owner always hears back.
 */
export function speakUtterance(utterance: SpeechSynthesisUtterance, options: { keepMic?: boolean } = {}): void {
  held.add(utterance);
  const release = () => held.delete(utterance);
  utterance.addEventListener("end", release);
  utterance.addEventListener("error", release);
  const start = () => {
    prepareSpeech(options);
    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      release();
      utterance.onerror?.call(utterance, { error: "synthesis-failed" } as SpeechSynthesisErrorEvent);
    }
  };
  const wait = lastCancelAt + CANCEL_SETTLE_MS - Date.now();
  if (wait > 0) setTimeout(start, wait);
  else start();
}

/** Resolves once the device lists its voices (Chrome loads them after the page), or after `timeoutMs`. */
export function whenVoicesReady(timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    if (!speechAvailable()) return resolve();
    const synth = window.speechSynthesis as SpeechSynthesis & Partial<EventTarget>;
    if (synth.getVoices().length > 0) return resolve();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const done = () => {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
      synth.removeEventListener?.("voiceschanged", done);
      resolve();
    };
    timer = setTimeout(done, timeoutMs);
    synth.addEventListener?.("voiceschanged", done);
  });
}

/** On iPhone and iPad, speech must start inside the tap: a silent one keeps the engine unlocked while the voices load. */
export function unlockSpeech(): void {
  if (!speechAvailable() || !isAppleTouch()) return;
  try {
    const silent = new SpeechSynthesisUtterance(" ");
    silent.volume = 0;
    window.speechSynthesis.speak(silent);
  } catch {
    // Unlocking is a courtesy; the real utterance still tries.
  }
}

/** One discreet console line per speech problem (and every start with localStorage « medart:voice-debug » = 1): no personal data. */
export function logSpeech(event: string, details: { lang?: string; voice?: SpeechSynthesisVoice | null; code?: string } = {}): void {
  let verbose = false;
  try {
    verbose = window.localStorage.getItem("medart:voice-debug") === "1";
  } catch {
    verbose = false;
  }
  const problem = event !== "start";
  if (!problem && !verbose) return;
  let voices = 0;
  try {
    voices = speechAvailable() ? window.speechSynthesis.getVoices().length : 0;
  } catch {
    voices = 0;
  }
  const line = {
    event,
    engine: speechAvailable() ? "speechSynthesis" : "none",
    platform: platform(),
    inApp: inAppBrowser(),
    lang: details.lang ?? null,
    voices,
    voice: details.voice ? `${details.voice.name} (${details.voice.lang})` : null,
    code: details.code ?? null,
  };
  if (problem) console.warn("[medart:voice]", line);
  else console.info("[medart:voice]", line);
}

const IN_APP_NAMES: Record<InAppBrowser, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  messenger: "Messenger",
  tiktok: "TikTok",
  snapchat: "Snapchat",
  webview: "",
};

export interface SpeechProblemMessage {
  title: string;
  description: string;
  /** « Copier le lien » for an in-app browser; otherwise the caller offers « Réessayer » when `retry`. */
  copyLink: boolean;
  retry: boolean;
}

/** What to tell the student, in the interface language, for each way speech can fail on their device. */
export function speechProblemMessage(problem: SpeechProblem, language: "fr" | "en", lang?: string): SpeechProblemMessage {
  const fr = language !== "en";
  const app = inAppBrowser();
  const where = platform();
  if (problem === "in-app" || ((problem === "unsupported" || problem === "no-start") && app)) {
    const name = app ? IN_APP_NAMES[app] : "";
    return {
      title: fr ? "Ouvre MedArt dans Chrome ou Safari" : "Open MedArt in Chrome or Safari",
      description: fr
        ? `Le navigateur intégré${name ? ` de ${name}` : ""} bloque la voix. Touche ⋯ puis « Ouvrir dans le navigateur », ou copie le lien et colle-le dans Chrome / Safari.`
        : `${name ? `${name}'s` : "This"} built-in browser blocks voices. Tap ⋯ then "Open in browser", or copy the link into Chrome / Safari.`,
      copyLink: true,
      retry: false,
    };
  }
  if (problem === "unsupported") {
    return {
      title: fr ? "Lecture vocale indisponible ici" : "Read-aloud isn't available here",
      description: fr ? "Ce navigateur n'a pas de voix de synthèse. Ouvre MedArt dans Chrome, Safari ou Edge." : "This browser has no speech voices. Open MedArt in Chrome, Safari or Edge.",
      copyLink: true,
      retry: false,
    };
  }
  if (problem === "no-voice") {
    const arabic = (lang ?? "").toLowerCase().startsWith("ar");
    const name = arabic ? (fr ? "arabe" : "Arabic") : (lang ?? "").toLowerCase().startsWith("en") ? (fr ? "anglaise" : "English") : fr ? "française" : "French";
    const how =
      where === "android"
        ? fr
          ? "Installe-la : Paramètres › Langues › Synthèse vocale › Moteur Google › Installer les données vocales."
          : "Install it: Settings › Languages › Text-to-speech › Google engine › Install voice data."
        : where === "ios"
          ? fr
            ? "Ajoute-la : Réglages › Accessibilité › Contenu énoncé › Voix."
            : "Add it: Settings › Accessibility › Spoken Content › Voices."
          : fr
            ? "Ajoute-la dans les réglages de langue du système, ou ouvre MedArt dans Chrome ou Edge (voix en ligne)."
            : "Add one in the system language settings, or open MedArt in Chrome or Edge (online voices).";
    return { title: fr ? `Aucune voix ${name} sur cet appareil` : `No ${name} voice on this device`, description: how, copyLink: false, retry: false };
  }
  if (problem === "not-allowed") {
    return {
      title: fr ? "Son bloqué par le navigateur" : "Sound blocked by the browser",
      description: fr ? "Touche « Réessayer » pour autoriser la lecture." : "Tap Retry to allow playback.",
      copyLink: false,
      retry: true,
    };
  }
  const silentSwitch =
    where === "ios"
      ? fr
        ? "Coupe le mode silencieux (bouton sur le côté), monte le volume, puis réessaie."
        : "Turn off silent mode (side switch), raise the volume, then retry."
      : fr
        ? "Monte le volume « Médias » de l'appareil, puis réessaie."
        : "Raise the device's media volume, then retry.";
  return {
    title: problem === "no-start" ? (fr ? "Le son n'a pas démarré" : "Sound didn't start") : fr ? "Lecture interrompue" : "Reading stopped",
    description: silentSwitch,
    copyLink: false,
    retry: true,
  };
}

/** The toast for a speech problem (components/ui/Toast.tsx): « Copier le lien » in an in-app browser, « Réessayer » when `retry` is given. */
export function speechProblemToast(problem: SpeechProblem, language: "fr" | "en", lang?: string, retry?: () => void) {
  const message = speechProblemMessage(problem, language, lang);
  const en = language === "en";
  const variant: "error" | "info" = problem === "failed" || problem === "no-start" || problem === "not-allowed" ? "error" : "info";
  return {
    variant,
    title: message.title,
    description: message.description,
    action: message.copyLink
      ? { label: en ? "Copy link" : "Copier le lien", onClick: () => void copyPageLink() }
      : message.retry && retry
        ? { label: en ? "Retry" : "Réessayer", onClick: retry }
        : undefined,
  };
}

/** For « Copier le lien »: the page's address on the clipboard (inside the tap). */
export function copyPageLink(): Promise<boolean> {
  try {
    return navigator.clipboard.writeText(window.location.href).then(
      () => true,
      () => false
    );
  } catch {
    return Promise.resolve(false);
  }
}
