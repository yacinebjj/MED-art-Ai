import { getContentLanguage, useLanguageStore, type ContentLanguage } from "@/store/useLanguageStore";

/**
 * "Which language?" — asked right before every AI generation (Studio tiles,
 * MedArt Lab, flashcards, module exam, module summaries).
 *
 * One dialog, mounted once in app/dashboard/layout.tsx
 * (components/ai/GenerationLanguageHost.tsx), opened by an imperative,
 * promise-based call placed in the generation trigger itself:
 *
 *   const language = await chooseGenerationLanguage("Carte mentale");
 *   if (!language) return; // dismissed: nothing generated, nothing charged
 *
 * - The pick also becomes the global content language (store/useLanguageStore),
 *   so every tool's cache lookups follow it and the dialog pre-selects it next
 *   time.
 * - Only GENERATIONS ask: re-opening content that already exists never does.
 * - With no dialog mounted (a page outside /dashboard), it resolves at once with
 *   the current global language — a generation never waits on a dialog nobody
 *   can see.
 */

export interface GenerationLanguageRequest {
  readonly id: number;
  /** What is about to be generated ("Carte mentale", "Examen du module"…), shown under the title. */
  readonly subject: string | null;
  /** What the student should know before choosing, shown above the two languages. */
  readonly note: string | null;
}

interface PendingRequest extends GenerationLanguageRequest {
  resolve: (language: ContentLanguage | null) => void;
}

let pending: PendingRequest | null = null;
/** Immutable snapshot for useSyncExternalStore — a new object only when the request changes. */
let snapshot: GenerationLanguageRequest | null = null;
let hostCount = 0;
let nextId = 1;
const listeners = new Set<() => void>();

function publish(): void {
  snapshot = pending ? { id: pending.id, subject: pending.subject, note: pending.note } : null;
  listeners.forEach((listener) => listener());
}

export function subscribeGenerationLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getGenerationLanguageRequest(): GenerationLanguageRequest | null {
  return snapshot;
}

/** Resolves with the language picked, or null when the student dismissed the dialog. */
export function chooseGenerationLanguage(subject?: string, note?: string): Promise<ContentLanguage | null> {
  if (hostCount === 0) return Promise.resolve(getContentLanguage());
  // A newer request supersedes one still open: the older trigger is told "dismissed".
  const superseded = pending;
  return new Promise<ContentLanguage | null>((resolve) => {
    pending = { id: nextId++, subject: subject?.trim() || null, note: note ?? null, resolve };
    publish();
    superseded?.resolve(null);
  });
}

export function answerGenerationLanguage(id: number, language: ContentLanguage | null): void {
  if (!pending || pending.id !== id) return;
  const { resolve } = pending;
  pending = null;
  // Before resolving: the caller's continuation already reads the new global language.
  if (language) useLanguageStore.getState().setLanguage(language);
  publish();
  resolve(language);
}

/** Called by the mounted dialog host; its cleanup dismisses a request left open when the host unmounts. */
export function registerGenerationLanguageHost(): () => void {
  hostCount++;
  return () => {
    hostCount--;
    if (hostCount > 0 || !pending) return;
    const { resolve } = pending;
    pending = null;
    publish();
    resolve(null);
  };
}
