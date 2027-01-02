import type { Language } from "@/providers/LanguageProvider";

/**
 * Translations for app/dashboard/(shell)/study/page.tsx — the study page's
 * own tab labels and Pomodoro control tooltips. Mirrors the shape/style of
 * lib/translations.ts's own NAV_TRANSLATIONS + t() exactly; kept in its own
 * file rather than editing that one to avoid colliding with any parallel
 * work there.
 */
export const STUDY_TRANSLATIONS = {
  pageTitle: { fr: "Espace de Révision", en: "Study Space" },
  pageSubtitle: {
    fr: "Flashcards, questions à revoir et sessions de concentration — tout au même endroit.",
    en: "Flashcards, questions to review and focus sessions — all in one place.",
  },
  flashcards: { fr: "Flashcards", en: "Flashcards" },
  review: { fr: "À revoir", en: "To review" },
  reviewKicker: { fr: "Révisions du jour", en: "Today's reviews" },
  reviewProgress: { fr: "Question {n} sur {total}", en: "Question {n} of {total}" },
  reviewOpenCourse: { fr: "Le cours", en: "The course" },
  reviewNext: { fr: "Question suivante", en: "Next question" },
  reviewFinish: { fr: "Terminer", en: "Finish" },
  reviewNothingTitle: { fr: "Rien à revoir aujourd'hui", en: "Nothing to review today" },
  reviewNothingBody: {
    fr: "Réponds aux QCM de tes cours : une question ratée revient ici le lendemain, une question réussie un peu plus tard à chaque fois.",
    en: "Answer the MCQs of your courses: a question you missed comes back here the next day, one you got right a little later each time.",
  },
  reviewDoneTitle: { fr: "Tes révisions du jour sont faites", en: "Today's reviews are done" },
  reviewPartTitle: { fr: "Bien avancé", en: "Good progress" },
  reviewDoneBody: {
    fr: "Réponses justes : {right} sur {n}. Les questions ratées reviennent demain, les autres plus tard.",
    en: "Right answers: {right} out of {n}. The questions you missed come back tomorrow, the others later.",
  },
  reviewMore: { fr: "Continuer : encore {n}", en: "Continue: {n} more" },
  reviewLoadFailed: { fr: "Tes questions n'ont pas pu être chargées. Réessaie dans un instant.", en: "Your questions couldn't be loaded. Try again in a moment." },
  reviewKeptTitle: { fr: "Réponse gardée sur cet appareil", en: "Answer kept on this device" },
  reviewKeptBody: {
    fr: "Elle n'a pas pu partir. Elle sera envoyée toute seule dès que possible, et comptera dans ta progression.",
    en: "It couldn't be sent. It will go by itself as soon as possible, and count in your progress.",
  },
  reviewNotRecorded: { fr: "Cette réponse n'a pas pu être enregistrée.", en: "This answer couldn't be recorded." },
  pomodoro: { fr: "Pomodoro", en: "Pomodoro" },
  pause: { fr: "Pause", en: "Pause" },
  start: { fr: "Démarrer", en: "Start" },
  reset: { fr: "Réinitialiser", en: "Reset" },
} satisfies Record<string, Record<Language, string>>;

export function tStudy(key: keyof typeof STUDY_TRANSLATIONS, language: Language): string {
  return STUDY_TRANSLATIONS[key][language];
}
