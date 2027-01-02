import type { TextQuote } from "@/lib/reading/anchor-match";

/**
 * The passage a lesson must open on, asked for from « Mes surlignages » and
 * read by the lesson's surface (hooks/useReadingSurface.ts). In memory only:
 * it goes from one page of the site to the next.
 */
export type Passage = Pick<TextQuote, "text" | "start" | "prefix" | "suffix">;

/** The time the lesson has to open, on a slow network; later, the student has gone elsewhere. */
const ASKED_FOR_MS = 60_000;

let asked: { surface: string; passage: Passage; at: number } | null = null;

export function askForPassage(surface: string, passage: Passage): void {
  asked = { surface, passage, at: Date.now() };
}

export function passageAskedIn(surface: string | null): Passage | null {
  return asked && asked.surface === surface && Date.now() - asked.at < ASKED_FOR_MS ? asked.passage : null;
}

/** The lesson has opened on it, or the student is already reading elsewhere in it. */
export function passageShown(surface: string): void {
  if (asked?.surface === surface) asked = null;
}
