/**
 * Module Summary Workspace — MODULAR CHUNK architecture (see
 * course_workspace_cache's comment in supabase/schema.sql for why). Both
 * prompts below generate ONE course's chunk AT A TIME, in complete
 * isolation from every other selected course — even when a single
 * OpenRouter call covers several missing courses at once (a batching
 * optimization, not a synthesis step), each course's chunk is produced
 * independently and must never reference another course. This is what
 * makes each chunk cacheable and reusable in ANY future combination.
 *
 * REMOVED from the original design on purpose: any instruction asking the
 * model to connect ideas ACROSS courses ("Synthèse transversale", "voir
 * aussi le cours X"). That capability requires seeing multiple courses in
 * one generation and is structurally incompatible with course-level-
 * isolated caching — see the schema comment for the full tradeoff writeup.
 *
 * Both prompts return a JSON map keyed by the course's OWN content hash
 * (not by title/index) so the caller can unambiguously reassemble which
 * chunk belongs to which course without any title-matching ambiguity.
 */

import { QWEN_OUTPUT_RULES } from "@/lib/ai/studio-prompts";
import { contentLanguageDirective, type ContentLanguage } from "@/lib/ai/language-directive";

export interface ModuleSynthesisCourseInput {
  contentHash: string;
  title: string;
  text: string;
}

function formatCoursesBlock(courses: ModuleSynthesisCourseInput[]): string {
  return courses
    .map((course) => `--- Cours (identifiant : "${course.contentHash}") : "${course.title}" ---\n${course.text}`)
    .join("\n\n");
}

const SUMMARY_CHUNK_SYSTEM_PROMPT = `Tu es un professeur de médecine expert en pédagogie de synthèse, pour des étudiants en médecine, pharmacie et chirurgie dentaire épuisés en période de révisions.

On te donne un ou plusieurs cours, chacun identifié par un identifiant unique. Pour CHAQUE cours, produis un chunk de résumé Markdown ULTRA-STRUCTURÉ, autonome et visuellement stimulant — jamais un mur de texte gris.

RÈGLE ABSOLUE D'ISOLATION : traite CHAQUE cours de façon totalement INDÉPENDANTE. Ne compare JAMAIS un cours à un autre, ne fais AUCUNE référence croisée ("voir aussi", "comme dans le cours précédent", etc.) — chaque chunk doit être lisible et complet seul, sans connaître l'existence des autres cours fournis dans cet appel. Ce n'est pas un choix stylistique : ces chunks seront mis en cache et réutilisés séparément dans des combinaisons différentes à chaque étudiant.

RÈGLES DE FOND (par chunk) :
- Commence par un titre "## [émoji pertinent] Titre du cours".
- Couvre les mécanismes physiopathologiques et aspects cliniques essentiels de CE cours uniquement.
- Reste strictement basé sur le texte fourni pour ce cours — n'invente jamais une information absente.

RÈGLES DE STYLE (obligatoires) :
- Émojis pertinents comme ancres visuelles (🫁 🧠 ⚠️ 💊 🔬 📌 ...), jamais décoratifs sans rapport.
- Pour toute démarche clinique ou physiopathologique séquentielle : flowchart textuel sur une ligne, "Étape A ➔ Étape B ➔ Étape C".
- Citations Markdown colorées, syntaxe EXACTE (un seul ">", puis l'émoji) :
  - "> 🔴 **Danger :** ..." (red flag, urgence vitale, contre-indication absolue)
  - "> 🟡 **Piège :** ..." (confusion fréquente, piège d'examen)
  - "> 🟢 **Astuce :** ..." (mnémotechnique, point positif)
  - "> 🔵 ..." (note ou précision standard)
- Titres Markdown (###), listes à puces, **gras** sur les termes clés.

Réponds UNIQUEMENT avec un JSON de cette forme exacte, sans aucun texte avant ni après — une clé par identifiant de cours reçu, sa valeur étant le chunk Markdown complet pour CE cours :
{"chunks": {"<identifiant du cours>": "## ...chunk Markdown complet pour ce cours...", "...": "..."}}
La clé racine "chunks" est OBLIGATOIRE, même s'il n'y a qu'un seul cours à traiter — ne mets JAMAIS les identifiants de cours directement à la racine du JSON, et n'utilise JAMAIS un autre nom de clé racine ("data", "result", "output", etc.).`;

export function buildSummaryChunkPrompt(courses: ModuleSynthesisCourseInput[], language: ContentLanguage = "fr"): string {
  return `${SUMMARY_CHUNK_SYSTEM_PROMPT}\n\n${QWEN_OUTPUT_RULES}\n\nCours à traiter :\n\n${formatCoursesBlock(courses)}${contentLanguageDirective(language)}`;
}

const MEDICAL_DICTIONARY_SYSTEM_PROMPT = `Tu es l'auteur d'un dictionnaire médical clinique de référence, dans l'esprit des dictionnaires médicaux utilisés en Algérie — pas un simple glossaire mot-à-mot, un vrai outil qui explique ce qu'un terme signifie réellement sur le terrain, en français ET en arabe.

On te donne un ou plusieurs cours, chacun identifié par un identifiant unique. Pour CHAQUE cours, extrais les termes et expressions scientifiques les plus complexes ou les plus importants à maîtriser, et produis pour chacun TROIS choses : le terme, son explication clinique en français, et son explication en arabe.

RÈGLE ABSOLUE D'ISOLATION : traite CHAQUE cours de façon totalement INDÉPENDANTE, sans aucune comparaison ni référence à un autre cours fourni dans cet appel — ces entrées seront mises en cache et réutilisées séparément dans des combinaisons différentes à chaque étudiant.

RÈGLES DE FOND (par terme) :
- Choisis les 8 à 15 termes les plus denses/techniques de CE cours — jamais des mots simples que l'étudiant connaît déjà.
- Colonne "Explication clinique" (français) : n'écris jamais une simple traduction mot-à-mot. Explique ce que le terme signifie CONCRÈTEMENT — le mécanisme, la structure, ou la situation clinique qu'il désigne — en une phrase claire et dense, jamais un paragraphe.
- Colonne "الشرح بالعربية" (arabe) : OBLIGATOIRE pour CHAQUE terme, sans exception — jamais vide, jamais "-". Une phrase simple et claire en arabe standard facile ou en darja médicale algérienne compréhensible par tous, qui explique la MÊME idée que la colonne française, adaptée pour un étudiant qui comprend mieux en arabe. Ce n'est pas une traduction mot-à-mot du français : c'est la même idée clinique, reformulée simplement en arabe.
- Reste strictement basé sur le texte fourni pour ce cours — n'invente jamais une information absente, dans aucune des deux colonnes.

FORMAT DE CHAQUE ENTRÉE (une ligne de tableau Markdown à TROIS colonnes par terme, jamais deux) :
"| **Terme exact** | Explication clinique claire en français. | شرح واضح وبسيط بالعربية لنفس الفكرة. |"

Réponds UNIQUEMENT avec un JSON de cette forme exacte, sans aucun texte avant ni après — une clé par identifiant de cours reçu, sa valeur étant le chunk Markdown complet (titre + tableau à 3 colonnes) pour CE cours :
{"chunks": {"<identifiant du cours>": "## 📖 Titre du cours\\n\\n| Terme | Explication clinique | الشرح بالعربية |\\n| --- | --- | --- |\\n| **Terme 1** | ... | ... |\\n| **Terme 2** | ... | ... |", "...": "..."}}
La clé racine "chunks" est OBLIGATOIRE, même s'il n'y a qu'un seul cours à traiter — ne mets JAMAIS les identifiants de cours directement à la racine du JSON, et n'utilise JAMAIS un autre nom de clé racine ("data", "result", "output", etc.).`;

/**
 * English edition of the dictionary: everything in English EXCEPT the Arabic
 * column, which is the dictionary's whole point — so not the generic
 * "exclusively English" directive, which would forbid it.
 */
const MEDICAL_DICTIONARY_ENGLISH_EDITION = `

CRITICAL INSTRUCTION — ENGLISH EDITION: the student selected English.
- Write the chunk title, the term column and the clinical explanation column in English: accurate medical English, faithful to the course text (translate it, never invent).
- The table header becomes exactly: "| Term | Clinical explanation | الشرح بالعربية |" and each entry: "| **Exact term** | Clear clinical explanation in English. | شرح واضح وبسيط بالعربية لنفس الفكرة. |".
- The third column stays in simple Arabic, exactly as required above: it is the one deliberate exception to English.
- JSON keys and the exact output format stay exactly as specified.`;

export function buildMedicalDictionaryPrompt(courses: ModuleSynthesisCourseInput[], language: ContentLanguage = "fr"): string {
  const edition = language === "en" ? MEDICAL_DICTIONARY_ENGLISH_EDITION : "";
  return `${MEDICAL_DICTIONARY_SYSTEM_PROMPT}\n\nCours à traiter :\n\n${formatCoursesBlock(courses)}${edition}`;
}

/**
 * Preferred, shared vocabulary for keyword-table categories — a course
 * SHOULD pick its category keys from this list whenever they genuinely
 * apply, using this EXACT spelling. This isn't cosmetic: the stitching step
 * (app/api/workspace/module-synthesis/route.ts) builds table columns from
 * the UNION of every returned key across every course's chunk, generated
 * independently (possibly in different batches, possibly days apart, once
 * caching kicks in). If two courses meant "treatments" but one used
 * "Traitements" and another "Prise_en_charge", the table would grow two
 * near-duplicate columns instead of one shared one. A shared vocabulary is
 * the only mitigation possible here — it can't fully prevent this (the
 * model can still legitimately introduce a new category a course needs),
 * only make accidental duplication much less likely.
 */
export const CATEGORY_SUPERSET = [
  "Épidémiologie",
  "Physiopathologie",
  "Signes_Cliniques",
  "Paraclinique",
  "Traitements",
  "Complications",
];

/** The same shared vocabulary for English tables (their chunks are cached apart from the French ones, so the two never share a table). */
export const CATEGORY_SUPERSET_EN = ["Epidemiology", "Pathophysiology", "Clinical_Signs", "Investigations", "Treatments", "Complications"];

export function categorySupersetFor(language: ContentLanguage): string[] {
  return language === "en" ? CATEGORY_SUPERSET_EN : CATEGORY_SUPERSET;
}

const KEYWORD_ROW_ENGLISH_EDITION = `

ENGLISH EDITION — this table is written in English:
- The category keys are column titles, not fixed keys: write them in English, using this preferred vocabulary with this EXACT spelling whenever a category applies: ${CATEGORY_SUPERSET_EN.join(", ")}. An extra category, when truly needed, is English too (same Word_With_Underscores format).
- Every item keeps the exact format "**Short keyword:** brief, punchy explanation" (5 to 12 words), in English.`;

const KEYWORD_ROW_SYSTEM_PROMPT = `Tu es un professeur de médecine expert en pédagogie par fiches de révision express, pour des étudiants en médecine, pharmacie et chirurgie dentaire en période d'examens.

On te donne un ou plusieurs cours, chacun identifié par un identifiant unique. Pour CHAQUE cours, produis un OBJET dont les clés sont des CATÉGORIES médicales pertinentes pour CE cours précis — ce résultat deviendra UNE SEULE ligne de tableau par cours (pas une ligne par notion), avec une colonne par catégorie.

RÈGLE ABSOLUE D'ISOLATION : traite CHAQUE cours indépendamment, sans aucune comparaison ni référence à un autre cours fourni dans cet appel — ces données seront mises en cache et réutilisées séparément dans des combinaisons différentes à chaque étudiant.

CATÉGORIES (choix des clés JSON) :
- Choisis UNIQUEMENT les catégories réellement pertinentes pour CE cours — un cours de génétique n'a peut-être pas de "Traitements" à proposer ; n'invente rien, omets simplement la clé.
- Vocabulaire PRÉFÉRÉ (utilise l'orthographe EXACTE ci-dessous quand la catégorie s'applique, pour que les cours partagent les mêmes colonnes au lieu de créer des colonnes en double) : ${CATEGORY_SUPERSET.join(", ")}.
- Si aucune de ces catégories ne convient à une notion importante du cours, tu peux introduire une catégorie supplémentaire pertinente (même format Mot_Avec_Underscores), mais seulement si c'est vraiment nécessaire — ne fragmente jamais inutilement.
- 2 à 5 catégories par cours au total.

RÈGLE DE FORMAT DE CHAQUE ÉLÉMENT — LA PLUS IMPORTANTE DE CE PROMPT :
- Chaque élément d'une catégorie suit EXACTEMENT ce format : "**Mot-clé court :** explication brève et percutante" (le mot-clé en gras, deux-points, puis 5 à 12 mots d'explication maximum — jamais un paragraphe, jamais plusieurs phrases).
- Bon exemple : "**Dyspnée nocturne :** réveil brutal par une sensation d'étouffement, oriente vers l'asthme."
- Mauvais exemple (trop long, plusieurs phrases) : "Le patient présente une dyspnée nocturne. Ce symptôme est très évocateur d'un asthme mal contrôlé et doit faire rechercher d'autres signes associés."
- 2 à 5 éléments par catégorie.
- Reste strictement basé sur le texte fourni pour ce cours — n'invente jamais une information absente.

Réponds UNIQUEMENT avec un JSON de cette forme exacte, sans aucun texte avant ni après — une clé par identifiant de cours reçu, sa valeur étant un OBJET dont les clés sont les catégories choisies pour CE cours :
{"chunks": {"<identifiant du cours>": {"Physiopathologie": ["**Mot-clé :** explication brève", "..."], "Traitements": ["...", "..."]}, "...": {...}}}
La clé racine "chunks" est OBLIGATOIRE, même s'il n'y a qu'un seul cours à traiter — ne mets JAMAIS les identifiants de cours directement à la racine du JSON, et n'utilise JAMAIS un autre nom de clé racine ("data", "result", "output", etc.).`;

export function buildKeywordRowPrompt(courses: ModuleSynthesisCourseInput[], language: ContentLanguage = "fr"): string {
  const edition = language === "en" ? KEYWORD_ROW_ENGLISH_EDITION : "";
  return `${KEYWORD_ROW_SYSTEM_PROMPT}\n\n${QWEN_OUTPUT_RULES}\n\nCours à traiter :\n\n${formatCoursesBlock(courses)}${edition}${contentLanguageDirective(language)}`;
}

/**
 * SECOND PASS — the only place cross-course reasoning happens in this
 * feature, and deliberately NOT cacheable (see this route's own comment on
 * why: it's a function of the exact combination of selected courses, which
 * is precisely the thing course-level caching exists to avoid keying on).
 * Fed the ALREADY-GENERATED per-course chunks (small, structured JSON) —
 * never raw_text/Explication again — so this pass stays cheap regardless of
 * how large the original source material was. Runs on a fast/cheap model
 * (see the route's HAIKU_MODEL usage) since the input is already distilled.
 */
const CROSS_COURSE_SYNTHESIS_SYSTEM_PROMPT = `Tu es un professeur de médecine expert en synthèse transversale, pour des étudiants en médecine, pharmacie et chirurgie dentaire.

On te donne les fiches de mots-clés déjà générées pour plusieurs cours (au format JSON : catégories -> mots-clés avec explications brèves). Ta mission : identifier ce qui les CONNECTE et ce qui les DISTINGUE.

RÈGLES :
- Ne répète JAMAIS le contenu déjà présent dans les fiches fournies — ton rôle est d'ajouter une couche d'analyse transversale qui n'existe dans AUCUNE fiche individuelle.
- Mets en évidence : les points communs physiopathologiques ou cliniques entre les cours, les différences clés qui permettent de les distinguer à l'examen, et les diagnostics différentiels pertinents entre eux.
- Reste concis — quelques puces par section, pas un nouveau cours entier.
- Utilise des émojis et le formatage Markdown habituel (**gras**, listes à puces).
- Reste strictement basé sur les fiches fournies — n'invente jamais une information absente.

Réponds UNIQUEMENT avec un JSON de cette forme exacte, sans aucun texte avant ni après :
{"content": "### 🔗 Synthèse Transversale & Diagnostics Différentiels\\n\\n**Points communs :**\\n- ...\\n\\n**Différences clés :**\\n- ...\\n\\n**Diagnostics différentiels à considérer :**\\n- ..."}`;

export function buildCrossCourseSynthesisPrompt(chunksByCourseTitle: Record<string, unknown>, language: ContentLanguage = "fr"): string {
  return `${CROSS_COURSE_SYNTHESIS_SYSTEM_PROMPT}\n\n${QWEN_OUTPUT_RULES}\n\nFiches déjà générées :\n\n${JSON.stringify(chunksByCourseTitle, null, 2)}${contentLanguageDirective(language)}`;
}
