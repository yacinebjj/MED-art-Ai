"use client";

import { useSyncExternalStore } from "react";
import { sayThresholds } from "@/lib/thresholds";
import { bestVoice, isNaturalVoice, splitByScript, type SpeechLang } from "@/lib/voice/voices";
import {
  cancelSpeech,
  inAppBrowser,
  logSpeech,
  prepareSpeech,
  speakUtterance,
  speechAvailable,
  unlockSpeech,
  whenVoicesReady,
  type SpeechProblem,
} from "@/lib/voice/speech-engine";

/**
 * Read-aloud for assistant replies (both Copilots), the Synthèse cards and a
 * Workspace selection, via the browser's built-in `speechSynthesis` — zero
 * API cost, works offline on most devices, and starts instantly. One reading
 * at a time; starting another stops the first. State lives at module scope so
 * every button shares it through useSyncExternalStore. The engine's traps
 * (lib/voice/speech-engine.ts) are handled there; here: the text, the voices,
 * a watchdog on each sentence and one retry with the language alone.
 */

type Listener = () => void;
const listeners = new Set<Listener>();
let speakingId: string | null = null;
// Bumped on every stop/start so the callbacks of a cancelled reading can tell they are stale.
let generation = 0;

/** A sentence must start within this, else it is tried once more with the language alone, then reported. */
export const SPEECH_START_TIMEOUT_MS = 4000;
/** Chrome lists its voices a moment after the page loads: how long a first tap waits for them. */
export const VOICES_WAIT_MS = 1200;

function setSpeakingId(next: string | null) {
  speakingId = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isSpeechSupported(): boolean {
  return speechAvailable();
}

/** Markdown -> plain prose a voice can read: no fences (code, svg, schemas), HTML, table pipes, heading marks, link URLs or emoji; a threshold's sign in words. */
export function toSpeakableText(markdown: string, lang: SpeechLang = "fr"): string {
  return sayThresholds(markdown, lang)
    .replace(/(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n\s*\1[^\n]*|$)/g, " ")
    .replace(/<svg[\s\S]*?(?:<\/svg>|$)/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+•]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/^\s*\|?[\s:|-]{3,}\|?\s*$/gm, " ")
    .replace(/\|/g, ", ")
    .replace(/[*_~#>]+/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, ". ")
    .replace(/\n/g, ", ")
    .trim();
}

const FRENCH_HINTS = /\b(le|la|les|des|une|est|sont|pour|avec|dans|qui|que|et|du|au|ce|cette|sur|par)\b/gi;
const ENGLISH_HINTS = /\b(the|and|is|are|of|with|for|that|this|which|to|in|on|by|from)\b/gi;

/** BCP-47 tag for the reply: Arabic script wins, then a French-vs-English word count, else the app language. */
export function detectSpeechLang(text: string, appLanguage: "fr" | "en"): string {
  const sample = text.slice(0, 600);
  const arabic = (sample.match(/[؀-ۿ]/g) ?? []).length;
  const letters = (sample.match(/[A-Za-zÀ-ÿ؀-ۿ]/g) ?? []).length;
  if (letters > 0 && arabic / letters > 0.3) return "ar-SA";
  const french = (sample.match(FRENCH_HINTS) ?? []).length;
  const english = (sample.match(ENGLISH_HINTS) ?? []).length;
  if (french === 0 && english === 0) return appLanguage === "en" ? "en-US" : "fr-FR";
  return english > french ? "en-US" : "fr-FR";
}

/** Sentence-sized pieces (Chrome cuts an utterance off after ~15 s); a sentence too long is cut between words. */
export function chunkForSpeech(text: string, maxChars = 160): string[] {
  const sentences = text.match(/[^.!?؟…]+[.!?؟…]*\s*/g) ?? [text];
  const chunks: string[] = [];
  let current = "";
  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };
  for (const sentence of sentences) {
    if (current && current.length + sentence.length > maxChars) flush();
    if (sentence.length <= maxChars) {
      current += current && !/\s$/.test(current) ? ` ${sentence}` : sentence;
      continue;
    }
    for (const word of sentence.split(/\s+/).filter(Boolean)) {
      if (current && current.length + word.length + 1 > maxChars) flush();
      current += current ? ` ${word}` : word;
    }
  }
  flush();
  return chunks;
}

/** Stops the reading — only `id`'s when given (a card that leaves never stops another one's). */
export function stopSpeaking(id?: string): void {
  if (!speechAvailable() || (id !== undefined && speakingId !== id)) return;
  generation++;
  cancelSpeech();
  setSpeakingId(null);
}

/** Which reading (if any) is on right now, outside React. */
export function currentSpeakingId(): string | null {
  return speakingId;
}

export type { SpeechProblem };
export type SpeakResult = { ok: true } | { ok: false; reason: "empty" | SpeechProblem; lang?: string };
/** A failure after the reading was accepted (engine never started, blocked, no voice once the list loaded…). */
export type SpeechErrorHandler = (problem: SpeechProblem, lang?: string) => void;

interface Part {
  text: string;
  /** BCP-47 tag used when no voice object is set. */
  tag: string;
  lang: SpeechLang | null;
}
type VoicedPart = Part & { voice: SpeechSynthesisVoice | null };

const SPEECH_LANGS: readonly string[] = ["fr", "en", "ar"];

function speechLangOf(tag: string): SpeechLang | null {
  const lang = tag.slice(0, 2).toLowerCase();
  return SPEECH_LANGS.includes(lang) ? (lang as SpeechLang) : null;
}

/**
 * Reads `markdown` aloud as reading `id`. `onError` fires (once) when the
 * engine fails after accepting it; a stop by the student is not an error.
 */
export function speak(id: string, markdown: string, appLanguage: "fr" | "en", onError?: SpeechErrorHandler): SpeakResult {
  if (!speechAvailable()) return { ok: false, reason: inAppBrowser() ? "in-app" : "unsupported" };
  const text = toSpeakableText(markdown, speechLangOf(detectSpeechLang(markdown, appLanguage)) ?? "fr");
  if (!text) return { ok: false, reason: "empty" };
  // Each script by a voice of its language — an Arabic explanation's French terms by the French voice.
  const runs = splitByScript(text);
  const latinTag = detectSpeechLang(
    runs
      .filter((run) => !run.arabic)
      .map((run) => run.text)
      .join(" "),
    appLanguage
  );
  const parts = runs.flatMap((run) => {
    const tag = run.arabic ? "ar-SA" : latinTag;
    return chunkForSpeech(run.text).map((chunk) => ({ text: chunk, tag, lang: speechLangOf(tag) }));
  });
  return read(id, parts, speechLangOf(detectSpeechLang(text, appLanguage)), onError);
}

/** Reads pieces whose language is already known (the Synthèse cards: one BCP-47 tag per segment). */
export function speakSegments(id: string, segments: readonly { text: string; lang: string }[], onError?: SpeechErrorHandler): SpeakResult {
  if (!speechAvailable()) return { ok: false, reason: inAppBrowser() ? "in-app" : "unsupported" };
  const parts = segments.flatMap((segment) => {
    const text = toSpeakableText(segment.text, speechLangOf(segment.lang) ?? "fr");
    return text ? chunkForSpeech(text).map((chunk) => ({ text: chunk, tag: segment.lang, lang: speechLangOf(segment.lang) })) : [];
  });
  if (parts.length === 0) return { ok: false, reason: "empty" };
  return read(id, parts, parts[0].lang, onError);
}

function read(id: string, parts: Part[], main: SpeechLang | null, onError?: SpeechErrorHandler): SpeakResult {
  // In the tap, before anything waits: speaker on iPhone, engine resumed, previous reading stopped.
  prepareSpeech();
  generation++;
  cancelSpeech();
  const mine = ++generation;

  const fail = (problem: SpeechProblem, lang?: string, code?: string) => {
    if (generation !== mine) return;
    generation++;
    cancelSpeech();
    setSpeakingId(null);
    logSpeech(problem, { lang, code });
    onError?.(problem, lang);
  };

  /** The sentences to say with the voices listed now, or why there are none. */
  const plan = (): { chunks: VoicedPart[] } | { problem: "no-voice"; lang: string } => {
    const listed = window.speechSynthesis.getVoices().length > 0;
    const chunks = parts.map((part) => ({ ...part, voice: part.lang ? bestVoice(part.lang) : null }));
    // An empty list (not loaded) speaks with the language alone; a loaded one without a voice for the reply's language says so.
    if (!listed) return { chunks };
    if (main && !bestVoice(main)) return { problem: "no-voice", lang: main };
    const voiced = chunks.filter((chunk) => chunk.voice || !chunk.lang);
    return voiced.length > 0 ? { chunks: voiced } : { problem: "no-voice", lang: main ?? parts[0].tag };
  };

  const say = (chunks: VoicedPart[], index: number, plain: boolean) => {
    if (generation !== mine) return;
    if (index >= chunks.length) {
      setSpeakingId(null);
      return;
    }
    const part = chunks[index];
    const voice = plain ? null : part.voice;
    const utterance = new SpeechSynthesisUtterance(part.text);
    utterance.lang = voice?.lang ?? part.tag;
    if (voice) utterance.voice = voice;
    // A natural voice at its own pace; a plainer one a touch slower, so medical terms are caught.
    utterance.rate = isNaturalVoice(voice) ? 1 : 0.95;
    let started = false;
    let settled = false;
    let stall: ReturnType<typeof setTimeout> | undefined;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      settled = true;
      clearTimeout(watchdog);
      clearTimeout(stall);
    };
    // Never started (engine stuck, voice not bound): once more with the language alone, then a clear message.
    watchdog = setTimeout(() => {
      if (started || settled || generation !== mine) return;
      settle();
      if (!plain) {
        logSpeech("retry", { lang: part.tag, voice, code: "onstart-timeout" });
        cancelSpeech();
        say(chunks, index, true);
      } else {
        fail(inAppBrowser() ? "in-app" : "no-start", part.tag, "onstart-timeout");
      }
    }, SPEECH_START_TIMEOUT_MS);
    utterance.onstart = () => {
      started = true;
      if (index === 0) logSpeech("start", { lang: part.tag, voice });
      // Started but its end never comes (Chrome freezing a long sentence): nudge the engine, then go on without it.
      stall = setTimeout(
        () => {
          if (settled || generation !== mine) return;
          try {
            window.speechSynthesis.resume();
          } catch {
            // Nothing to resume.
          }
          stall = setTimeout(() => {
            if (settled || generation !== mine) return;
            settle();
            logSpeech("skip", { lang: part.tag, voice, code: "onend-lost" });
            cancelSpeech();
            say(chunks, index + 1, plain);
          }, 2000);
        },
        6000 + part.text.length * 110
      );
    };
    utterance.onend = () => {
      if (settled) return;
      settle();
      say(chunks, index + 1, plain);
    };
    utterance.onerror = (event) => {
      if (settled) return;
      settle();
      if (generation !== mine) return;
      const code = event.error;
      if (code === "interrupted" || code === "canceled") {
        // Stopped from elsewhere (another reading, Mode Tableau): the button goes back to « Écouter ».
        generation++;
        setSpeakingId(null);
        return;
      }
      if (!plain && code !== "not-allowed") {
        logSpeech("retry", { lang: part.tag, voice, code });
        say(chunks, index, true);
        return;
      }
      fail(code === "not-allowed" ? "not-allowed" : code === "language-unavailable" || code === "voice-unavailable" ? "no-voice" : "failed", part.tag, code);
    };
    speakUtterance(utterance);
  };

  if (window.speechSynthesis.getVoices().length > 0) {
    const ready = plan();
    if ("problem" in ready) {
      generation++;
      setSpeakingId(null);
      logSpeech("no-voice", { lang: ready.lang });
      return { ok: false, reason: "no-voice", lang: ready.lang };
    }
    setSpeakingId(id);
    say(ready.chunks, 0, false);
    return { ok: true };
  }

  // Voices not listed yet (Chrome's first tap, some Android): the button reacts now, the reading starts once they load.
  setSpeakingId(id);
  unlockSpeech();
  void whenVoicesReady(VOICES_WAIT_MS).then(() => {
    if (generation !== mine) return;
    const ready = plan();
    if ("problem" in ready) fail("no-voice", ready.lang);
    else say(ready.chunks, 0, false);
  });
  return { ok: true };
}

/** Which reply (if any) is being read aloud right now. */
export function useSpeakingId(): string | null {
  return useSyncExternalStore(subscribe, () => speakingId, () => null);
}
