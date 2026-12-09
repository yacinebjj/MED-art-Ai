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

export type { EngineOptions, EngineSnapshot, QaLogItem, ToolsState, Translate } from "./runner";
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
  jumpToStep(step: number): void;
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
  toast(message: string): void;
  /** Esc: closes the step menu, else cancels a running Q&A. False when there was nothing to close. */
  escape(): boolean;
  /** Closes the step menu; false when it was not open. */
  closeMenu(): boolean;
  snapshot(): EngineSnapshot;
  lessonContext(): { title: string; outline: string[]; spoken: string; step: number };
  qaLog(): QaLogItem[];
  refreshCamera(snap?: boolean): void;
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
    jumpToStep: (step) => engine.jumpToStep(step),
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
    toast: (message) => engine.toast(message),
    escape: () => engine.escape(),
    closeMenu: () => engine.closeMenu(),
    snapshot: () => engine.snapshot(),
    lessonContext: () => engine.lessonContext(),
    qaLog: () => engine.qaLog.slice(),
    refreshCamera: (snap) => engine.refreshCamera(snap),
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
