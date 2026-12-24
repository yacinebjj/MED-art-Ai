"use client";

import { TABLEAU_BOARD, type TableauAnswer, type TableauBeat, type TableauLanguage, type TableauMeta, type TableauStreamEvent } from "@/lib/ai/tableau/types";
import type { NarrationQA } from "@/lib/ai/tableau/narration";
import { notifyUsageChanged } from "@/hooks/useUsage";

/**
 * One Mode Tableau lesson on the client: the POST /api/tableau NDJSON stream,
 * buffered so the overlay (lazy-loaded) can attach at any time and replay
 * what already arrived. A finished lesson is kept in an in-memory Map for the
 * tab session only (never localStorage, never the DB): « Revoir au tableau »
 * replays it with no request and no quota.
 */

export type TableauSurface = "dashboard" | "workspace";
export type TableauFixture = "ic" | "ph";

export interface TableauLessonRequest {
  question: string;
  surface: TableauSurface;
  language: TableauLanguage;
  history?: { role: "user" | "assistant"; content: string }[];
  slug?: string;
  sourceCourseIds?: unknown[];
  selectedText?: string;
  fixture?: TableauFixture;
}

/** Cours au Tableau Live: one chapter of the student's Studio course (app/api/studio/live/route.ts). */
export interface TableauCourseRequest {
  courseId: number;
  language: TableauLanguage;
  /** 0-based. */
  chapter: number;
  /** First chapter only: a new version of the whole course (one Studio generation). */
  regenerate?: boolean;
}

/** Why the lesson route refused to start (nothing was reserved, or it was given back). */
export interface TableauBlocked {
  status: number;
  message: string;
  /** The paywall opened (the PaywallProvider's fetch wrapper reacts to the header). */
  paywall: boolean;
  /** A paid account's daily cap: when it comes back. */
  resetsAt: string | null;
  /** The feature is not set up on the server yet (migration not run). */
  unavailable: boolean;
}

export type TableauSessionEvent =
  | { type: "meta"; meta: TableauMeta }
  | { type: "beat"; beat: TableauBeat }
  | { type: "done"; truncated: boolean }
  /** The stream failed. With beats already delivered, the lesson ends with what arrived. */
  | { type: "error"; message: string; retryable: boolean }
  | { type: "blocked"; blocked: TableauBlocked };

export interface TableauCachedLesson {
  meta: TableauMeta;
  beats: TableauBeat[];
  /** Fixture lessons answer mic questions with the prototype's scripted Q&A. */
  fixture: TableauFixture | null;
}

/** What app/api/tableau/route.ts accepts and reads: the question, and the last turns of the Dashboard conversation. */
export const TABLEAU_QUESTION_MAX_CHARS = 600;
const HISTORY_TURNS = 4;
const HISTORY_TURN_CHARS = 500;

/** `board`: which lessons this page can play — the server never starts one for a page opened before an update. */
function requestBody(request: TableauLessonRequest): TableauLessonRequest & { board: number } {
  const history = request.history
    ?.slice(-HISTORY_TURNS)
    .map((turn) => ({ role: turn.role, content: turn.content.trim().slice(0, HISTORY_TURN_CHARS) }))
    .filter((turn) => turn.content);
  return {
    ...request,
    question: request.question.trim().slice(0, TABLEAU_QUESTION_MAX_CHARS),
    ...(history ? { history } : {}),
    ...(request.selectedText ? { selectedText: request.selectedText.slice(0, 1000) } : {}),
    ...(request.sourceCourseIds ? { sourceCourseIds: request.sourceCourseIds.slice(0, 50) } : {}),
    board: TABLEAU_BOARD,
  };
}

const REPLAY_LIMIT = 12;
const replayCache = new Map<string, TableauCachedLesson>();

export function getCachedLesson(key: string | null | undefined): TableauCachedLesson | null {
  return key ? replayCache.get(key) ?? null : null;
}

export function hasCachedLesson(key: string | null | undefined): boolean {
  return Boolean(key && replayCache.has(key));
}

function cacheLesson(key: string, lesson: TableauCachedLesson): void {
  replayCache.delete(key);
  replayCache.set(key, lesson);
  while (replayCache.size > REPLAY_LIMIT) {
    const oldest = replayCache.keys().next().value;
    if (oldest === undefined) break;
    replayCache.delete(oldest);
  }
}

let seq = 0;
function newKey(): string {
  seq += 1;
  return `tb-${Date.now().toString(36)}-${seq.toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

type Listener = (event: TableauSessionEvent) => void;

export interface TableauSessionText {
  connectionLost: string;
  lessonFailed: string;
}

export class TableauSession {
  /** Replay-cache key, also stored on the chat message (« Revoir au tableau »). */
  readonly key: string;
  readonly language: TableauLanguage;
  readonly fixture: TableauFixture | null;
  /** Context for mic questions (the workspace's course). */
  readonly slug: string | undefined;
  readonly sourceCourseIds: unknown[] | undefined;
  /** The scripted Q&A of a fixture lesson (loaded with the fixture). */
  scriptedAnswers: TableauAnswer[] = [];
  meta: TableauMeta | null = null;
  readonly beats: TableauBeat[] = [];
  /** The questions answered on the board, in order (kept with the lesson in the chat). */
  readonly qa: NarrationQA[] = [];
  finished = false;
  private readonly log: TableauSessionEvent[] = [];
  private readonly listeners = new Set<Listener>();
  private readonly abortController = new AbortController();
  private onSettledCbs: ((session: TableauSession) => void)[] = [];

  private constructor(options: { key?: string; language: TableauLanguage; fixture: TableauFixture | null; slug?: string; sourceCourseIds?: unknown[] }) {
    this.key = options.key ?? newKey();
    this.language = options.language;
    this.fixture = options.fixture;
    this.slug = options.slug;
    this.sourceCourseIds = options.sourceCourseIds;
  }

  /** Starts the request right away (inside the send handler), before the overlay chunk has loaded. */
  static start(request: TableauLessonRequest, text: TableauSessionText): TableauSession {
    const session = new TableauSession({ language: request.language, fixture: request.fixture ?? null, slug: request.slug, sourceCourseIds: request.sourceCourseIds });
    if (request.fixture) void session.loadScripted(request.fixture);
    void session.run("/api/tableau", requestBody(request), text);
    return session;
  }

  /** One chapter of a Studio course: a saved chapter replays at no cost, a new one streams as it is written. */
  static startCourse(request: TableauCourseRequest, text: TableauSessionText): TableauSession {
    const session = new TableauSession({ language: request.language, fixture: null });
    void session.run("/api/studio/live", request, text);
    return session;
  }

  /** A finished lesson from the replay cache: no request, no quota. */
  static replay(key: string): TableauSession | null {
    const cached = replayCache.get(key);
    if (!cached) return null;
    const session = new TableauSession({ key, language: cached.meta.lang, fixture: cached.fixture });
    session.meta = cached.meta;
    session.log.push({ type: "meta", meta: cached.meta });
    for (const beat of cached.beats) {
      session.beats.push(beat);
      session.log.push({ type: "beat", beat });
    }
    session.log.push({ type: "done", truncated: false });
    session.finished = true;
    if (cached.fixture) void session.loadScripted(cached.fixture);
    return session;
  }

  /** Replays everything received so far, then streams what comes next. */
  subscribe(listener: Listener): () => void {
    for (const event of this.log.slice()) listener(event);
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Called once the stream has ended, whatever the outcome (the chat message uses it). */
  onSettled(cb: (session: TableauSession) => void): void {
    if (this.finished) cb(this);
    else this.onSettledCbs.push(cb);
  }

  /** Closing the board cancels the request (and the server stops the model). */
  abort(): void {
    this.abortController.abort();
  }

  get aborted(): boolean {
    return this.abortController.signal.aborted;
  }

  /** An answer shown on the board: recorded as it arrives, so closing mid-answer keeps it. */
  recordAnswer(answer: { q: string; say: string }): void {
    const q = answer.q.trim();
    const say = answer.say.trim();
    if (q && say) this.qa.push({ q, say });
  }

  private emit(event: TableauSessionEvent): void {
    this.log.push(event);
    if (event.type === "meta") this.meta = event.meta;
    else if (event.type === "beat") this.beats.push(event.beat);
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(event);
      } catch (error) {
        console.error("[tableau] session listener", error);
      }
    }
  }

  private settle(): void {
    if (this.finished) return;
    this.finished = true;
    const cbs = this.onSettledCbs;
    this.onSettledCbs = [];
    for (const cb of cbs) {
      try {
        cb(this);
      } catch (error) {
        console.error("[tableau] session settled", error);
      }
    }
  }

  private async loadScripted(fixture: TableauFixture): Promise<void> {
    try {
      const { TABLEAU_FIXTURES } = await import("@/lib/ai/tableau/fixtures");
      this.scriptedAnswers = TABLEAU_FIXTURES[fixture].answers;
    } catch {
      this.scriptedAnswers = [];
    }
  }

  private async run(url: string, body: unknown, text: TableauSessionText): Promise<void> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: this.abortController.signal,
      });
    } catch {
      if (!this.aborted) this.emit({ type: "error", message: text.connectionLost, retryable: true });
      this.settle();
      return;
    }
    if (!response.ok || !response.body) {
      const data = (await response.json().catch(() => null)) as { error?: unknown; paywall?: unknown; resetsAt?: unknown; unavailable?: unknown } | null;
      const paywall = Boolean(response.headers.get("x-medart-paywall") || (data && typeof data.paywall === "string"));
      this.emit({
        type: "blocked",
        blocked: {
          status: response.status,
          message: data && typeof data.error === "string" && data.error ? data.error : text.lessonFailed,
          paywall,
          resetsAt: data && typeof data.resetsAt === "string" ? data.resetsAt : null,
          unavailable: Boolean(data && data.unavailable),
        },
      });
      notifyUsageChanged();
      this.settle();
      return;
    }
    let done = false;
    let failed = false;
    try {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const handleLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let event: TableauStreamEvent;
        try {
          event = JSON.parse(trimmed) as TableauStreamEvent;
        } catch {
          return;
        }
        if (event.t === "meta") {
          // A fallback model may re-send the header before the first beat.
          this.emit({
            type: "meta",
            meta: {
              lessonId: event.lessonId,
              title: event.title,
              subtitle: event.subtitle,
              lang: event.lang,
              quota: event.quota,
              ...(event.topic ? { topic: event.topic } : {}),
              ...(event.speech ? { speech: event.speech } : {}),
              ...(event.outline?.length ? { outline: event.outline } : {}),
              ...(typeof event.chapter === "number" && typeof event.chapters === "number" ? { chapter: event.chapter, chapters: event.chapters } : {}),
            },
          });
        } else if (event.t === "beat") {
          this.emit({ type: "beat", beat: { say: event.say, ops: event.ops, ...(event.step !== undefined ? { step: event.step } : {}), ...(event.board ? { board: event.board } : {}) } });
        } else if (event.t === "done") {
          done = true;
          this.emit({ type: "done", truncated: Boolean(event.truncated) });
        } else if (event.t === "error") {
          failed = true;
          this.emit({ type: "error", message: event.message || text.lessonFailed, retryable: Boolean(event.retryable) });
        }
      };
      for (;;) {
        const { value, done: streamDone } = await reader.read();
        if (streamDone) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          handleLine(buffer.slice(0, newline));
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
        }
      }
      buffer += decoder.decode();
      if (buffer) handleLine(buffer);
    } catch {
      // The connection dropped mid-stream (or the board was closed).
    }
    if (!done && !failed && !this.aborted) {
      // Cut without a final event: finish with what arrived, or report it.
      if (this.beats.length) this.emit({ type: "done", truncated: true });
      else this.emit({ type: "error", message: text.connectionLost, retryable: true });
    }
    if (this.meta && this.beats.length && !this.aborted && (done || this.log.some((event) => event.type === "done"))) {
      cacheLesson(this.key, { meta: this.meta, beats: this.beats.slice(), fixture: this.fixture });
    }
    notifyUsageChanged();
    this.settle();
  }
}
