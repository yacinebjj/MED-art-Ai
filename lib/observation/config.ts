/**
 * Observation médicale — which model writes the observation, and what it
 * costs. Server-only (the route imports it).
 *
 * Chosen on 2026-12-03 from OpenRouter's live catalogue: the cheapest text
 * models were run, cheapest first, on the real prompt (prompt.ts) with real
 * telegraphic bedside notes, and graded on faithfulness (nothing invented,
 * no negation turned around) and on spotless French (accents restored,
 * agreements, no form labels copied into the prose). Every cheaper model
 * that could be run failed:
 *   - mistralai/mistral-nemo: invented the hospital, turned "délai > 12 h ?
 *     non" into the reason the thrombolysis was withheld, "Il est assureur
 *     social", accents left out.
 *   - mistralai/mistral-small-24b-instruct-2501: the same reversed negation,
 *     "retrosternale", "enoxaparine" left uncorrected.
 *   - google/gemma-3-12b-it: the same reversed negation, "une première
 *     épisode", "retrosternale" uncorrected, capitals in the middle of
 *     sentences, form labels and "cardiopathie/mort subite" copied as is.
 * DeepSeek V4.1 Flash (reasoning off) was faithful and flawless on every
 * case: about 2 850 tokens in and 2 300 out, $0.00076 per observation at the
 * cheapest endpoint the routing below allows.
 *
 * The fallback, DeepSeek V4 Flash, answers only when every endpoint of the
 * primary fails or is filtered out (it could not be evaluated: its official
 * API serves V4.1 only).
 */

export const OBSERVATION_PRIMARY_MODEL = "deepseek/deepseek-v4.1-flash-1017";
export const OBSERVATION_FALLBACK_MODEL = "deepseek/deepseek-v4-flash";

/**
 * OpenRouter routing. data_collection "deny": the notes describe a real
 * patient, so no provider that stores or trains on prompts. Full-precision or
 * fp8 weights only: the fp4 endpoints are cheaper by a fraction of a cent and
 * measurably worse at grammar. Cheapest matching endpoint first; OpenRouter
 * falls back to the next one in price order if it fails.
 */
export const OBSERVATION_PROVIDER = {
  data_collection: "deny",
  quantizations: ["fp8", "bf16", "fp16"],
  sort: "price",
} as const;

/** Faithful rewriting, not creative writing. */
export const OBSERVATION_TEMPERATURE = 0.3;

/**
 * $ per million tokens at the cheapest endpoint the routing above allows
 * (catalogue of 2026-12-03; both include a provider discount that may end).
 * Only used to log an estimate when OpenRouter's usage frame carries no `cost`.
 */
export const OBSERVATION_PRICES: Record<string, { input: number; output: number }> = {
  [OBSERVATION_PRIMARY_MODEL]: { input: 0.0784, output: 0.2352 },
  [OBSERVATION_FALLBACK_MODEL]: { input: 0.0699, output: 0.1397 },
};

export function estimateObservationCost(model: string, promptTokens: number, completionTokens: number): number | null {
  // Longest id first: "…v4.1-flash-1017" must not be priced as "…v4-flash".
  const key = Object.keys(OBSERVATION_PRICES)
    .sort((a, b) => b.length - a.length)
    .find((id) => model === id || model.startsWith(id));
  const price = key ? OBSERVATION_PRICES[key] : undefined;
  if (!price) return null;
  return (promptTokens * price.input + completionTokens * price.output) / 1_000_000;
}
