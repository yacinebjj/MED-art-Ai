import { ABORT, Ctx, Jobs, clamp, createRng, el, sleep, until, wait, type Clock } from "./clock";
import { Page, type Chrome } from "./page";
import { Pen } from "./pen";
import { createPaths } from "./paths";
import { Type } from "./rich";
import { Voice, cancelSpeech, type Reader, type VoiceProblem } from "./voice";
import { Caption, escapeHtml, narrate, secondsOf, type Narr, type NarrHost } from "./narration";
import { Awake } from "./awake";
import { Wave } from "./wave";
import { Laser } from "./laser";
import { Flow, type FlowLabels, type Placed } from "./flow";
import { PictureDesk, type BoardPicture, type PictureOp } from "./pictures";
import { createScene, drawPlaced, type Scene } from "./visuals";
import { typeCap } from "./qa";
import type { Board, BoardIds, ClassMap } from "./board";
import type { TableauBoardKey } from "@/lib/translations/tableauBoard";
import type { TableauAnswer, TableauBeat, TableauLanguage, TableauMeta, TableauOp, TableauSpeechLang } from "@/lib/ai/tableau/types";

/**
 * The lesson runner: one continuous lesson on one page. Beats stream in while
 * it plays; each one is said while its writing and its drawings go down the
 * page, at the voice's own pace. Playback waits (pill in « think ») when it
 * reaches a beat that has not arrived yet.
 *
 * What is on the board is a plain list (`history`): when the page takes
 * another width (a phone turned, a window resized), the list is laid out
 * again at once while the voice goes on. The student's questions are answered
 * in the flow of the page, and stay on it.
 */

const SV = (inner: string, fill = false) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'}>${inner}</svg>`;
const ICON = {
  pause: SV('<rect x="6" y="5" width="4.2" height="14" rx="1.2"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2"/>', true),
  play: SV('<path d="M7.5 5.2v13.6L19 12z"/>', true),
  replay: SV('<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4v5h5"/>'),
  von: SV('<path d="M11 5 6.5 9H3.5v6h3l4.5 4z"/><path d="M15.5 8.6a5 5 0 0 1 0 6.8M18.4 5.8a9 9 0 0 1 0 12.4"/>'),
  voff: SV('<path d="M11 5 6.5 9H3.5v6h3l4.5 4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>'),
};

/** A lesson shows at least this many real pictures, as long as the banks have them for its subject. */
const PICTURES_MIN = 4;

/** The student said they hear the voice, on this device. */
const HEARD_KEY = "medart:tableau-heard";
/** « Tu entends la voix ? »: this long after it started, for this long, once a visit. */
const ASK_AFTER_MS = 2500;
const ASK_FOR_MS = 15000;
let asked = false;
/** « La voix de secours prend le relais »: said once a visit. */
let backupTold = false;

/** A phone or a tablet: its silent mode mutes the browser's voice, and no browser says so. */
function onTouch(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

function heardBefore(): boolean {
  try {
    return window.localStorage.getItem(HEARD_KEY) === "1";
  } catch {
    return false;
  }
}

export type Translate = (key: TableauBoardKey, vars?: Record<string, string | number>) => string;

export interface EngineOptions {
  /** The interface's language: the voice's too, until the lesson says its own. */
  lang: TableauLanguage;
  /** Tableau.module.css class names. */
  cls: ClassMap;
  ids: BoardIds;
  t: Translate;
  /** The board's own words (« Piège d'examen », « Question »…), in the language the lesson is taught in. */
  labels(lang: TableauSpeechLang): FlowLabels & { asked: string };
  /** The ink font stack, and its families to load before the first write (Latin and Greek, then Arabic). */
  handFamily: string;
  fonts: { latin: string; greek: string; arabic: string };
  /** The signed-in student: the Atlas plates are asked for with their pass. */
  userId(): string | null;
  dark: boolean;
  /** localStorage key of the board-only theme override. */
  themeStorageKey?: string;
  voice?: boolean;
  /** Clock speed multiplier (tests). */
  speed?: number;
  reducedMotion?: boolean;
}

/** What the board says about its sound: a lesson is never silent without a word, and a way out. */
export type SoundNotice =
  | VoiceProblem
  /** Back from another tab, a locked screen, a call: « Reprendre ». */
  | "away"
  /** On a phone or a tablet, once: « Tu entends la voix ? ». */
  | "ask"
  /** Not heard, and no other voice for this language: what to check. */
  | "quiet";

export interface EngineSnapshot {
  ready: boolean;
  started: boolean;
  paused: boolean;
  ended: boolean;
  qa: boolean;
  listen: boolean;
  think: boolean;
  beats: number;
  /** Words to be said by the beats received so far. */
  words: number;
  streamEnded: boolean;
  failed: string | null;
  sound: SoundNotice | null;
  /** The language being read. */
  speech: TableauSpeechLang;
  /** The voice the student can ask for instead of the one reading, or null. */
  otherVoice: Reader | null;
}

type Listener<T> = (payload: T) => void;
/** The annotation tools (Dessiner / Effacer): draw mode on, and how many strokes the student drew. */
export interface ToolsState {
  draw: boolean;
  notes: number;
}

interface EventMap {
  change: EngineSnapshot;
  mic: void;
  theme: boolean;
  ended: void;
  tools: ToolsState;
  /** The closing question's box was tapped: its text, for the answer field. */
  ask: string;
}

interface QaState {
  ctx: Ctx;
  wasPlaying: boolean;
  prev: Narr | null;
  paused: boolean;
  typing: Promise<void> | null;
}

export interface QaLogItem {
  q: string;
  say: string;
}

/** What went on the board, in order. */
type Entry =
  | { t: "title" }
  | { t: "beat"; i: number; pics: Map<string, BoardPicture> }
  /** A picture that arrived after its beat, or one of the lesson's own subject at the end of a section. */
  | { t: "picture"; id: string; pic: BoardPicture; said: string }
  | { t: "answer"; answer: TableauAnswer };

const isPictureOp = (op: TableauOp): op is PictureOp => op.op === "atlas" || op.op === "image";
const countWords = (text: string): number => (text.match(/\S+/g) ?? []).length;

function required<T extends Element>(root: HTMLElement, name: string): T {
  const node = root.querySelector<T>(`[data-tb="${name}"]`);
  if (!node) throw new Error(`Tableau: missing [data-tb="${name}"]`);
  return node;
}

export class Engine {
  readonly B: Board;
  readonly page: Page;
  private readonly opts: EngineOptions;
  private readonly t: Translate;
  private readonly cls: ClassMap;
  private readonly clocks: { lesson: Clock; qa: Clock } = { lesson: { t: 0, paused: true }, qa: { t: 0, paused: false } };
  private readonly voice: Voice;
  private readonly caption: Caption;
  private readonly wave: Wave;
  private readonly awake = new Awake();
  private readonly laser: Laser;
  private readonly host: NarrHost;
  private readonly notesLayer: SVGSVGElement;
  private readonly el: {
    top: HTMLElement;
    dock: HTMLElement;
    ttlText: HTMLElement | null;
    ttlSub: HTMLElement | null;
    pill: HTMLElement;
    plabel: HTMLElement;
    pauseBtn: HTMLElement | null;
    voiceBtn: HTMLElement | null;
    micBtn: HTMLElement | null;
    followBtn: HTMLElement | null;
    themeLight: HTMLElement | null;
    themeDark: HTMLElement | null;
    toast: HTMLElement | null;
  };
  private readonly listeners: { [K in keyof EventMap]: Set<Listener<EventMap[K]>> } = {
    change: new Set(),
    mic: new Set(),
    theme: new Set(),
    ended: new Set(),
    tools: new Set(),
    ask: new Set(),
  };
  /** Dessiner: a press on the board draws instead of scrolling (input.ts). */
  private drawing = false;
  private notes = 0;

  // Lesson data (streamed).
  meta: TableauMeta | null = null;
  readonly beats: TableauBeat[] = [];
  private words = 0;
  streamEnded = false;
  truncated = false;
  failed: string | null = null;
  readonly qaLog: QaLogItem[] = [];

  // The board.
  private flow: Flow;
  private scene: Scene;
  /** One view of the board per pane of the page. */
  private boards: Board[] = [];
  private history: Entry[] = [];
  /** What is being drawn now: the lesson's passage, a question's answer. */
  private readonly drawings = new Map<Ctx, "lesson" | "answer">();
  private rebuilding: Promise<void> | null = null;
  private pace = 1;
  private readonly desk: PictureDesk;
  /** Pictures asked for by a passage already written, still looked for. */
  private late: { id: string; said: string }[] = [];
  /** Pictures of the lesson's subject standing in for one not found, or closing a section: the same ones when it is played again. */
  private readonly stands = new Map<string, BoardPicture>();

  private readonly state = {
    gen: 0,
    ctx: null as Ctx | null,
    started: false,
    paused: true,
    ended: false,
    qa: null as QaState | null,
    listen: false,
    think: false,
    waiting: false,
    /** The beat being played, or the next one. */
    cursor: 0,
    /** The lesson clock when it began. */
    since: 0,
  };
  ready = false;
  private destroyed = false;
  private raf = 0;
  private lastT = 0;
  private lastLabel = "";
  private followShown = false;
  private toastTimer = 0;
  private truncatedToastShown = false;
  private sound: SoundNotice | null = null;
  /** What the student has closed: not said again in this lesson. */
  private readonly closed = new Set<SoundNotice>();
  private soundTimer = 0;
  private readBy: Reader | null = null;
  /** The page went out of sight while something was being said. */
  private left = false;

  constructor(root: HTMLElement, opts: EngineOptions) {
    this.opts = opts;
    this.t = opts.t;
    this.cls = opts.cls;
    const rng = createRng();
    const gentle = Boolean(opts.reducedMotion);
    const scroller = required<HTMLElement>(root, "scroll");
    this.el = {
      top: required(root, "top"),
      dock: required(root, "dock"),
      ttlText: root.querySelector('[data-tb="ttlText"]'),
      ttlSub: root.querySelector('[data-tb="ttlSub"]'),
      pill: required(root, "pill"),
      plabel: required(root, "plabel"),
      pauseBtn: root.querySelector('[data-tb="pauseBtn"]'),
      voiceBtn: root.querySelector('[data-tb="voiceBtn"]'),
      micBtn: root.querySelector('[data-tb="micBtn"]'),
      followBtn: root.querySelector('[data-tb="followBtn"]'),
      themeLight: root.querySelector('[data-tb="themeLight"]'),
      themeDark: root.querySelector('[data-tb="themeDark"]'),
      toast: root.querySelector('[data-tb="toast"]'),
    };
    this.notesLayer = required<SVGSVGElement>(root, "notes");
    this.page = new Page(scroller, required(root, "sheet"), required(root, "page"), required(root, "pictures"), this.notesLayer, opts.cls.pane ?? "pane", () => this.chrome(root, scroller), gentle);
    const pace = (): number => this.pace;
    let id = 0;
    this.B = {
      root,
      page: this.page,
      // Each pane has its own (sync): nothing is ever drawn through these.
      layers: { hl: el("g"), ink: el("g") },
      masks: el("defs"),
      cls: opts.cls,
      ids: opts.ids,
      rng,
      paths: createPaths(rng),
      jobs: new Jobs(),
      pen: new Pen(
        required<HTMLElement>(root, "pen"),
        root.querySelector<HTMLElement>('[data-tb="penPill"]'),
        this.page,
        { write: opts.t("penWrite"), draw: opts.t("penDraw"), explain: opts.t("penExplain") },
        { on: opts.cls.penOn ?? "penOn", rest: opts.cls.penRest ?? "penRest" }
      ),
      type: new Type(opts.handFamily),
      nextId: () => ++id,
      get pace() {
        return pace();
      },
      gentle,
    };
    this.laser = new Laser(root.querySelector<HTMLElement>('[data-tb="laser"]'), this.B);
    this.voice = new Voice(opts.lang, opts.voice !== false, (problem, lang) => this.voiceProblem(problem, lang));
    this.caption = new Caption(required(root, "cap"), this.cls.cap, this.cls.q, this.cls.who);
    this.wave = new Wave(Array.from(required(root, "wave").querySelectorAll<HTMLElement>("i")), required(root, "orb"), gentle);
    this.scene = createScene(this.t("enlarge"));
    this.flow = this.newFlow();
    const speech = (): TableauSpeechLang => this.speech();
    this.desk = new PictureDesk({
      get lang() {
        return speech();
      },
      get userId() {
        return opts.userId();
      },
      atlasCredit: this.t("atlasCredit"),
      failed: (pic) => this.pictureLost(pic),
    });
    const wave = this.wave;
    this.host = {
      voice: this.voice,
      caption: this.caption,
      speed: opts.speed || 1,
      wordClass: this.cls.w,
      onClass: this.cls.on,
      kick: () => wave.kick(),
      onWord: (words, i) => this.laser.word(words, i, this.scene.spots),
      held: () => {
        this.setPaused(true);
        this.setSound("away");
      },
      current: null,
    };
    this.wire();
    this.setTheme(opts.dark, false);
    this.caption.set(escapeHtml(this.t("capPreparing")));
    this.ui();
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    void this.boot();
  }

  // ───────────── events ─────────────

  on<K extends keyof EventMap>(event: K, cb: Listener<EventMap[K]>): () => void {
    (this.listeners[event] as Set<Listener<EventMap[K]>>).add(cb);
    return () => {
      (this.listeners[event] as Set<Listener<EventMap[K]>>).delete(cb);
    };
  }

  private emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
    for (const cb of Array.from(this.listeners[event] as Set<Listener<EventMap[K]>>)) {
      try {
        cb(payload);
      } catch (error) {
        console.error("[tableau] listener", error);
      }
    }
  }

  snapshot(): EngineSnapshot {
    const s = this.state;
    return {
      ready: this.ready,
      started: s.started,
      paused: s.qa ? s.qa.paused : s.paused,
      ended: s.ended,
      qa: s.qa !== null,
      listen: s.listen,
      think: s.think,
      beats: this.beats.length,
      words: this.words,
      streamEnded: this.streamEnded,
      failed: this.failed,
      sound: this.sound,
      speech: this.voice.lang,
      otherVoice: this.voice.other(),
    };
  }

  // ───────────── boot, frame loop ─────────────

  /** The text is measured before it is written: its font must be there first (4 seconds at most, then the fallback is measured). */
  private async loadFonts(arabic: boolean, timeout = 4000): Promise<void> {
    try {
      if (typeof document === "undefined" || !document.fonts || typeof document.fonts.load !== "function") return;
      const { latin, greek, arabic: arab } = this.opts.fonts;
      const asked = [document.fonts.load(`600 40px ${latin}`, "Aé0"), document.fonts.load(`700 40px ${latin}`, "Aé0"), document.fonts.load(`600 40px ${greek}`, "βΔ")];
      if (arabic) asked.push(document.fonts.load(`600 40px ${arab}`, "قلب"), document.fonts.load(`700 40px ${arab}`, "قلب"));
      await Promise.race([Promise.all(asked), sleep(timeout)]);
    } catch {
      // A font that fails to load falls back to the stack in --hand.
    }
    this.B.type.forget();
  }

  private async boot(): Promise<void> {
    await this.loadFonts(false);
    if (this.destroyed) return;
    // The header may already have said the lesson is in Arabic.
    if (this.speech() === "ar") await this.loadFonts(true);
    if (this.destroyed) return;
    this.ready = true;
    this.page.measure();
    this.flow = this.newFlow();
    this.updateIdleCaption();
    this.ui();
  }

  /** The language the lesson is taught in. */
  private speech(): TableauSpeechLang {
    return this.meta?.speech ?? this.meta?.lang ?? this.opts.lang;
  }

  private chrome(root: HTMLElement, scroller: HTMLElement): Chrome {
    const r = root.getBoundingClientRect();
    const H = r.height || window.innerHeight;
    const top = this.el.top.getBoundingClientRect().bottom - r.top + 6;
    const dock = this.el.dock.getBoundingClientRect();
    return { W: scroller.clientWidth || r.width || window.innerWidth, H, top, bottom: Math.max(60, H - (dock.top - r.top) + 6) };
  }

  private readonly frame = (now: number): void => {
    if (this.destroyed) return;
    const dt = Math.min(0.1, Math.max(0, (now - this.lastT) / 1000));
    this.lastT = now;
    const speed = this.opts.speed || 1;
    if (!this.clocks.lesson.paused) this.clocks.lesson.t += dt * speed;
    if (!this.clocks.qa.paused) this.clocks.qa.t += dt * speed;
    this.B.jobs.run();
    const narr = this.host.current;
    if (narr && !narr.done && !narr.ctx.clock.paused) narr.update(dt * speed, dt);
    const s = this.state;
    const talking = narr !== null && narr.talking && !narr.ctx.clock.paused;
    this.wave.mode = s.listen ? "listen" : s.think || s.waiting || this.preparing() ? "think" : talking ? "talk" : "idle";
    this.wave.tick(now, dt);
    this.page.step(dt, now);
    this.laser.tick(dt * speed);
    // The pen and its pill show while the lesson (or an answer) plays: writing, drawing, else explaining.
    const qa = s.qa;
    const live = qa ? !qa.paused && !s.listen && !s.think : s.started && !s.paused && !s.ended && !s.waiting;
    this.B.pen.tick(now, dt, live, talking);
    const away = s.started && !s.ended && this.page.away;
    if (away !== this.followShown) {
      this.followShown = away;
      this.el.followBtn?.classList.toggle(this.cls.show, away);
      this.el.followBtn?.setAttribute("aria-hidden", String(!away));
      if (this.el.followBtn) (this.el.followBtn as HTMLButtonElement).tabIndex = away ? 0 : -1;
    }
    this.pillLabel();
    this.raf = requestAnimationFrame(this.frame);
  };

  private suspend(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** The page is out of sight (another tab, the screen locked): what is being said waits, and the loop stops. */
  hide(): void {
    if (this.playing) {
      this.left = true;
      this.setPaused(true);
    }
    // Nothing stays queued in the device's voice: it could wake up with the screen.
    cancelSpeech();
    this.suspend();
  }

  /** It is back. A browser may want a tap before it lets sound out again: « Reprendre » is one. */
  show(): void {
    if (this.destroyed || this.raf) return;
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    if (!this.left) return;
    this.left = false;
    const s = this.state;
    // A question being asked, or looked into: nothing was being said.
    if (s.qa && (s.listen || s.think)) this.setPaused(false);
    else if (!this.playing) this.setSound("away");
  }

  /** The lesson, or an answer, goes on. */
  private get playing(): boolean {
    const s = this.state;
    return s.qa ? !s.qa.paused : s.started && !s.paused && !s.ended;
  }

  private preparing(): boolean {
    return !this.state.started && !this.failed && !(this.ready && this.beats.length > 0);
  }

  /** The screen or the bars around the board changed: the page is measured again, and laid out again when it takes another width. */
  refresh(): void {
    if (this.destroyed || !this.page.measure()) return;
    if (this.history.length) void this.rebuild();
    else this.flow = this.newFlow();
  }

  // ───────────── chrome ─────────────

  private wire(): void {
    for (const [name, fn] of this.buttons) this.B.root.querySelector<HTMLElement>(`[data-tb="${name}"]`)?.addEventListener("click", fn);
  }

  private unwire(): void {
    for (const [name, fn] of this.buttons) this.B.root.querySelector<HTMLElement>(`[data-tb="${name}"]`)?.removeEventListener("click", fn);
  }

  private readonly buttons: readonly (readonly [string, () => void])[] = [
    ["backBtn", () => (this.state.started ? this.replay() : this.start())],
    ["pauseBtn", () => this.togglePlay()],
    ["micBtn", () => this.emit("mic", undefined)],
    ["voiceBtn", () => this.toggleVoice()],
    ["followBtn", () => this.page.resume()],
    ["themeLight", () => this.setTheme(false)],
    ["themeDark", () => this.setTheme(true)],
  ];

  /** Back from a picture, or a part of the page, seen closely. False when the page has its own size. */
  zoomOut(): boolean {
    if (this.page.zoom <= 1.01) return false;
    this.page.resetZoom(false);
    return true;
  }

  private ui(): void {
    const s = this.state;
    const t = this.t;
    const meta = this.meta;
    if (this.el.ttlText) this.el.ttlText.textContent = meta ? meta.title : t("startPreparing");
    if (this.el.ttlSub) this.el.ttlSub.textContent = s.ended ? t("pillEnded") : meta ? meta.subtitle : "";
    const paused = s.qa ? s.qa.paused : s.paused;
    const pb = this.el.pauseBtn;
    if (pb) {
      const replay = s.ended && !s.qa;
      const play = !s.started || paused;
      pb.innerHTML = replay ? ICON.replay : play ? ICON.play : ICON.pause;
      pb.title = replay ? t("replay") : play ? t("playTitle") : t("pauseTitle");
      pb.setAttribute("aria-label", replay ? t("replay") : play ? t("playTitle") : t("pauseAria"));
      (pb as HTMLButtonElement).disabled = !s.started && !(this.ready && this.beats.length > 0);
    }
    const vb = this.el.voiceBtn;
    if (vb) {
      const reads = this.reads();
      vb.innerHTML = reads ? ICON.von : ICON.voff;
      vb.classList.toggle(this.cls.off, !reads);
      vb.title = reads ? t("voiceOffTitle") : t("voiceOnTitle");
      vb.setAttribute("aria-pressed", String(reads));
    }
    this.awake.set(this.playing);
    const mb = this.el.micBtn;
    if (mb) {
      mb.title = s.listen ? t("micStopTitle") : t("micTitle");
      (mb as HTMLButtonElement).disabled = !s.qa && !(this.ready && this.beats.length > 0);
    }
    this.emit("change", this.snapshot());
  }

  private pillLabel(): void {
    const s = this.state;
    const t = this.t;
    const label = s.listen
      ? t("pillListening")
      : s.think || this.preparing()
        ? t("pillThinking")
        : s.qa
          ? s.qa.paused
            ? t("pillPaused")
            : t("pillAnswering")
          : !s.started
            ? t("pillReady")
            : s.ended
              ? t("pillEnded")
              : s.waiting
                ? t("pillThinking")
                : s.paused
                  ? t("pillPaused")
                  : t("pillTeaching");
    if (label === this.lastLabel) return;
    this.lastLabel = label;
    this.el.plabel.innerHTML = `MedArt<small>${escapeHtml(label)}</small>`;
  }

  toast(message: string, ms = 2800): void {
    const node = this.el.toast;
    if (!node) return;
    node.textContent = message;
    node.classList.add(this.cls.show);
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => node.classList.remove(this.cls.show), ms);
  }

  // ───────────── sound ─────────────

  /** Somebody reads the lesson aloud (the voice is on, and this device has one for it). */
  private reads(): boolean {
    return this.voice.enabled && this.voice.reader() !== null;
  }

  private setSound(notice: SoundNotice | null): void {
    if (this.destroyed || this.sound === notice || (notice && this.closed.has(notice))) return;
    this.sound = notice;
    this.ui();
  }

  /** The voice says what keeps it silent, or (null) that it is reading. */
  private voiceProblem(problem: VoiceProblem | null, lang: TableauSpeechLang): void {
    if (problem) return this.setSound(problem);
    const reader = this.voice.reader(lang);
    if (this.sound !== "ask" || reader === "backup") this.setSound(null);
    if (this.readBy !== reader) {
      this.readBy = reader;
      this.ui();
    }
    if (reader === "device") return this.askHeard();
    if (backupTold || this.voice.prefersBackup) return;
    backupTold = true;
    this.toast(this.t("backupTakesOver"), 5000);
  }

  /** The device's voice says it is reading; on a phone or a tablet, only the student can tell whether it is heard. */
  private askHeard(): void {
    if (asked || this.soundTimer || !onTouch() || heardBefore()) return;
    this.soundTimer = window.setTimeout(() => {
      this.soundTimer = 0;
      const { listen, think } = this.state;
      if (asked || !this.playing || listen || think || this.sound) return;
      asked = true;
      this.setSound("ask");
      // « Pas de son » is then answered at once.
      if (!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) this.voice.warm();
      this.soundTimer = window.setTimeout(() => {
        if (this.sound === "ask") this.setSound(null);
      }, ASK_FOR_MS);
    }, ASK_AFTER_MS);
  }

  /** Inside a tap whose answer is read later (a question sent): the browser then lets it be heard. */
  allowSound(): void {
    this.voice.unlock(true);
  }

  /** « Activer le son », « Réessayer », « Reprendre »: in the tap, the sentence is said again. */
  soundOn(): void {
    if (this.destroyed) return;
    const away = this.sound === "away";
    this.voice.enabled = true;
    this.voice.unlock();
    if (!away) this.voice.retry();
    this.setSound(null);
    if (this.playing) this.host.current?.again();
    else this.resume();
    this.ui();
  }

  /** « Pas de son ? »: the backup voice says this sentence again. « Autre voix »: back to the device's. */
  switchVoice(): void {
    const other = this.voice.other();
    if (!other || this.destroyed) return;
    this.voice.unlock();
    // Arabic has no other voice: what to check on this device.
    if (!this.voice.change(other)) return this.setSound("quiet");
    // The silent file that opens the way was played before the choice: the backup voice needs it now.
    this.voice.unlock();
    this.setSound(null);
    this.toast(this.t(other === "backup" ? "backupOn" : "deviceOn"), 4200);
    if (this.playing) this.host.current?.again();
    this.ui();
  }

  /** « Oui », « × »: the student has read it. */
  soundOk(): void {
    if (this.sound === "ask") {
      try {
        window.localStorage.setItem(HEARD_KEY, "1");
      } catch {
        // Storage blocked: asked again on a later visit.
      }
    } else if (this.sound) this.closed.add(this.sound);
    this.setSound(null);
  }

  setTheme(dark: boolean, persist = true): void {
    this.B.root.dataset.theme = dark ? "dark" : "light";
    // « Tableau Blanc » / « Tableau Sombre »: the selector in the top bar.
    const { themeLight, themeDark } = this.el;
    if (themeLight) {
      themeLight.setAttribute("aria-pressed", String(!dark));
      themeLight.title = this.t("themeLightTitle");
    }
    if (themeDark) {
      themeDark.setAttribute("aria-pressed", String(dark));
      themeDark.title = this.t("themeDarkTitle");
    }
    if (persist && this.opts.themeStorageKey) {
      try {
        window.localStorage.setItem(this.opts.themeStorageKey, dark ? "dark" : "light");
      } catch {
        // Storage blocked: the choice lasts for this overlay only.
      }
    }
    this.emit("theme", dark);
  }

  toggleTheme(): void {
    this.setTheme(this.B.root.dataset.theme !== "dark");
  }

  setVoice(enabled: boolean): void {
    if (this.voice.enabled === enabled) return;
    this.voice.enabled = enabled;
    if (enabled) this.voice.unlock();
    else this.setSound(null);
    if (!enabled || this.reads()) this.toast(enabled ? this.t("voiceOn") : this.t("voiceOff"));
    this.host.current?.mute(!enabled);
    this.ui();
  }

  toggleVoice(): void {
    // On, but nobody could read: everyone is given another chance, and the board says what is missing.
    if (this.voice.enabled && !this.reads()) {
      this.closed.clear();
      return this.soundOn();
    }
    this.setVoice(!this.voice.enabled);
  }

  private updateIdleCaption(): void {
    if (this.state.started || this.state.qa) return;
    if (this.failed) this.caption.set(escapeHtml(this.failed));
    else if (this.ready && this.beats.length) this.caption.set(escapeHtml(this.t("capReady")));
    else this.caption.set(escapeHtml(this.t("capPreparing")));
  }

  // ───────────── stream input ─────────────

  setMeta(meta: TableauMeta): void {
    // A fallback model may re-send the header before the first beat; never after.
    if (this.beats.length && this.meta) return;
    this.meta = meta;
    const speech = this.speech();
    this.voice.setLesson(speech);
    if (meta.topic) this.desk.setTopic(meta.topic);
    if (speech === "ar" && this.ready) {
      this.ready = false;
      void this.loadFonts(true).then(() => {
        if (this.destroyed) return;
        this.ready = true;
        this.flow = this.newFlow();
        this.updateIdleCaption();
        this.ui();
      });
    } else this.flow = this.newFlow();
    this.ui();
  }

  pushBeat(beat: TableauBeat): void {
    if (this.streamEnded) return;
    this.beats.push(beat);
    this.words += countWords(beat.say);
    // Its pictures are looked for now, long before the voice comes to them.
    for (const op of beat.ops) if (isPictureOp(op)) this.desk.ask(op);
    this.updateIdleCaption();
    this.ui();
  }

  endStream(info: { truncated?: boolean } = {}): void {
    this.streamEnded = true;
    this.truncated = Boolean(info.truncated);
    this.ui();
  }

  /** The stream failed before any beat: the start card shows the message. */
  fail(message: string): void {
    this.failed = message;
    this.streamEnded = true;
    this.updateIdleCaption();
    this.ui();
  }

  // ───────────── the board ─────────────

  private newFlow(): Flow {
    const { page } = this;
    const speech = this.speech();
    // A chapter (its parts named in the header) draws in the whole column; a lesson keeps a rail for its pictures.
    return new Flow({ W: page.W, wide: page.wide, view: page.viewH / page.s }, this.B.type, this.opts.labels(speech), speech === "ar", !this.meta?.outline);
  }

  private clearBoard(): void {
    for (const ctx of Array.from(this.drawings.keys())) ctx.abort();
    this.drawings.clear();
    this.B.rng.reset();
    this.page.clear();
    this.boards = [];
    this.flow = this.newFlow();
    this.scene = createScene(this.t("enlarge"));
    this.laser.hide();
    this.B.pen.reset();
  }

  /** Finds a place for `entry` on the page. */
  private place(entry: Entry): Placed[] {
    const { flow, meta } = this;
    let placed: Placed[] = [];
    if (entry.t === "title") placed = meta ? [flow.title(meta.title, meta.subtitle)] : [];
    else if (entry.t === "beat") placed = flow.beat(this.beats[entry.i], entry.i > 0 ? this.beats[entry.i - 1] : null, meta?.outline, entry.pics);
    else if (entry.t === "picture") placed = [flow.picture(entry.pic, entry.said)];
    else placed = [flow.answer(entry.answer, this.opts.labels(entry.answer.lang ?? this.speech()).asked)];
    // The panes the plan opened, at the height it gave them.
    flow.panes.forEach((p, i) => {
      if (!this.boards[i]) {
        const pane = this.page.openPane(p.y0);
        this.boards.push(Object.create(this.B, { layers: { value: { hl: pane.hl, ink: pane.ink } }, masks: { value: pane.masks } }) as Board);
      }
      const pane = this.page.pane(i);
      if (pane) this.page.sizePane(pane, p.bottom);
    });
    this.page.grow(flow.bottom);
    return placed;
  }

  /** Draws `placed` one after the other, on a clock of its own: the voice goes on whatever happens to it. */
  private async draw(kind: "lesson" | "answer", clock: Clock, placed: Placed[], ff = false): Promise<void> {
    const ctx = new Ctx(clock, this.B.jobs, ff);
    const { boards, scene } = this;
    this.drawings.set(ctx, kind);
    try {
      for (const p of placed) await drawPlaced(boards[p.pane], ctx, scene, p);
    } catch (error) {
      if (error !== ABORT) console.error("[tableau] draw", error);
    } finally {
      this.drawings.delete(ctx);
    }
  }

  /** What is being drawn is finished at once. */
  private hurry(kind: "lesson" | "answer"): void {
    for (const [ctx, of] of Array.from(this.drawings)) if (of === kind) ctx.ff = true;
  }

  /** The page has another width: everything written so far is laid out again, at once, while the voice goes on. */
  private rebuild(): Promise<void> {
    const run = async (): Promise<void> => {
      const { page } = this;
      const seen = page.H > 0 ? page.position() / page.H : 0;
      const following = page.following;
      // The student's strokes were drawn around words that are now elsewhere.
      this.clearNotes();
      this.clearBoard();
      for (const entry of this.history) await this.draw("lesson", this.clocks.lesson, this.place(entry), true);
      page.restore(following ? null : seen * page.H);
    };
    const mine: Promise<void> = (this.rebuilding ?? Promise.resolve()).then(run, run).finally(() => {
      if (this.rebuilding === mine) this.rebuilding = null;
    });
    this.rebuilding = mine;
    return mine;
  }

  // ───────────── pictures ─────────────

  /** The picture of an op: undefined while it is looked for; another of the lesson's subject when the banks have none for it. */
  private pictureOf(id: string): BoardPicture | null | undefined {
    const own = this.desk.peek(id);
    if (own !== null) return own;
    return this.stand(id);
  }

  private stand(id: string): BoardPicture | null {
    const known = this.stands.get(id);
    if (known) return known;
    const spare = this.desk.spare();
    if (spare) this.stands.set(id, spare);
    return spare;
  }

  /** The pictures of a beat that are known by now; the others will come after it. */
  private picturesOf(beat: TableauBeat): Map<string, BoardPicture> {
    const pics = new Map<string, BoardPicture>();
    for (const op of beat.ops) {
      if (!isPictureOp(op)) continue;
      const pic = this.pictureOf(op.id);
      if (pic) pics.set(op.id, pic);
      else if (pic === undefined) this.late.push({ id: op.id, said: beat.say });
    }
    return pics;
  }

  /** Pictures found since their passage was written: one before each passage, all of them before the last. */
  private arrivals(last: boolean): Entry[] {
    const out: Entry[] = [];
    this.late = this.late.filter(({ id, said }) => {
      if (out.length && !last) return true;
      const pic = this.pictureOf(id);
      if (pic === undefined) return true;
      if (pic) out.push({ t: "picture", id, pic, said });
      return false;
    });
    return out;
  }

  /** A section ends without a picture and the lesson has too few of them: one more of its own subject. */
  private closing(i: number): Entry[] {
    const beat = this.beats[i];
    if (!this.meta?.topic || !this.streamEnded || i === 0 || !beat || !(beat.ops[0]?.op === "section" || i === this.beats.length - 1)) return [];
    let shown = 0;
    let here = 0;
    for (const entry of this.history) {
      if (entry.t === "beat" && this.beats[entry.i].ops.some((op) => op.op === "section")) here = 0;
      const n = entry.t === "picture" ? 1 : entry.t === "beat" ? entry.pics.size : 0;
      shown += n;
      here += n;
    }
    if (here) return [];
    const coming = this.beats.slice(i).reduce((sum, b) => sum + b.ops.filter((op) => isPictureOp(op) && this.desk.peek(op.id) !== null).length, this.late.length);
    if (shown + coming >= PICTURES_MIN) return [];
    const id = `end:${i}`;
    const pic = this.stand(id);
    return pic ? [{ t: "picture", id, pic, said: "" }] : [];
  }

  /** A picture on the board never came: its place is given back. */
  private pictureLost(pic: BoardPicture): void {
    for (const [id, stand] of Array.from(this.stands)) if (stand === pic) this.stands.delete(id);
    let found = false;
    this.history = this.history.filter((entry) => {
      if (entry.t === "picture" && entry.pic === pic) {
        found = true;
        return false;
      }
      if (entry.t === "beat")
        for (const [id, one] of Array.from(entry.pics))
          if (one === pic) {
            entry.pics.delete(id);
            found = true;
          }
      return true;
    });
    if (found && !this.destroyed) void this.rebuild();
  }

  // ───────────── runner ─────────────

  private async playBeat(ctx: Ctx, i: number): Promise<void> {
    const beat = this.beats[i];
    const seconds = secondsOf(this.voice, beat.say);
    // The voice first: on an iPhone, the first sentence must start inside the tap.
    const said = narrate(this.host, ctx, beat.say);
    if (this.rebuilding) await this.rebuilding;
    if (ctx.aborted) throw ABORT;
    const entries: Entry[] = [];
    if (!this.history.length) entries.push({ t: "title" });
    entries.push(...this.arrivals(this.streamEnded && i === this.beats.length - 1), ...this.closing(i));
    entries.push({ t: "beat", i, pics: this.picturesOf(beat) });
    const placed = entries.flatMap((entry) => {
      this.history.push(entry);
      return this.place(entry);
    });
    // The writing keeps up with the voice, and never dawdles behind it.
    const cost = placed.reduce((sum, p) => sum + p.cost, 0);
    this.pace = clamp(cost / Math.max(2, seconds * 0.88), 0.8, 4);
    await Promise.all([said, this.draw("lesson", ctx.clock, placed, ctx.ff)]);
    if (ctx.ff) return;
    // A breath between two passages, a longer one before a new section.
    await wait(ctx, this.beats[i + 1]?.ops[0]?.op === "section" ? 0.95 : 0.5);
  }

  private async runFrom(from: number, gen: number): Promise<void> {
    const s = this.state;
    try {
      for (let i = from; gen === s.gen; i++) {
        // One context a passage: « → » ends this one and goes on to the next.
        const ctx = new Ctx(this.clocks.lesson, this.B.jobs);
        s.ctx = ctx;
        s.cursor = i;
        s.since = this.clocks.lesson.t;
        if (i >= this.beats.length && !this.streamEnded) {
          s.waiting = true;
          this.ui();
          try {
            await until(ctx, () => i < this.beats.length || this.streamEnded);
          } finally {
            s.waiting = false;
          }
          if (gen !== s.gen) return;
          this.ui();
        }
        if (i >= this.beats.length) {
          this.finishLesson();
          return;
        }
        await this.playBeat(ctx, i);
      }
    } catch (error) {
      if (error !== ABORT) console.error("[tableau] runner", error);
    }
  }

  private finishLesson(): void {
    const s = this.state;
    s.ended = true;
    s.ctx = null;
    if (!s.qa) {
      this.caption.set(escapeHtml(this.t("capFinished")));
      this.setSound(null);
    }
    if (this.truncated && !this.truncatedToastShown) {
      this.truncatedToastShown = true;
      this.toast(this.t("streamCut"));
    }
    this.ui();
    this.emit("ended", undefined);
  }

  /** Plays from beat `k`: everything before it is on the board at once. */
  private async jumpTo(k: number, play = true): Promise<void> {
    const s = this.state;
    const gen = ++s.gen;
    const busy = Boolean(s.ctx || s.qa);
    if (s.qa) this.cancelQA();
    if (s.ctx) s.ctx.abort();
    s.ctx = null;
    if (this.host.current) this.host.current.finish(true);
    this.host.current = null;
    cancelSpeech();
    if (busy) await sleep(0);
    if (this.rebuilding) await this.rebuilding;
    if (gen !== s.gen || this.destroyed) return;
    const at = this.history.findIndex((entry) => entry.t === "beat" && entry.i >= k);
    const kept = k <= 0 ? [] : at < 0 ? this.history : this.history.slice(0, at);
    this.clearNotes();
    this.clearBoard();
    this.history = [];
    this.late = [];
    s.ended = false;
    s.started = true;
    if (kept.length) {
      this.history = kept;
      for (const entry of kept) {
        if (entry.t === "beat") {
          const { ops, say } = this.beats[entry.i];
          for (const op of ops) if (isPictureOp(op) && !entry.pics.has(op.id) && !kept.some((e) => e.t === "picture" && e.id === op.id)) this.late.push({ id: op.id, said: say });
        }
        await this.draw("lesson", this.clocks.lesson, this.place(entry), true);
      }
      if (gen !== s.gen || this.destroyed) return;
      this.page.restore(null);
    } else this.page.home();
    void this.runFrom(k, gen);
    this.setPaused(!play);
  }

  private setPaused(p: boolean): void {
    const s = this.state;
    if (s.qa) {
      this.clocks.qa.paused = p;
      s.qa.paused = p;
    } else {
      this.clocks.lesson.paused = p;
      s.paused = p;
    }
    const narr = this.host.current;
    if (narr && !narr.done) {
      if (p) narr.pause();
      else narr.resume();
    }
    if (!p) this.page.resume();
    if (!p && this.sound === "away") this.sound = null;
    this.ui();
  }

  // Play, pause, « → », « ← »: every tap that leads to speech first lets it out, before anything else.

  /** « Lancer l'explication »: called from the click handler, so the first utterance starts inside the gesture. */
  start(paused = false): void {
    if (this.state.started || !this.ready || !this.beats.length || this.destroyed) return;
    if (!paused) this.voice.unlock();
    void this.jumpTo(0, !paused);
  }

  replay(): void {
    if (!this.ready || !this.beats.length) return;
    this.voice.unlock();
    void this.jumpTo(0, true);
  }

  pause(): void {
    if (this.playing) this.setPaused(true);
  }

  resume(): void {
    if (!this.state.started || this.playing || (this.state.ended && !this.state.qa)) return;
    this.voice.unlock();
    this.setPaused(false);
  }

  togglePlay(): void {
    const s = this.state;
    if (!s.started) return this.start();
    if (s.ended && !s.qa) return this.replay();
    if (this.playing) this.pause();
    else this.resume();
  }

  /** « → »: the passage is written to its end at once, and the lesson goes on. */
  next(): void {
    const s = this.state;
    if (s.qa) return this.cancelQA();
    if (!s.started) return this.start();
    if (s.ended) return;
    this.voice.unlock();
    if (s.ctx) {
      s.ctx.ff = true;
      this.hurry("lesson");
      if (this.host.current) this.host.current.finish(true);
    }
    if (s.paused) this.setPaused(false);
  }

  /** « ← »: this passage again, or the one before when it has only just begun. */
  prev(): void {
    const s = this.state;
    if (!s.started || s.qa) return;
    this.voice.unlock();
    const begun = s.ended || this.clocks.lesson.t - s.since > 4;
    void this.jumpTo(Math.max(0, Math.min(s.cursor, this.beats.length) - (begun && !s.ended ? 0 : 1)), true);
  }

  /** What the student has heard so far, for a question. */
  lessonContext(): { title: string; parts: string[]; spoken: string } {
    const heard = this.beats
      .slice(0, Math.min(this.beats.length, this.state.cursor + 1))
      .map((b) => b.say)
      .join(" ");
    const parts = this.meta?.outline ?? this.beats.flatMap((b) => b.ops.flatMap((op) => (op.op === "section" ? [op.text.replace(/\*\*|==/g, "")] : [])));
    return { title: this.meta?.title ?? "", parts: parts.slice(0, 24), spoken: heard.slice(-1500) };
  }

  // ───────────── questions ─────────────

  qaActive(): boolean {
    return this.state.qa !== null;
  }

  /**
   * The mic opened (or the typed-question field, mic = false): pause the
   * lesson and listen. False when no lesson is ready yet. Also brings a
   * running question back to « listen » (the mic failed: type it instead).
   */
  qaListen(mic = true): boolean {
    const s = this.state;
    if (!s.qa) {
      if (!this.ready || !this.beats.length) {
        this.toast(this.t("questionsWaitLesson"));
        return false;
      }
      if (!s.started) this.start(true);
      const wasPlaying = !s.paused && !s.ended;
      if (!s.paused) this.setPaused(true);
      const ctx = new Ctx(this.clocks.qa, this.B.jobs);
      this.clocks.qa.paused = false;
      s.qa = { ctx, wasPlaying, prev: this.host.current, paused: false, typing: null };
      this.host.current = null;
    }
    s.listen = true;
    s.think = false;
    this.el.pill.classList.add(this.cls.listen);
    this.el.micBtn?.classList.toggle(this.cls.on, mic);
    this.caption.set(`<span class="${this.cls.who}">${escapeHtml(this.t("you"))}</span> · …`, true);
    this.ui();
    return true;
  }

  /** Recording stopped, transcription running. */
  qaThinking(): void {
    const s = this.state;
    if (!s.qa) return;
    s.listen = false;
    s.think = true;
    this.el.pill.classList.remove(this.cls.listen);
    this.el.micBtn?.classList.remove(this.cls.on);
    this.ui();
  }

  /** The question is known: type it into the caption, then « MedArt · je regarde ça… ». */
  qaHeard(text: string): Promise<void> {
    const s = this.state;
    const qa = s.qa;
    if (!qa) return Promise.resolve();
    const quotes: [string, string] = this.opts.lang === "en" ? ["“", "”"] : ["« ", " »"];
    const run = async () => {
      await typeCap(qa.ctx, this.caption, this.t("you"), text, quotes);
      await wait(qa.ctx, 0.6);
      if (s.qa !== qa) return;
      s.listen = false;
      this.el.pill.classList.remove(this.cls.listen);
      this.el.micBtn?.classList.remove(this.cls.on);
      s.think = true;
      this.caption.set(`<span class="${this.cls.who}">MedArt</span> · ${escapeHtml(this.t("thinking"))}`);
      this.ui();
    };
    qa.typing = run().catch((error) => {
      if (error !== ABORT) console.error("[tableau] qa", error);
    });
    return qa.typing;
  }

  /** Writes the answer under what is already on the board while saying it, then goes back to the lesson. */
  async showAnswer(answer: TableauAnswer): Promise<void> {
    const s = this.state;
    const qa = s.qa;
    if (!qa) return;
    try {
      if (qa.typing) await qa.typing;
      if (answer.lang === "ar" && this.speech() !== "ar") await this.loadFonts(true, 1500);
      if (this.rebuilding) await this.rebuilding;
      if (s.qa !== qa) return;
      s.think = false;
      s.listen = false;
      this.el.pill.classList.remove(this.cls.listen);
      this.el.micBtn?.classList.remove(this.cls.on);
      this.ui();
      this.qaLog.push({ q: answer.q, say: answer.say });
      // A question asked in another language (Arabic, darja, English…) is answered in it, and read with its voice.
      this.voice.speakIn(answer.lang);
      const pace = this.pace;
      try {
        const entry: Entry = { t: "answer", answer };
        this.history.push(entry);
        const placed = this.place(entry);
        this.pace = clamp(placed.reduce((sum, p) => sum + p.cost, 0) / Math.max(2, secondsOf(this.voice, answer.say) * 0.88), 0.8, 4);
        this.page.resume();
        await Promise.all([narrate(this.host, qa.ctx, answer.say), this.draw("answer", this.clocks.qa, placed)]);
      } finally {
        this.pace = pace;
        this.voice.speakIn(null);
      }
      await wait(qa.ctx, 0.8);
      this.caption.set(escapeHtml(qa.wasPlaying ? this.t("resume") : this.t("another")));
      await wait(qa.ctx, 1.2);
    } catch (error) {
      if (error !== ABORT) console.error("[tableau] qa", error);
    } finally {
      this.endQA(qa);
    }
  }

  /** Fixture mode: the prototype's scripted sequence, no microphone and no request. */
  async qaScripted(answer: TableauAnswer): Promise<void> {
    if (!this.qaListen()) return;
    const qa = this.state.qa;
    if (!qa) return;
    try {
      await wait(qa.ctx, 1.2);
      await this.qaHeard(answer.q);
      await wait(qa.ctx, 1.0);
    } catch (error) {
      if (error !== ABORT) console.error("[tableau] qa", error);
      return;
    }
    await this.showAnswer(answer);
  }

  /** The question could not be answered: back to the lesson with a message. */
  qaFail(message: string): void {
    const qa = this.state.qa;
    if (!qa) return;
    qa.ctx.abort();
    this.endQA(qa);
    this.toast(message);
  }

  cancelQA(): void {
    const qa = this.state.qa;
    if (!qa) return;
    qa.ctx.abort();
    // An answer cut short stays on the board, whole.
    this.hurry("answer");
    const narr = this.host.current;
    if (narr && narr !== qa.prev) narr.finish(true);
    this.endQA(qa);
  }

  private endQA(qa: QaState): void {
    const s = this.state;
    if (s.qa !== qa) return;
    s.qa = null;
    s.listen = false;
    s.think = false;
    this.el.pill.classList.remove(this.cls.listen);
    this.el.micBtn?.classList.remove(this.cls.on);
    const narr = this.host.current;
    if (narr && !narr.done) narr.finish(true);
    this.host.current = qa.prev;
    const prev = this.host.current;
    if (prev && !prev.done) prev.render(true);
    else if (s.ended) this.caption.set(escapeHtml(this.t("capFinished")));
    else if (!s.started) this.updateIdleCaption();
    if (qa.wasPlaying) this.setPaused(false);
    else this.ui();
  }

  setMicStream(stream: MediaStream | null): void {
    this.wave.setMic(stream);
  }

  /** A picture was tapped: seen closely, or back to the page. */
  lookAt(id: string, at: { x: number; y: number }): void {
    if (this.zoomOut()) return;
    const frame = this.page.pictures.querySelector<HTMLElement>(`[data-pic="${id}"]`);
    if (!frame) return;
    const read = (name: string): number => parseFloat(frame.style.getPropertyValue(name)) || 0;
    this.desk.sharpen(id);
    this.page.zoomOn({ x: read("--x"), y: read("--y"), w: read("--w"), h: read("--h") }, at);
  }

  // ───────────── annotation tools (Dessiner / Effacer) ─────────────

  get drawMode(): boolean {
    return this.drawing;
  }

  setDrawMode(on: boolean): void {
    if (this.drawing === on) return;
    this.drawing = on;
    this.page.scroller.classList.toggle(this.cls.pencil ?? "pencil", on);
    this.emitTools();
  }

  toggleDrawMode(): void {
    this.setDrawMode(!this.drawing);
  }

  /** Where the student's own strokes go (input.ts), over the whole page. */
  get noteLayer(): SVGSVGElement {
    return this.notesLayer;
  }

  noteAdded(): void {
    this.notes += 1;
    this.emitTools();
  }

  /** Effacer: the student's strokes go; the lesson's drawing stays. */
  clearNotes(): void {
    this.notesLayer.textContent = "";
    if (!this.notes) return;
    this.notes = 0;
    this.emitTools();
  }

  tools(): ToolsState {
    return { draw: this.drawing, notes: this.notes };
  }

  private emitTools(): void {
    this.emit("tools", this.tools());
  }

  /** The closing question's box was tapped (input.ts): the overlay opens the answer field. */
  askFromBoard(question: string): void {
    this.emit("ask", question);
  }

  // ───────────── teardown ─────────────

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.state.gen++;
    this.suspend();
    if (this.state.qa) this.state.qa.ctx.abort();
    if (this.state.ctx) this.state.ctx.abort();
    for (const ctx of Array.from(this.drawings.keys())) ctx.abort();
    if (this.host.current) this.host.current.finish(true);
    this.host.current = null;
    this.B.jobs.clear();
    cancelSpeech();
    this.voice.destroy();
    this.desk.destroy();
    this.wave.destroy();
    this.awake.set(false);
    window.clearTimeout(this.toastTimer);
    window.clearTimeout(this.soundTimer);
    this.unwire();
    for (const key of Object.keys(this.listeners) as (keyof EventMap)[]) this.listeners[key].clear();
  }
}
