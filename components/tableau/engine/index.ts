import { Engine, type EngineOptions, type EngineSnapshot, type QaLogItem, type ToolsState, type Translate } from "./runner";
import { attachInput, type InputHooks } from "./input";
import type { TableauAnswer, TableauBeat, TableauMeta } from "@/lib/ai/tableau/types";

/**
 * createTableauEngine(root, opts): the framework-agnostic board. React renders
 * the static shell (nodes marked data-tb="…"); the engine drives them
 * imperatively, with one requestAnimationFrame loop and no per-frame React
 * state. It emits low-frequency events only: change, mic, theme, ended,
 * tools (Dessiner / Effacer) and ask (the closing question was tapped).
 */

export type { EngineOptions, EngineSnapshot, QaLogItem, SoundNotice, ToolsState, Translate } from "./runner";
export type { InputHooks } from "./input";
export type { ClassMap, BoardIds } from "./board";

export interface TableauEngine {
  setMeta(meta: TableauMeta): void;
  pushBeat(beat: TableauBeat): void;
  endStream(info?: { truncated?: boolean }): void;
  fail(message: string): void;
  start(paused?: boolean): void;
  pause(): void;
  resume(): void;
  togglePlay(): void;
  next(): void;
  prev(): void;
  replay(): void;
  showAnswer(answer: TableauAnswer): Promise<void>;
  qaListen(mic?: boolean): boolean;
  qaThinking(): void;
  qaHeard(text: string): Promise<void>;
  qaScripted(answer: TableauAnswer): Promise<void>;
  qaFail(message: string): void;
  qaActive(): boolean;
  cancelQA(): void;
  setMicStream(stream: MediaStream | null): void;
  setTheme(dark: boolean, persist?: boolean): void;
  setVoice(enabled: boolean): void;
  /** Inside a tap whose answer is read later: the browser then lets it be heard. */
  allowSound(): void;
  /** « Activer le son », « Réessayer », « Reprendre ». */
  soundOn(): void;
  /** « Pas de son ? » / « Autre voix »: between the device's voice and the backup one. */
  switchVoice(): void;
  /** What the board said about its sound was read. */
  soundOk(): void;
  toast(message: string): void;
  /** Back from a picture seen closely. False when the page has its own size. */
  zoomOut(): boolean;
  snapshot(): EngineSnapshot;
  lessonContext(): { title: string; parts: string[]; spoken: string };
  qaLog(): QaLogItem[];
  /** The bars around the board changed: it is measured again. */
  refresh(): void;
  /** Dessiner: the student annotates the board with a finger or the mouse. */
  setDrawMode(on: boolean): void;
  toggleDrawMode(): void;
  /** Effacer: the student's annotations go. */
  clearNotes(): void;
  tools(): ToolsState;
  on: Engine["on"];
  destroy(): void;
}

export function createTableauEngine(root: HTMLElement, opts: EngineOptions, hooks: InputHooks): TableauEngine {
  const engine = new Engine(root, opts);
  const offMic = engine.on("mic", () => hooks.onMic());
  const detach = attachInput(engine, hooks);
  let destroyed = false;
  return {
    setMeta: (meta) => engine.setMeta(meta),
    pushBeat: (beat) => engine.pushBeat(beat),
    endStream: (info) => engine.endStream(info),
    fail: (message) => engine.fail(message),
    start: (paused) => engine.start(paused),
    pause: () => engine.pause(),
    resume: () => engine.resume(),
    togglePlay: () => engine.togglePlay(),
    next: () => engine.next(),
    prev: () => engine.prev(),
    replay: () => engine.replay(),
    showAnswer: (answer) => engine.showAnswer(answer),
    qaListen: (mic) => engine.qaListen(mic),
    qaThinking: () => engine.qaThinking(),
    qaHeard: (text) => engine.qaHeard(text),
    qaScripted: (answer) => engine.qaScripted(answer),
    qaFail: (message) => engine.qaFail(message),
    qaActive: () => engine.qaActive(),
    cancelQA: () => engine.cancelQA(),
    setMicStream: (stream) => engine.setMicStream(stream),
    setTheme: (dark, persist) => engine.setTheme(dark, persist),
    setVoice: (enabled) => engine.setVoice(enabled),
    allowSound: () => engine.allowSound(),
    soundOn: () => engine.soundOn(),
    switchVoice: () => engine.switchVoice(),
    soundOk: () => engine.soundOk(),
    toast: (message) => engine.toast(message),
    zoomOut: () => engine.zoomOut(),
    snapshot: () => engine.snapshot(),
    lessonContext: () => engine.lessonContext(),
    qaLog: () => engine.qaLog.slice(),
    refresh: () => engine.refresh(),
    setDrawMode: (on) => engine.setDrawMode(on),
    toggleDrawMode: () => engine.toggleDrawMode(),
    clearNotes: () => engine.clearNotes(),
    tools: () => engine.tools(),
    on: (event, cb) => engine.on(event, cb),
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      offMic();
      detach();
      engine.destroy();
    },
  };
}
