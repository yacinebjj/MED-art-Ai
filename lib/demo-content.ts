import {
  BookOpenText,
  ScrollText,
  Stethoscope,
  ListChecks,
  Presentation,
  FileImage,
  Headphones,
  type LucideIcon,
} from "lucide-react";
import { INFOGRAPHIC_ENABLED } from "@/lib/feature-flags";

export type DemoSectionId =
  | "explication"
  | "resume"
  | "cas_clinique"
  | "qcm"
  | "tableau_live"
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
 * (Slides tab removed by explicit product direction — Studio now focuses on
 * text, flashcards, and chat; see git history for the removed
 * app/api/studio/slides/route.ts, lib/ai/slides-prompts.ts,
 * lib/studio-slides-cache.ts, and the SlideDeckViewer/SlidesGeneratingLabel
 * components if this ever needs resurrecting.)
 */
// tableau_live: its chapters are saved in studio_live_chapters (app/api/studio/live), not in a studio_courses column.
export type JsonSectionId = Exclude<DemoSectionId, "infographic" | "audio" | "tableau_live">;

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

/**
 * What "Ask MedArt" asks about the passage when the student typed no question
 * of their own. INTERNAL: the model reads it, the student never does — their
 * bubble, its Copier/Modifier menu and the exported conversation show the
 * passage alone (chatBubbleText below). It still travels inside the message
 * itself, not only in the server's Ask MedArt prompt
 * (lib/chat-system-prompt.ts's ASK_MEDART_SYSTEM_PROMPT_*): « Régénérer »
 * re-sends a message exactly as it was sent, through the normal chat path,
 * without the selection — this sentence is then the whole request.
 */
const ASK_MEDART_INSTRUCTION =
  "Explique-moi ce passage pour que je le comprenne vraiment, même sans aucune notion de médecine : pars d'une image de la vie de tous les jours, puis déroule le raisonnement étape par étape, chaque étape découlant de la précédente, en paragraphes fluides et sans liste à puces. Reste fidèle au passage, garde ses termes médicaux exacts en les rendant concrets, et termine par ce qu'il faut en retenir.";

/** Earlier wordings of ASK_MEDART_INSTRUCTION, still inside saved conversations (course_chat_history) — hidden the same way. */
const PAST_ASK_MEDART_INSTRUCTIONS: readonly string[] = [
  "Agis comme un professeur de médecine expert. L'étudiant n'a pas compris cette partie du cours. Explique ce passage en détail, de manière pédagogique, très précise et professionnelle, en te basant strictement sur le passage sélectionné ci-dessus.",
];

/**
 * Builds the final chat message for the composer's citation flow ("Ask
 * MedArt" quotes a passage above the input, the student types their own
 * question and sends). If the student sends without typing anything — a
 * very common "just explain this" click — the message would otherwise be
 * nothing but the bare quoted passage, which reads to the model as content
 * to acknowledge rather than a question to answer, producing a generic,
 * unfocused reply. Falling back to an explicit instruction here is what
 * keeps "Ask MedArt" reliably answering ABOUT the selection instead of just
 * echoing it back.
 *
 * The caller is responsible for sending this with `excludeFromHistory: true`
 * (see hooks/useCourseChat.ts) — the quote (and the resulting reply, which
 * is just as capable of anchoring later messages back onto the old topic)
 * must inform only this ONE exchange, never resend in later requests'
 * history.
 */
export function buildQuotedChatMessage(quotedText: string | null, typedText: string): string {
  const text = typedText.trim();
  if (!quotedText) return text;
  const question = text || ASK_MEDART_INSTRUCTION;
  return `> ${quotedText}\n\n${question}`;
}

/**
 * The text a student's own chat bubble shows for a message's `content`. An
 * "Ask MedArt" message sent without a typed question is the quoted passage
 * plus the internal instruction above: the bubble shows only the passage, as
 * the student selected it. Every other message — a typed question (quoted or
 * not), a « Traduire » request — is returned exactly as sent. Display only:
 * the message itself (what is sent, saved, re-sent by « Régénérer » and
 * recognized by isQuotedChatMessage) never changes.
 */
export function chatBubbleText(content: string): string {
  if (!content.startsWith("> ")) return content;
  for (const instruction of [ASK_MEDART_INSTRUCTION, ...PAST_ASK_MEDART_INSTRUCTIONS]) {
    const tail = `\n\n${instruction}`;
    if (!content.endsWith(tail)) continue;
    const passage = content.slice(2, content.length - tail.length).trim();
    return passage || content;
  }
  return content;
}

/** Whether `content` is a composer citation built by buildQuotedChatMessage above — used to recognize & re-exclude an "Ask MedArt" exchange loaded back from persisted history (course_chat_history has no separate flag column for this), since a fresh page load otherwise loses the live session's exclusion and reintroduces the same leak on the next message. */
export function isQuotedChatMessage(content: string): boolean {
  return content.startsWith("> ") && content.includes("\n\n");
}

/** The Studio tiles students can open — DEMO_SECTIONS minus the features withdrawn by lib/feature-flags.ts. */
export function visibleStudioSections(sections: DemoSection[] = DEMO_SECTIONS): DemoSection[] {
  return INFOGRAPHIC_ENABLED ? sections : sections.filter((section) => section.id !== "infographic");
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
