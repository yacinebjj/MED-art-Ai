import { ABORT, type Ctx } from "./clock";
import { cancelSpeech, type Voice } from "./voice";
import { spokenWords, type SpokenWord } from "@/lib/ai/tableau/speech";
import { speakUtterance } from "@/lib/voice/speech-engine";
import type { TableauSpeechLang } from "@/lib/ai/tableau/types";

/**
 * Narration: the voice and its captions, word by word.
 *
 * What is said is cut as a teacher breathes: a sentence at a time, a long one
 * at its semicolon, its colon or a comma, never in the middle of a group of
 * words; a short silence after each, a longer one after a question. A
 * sentence to be remembered is said more slowly.
 *
 * The captions follow the voice's own word events; without them (streamed
 * voices send none) they follow the time it takes to say each word, measured
 * on what this voice has already read. Without any voice they go on alone, at
 * the same pace.
 */

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
}

const RTL = /[\u0600-\u06FF]/;

/** The caption line above the voice pill. */
export class Caption {
  constructor(
    readonly node: HTMLElement,
    private readonly baseClass: string,
    private readonly questionClass: string,
    /** Class of the « Toi » / « MedArt » speaker label. */
    readonly whoClass: string
  ) {}

  set(html: string, question = false): void {
    this.node.className = question ? `${this.baseClass} ${this.questionClass}` : this.baseClass;
    this.node.dir = "auto";
    this.node.innerHTML = `<span>${html}</span>`;
  }
}

export interface NarrHost {
  voice: Voice;
  caption: Caption;
  /** Clock speed multiplier (tests). */
  speed: number;
  /** Class of a caption word, and of a word already spoken. */
  wordClass: string;
  onClass: string;
  /** Waveform kick on each spoken word. */
  kick(): void;
  /** Each caption word as it is reached, in order (the laser pointer listens). */
  onWord?(words: readonly string[], i: number): void;
  current: Narr | null;
}

const ENDS = /[.!?…؟][»)\]"”’]*$/;
/** « Dr. », « cf. »: a point that ends no sentence. */
const SHORT = /^[(«"“]*(?:dr|pr|mr|mrs|ms|st|cf|ex|env|vs|fig|approx|e\.g|i\.e|p)\.$/i;
/** Longer than this, some streamed voices stop in the middle. */
const MOST = 190;
/** Where a long sentence may breathe: before these words. */
const LINKS = /^(?:et|ou|mais|donc|car|puis|alors|avec|sans|pour|parce|quand|lorsque|tandis|ce|qui|que|dont|où|and|or|but|so|because|then|with|without|while|when|which|that|where|و|ثم|لأن|لكن|حيث|مع|بينما|إذا|التي|الذي)$/i;
/** A sentence to be remembered is said more slowly. */
const WEIGHTY = /\b(?:retiens|retenez|à retenir|attention|jamais|toujours|le piège|la règle|urgence|remember|never|always|the trap|key point|the rule|emergency|warning)\b|(?:تذك[ّ]?ر|احذر|انتبه|دائم|أبد|القاعدة)/i;

/** One utterance: words `from`…`to`, in one language. */
export interface Breath {
  from: number;
  to: number;
  text: string;
  /** Where each word starts in `text`. */
  at: number[];
  lang: TableauSpeechLang;
  /** Silence after it, in seconds. */
  rest: number;
  weight: number;
}

function restAfter(word: string): number {
  if (/[?؟][»)\]"”’]*$/.test(word)) return 0.42;
  if (/…$/.test(word)) return 0.36;
  if (/[.!][»)\]"”’]*$/.test(word)) return 0.26;
  if (/[:;؛]$/.test(word)) return 0.16;
  return /[,،]$/.test(word) ? 0.07 : 0;
}

/** Cuts words `from`…`to` in two where the voice may breathe, as near the middle as possible, until each part is short enough. */
function split(words: readonly SpokenWord[], from: number, to: number, out: [number, number][]): void {
  let total = 0;
  for (let i = from; i <= to; i++) total += words[i].say.length + 1;
  if (total <= MOST || to - from < 5) {
    out.push([from, to]);
    return;
  }
  let best = -1;
  let least = Infinity;
  let run = 0;
  for (let i = from; i < to; i++) {
    run += words[i].say.length + 1;
    const off = Math.abs(run / total - 0.5);
    if (off > 0.36) continue;
    const { text } = words[i];
    const cost = (/[;:؛—–]$/.test(text) ? 0 : /[,،)]$/.test(text) ? 0.1 : LINKS.test(words[i + 1].text) ? 0.32 : 1) + off;
    if (cost < least) {
      least = cost;
      best = i;
    }
  }
  if (best < 0) {
    out.push([from, to]);
    return;
  }
  split(words, from, best, out);
  split(words, best + 1, to, out);
}

/** How a text is said, breath after breath. */
export function breaths(words: readonly SpokenWord[]): Breath[] {
  const spans: [number, number][] = [];
  let from = 0;
  words.forEach((word, i) => {
    const last = i === words.length - 1;
    if (!last && (!ENDS.test(word.text) || SHORT.test(word.text))) return;
    split(words, from, i, spans);
    from = i + 1;
  });
  const out: Breath[] = [];
  for (const [a, b] of spans) {
    const sentence = words.slice(a, b + 1).map((w) => w.text).join(" ");
    const weight = WEIGHTY.test(sentence) ? 0.94 : 1;
    // An Arabic sentence with its French terms: each part by a voice of its language.
    let start = a;
    while (start <= b) {
      const { lang } = words[start];
      let end = start;
      while (end < b && words[end + 1].lang === lang) end++;
      const at: number[] = [];
      let text = "";
      for (let k = start; k <= end; k++) {
        at.push(text.length);
        const { say } = words[k];
        text += say ? `${say} ` : "";
      }
      if (text.trim()) out.push({ from: start, to: end, text: text.trimEnd(), at, lang, rest: restAfter(words[end].text), weight });
      else if (out.length) out[out.length - 1].to = end;
      start = end + 1;
    }
  }
  return out;
}

/** Seconds a text takes to say with this voice. */
export function secondsOf(voice: Voice, text: string): number {
  const all = breaths(spokenWords(text, voice.lang));
  return all.reduce((sum, b) => sum + b.text.length / (voice.pace(b.lang) * voice.rate(b.lang) * b.weight) + b.rest, 0);
}

function chunkWords(words: string[]): number[][] {
  const N = window.innerWidth < 640 ? 62 : 104;
  const out: number[][] = [];
  let cur: number[] = [];
  let len = 0;
  words.forEach((w, i) => {
    if (cur.length && len + w.length + 1 > N) {
      out.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(i);
    len += w.length + 1;
    if (/[.!?:;…؟؛]$/.test(w) && len > N * 0.5) {
      out.push(cur);
      cur = [];
      len = 0;
    }
  });
  if (cur.length) out.push(cur);
  return out;
}

export class Narr {
  readonly words: string[];
  private readonly chunks: number[][];
  private readonly parts: Breath[];
  /** The word being said, and how far into it. */
  private pos = 0;
  done = false;
  held = false;
  /** The voice reads (false: captions alone). */
  private voiced = false;
  private utt: SpeechSynthesisUtterance | null = null;
  private part = -1;
  /** Seconds since the utterance was handed over, since it started, and left of the silence before the next one. */
  private waited = 0;
  private spoken = 0;
  private rest = -1;
  private started = false;
  /** This voice tells where it is: the captions follow it. */
  private events = false;
  /** Seconds the last utterances took to start: part of the silence between two sentences. */
  private latency = 0;
  private shownChunk = -1;
  private shownWord = -1;
  private said = -1;
  private spans: HTMLElement[] = [];
  readonly promise: Promise<void>;
  private resolve!: () => void;

  constructor(
    readonly ctx: Ctx,
    text: string,
    private readonly host: NarrHost
  ) {
    const spoken = spokenWords(text, host.voice.lang);
    this.words = spoken.map((w) => w.text);
    this.parts = breaths(spoken);
    this.chunks = chunkWords(this.words);
    this.promise = new Promise<void>((r) => (this.resolve = r));
  }

  /** The voice is saying something now (not between two sentences). */
  get talking(): boolean {
    return !this.done && !this.held && this.rest < 0;
  }

  start(): Promise<void> {
    this.host.current = this;
    this.render(true);
    if (!this.parts.length) this.finish();
    else if (this.ctx.clock.paused) this.held = true;
    else this.go(0);
    return this.promise;
  }

  /** From word `wi`: the voice says the whole breath it belongs to again; captions alone go on from it. */
  private go(wi: number): void {
    const found = this.parts.findIndex((p) => p.to >= wi);
    const at = found < 0 ? this.parts.length - 1 : found;
    this.voiced = this.host.voice.usable();
    if (this.voiced) this.pos = this.parts[at].from;
    this.say(at);
    if (!this.voiced) this.spoken = this.reached(this.parts[at]);
  }

  /** Seconds captions alone would have taken to come to the current word of `p`. */
  private reached(p: Breath): number {
    const { voice } = this.host;
    const chars = p.at[Math.max(0, Math.min(p.at.length - 1, Math.floor(this.pos) - p.from))] ?? 0;
    return chars / (voice.pace(p.lang) * voice.rate(p.lang) * p.weight);
  }

  private say(index: number): void {
    const p = this.parts[index];
    if (!p) return this.finish();
    this.part = index;
    this.pos = Math.max(this.pos, p.from);
    this.waited = 0;
    this.spoken = 0;
    this.rest = -1;
    this.started = false;
    this.events = false;
    this.utt = null;
    if (!this.voiced) return;
    const { voice, speed } = this.host;
    const { u, voice: reader } = voice.utterance(p.text, p.lang, p.weight, speed);
    this.utt = u;
    u.onstart = () => {
      if (this.utt !== u || this.started) return;
      this.started = true;
      this.latency = this.latency * 0.5 + this.waited * 0.5;
    };
    u.onboundary = (e) => {
      if (this.utt !== u || (e.name && e.name !== "word")) return;
      let k = 0;
      while (k + 1 < p.at.length && p.at[k + 1] <= e.charIndex) k++;
      this.events = true;
      this.waited = 0;
      this.pos = Math.max(this.pos, p.from + k + 0.2);
      this.host.kick();
    };
    u.onend = () => {
      if (this.utt !== u) return;
      voice.time(reader, p.lang, p.text.length, this.spoken, u.rate);
      this.after(p);
    };
    u.onerror = (e) => {
      if (this.utt !== u) return;
      this.utt = null;
      if (e.error === "interrupted" || e.error === "canceled") {
        this.voiced = false;
        return;
      }
      this.lost(index, reader, p.lang, e.error);
    };
    try {
      // lib/voice/speech-engine.ts: held until it ends, engine resumed, mic closed on iPhone (else the earpiece), a beat after a real cancel.
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) cancelSpeech();
      speakUtterance(u);
    } catch {
      this.utt = null;
      this.voiced = false;
    }
  }

  /** This voice could not say it: the next best one says it again, or the captions go on alone. */
  private lost(index: number, reader: SpeechSynthesisVoice | null, lang: TableauSpeechLang, error: string): void {
    const { voice } = this.host;
    if (error !== "not-allowed" && voice.drop(reader, lang)) {
      this.say(index);
      return;
    }
    this.voiced = false;
    voice.problem(error);
  }

  private after(p: Breath): void {
    this.utt = null;
    this.pos = Math.max(this.pos, Math.min(this.words.length, p.to + 1) - 0.02);
    // The time the next utterance takes to start is already a silence.
    this.rest = Math.max(0, p.rest / Math.max(1, this.host.speed) - Math.min(this.latency, 0.3));
    if (this.part + 1 >= this.parts.length) this.finish();
  }

  /** `dtClock`: the lesson's clock; `dtReal`: the wall's (the voice keeps its own time). */
  update(dtClock: number, dtReal: number): void {
    if (this.done) return;
    if (this.ctx.ff || this.ctx.aborted) return this.finish(true);
    if (this.held) return;
    if (this.rest >= 0) {
      this.rest -= dtReal;
      if (this.rest < 0) this.say(this.part + 1);
      return;
    }
    const p = this.parts[this.part];
    const { voice } = this.host;
    const dt = this.voiced ? dtReal : dtClock;
    this.waited += dt;
    if (this.voiced && this.utt && !this.started && this.waited > 4) {
      // The engine never started: another voice, else the captions alone.
      const reader = this.utt.voice;
      this.utt = null;
      cancelSpeech();
      this.lost(this.part, reader, p.lang, "no-start");
      this.render();
      return;
    }
    if (!this.voiced || this.started) this.spoken += dt;
    if (!this.events) this.pos = Math.max(this.pos, this.wordAt(p, this.spoken * voice.pace(p.lang) * (this.utt ? this.utt.rate : voice.rate(p.lang) * p.weight)));
    const length = p.text.length / (voice.pace(p.lang) * voice.rate(p.lang) * p.weight);
    if (!this.voiced) {
      if (this.spoken >= length) this.after(p);
    } else if (this.utt && this.started && this.waited > (this.events ? 7 : length * 1.8 + 5)) {
      // The engine lost its end event.
      cancelSpeech();
      this.after(p);
    }
    this.render();
  }

  /** The word reached once `chars` characters of a breath are said; never the next breath's. */
  private wordAt(p: Breath, chars: number): number {
    let k = 0;
    while (k + 1 < p.at.length && p.at[k + 1] <= chars) k++;
    return p.from + k + 0.1;
  }

  render(force = false): void {
    if (!this.words.length) return;
    const { caption, wordClass, onClass } = this.host;
    const wi = Math.min(this.words.length - 1, Math.floor(this.pos));
    let ci = this.chunks.findIndex((c) => c[c.length - 1] >= wi);
    if (ci < 0) ci = this.chunks.length - 1;
    if (ci !== this.shownChunk || force) {
      this.shownChunk = ci;
      caption.set(this.chunks[ci].map((i) => `<span class="${wordClass}" data-i="${i}">${escapeHtml(this.words[i])}</span>`).join(" "));
      // A lesson in Arabic keeps its direction on a line that starts with a French term.
      caption.node.dir = RTL.test(this.words.join(" ")) ? "rtl" : "ltr";
      this.spans = Array.from(caption.node.querySelectorAll<HTMLElement>(`[data-i]`));
      this.shownWord = -2;
    }
    if (wi !== this.shownWord) {
      this.shownWord = wi;
      for (const s of this.spans) s.classList.toggle(onClass, Number(s.dataset.i) <= wi);
    }
    const { onWord } = this.host;
    if (onWord) while (this.said < wi) onWord(this.words, ++this.said);
  }

  pause(): void {
    if (this.done) return;
    if (this.utt) {
      this.utt = null;
      cancelSpeech();
    }
    this.held = true;
  }

  resume(): void {
    if (this.done || !this.held) return;
    this.held = false;
    this.go(Math.min(this.words.length - 1, Math.floor(this.pos)));
  }

  mute(muted: boolean): void {
    if (this.done || this.held) return;
    if (muted && this.voiced) {
      this.utt = null;
      this.voiced = false;
      this.events = false;
      // The captions go on from the word the voice had reached.
      const p = this.parts[this.part];
      if (p) this.spoken = this.reached(p);
      cancelSpeech();
    }
    if (!muted && !this.voiced) this.go(Math.min(this.words.length - 1, Math.floor(this.pos)));
  }

  finish(cut = false): void {
    if (this.done) return;
    this.done = true;
    this.held = false;
    if (this.utt) {
      this.utt = null;
      if (cut) cancelSpeech();
    }
    this.pos = this.words.length;
    this.render();
    this.resolve();
  }
}

export function narrate(host: NarrHost, ctx: Ctx, text: string): Promise<void> {
  if (ctx.aborted) return Promise.reject(ABORT);
  if (ctx.ff || !text.trim()) return Promise.resolve();
  return new Narr(ctx, text, host).start();
}
