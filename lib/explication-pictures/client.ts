"use client";

import { startTransition, useEffect, useState } from "react";
import { onAccountLeft } from "@/lib/account-memory";
import { EXPLICATION_PICTURES_API, EXPLICATION_PICTURES_ENABLED } from "@/lib/feature-flags";
import { withoutMarkers, type LessonPicture } from "@/lib/explication-pictures/markers";
import { postJsonWithHeartbeat } from "@/lib/heartbeat-fetch";

/**
 * The illustrations of each lesson, as this tab knows them: ordered as soon
 * as the lesson is generated, followed while they are drawn, shown together
 * once they are all there. A lesson never waits for them: it is on screen
 * already, and whatever fails here leaves it as it is.
 */

export interface LessonPictures {
  pictures: readonly LessonPicture[];
  /** They are being drawn. */
  drawing: boolean;
  /** The A4 sheets of this lesson keep the text alone (sheetsKeepText below). */
  textSheets: boolean;
}

interface Entry {
  readonly lesson: string;
  /** Its folder on the server, once computed. */
  key: string | null;
  view: LessonPictures;
  readonly listeners: Set<() => void>;
  following: boolean;
  /** It has no picture, and nobody is about to draw any (a lesson generated before they existed): not asked again. */
  settled: boolean;
  /** The account left: what was still on its way is ignored. */
  gone: boolean;
}

const NOTHING: LessonPictures = { pictures: [], drawing: false, textSheets: false };
const POLL_MS = 7_000;
/** The server's own limit is 300 s; past this one, nobody is drawing any more. */
const FOLLOW_MS = 390_000;
const JOB_MS = 310_000;
const READ_MS = 20_000;
const MAX_MISSES = 3;
const MAX_ASKS = 2;

/** By the text of the lesson. */
const entries = new Map<string, Entry>();

onAccountLeft(() => {
  const left = Array.from(entries.values());
  entries.clear();
  for (const entry of left) {
    entry.gone = true;
    entry.view = NOTHING;
    entry.listeners.forEach((listener) => listener());
  }
});

function entryOf(lesson: string): Entry {
  let entry = entries.get(lesson);
  if (!entry) entries.set(lesson, (entry = { lesson, key: null, view: NOTHING, listeners: new Set(), following: false, settled: false, gone: false }));
  return entry;
}

function show(entry: Entry, change: Partial<LessonPictures>): void {
  if (entry.gone) return;
  entry.view = { ...entry.view, ...change };
  entry.listeners.forEach((listener) => listener());
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The lesson's folder on the server (lessonKey, lib/explication-pictures/store.ts). */
async function keyOf(lesson: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(lesson));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Where the pictures are. Null: no answer this time. */
async function read(key: string): Promise<{ state: string; pictures: LessonPicture[] } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), READ_MS);
  try {
    const response = await fetch(`${EXPLICATION_PICTURES_API}?lesson=${key}`, { cache: "no-store", signal: controller.signal });
    const body = (await response.json()) as { success?: boolean; state?: string; pictures?: LessonPicture[] };
    return body.success === true && typeof body.state === "string" ? { state: body.state, pictures: Array.isArray(body.pictures) ? body.pictures : [] } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ─── the A4 sheets ─────────────────────────────────────────────────────────

/**
 * On the A4 sheets (components/reader/DocumentReader.tsx), notes are written
 * at fixed places: pictures coming in above them would slide them off their
 * words. The sheets of a lesson take its pictures while nothing is written on
 * them yet, and it is remembered; sheets already in use without pictures keep
 * the text alone. The lesson itself always shows them.
 */
function sheetsKeepText(courseId: number, key: string | null): boolean {
  const open = document.querySelector("[data-medart-reader]") !== null;
  try {
    const mark = `medart:a4-pictures:${courseId}`;
    if (key === null || window.localStorage.getItem(mark) === key) return false;
    const inUse = open || Object.keys(window.localStorage).some((name) => name.startsWith("medart:annot:") && name.includes(`:explication:${courseId}:`));
    if (!inUse) window.localStorage.setItem(mark, key);
    return inUse;
  } catch {
    // Storage blocked: only what is being written right now can be in the way.
    return open;
  }
}

// ─── following ─────────────────────────────────────────────────────────────

/** Finds the pictures of a lesson, orders the ones nobody draws yet, and comes back while they are drawn. */
async function follow(entry: Entry, courseId: number): Promise<void> {
  if (entry.following || entry.settled || entry.gone || entry.view.pictures.length > 0) return;
  entry.following = true;
  try {
    const key = (entry.key ??= await keyOf(entry.lesson));
    const until = Date.now() + FOLLOW_MS;
    let misses = 0;
    let asks = 0;
    while (!entry.gone && Date.now() < until) {
      const found = await read(key);
      if (found?.state === "ready") return show(entry, { pictures: found.pictures, drawing: false });
      if (found && found.state !== "pending" && found.state !== "drawing") {
        entry.settled = true;
        return;
      }
      if (!found && ++misses === MAX_MISSES) return;
      if (found) show(entry, { drawing: true });
      if (found?.state === "pending") {
        if (++asks > MAX_ASKS) return;
        // Held open while the sheet is drawn. What came of it, the next reading says.
        await postJsonWithHeartbeat(EXPLICATION_PICTURES_API, { courseId }, JOB_MS);
        continue;
      }
      // Somebody else draws them: followed as long as the lesson is open.
      if (entry.listeners.size === 0) return;
      await wait(POLL_MS);
    }
  } catch {
    // No way to compute the key here (an insecure page): the lesson stays text.
  } finally {
    entry.following = false;
    if (entry.view.drawing) show(entry, { drawing: false });
  }
}

/** A lesson has just been generated: its pictures are ordered at once, whether or not it is on screen. */
export function orderLessonPictures(courseId: number, lesson: unknown): void {
  if (!EXPLICATION_PICTURES_ENABLED || typeof lesson !== "string" || !lesson) return;
  const entry = entryOf(withoutMarkers(lesson));
  entry.settled = false;
  void follow(entry, courseId);
}

/** The pictures of the lesson on screen. Without a course (a lesson still being written, a demo), nothing is asked. */
export function useLessonPictures(courseId: number | undefined, lesson: string): LessonPictures {
  const [shown, setShown] = useState({ lesson, view: entries.get(lesson)?.view ?? NOTHING });
  useEffect(() => {
    if (!EXPLICATION_PICTURES_ENABLED || courseId === undefined || !lesson) return;
    const entry = entryOf(lesson);
    // A long lesson is on screen: its pictures come in between two frames, never in one block.
    const update = () => {
      const view = { ...entry.view, textSheets: entry.view.pictures.length > 0 && sheetsKeepText(courseId, entry.key) };
      startTransition(() => setShown({ lesson, view }));
    };
    entry.listeners.add(update);
    update();
    void follow(entry, courseId);
    return () => {
      entry.listeners.delete(update);
    };
  }, [courseId, lesson]);
  return shown.lesson === lesson ? shown.view : (entries.get(lesson)?.view ?? NOTHING);
}
