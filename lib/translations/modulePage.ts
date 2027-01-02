import type { Language } from "@/providers/LanguageProvider";

/**
 * Translations for app/dashboard/module/[id]/page.tsx's own chrome — the
 * desktop/mobile Sources panel (ModuleSourcesPanel) header, empty state, and
 * "Add a source" affordances, plus this page's own toasts. Mirrors the
 * shape/style of lib/translations.ts's own NAV_TRANSLATIONS + t() exactly;
 * kept in its own file rather than editing that one to avoid colliding with
 * any parallel work there.
 */
export const MODULE_PAGE_TRANSLATIONS = {
  // ModuleSourcesPanel — desktop header
  sourcesHeading: { fr: "Sources", en: "Sources" },
  closePanelAriaLabel: { fr: "Fermer le panneau", en: "Close panel" },
  collapsePanelAriaLabel: { fr: "Réduire le panneau", en: "Collapse panel" },
  openPanelAriaLabel: { fr: "Ouvrir le panneau", en: "Open panel" },
  searchWebPlaceholder: { fr: "Rechercher sur le web...", en: "Search the web..." },
  selectSourceAriaLabel: { fr: "Inclure dans la conversation", en: "Include in conversation" },

  // ModuleSourcesPanel — empty state
  noSourcesEmptyState: {
    fr: "Aucun support n'a été ajouté à ce module",
    en: "No material has been added to this module yet",
  },

  // ModuleSourcesPanel — course list row
  activeCourseLabel: { fr: "Cours actif", en: "Active course" },
  clickToOpenLabel: { fr: "Cliquer pour ouvrir", en: "Click to open" },

  // ModuleSourcesPanel — "Add a source" (mobile pill button + Add-sources dialog title)
  addSourceLabel: { fr: "Ajouter une source", en: "Add a source" },
  masteryAriaLabel: { fr: "Maîtrise", en: "Mastery" },

  // ModuleWorkspacePage — toasts
  toastSourceAdded: { fr: "Source ajoutée", en: "Source added" },
  toastLoadFailed: { fr: "Échec du chargement", en: "Failed to load" },
  toastGenerationFailed: { fr: "Échec de la génération", en: "Generation failed" },
  toastDeleteFailed: { fr: "Échec de la suppression", en: "Deletion failed" },

  // A request that failed is never shown as « introuvable » or « aucun cours »
  moduleLoadFailed: {
    fr: "Ce module n'a pas pu être chargé. Rien n'est perdu : vérifie ta connexion, puis réessaie.",
    en: "This module couldn't be loaded. Nothing is lost: check your connection, then try again.",
  },
  coursesLoadFailed: {
    fr: "Tes cours n'ont pas pu être chargés. Ils ne sont pas perdus : réessaie dans un instant.",
    en: "Your courses couldn't be loaded. They aren't lost: try again in a moment.",
  },
  retry: { fr: "Réessayer", en: "Try again" },
  readSavedLesson: { fr: "Lire la version gardée", en: "Read the saved copy" },
  savedLessons: { fr: "Mes leçons gardées", en: "My saved lessons" },
  backToDashboard: { fr: "Retour au Dashboard", en: "Back to the Dashboard" },
} satisfies Record<string, Record<Language, string>>;

export function tModulePage(key: keyof typeof MODULE_PAGE_TRANSLATIONS, language: Language): string {
  return MODULE_PAGE_TRANSLATIONS[key][language];
}
