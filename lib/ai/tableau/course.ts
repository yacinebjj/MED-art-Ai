/**
 * Cours au Tableau Live (Studio) — the student's whole course, explained on
 * the board chapter after chapter. Pure functions, server side: the split of
 * the course text into chapters (deterministic, so a saved chapter always
 * covers the same text) and the size of each chapter's generation.
 */
import { createHash } from "node:crypto";
import { TABLEAU_PROMPT_VERSION } from "./models";
import type { TableauLanguage } from "./types";

/** Bump when the split or the board format changes: chapters saved for another version are written again. */
const SPLIT_VERSION = 3;
export const COURSE_MAX_CHAPTERS = 14;
/** A chapter unfolds over up to 5 boards (a full board makes way for the next one), with up to 5 ops per beat (a plate and its pins). */
export const CHAPTER_BOARDS = { boards: 6, opsPerBeat: 6 } as const;
/** About 90 pages of dense text: beyond, the input alone would break the course's cost ceiling. */
export const MAX_COURSE_CHARS = 260_000;
/** Short chapters (2 to 4 boards each): the boards carry as much writing as the speech. */
const TARGET_CHAPTER_CHARS = 2_600;
/**
 * The token budget of ONE whole course, all its chapters together, weighted
 * by the course model's prices: an input token weighs a quarter of an output
 * token. It keeps a whole course, however long, under its fixed cost ceiling.
 */
const COURSE_TOKEN_BUDGET = 144_000;
const INPUT_WEIGHT = 0.25;
const CHAPTER_MAX_TOKENS = 14_000;
const CHAPTER_MIN_TOKENS = 4_600;
/** The user message around the chapter text (course title, end of the previous chapter, instructions). */
const MESSAGE_OVERHEAD_CHARS = 900;
/** Output tokens of one beat on average (its spoken text and its drawings, mostly plates and diagrams the code draws): sets how many beats to ask for. */
const TOKENS_PER_BEAT = 680;
const TAIL_CHARS = 280;

export function normalizeCourseText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Strongest first: paragraph, line, sentence, clause, comma, word. */
const BREAKS: readonly (readonly string[])[] = [["\n\n"], ["\n"], [". ", "? ", "! "], ["; ", ": "], [", "], [" "]];

/** The cut nearest to `ideal` within [lo, hi], just after the strongest separator found there. */
function cutNear(text: string, ideal: number, lo: number, hi: number): number {
  for (const group of BREAKS) {
    let best = -1;
    for (const sep of group) {
      for (const at of [text.lastIndexOf(sep, ideal), text.indexOf(sep, ideal)]) {
        const cut = at + sep.length;
        if (at >= 0 && cut >= lo && cut <= hi && (best < 0 || Math.abs(cut - ideal) < Math.abs(best - ideal))) best = cut;
      }
    }
    if (best >= 0) return best;
  }
  return ideal;
}

export type CourseChapters = { chapters: string[]; hash: string };

/** Every character of the course, in order, in 1 to COURSE_MAX_CHAPTERS chapters of similar length. */
export function splitCourse(raw: string): CourseChapters {
  const full = normalizeCourseText(raw);
  const cap = full.lastIndexOf(" ", MAX_COURSE_CHARS);
  const text = full.length <= MAX_COURSE_CHARS ? full : full.slice(0, cap > MAX_COURSE_CHARS * 0.9 ? cap : MAX_COURSE_CHARS).trimEnd();
  const hash = createHash("sha256").update(`v${SPLIT_VERSION}\n${text}`).digest("hex").slice(0, 40);
  if (!text) return { chapters: [], hash };
  const count = Math.min(COURSE_MAX_CHAPTERS, Math.max(1, Math.round(text.length / TARGET_CHAPTER_CHARS)));
  const size = text.length / count;
  const window = Math.round(size * 0.25);
  const cuts = [0];
  for (let k = 1; k < count; k++) {
    const ideal = Math.round(k * size);
    cuts.push(cutNear(text, ideal, Math.max(cuts[cuts.length - 1] + 1, ideal - window), Math.min(text.length - 1, ideal + window)));
  }
  cuts.push(text.length);
  const chapters: string[] = [];
  for (let i = 1; i < cuts.length; i++) {
    const part = text.slice(cuts[i - 1], cuts[i]).trim();
    if (part) chapters.push(part);
  }
  return { chapters, hash };
}

export type ChapterBudget = { maxTokens: number; beats: number };

/** The same output cap for every chapter of the course, so that the whole course fits COURSE_TOKEN_BUDGET. */
export function chapterBudget(systemChars: number, chapters: readonly string[]): ChapterBudget {
  const count = Math.max(1, chapters.length);
  // Input tokens, generously estimated at 3 characters per token.
  const input = chapters.reduce((sum, text) => sum + Math.ceil((systemChars + text.length + MESSAGE_OVERHEAD_CHARS) / 3), 0);
  const perChapter = Math.floor((COURSE_TOKEN_BUDGET - input * INPUT_WEIGHT) / count);
  const maxTokens = Math.max(CHAPTER_MIN_TOKENS, Math.min(CHAPTER_MAX_TOKENS, perChapter));
  return { maxTokens, beats: Math.max(6, Math.min(22, Math.round(maxTokens / TOKENS_PER_BEAT))) };
}

/** The end of the previous chapter, for the link between two chapters (already explained). */
export function previousTail(chapters: readonly string[], index: number): string | null {
  if (index <= 0) return null;
  const previous = chapters[index - 1] ?? "";
  return previous.length <= TAIL_CHARS ? previous : previous.slice(previous.length - TAIL_CHARS).replace(/^\S*\s/, "");
}

/** Chapters written in English before the English-output fix are never shared again. */
const ENGLISH_PROMPT_REVISION = "-en2";

/**
 * The shared cache key of one chapter's lesson: everything its prompt is made
 * of (the split, the prompt version, the language, its place in the course,
 * the end of the previous chapter and its own normalized text), so two
 * students who import the same course share each chapter, written once.
 */
export function chapterFingerprint(chapters: readonly string[], index: number, lang: TableauLanguage): string {
  // English prompts revised on their own (lib/ai/english-guard.ts): new English keys, French keys unchanged.
  const revision = lang === "en" ? ENGLISH_PROMPT_REVISION : "";
  const seed = `tl|s${SPLIT_VERSION}|p${TABLEAU_PROMPT_VERSION}${revision}|${lang}|${index}/${chapters.length}|${previousTail(chapters, index) ?? ""}\n${chapters[index] ?? ""}`;
  return createHash("sha256").update(seed).digest("hex").slice(0, 48);
}
