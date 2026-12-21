/**
 * The languages a dictated message is heard in — the `detected_lang` of
 * /api/assistant/transcribe — and how a message the student is about to send
 * inherits it. Shared by the browser (both Copilot composers) and the server
 * (the Copilot routes' spoken-language lock, lib/ai/copilot-brain.ts).
 */
export const SPOKEN_LANGUAGES = ["dz", "ar", "fr", "en"] as const;

/** dz: Algerian Darja · ar: Modern Standard Arabic · fr: French · en: English. */
export type SpokenLanguage = (typeof SPOKEN_LANGUAGES)[number];

export function isSpokenLanguage(value: unknown): value is SpokenLanguage {
  return typeof value === "string" && (SPOKEN_LANGUAGES as readonly string[]).includes(value);
}

/** One dictated clip as it landed in the composer. */
export interface SpokenClip {
  text: string;
  language: SpokenLanguage;
}

/**
 * The language to lock the reply to: that of the clips still present in the
 * message, when they agree and make up at least half of it. Null when the
 * student rewrote or deleted the dictation, typed most of the message, or
 * dictated in two languages — the Copilot's own language mirror decides then.
 */
export function spokenLanguageFor(message: string, clips: readonly SpokenClip[]): SpokenLanguage | null {
  const kept = clips.filter((clip) => clip.text && message.includes(clip.text));
  if (kept.length === 0) return null;
  const language = kept[0].language;
  if (kept.some((clip) => clip.language !== language)) return null;
  const spokenChars = kept.reduce((total, clip) => total + clip.text.length, 0);
  return spokenChars * 2 >= message.trim().length ? language : null;
}
