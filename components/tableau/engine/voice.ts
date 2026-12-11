import type { TableauLanguage, TableauSpeechLang } from "@/lib/ai/tableau/types";

/**
 * Voice (prototype lines 591–616): browser speech synthesis with the best
 * voice for the lesson language. Never reads French with an English voice,
 * or the reverse: without a matching voice the lesson runs on captions only.
 */

export function hasTTS(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

export function cancelSpeech(): void {
  if (!hasTTS()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Some engines throw while tearing down; nothing to recover.
  }
}

const LANG_RE: Record<TableauSpeechLang, RegExp> = { fr: /^fr/i, en: /^en/i, ar: /^ar/i };
const REGION_RE: Record<TableauSpeechLang, RegExp> = { fr: /fr[-_]FR/i, en: /en[-_](US|GB)/i, ar: /ar[-_](DZ|MA|TN|SA|EG|AE)/i };
const NAMED_RE: Record<TableauSpeechLang, RegExp> = {
  ar: /maged|majed|tarik|hoda|naayf|zariyah|hamed|salma|laila/i,
  fr: /denise|vivienne|henri|remy|eloise|am[eé]lie|thomas|hortense|julie|paul|audrey|aur[eé]lie/i,
  en: /aria|jenny|guy|libby|ryan|sonia|samantha|daniel|karen|moira|serena|alex/i,
};

export type VoiceProblem = "not-allowed" | "no-voice" | "no-start" | string;

export class Voice {
  enabled: boolean;
  v: SpeechSynthesisVoice | null = null;
  readonly rate = 1.03;
  warned = false;
  /** An answer read in another language than the lesson's (a question asked in Arabic or darja, in English…); null: the lesson's. */
  private answerLang: TableauSpeechLang | null = null;
  private readonly onChange = () => this.pick();

  constructor(
    readonly lang: TableauLanguage,
    enabled: boolean,
    private readonly report: (problem: VoiceProblem) => void
  ) {
    this.enabled = hasTTS() && enabled;
    if (!hasTTS()) return;
    this.pick();
    const synth = window.speechSynthesis as SpeechSynthesis & Partial<EventTarget>;
    if (typeof synth.addEventListener === "function") synth.addEventListener("voiceschanged", this.onChange);
  }

  /** The BCP 47 tag of the utterances when no voice could be picked yet. */
  get fallbackTag(): string {
    const lang = this.answerLang ?? this.lang;
    return lang === "en" ? "en-US" : lang === "ar" ? "ar-SA" : "fr-FR";
  }

  pick(): void {
    if (!hasTTS()) return;
    let all: SpeechSynthesisVoice[] = [];
    try {
      all = window.speechSynthesis.getVoices();
    } catch {
      all = [];
    }
    const lang = this.answerLang ?? this.lang;
    const vs = all.filter((v) => LANG_RE[lang].test(v.lang));
    const sc = (v: SpeechSynthesisVoice) =>
      (REGION_RE[lang].test(v.lang) ? 4 : 0) + (/natural|neural|online/i.test(v.name) ? 6 : 0) + (/google/i.test(v.name) ? 3 : 0) + (NAMED_RE[lang].test(v.name) ? 1 : 0);
    vs.sort((a, b) => sc(b) - sc(a));
    this.v = vs[0] || null;
  }

  /** Reads the next utterances in `lang` (an answer to a question asked in another language), or in the lesson's again with null. */
  speakIn(lang: TableauSpeechLang | null | undefined): void {
    const next = lang && lang !== this.lang ? lang : null;
    if (next === this.answerLang) return;
    this.answerLang = next;
    this.pick();
  }

  usable(): boolean {
    if (!this.enabled || !hasTTS()) return false;
    let count = 0;
    try {
      count = window.speechSynthesis.getVoices().length;
    } catch {
      count = 0;
    }
    if (!this.v && count) {
      // No voice for this answer\'s language on this device: it is written, not read; the lesson keeps its voice.
      if (this.answerLang) return false;
      this.problem("no-voice");
      return false;
    }
    return true;
  }

  problem(err: VoiceProblem): void {
    if (this.warned) return;
    this.warned = true;
    this.report(err);
  }

  destroy(): void {
    if (!hasTTS()) return;
    const synth = window.speechSynthesis as SpeechSynthesis & Partial<EventTarget>;
    if (typeof synth.removeEventListener === "function") synth.removeEventListener("voiceschanged", this.onChange);
  }
}

/** Speakable replacements for board-style words (« ≈ » → « environ »…). */
const SAY: Record<TableauLanguage, [RegExp, string][]> = {
  fr: [
    [/₂/g, "2"],
    [/₃/g, "3"],
    [/[⁺⁻]/g, ""],
    [/^≈$/, "environ"],
    [/^×$/, "fois"],
    [/^→$/, ","],
    [/^=$/, "égale"],
    [/–/g, " à "],
  ],
  en: [
    [/₂/g, "2"],
    [/₃/g, "3"],
    [/[⁺⁻]/g, ""],
    [/^≈$/, "about"],
    [/^×$/, "times"],
    [/^→$/, ","],
    [/^=$/, "equals"],
    [/–/g, " to "],
  ],
};

export function sayWord(word: string, lang: TableauLanguage): string {
  return SAY[lang].reduce((s, [re, r]) => s.replace(re, r), word);
}
