/** Words of the presentation's own controls, in the language of the app (the slides have theirs). */
export interface PresentationText {
  close: string;
  previous: string;
  next: string;
  pen: string;
  penOff: string;
  notes: string;
  slides: string;
  landscape: string;
  upright: string;
  fullscreen: string;
  exitFullscreen: string;
  annotated: string;
  position: (n: number, total: number) => string;
  tools: { pen: string; marker: string; eraser: string };
  colors: readonly [string, string, string, string];
  sizes: readonly [string, string, string];
  undo: string;
  clear: string;
  storageFull: string;
}

export const PRESENTATION_TEXT: Record<"fr" | "en", PresentationText> = {
  fr: {
    close: "Quitter la présentation",
    previous: "Slide précédent",
    next: "Slide suivant",
    pen: "Stylo",
    penOff: "Ranger le stylo",
    notes: "Notes détaillées",
    slides: "Tous les slides",
    landscape: "Afficher en paysage",
    upright: "Revenir en portrait",
    fullscreen: "Plein écran",
    exitFullscreen: "Quitter le plein écran",
    annotated: "annoté",
    position: (n, total) => `Slide ${n} sur ${total}`,
    tools: { pen: "Stylo", marker: "Surligneur", eraser: "Gomme" },
    colors: ["Blanc cassé", "Cyan", "Ambre", "Corail"],
    sizes: ["Fin", "Moyen", "Épais"],
    undo: "Annuler",
    clear: "Effacer ce slide",
    storageFull: "Le stockage de ce navigateur est plein : tes derniers tracés ne seront pas gardés.",
  },
  en: {
    close: "Leave the presentation",
    previous: "Previous slide",
    next: "Next slide",
    pen: "Pen",
    penOff: "Put the pen away",
    notes: "Detailed notes",
    slides: "All slides",
    landscape: "Show in landscape",
    upright: "Back to portrait",
    fullscreen: "Full screen",
    exitFullscreen: "Leave full screen",
    annotated: "annotated",
    position: (n, total) => `Slide ${n} of ${total}`,
    tools: { pen: "Pen", marker: "Highlighter", eraser: "Eraser" },
    colors: ["Off-white", "Cyan", "Amber", "Coral"],
    sizes: ["Thin", "Medium", "Thick"],
    undo: "Undo",
    clear: "Clear this slide",
    storageFull: "This browser's storage is full: your latest strokes will not be kept.",
  },
};
