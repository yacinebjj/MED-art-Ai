import type { FlashcardRating } from "@/components/study/FlipFlashcard";
import { LEITNER_INTERVAL_DAYS, MAX_LEITNER_BOX } from "@/lib/srs";

/**
 * What a student remembers of their flashcards: the same five boxes as the
 * questions (lib/srs.ts), one per card. Pure functions; kept by
 * lib/study/card-memory-store.ts.
 */

/** Per card: its box, when it was last rated (seconds), and the box it was in before that. */
export type CardMemory = Record<string, [box: number, ratedAt: number, before: number]>;

/** The cards a course keeps a memory of: the last ones rated (a course's history holds 500 cards per language, lib/flashcard-history.ts). */
const MAX_REMEMBERED = 1200;
const DAY_S = 86_400;
/** A card rated again this soon: the student changes their mind (or the same rating arrives twice). The last one replaces the one before. */
const SAME_RATING_S = 60;

const STEP: Record<FlashcardRating, number> = { hard: -MAX_LEITNER_BOX, medium: 1, easy: 2 };

/** The memory with one more rating, given at `at` (ms). */
export function withRating(memory: CardMemory, cardId: string, rating: FlashcardRating, at: number): CardMemory {
  const ratedAt = Math.round(at / 1000);
  const known = memory[cardId];
  // Rated again since, on another device: the latest one stands.
  if (known && known[1] > ratedAt + SAME_RATING_S) return memory;
  const before = known ? (ratedAt - known[1] <= SAME_RATING_S ? known[2] : known[0]) : 1;
  const box = Math.min(Math.max(before + STEP[rating], 1), MAX_LEITNER_BOX);
  const next: CardMemory = { ...memory, [cardId]: [box, ratedAt, before] };
  const ids = Object.keys(next);
  if (ids.length > MAX_REMEMBERED) {
    ids.sort((a, b) => next[a][1] - next[b][1]);
    for (const id of ids.slice(0, ids.length - MAX_REMEMBERED)) delete next[id];
  }
  return next;
}

/** When a rated card comes back (ms). */
export const cardDueAt = ([box, ratedAt]: CardMemory[string]): number => (ratedAt + (LEITNER_INTERVAL_DAYS[box] ?? 1) * DAY_S) * 1000;

/**
 * The order of a session. `now`: the cards whose day has come, the latest
 * first, then the cards never rated, in the order given. `later`: the ones
 * that can still wait, the closest first.
 */
export function inReviewOrder<T extends { id: string }>(cards: T[], memory: CardMemory, now: number = Date.now()): { now: T[]; later: T[] } {
  const due: [number, T][] = [];
  const unrated: T[] = [];
  const later: [number, T][] = [];
  for (const card of cards) {
    const known = memory[card.id];
    if (!known) unrated.push(card);
    else {
      const at = cardDueAt(known);
      (at <= now ? due : later).push([at, card]);
    }
  }
  const inTime = (list: [number, T][]) => list.sort((a, b) => a[0] - b[0]).map(([, card]) => card);
  return { now: [...inTime(due), ...unrated], later: inTime(later) };
}
