"use client";

import { useCallback, useSyncExternalStore } from "react";
import { onAccountLeft, presentAccount } from "@/lib/account-memory";
import { SLIDES_API } from "@/lib/feature-flags";
import { DECK_LANGUAGES, choiceOf, type DeckLanguage } from "@/lib/slides/languages";
import { forgetDeckInk } from "@/lib/slides/ink-storage";
import type { DeckMark, DeckView, SlidesStatus } from "@/lib/slides/types";
import { useLanguageStore } from "@/store/useLanguageStore";

/**
 * The slides of each course, as this tab knows them. They live outside the
 * panel: a deck goes on being made, and followed, while the student reads
 * another tile of the Studio or another course. The French and the English
 * slides of a course are two decks, followed apart. Emptied when the account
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
  readonly language: DeckLanguage;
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

const entries = new Map<string, Entry>();
const idOf = (courseId: number, language: DeckLanguage) => `${courseId}-${language}`;

onAccountLeft(() => {
  const left = Array.from(entries.values());
  const known = Array.from(shelves.values());
  entries.clear();
  shelves.clear();
  wish = null;
  for (const entry of left) {
    entry.gone = true;
    clearTimeout(entry.timer);
    entry.listeners.forEach((listener) => listener());
  }
  for (const shelf of known) {
    clearTimeout(shelf.timer);
    shelf.listeners.forEach((listener) => listener());
  }
});

function entryOf(courseId: number, language: DeckLanguage): Entry {
  const id = idOf(courseId, language);
  let entry = entries.get(id);
  if (!entry) {
    entry = { courseId, language, value: NOTHING_YET, listeners: new Set(), writing: false, drawing: null, asks: new Map(), turn: 0, gone: false };
    entries.set(id, entry);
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

const addressOf = ({ courseId, language }: Entry) => `${SLIDES_API}?courseId=${courseId}&language=${language}`;

/** Reads where the course's slides are. */
async function read(entry: Entry): Promise<void> {
  // The stream of a creation knows more than the storage does.
  if (entry.writing || entry.gone) return;
  clearTimeout(entry.timer);
  const turn = ++entry.turn;
  const answer = await ask(addressOf(entry), { cache: "no-store" });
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
    shelve(entry, current);
    if (running) watchShelf(entry.courseId);
  } else set(entry, { unreachable: true });
  follow(entry);
}

/** The same deck read again keeps its objects: the slides on screen are not drawn again for nothing. */
function same(before: DeckView | null, after: DeckView | null): DeckView | null {
  if (!before || !after || before.deck.deck_id !== after.deck.deck_id) return after;
  const images = JSON.stringify(before.images) === JSON.stringify(after.images) ? before.images : after.images;
  return images === before.images && before.sheet === after.sheet && before.at === after.at ? before : { ...after, deck: before.deck, images };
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

// ─── which decks a course has ──────────────────────────────────────────────

/** The finished decks of one course: what its tile and the list of results show. */
interface Shelf {
  decks: readonly DeckMark[];
  readonly listeners: Set<() => void>;
  /** Readings the server refused, one after the other. */
  refusals: number;
  timer?: ReturnType<typeof setTimeout>;
}

const NO_DECK: readonly DeckMark[] = [];
/** After a refusal: asked again a few times, further and further apart, never without end. */
const RETRY_MS = [5_000, 20_000, 60_000] as const;
const shelves = new Map<number, Shelf>();

function shelfOf(courseId: number): Shelf {
  let shelf = shelves.get(courseId);
  if (!shelf) shelves.set(courseId, (shelf = { decks: NO_DECK, listeners: new Set(), refusals: 0 }));
  return shelf;
}

function setShelf(shelf: Shelf, decks: readonly DeckMark[]): void {
  if (JSON.stringify(decks) === JSON.stringify(shelf.decks)) return;
  shelf.decks = decks;
  shelf.listeners.forEach((listener) => listener());
}

/** What has just been read, created or deleted in one language is known here at once. */
function shelve({ courseId, language }: Entry, view: DeckView | null): void {
  const shelf = shelfOf(courseId);
  setShelf(
    shelf,
    DECK_LANGUAGES.flatMap((choice): readonly DeckMark[] => {
      if (choice !== language) return shelf.decks.filter((mark) => choiceOf(mark.language) === choice);
      return view ? [{ deckId: view.deck.deck_id, language: view.deck.language, at: view.at }] : [];
    })
  );
}

async function readShelf(courseId: number): Promise<void> {
  const shelf = shelfOf(courseId);
  const before = shelf.decks;
  const answer = await ask(`${SLIDES_API}?courseId=${courseId}&list=1`, { cache: "no-store" });
  if (shelves.get(courseId) !== shelf) return;
  // Something was created or deleted meanwhile: this answer is older.
  if (shelf.decks !== before) return readShelf(courseId);
  if (answer?.success && Array.isArray(answer.data.decks)) setShelf(shelf, answer.data.decks as DeckMark[]);
  if (answer && !answer.success) {
    const again = RETRY_MS[shelf.refusals++];
    if (again !== undefined) watchShelf(courseId, again);
    return;
  }
  shelf.refusals = 0;
  if (!answer || answer.data.making) watchShelf(courseId);
}

/** A creation is under way, or nothing could be read: asked again while the course is open, unless this tab already follows the creation. */
function watchShelf(courseId: number, delay: number = POLL_MS): void {
  const shelf = shelfOf(courseId);
  clearTimeout(shelf.timer);
  if (shelf.listeners.size === 0) return;
  shelf.timer = setTimeout(() => {
    const followed = DECK_LANGUAGES.some((language) => {
      const entry = entries.get(idOf(courseId, language));
      return entry && (entry.writing || (entry.listeners.size > 0 && entry.value.status?.running));
    });
    if (followed) watchShelf(courseId);
    else void readShelf(courseId);
  }, delay);
}

/** The finished decks of a course, the French one first: read when the course opens, then kept up to date by what happens here. */
export function useSlidesDecks(courseId: number | null): readonly DeckMark[] {
  const subscribe = useCallback(
    (listener: () => void) => {
      if (courseId === null) return () => undefined;
      const shelf = shelfOf(courseId);
      shelf.listeners.add(listener);
      if (shelf.listeners.size === 1) {
        shelf.refusals = 0;
        void readShelf(courseId);
      }
      return () => {
        shelf.listeners.delete(listener);
        if (shelf.listeners.size === 0) clearTimeout(shelf.timer);
      };
    },
    [courseId]
  );
  return useSyncExternalStore(subscribe, () => (courseId === null ? NO_DECK : (shelves.get(courseId)?.decks ?? NO_DECK)), () => NO_DECK);
}

/** What the panel has to do with a deck as soon as it has it. */
export type DeckAct = "open" | "remove";
/** Past this, the student has moved on. */
const WISH_MS = 15_000;
let wish: { courseId: number; deckId: string; act: DeckAct; at: number } | null = null;

/** A deck chosen out of the panel: its language is selected, and the panel, once open, goes straight to it. */
export function callDeck(courseId: number, { deckId, language }: DeckMark, act: DeckAct): void {
  wish = { courseId, deckId, act, at: Date.now() };
  useLanguageStore.getState().setLanguage(choiceOf(language));
}

/** What was asked of this deck: told once. */
export function takeWish(courseId: number, deckId: string): DeckAct | null {
  if (!wish || wish.courseId !== courseId || wish.deckId !== deckId || Date.now() - wish.at > WISH_MS) return null;
  const { act } = wish;
  wish = null;
  return act;
}

// ─── what the panel does ───────────────────────────────────────────────────

export async function createSlides(courseId: number, language: DeckLanguage): Promise<void> {
  const entry = entryOf(courseId, language);
  if (entry.writing || entry.value.status?.current) return;
  // A course keeps the slides it has, and the server refuses to write them again: they are simply shown.
  if (shelfOf(courseId).decks.some((deck) => choiceOf(deck.language) === language)) return read(entry);
  entry.writing = true;
  entry.turn += 1;
  clearTimeout(entry.timer);
  set(entry, { error: null, status: { current: null, running: { deckId: "", startedAt: new Date().toISOString(), outlined: false, sheet: "pending" } } });
  const answer = await ask(SLIDES_API, post({ courseId, language }), (line) => {
    if (line.type !== "assets" || typeof line.deckId !== "string") return;
    setRunning(entry, { deckId: line.deckId, outlined: true, sheet: "drawing" });
    void drawSheet(entry, line.deckId);
  });
  entry.writing = false;
  if (entry.gone) return;
  // "exists": made meanwhile, in another tab. They are simply shown.
  if (answer && !answer.success && answer.data.code !== "exists") {
    set(entry, { error: answer.paywall ? null : (answer.error ?? "lost") });
    setRunning(entry, null);
  }
  await read(entry);
}

export async function deleteSlides(courseId: number, language: DeckLanguage): Promise<void> {
  const entry = entryOf(courseId, language);
  const deckId = entry.value.status?.current?.deck.deck_id;
  set(entry, { error: null });
  const answer = await ask(addressOf(entry), { method: "DELETE" });
  if (entry.gone) return;
  const account = presentAccount();
  if (!answer?.success) set(entry, { error: "undeleted" });
  else {
    if (account && deckId) forgetDeckInk(account, deckId);
    set(entry, { status: { running: null, current: null } });
    shelve(entry, null);
  }
  await read(entry);
}

export const refreshSlides = (courseId: number, language: DeckLanguage): Promise<void> => read(entryOf(courseId, language));

/** The slides of a course in one language: read again each time the tile opens, followed while it is on screen. */
export function useSlides(courseId: number, language: DeckLanguage): CourseSlides {
  const subscribe = useCallback(
    (listener: () => void) => {
      const entry = entryOf(courseId, language);
      entry.listeners.add(listener);
      void read(entry);
      return () => {
        entry.listeners.delete(listener);
        if (entry.listeners.size === 0) clearTimeout(entry.timer);
      };
    },
    [courseId, language]
  );
  return useSyncExternalStore(subscribe, () => entries.get(idOf(courseId, language))?.value ?? NOTHING_YET, () => NOTHING_YET);
}
