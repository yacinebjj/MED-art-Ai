/**
 * Mode Tableau — model constants. They live only here: no other route reads
 * them, and nothing here changes any existing model id or parameter.
 *
 * Bump the version of the prompt that changes in lib/ai/tableau/prompt.ts.
 */
export const TABLEAU_PRIMARY_MODEL = "anthropic/claude-haiku-5.5";
export const TABLEAU_FALLBACK_MODEL = "nvidia/nemotron-3.5-super-vl:free";
/**
 * Sized for the primary model's tokenizer, which counts about 30% more tokens
 * than the previous generation for the same text: the longest lesson the
 * prompt allows (40 beats of up to 400 spoken characters, 90 written lines)
 * still fits. A ceiling only: a lesson is billed for what it writes.
 */
export const TABLEAU_LESSON_MAX_TOKENS = 12000;
/** A detailed answer (up to 9 board lines, 1,400 spoken characters and a curve), in Arabic script too: a ceiling only. */
export const TABLEAU_QUESTION_MAX_TOKENS = 3000;
/** The chapters of the Cours au Tableau Live: part of their fingerprint (./course.ts), a new version writes saved chapters again. */
export const TABLEAU_PROMPT_VERSION = 8;
/** The continuous lesson of the Mode Tableau: lessons are never stored, this only labels the logs. */
export const TABLEAU_LESSON_PROMPT_VERSION = 9;

/**
 * Sent with every lesson and question call: thinking off.
 *
 * The primary model thinks by default (adaptive thinking, effort "medium")
 * when a request carries no reasoning setting. That thinking streams before
 * the first visible token and counts against max_tokens, so the first beat
 * missed its window (the board switched to the fallback, then gave up) or
 * the budget ran out before any text. Both models list `reasoning` among
 * their supported parameters, so provider.require_parameters keeps routing
 * to providers that honour the switch.
 */
export const TABLEAU_REASONING = { enabled: false } as const;

/**
 * Cours au Tableau Live (Studio): a whole course, chapter after chapter, on a
 * very low-cost model (reasoning off, like every Mode Tableau call), with
 * TABLEAU_FALLBACK_MODEL when it fails. Output budget: ./course.ts.
 */
export const TABLEAU_COURSE_MODEL = "qwen/qwen3.7-flash";

/**
 * Cours au Tableau Live on Gemini (lib/ai/tableau/gemini-stream.ts), used
 * first whenever the server holds a Gemini key: Flash for the quality of the
 * writing and of the drawing choices, Flash-Lite as its cheaper twin when
 * Flash is saturated or refuses, then the OpenRouter chain above. Thinking
 * off on both (no hidden tokens before the first beat). The 2.5 models answer
 * 404 to the keys created since Google retired them: 3.8 Flash (GA, the most
 * capable Flash, cheaper than 3.5 Flash) and 3.5 Flash-Lite serve every key.
 */
export const TABLEAU_GEMINI_MODEL = "gemini-3.8-flash";
export const TABLEAU_GEMINI_FALLBACK_MODEL = "gemini-3.5-flash-lite";
export const TABLEAU_GEMINI_THINKING_BUDGET = 0;
export const TABLEAU_GEMINI_TEMPERATURE = 0.6;

export type TableauGeminiThinking = { thinkingBudget: number } | { thinkingLevel: "minimal" };

/** How a model turns its thinking off: a zero budget, or the minimal level for a model that refuses a budget (3.5 Flash-Lite answers 400 to it). */
export function tableauGeminiThinking(model: string): TableauGeminiThinking {
  return /^gemini-3\.[5-9]-flash-lite/.test(model) ? { thinkingLevel: "minimal" } : { thinkingBudget: TABLEAU_GEMINI_THINKING_BUDGET };
}
