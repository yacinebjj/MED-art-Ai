import type { Language } from "@/providers/LanguageProvider";

/**
 * Translations for Mode Tableau's Copilot side: the "+" entries, the armed
 * chip, the quota labels and the pro_tableau paywall view. Same shape as the
 * other files in lib/translations/; `{name}` placeholders are filled by
 * tTableau's third argument. The board's own strings travel with the board
 * (lib/translations/tableauBoard.ts), so the Copilot pages never load them.
 */
export const TABLEAU_TRANSLATIONS = {
  // Copilot entries, the armed chip and the « Revoir au tableau » button
  entry: { fr: "Mode Tableau", en: "Whiteboard mode" },
  entryHint: { fr: "Leçon animée au tableau · voix + sous-titres", en: "Animated board lesson · voice + captions" },
  countToday: { fr: "{n}/{cap} aujourd'hui", en: "{n}/{cap} today" },
  backAt: { fr: "0/{cap} · de retour à {time}", en: "0/{cap} · back at {time}" },
  trial: { fr: "Essai gratuit", en: "Free trial" },
  proLocked: { fr: "🔒 Pro", en: "🔒 Pro" },
  soon: { fr: "Bientôt disponible", en: "Coming soon" },
  disarm: { fr: "Désactiver le Mode Tableau", en: "Turn off whiteboard mode" },
  armedPlaceholder: { fr: "Quelle notion veux-tu voir au tableau ?", en: "What should I explain on the board?" },
  attachmentsOff: { fr: "Pas de pièce jointe en Mode Tableau", en: "No attachments in whiteboard mode" },
  dailyLimit: { fr: "Tu as utilisé tes {cap} leçons du jour. De retour à {time}.", en: "You've used today's {cap} lessons. Back at {time}." },
  dailyLimitNoTime: { fr: "Tu as utilisé tes {cap} leçons du jour.", en: "You've used today's {cap} lessons." },
  reviewOnBoard: { fr: "Revoir au tableau", en: "Replay on the board" },

  // A lesson that could not start (components/tableau/session.ts)
  lessonFailed: { fr: "Le Mode Tableau n'a pas pu préparer ta leçon. Réessaie dans un instant.", en: "Whiteboard mode couldn't prepare your lesson. Try again in a moment." },
  connectionLost: { fr: "Connexion perdue pendant la préparation de la leçon.", en: "Connection lost while the lesson was being prepared." },
} satisfies Record<string, Record<Language, string>>;

export type TableauTranslationKey = keyof typeof TABLEAU_TRANSLATIONS;

export function tTableau(key: TableauTranslationKey, language: Language, vars?: Record<string, string | number>): string {
  const entry = TABLEAU_TRANSLATIONS[key];
  const text = entry[language] ?? entry.fr;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

/** The pro_tableau paywall view (components/billing/PaywallModal.tsx). Honest copy: never « illimité ». */
export const TABLEAU_PAYWALL_COPY = {
  fr: {
    title: "Mode Tableau · MedArt Pro",
    intro: "Le Mode Tableau est réservé à MedArt Pro : 5 leçons animées par jour, avec voix et questions au micro.",
    perks: [
      "5 leçons au tableau par jour",
      "Voix + sous-titres en direct",
      "Questions au micro pendant la leçon",
      "Ton cours injecté automatiquement dans l'espace de travail",
    ],
  },
  en: {
    title: "Whiteboard mode · MedArt Pro",
    intro: "Whiteboard mode is a MedArt Pro feature: 5 animated lessons a day, with voice and mic questions.",
    perks: [
      "5 board lessons a day",
      "Live voice + captions",
      "Ask questions by mic during the lesson",
      "Your course added automatically in the workspace",
    ],
  },
} as const;
