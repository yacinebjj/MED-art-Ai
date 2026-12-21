"use client";

/**
 * The warmest voice a device has for a language, shared by read-aloud
 * (hooks/useSpeechSynthesis.ts) and Live Voice (VoiceModeOverlay). A browser
 * lists dozens of voices and the first one is often the flattest (eSpeak on
 * Linux, Apple's "compact" voices, its novelty voices). The human-sounding
 * ones are named "Natural", "Neural", "Premium", "Enhanced", "Online" (Edge),
 * "network" (Android), "Google …" (Chrome's streamed voices), or are the
 * well-known high-quality system voices (Amélie, Thomas, Audrey; Maged,
 * Laila; Samantha, Ava).
 */

export type SpeechLang = "fr" | "en" | "ar";

/** Regions in order of preference (Algerian Arabic first, then the Maghreb, then the widest-spread voices); a voice of another region still reads. */
const PREFERRED_REGIONS: Record<SpeechLang, RegExp[]> = {
  fr: [/^fr[-_]fr/i],
  en: [/^en[-_]us/i, /^en[-_]gb/i],
  ar: [/^ar[-_]dz/i, /^ar[-_](?:ma|tn)/i, /^ar[-_](?:sa|eg|ae)/i],
};
/** Voices known to sound human on their platform. */
const KNOWN_GOOD: Record<SpeechLang, RegExp> = {
  fr: /(?:amélie|amelie|audrey|aurélie|aurelie|thomas|marie|denise|henri|vivienne|remy|rémy|eloise|éloïse|charline|antoine|julie|virginie)/i,
  en: /(?:samantha|ava|allison|susan|zoe|evan|nathan|aria|jenny|guy|libby|sonia|ryan|serena|daniel|karen|moira|tessa)/i,
  ar: /(?:maged|majed|laila|layla|tarik|hamed|zariyah|salma|shakir|amina|hoda|naayf)/i,
};
const NATURAL = /natural|neural|premium|enhanced|online|network|wavenet|studio|multilingual|siri/i;
const ROBOTIC = /espeak|compact|mbrola|pico/i;
/** Apple's novelty and Eloquence voices: fun, never for a medical answer. */
const NOVELTY =
  /eloquence|(?:^|[\s.])(?:albert|bahh|bells|boing|bubbles|cellos|deranged|good ?news|bad ?news|hysterical|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|grandma|grandpa|rocko|shelley|eddy|flo|reed|sandy)\b/i;

export function voiceScore(voice: SpeechSynthesisVoice, lang: SpeechLang): number {
  const id = `${voice.name} ${voice.voiceURI}`;
  let score = 0;
  if (NATURAL.test(id)) score += 6;
  if (KNOWN_GOOD[lang].test(voice.name)) score += 4;
  if (/google/i.test(id)) score += 3;
  if (!voice.localService) score += 1;
  const region = PREFERRED_REGIONS[lang].findIndex((pattern) => pattern.test(voice.lang));
  if (region >= 0) score += PREFERRED_REGIONS[lang].length - region;
  if (ROBOTIC.test(id)) score -= 4;
  if (NOVELTY.test(id)) score -= 10;
  return score;
}

/** A natural voice reads at its own pace; a plainer one a touch slower, so medical terms are caught. */
export function isNaturalVoice(voice: SpeechSynthesisVoice | null | undefined): boolean {
  return Boolean(voice && (NATURAL.test(`${voice.name} ${voice.voiceURI}`) || /google/i.test(voice.name)));
}

/** The device's voices for a language, best first. */
export function rankVoices(voices: SpeechSynthesisVoice[], lang: SpeechLang): SpeechSynthesisVoice[] {
  return voices.filter((voice) => voice.lang.toLowerCase().startsWith(lang)).sort((a, b) => voiceScore(b, lang) - voiceScore(a, lang));
}

let ranked: { key: string; best: Partial<Record<SpeechLang, SpeechSynthesisVoice | null>> } = { key: "", best: {} };

/** The best voice for a language right now (null: none on this device, or the list is not loaded yet). Re-ranked when the list changes. */
export function bestVoice(lang: SpeechLang): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  // Re-ranked when the list changes — its length alone can stay the same (a list replaced once loaded).
  const key = voices.length ? `${voices.length}|${voices[0].voiceURI}|${voices[voices.length - 1].voiceURI}` : "0";
  if (key !== ranked.key) ranked = { key, best: {} };
  const known = ranked.best[lang];
  if (known !== undefined) return known;
  const best = rankVoices(voices, lang)[0] ?? null;
  ranked.best[lang] = best;
  return best;
}

const ARABIC_CHAR = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const LATIN_CHAR = /[A-Za-zÀ-ɏ]/;
const LATIN_LETTERS = /[A-Za-zÀ-ɏ]/g;

export interface ScriptRun {
  text: string;
  arabic: boolean;
}

/**
 * A reply in Arabic with French medical terms (or the reverse) as runs of one
 * script each, so each is read by a voice of its language. Spaces, digits and
 * punctuation stay with the run they follow; a Latin run of fewer than three
 * letters (a unit, an "x") stays inside the Arabic around it.
 */
export function splitByScript(text: string): ScriptRun[] {
  const raw: ScriptRun[] = [];
  let lead = "";
  for (const ch of text) {
    const arabic = ARABIC_CHAR.test(ch);
    const last = raw[raw.length - 1];
    if (!arabic && !LATIN_CHAR.test(ch)) {
      if (last) last.text += ch;
      else lead += ch;
      continue;
    }
    if (last && last.arabic === arabic) {
      last.text += ch;
    } else {
      raw.push({ text: lead + ch, arabic });
      lead = "";
    }
  }
  if (raw.length === 0) return text.trim() ? [{ text, arabic: false }] : [];
  const runs: ScriptRun[] = [];
  for (const run of raw) {
    const prev = runs[runs.length - 1];
    const shortLatin = !run.arabic && (run.text.match(LATIN_LETTERS) ?? []).length < 3;
    if (prev && (prev.arabic === run.arabic || (shortLatin && prev.arabic))) {
      prev.text += run.text;
    } else {
      runs.push({ ...run });
    }
  }
  const first = runs[0];
  if (runs.length > 1 && !first.arabic && (first.text.match(LATIN_LETTERS) ?? []).length < 3) {
    runs[1] = { text: first.text + runs[1].text, arabic: runs[1].arabic };
    runs.shift();
  }
  return runs;
}
