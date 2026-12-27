/**
 * Where the pen strokes of the Slides presentation are kept: in this browser
 * only, one key per account, deck and slide. Nothing goes to the server.
 * lib/account-memory.ts erases them the moment their account leaves, so
 * nothing here may import more than it needs.
 */
const PREFIX = "medart:slides-ink:v1:";

export const inkKey = (userId: string, deckId: string, slide: number): string => `${PREFIX}${userId}:${deckId}:${slide}`;

function keysOf(prefix: string): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  return keys;
}

/** Erases every stroke kept here, except those of `userId` when there is one. */
export function forgetInk(userId: string | null): void {
  try {
    for (const key of keysOf(PREFIX)) if (userId === null || !key.startsWith(`${PREFIX}${userId}:`)) localStorage.removeItem(key);
  } catch {
    // Storage switched off: there is nothing to erase.
  }
}

/** The strokes of one deck: it was deleted, or a new version replaced it. */
export function forgetDeckInk(userId: string, deckId: string): void {
  try {
    keysOf(`${PREFIX}${userId}:${deckId}:`).forEach((key) => localStorage.removeItem(key));
  } catch {
    // Same as above.
  }
}

/** Positions of the slides of a deck that hold strokes. */
export function inkedSlides(userId: string, deckId: string): number[] {
  const prefix = `${PREFIX}${userId}:${deckId}:`;
  try {
    return keysOf(prefix).map((key) => Number(key.slice(prefix.length))).filter(Number.isInteger);
  } catch {
    return [];
  }
}
