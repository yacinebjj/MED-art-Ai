import { forgetKeptLessons } from "@/lib/kept-lessons";
import { forgetNoteDrafts } from "@/lib/notes/note-drafts";
import { forgetInk } from "@/lib/slides/ink-storage";

/**
 * What the tabs hold in memory belongs to the signed-in account. It is
 * emptied the moment that account leaves: signed out, here or in another
 * browser tab, session ended, or another account signed in.
 * providers/AuthProvider.tsx says who is there; each memory registers what it
 * has to forget.
 */
let present: string | null = null;
const memories: (() => void)[] = [];

export const presentAccount = (): string | null => present;

export function onAccountLeft(forget: () => void): void {
  memories.push(forget);
}

export function setPresentAccount(account: string | null): void {
  if (account === present) return;
  const left = present;
  present = account;
  if (left !== null) memories.forEach((forget) => forget());
  // The pen strokes of the Studio slides outlive a reload: only those of the account that is here stay in this browser.
  forgetInk(account);
  // The same for the words of a note that the server has not received yet.
  forgetNoteDrafts(account);
  // And for the lessons kept to be read without network.
  forgetKeptLessons(account, left);
}
