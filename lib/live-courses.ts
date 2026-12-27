"use client";

import { useCallback, useSyncExternalStore } from "react";
import { onAccountLeft } from "@/lib/account-memory";
import type { TableauLanguage } from "@/lib/ai/tableau/types";

/**
 * Cours au Tableau Live: what each course has saved, as this tab knows it.
 * Its tile, the Studio's list of results and its own panel all show this one
 * state. The server is asked when the course opens, each time the panel opens
 * and each time the board closes. Emptied when the account leaves.
 */

export interface LiveStatus {
  chapters: number;
  available: boolean;
  /** Per language: the chapters saved, and when the last one was written. */
  saved: Record<TableauLanguage, number>;
  at: Record<TableauLanguage, string | null>;
}

/** A course that can be watched again, in one language: one result of the Studio. */
export interface LiveMark {
  language: TableauLanguage;
  at: string | null;
}

export interface LiveCourse {
  /** The last answer of the server; null until it has given one. */
  status: LiveStatus | null;
  /** It could not answer the last time. */
  failed: boolean;
  marks: readonly LiveMark[];
}

interface Entry {
  value: LiveCourse;
  readonly listeners: Set<() => void>;
  /** Only the latest reading counts. */
  turn: number;
  /** Readings that failed, one after the other. */
  failures: number;
  /** The board was closed while the server was still writing a chapter: `at`, before that chapter is saved. */
  writing: { language: TableauLanguage; at: string | null; until: number } | null;
  timer?: ReturnType<typeof setTimeout>;
}

const LANGUAGES = ["fr", "en"] as const;
const NOTHING_YET: LiveCourse = { status: null, failed: false, marks: [] };
/** After a failure: asked again a few times, further and further apart, never without end. */
const RETRY_MS = [5_000, 20_000, 60_000] as const;
/** A chapter left on the way: asked again until it is saved, no longer than the server may take to write it. */
const WRITING_POLL_MS = 10_000;
const WRITING_MAX_MS = 5 * 60_000;

const entries = new Map<number, Entry>();

onAccountLeft(() => {
  const left = Array.from(entries.values());
  entries.clear();
  called = null;
  for (const entry of left) {
    clearTimeout(entry.timer);
    entry.listeners.forEach((listener) => listener());
  }
});

function entryOf(courseId: number): Entry {
  let entry = entries.get(courseId);
  if (!entry) entries.set(courseId, (entry = { value: NOTHING_YET, listeners: new Set(), turn: 0, failures: 0, writing: null }));
  return entry;
}

function set(entry: Entry, status: LiveStatus | null): void {
  const { value } = entry;
  const marks = status ? LANGUAGES.filter((language) => status.saved[language] > 0).map((language) => ({ language, at: status.at[language] })) : value.marks;
  // The same marks keep their identity: the page is not drawn again for nothing.
  entry.value = { status: status ?? value.status, failed: status === null, marks: JSON.stringify(marks) === JSON.stringify(value.marks) ? value.marks : marks };
  entry.listeners.forEach((listener) => listener());
}

async function ask(courseId: number): Promise<LiveStatus | null> {
  try {
    const response = await fetch(`/api/studio/live?courseId=${courseId}`, { cache: "no-store" });
    const data = (await response.json()) as { success?: boolean; chapters?: unknown; available?: unknown; saved?: Record<string, unknown>; at?: Record<string, unknown> } | null;
    if (!response.ok || !data?.success) return null;
    const saved = (language: TableauLanguage) => Number(data.saved?.[language]) || 0;
    const at = (language: TableauLanguage) => {
      const date = data.at?.[language];
      return typeof date === "string" ? date : null;
    };
    return { chapters: Number(data.chapters) || 0, available: data.available !== false, saved: { fr: saved("fr"), en: saved("en") }, at: { fr: at("fr"), en: at("en") } };
  } catch {
    return null;
  }
}

/** Asks the server what this course has saved. Null: it could not answer. */
export async function readLive(courseId: number): Promise<LiveStatus | null> {
  const entry = entryOf(courseId);
  clearTimeout(entry.timer);
  const turn = ++entry.turn;
  const status = await ask(courseId);
  if (entries.get(courseId) !== entry || turn !== entry.turn) return status;
  const { writing } = entry;
  if (writing && (Date.now() > writing.until || (status && status.at[writing.language] !== writing.at))) entry.writing = null;
  entry.failures = status ? 0 : entry.failures + 1;
  set(entry, status);
  const again = status ? (entry.writing ? WRITING_POLL_MS : undefined) : RETRY_MS[entry.failures - 1];
  if (again !== undefined && entry.listeners.size > 0) entry.timer = setTimeout(() => void readLive(courseId), again);
  return status;
}

/** The board was closed on a chapter the server goes on writing: the next readings wait for it. */
export function awaitLive(courseId: number, language: TableauLanguage): void {
  const entry = entryOf(courseId);
  entry.writing = { language, at: entry.value.status?.at[language] ?? null, until: Date.now() + WRITING_MAX_MS };
}

function follow(courseId: number, listener: () => void, onFirst?: () => void): () => void {
  const entry = entryOf(courseId);
  entry.listeners.add(listener);
  if (entry.listeners.size === 1) {
    entry.failures = 0;
    onFirst?.();
  }
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size === 0) clearTimeout(entry.timer);
  };
}

/** For the panel, which asks by itself each time it opens. */
export function useLiveCourse(courseId: number): LiveCourse {
  const subscribe = useCallback((listener: () => void) => follow(courseId, listener), [courseId]);
  return useSyncExternalStore(subscribe, () => entries.get(courseId)?.value ?? NOTHING_YET, () => NOTHING_YET);
}

/** The courses that can be watched again, the French one first: read when the course opens, then kept up to date by what happens here. */
export function useLiveMarks(courseId: number | null): readonly LiveMark[] {
  const subscribe = useCallback((listener: () => void) => (courseId === null ? () => undefined : follow(courseId, listener, () => void readLive(courseId))), [courseId]);
  const marks = () => (courseId === null ? undefined : entries.get(courseId)?.value.marks) ?? NOTHING_YET.marks;
  return useSyncExternalStore(subscribe, marks, () => NOTHING_YET.marks);
}

// ─── a course chosen in the list of results ────────────────────────────────

/** Past this, the student has moved on. */
const CALL_MS = 15_000;
let called: { courseId: number; language: TableauLanguage; at: number } | null = null;

/** The panel, once open, goes straight to this saved course. */
export function callLive(courseId: number, language: TableauLanguage): void {
  called = { courseId, language, at: Date.now() };
}

/** The language in which this course was just asked for, if it was. */
export function calledLive(courseId: number): TableauLanguage | null {
  return called && called.courseId === courseId && Date.now() - called.at < CALL_MS ? called.language : null;
}

export function endLiveCall(): void {
  called = null;
}
