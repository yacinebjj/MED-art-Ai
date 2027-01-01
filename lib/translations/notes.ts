import type { Language } from "@/providers/LanguageProvider";

/**
 * My Notes page translations — mirrors the shape/style of
 * lib/translations.ts's own NAV_TRANSLATIONS/t() exactly, scoped to
 * app/dashboard/(shell)/notes and components/notes/*.
 */
export const NOTES_TRANSLATIONS = {
  pageTitle: { fr: "Mes notes", en: "My Notes" },
  loading: { fr: "Chargement...", en: "Loading..." },
  pageSubtitle: { fr: "Tes notes personnelles, indépendantes de tes cours.", en: "Your personal notes, independent from your courses." },
  notebookEmpty: { fr: "Ton carnet est vide", en: "Your notebook is empty" },
  createFirstNote: { fr: "Créer ma première note", en: "Create my first note" },
  newNote: { fr: "Nouvelle note", en: "New note" },
  titlePlaceholder: { fr: "Titre de la note", en: "Note title" },
  toastNoteSaved: { fr: "Note enregistrée", en: "Note saved" },
  toastNoteMergedTitle: { fr: "Note enregistrée avec les derniers ajouts", en: "Note saved with the latest additions" },
  toastNoteMergedBody: {
    fr: "Des passages ajoutés depuis un module pendant que tu écrivais ont été gardés à la fin de la note.",
    en: "Passages added from a module while you were writing were kept at the end of the note.",
  },
  toastNoteRefreshedBody: {
    fr: "Elle avait été modifiée ailleurs entre-temps : sa dernière version est affichée.",
    en: "It had been changed elsewhere meanwhile: its latest version is shown.",
  },
  toastNoteConflictTitle: { fr: "Note modifiée ailleurs", en: "Note changed elsewhere" },
  toastNoteConflictBody: {
    fr: "Elle a été modifiée sur un autre onglet ou appareil. Ta version est enregistrée comme une nouvelle note, l'autre est conservée.",
    en: "It was changed in another tab or on another device. Your version is saved as a new note; the other one is kept.",
  },
  conflictCopySuffix: { fr: "ma version", en: "my version" },
  toastNoteDeleted: { fr: "Note supprimée", en: "Note deleted" },
  toastNoteRenamed: { fr: "Note renommée", en: "Note renamed" },
  toastErrorTitle: { fr: "Échec", en: "Failed" },
  toastErrorUnknown: { fr: "Erreur inconnue.", en: "Unknown error." },
  unsavedChanges: { fr: "Modifications non enregistrées", en: "Unsaved changes" },
  renameDialogTitle: { fr: "Renommer la note", en: "Rename note" },

  // components/notes/NoteCard.tsx
  rename: { fr: "Renommer", en: "Rename" },
  delete: { fr: "Supprimer", en: "Delete" },
  noteOptionsAriaLabel: { fr: "Options de la note", en: "Note options" },

  // Sidebar (search + collapse)
  searchPlaceholder: { fr: "Rechercher une note...", en: "Search notes..." },
  collapseSidebarAriaLabel: { fr: "Réduire la liste", en: "Collapse list" },
  expandSidebarAriaLabel: { fr: "Afficher la liste", en: "Show list" },
  noSearchResults: { fr: "Aucune note ne correspond à ta recherche.", en: "No notes match your search." },

  // Editor chrome
  emptySelectionTitleWithNotes: { fr: "Choisis une note à ouvrir", en: "Choose a note to open" },
  emptySelectionBodyWithNotes: { fr: "Sélectionne une note dans la liste à gauche, ou lance-en une nouvelle.", en: "Select a note from the list on the left, or start a new one." },
  emptySelectionBodyNoNotes: { fr: "Note un résumé, une astuce ou une idée à retenir — elle sera toujours là.", en: "Jot down a summary, a tip, or an idea worth keeping — it'll always be here." },
  savingLabel: { fr: "Enregistrement...", en: "Saving..." },
  saveErrorLabel: { fr: "Échec de l'enregistrement — réessaie", en: "Save failed — try again" },
  saveErrorKeptLabel: { fr: "Pas encore sur ton compte — gardée sur cet appareil", en: "Not on your account yet — kept on this device" },
  toastDraftRestoredTitle: { fr: "Ton brouillon est revenu", en: "Your draft is back" },
  toastDraftRestoredBody: {
    fr: "Ces modifications n'avaient pas encore été enregistrées sur ton compte. Elles le seront dans un instant.",
    en: "These changes had not been saved to your account yet. They will be in a moment.",
  },
  restoreBeforeAi: { fr: "Revenir à mon texte d'avant l'IA", en: "Go back to my text from before the AI" },
  undo: { fr: "Annuler", en: "Undo" },
  toastBeforeAiRestored: { fr: "Ton texte d'origine est revenu", en: "Your original text is back" },
  loadFailed: {
    fr: "Tes notes n'ont pas pu être chargées. Elles ne sont pas perdues : réessaie dans un instant.",
    en: "Your notes couldn't be loaded. They aren't lost: try again in a moment.",
  },
  savedLabel: { fr: "Enregistré", en: "Saved" },
  saveButton: { fr: "Sauvegarder", en: "Save" },
  organizeButton: { fr: "Organiser avec l'IA", en: "Organize with AI" },
  organizingLabel: { fr: "Organisation en cours...", en: "Organizing..." },
  organizeSuccessToast: { fr: "Note organisée ! Ton texte d'avant reste disponible au-dessus de la note.", en: "Note organized! Your earlier text stays available above the note." },
  summarizeButton: { fr: "Résumé IA", en: "AI summary" },
  summaryTitle: { fr: "Résumé", en: "Summary" },
  summaryErrorToast: { fr: "Impossible de générer un résumé pour l'instant.", en: "Couldn't generate a summary right now." },
  backToListAriaLabel: { fr: "Retour à la liste", en: "Back to list" },
  fullscreenAriaLabel: { fr: "Mode focus", en: "Focus mode" },
  exitFullscreenAriaLabel: { fr: "Quitter le mode focus", en: "Exit focus mode" },
  deleteNoteAriaLabel: { fr: "Supprimer la note", en: "Delete note" },

  // Rename dialog
  cancel: { fr: "Annuler", en: "Cancel" },

  // Delete confirm dialog
  deleteDialogTitle: { fr: "Supprimer la note ?", en: "Delete this note?" },
  deleteDialogBodySuffix: { fr: "sera supprimée définitivement", en: "will be permanently deleted" },
  deleteDialogBodyUnsavedSuffix: {
    fr: ", y compris les modifications non enregistrées que tu es en train d'écrire",
    en: ", including the unsaved changes you're currently writing",
  },
  deleteDialogBodyEnd: { fr: ". Cette action est irréversible.", en: ". This action is irreversible." },

  // « Mes surlignages » (app/dashboard/(shell)/notes/highlights)
  highlightsTitle: { fr: "Mes surlignages", en: "My highlights" },
  highlightsSubtitle: { fr: "Tout ce que tu as surligné dans tes leçons, au même endroit.", en: "Everything you highlighted in your lessons, in one place." },
  highlightsSearch: { fr: "Chercher dans tes surlignages", en: "Search your highlights" },
  highlightsAll: { fr: "Toutes", en: "All" },
  highlightsYellow: { fr: "Jaune", en: "Yellow" },
  highlightsGreen: { fr: "Vert", en: "Green" },
  highlightsRed: { fr: "Rouge", en: "Red" },
  highlightsBlue: { fr: "Bleu", en: "Blue" },
  highlightsAllModules: { fr: "Tous les modules", en: "All modules" },
  highlightsOne: { fr: "1 passage", en: "1 passage" },
  highlightsCount: { fr: "{n} passages", en: "{n} passages" },
  highlightsPartial: { fr: "Seuls tes {n} surlignages les plus récents sont affichés.", en: "Only your {n} most recent highlights are shown." },
  highlightsNoMatch: { fr: "Aucun passage ne correspond.", en: "No passage matches." },
  highlightsMore: { fr: "Afficher la suite ({n})", en: "Show more ({n})" },
  highlightsUnfold: { fr: "Lire en entier", en: "Read it all" },
  highlightsFold: { fr: "Réduire", en: "Show less" },
  highlightsOpen: { fr: "Ouvrir la leçon", en: "Open the lesson" },
  highlightsRemove: { fr: "Retirer", en: "Remove" },
  highlightsRemoved: { fr: "Surlignage retiré", en: "Highlight removed" },
  highlightsNotRemoved: { fr: "Ce surlignage n'a pas pu être retiré. Réessaie dans un instant.", en: "This highlight couldn't be removed. Try again in a moment." },
  highlightsChat: { fr: "Copilot", en: "Copilot" },
  highlightsSynthesis: { fr: "Synthèse de module", en: "Module summary" },
  highlightsExam: { fr: "Correction d'examen", en: "Exam correction" },
  highlightsEmptyTitle: { fr: "Rien de surligné pour l'instant", en: "Nothing highlighted yet" },
  highlightsEmptyBody: {
    fr: "Dans une leçon, sélectionne un passage et choisis une couleur : tu le retrouveras ici.",
    en: "In a lesson, select a passage and pick a colour: you will find it here.",
  },
  highlightsLoadFailed: {
    fr: "Tes surlignages n'ont pas pu être chargés. Ils ne sont pas perdus : réessaie dans un instant.",
    en: "Your highlights couldn't be loaded. They aren't lost: try again in a moment.",
  },

  // Editor toolbar (components/notes/EditorToolbar.tsx) — aria-labels/titles, execCommand-driven
  toolbarBold: { fr: "Gras", en: "Bold" },
  toolbarItalic: { fr: "Italique", en: "Italic" },
  toolbarUnderline: { fr: "Souligné", en: "Underline" },
  toolbarHeading2: { fr: "Titre", en: "Heading" },
  toolbarHeading3: { fr: "Sous-titre", en: "Subheading" },
  toolbarBulletList: { fr: "Liste à puces", en: "Bullet list" },
  toolbarNumberedList: { fr: "Liste numérotée", en: "Numbered list" },
  toolbarHighlight: { fr: "Surligner", en: "Highlight" },
} satisfies Record<string, Record<Language, string>>;

export function tNotes(key: keyof typeof NOTES_TRANSLATIONS, language: Language): string {
  return NOTES_TRANSLATIONS[key][language];
}
