import type { TableauSpeechLang } from "@/lib/ai/tableau/types";
import { cancelSpeech as cancelSharedSpeech } from "@/lib/voice/speech-engine";
import { voiceScore } from "@/lib/voice/voices";

/**
 * The teacher's voice: the most natural one this device has for the language
 * being read, at a teacher's pace. MedArt has no speech service on its
 * server; what sounds human here are the browser's own neural voices (Edge's
 * « Natural », Chrome's « Google », Apple's « Premium », « Enhanced » and
 * Siri voices, Android's « network » ones), so they are ranked closely, and a
 * flat one is only used when nothing else is installed.
 *
 *  - Never reads French with an English voice, or the reverse: without a
 *    voice for the language, the lesson goes on with its captions.
 *  - A streamed voice that fails or never starts (a poor connection) is
 *    dropped, and the next best one takes the sentence again.
 */

export function hasTTS(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

export function cancelSpeech(): void {
  if (hasTTS()) cancelSharedSpeech();
}

export type VoiceProblem = "not-allowed" | "no-voice" | "no-start" | string;

/** What a voice's name says of how it was made, from recorded-studio quality down to a 1990s synthesiser. First match counts. */
const MADE: readonly [RegExp, number][] = [
  [/espeak|mbrola|\bpico\b|super-?compact/i, -14],
  [/multilingual/i, 24],
  [/online|\(natural\)|neural|wavenet|studio|journey|chirp/i, 21],
  [/premium/i, 19],
  [/enhanced|\bplus\b/i, 15],
  [/siri/i, 13],
  [/google/i, 12],
  [/network/i, 11],
  [/compact/i, -2],
];

/** Voices with a warm, steady reading of long explanations, best first. */
const TEACHERS: Record<TableauSpeechLang, readonly RegExp[]> = {
  fr: [/vivienne/i, /denise/i, /r[eé]my/i, /audrey/i, /aur[eé]lie/i, /henri/i, /marie/i, /thomas/i, /am[eé]lie/i],
  en: [/\bava\b/i, /andrew/i, /emma/i, /brian/i, /\bzoe\b/i, /\baria\b/i, /jenny/i, /\bguy\b/i, /samantha/i, /evan/i, /daniel/i, /serena/i],
  ar: [/amina/i, /isma[eë]l/i, /laila|layla/i, /majed|maged/i, /zariyah/i, /hamed/i, /salma/i, /shakir/i, /tarik/i],
};
/** Children's voices: charming, never for a medical lesson. */
const CHILD = /\b(?:eloise|éloïse|ana|maisie|jacques.*kid|kids?|child)\b/i;

/** How well a voice of the device would teach in `lang`. */
export function teacherScore(voice: SpeechSynthesisVoice, lang: TableauSpeechLang): number {
  const id = `${voice.name} ${voice.voiceURI}`;
  const made = MADE.find(([name]) => name.test(id));
  const rank = TEACHERS[lang].findIndex((name) => name.test(voice.name));
  return (made ? made[1] : 0) + (rank >= 0 ? 4 - rank * 0.3 : 0) + (CHILD.test(voice.name) ? -9 : 0) + voiceScore(voice, lang) * 0.8;
}

/** A neural or studio-made voice: read at its own pace and pitch. */
function isHuman(voice: SpeechSynthesisVoice | null): boolean {
  if (!voice) return false;
  const made = MADE.find(([name]) => name.test(`${voice.name} ${voice.voiceURI}`));
  return Boolean(made && made[1] >= 11);
}

const TAG: Record<TableauSpeechLang, string> = { fr: "fr-FR", en: "en-US", ar: "ar-SA" };
/** Characters read in a second at rate 1, until the voice itself has been timed. */
const CHARS_PER_SECOND: Record<TableauSpeechLang, number> = { fr: 15, en: 15.5, ar: 12.5 };

export class Voice {
  enabled: boolean;
  /** Told once a lesson: a missing voice is not announced at every sentence. */
  private warned = false;
  private lesson: TableauSpeechLang;
  /** An answer read in another language than the lesson's (a question asked in Arabic or darja, in English…); null: the lesson's. */
  private answer: TableauSpeechLang | null = null;
  private picked: Partial<Record<TableauSpeechLang, SpeechSynthesisVoice | null>> = {};
  private readonly dropped = new Set<string>();
  private readonly timed = new Map<string, number>();
  private readonly onChange = () => {
    this.picked = {};
  };

  constructor(
    lang: TableauSpeechLang,
    enabled: boolean,
    private readonly report: (problem: VoiceProblem, lang: TableauSpeechLang) => void
  ) {
    this.lesson = lang;
    this.enabled = hasTTS() && enabled;
    if (!hasTTS()) return;
    // Asked for now: Chrome loads its list after the page, and has it when the lesson starts.
    this.all();
    const synth = window.speechSynthesis as SpeechSynthesis & Partial<EventTarget>;
    if (typeof synth.addEventListener === "function") synth.addEventListener("voiceschanged", this.onChange);
  }

  /** The language being read. */
  get lang(): TableauSpeechLang {
    return this.answer ?? this.lesson;
  }

  /** The language the lesson is taught in (its header has arrived). */
  setLesson(lang: TableauSpeechLang): void {
    this.lesson = lang;
  }

  /** Reads what follows in `lang` (an answer to a question asked in another language), or in the lesson's again with null. */
  speakIn(lang: TableauSpeechLang | null | undefined): void {
    this.answer = lang && lang !== this.lesson ? lang : null;
  }

  private all(): SpeechSynthesisVoice[] {
    try {
      return hasTTS() ? window.speechSynthesis.getVoices() : [];
    } catch {
      return [];
    }
  }

  /** The best voice for `lang`, or null. */
  best(lang: TableauSpeechLang): SpeechSynthesisVoice | null {
    const known = this.picked[lang];
    if (known !== undefined) return known;
    const all = this.all();
    if (!all.length) return null;
    const [first] = all
      .filter((v) => v.lang.toLowerCase().startsWith(lang) && !this.dropped.has(v.voiceURI))
      .map((v) => ({ v, s: teacherScore(v, lang) }))
      .sort((a, b) => b.s - a.s);
    const voice = first ? first.v : null;
    this.picked[lang] = voice;
    return voice;
  }

  /** `voice` failed: another one for the same language, or null when it was the last. */
  drop(voice: SpeechSynthesisVoice | null, lang: TableauSpeechLang): SpeechSynthesisVoice | null {
    if (!voice) return null;
    this.dropped.add(voice.voiceURI);
    this.picked = {};
    const next = this.best(lang);
    if (!next) this.dropped.delete(voice.voiceURI);
    return next;
  }

  /** An utterance ready to speak. `weight`: how this sentence is said (1: plainly; under 1: slower, to be remembered). */
  utterance(text: string, lang: TableauSpeechLang, weight: number, speed: number): { u: SpeechSynthesisUtterance; voice: SpeechSynthesisVoice | null } {
    const voice = this.best(lang);
    const u = new SpeechSynthesisUtterance(text);
    u.lang = voice ? voice.lang : TAG[lang];
    if (voice) u.voice = voice;
    const human = isHuman(voice);
    // A plain synthesiser is easier to follow a little slower and lower, its questions raised as a person's are.
    u.pitch = human ? 1 : /[?؟]\s*$/.test(text) ? 1.03 : 0.96;
    u.rate = Math.min(1.8, this.rate(lang) * weight * Math.min(1.6, Math.max(1, speed)));
    return { u, voice };
  }

  /** A teacher's pace, calmer than a reading. */
  rate(lang: TableauSpeechLang): number {
    const human = isHuman(this.best(lang));
    return lang === "ar" ? (human ? 0.93 : 0.9) : human ? 0.97 : 0.93;
  }

  /** Characters this voice reads in a second at rate 1: measured on what it has already said. */
  pace(lang: TableauSpeechLang): number {
    const voice = this.best(lang);
    return (voice && this.timed.get(voice.voiceURI)) || CHARS_PER_SECOND[lang];
  }

  /** `chars` took `seconds` at `rate`. */
  time(voice: SpeechSynthesisVoice | null, lang: TableauSpeechLang, chars: number, seconds: number, rate: number): void {
    if (!voice || chars < 25 || seconds < 0.8) return;
    const measured = chars / seconds / rate;
    if (measured < 6 || measured > 30) return;
    const before = this.timed.get(voice.voiceURI) ?? CHARS_PER_SECOND[lang];
    this.timed.set(voice.voiceURI, before * 0.55 + measured * 0.45);
  }

  usable(): boolean {
    if (!this.enabled || !hasTTS()) return false;
    if (this.best(this.lang) || !this.all().length) return true;
    // An answer in a language this device has no voice for is written, not read; the lesson keeps its voice.
    if (!this.answer) this.problem("no-voice");
    return false;
  }

  problem(err: VoiceProblem): void {
    if (this.warned) return;
    this.warned = true;
    this.report(err, this.lang);
  }

  destroy(): void {
    if (!hasTTS()) return;
    const synth = window.speechSynthesis as SpeechSynthesis & Partial<EventTarget>;
    if (typeof synth.removeEventListener === "function") synth.removeEventListener("voiceschanged", this.onChange);
  }
}
