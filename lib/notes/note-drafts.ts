/**
 * A note being written, kept on this device until the server has it: closing
 * the tab, losing the network or an empty battery never throws the text away.
 * One entry per account and note, in this browser only. Those of another
 * account are erased when one signs in here (lib/account-memory.ts), so
 * nothing here may import more than it needs.
 */

const DRAFT_PREFIX = "medart:note-draft:";
const BEFORE_AI_PREFIX = "medart:note-before-ai:";
const QUICK_PREFIX = "medart:quick-note:";
const PREFIXES = [DRAFT_PREFIX, BEFORE_AI_PREFIX, QUICK_PREFIX];

/** The text from before « Organiser avec l'IA » can be taken back for this long. */
const BEFORE_AI_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** What a note must be given as a title, as the server stores it (app/api/notes/[id]). */
export const storedNoteTitle = (title: string): string => title.trim() || "Note sans titre";

export interface NoteVersion {
  title: string;
  content: string;
  updatedAt: string;
}

export interface NoteDraft {
  title: string;
  content: string;
  /** The version the draft was started from: its save finds what changed elsewhere since, and merges it. */
  base: NoteVersion;
  savedAt: number;
}

function keysOf(prefix: string): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  return keys;
}

function read<T>(key: string, valid: (value: Partial<T>) => boolean): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<T> | null;
    return value && typeof value === "object" && valid(value) ? (value as T) : null;
  } catch {
    return null;
  }
}

/** True when it really is on the device (a full storage skips the write without a word, lib/storage-shim.ts). */
function write(key: string, value: unknown): boolean {
  try {
    const text = JSON.stringify(value);
    localStorage.setItem(key, text);
    return localStorage.getItem(key) === text;
  } catch {
    return false;
  }
}

function forget(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage switched off: there is nothing to erase.
  }
}

const isVersion = (value: unknown): boolean => {
  const version = value as Partial<NoteVersion> | null | undefined;
  return typeof version?.title === "string" && typeof version.content === "string" && typeof version.updatedAt === "string";
};

const draftKey = (userId: string, noteId: string): string => `${DRAFT_PREFIX}${userId}:${noteId}`;

export function readNoteDraft(userId: string, noteId: string): NoteDraft | null {
  return read<NoteDraft>(
    draftKey(userId, noteId),
    (draft) => typeof draft.title === "string" && typeof draft.content === "string" && typeof draft.savedAt === "number" && isVersion(draft.base)
  );
}

export function keepNoteDraft(userId: string, noteId: string, draft: Omit<NoteDraft, "savedAt">): boolean {
  return write(draftKey(userId, noteId), { ...draft, savedAt: Date.now() });
}

export function dropNoteDraft(userId: string, noteId: string): void {
  forget(draftKey(userId, noteId));
}

/** The notes whose last words are only on this device. */
export function notesWithDraft(userId: string): string[] {
  const prefix = draftKey(userId, "");
  try {
    return keysOf(prefix).map((key) => key.slice(prefix.length));
  } catch {
    return [];
  }
}

const beforeAiKey = (userId: string, noteId: string): string => `${BEFORE_AI_PREFIX}${userId}:${noteId}`;

/** The note as the student had written it, before the AI reorganized it. */
export function readTextBeforeAi(userId: string, noteId: string): string | null {
  const key = beforeAiKey(userId, noteId);
  const kept = read<{ content: string; savedAt: number }>(key, (value) => typeof value.content === "string" && typeof value.savedAt === "number");
  if (!kept) return null;
  if (Date.now() - kept.savedAt > BEFORE_AI_MAX_AGE_MS) {
    forget(key);
    return null;
  }
  return kept.content;
}

export function keepTextBeforeAi(userId: string, noteId: string, content: string): boolean {
  return write(beforeAiKey(userId, noteId), { content, savedAt: Date.now() });
}

export function dropTextBeforeAi(userId: string, noteId: string): void {
  forget(beforeAiKey(userId, noteId));
}

export interface QuickNote {
  title: string;
  content: string;
}

const quickKey = (userId: string, moduleId: number): string => `${QUICK_PREFIX}${userId}:${moduleId}`;

/** The note started in a module's workspace and not saved yet. */
export function readQuickNote(userId: string, moduleId: number): QuickNote | null {
  return read<QuickNote>(quickKey(userId, moduleId), (note) => typeof note.title === "string" && typeof note.content === "string");
}

export function keepQuickNote(userId: string, moduleId: number, note: QuickNote): void {
  if (note.content.trim()) write(quickKey(userId, moduleId), note);
  else forget(quickKey(userId, moduleId));
}

/** An account signed in: what other accounts left here is erased. Signing out alone erases nothing, the words may not have reached the server yet. */
export function forgetNoteDrafts(userId: string | null): void {
  if (userId === null) return;
  try {
    for (const prefix of PREFIXES) {
      for (const key of keysOf(prefix)) if (!key.startsWith(`${prefix}${userId}:`)) localStorage.removeItem(key);
    }
  } catch {
    // Storage switched off: there is nothing to erase.
  }
}
