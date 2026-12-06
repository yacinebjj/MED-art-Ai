/**
 * Mode Tableau — model constants. They live only here: no other route reads
 * them, and nothing here changes any existing model id or parameter.
 *
 * Bump TABLEAU_PROMPT_VERSION on every change to lib/ai/tableau/prompt.ts.
 */
export const TABLEAU_PRIMARY_MODEL = "anthropic/claude-haiku-5.5";
export const TABLEAU_FALLBACK_MODEL = "nvidia/nemotron-3.5-super-vl:free";
/**
 * Sized for the primary model's tokenizer, which counts about 30% more tokens
 * than the previous generation for the same text: the longest lesson the
 * prompt allows (30 beats of up to 480 spoken characters, 3 free drawings)
 * still fits. A ceiling only: a lesson is billed for what it writes.
 */
export const TABLEAU_LESSON_MAX_TOKENS = 12000;
export const TABLEAU_QUESTION_MAX_TOKENS = 900;
export const TABLEAU_PROMPT_VERSION = 4;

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
