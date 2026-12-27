"use client";

import { useCallback, useSyncExternalStore } from "react";
import { onAccountLeft, presentAccount } from "@/lib/account-memory";
import { SLIDES_API } from "@/lib/feature-flags";
import type { SlidesLanguage } from "@/lib/slides/constants";
import { forgetDeckInk } from "@/lib/slides/ink-storage";
import type { DeckView, SlidesStatus } from "@/lib/slides/types";

/**
 * The slides of each course, as this tab knows them. They live outside the
 * panel: a deck goes on being made, and followed, while the student reads
 * another tile of the Studio or another course. Emptied when the account
 * leaves.
 */

export interface CourseSlides {
  /** Null until the server has answered. */
  status: SlidesStatus | null;
  /** The last reading failed: what is shown, if anything, may be old. */
  unreachable: boolean;
  /** What the student has to be told about the last creation or deletion: the server's own words, or "lost" / "undeleted" when it had none. */
  error: string | null;
}

interface Entry {
  readonly courseId: number;
  value: CourseSlides;
  readonly listeners: Set<() => void>;
  /** A creation started here is being streamed. */
  writing: boolean;
  /** The deck whose sheet this tab is waiting for. */
  drawing: string | null;
  /** How many times this tab asked for the sheet of each deck. */
  readonly asks: Map<string, number>;
  /** Only the latest reading counts. */
  turn: number;
  timer?: ReturnType<typeof setTimeout>;
  /** The account left: what was still on its way is ignored. */
  gone: boolean;
}

const NOTHING_YET: CourseSlides = { status: null, unreachable: false, error: null };
const POLL_MS = 7_000;
/** The server writes a line every 15 s: past this, the connection is dead. */
const SILENCE_MS = 45_000;
const MAX_SHEET_ASKS = 3;

const entries = new Map<number, Entry>();

onAccountLeft(() => {
  const left = Array.from(entries.values());
  entries.clear();
  for (const entry of left) {
    entry.gone = true;
    clearTimeout(entry.timer);
    entry.listeners.forEach((listener) => listener());
  }
});

function entryOf(courseId: number): Entry {
  let entry = entries.get(courseId);
  if (!entry) {
    entry = { courseId, value: NOTHING_YET, listeners: new Set(), writing: false, drawing: null, asks: new Map(), turn: 0, gone: false };
    entries.set(courseId, entry);
  }
  return entry;
}

function set(entry: Entry, change: Partial<CourseSlides>): void {
  if (entry.gone) return;
  entry.value = { ...entry.value, ...change };
  entry.listeners.forEach((listener) => listener());
}

function setRunning(entry: Entry, change: Partial<NonNullable<SlidesStatus["running"]>> | null): void {
  const { status } = entry.value;
  if (!status) return;
  const running = change === null || !status.running ? null : { ...status.running, ...change };
  set(entry, { status: { ...status, running } });
}

// ─── requests ──────────────────────────────────────────────────────────────

interface Answer {
  success: boolean;
  /** The server's own words, when it had some. */
  error: string | null;
  /** The paywall opened by itself (PaywallProvider): nothing to add. */
  paywall: boolean;
  data: Record<string, unknown>;
}

const answerOf = (data: Record<string, unknown> | null, ok: boolean, paywall = false): Answer => ({
  success: ok && data?.success === true,
  error: typeof data?.error === "string" ? data.error : null,
  paywall,
  data: data ?? {},
});

const post = (body: Record<string, unknown>): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** The answer to a request: plain JSON, or the last line of a job's stream. Null: the connection was lost, nobody knows yet. */
async function ask(url: string, init: RequestInit, onLine?: (line: Record<string, unknown>) => void): Promise<Answer | null> {
  const controller = new AbortController();
  let silence = setTimeout(() => controller.abort(), SILENCE_MS);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.body || !response.headers.get("Content-Type")?.includes("ndjson")) {
      return answerOf(await response.json().catch(() => null), response.ok, response.headers.has("x-medart-paywall"));
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let rest = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return null;
      clearTimeout(silence);
      silence = setTimeout(() => controller.abort(), SILENCE_MS);
      const lines = (rest + decoder.decode(value, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const text of lines) {
        if (!text.trim()) continue;
        const line = JSON.parse(text) as Record<string, unknown>;
        if (line.type === "result") return answerOf(line, true);
        onLine?.(line);
      }
    }
  } catch {
    return null;
  } finally {
    clearTimeout(silence);
  }
}

/** Reads where the course's slides are. */
async function read(entry: Entry): Promise<void> {
  // The stream of a creation knows more than the storage does.
  if (entry.writing || entry.gone) return;
  clearTimeout(entry.timer);
  const turn = ++entry.turn;
  const answer = await ask(`${SLIDES_API}?courseId=${entry.courseId}`, { cache: "no-store" });
  if (entry.gone || turn !== entry.turn) return;
  if (answer?.success) {
    const { running, current: found } = answer.data as unknown as SlidesStatus;
    const before = entry.value.status;
    const current = same(before?.current ?? null, found);
    // A creation followed from afar ended, and its deck is not there.
    const lost = before?.running && !running && current?.deck.deck_id === before.current?.deck.deck_id;
    // Nobody could draw this sheet, and this tab will not ask again: the slides show their own diagrams.
    const undrawn = current?.sheet === "pending" && !canAsk(entry, current.deck.deck_id);
    set(entry, { status: { running, current: undrawn ? { ...current, sheet: "failed" } : current }, unreachable: false, ...(lost ? { error: "lost" } : {}) });
  } else set(entry, { unreachable: true });
  follow(entry);
}

/** The same deck read again keeps its objects: the slides on screen are not drawn again for nothing. */
function same(before: DeckView | null, after: DeckView | null): DeckView | null {
  if (!before || !after || before.deck.deck_id !== after.deck.deck_id) return after;
  const images = JSON.stringify(before.images) === JSON.stringify(after.images) ? before.images : after.images;
  return images === before.images && before.sheet === after.sheet ? before : { deck: before.deck, sheet: after.sheet, images };
}

/** Asks for the sheet nobody draws yet, and comes back for what is being made elsewhere. */
function follow(entry: Entry): void {
  const { status } = entry.value;
  if (!status || entry.gone || entry.listeners.size === 0) return;
  const { running, current } = status;
  if (running?.outlined && running.sheet === "pending") void drawSheet(entry, running.deckId);
  else if (current?.sheet === "pending") void drawSheet(entry, current.deck.deck_id);
  // The sheet this tab asked for itself will say when it is there.
  const undrawn = (current?.sheet === "drawing" || current?.sheet === "pending") && entry.drawing !== current.deck.deck_id;
  if (running || undrawn) comeBack(entry);
}

function comeBack(entry: Entry): void {
  clearTimeout(entry.timer);
  if (entry.listeners.size > 0 && !entry.writing && !entry.gone) entry.timer = setTimeout(() => void read(entry), POLL_MS);
}

const canAsk = (entry: Entry, deckId: string) => (entry.asks.get(deckId) ?? 0) < MAX_SHEET_ASKS;

/** The one illustration sheet of a deck. The server gives it to the first request only, whoever asks. */
async function drawSheet(entry: Entry, deckId: string): Promise<void> {
  if (entry.drawing === deckId || !canAsk(entry, deckId)) return;
  entry.asks.set(deckId, (entry.asks.get(deckId) ?? 0) + 1);
  entry.drawing = deckId;
  const answer = await ask(`${SLIDES_API}/images`, post({ courseId: entry.courseId, deckId }));
  if (entry.drawing === deckId) entry.drawing = null;
  const sheet = answer?.data.sheet;
  if (entry.value.status?.running?.deckId === deckId && (sheet === "ready" || sheet === "failed")) setRunning(entry, { sheet });
  if (answer?.success) await read(entry);
  else comeBack(entry);
}

// ─── what the panel does ───────────────────────────────────────────────────

export async function createSlides(courseId: number, language: SlidesLanguage, ui: "fr" | "en"): Promise<void> {
  const entry = entryOf(courseId);
  if (entry.writing) return;
  entry.writing = true;
  entry.turn += 1;
  clearTimeout(entry.timer);
  const previous = entry.value.status?.current ?? null;
  set(entry, { error: null, status: { current: previous, running: { deckId: "", language, startedAt: new Date().toISOString(), outlined: false, sheet: "pending" } } });
  const answer = await ask(SLIDES_API, post({ courseId, language, ui }), (line) => {
    if (line.type !== "assets" || typeof line.deckId !== "string") return;
    setRunning(entry, { deckId: line.deckId, outlined: true, sheet: "drawing" });
    void drawSheet(entry, line.deckId);
  });
  entry.writing = false;
  if (entry.gone) return;
  if (answer && !answer.success) {
    set(entry, { error: answer.paywall ? null : (answer.error ?? "lost") });
    setRunning(entry, null);
  }
  const account = presentAccount();
  // The server keeps one deck a course: the strokes of the one it replaced go with it.
  if (answer?.success && previous && account) forgetDeckInk(account, previous.deck.deck_id);
  await read(entry);
}

export async function deleteSlides(courseId: number): Promise<void> {
  const entry = entryOf(courseId);
  const deckId = entry.value.status?.current?.deck.deck_id;
  set(entry, { error: null });
  const answer = await ask(`${SLIDES_API}?courseId=${courseId}`, { method: "DELETE" });
  if (entry.gone) return;
  const account = presentAccount();
  if (!answer?.success) set(entry, { error: "undeleted" });
  else {
    if (account && deckId) forgetDeckInk(account, deckId);
    set(entry, { status: { running: null, current: null } });
  }
  await read(entry);
}

export const refreshSlides = (courseId: number): Promise<void> => read(entryOf(courseId));

/** The slides of a course: read again each time the tile opens, followed while it is on screen. */
export function useSlides(courseId: number): CourseSlides {
  const subscribe = useCallback(
    (listener: () => void) => {
      const entry = entryOf(courseId);
      entry.listeners.add(listener);
      void read(entry);
      return () => {
        entry.listeners.delete(listener);
        if (entry.listeners.size === 0) clearTimeout(entry.timer);
      };
    },
    [courseId]
  );
  return useSyncExternalStore(subscribe, () => entries.get(courseId)?.value ?? NOTHING_YET, () => NOTHING_YET);
}
