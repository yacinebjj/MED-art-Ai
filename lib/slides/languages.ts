/** The languages of Studio « Slides », apart from the rest of its constants: all that the Studio's tile needs of them. */

/** The languages a deck is written in, as the student asks. */
export const DECK_LANGUAGES = ["fr", "en"] as const;
export type DeckLanguage = (typeof DECK_LANGUAGES)[number];
/** Those a stored deck may have. Arabic: decks made before, still read, never written again. */
export const SLIDES_LANGUAGES = [...DECK_LANGUAGES, "ar"] as const;
export type SlidesLanguage = (typeof SLIDES_LANGUAGES)[number];
/** Under which of the two choices a deck is found: an Arabic one keeps the place it always had, the French one. */
export const choiceOf = (language: SlidesLanguage): DeckLanguage => (language === "en" ? "en" : "fr");
