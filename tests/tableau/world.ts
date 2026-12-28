import { readFileSync } from "node:fs";
import { Ctx, Jobs, type Clock } from "@/components/tableau/engine/clock";

/**
 * A device for the board's sound: a clock that only moves when it is told to, a speech
 * engine that can fail in every way students' devices do, an <audio> element with a
 * phone's rule (no sound before a tap), and the real backup voice behind its worker.
 * What comes out of the loudspeaker is written down in `heard`.
 */

export type SpeechEngine =
  /** Reads, and says where it is. */
  | "reads"
  /** Reads without a word event, as streamed voices do. */
  | "streams"
  /** Listed, but nothing ever starts. */
  | "mute"
  /** Listed, but not installed: every sentence is over at once. */
  | "instant"
  /** Says every sentence is over at once, and goes on speaking. */
  | "early"
  /** Wants a tap (iPhone, iPad). */
  | "locked"
  /** Reads, but never says it has finished. */
  | "endless"
  | "error";

export interface Heard {
  by: "device" | "backup";
  text: string;
  from: number;
  to: number;
}

interface Timer {
  at: number;
  fn: () => void;
}

const set = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
const pause = () => new Promise<void>((resolve) => setImmediate(resolve));
/** Characters the fake speech engine reads in a second at rate 1. */
const DEVICE_PACE = 15;
const START = 0.12;

class World {
  now = 0;
  /** Inside a tap. */
  tapping = false;
  engine: SpeechEngine = "reads";
  /** Voices that behave otherwise than `engine`. */
  readonly voices = new Map<string, SpeechEngine>();
  heard: Heard[] = [];
  /** « none »: no connection; « slow »: the backup voice takes `download` seconds. */
  network: "fast" | "slow" | "none" = "fast";
  download = 0;
  downloads: string[] = [];
  elements: FakeAudio[] = [];
  /** The browser refuses to play, whatever was tapped before. */
  audioRefused = false;
  /** play() neither starts nor fails. */
  audioStuck = false;
  /** Requests the worker is busy with, and those of them that wait for the network. */
  working = 0;
  downloading = 0;
  private timers = new Map<number, Timer>();
  private last = 0;

  after(ms: number, fn: () => void): number {
    this.timers.set(++this.last, { at: this.now + ms / 1000, fn });
    return this.last;
  }

  forget(id: number): void {
    this.timers.delete(id);
  }

  async tick(dt: number): Promise<void> {
    this.now += dt;
    for (const [id, timer] of Array.from(this.timers).sort((a, b) => a[1].at - b[1].at)) {
      if (timer.at > this.now || !this.timers.has(id)) continue;
      this.timers.delete(id);
      timer.fn();
    }
    for (const element of this.elements) element.step();
    // The worker's own work takes real time, and none here; only its download does.
    do await pause();
    while (this.working > this.downloading);
  }

  tap(fn: () => void): void {
    this.tapping = true;
    try {
      fn();
    } finally {
      this.tapping = false;
    }
  }

  /** Two voices at once, anywhere in what was heard. */
  overlaps(): Heard[] {
    const all = this.heard.slice().sort((a, b) => a.from - b.from);
    return all.filter((one, i) => i > 0 && one.from < Math.max(...all.slice(0, i).map((h) => h.to)) - 1e-6);
  }

  texts(by?: Heard["by"]): string[] {
    return this.heard.filter((h) => (!by || h.by === by) && h.to > h.from).map((h) => h.text);
  }
}

export const world = new World();

// ───────────── speechSynthesis ─────────────

export function voice(name: string, lang: string, localService = true): SpeechSynthesisVoice {
  return { name, lang, localService, voiceURI: name, default: false } as SpeechSynthesisVoice;
}

class FakeUtterance extends EventTarget {
  lang = "";
  voice: SpeechSynthesisVoice | null = null;
  rate = 1;
  pitch = 1;
  volume = 1;
  onstart: ((e: unknown) => void) | null = null;
  onend: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onboundary: ((e: unknown) => void) | null = null;
  constructor(readonly text = "") {
    super();
  }
  tell(type: "start" | "end" | "error" | "boundary", detail: Record<string, unknown> = {}): void {
    this.dispatchEvent(new Event(type));
    this[`on${type}`]?.({ type, ...detail });
  }
}

class FakeSynth extends EventTarget {
  list: SpeechSynthesisVoice[] = [];
  paused = false;
  private queue: FakeUtterance[] = [];
  private current: FakeUtterance | null = null;
  private open: Heard | null = null;
  private timers: number[] = [];
  private unlocked = false;

  get speaking(): boolean {
    return this.current !== null;
  }
  get pending(): boolean {
    return this.queue.length > 0;
  }
  getVoices(): SpeechSynthesisVoice[] {
    return this.list;
  }
  load(list: SpeechSynthesisVoice[]): void {
    this.list = list;
    this.dispatchEvent(new Event("voiceschanged"));
  }
  resume(): void {
    this.paused = false;
  }
  speak(u: FakeUtterance): void {
    if (world.tapping) this.unlocked = true;
    this.queue.push(u);
    if (!this.current) this.next();
  }
  cancel(): void {
    const gone = [this.current, ...this.queue].filter((u): u is FakeUtterance => u !== null);
    this.stop();
    this.queue = [];
    this.current = null;
    for (const u of gone) world.after(0, () => u.tell("error", { error: "canceled" }));
  }
  reset(): void {
    this.stop();
    this.queue = [];
    this.current = null;
    this.unlocked = false;
    this.list = [];
  }
  private stop(): void {
    this.timers.forEach((id) => world.forget(id));
    this.timers = [];
    if (this.open) this.open.to = world.now;
    this.open = null;
  }
  private next(): void {
    const u = this.queue.shift() ?? null;
    this.current = u;
    if (!u) return;
    const how = (u.voice && world.voices.get(u.voice.name)) ?? world.engine;
    const at = (s: number, fn: () => void) => this.timers.push(world.after(s * 1000, () => this.current === u && fn()));
    const over = (type: "end" | "error", detail?: Record<string, unknown>) => {
      this.stop();
      this.current = null;
      u.tell(type, detail);
      // Its owner may have asked for another one at once.
      if (!this.current) this.next();
    };
    if (how === "locked" && !this.unlocked) return void at(0.01, () => over("error", { error: "not-allowed" }));
    if (how === "mute") return;
    if (how === "error") return void at(0.05, () => over("error", { error: "synthesis-failed" }));
    if (how === "instant") return void at(0.02, () => over("end"));
    const length = u.text.length / DEVICE_PACE / u.rate;
    if (how === "early") {
      world.heard.push((this.open = { by: "device", text: u.text, from: world.now, to: world.now + length }));
      return void at(0.02, () => {
        this.current = null;
        u.tell("end");
        if (!this.current) this.next();
      });
    }
    at(START, () => {
      if (u.volume > 0) world.heard.push((this.open = { by: "device", text: u.text, from: world.now, to: world.now + length }));
      u.tell("start");
    });
    if (how !== "streams") for (const word of u.text.matchAll(/\S+/g)) at(START + (word.index / u.text.length) * length, () => u.tell("boundary", { name: "word", charIndex: word.index }));
    if (how !== "endless") at(START + length, () => over("end"));
  }
}

// ───────────── <audio> ─────────────

/** What each sound file says, by its size. */
const said = new Map<number, string>();
const files = new Map<string, number>();

class FakeAudio {
  paused = true;
  ended = false;
  currentTime = 0;
  preload = "";
  readonly attributes = new Map<string, string>();
  /** What was asked of the element, and when. */
  readonly calls: { what: "load" | "play" | "pause"; tap: boolean; src: string }[] = [];
  onplaying: (() => void) | null = null;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onpause: (() => void) | null = null;
  private file = "";
  private unlocked = false;
  private running = false;
  private since = 0;
  private open: Heard | null = null;
  private refuse: ((error: { name: string }) => void) | null = null;

  constructor() {
    world.elements.push(this);
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string): void {
    if (name === "src") this.file = "";
  }
  get src(): string {
    return this.file;
  }
  set src(url: string) {
    this.file = url;
    this.halt();
  }
  get duration(): number {
    return ((files.get(this.file) ?? 44) - 44) / 2 / 16000;
  }
  load(): void {
    if (world.tapping) this.unlocked = true;
    this.calls.push({ what: "load", tap: world.tapping, src: this.file });
    this.halt();
  }
  play(): Promise<void> {
    if (world.tapping) this.unlocked = true;
    this.calls.push({ what: "play", tap: world.tapping, src: this.file });
    if (!this.unlocked || world.audioRefused) return Promise.reject({ name: "NotAllowedError" });
    this.paused = false;
    return new Promise((resolve, reject) => {
      this.refuse = reject;
      if (world.audioStuck) return;
      const file = this.file;
      world.after(10, () => {
        if (this.file !== file || this.paused) return;
        this.refuse = null;
        this.running = true;
        this.since = world.now;
        const text = said.get(files.get(file) ?? 0);
        if (text !== undefined) world.heard.push((this.open = { by: "backup", text, from: world.now, to: world.now + this.duration }));
        resolve();
        this.onplaying?.();
      });
    });
  }
  pause(): void {
    this.calls.push({ what: "pause", tap: world.tapping, src: this.file });
    if (this.paused) return;
    this.halt(false);
    world.after(0, () => this.onpause?.());
  }
  /** The device takes the sound away: a call, headphones unplugged. */
  interrupt(): void {
    this.halt(false);
    this.onpause?.();
  }
  step(): void {
    if (!this.running) return;
    this.currentTime = Math.min(this.duration, world.now - this.since);
    if (this.currentTime < this.duration) return;
    this.open = null;
    this.running = false;
    this.paused = true;
    this.ended = true;
    this.onpause?.();
    this.onended?.();
  }
  private halt(rewind = true): void {
    if (this.open) this.open.to = Math.min(this.open.to, world.now);
    this.open = null;
    this.running = false;
    this.paused = true;
    this.ended = false;
    if (rewind) this.currentTime = 0;
    this.refuse?.({ name: "AbortError" });
    this.refuse = null;
  }
}

// ───────────── the backup voice's worker: the real one, a new one each time ─────────────

type Message = { id: number; text?: string; wav?: ArrayBuffer | null };
const REAL = new URL("../../lib/voice/backup/worker.ts", import.meta.url).href;
let started = 0;
let last: Promise<unknown> = Promise.resolve();

class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  private readonly asked = new Map<number, string>();
  private readonly scope: { onmessage: ((e: { data: unknown }) => Promise<void>) | null; postMessage(m: Message): void };
  private readonly ready: Promise<unknown>;
  private ended = false;
  constructor() {
    this.scope = {
      onmessage: null,
      postMessage: (message) => {
        if (this.ended) return;
        if (message.wav) said.set(message.wav.byteLength, this.asked.get(message.id) ?? "");
        this.onmessage?.({ data: message });
      },
    };
    // Its own copy of the module, which finds its own « self ».
    this.ready = last = last.then(() => {
      set("self", this.scope);
      return import(`${REAL}?${++started}`);
    });
  }
  postMessage(message: Message): void {
    this.asked.set(message.id, message.text ?? "");
    world.working += 1;
    void this.ready.then(async () => {
      if (!this.ended) await this.scope.onmessage?.({ data: message });
      world.working -= 1;
    });
  }
  terminate(): void {
    this.ended = true;
  }
}

async function download(input: string | URL): Promise<Response> {
  const url = String(input);
  world.downloads.push(url.replace(/^.*\//, ""));
  if (world.network === "none") throw new TypeError("Failed to fetch");
  if (world.network === "slow") {
    // Every request of this voice waits for it.
    const waiting = world.working;
    world.downloading += waiting;
    await new Promise<void>((resolve) => world.after(world.download * 1000, resolve));
    world.downloading -= waiting;
  }
  return new Response(readFileSync(new URL(url)));
}

// ───────────── installed for good, emptied before each test ─────────────

export const speech = new FakeSynth();
const storage = new Map<string, string>();
set("window", globalThis);
set("innerWidth", 1200);
set("addEventListener", () => undefined);
set("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) });
set("performance", { now: () => world.now * 1000 });
set("SpeechSynthesisUtterance", FakeUtterance);
set("Audio", FakeAudio);
set("Worker", FakeWorker);
set("fetch", download);
set("setTimeout", (fn: () => void, ms = 0) => world.after(ms, fn));
set("clearTimeout", (id: number) => world.forget(id));
Date.now = () => 1_700_000_000_000 + world.now * 1000;
let made = 0;
URL.createObjectURL = (blob: Blob) => {
  const url = `blob:${++made}`;
  files.set(url, blob.size);
  return url;
};
URL.revokeObjectURL = (url: string) => void files.delete(url);
export const filesOpen = (): number => files.size;

/** A device as new. `voices`: null for a browser without speech. */
export function device(voices: SpeechSynthesisVoice[] | null, engine: SpeechEngine = "reads"): void {
  speech.reset();
  storage.clear();
  world.engine = engine;
  world.voices.clear();
  world.heard = [];
  world.network = "fast";
  world.downloads = [];
  world.audioRefused = false;
  world.audioStuck = false;
  if (voices) {
    set("speechSynthesis", speech);
    set("SpeechSynthesisUtterance", FakeUtterance);
    speech.list = voices;
  } else {
    delete (globalThis as Record<string, unknown>).speechSynthesis;
    delete (globalThis as Record<string, unknown>).SpeechSynthesisUtterance;
  }
}

/** A lesson's clock. */
export function clock(): { clock: Clock; ctx: Ctx } {
  const time: Clock = { t: 0, paused: false };
  return { clock: time, ctx: new Ctx(time, new Jobs()) };
}
