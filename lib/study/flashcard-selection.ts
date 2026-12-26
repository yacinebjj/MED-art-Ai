import { onAccountLeft } from "@/lib/account-memory";

/**
 * Has the student changed which modules or courses their flashcards come from
 * since the deck last asked the server? The session saved on this device then
 * belongs to the previous choice: the deck waits for the answer instead of
 * opening on it (components/study/ActiveFlashcardsDeck.tsx).
 */
let changed = false;
onAccountLeft(() => (changed = false));

/** Call it as the choice is sent, and again once it is saved: a deck opened in between may have been given the previous one. */
export function noteFlashcardSelectionChange(): void {
  changed = true;
}

export function flashcardSelectionChanged(): boolean {
  return changed;
}

/** The server has just told the deck which courses are chosen. */
export function settleFlashcardSelection(): void {
  changed = false;
}
