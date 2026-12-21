import { ABORT, type Ctx } from "./clock";
import { cancelSpeech, sayWord, type Voice } from "./voice";
import { speakWord } from "@/lib/ai/tableau/speech";
import { speakUtterance } from "@/lib/voice/speech-engine";
import type { TableauLanguage } from "@/lib/ai/tableau/types";

/**
 * Narration (prototype lines 618–742): speech plus word-by-word captions.
 * One sentence per utterance (Chrome's network voices cut long ones);
 * boundary events drive the karaoke; without speech, or without boundary
 * events, a timer advances the captions at WPS words per second.
 */

export const WPS = 2.75;

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
}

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
    this.node.innerHTML = `<span>${html}</span>`;
  }
}

export interface NarrHost {
  voice: Voice;
  caption: Caption;
  lang: TableauLanguage;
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
    if (/[.!?:;…]$/.test(w) && len > N * 0.5) {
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
  readonly chunks: number[][];
  pos = 0;
  done = false;
  held = false;
  voice = false;
  utt: SpeechSynthesisUtterance | null = null;
  gotB = false;
  stall = 0;
  base = 0;
  segEnd = 0;
  started = false;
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
    this.words = text.split(/\s+/).filter(Boolean);
    this.chunks = chunkWords(this.words);
    this.promise = new Promise<void>((r) => (this.resolve = r));
  }

  start(): Promise<void> {
    this.host.current = this;
    this.render(true);
    if (this.ctx.clock.paused) this.held = true;
    else this.go(0);
    return this.promise;
  }

  private go(wi: number): void {
    if (this.host.voice.usable()) this.speakFrom(wi);
    else this.voice = false;
  }

  /** One sentence per utterance (at most 25 words). */
  private speakFrom(wi: number): void {
    const n = this.words.length;
    const { voice, lang } = this.host;
    let j = wi;
    while (j < n - 1 && !/[.!?…:;]$/.test(this.words[j]) && j - wi < 24) j++;
    const offs: number[] = [];
    let txt = "";
    for (let k = wi; k <= j; k++) {
      offs.push(txt.length);
      txt += `${sayWord(speakWord(this.words[k], lang, k > 0 ? this.words[k - 1] : null), lang)} `;
    }
    const u = new SpeechSynthesisUtterance(txt.trim());
    u.lang = voice.v ? voice.v.lang : voice.fallbackTag;
    if (voice.v) u.voice = voice.v;
    u.rate = Math.min(1.8, voice.rate * Math.min(1.6, Math.max(1, this.host.speed)));
    this.utt = u;
    this.voice = true;
    this.stall = 0;
    this.base = wi;
    this.segEnd = j;
    this.started = false;
    u.onstart = () => {
      if (this.utt === u) this.started = true;
    };
    u.onboundary = (e) => {
      if (this.utt !== u || (e.name && e.name !== "word")) return;
      let k = 0;
      while (k + 1 < offs.length && offs[k + 1] <= e.charIndex) k++;
      this.gotB = true;
      this.stall = 0;
      this.pos = Math.max(this.pos, wi + k + 0.2);
      this.host.kick();
    };
    u.onend = () => {
      if (this.utt === u) {
        this.utt = null;
        this.nextSeg();
      }
    };
    u.onerror = (e) => {
      if (this.utt !== u) return;
      // The caption timer takes over.
      this.utt = null;
      this.voice = false;
      if (e.error !== "interrupted" && e.error !== "canceled") voice.problem(e.error);
    };
    try {
      // lib/voice/speech-engine.ts: held until it ends, engine resumed, mic closed on iPhone (else the earpiece), a beat after a real cancel.
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) cancelSpeech();
      speakUtterance(u);
    } catch {
      this.utt = null;
      this.voice = false;
    }
  }

  update(dtClock: number, dtReal: number): void {
    if (this.done) return;
    if (this.ctx.ff || this.ctx.aborted) return this.finish(true);
    if (this.held) return;
    const n = this.words.length;
    if (!this.voice) {
      this.pos += dtClock * WPS;
      if (this.pos >= n + 0.35) return this.finish();
    } else {
      this.stall += dtReal;
      if (this.utt && !this.started && this.stall > 4) {
        // The engine never started: captions only from here.
        this.utt = null;
        this.voice = false;
        cancelSpeech();
        this.host.voice.problem("no-start");
        this.render();
        return;
      }
      if (!this.gotB) this.pos = Math.min(Math.min(n, this.segEnd + 1) - 0.4, this.pos + dtReal * WPS * 0.9 * (this.utt ? this.utt.rate : 1));
      if (this.utt && this.stall > (this.gotB ? 7 : Math.max(8, (this.segEnd - this.base + 1) / 1.2))) {
        // The engine lost its end event.
        this.utt = null;
        cancelSpeech();
        this.nextSeg();
        if (this.done) return;
      }
    }
    this.render();
  }

  private nextSeg(): void {
    if (this.done || this.held) return;
    if (this.segEnd + 1 < this.words.length) {
      this.pos = Math.max(this.pos, this.segEnd + 1);
      this.speakFrom(this.segEnd + 1);
    } else this.finish();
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
    if (muted && this.utt) {
      this.utt = null;
      this.voice = false;
      cancelSpeech();
    }
    if (!muted && !this.voice) this.go(Math.min(this.words.length - 1, Math.floor(this.pos)));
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
