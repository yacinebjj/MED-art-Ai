import type { TableauSpeechLang } from "@/lib/ai/tableau/types";
import { BACKUP_PACE, type BackupLang } from "@/lib/voice/backup/pico";
import { allowSound, playSound, releaseSound, type PlayEvents, type Playing, type StopReason } from "@/lib/voice/backup/player";
import { BackupVoice, backupPossible } from "@/lib/voice/backup/voice";
import { cancelSpeech as cancelSharedSpeech, preferPlaybackAudio, unlockSpeech } from "@/lib/voice/speech-engine";
import { closeMicForSpeech } from "@/lib/voice/mic";
import { voiceScore } from "@/lib/voice/voices";

/**
 * The teacher's voice: the most natural one this device has for the language
 * being read, at a teacher's pace. MedArt has no speech service on its
 * server; what sounds human here are the browser's own neural voices (Edge's
 * « Natural », Chrome's « Google », Apple's « Premium », « Enhanced » and
 * Siri voices, Android's « network » ones), so they are ranked closely, and a
 * flat one is only used when nothing else is installed.
 *
 *  - Never reads French with an English voice, or the reverse.
 *  - A device's voice can stay mute: none for the language, listed but not
 *    installed, stuck after the screen was locked, silenced by an iPad's silent
 *    mode (which no browser reports)… Then the backup voice reads: a real sound
 *    file, made on the device (lib/voice/backup), in French and in English.
 *    It takes over by itself when the failure can be seen, and in one tap
 *    (« Pas de son ? ») when it cannot.
 *  - The lesson only goes on with its captions alone when nobody can read, and
 *    the board then says so, with what to do (runner.ts).
 */

export function hasTTS(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

export function cancelSpeech(): void {
  if (hasTTS()) cancelSharedSpeech();
}

/** Who reads: the device's own voice, or the backup one. */
export type Reader = "device" | "backup";

export type VoiceProblem =
  /** The browser wants a tap before any sound. */
  | "blocked"
  /** Nobody can read this language here. */
  | "none"
  /** The backup voice could not be fetched. */
  | "failed"
  /** The backup voice is on its way. */
  | "loading";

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

/** Seconds a voice is given to start: a tablet waking its engine up, or a connection, may need that long. */
const START_PATIENCE = 4;
/** The backup voice is fetched once the device's has kept silent this long: it is there when its turn comes. */
const START_LATE = 1.2;
/** The most any voice says in a second: a sentence over sooner was never heard. */
const FASTEST = 45;
/** Seconds a sentence waits for the backup voice: its first fetch, then a file that is slow to start. */
const FETCH_PATIENCE = 6;
const PLAY_PATIENCE = 5;
/** The student asked for the backup voice on this device (« Pas de son ? »). */
const CHOICE_KEY = "medart:tableau-voice";

/** Languages the device's own voice stayed mute in, this visit: the next lessons do not wait for it again. */
const mute = new Set<TableauSpeechLang>();

/** One sentence being read by the backup voice. */
export interface Reading {
  /** How much of it was heard, 0 to 1. */
  heard(): number;
  /** Its length once it is known, else 0. */
  readonly seconds: number;
  stop(): void;
}

function savedChoice(): boolean {
  try {
    return window.localStorage.getItem(CHOICE_KEY) === "backup";
  } catch {
    return false;
  }
}

export class Voice {
  enabled: boolean;
  private lesson: TableauSpeechLang;
  /** The lesson has said its language. */
  private told = false;
  /** An answer read in another language than the lesson's (a question asked in Arabic or darja, in English…); null: the lesson's. */
  private answer: TableauSpeechLang | null = null;
  private picked: Partial<Record<TableauSpeechLang, SpeechSynthesisVoice | null>> = {};
  private readonly dropped = new Set<string>();
  private readonly timed = new Map<string, number>();
  private readonly backup = new BackupVoice();
  /** The student asked for the backup voice. */
  private chosen = savedChoice();
  /** The browser refused to start a sound outside a tap: nothing is tried again before one. */
  private blocked = false;
  /** Until the next tap: languages the device's voice was refused or cut in, and the backup voice out of reach. */
  private readonly out = new Set<TableauSpeechLang>();
  private backupOut = false;
  /** A sentence has waited for the backup voice once: the captions go on until it is there. */
  private awaited = false;
  /** Since the device's voice last said a sentence to its end: how many it could not say, and never ended. */
  private misses = 0;
  private unended = 0;
  private closed = false;
  private readonly onChange = () => {
    this.picked = {};
    this.foresee();
  };

  constructor(
    lang: TableauSpeechLang,
    enabled: boolean,
    /** A problem the student must know of; null: somebody reads. */
    private readonly report: (problem: VoiceProblem | null, lang: TableauSpeechLang) => void
  ) {
    this.lesson = lang;
    this.enabled = enabled;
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
    this.told = true;
    this.foresee();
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

  // ───────────── who reads ─────────────

  /** The device can read `lang`, as far as its list says (an empty list says nothing: some browsers read without ever giving one). */
  private deviceReads(lang: TableauSpeechLang): boolean {
    return hasTTS() && !mute.has(lang) && !this.out.has(lang) && (this.best(lang) !== null || !this.all().length);
  }

  /** The backup voice can read `lang`. */
  backs(lang: TableauSpeechLang): lang is BackupLang {
    return lang !== "ar" && !this.backupOut && backupPossible();
  }

  /** Who reads `lang` now, or null: captions alone. */
  reader(lang: TableauSpeechLang = this.lang): Reader | null {
    const backs = this.backs(lang);
    if (backs && this.chosen) return "backup";
    if (this.deviceReads(lang)) return "device";
    return backs ? "backup" : null;
  }

  /** The voice the student can ask for instead of the one reading (null: there is no other). */
  other(): Reader | null {
    const reader = this.enabled ? this.reader() : null;
    if (reader === "device") return "backup";
    return reader === "backup" && this.best(this.lang) ? "device" : null;
  }

  /** The student asks for the other voice, in a tap (after unlock()). False when it cannot read this language. */
  change(to: Reader): boolean {
    if (to === "backup" ? !this.backs(this.lang) : !hasTTS()) return false;
    this.chosen = to === "backup";
    if (!this.chosen) mute.clear();
    this.retry();
    try {
      if (this.chosen) window.localStorage.setItem(CHOICE_KEY, "backup");
      else window.localStorage.removeItem(CHOICE_KEY);
    } catch {
      // Storage blocked: the choice lasts for this lesson.
    }
    return true;
  }

  /** The backup voice was chosen, not only needed. */
  get prefersBackup(): boolean {
    return this.chosen;
  }

  /**
   * Inside a tap, before anything is awaited: what is read later (an answer on
   * its way, the backup voice taking over) may then start without another one.
   * `silent`: the device's voice is not about to speak in this tap.
   */
  unlock(silent = false): void {
    this.blocked = false;
    this.backupOut = false;
    this.out.clear();
    const reader = this.enabled ? this.reader() : null;
    allowSound(reader === "backup");
    if (silent && reader === "device") unlockSpeech();
  }

  /** « Réessayer » (after unlock()): every voice gets its chance again. */
  retry(): void {
    this.misses = 0;
    this.unended = 0;
    this.awaited = false;
    this.dropped.clear();
    this.picked = {};
    // Mute, but nobody else can read this language.
    if (!this.backs(this.lang)) mute.delete(this.lang);
  }

  /** The backup voice will read this lesson: fetched now, it is there when the lesson starts. */
  private foresee(): void {
    if (this.told && this.enabled && this.reader() === "backup") this.warm();
  }

  // ───────────── the device's own voice ─────────────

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
    if (!next) {
      this.dropped.delete(voice.voiceURI);
      this.picked = {};
    }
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

  /** The device's voice has kept silent for `waited` seconds: too long? The backup one is fetched meanwhile. */
  late(lang: TableauSpeechLang, waited: number): boolean {
    if (waited > START_LATE) this.warm(lang);
    return waited > START_PATIENCE;
  }

  /** `text` ended `seconds` after it was handed over: too soon for anyone to have said it. */
  unheard(text: string, seconds: number): boolean {
    return text.length >= 12 && seconds < text.length / FASTEST;
  }

  /** The device's voice has started. */
  works(): void {
    if (!this.chosen) this.report(null, this.lang);
  }

  /** It said a sentence to its end. */
  finished(): void {
    this.misses = 0;
    this.unended = 0;
  }

  /** It began a sentence whose end never came. Twice in a row: it is stuck, and the backup voice goes on. */
  stuck(lang: TableauSpeechLang): void {
    this.unended += 1;
    if (this.unended > 1 && this.backs(lang)) mute.add(lang);
  }

  /**
   * The device's voice could not say a sentence. True: it can be said again at
   * once (reader() tells by whom); false: the captions go on alone.
   */
  fails(voice: SpeechSynthesisVoice | null, lang: TableauSpeechLang, error: string): boolean {
    this.misses += 1;
    const cut = error === "interrupted" || error === "canceled";
    const refused = error === "not-allowed";
    // Cut by something else on the page: the same voice, once more.
    if (cut && this.misses === 1) return true;
    // A streamed voice without its connection: one installed on the device comes before the backup.
    if (!refused && voice && !voice.localService && this.misses < 3 && this.drop(voice, lang)) return true;
    if (this.backs(lang)) {
      if (refused || cut) this.out.add(lang);
      else mute.add(lang);
      return true;
    }
    if (refused) {
      this.blocked = true;
      this.report("blocked", lang);
      return false;
    }
    if (this.misses < 3 && this.drop(voice, lang)) return true;
    this.out.add(lang);
    // A few words in another language than the lesson's: they are only shown.
    if (lang !== this.lang) return true;
    this.nobody();
    return false;
  }

  private nobody(): void {
    this.report(this.backupOut && this.lang !== "ar" ? "failed" : "none", this.lang);
  }

  // ───────────── the backup voice ─────────────

  /** Fetches the backup voice ahead of need. */
  warm(lang: TableauSpeechLang = this.lang): void {
    if (!this.backs(lang)) return;
    void this.backup.warm(lang).then((there) => {
      // The captions were going on until it came: the board says it will not.
      if (there || this.closed || !this.awaited || this.backupOut) return;
      this.backupOut = true;
      if (this.reader(lang) !== "device") this.report("failed", lang);
    });
  }

  /** Makes a sentence ahead, so that it follows the one being said without a gap. */
  prepare(text: string, lang: TableauSpeechLang, speed: number): void {
    if (this.reader(lang) === "backup" && this.backs(lang)) this.backup.clip(text, lang, speed).catch(() => undefined);
  }

  /** The backup voice says `text`; its events come later, never before this returns. */
  read(text: string, lang: BackupLang, speed: number, events: PlayEvents): Reading {
    let playing: Playing | null = null;
    let seconds = 0;
    let over = false;
    const last = (tell: () => void) => () => {
      if (over) return;
      over = true;
      tell();
    };
    // Neither an iPhone's earpiece nor its silent mode (lib/voice/mic.ts, speech-engine.ts).
    closeMicForSpeech();
    preferPlaybackAudio();
    if (!this.backup.ready(lang)) this.report("loading", lang);
    this.backup.clip(text, lang, speed).then(
      (clip) => {
        if (over) return;
        seconds = clip.seconds;
        playing = playSound(clip.url, {
          started: () => {
            if (over) return;
            this.report(null, lang);
            events.started();
          },
          ended: last(events.ended),
          stopped: (reason) => last(() => events.stopped(reason))(),
        });
      },
      last(() => events.stopped("failed"))
    );
    return {
      heard: () => (playing && seconds > 0 ? Math.min(1, playing.at / seconds) : 0),
      get seconds() {
        return seconds;
      },
      stop: () => {
        over = true;
        playing?.stop();
      },
    };
  }

  /** The backup voice could not say a sentence. True: it can be said again at once; false: the captions go on alone. */
  backupFails(lang: TableauSpeechLang, reason: StopReason): boolean {
    if (reason === "blocked") {
      this.blocked = true;
      this.report("blocked", lang);
      return false;
    }
    this.backupOut = true;
    const device = this.reader(lang) === "device";
    if (lang !== this.lang) return true;
    // The student heard nothing from the device's voice: it reads again, but they are told.
    if (!device || this.chosen) this.report("failed", lang);
    return device;
  }

  /** Seconds a sentence may wait for it. 0: it is still on its way, and the captions go on without it. */
  patience(lang: BackupLang): number {
    if (this.backup.ready(lang)) return PLAY_PATIENCE;
    return this.awaited ? 0 : FETCH_PATIENCE;
  }

  /**
   * A sentence waited in vain. True: the voice is still being fetched, and will
   * join the lesson as soon as it is there; false: it is there and does not
   * start, so the browser wants a tap.
   */
  waits(lang: BackupLang): boolean {
    this.awaited = true;
    return !this.backup.ready(lang) || this.backupFails(lang, "blocked");
  }

  // ───────────── its pace ─────────────

  /** A teacher's pace, calmer than a reading. */
  rate(lang: TableauSpeechLang): number {
    if (this.reader(lang) === "backup") return 1;
    const human = isHuman(this.best(lang));
    return lang === "ar" ? (human ? 0.93 : 0.9) : human ? 0.97 : 0.93;
  }

  /** Characters this voice reads in a second at rate 1: measured on what it has already said. */
  pace(lang: TableauSpeechLang): number {
    if (lang !== "ar" && this.reader(lang) === "backup") return BACKUP_PACE[lang];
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

  /** Somebody can read; otherwise the board says why. */
  usable(): boolean {
    if (!this.enabled || this.blocked) return false;
    if (this.reader()) return true;
    this.nobody();
    return false;
  }

  destroy(): void {
    this.closed = true;
    this.backup.destroy();
    releaseSound();
    if (!hasTTS()) return;
    const synth = window.speechSynthesis as SpeechSynthesis & Partial<EventTarget>;
    if (typeof synth.removeEventListener === "function") synth.removeEventListener("voiceschanged", this.onChange);
  }
}
