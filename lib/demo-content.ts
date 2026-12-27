import {
  BookOpenText,
  ScrollText,
  Stethoscope,
  ListChecks,
  Presentation,
  FileImage,
  GalleryHorizontalEnd,
  Headphones,
  type LucideIcon,
} from "lucide-react";
import { INFOGRAPHIC_ENABLED, SLIDES_ENABLED } from "@/lib/feature-flags";

export type DemoSectionId =
  | "explication"
  | "resume"
  | "cas_clinique"
  | "qcm"
  | "tableau_live"
  | "slides"
  | "infographic"
  | "audio";

/**
 * The 5 original sections: JSON/text content, validated against a Zod
 * schema, generated+saved through the generic /api/studio/generate pipeline
 * (STUDIO_PROMPT_CONFIG, STUDIO_SCHEMAS, SECTION_TO_COLUMN). "infographic"
 * and "audio" are excluded — "infographic" is IMAGE-based (the illustrated
 * Fiche de Synthèse, lib/ai/infographic-sheet.ts) and "audio" is
 * AUDIO-based (openai/gpt-audio-mini via OpenRouter), neither has a JSON
 * schema, neither is saved as a studio_courses column (they live in their
 * own shared cache tables instead — studio_infographic_cache /
 * studio_podcast_cache, see each table's own comment in supabase/schema.sql),
 * and each is generated through its own dedicated route
 * (app/api/studio/infographic/route.ts, app/api/studio/podcast/route.ts).
 * This narrower type is what every `Record<_, ...>` mapping built for the
 * generic pipeline (STUDIO_PROMPT_CONFIG etc.) should use instead of the
 * full DemoSectionId, so TypeScript itself enforces that neither is ever
 * accidentally routed through that pipeline.
 *
 * "slides" (product order 2026-12-26) is a new feature, unrelated to the
 * Slides tab once removed from here: its decks are files of a private
 * bucket (app/api/studio/slides, lib/slides/store.ts), not a column.
 */
// tableau_live: its chapters are saved in studio_live_chapters (app/api/studio/live), not in a studio_courses column.
export type JsonSectionId = Exclude<DemoSectionId, "infographic" | "audio" | "tableau_live" | "slides">;

export interface DemoSection {
  id: DemoSectionId;
  label: string;
  icon: LucideIcon;
  content: string;
  /** Per-tab color identity for the Studio sidebar (literal Tailwind classes). */
  accent: {
    /** Applied to the whole button when the tab is active. */
    active: string;
    /** Colored icon "badge" chip, shown in every state. */
    chip: string;
    /** Premium hover state (colored glow + lift) when the tab is idle. */
    hover: string;
  };
}

export function buildDemoAskPrompt(selectedText: string): string {
  return `L'étudiant demande une explication détaillée sur ce passage précis de son cours de médecine : "${selectedText}". Explique-le comme un professeur de manière simple et précise.`;
}

export function buildDemoTranslatePrompt(selectedText: string): string {
  return `Traduis ce terme ou passage médical en arabe et en français courant : "${selectedText}".`;
}

/** The Studio tiles students can open — DEMO_SECTIONS minus the features withdrawn by lib/feature-flags.ts. */
export function visibleStudioSections(sections: DemoSection[] = DEMO_SECTIONS): DemoSection[] {
  return sections.filter((section) => (section.id !== "infographic" || INFOGRAPHIC_ENABLED) && (section.id !== "slides" || SLIDES_ENABLED));
}

export const DEMO_SECTIONS: DemoSection[] = [
  {
    id: "explication",
    label: "Explication Ultra-Détaillée",
    icon: BookOpenText,
    accent: {
      active: "border-blue-300 bg-blue-50 text-blue-800",
      chip: "bg-blue-100 text-blue-600",
      hover: "hover:-translate-y-1 hover:bg-blue-50 hover:text-blue-600 hover:shadow-md",
    },
    // The text lives in lib/demo-explication-content.ts (DEMO_EXPLICATION_CONTENT), loaded only where it is shown.
    content: "",
  },
  {
    id: "resume",
    label: "Résumé",
    icon: ScrollText,
    accent: {
      active: "border-emerald-300 bg-emerald-50 text-emerald-800",
      chip: "bg-emerald-100 text-emerald-600",
      hover: "hover:-translate-y-1 hover:bg-emerald-50 hover:text-emerald-600 hover:shadow-md",
    },
    content: `## Résumé Express : Appendicite Aiguë

*   **Définition :** Inflammation de l'appendice, cul-de-sac accroché au cæcum.
*   **Cause :** Obstruction de la lumière appendiculaire (hyperplasie lymphoïde chez le jeune, stercolithe chez l'adulte).
*   **Clinique :** Douleur péri-ombilicale migrant vers la Fosse Iliaque Droite (point de McBurney), fièvre modérée, nausées.
*   **Signes associés :** Défense abdominale en FID, signe de Blumberg (douleur à la décompression).
*   **Diagnostic :** Clinique + biologie (hyperleucocytose) + échographie/scanner si doute.
*   **Traitement :** Appendicectomie, en urgence.

> **Note du prof :** Si tu ne dois retenir qu'une phrase : douleur qui migre du nombril vers la FID = appendicite jusqu'à preuve du contraire.`,
  },
  {
    id: "cas_clinique",
    label: "Cas Clinique",
    icon: Stethoscope,
    accent: {
      active: "border-purple-300 bg-purple-50 text-purple-800",
      chip: "bg-purple-100 text-purple-600",
      hover: "hover:-translate-y-1 hover:bg-purple-50 hover:text-purple-600 hover:shadow-md",
    },
    content: `## Cas Clinique : À toi de jouer, Yacine

Amine, 19 ans, se présente aux urgences pour une douleur abdominale débutée la veille au soir autour du nombril, de type crampe, puis migrant ce matin vers la fosse iliaque droite. Il présente une fièvre à 38.2°C, des nausées sans vomissement, et une défense à la palpation de la FID.

**Questions :**
1. Quel est ton diagnostic le plus probable, et pourquoi ?
2. Quel signe clinique iras-tu rechercher pour le confirmer ?
3. Quel examen complémentaire demanderais-tu en première intention ?

> **Indice du prof :** Relis bien la section "Clinique" de l'explication détaillée — la chronologie de la douleur est la clé de ce cas.`,
  },
  {
    id: "qcm",
    label: "Examen QCMs",
    icon: ListChecks,
    accent: {
      active: "border-indigo-300 bg-indigo-50 text-indigo-800",
      chip: "bg-indigo-100 text-indigo-600",
      hover: "hover:-translate-y-1 hover:bg-indigo-50 hover:text-indigo-600 hover:shadow-md",
    },
    content: `## QCM : Teste-toi sur l'Appendicite

**1. Quelle est la cause la plus fréquente d'obstruction appendiculaire chez l'adulte ?**
A. Hyperplasie lymphoïde
B. Stercolithe
C. Tumeur carcinoïde
D. Corps étranger

**2. Le point de McBurney se situe :**
A. Au tiers interne de la ligne ombilic - épine iliaque antéro-supérieure
B. Au tiers externe de cette même ligne
C. Sur la ligne médiane sous-ombilicale
D. Au niveau du flanc gauche

**3. Le signe de Blumberg correspond à :**
A. Une douleur à la palpation profonde
B. Une douleur à la décompression brutale
C. Une douleur uniquement nocturne
D. Une contracture généralisée

> **Réponses :** 1-B, 2-B, 3-B. Si tu as tout bon, tu es prêt(e) pour la garde de chirurgie !`,
  },
  {
    id: "tableau_live",
    label: "Cours au Tableau Live",
    icon: Presentation,
    accent: {
      active: "border-sky-300 bg-sky-50 text-sky-800",
      chip: "bg-sky-100 text-sky-600",
      hover: "hover:-translate-y-1 hover:bg-sky-50 hover:text-sky-600 hover:shadow-md",
    },
    // Never rendered as markdown: the tile opens components/course/workspace/live/StudioLiveCourse,
    // which plays the whole course on the Mode Tableau board, chapter after chapter.
    content: `## Cours au Tableau Live

Ton cours entier, expliqué mot à mot au tableau, chapitre après chapitre, avec des dessins et des schémas en couleurs. Mets en pause quand tu veux et pose ta question au micro.`,
  },
  {
    id: "slides",
    label: "Slides",
    icon: GalleryHorizontalEnd,
    accent: {
      active: "border-teal-300 bg-teal-50 text-teal-800",
      chip: "bg-teal-100 text-teal-600",
      hover: "hover:-translate-y-1 hover:bg-teal-50 hover:text-teal-600 hover:shadow-md",
    },
    // Never rendered as markdown in a course: the tile opens components/slides/StudioSlides.
    content: `## Slides

Ton cours transformé en une présentation illustrée de 12 à 22 slides : illustrations médicales, schémas, tableaux, scores et cas cliniques. Tu l'ouvres en plein écran, en français, en anglais ou en arabe, et tu écris dessus au stylo.`,
  },
  {
    id: "infographic",
    label: "Infographie / Fiche de Synthèse",
    icon: FileImage,
    accent: {
      active: "border-rose-300 bg-rose-50 text-rose-800",
      chip: "bg-rose-100 text-rose-600",
      hover: "hover:-translate-y-1 hover:bg-rose-50 hover:text-rose-600 hover:shadow-md",
    },
    // Never actually rendered as markdown — this tile's real content is an
    // image (activeCourse.infographicUrl), not this string. Kept only for
    // parity with the other DemoSection entries and the legacy hardcoded
    // demo course, which has no image to show here.
    content: `## Infographie / Fiche de Synthèse

Une fiche de synthèse illustrée du cours — son titre, ses six notions clés et leurs points essentiels, entourés de schémas anatomiques et médicaux, réunis dans une seule image.`,
  },
  {
    id: "audio",
    label: "Podcast Audio",
    icon: Headphones,
    accent: {
      active: "border-orange-300 bg-orange-50 text-orange-800",
      chip: "bg-orange-100 text-orange-600",
      hover: "hover:-translate-y-1 hover:bg-orange-50 hover:text-orange-600 hover:shadow-md",
    },
    // Never actually rendered as markdown — this tile's real content is a
    // single audio file (activeCourse.audioUrl), not this string.
    content: `## Podcast Audio

Un épisode de podcast de 10 à 15 minutes qui reprend le cours à voix haute — mélange français médical et darija, pour réviser en écoutant, même en déplacement.`,
  },
];
