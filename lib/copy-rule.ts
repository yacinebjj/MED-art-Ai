import type { Language } from "@/providers/LanguageProvider";

/**
 * What leaves the app when a student copies by hand (Ctrl+C, the phone's own
 * « Copier »). A short passage leaves as it is: a definition for a friend, a
 * sentence for a search engine. A longer one of the app's lessons stays in
 * this tab: the clipboard gets a sentence that says so, and any field of the
 * app gives the real text back when that sentence is pasted into it.
 *
 * Never applied to what the student writes: the fields, the pages and the
 * `data-own-text` blocks below. This is no security boundary — see
 * hooks/useSecurityGuard.ts. public/offline.html, which can load nothing,
 * repeats the limit and the sentences (tests/reliability/copy-rule.test.ts
 * keeps them the same).
 */
export const FREE_COPY_CHARS = 500;

const KEPT_KEY = "medart_internal_clipboard";

const KEPT_IN_APP: Record<Language, string> = {
  fr: `Ce passage est trop long pour être copié hors de MedArt AI (${FREE_COPY_CHARS} caractères au plus). Dans l'application, il se colle en entier.`,
  en: `This passage is too long to be copied outside MedArt AI (${FREE_COPY_CHARS} characters at most). Inside the app, it pastes in full.`,
};

/** What the student is told at once, before pasting anywhere. */
export const KEPT_NOTICE: Record<Language, { title: string; description: string }> = {
  fr: { title: "Long passage copié pour MedArt AI", description: `Il se colle en entier dans tes notes ou au Copilot. Pour une autre application, copie ${FREE_COPY_CHARS} caractères au plus.` },
  en: { title: "Long passage copied for MedArt AI", description: `It pastes in full into your notes or the Copilot. For another app, copy ${FREE_COPY_CHARS} characters at most.` },
};

const FIELDS = "input, textarea, [contenteditable='true']";

/**
 * Pages to be copied from freely: the payment screen, whose RIP has to reach
 * the BaridiMob app, the personal notes, and the legal pages (lib/legal.ts).
 * The list of highlights quotes the lessons: it follows the common rule.
 */
const OWN_TEXT_ROUTES = ["/dashboard/billing", "/dashboard/notes", "/conditions", "/confidentialite", "/mentions-legales", "/contact"];
const LESSON_ROUTES = ["/dashboard/notes/highlights"];

const isUnder = (pathname: string, routes: string[]) => routes.some((route) => pathname === route || pathname.startsWith(`${route}/`));

export function onOwnTextRoute(): boolean {
  const { pathname } = window.location;
  return isUnder(pathname, OWN_TEXT_ROUTES) && !isUnder(pathname, LESSON_ROUTES);
}

/** One of those pages, or a `data-own-text` block of another one. */
export function isOwnText(target: EventTarget | null): boolean {
  return onOwnTextRoute() || (target instanceof Element && target.closest("[data-own-text]") !== null);
}

export function isField(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(FIELDS) !== null;
}

/** The passage a pasted text stands for, when it is the sentence above; null for any other text. */
export function keptPassage(pasted: string): string | null {
  if (!Object.values(KEPT_IN_APP).includes(pasted.trim())) return null;
  try {
    return sessionStorage.getItem(KEPT_KEY);
  } catch {
    // Storage blocked: nothing was kept, the browser pastes what the clipboard holds.
    return null;
  }
}

/** Applies the rule to the whole page; returns what stops it. `onKept` tells the student that a long passage stays in the app. */
export function watchCopies(language: Language, onKept: () => void): () => void {
  function copy(event: ClipboardEvent) {
    if (isField(event.target) || isOwnText(event.target)) return;
    const selected = window.getSelection()?.toString() ?? "";
    if (!selected || !event.clipboardData) return;
    const isShort = selected.trim().length <= FREE_COPY_CHARS;
    // The words alone, never the lesson's colours: they would follow it into a note or a message.
    event.clipboardData.setData("text/plain", isShort ? selected : KEPT_IN_APP[language]);
    event.preventDefault();
    if (isShort) return;
    try {
      sessionStorage.setItem(KEPT_KEY, selected);
    } catch {
      // Storage blocked: pasted in the app, the sentence stays a sentence.
    }
    onKept();
  }

  function paste(event: ClipboardEvent) {
    if (event.defaultPrevented) return;
    const passage = keptPassage(event.clipboardData?.getData("text/plain") ?? "");
    if (passage && document.execCommand("insertText", false, passage)) event.preventDefault();
  }

  document.addEventListener("copy", copy);
  document.addEventListener("cut", copy);
  document.addEventListener("paste", paste);
  return () => {
    document.removeEventListener("copy", copy);
    document.removeEventListener("cut", copy);
    document.removeEventListener("paste", paste);
  };
}
