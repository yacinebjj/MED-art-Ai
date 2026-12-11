import { ABORT, Ctx, Jobs, createRng, sleep, tween, until, wait, type Clock } from "./clock";
import { Camera, RG, type Rect, type SafeArea } from "./camera";
import { Pen } from "./pen";
import { createPaths } from "./paths";
import { measure } from "./handwriting";
import { Voice, cancelSpeech, hasTTS, type VoiceProblem } from "./voice";
import { Caption, escapeHtml, narrate, type Narr, type NarrHost } from "./narration";
import { Wave } from "./wave";
import { Laser } from "./laser";
import { BoardLayout, baseRegion, regionFor, regionOf } from "./layout";
import { createScene, drawPlaced, type Scene } from "./visuals";
import { drawQA, fadeOut, qaRect, typeCap } from "./qa";
import type { Board, BoardIds, ClassMap } from "./board";
import type { TableauBoardKey } from "@/lib/translations/tableauBoard";
import type { TableauAnswer, TableauBeat, TableauLanguage, TableauMeta } from "@/lib/ai/tableau/types";

/**
 * The lesson runner (prototype lines 980–1092) plus the Q&A sequence and the
 * chrome it updates. Beats stream in while the lesson plays: playback waits
 * (pill in « think ») when it reaches a beat that has not arrived yet.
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

/** Cours au Tableau Live: how far a full board slides aside (its width and a margin); nothing on it is erased. */
const BOARD_STRIDE = RG.ALL.w + 80;

export type Translate = (key: TableauBoardKey, vars?: Record<string, string | number>) => string;

export interface EngineOptions {
  lang: TableauLanguage;
  /** Tableau.module.css class names. */
  cls: ClassMap;
  ids: BoardIds;
  t: Translate;
  /** The ink font family (next/font's generated name), awaited before the first write. */
  handFamily: string;
  dark: boolean;
  /** localStorage key of the board-only theme override. */
  themeStorageKey?: string;
  voice?: boolean;
  /** Clock speed multiplier (tests). */
  speed?: number;
  reducedMotion?: boolean;
}

export interface EngineSnapshot {
  ready: boolean;
  started: boolean;
  paused: boolean;
  ended: boolean;
  step: number;
  qa: boolean;
  listen: boolean;
  think: boolean;
  beats: number;
  streamEnded: boolean;
  failed: string | null;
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

function required<T extends Element>(root: HTMLElement, name: string): T {
  const node = root.querySelector<T>(`[data-tb="${name}"]`);
  if (!node) throw new Error(`Tableau: missing [data-tb="${name}"]`);
  return node;
}

export class Engine {
  readonly B: Board;
  private readonly opts: EngineOptions;
  private readonly t: Translate;
  private readonly cls: ClassMap;
  private readonly clocks: { lesson: Clock; qa: Clock } = { lesson: { t: 0, paused: true }, qa: { t: 0, paused: false } };
  private readonly voice: Voice;
  private readonly caption: Caption;
  private readonly wave: Wave;
  private readonly layout: BoardLayout;
  private scene: Scene = createScene();
  /** This chapter's full boards, slid aside intact to the left of the current one. */
  private boardsAside = 0;
  private readonly laser: Laser;
  private readonly host: NarrHost;
  private readonly el: {
    top: HTMLElement;
    dock: HTMLElement;
    ttl: HTMLElement | null;
    ttlBtn: HTMLElement | null;
    ttlText: HTMLElement | null;
    ttlSub: HTMLElement | null;
    menu: HTMLElement | null;
    dots: HTMLElement | null;
    pill: HTMLElement;
    plabel: HTMLElement;
    pauseBtn: HTMLElement | null;
    voiceBtn: HTMLElement | null;
    micBtn: HTMLElement | null;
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
  /** Dessiner: a press on the board draws instead of panning (input.ts). */
  private drawing = false;
  private notes = 0;

  // Lesson data (streamed).
  meta: TableauMeta | null = null;
  readonly beats: TableauBeat[] = [];
  streamEnded = false;
  truncated = false;
  failed: string | null = null;
  readonly qaLog: QaLogItem[] = [];

  private readonly state = {
    step: 0,
    gen: 0,
    ctx: null as Ctx | null,
    started: false,
    paused: true,
    ended: false,
    qa: null as QaState | null,
    listen: false,
    think: false,
    waiting: false,
    camReg: { r: RG.ALL as Rect, ov: true },
    cursor: 0,
  };
  ready = false;
  private destroyed = false;
  private raf = 0;
  private lastT = 0;
  private lastLabel = "";
  private toastTimer = 0;
  private menuKey = "";
  private truncatedToastShown = false;

  constructor(root: HTMLElement, opts: EngineOptions) {
    this.opts = opts;
    this.t = opts.t;
    this.cls = opts.cls;
    const svg = required<SVGSVGElement>(root, "board");
    const rng = createRng();
    const gentle = Boolean(opts.reducedMotion);
    this.el = {
      top: required(root, "top"),
      dock: required(root, "dock"),
      ttl: root.querySelector('[data-tb="ttl"]'),
      ttlBtn: root.querySelector('[data-tb="ttlBtn"]'),
      ttlText: root.querySelector('[data-tb="ttlText"]'),
      ttlSub: root.querySelector('[data-tb="ttlSub"]'),
      menu: root.querySelector('[data-tb="menu"]'),
      dots: root.querySelector('[data-tb="dots"]'),
      pill: required(root, "pill"),
      plabel: required(root, "plabel"),
      pauseBtn: root.querySelector('[data-tb="pauseBtn"]'),
      voiceBtn: root.querySelector('[data-tb="voiceBtn"]'),
      micBtn: root.querySelector('[data-tb="micBtn"]'),
      themeLight: root.querySelector('[data-tb="themeLight"]'),
      themeDark: root.querySelector('[data-tb="themeDark"]'),
      toast: root.querySelector('[data-tb="toast"]'),
    };
    const cam = new Camera(svg, root.querySelector<SVGRectElement>('[data-tb="grid"]'), () => this.safeArea(root), gentle);
    this.B = {
      root,
      svg,
      masks: required<SVGDefsElement>(root, "masks"),
      layers: {
        hl: required<SVGGElement>(root, "layer-hl"),
        ink: required<SVGGElement>(root, "layer-ink"),
        qa: required<SVGGElement>(root, "layer-qa"),
        note: required<SVGGElement>(root, "layer-note"),
      },
      cls: opts.cls,
      ids: opts.ids,
      rng,
      paths: createPaths(rng),
      jobs: new Jobs(),
      cam,
      pen: new Pen(
        required<HTMLElement>(root, "pen"),
        root.querySelector<HTMLElement>('[data-tb="penPill"]'),
        cam,
        { write: opts.t("penWrite"), draw: opts.t("penDraw"), explain: opts.t("penExplain") },
        { on: opts.cls.penOn ?? "penOn", rest: opts.cls.penRest ?? "penRest" }
      ),
      uid: 0,
      gentle,
      lite: typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches,
    };
    this.laser = new Laser(root.querySelector<SVGGElement>('[data-tb="laser"]'), this.B);
    this.voice = new Voice(opts.lang, opts.voice !== false, (problem) => this.voiceProblem(problem));
    this.caption = new Caption(required(root, "cap"), this.cls.cap, this.cls.q, this.cls.who);
    this.wave = new Wave(Array.from(required(root, "wave").querySelectorAll<HTMLElement>("i")), required(root, "orb"), gentle);
    this.layout = new BoardLayout((src, size, maxW) => measure(this.B, src, size, maxW), { rule: this.t("ruleLabel"), question: this.t("questionLabel"), answer: this.t("questionTap") });
    const wave = this.wave;
    this.host = {
      voice: this.voice,
      caption: this.caption,
      lang: opts.lang,
      speed: opts.speed || 1,
      wordClass: this.cls.w,
      onClass: this.cls.on,
      kick: () => wave.kick(),
      onWord: (words, i) => this.laser.word(words, i, this.scene.spots),
      current: null,
    };
    this.wire();
    this.setTheme(opts.dark, false);
    this.caption.set(escapeHtml(this.t("capPreparing")));
    this.ui();
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    void this.boot(opts.handFamily);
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
      step: s.step,
      qa: s.qa !== null,
      listen: s.listen,
      think: s.think,
      beats: this.beats.length,
      streamEnded: this.streamEnded,
      failed: this.failed,
    };
  }

  // ───────────── boot, frame loop ─────────────

  private async boot(family: string): Promise<void> {
    try {
      if (typeof document !== "undefined" && document.fonts && typeof document.fonts.load === "function") {
        await Promise.race([document.fonts.load(`600 40px ${family}`), sleep(4000)]);
      }
    } catch {
      // A font that fails to load falls back to the stack in --hand.
    }
    if (this.destroyed) return;
    this.ready = true;
    this.B.cam.refresh(true);
    this.updateIdleCaption();
    this.ui();
  }

  private safeArea(root: HTMLElement): SafeArea {
    const r = root.getBoundingClientRect();
    const W = r.width || window.innerWidth;
    const H = r.height || window.innerHeight;
    const top = this.el.top.getBoundingClientRect().bottom - r.top + 4;
    const d = this.el.dock.getBoundingClientRect();
    const bot = H - (d.top - r.top) + 10;
    const side = W < 640 ? 8 : 26;
    return { W, H, x: side, y: top, w: W - side * 2, h: Math.max(140, H - top - bot) };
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
    const talking = narr !== null && !narr.done && !narr.held && !narr.ctx.clock.paused;
    this.wave.mode = s.listen ? "listen" : s.think || s.waiting || this.preparing() ? "think" : talking ? "talk" : "idle";
    this.wave.tick(now, dt);
    this.B.cam.step(dt);
    this.laser.tick(dt * speed);
    // The pen and its pill show while the lesson (or an answer) plays: writing, drawing, else explaining.
    const qa = s.qa;
    const live = qa ? !qa.paused && !s.listen && !s.think : s.started && !s.paused && !s.ended && !s.waiting;
    this.B.pen.tick(now, dt, live, talking);
    this.pillLabel();
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Stops the loop while the tab is hidden (the lesson is paused first). */
  suspend(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  wake(): void {
    if (this.destroyed || this.raf) return;
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private preparing(): boolean {
    return !this.state.started && !this.failed && !(this.ready && this.beats.length > 0);
  }

  refreshCamera(snap = false): void {
    this.B.cam.refresh(snap);
  }

  /** The lesson is running (a manual pan then only holds for 2.6 s). */
  isPlaying(): boolean {
    const s = this.state;
    return s.started && !s.paused && !s.ended && !s.qa;
  }

  // ───────────── chrome ─────────────

  private wire(): void {
    const { ttlBtn, menu, dots, pauseBtn, voiceBtn, micBtn, themeLight, themeDark } = this.el;
    const back = this.B.root.querySelector<HTMLElement>('[data-tb="backBtn"]');
    const next = this.B.root.querySelector<HTMLElement>('[data-tb="nextBtn"]');
    if (dots) {
      dots.innerHTML = [0, 1, 2, 3].map((i) => `<button type="button" data-step="${i}" aria-label="${escapeHtml(this.t("stepDot", { n: i + 1 }))}"></button>`).join("");
      dots.addEventListener("click", this.onDotClick);
    }
    ttlBtn?.addEventListener("click", this.onTitleClick);
    menu?.addEventListener("click", this.onMenuClick);
    document.addEventListener("click", this.onDocumentClick);
    back?.addEventListener("click", this.onBack);
    pauseBtn?.addEventListener("click", this.onPause);
    next?.addEventListener("click", this.onNext);
    micBtn?.addEventListener("click", this.onMic);
    voiceBtn?.addEventListener("click", this.onVoice);
    themeLight?.addEventListener("click", this.onThemeLight);
    themeDark?.addEventListener("click", this.onThemeDark);
  }

  private unwire(): void {
    const { ttlBtn, menu, dots, pauseBtn, voiceBtn, micBtn, themeLight, themeDark } = this.el;
    const back = this.B.root.querySelector<HTMLElement>('[data-tb="backBtn"]');
    const next = this.B.root.querySelector<HTMLElement>('[data-tb="nextBtn"]');
    dots?.removeEventListener("click", this.onDotClick);
    ttlBtn?.removeEventListener("click", this.onTitleClick);
    menu?.removeEventListener("click", this.onMenuClick);
    document.removeEventListener("click", this.onDocumentClick);
    back?.removeEventListener("click", this.onBack);
    pauseBtn?.removeEventListener("click", this.onPause);
    next?.removeEventListener("click", this.onNext);
    micBtn?.removeEventListener("click", this.onMic);
    voiceBtn?.removeEventListener("click", this.onVoice);
    themeLight?.removeEventListener("click", this.onThemeLight);
    themeDark?.removeEventListener("click", this.onThemeDark);
  }

  private readonly onDotClick = (e: Event): void => {
    const b = (e.target as Element | null)?.closest<HTMLElement>("button[data-step]");
    if (b) this.jumpToStep(Number(b.dataset.step));
  };
  private readonly onTitleClick = (e: Event): void => {
    e.stopPropagation();
    this.el.ttl?.classList.toggle(this.cls.open);
    this.el.ttlBtn?.setAttribute("aria-expanded", String(Boolean(this.el.ttl?.classList.contains(this.cls.open))));
  };
  private readonly onMenuClick = (e: Event): void => {
    const b = (e.target as Element | null)?.closest<HTMLButtonElement>("button[data-step]");
    if (!b || b.disabled) return;
    this.closeMenu();
    this.jumpToStep(Number(b.dataset.step));
  };
  private readonly onDocumentClick = (e: Event): void => {
    const target = e.target as Element | null;
    if (this.el.ttl && target && !this.el.ttl.contains(target)) this.closeMenu();
  };
  private readonly onBack = (): void => {
    if (this.state.started) void this.jumpTo(0, true);
    else this.start();
  };
  private readonly onPause = (): void => this.togglePlay();
  private readonly onNext = (): void => this.next();
  private readonly onMic = (): void => this.emit("mic", undefined);
  private readonly onVoice = (): void => this.toggleVoice();
  private readonly onThemeLight = (): void => this.setTheme(false);
  private readonly onThemeDark = (): void => this.setTheme(true);

  closeMenu(): boolean {
    if (!this.el.ttl || !this.el.ttl.classList.contains(this.cls.open)) return false;
    this.el.ttl.classList.remove(this.cls.open);
    this.el.ttlBtn?.setAttribute("aria-expanded", "false");
    return true;
  }

  /** Esc: closes the step menu, else cancels a running Q&A. False when there was nothing to close. */
  escape(): boolean {
    if (this.closeMenu()) return true;
    if (this.state.qa) {
      this.cancelQA();
      return true;
    }
    return false;
  }

  private stepAvailable(i: number): boolean {
    return this.ready && this.beats.some((b) => b.step >= i);
  }

  private ui(): void {
    const s = this.state;
    const t = this.t;
    const meta = this.meta;
    const step = Math.min(s.step, 3);
    if (this.el.ttlText) this.el.ttlText.textContent = meta ? meta.title : t("startPreparing");
    if (this.el.ttlSub) this.el.ttlSub.textContent = s.ended ? t("stepEnded") : meta ? t("stepOf", { n: step + 1, name: meta.outline[step] }) : "";
    if (this.el.dots) {
      Array.from(this.el.dots.children).forEach((node, i) => {
        const b = node as HTMLButtonElement;
        b.className = s.ended || i < step ? this.cls.done : i === step && s.started ? this.cls.cur : "";
        b.title = meta ? t("stepDotTitle", { n: i + 1, name: meta.outline[i] }) : t("stepDot", { n: i + 1 });
        b.disabled = !this.stepAvailable(i);
      });
    }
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
      vb.innerHTML = this.voice.enabled ? ICON.von : ICON.voff;
      vb.classList.toggle(this.cls.off, !this.voice.enabled);
      vb.title = this.voice.enabled ? t("voiceOffTitle") : t("voiceOnTitle");
      vb.setAttribute("aria-pressed", String(this.voice.enabled));
    }
    const mb = this.el.micBtn;
    if (mb) {
      mb.title = s.listen ? t("micStopTitle") : t("micTitle");
      (mb as HTMLButtonElement).disabled = !s.qa && !(this.ready && this.beats.length > 0);
    }
    this.renderMenu(step);
    this.emit("change", this.snapshot());
  }

  private renderMenu(current: number): void {
    const menu = this.el.menu;
    if (!menu) return;
    const meta = this.meta;
    const key = JSON.stringify([meta?.outline ?? null, current, [0, 1, 2, 3].map((i) => this.stepAvailable(i))]);
    if (key === this.menuKey) return;
    this.menuKey = key;
    menu.innerHTML = [0, 1, 2, 3]
      .map((i) => {
        const name = meta ? meta.outline[i] : this.t("stepDot", { n: i + 1 });
        const available = this.stepAvailable(i);
        const sub = available ? this.t("stepDot", { n: i + 1 }) : this.t("stepPending");
        return `<button type="button" role="menuitem" data-step="${i}" aria-current="${i === current}"${available ? "" : " disabled"}><span class="${this.cls.ck}">✓</span><span>${escapeHtml(name)}<small>${escapeHtml(sub)}</small></span></button>`;
      })
      .join("");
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
                  : t("pillStep", { n: s.step + 1 });
    if (label === this.lastLabel) return;
    this.lastLabel = label;
    this.el.plabel.innerHTML = `MedArt<small>${escapeHtml(label)}</small>`;
  }

  toast(message: string): void {
    const node = this.el.toast;
    if (!node) return;
    node.textContent = message;
    node.classList.add(this.cls.show);
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => node.classList.remove(this.cls.show), 2800);
  }

  private voiceProblem(problem: VoiceProblem): void {
    this.toast(problem === "not-allowed" ? this.t("voiceBlocked") : this.t("voiceMissing"));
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
    if (!hasTTS()) {
      if (enabled) this.toast(this.t("ttsMissing"));
      return;
    }
    if (this.voice.enabled === enabled) return;
    this.voice.enabled = enabled;
    this.host.current?.mute(!enabled);
    this.toast(enabled ? this.t("voiceOn") : this.t("voiceOff"));
    this.ui();
  }

  toggleVoice(): void {
    if (!hasTTS()) {
      this.toast(this.t("ttsMissing"));
      return;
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
    this.menuKey = "";
    this.ui();
  }

  pushBeat(beat: TableauBeat): void {
    if (this.streamEnded) return;
    this.beats.push(beat);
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

  // ───────────── runner ─────────────

  private clearBoard(): void {
    const { layers, masks, rng } = this.B;
    for (const key of ["hl", "ink", "qa"] as const) {
      layers[key].textContent = "";
      layers[key].style.opacity = "";
    }
    masks.textContent = "";
    rng.reset();
    this.boardsAside = 0;
    this.layout.reset();
    this.scene = createScene();
    this.laser.hide();
    this.state.cursor = 0;
    this.B.pen.reset();
    this.clearNotes();
  }

  /**
   * Cours au Tableau Live: the chapter goes on to its next board, and nothing is erased. The full board slides
   * aside intact, like a sliding blackboard (all it holds moves into a group shifted one board to the left), the
   * next one is laid out afresh in its place, and the chapter's last beat shows the whole big board.
   */
  private async turnBoard(ctx: Ctx): Promise<void> {
    const { hl, ink } = this.B.layers;
    const panes = [hl, ink].map((layer) => {
      const pane = document.createElementNS("http://www.w3.org/2000/svg", "g");
      while (layer.firstChild) pane.appendChild(layer.firstChild);
      layer.appendChild(pane);
      return pane;
    });
    const slide = (x: number) => {
      for (const pane of panes) pane.setAttribute("transform", `translate(${x.toFixed(1)} 0)`);
    };
    if (ctx.ff) slide(-BOARD_STRIDE);
    else await tween(ctx, 0.9, (e) => slide(-BOARD_STRIDE * e));
    this.boardsAside++;
    this.layout.reset();
    this.scene = createScene();
    this.laser.hide();
    this.B.pen.reset();
    // The student's notes were pinned to the board that just slid aside.
    this.clearNotes();
  }

  /** The whole big board: the boards slid aside, to the left, and the current one. */
  private wholeBoard(): Rect {
    const aside = this.boardsAside * BOARD_STRIDE;
    return { x: RG.ALL.x - aside, y: RG.ALL.y, w: RG.ALL.w + aside, h: RG.ALL.h };
  }

  private tableComplete = (fromIndex: number): boolean => {
    if (this.streamEnded) return true;
    for (let i = fromIndex; i < this.beats.length; i++) if (this.beats[i].step >= 3) return true;
    return false;
  };

  private async playBeat(ctx: Ctx, index: number): Promise<void> {
    const b = this.beats[index];
    const s = this.state;
    if (index > 0 && (b.board ?? 0) !== (this.beats[index - 1].board ?? 0)) await this.turnBoard(ctx);
    const plan = this.layout.planBeat(this.beats, index, this.tableComplete);
    // The lesson's title band is written over the first beat of the first board.
    const band = index === 0 && !b.board && this.meta ? this.layout.planTitle(this.meta.title, this.meta.subtitle) : null;
    if (band) plan.centers.push(band.title.y - 0.3 * band.title.size);
    const isLast = this.streamEnded && index === this.beats.length - 1;
    const firstOfStep = index === 0 || this.beats[index - 1].step !== b.step;
    if (plan.questionOnly) s.camReg = { r: RG.CD, ov: false };
    else if (isLast) s.camReg = { r: this.wholeBoard(), ov: true };
    else if (band && !b.ops.length) s.camReg = { r: RG.TA, ov: false };
    else if (!b.ops.length) s.camReg = firstOfStep && !b.board ? { r: baseRegion(b.step), ov: false } : s.camReg;
    else if (plan.keypointOnly) s.camReg = { r: RG.C, ov: false };
    else s.camReg = { r: b.board ? regionOf(plan.centers) : regionFor(b.step, plan.centers), ov: false };
    if (!s.qa) this.B.cam.setRegion(s.camReg.r, s.camReg.ov);
    const placed = band ? [band, ...plan.placed] : plan.placed;
    const drawing = (async () => {
      for (const p of placed) await drawPlaced(this.B, ctx, this.scene, p);
    })();
    await Promise.all([narrate(this.host, ctx, b.say), drawing]);
    if (!ctx.ff) await wait(ctx, 0.5);
  }

  private async runStep(ctx: Ctx, step: number): Promise<void> {
    const s = this.state;
    for (;;) {
      if (ctx.aborted) throw ABORT;
      const i = s.cursor;
      if (i >= this.beats.length && !this.streamEnded) {
        s.waiting = true;
        this.ui();
        try {
          await until(ctx, () => i < this.beats.length || this.streamEnded);
        } finally {
          s.waiting = false;
        }
        this.ui();
      }
      const b = this.beats[i];
      if (!b || b.step > step) return;
      await this.playBeat(ctx, i);
      s.cursor = i + 1;
    }
  }

  private async runFrom(step: number, gen: number): Promise<void> {
    const s = this.state;
    try {
      for (let k = step; k < 4; k++) {
        if (gen !== s.gen) return;
        s.step = k;
        s.ended = false;
        this.ui();
        s.ctx = new Ctx(this.clocks.lesson, this.B.jobs);
        await this.runStep(s.ctx, k);
      }
      if (gen === s.gen) this.finishLesson();
    } catch (error) {
      if (error !== ABORT) console.error("[tableau] runner", error);
    }
  }

  /** Everything the board holds, framed (the final overview). */
  private overview(): Rect {
    try {
      const bb = this.B.layers.ink.getBBox();
      if (bb.width > 80 && bb.height > 80) return { x: bb.x - 36, y: bb.y - 36, w: bb.width + 72, h: bb.height + 72 };
    } catch {
      // Not rendered (hidden tab): the whole grid.
    }
    return RG.ALL;
  }

  private finishLesson(): void {
    const s = this.state;
    s.ended = true;
    s.ctx = null;
    s.step = 3;
    s.camReg = { r: this.overview(), ov: true };
    if (!s.qa) {
      this.B.cam.setRegion(s.camReg.r, true);
      this.caption.set(escapeHtml(this.t("capFinished")));
    }
    if (this.truncated && !this.truncatedToastShown) {
      this.truncatedToastShown = true;
      this.toast(this.t("streamCut"));
    }
    this.ui();
    this.emit("ended", undefined);
  }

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
    if (gen !== s.gen || this.destroyed) return;
    this.clearBoard();
    s.ended = false;
    s.started = true;
    s.step = Math.min(k, 3);
    for (let i = 0; i < Math.min(k, 4); i++) await this.runStep(new Ctx(this.clocks.lesson, this.B.jobs, true), i);
    if (gen !== s.gen || this.destroyed) return;
    this.B.cam.manualUntil = 0;
    if (k >= 4) {
      this.finishLesson();
      this.setPaused(true);
      return;
    }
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
    if (!p) this.B.cam.manualUntil = 0;
    this.ui();
  }

  /** « Lancer l'explication »: called from the click handler, so the first utterance starts inside the gesture. */
  start(paused = false): void {
    if (this.state.started || !this.ready || !this.beats.length || this.destroyed) return;
    void this.jumpTo(0, !paused);
  }

  replay(): void {
    if (!this.ready || !this.beats.length) return;
    void this.jumpTo(0, true);
  }

  pause(): void {
    if (this.state.started && !this.state.ended) this.setPaused(true);
  }

  resume(): void {
    if (this.state.started && !this.state.ended) this.setPaused(false);
  }

  togglePlay(): void {
    const s = this.state;
    if (!s.started) return this.start();
    if (s.ended && !s.qa) return this.replay();
    this.setPaused(!(s.qa ? s.qa.paused : s.paused));
  }

  next(): void {
    const s = this.state;
    if (s.qa) return this.cancelQA();
    if (!s.started) return this.start();
    if (s.ended) return;
    if (s.ctx) {
      s.ctx.ff = true;
      if (this.host.current) this.host.current.finish(true);
    }
    if (s.paused) this.setPaused(false);
  }

  prev(): void {
    const s = this.state;
    if (!s.started) return;
    void this.jumpTo(s.ended ? 3 : Math.max(0, s.step - 1), true);
  }

  jumpToStep(step: number): void {
    if (!Number.isInteger(step) || step < 0 || step > 3 || !this.stepAvailable(step)) return;
    void this.jumpTo(step, true);
  }

  /** What the student has heard so far, for a mic question. */
  lessonContext(): { title: string; outline: string[]; spoken: string; step: number } {
    const heard = this.beats
      .slice(0, Math.min(this.beats.length, this.state.cursor + 1))
      .map((b) => b.say)
      .join(" ");
    return { title: this.meta?.title ?? "", outline: this.meta ? [...this.meta.outline] : [], spoken: heard.slice(-1500), step: Math.min(3, this.state.step) };
  }

  // ───────────── mic Q&A ─────────────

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

  /** Draws the answer next to the board while narrating it, then resumes the lesson. */
  async showAnswer(answer: TableauAnswer): Promise<void> {
    const s = this.state;
    const qa = s.qa;
    if (!qa) return;
    try {
      if (qa.typing) await qa.typing;
      if (s.qa !== qa) return;
      s.think = false;
      s.listen = false;
      this.el.pill.classList.remove(this.cls.listen);
      this.el.micBtn?.classList.remove(this.cls.on);
      this.ui();
      this.B.cam.setRegion(qaRect(answer));
      await fadeOut(qa.ctx, this.B.layers.qa);
      this.qaLog.push({ q: answer.q, say: answer.say });
      // A question asked in another language (Arabic, darja, English…) is answered in it, and read with its voice.
      this.voice.speakIn(answer.lang);
      try {
        await Promise.all([narrate(this.host, qa.ctx, answer.say), drawQA(this.B, qa.ctx, answer, this.t("questionPrefix"))]);
      } finally {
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
    this.B.cam.setRegion(s.camReg.r, s.camReg.ov);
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

  // ───────────── annotation tools (Dessiner / Effacer) ─────────────

  get drawMode(): boolean {
    return this.drawing;
  }

  setDrawMode(on: boolean): void {
    if (this.drawing === on) return;
    this.drawing = on;
    this.B.svg.classList.toggle(this.cls.pencil ?? "pencil", on);
    this.emitTools();
  }

  toggleDrawMode(): void {
    this.setDrawMode(!this.drawing);
  }

  /** A stroke of the student's was added to the annotation layer (input.ts). */
  noteAdded(): void {
    this.notes += 1;
    this.emitTools();
  }

  /** Effacer: the student's strokes go; the lesson's drawing stays. */
  clearNotes(): void {
    this.B.layers.note.textContent = "";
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
    if (this.host.current) this.host.current.finish(true);
    this.host.current = null;
    this.B.jobs.clear();
    cancelSpeech();
    this.voice.destroy();
    this.wave.destroy();
    window.clearTimeout(this.toastTimer);
    this.unwire();
    for (const key of Object.keys(this.listeners) as (keyof EventMap)[]) this.listeners[key].clear();
  }
}
