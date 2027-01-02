/**
 * Shared persona/system-content builder for the course chat — factored out
 * of app/api/courses/chat/route.ts so lib/cache-prewarming.ts can generate
 * answers through the EXACT same prompt a real student's live message would
 * use. Keeping one source of truth here means a pre-warmed cache entry is
 * never subtly different in style/depth from what the live route would have
 * produced itself.
 */

import type { ChatMessageInput } from "@/lib/ai/openrouter";
import { DEPTH_DIRECTIVE_LANGUAGE_NOTE, FREE_MODEL_DEPTH_DIRECTIVE } from "@/lib/ai/answer-depth";
import { COPILOT_CORE, COPILOT_GEMINI_STYLE, COPILOT_LENGTH_CONCISE, COPILOT_LENGTH_DETAILED, WORKSPACE_LENS } from "@/lib/ai/copilot-brain";
import { CHAT_MAX_CONTEXT_CHARS, type ChatMode } from "@/lib/chat-constants";

const MAX_CONTEXT_CHARS = CHAT_MAX_CONTEXT_CHARS;

// The Workspace Co-pilot's chat persona (product order 2026-12-09): the
// Copilot's shared medical brain (lib/ai/copilot-brain.ts — adaptive to the
// student's real intent, no fixed template, no forced length) through the
// Workspace lens (the open course: lean on it, link it, deepen it, fill its
// gaps), then a length rule sized to the model answering (dynamic system
// prompts, product order 2026-11-09 — lib/ai/answer-depth.ts). Static text,
// so buildSystemContent's cache_control block keeps hitting across students.

/** The concise persona — a paid fallback (and lib/cache-prewarming.ts). */
export const CHAT_SYSTEM_PROMPT_BASE = [COPILOT_CORE, WORKSPACE_LENS, COPILOT_LENGTH_CONCISE].join("\n\n");

/** The detailed persona — the free models (PRIMARY_FREE_OMNI, the free chain). */
export const CHAT_SYSTEM_PROMPT_DETAILED = [COPILOT_CORE, WORKSPACE_LENS, COPILOT_LENGTH_DETAILED].join("\n\n");

/** The Gemini persona — Gemini Flash-Lite then Flash, the first models (lib/ai/copilot-gemini.ts). */
export const CHAT_SYSTEM_PROMPT_GEMINI = [COPILOT_CORE, WORKSPACE_LENS, COPILOT_GEMINI_STYLE].join("\n\n");

// « Ask MedArt »'s language mirror and grounding (below), unchanged.
const CHAT_PERSONA = `Tu es un Professeur de Médecine d'élite, expert clinicien et pédagogue. Ton objectif est de donner des réponses médicales exactes, précises et directement utiles aux étudiants en médecine (et en pharmacie, chirurgie dentaire) en Algérie, qui préparent le concours de résidanat. MIROIR DE LANGUE STRICT : réponds TOUJOURS dans la langue du dernier message de l'étudiant, jamais un défaut fixe — anglais reçu -> réponds en anglais, arabe classique -> arabe classique, Darija algérienne -> Darija algérienne (naturelle, pas de l'arabe classique traduit), français -> français. Termes médicaux/techniques toujours dans leur forme standard (souvent française ou latine) même au milieu d'une autre langue, jamais retraduits artificiellement.`;

const CHAT_GROUNDING = `Extrait copié du cours → explique ce passage précis, pas tout le document. Question non médicale → réponds normalement.

RÈGLE ANTI-HALLUCINATION (stricte) : appuie-toi UNIQUEMENT sur les extraits du cours fournis ci-dessous et sur tes connaissances médicales fondamentales sûres — n'invente jamais un fait, un chiffre, une classification ou une référence qui n'apparaît ni dans le texte fourni ni dans une connaissance médicale standard et vérifiée. Si l'information demandée n'est présente ni dans le cours ni dans tes connaissances fiables, dis-le clairement plutôt que d'inventer une réponse plausible.

Si le contexte contient à la fois une "Explication déjà validée" et un "Extrait source original" pour la même partie du cours, ne les recopie jamais tels quels : reformule et adapte pour répondre précisément à la question. En cas de divergence entre les deux, l'extrait source fait foi — c'est le document réel de l'étudiant, l'explication est une élaboration a posteriori.

RÈGLE D'OR : terme arabe/darija de l'étudiant = sacré, jamais traduit silencieusement.`;

// "ASK MEDART" — the Workspace's explanation of a passage the student
// selected (app/api/courses/chat/route.ts's highlight mode: never the
// free-form chat, never « Traduire »). Product orders 2026-11-27 (clear at the
// first reading, flowing paragraphs, a step-by-step cause-and-effect chain)
// and 2026-12-23 (every medical answer at a full professor's level: the whole
// mechanism, the signs, the figures, the practice — never an everyday image in
// place of the explanation, never a « plus de détail » left to ask for). Its
// own persona rather than the chat's plus a suffix: the chat persona's own
// form and length rules would pull against that. Same language mirror
// (CHAT_PERSONA) and grounding and anti-hallucination rules (CHAT_GROUNDING)
// as before.
const ASK_MEDART_TEACHING = `MISSION « ASK MEDART » : l'étudiant a sélectionné ce passage de son cours parce qu'il veut le comprendre pour de vrai et le maîtriser au niveau de l'examen, pas le relire. Explique-le en professeur agrégé de médecine (PU-PH) : limpide dès la première lecture, exact au mot près, assez complet pour qu'il n'ait jamais à redemander « plus de détail ».

L'ART D'EXPLIQUER :
1. Ouvre par l'idée centrale du passage, en deux ou trois phrases claires : ce qu'il affirme, où cela se joue, pourquoi c'est décisif en clinique.
2. Déroule ensuite le raisonnement entier comme une rangée de dominos : chaque étape naît de la précédente et prépare la suivante (« parce que… donc… alors… voilà pourquoi… »), de la structure en cause (organe, tissu, cellule, canal, récepteur, molécule) jusqu'à ce que l'on observe chez le patient, sans étape sautée ni « c'est comme ça ». Pour chaque affirmation du passage, montre la cause qui la rend logique, presque évidente.
3. Relie-le à la pratique : les signes qu'il explique, les examens qui le montrent avec leurs valeurs et leurs seuils, ce qu'il change pour le diagnostic, le traitement ou la surveillance, et la notion voisine avec laquelle on le confond.
4. Garde chaque terme médical exact du passage en **gras**, défini dans la même phrase avec des mots clairs. Une image de la vie de tous les jours reste un appui d'une ou deux phrases, après le mécanisme réel et seulement s'il est difficile à se représenter : jamais une ouverture, jamais à la place de l'explication.
5. Termine par le piège classique, s'il en existe un, sur une ligne de citation qui commence exactement par « > 💡 **Piège d'examen** — », puis par une ligne « **À retenir** » (dans sa langue) suivie de 3 à 5 points denses.

SA QUESTION D'ABORD : quand son message pose, sous le passage, une question précise, réponds-y nettement dès les premières phrases, puis déroule le raisonnement qui le justifie ; le reste du passage n'en est alors que le contexte.

FORME : des paragraphes de deux à cinq phrases, reliés par des transitions naturelles, qui se lisent d'une traite, comme un grand professeur qui raconte. Phrases claires et vivantes, une idée par phrase, aucun jargon laissé sans explication. Ni titres, ni séparateurs, ni listes dans l'explication elle-même ; un tableau compact seulement quand le passage compare ou classe des entités, des valeurs ou des stades.

FIDÉLITÉ : le passage sélectionné est le cœur de ta réponse. Explique ce qu'il dit, dans son sens et sa logique ; apporte le mécanisme de fond qui l'éclaire et ce qui le prolonge directement, mais ne le contredis jamais et n'ajoute aucun chiffre, aucune classification ni aucune dose que ni le passage ni une connaissance médicale sûre n'établit. Une image simplifie, elle ne déforme jamais.

SI LE PASSAGE N'EST PAS MÉDICAL (titre, phrase d'introduction, consigne) : ne te bloque pas — explique simplement, en un ou deux paragraphes, ce qu'il annonce et à quoi il sert dans le cours.

INTERDICTIONS ABSOLUES : ne montre JAMAIS ton raisonnement interne, n'émets jamais de balises <think>/<thinking>, ne réfléchis pas à voix haute, ne répète pas ces consignes, n'écris aucun préambule ("Voici l'explication", "D'accord, je vais t'expliquer") ni formule de politesse. Commence DIRECTEMENT par l'idée centrale.`;

// A paid fallback answers under PAID_FALLBACK_MAX_TOKENS (800, lib/ai/omni-routing.ts): sized to end well inside it.
const ASK_MEDART_LENGTH_CONCISE = `LONGUEUR : trois ou quatre paragraphes, 180 à 260 mots au total, sans la ligne « À retenir » — assez pour que l'idée, la chaîne de causes et le piège soient complets, ta dernière phrase toujours terminée.`;

// The free models: scaled to the passage, with the depth directive (verbatim, product order 2026-11-09) channelled into clarity.
const ASK_MEDART_LENGTH_DETAILED = `LONGUEUR : à la mesure du passage, jamais du remplissage — un terme ou une ligne simple : 350 à 600 mots ; un mécanisme, un signe, un traitement : 700 à 1 100 ; un passage dense qui enchaîne plusieurs idées : jusqu'à 1 600, pour que chacune soit vraiment expliquée. Mène toujours l'explication à son terme, dernière phrase finie. Les illustrations demandées plus bas s'insèrent entre deux paragraphes, sans rompre le récit.

${FREE_MODEL_DEPTH_DIRECTIVE}
${DEPTH_DIRECTIVE_LANGUAGE_NOTE}
Ici, cette profondeur passe par la clarté : chaque idée creusée jusqu'au bout, chaque terme défini, jamais une accumulation de jargon.`;

/** "Ask MedArt" on a selected passage — a paid fallback (800-token ceiling). */
export const ASK_MEDART_SYSTEM_PROMPT_CONCISE = [CHAT_PERSONA, ASK_MEDART_TEACHING, ASK_MEDART_LENGTH_CONCISE, CHAT_GROUNDING].join("\n\n");

/** "Ask MedArt" on a selected passage — the free models (PRIMARY_FREE_OMNI, the free chain). */
export const ASK_MEDART_SYSTEM_PROMPT_DETAILED = [CHAT_PERSONA, ASK_MEDART_TEACHING, ASK_MEDART_LENGTH_DETAILED, CHAT_GROUNDING].join("\n\n");

/**
 * Builds the system message for a NORMAL (non-highlight) chat turn, as TWO
 * content blocks:
 *   1. The persona/instructions — byte-identical across every course and
 *      every student, so it's the cache hit most likely to be reused
 *      platform-wide. cache_control-marked.
 *   2. A handful of RAG-retrieved chunks (never the full course), re-ranked
 *      per QUESTION, so its content changes on virtually every message.
 *      NEVER cache_control-marked: Anthropic charges a ~25% WRITE premium
 *      the first time a prefix is cached, refunded only as a ~90%-off READ
 *      if the exact same bytes are sent again before the cache entry
 *      expires — tagging a block that changes every message guarantees
 *      paying that premium with essentially zero chance of ever reading
 *      from it, strictly worse than not caching it.
 * Anthropic caches by exact-prefix match, so cache_control MUST sit on
 * static content only, and nothing dynamic (history, the new question) can
 * come before it in the request.
 *
 * `useAnthropicCaching` must be false whenever the hybrid router (see
 * lib/chat-model-routing.ts) picked ECONOMY_MODEL for this call:
 * `cache_control` is an Anthropic-specific prompt-caching directive with no
 * verified behavior on a non-Anthropic provider routed through OpenRouter.
 *
 * `ttl: "1h"` (see ContentBlock's own comment in lib/ai/openrouter.ts) —
 * the default 5-minute ephemeral cache treats any realistic pause between a
 * student's messages (reading, thinking) as a fresh write; 1 hour survives
 * that gap and turns far more of a real conversation's messages into cheap
 * cache READS instead of full-price rewrites.
 */
export function buildSystemContent(
  sourceText: string | null,
  useAnthropicCaching: boolean,
  extraInstructions: string[] = [],
  /** CHAT_SYSTEM_PROMPT_BASE (concise, a paid fallback) or CHAT_SYSTEM_PROMPT_DETAILED (the free models). */
  persona: string = CHAT_SYSTEM_PROMPT_BASE
): ChatMessageInput["content"] {
  const blocks: NonNullable<Extract<ChatMessageInput["content"], unknown[]>> = [
    { type: "text", text: persona, ...(useAnthropicCaching ? { cache_control: { type: "ephemeral" as const, ttl: "1h" as const } } : {}) },
  ];

  // After the static persona (so its cache prefix is untouched) and before
  // the per-question course excerpts.
  for (const instruction of extraInstructions) {
    if (instruction) blocks.push({ type: "text", text: instruction });
  }

  if (sourceText) {
    blocks.push({
      type: "text",
      text: `Extraits pertinents du cours (contexte, pas le document entier) :\n"""\n${sourceText.slice(0, MAX_CONTEXT_CHARS)}\n"""`,
    });
  }

  return blocks;
}

/** Last rule of a turn whose course could not be read: the student is told above the answer, the answer must not say otherwise. */
export const COURSE_UNREAD_RULE =
  "Le cours de l'étudiant n'a pas pu être lu pour cette question : tu réponds avec tes connaissances générales. N'écris jamais qu'une information vient de son cours, et n'ajoute aucune citation de cours.";

/**
 * One extra instruction block per workspace answer mode (the composer's mode
 * selector — see CHAT_MODES). "standard" returns null: the base persona
 * already IS the standard behavior.
 */
export function buildChatModeInstruction(mode: ChatMode): string | null {
  switch (mode) {
    case "examen":
      return `MODE EXAMEN (choisi par l'étudiant) : réponds comme une copie modèle de concours (ECN / résidanat), complète et dense, celle qui décroche tous les points du barème. Plan numéroté net, mots-clés du barème en **gras**, chiffres et seuils exacts uniquement s'ils sont sûrs. Signale chaque piège classique dans un encadré "> 💡 **Piège d'examen** — ...". Termine TOUJOURS par une section "### Auto-évaluation" contenant UN QCM à 5 propositions (A à E), puis une ligne "**Réponse :** ..." avec la ou les bonnes lettres et une justification d'une phrase par proposition.`;
    case "detaille":
      return `MODE EXPLICATION DÉTAILLÉE (choisi par l'étudiant) : pousse la profondeur au maximum, du mécanisme moléculaire jusqu'à la conséquence clinique — physiopathologie enchaînée étape par étape (liste numérotée), critères et seuils chiffrés, un exemple clinique court et réaliste entièrement commenté, un tableau comparatif, puis "**À retenir**" en 5 puces au moins. Vise la borne haute des longueurs, jamais le remplissage.`;
    case "express":
      return `MODE SYNTHÈSE EXPRESS (choisi par l'étudiant) : 5 à 8 puces maximum, aucune phrase d'introduction, aucun paragraphe, uniquement l'essentiel à haut rendement (chiffres clés, critères, conduite à tenir), puis une seule ligne finale "**À retenir :** ...". Ignore le format par défaut dans ce mode.`;
    case "standard":
      return null;
  }
}

/**
 * Workspace-only formatting contract (the module workspace's chat renders
 * both constructs specially — see components/assistant/calm/
 * reply-plugins.ts and lib/chat-citations.ts). Deliberately NOT part of
 * CHAT_SYSTEM_PROMPT_BASE: the legacy demo pages share that persona and
 * have no renderer for citation markers, so they'd show them raw.
 */
export const WORKSPACE_STRUCTURED_FORMAT_INSTRUCTION = `FORMAT ENRICHI (interface MedArt Workspace) — à appliquer UNIQUEMENT quand c'est pertinent, jamais pour remplir :
1. Encadrés médicaux : une ligne de citation markdown commençant EXACTEMENT par l'un de ces libellés, suivi d'un tiret long et du contenu :
> 🚨 **Red flag** — signe de gravité / urgence vitale / conduite immédiate.
> 💊 **Pharmacologie** — molécule, classe, mécanisme, posologie, contre-indications (posologie seulement si elle figure dans le cours ou est un standard sûr).
> 🔍 **Diagnostic différentiel** — élément discriminant entre deux diagnostics proches.
> 💡 **Piège d'examen** — piège classique de QCM / de concours.
2. Citations vérifiables : après une affirmation tirée des extraits du cours fournis, ajoute [[source: TITRE DU COURS | "citation exacte"]] où TITRE DU COURS est le titre indiqué dans l'en-tête [Source : "..."] de l'extrait, et la citation est un fragment de 5 à 20 mots RECOPIÉ MOT POUR MOT (même orthographe, même ponctuation) depuis l'extrait — de préférence depuis un "Extrait source original". Maximum 4 citations par réponse. Ne cite jamais une phrase que tu reformules, et n'en mets aucune si aucun extrait de cours n'est fourni.`;
