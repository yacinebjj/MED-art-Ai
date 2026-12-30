/**
 * What a lesson's coloured box is, from its words: shared by the plain medical
 * reader (components/reader/MedicalMarkdown.tsx) and by the Explication's
 * templates (lib/explication-blocks.ts), which must name a box alike.
 */

export type CalloutKind = "pearl" | "exam" | "patho" | "note";

export function calloutKind(text: string): CalloutKind {
  if (/🔴|🟡|⚠️|pi[eè]ge|attention|erreur fr[ée]quente|red\s*flag|ne (jamais|pas confondre)|tomb[ée] [àa] l'examen|examen|qcm|danger|urgence|\btraps?\b|pitfall|warning|caution|common (mistake|error)|never confuse|\bexams?\b|\bmcqs?\b|emergency/i.test(text)) return "exam";
  if (/🟢|💡|astuce|perle|à retenir|a retenir|retenez|point cl[ée]|mn[ée]motechnique|la réponse|\btips?\b|pearl|remember|key point|take-home|mnemonic/i.test(text)) return "pearl";
  if (/🔵|physiopath|m[ée]canisme|anatomie|physiologie|cascade|voie (de|du)|r[ée]cepteur|pathophysiolog|mechanism|anatomy|physiology|pathway|receptor/i.test(text)) return "patho";
  return "note";
}

/** English content (the generation-language choice) gets English chips: counts each language's commonest small words. */
export function looksEnglish(text: string): boolean {
  const english = text.match(/\b(the|and|of|is|are|with|to|this|that|for|not|it|be)\b/gi)?.length ?? 0;
  const french = text.match(/\b(le|la|les|des|et|est|sont|avec|du|une|un|dans|pour|pas|ce|cette|il|elle)\b/gi)?.length ?? 0;
  return english > french;
}

const CALLOUT_LABELS = {
  fr: { tip: "Astuce du Prof", pearl: "Perle clinique", trap: "Piège d'examen", exam: "High-yield · Examen", patho: "Physiopathologie", note: "À noter" },
  en: { tip: "Professor's tip", pearl: "Clinical pearl", trap: "Exam trap", exam: "High-yield · Exam", patho: "Pathophysiology", note: "Note" },
} as const;

export function calloutLabel(kind: CalloutKind, text: string): string {
  const labels = CALLOUT_LABELS[looksEnglish(text) ? "en" : "fr"];
  if (kind === "pearl") return /astuce du prof|professor'?s tip/i.test(text) ? labels.tip : labels.pearl;
  if (kind === "exam") return /pi[eè]ge|\btraps?\b|pitfall/i.test(text) ? labels.trap : labels.exam;
  if (kind === "patho") return labels.patho;
  return labels.note;
}

/** The marker a box opens with, and a label repeating its own chip (« Perle clinique : »). */
export const CALLOUT_MARKER_RE = /^\s*(?:🔴|🟢|🟡|🔵|💡|⚠️)?\s*(?:(?:perle clinique|pi[eè]ge d'examen|physiopathologie|clinical pearl|exam trap|pathophysiology)\s*:\s*)?/iu;
