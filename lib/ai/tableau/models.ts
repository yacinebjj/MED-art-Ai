/**
 * Mode Tableau — model constants. They live only here: no other route reads
 * them, and nothing here changes any existing model id or parameter.
 *
 * Bump TABLEAU_PROMPT_VERSION on every change to lib/ai/tableau/prompt.ts.
 */
export const TABLEAU_PRIMARY_MODEL = "anthropic/claude-haiku-5.5";
export const TABLEAU_FALLBACK_MODEL = "nvidia/nemotron-3.5-super-vl:free";
export const TABLEAU_LESSON_MAX_TOKENS = 4000;
export const TABLEAU_QUESTION_MAX_TOKENS = 900;
export const TABLEAU_PROMPT_VERSION = 1;
