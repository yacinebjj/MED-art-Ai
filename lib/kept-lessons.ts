/**
 * Whose lessons this phone keeps to be read without network. Apart from
 * lib/offline-lessons.ts, which fills them: every page must be able to erase
 * them when an account leaves (lib/account-memory.ts), only the course page
 * writes them. public/offline.html repeats these names by hand.
 */
export const LESSONS_DB = "medart-offline-lessons";
const OWNER_KEY = "medart-lessons-of";
/** In place of the owner until the erasing is over: the offline page shows nothing of someone who left. */
const ERASING = "-";

/** The account whose lessons are on this phone. */
export function keptLessonsOwner(): string | null {
  try {
    const owner = localStorage.getItem(OWNER_KEY);
    return owner === ERASING ? null : owner;
  } catch {
    return null;
  }
}

/** Resolves once nothing is left. An erasing that could not finish is taken up again on the next visit. */
export function eraseKeptLessons(): Promise<void> {
  return new Promise((resolve) => {
    try {
      localStorage.setItem(OWNER_KEY, ERASING);
      const request = indexedDB.deleteDatabase(LESSONS_DB);
      request.onsuccess = () => {
        if (localStorage.getItem(OWNER_KEY) === ERASING) localStorage.removeItem(OWNER_KEY);
        resolve();
      };
      request.onerror = () => resolve();
    } catch {
      resolve(); // No storage here: nothing was kept.
    }
  });
}

/** False on a phone that refuses storage: nothing can be kept there. */
export async function ownKeptLessons(account: string): Promise<boolean> {
  try {
    if (localStorage.getItem(OWNER_KEY) === account) return true;
    await eraseKeptLessons();
    localStorage.setItem(OWNER_KEY, account);
    return localStorage.getItem(OWNER_KEY) === account;
  } catch {
    return false;
  }
}

/** An account leaves, or another one arrives. Nobody at the start of a visit is not a departure: without network, a session cannot always be read. */
export function forgetKeptLessons(account: string | null, left: string | null): void {
  try {
    const owner = localStorage.getItem(OWNER_KEY);
    if (owner === null || owner === account) return;
    if (owner === ERASING || account !== null || left !== null) void eraseKeptLessons();
  } catch {
    // No storage here: nothing was kept.
  }
}
