/**
 * Server-side half of the global AI-content language (store/useLanguageStore.ts
 * on the client). Every Studio / Lab / flashcard route reads `language` from
 * its request body through parseContentLanguage and appends
 * buildLanguageDirective to its system prompt.
 *
 * Kept in English on purpose: it overrides prompts that are themselves
 * written in French, and must read as a hard rule, not as more French prose.
 */

export type ContentLanguage = "fr" | "en";

/** Anything other than an explicit "en" is French — the platform default, and what every existing cache entry was generated in. */
export function parseContentLanguage(value: unknown): ContentLanguage {
  return value === "en" ? "en" : "fr";
}

/**
 * For prompts WRITTEN in French (exam, module summaries, infographic, clinical
 * connections…): nothing for French — the prompt, and so every cache / ledger
 * key derived from it, stays byte-identical to what was generated before
 * languages existed — and the English directive for English.
 */
export function contentLanguageDirective(language: ContentLanguage): string {
  return language === "en" ? buildLanguageDirective("en") : "";
}

export function buildLanguageDirective(language: ContentLanguage): string {
  const name = language === "en" ? "English" : "French";
  return [
    "",
    "",
    `CRITICAL INSTRUCTION: The user has selected '${name}' as their preferred language. You MUST generate your ENTIRE response (explanations, QCMs, virtual patient dialogues, clinical cases, mental maps, summaries) EXCLUSIVELY in ${name}. Do not use any other language under any circumstances.`,
    // English only (the French directive stays byte-identical, and so every French cache key): the
    // prompts are written in French, and "keep the exact format" used to keep their French labels too.
    language === "en"
      ? "This applies to every human-readable text value, INCLUDING the fixed labels, headings, markers and verdict words the instructions above spell in French: write their natural English equivalent (« Vrai. » / « Faux. » → \"True.\" / \"False.\", « Piège » → \"Trap\", « Pourquoi ? » → \"Why?\", « L'Astuce du Prof » → \"Professor's Tip\", « À retenir » → \"Key point\", « Perle clinique » → \"Clinical pearl\", « Danger » → \"Danger\"). The reader must never see a single French word. Only JSON keys, enum values and the structure of the output format required above stay EXACTLY as specified."
      : "This applies to every human-readable text value. JSON keys, enum values and the exact output format required above stay EXACTLY as specified — only the natural-language content follows this rule.",
  ].join("\n");
}
