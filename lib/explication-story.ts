/**
 * « Le film du cours »: the story that opens an Explication (product order
 * 2026-12-28) — the whole course told once, simply, from its starting point to
 * its treatment, before the student goes into the details.
 *
 * WHY ITS OWN CALL. The Explication is written by several calls at the same
 * time, each one seeing a single piece of the course: none of them can tell
 * the whole story, and asking the first one for it would take room from its
 * chapters. This call reads the whole course and writes nothing else, so the
 * Explication prompt, its length budget and its parts stay what they are.
 *
 * WHAT IS GUARANTEED BY THE CODE, not only asked of the model: prose alone.
 * A heading, list, table, callout, code block, diagram, image tag or « Piège
 * d'examen » / « À retenir » label never gets through (storyProse).
 *
 * Fail-open: no story after two attempts → the Explication is delivered
 * without it, and nothing is shared with other students, so the next one
 * tries again (rebuildExplication in lib/studio-explication-delta.ts).
 */

import { callDeepSeek, EXPLICATION_MODEL } from "@/lib/ai/deepseek";
import { deepSeekTranslator, repairFrenchInMarkdown, withEnglishLock } from "@/lib/ai/english-guard";
import { ledgerKey, modelCallKey, readStoredOutputs, runThroughLedger } from "@/lib/ai/generation-ledger";
import { ficheExcerpt } from "@/lib/ai/infographic-sheet";
import type { ChatMessageInput } from "@/lib/ai/openrouter";
import { OPENING_STORY_HEADING } from "@/lib/explication-sections";

export type StoryLanguage = keyof typeof OPENING_STORY_HEADING;

const STORY_NAMESPACE = "explication-story-v1";
/** The whole course in nearly every case; a longer one is read as evenly spread passages, its end included. */
const STORY_SOURCE_CHARS = 80_000;
const STORY_MAX_TOKENS = 4_000;
/** The story is written beside the first part, which takes about as long: it never delays the lesson by more than this. */
const STORY_DEADLINE_MS = 80_000;
const STORY_ATTEMPT_MS = 50_000;
const STORY_MIN_ATTEMPT_MS = 15_000;

function storyWords(sourceLength: number): { min: number; max: number } {
  if (sourceLength < 4_000) return { min: 220, max: 350 };
  if (sourceLength < 25_000) return { min: 350, max: 550 };
  return { min: 450, max: 700 };
}

function storyPrompt(words: { min: number; max: number }, language: StoryLanguage): string {
  const english = language === "en";
  return `Tu es le professeur de médecine que tout étudiant rêve d'avoir. Avant d'entrer dans les détails, tu racontes à UN étudiant qui ne sait rien l'histoire de son cours, du début à la fin, pour qu'il voie d'un coup tout le film : ce qui se passe, dans quel ordre, et pourquoi. Il lira les détails juste après ; ici, il comprend l'ensemble.

L'HISTOIRE
- Un seul fil, qui avance toujours : le point de départ (le corps qui fonctionne, puis ce qui se dérègle et pourquoi), l'enchaînement des mécanismes où chacun provoque le suivant, ce que cela produit chez le patient, comment le médecin le reconnaît et le prouve, enfin comment il intervient et sur quel maillon de la chaîne ce geste agit.
- Ne suis PAS l'ordre des diapositives, des titres ou des numéros du cours : reconstruis la logique globale qui relie toutes ses parties, comme si tu la racontais de vive voix. Chaque phrase naît de la précédente.
- Toutes les grandes parties du cours trouvent leur place dans ce fil. Les listes, les chiffres et les exceptions attendent les détails : ne garde ici que ce qui fait avancer l'histoire.
- Si le cours ne décrit pas une maladie (anatomie, physiologie, biochimie, pharmacologie, santé publique), garde le même mouvement avec ce qu'il contient vraiment : le point de départ, l'enchaînement, ce que cela change dans le corps ou en pratique. N'invente ni malade, ni diagnostic, ni traitement que le cours ne donne pas.

LA SIMPLICITÉ D'ABORD
- Des mots de tous les jours, des phrases courtes qui coulent. Un mot médical n'apparaît que s'il est indispensable au film, et quelques mots simples l'éclairent aussitôt, dans la même phrase.
- Fais voir ce qui se passe, avec des images concrètes et justes, jamais décoratives, jamais fausses.
- ${english ? 'Adresse-toi à lui directement (« you »)' : "Tutoiement strict"}, ton calme et chaleureux, le plaisir d'une belle histoire bien racontée : ni infantilisant, ni théâtral.
- Commence dans l'histoire dès le premier mot : ni salutation, ni annonce de ce que tu vas raconter, ni conclusion qui résume.

LA VÉRITÉ
- Seulement ce que contient le cours. Tes connaissances servent à relier ses éléments, jamais à ajouter une maladie, un examen, un traitement, une cause ou un chiffre qui n'y figure pas. En cas de doute sur un fait, ne l'écris pas.
- Vérifie le sens de chaque variation avant de l'écrire : ce qui monte ou baisse, ce qui s'accélère ou ralentit. Exemple : dans un syndrome inflammatoire, la VS est accélérée, jamais « effondrée ».

LA FORME, SANS AUCUNE EXCEPTION
- Uniquement de la prose : entre ${words.min} et ${words.max} mots, en 5 à 8 paragraphes courts séparés par une ligne vide.
- INTERDITS : titre, sous-titre, liste, puce, numérotation, tableau, citation, encadré, bloc de code, schéma, image, emoji, flèche, « Piège d'examen », « À retenir », « L'Astuce du Prof », question d'examen. Au plus quelques mots clés en **gras**.
- Réponds par l'histoire seule, ${english ? "en ANGLAIS" : "en français"} : aucun texte avant ni après, aucune remarque sur ta tâche, sur le cours ou sur sa longueur.`;
}

/**
 * The model request of a course's story: messages and options, which are also
 * its key in the generation ledger — built here for the call that writes it
 * and for the one that finds it again.
 */
export function explicationStoryRequest(source: string, language: StoryLanguage = "fr", customPrompt = "") {
  const excerpt = ficheExcerpt(source, STORY_SOURCE_CHARS);
  const personal = customPrompt
    ? `\n\nCONSIGNE PERSONNALISÉE DE L'ÉTUDIANT (à respecter tant qu'elle ne change ni la forme imposée ci-dessus, uniquement de la prose, ni la rigueur médicale) : ${customPrompt}`
    : "";
  const shortened = excerpt.length < source.trim().length ? "\n\nLes « […] » marquent des passages coupés : relie ce qui est écrit, sans jamais parler de ces coupures." : "";
  const user = `Voici le contenu source du cours :\n"""\n${excerpt}\n"""${shortened}\n\nRaconte maintenant le film de ce cours : l'histoire seule, en prose.`;
  const messages: ChatMessageInput[] = [
    { role: "system", content: storyPrompt(storyWords(source.trim().length), language) + personal },
    { role: "user", content: language === "en" ? withEnglishLock(user, ["- The story is plain English prose: no heading, no list, no label."]) : user },
  ];
  const callOptions = { model: EXPLICATION_MODEL, maxTokens: STORY_MAX_TOKENS, thinking: false, temperature: 0.5, timeoutMs: STORY_ATTEMPT_MS };
  return { messages, callOptions };
}

// ─── prose, and nothing else ───────────────────────────────────────────────

const FENCE_RE = /(```|~~~)[\s\S]*?(?:\1|$)/g;
/** Lines that go without leaving a hole in the story: headings, image tags, pictures, rules. */
const DECOR_LINE_RE = /^\s*(?:#{1,6}\s.*|<[a-z/!].*|!\[.*|(?:[-*_]\s*){3,})$/i;
/** Lines that are a callout, a list or a table. */
const BOX_LINE_RE = /^\s*(?:>|[-*+•●■▲◆✦]\s|\d{1,2}[.)]\s|\|)/;
/** The boxes this opening must never contain, written as a label (« le filtre n'arrive plus à retenir l'eau » is a sentence). */
const LABEL_RE =
  /^[^\p{L}\d]*(?:pièges?(?: d['’]examens?| classiques?| fréquents?| à éviter)?|à retenir(?: [^.!?:\n]{1,30})?|l['’]essentiel(?: en une phrase| à retenir| du cours)?|(?:l['’])?astuce(?: du prof)?|résumé|(?:en )?conclusion|exam traps?|key points?|remember|take[- ]?home(?: messages?)?)[\s*_]*[:：]/iu;
const PICTOGRAM_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u200D\uFE0F\u20E3]/gu;
const ARROW_RE = /\s*(?:[\u2190-\u21FF\u2794\u2798-\u27BE\u27F5-\u27FF]|-{1,2}>|=>)\s*/g;

const wordCount = (text: string) => (text.match(/[\p{L}\d]+(?:['’-][\p{L}\d]+)*/gu) ?? []).length;
const isBox = (block: string) => LABEL_RE.test(block) || /^\s*>/.test(block);
const isProse = (block: string) => !isBox(block) && !block.split("\n").some((line) => BOX_LINE_RE.test(line));
/** One line of a few words without a full stop: a title in disguise (« **Acte 1** », « 1. Le départ »). */
const isTitle = (block: string) => !block.includes("\n") && !/^\s*(?:>|[-*+•●■▲◆✦]\s|\|)/.test(block) && wordCount(block) <= 12 && !/[.!?…:»”"][*_]*$/.test(block);
const MIN_STORY_WORDS = 120;
const MIN_STORY_PARAGRAPHS = 3;

/**
 * The story as pure prose, or null when what the model wrote is not one.
 * Titles, diagrams and pictures are dropped, as is a box closing the text; a
 * list, table or box in the middle would leave a hole: that text is refused.
 */
export function storyProse(raw: string, language: StoryLanguage = "fr"): string | null {
  const then = language === "en" ? ", then " : ", puis ";
  let blocks = raw
    .replace(/\r\n?/g, "\n")
    .trim()
    .replace(/^```(?:markdown|md|text)?[ \t]*\n([\s\S]*?)\n```$/, "$1")
    .replace(FENCE_RE, "\n\n")
    .replace(/\[IMG_\d+\]/gi, "")
    .split("\n")
    .filter((line) => !DECOR_LINE_RE.test(line))
    .join("\n")
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => block && !isTitle(block));
  // « Voici l'histoire de ton cours : »
  if (blocks.length > 0 && wordCount(blocks[0]) <= 30 && /[:：][*_]*$/.test(blocks[0])) blocks = blocks.slice(1);
  const box = blocks.findIndex(isBox);
  if (box > 0 && !blocks.slice(box).some(isProse)) blocks = blocks.slice(0, box);
  if (!blocks.every(isProse)) return null;
  const paragraphs = blocks
    .map((block) => block.replace(ARROW_RE, then).replace(PICTOGRAM_RE, "").replace(/\s*\n\s*/g, " ").replace(/ {2,}/g, " ").trim())
    // It announced a diagram that is gone.
    .map((paragraph) => paragraph.replace(/\s*[:：]([*_]*)$/, ".$1"))
    .filter(Boolean);
  const story = paragraphs.join("\n\n");
  return paragraphs.length >= MIN_STORY_PARAGRAPHS && wordCount(story) >= MIN_STORY_WORDS ? story : null;
}

const isStoredStory = (value: unknown): value is string => typeof value === "string" && storyProse(value) === value;

// ─── writing it, finding it again ──────────────────────────────────────────

/** The course's story, or null. Never rejects: the lesson does not depend on it. */
export async function writeExplicationStory(source: string, options: { language?: StoryLanguage; customPrompt?: string } = {}): Promise<string | null> {
  const { language = "fr", customPrompt = "" } = options;
  const { messages, callOptions } = explicationStoryRequest(source, language, customPrompt);
  const deadlineAt = Date.now() + STORY_DEADLINE_MS;

  const write = async (): Promise<string> => {
    let failure: unknown = new Error("aucune prose exploitable");
    for (let attempt = 1; attempt <= 2; attempt++) {
      const timeoutMs = Math.min(STORY_ATTEMPT_MS, deadlineAt - Date.now());
      if (timeoutMs < STORY_MIN_ATTEMPT_MS) break;
      try {
        const story = storyProse(await callDeepSeek(messages, { ...callOptions, timeoutMs }), language);
        if (!story) continue;
        if (language !== "en") return story;
        const repaired = await repairFrenchInMarkdown(story, { translate: deepSeekTranslator(), deadlineAt, label: "[explication-story]" });
        return storyProse(repaired, language) ?? story;
      } catch (error) {
        failure = error;
      }
    }
    throw failure;
  };

  try {
    return await runThroughLedger(
      { namespace: STORY_NAMESPACE, key: modelCallKey(messages, callOptions), peerWaitMs: 30_000, leaseMs: STORY_DEADLINE_MS + 15_000, isValid: isStoredStory },
      write
    );
  } catch (error) {
    console.warn("[explication-story] Pas d'histoire d'ouverture, l'explication est livrée sans elle :", error instanceof Error ? error.message : error);
    return null;
  }
}

/** The story already written for this course's default Explication (French, no personal instruction), or null. No model call. */
export async function readExplicationStory(source: string): Promise<string | null> {
  const { messages, callOptions } = explicationStoryRequest(source);
  const key = ledgerKey(STORY_NAMESPACE, modelCallKey(messages, callOptions));
  const story = (await readStoredOutputs([key])).get(key);
  return isStoredStory(story) ? story : null;
}

/** The first piece of the Explication opened by its story: under the title of a course written in one piece, at the very top otherwise. */
export function withOpeningStory(markdown: string, story: string | null, language: StoryLanguage = "fr"): string {
  if (!story) return markdown;
  const text = markdown.trimStart();
  const firstChapter = text.search(/^##\s/m);
  const lineEnd = text.indexOf("\n");
  // Before the first chapter there is only the title and its subtitle — when there is a title at all.
  const at = !/^#\s/.test(text) ? 0 : firstChapter > 0 ? firstChapter : lineEnd === -1 ? text.length : lineEnd;
  return [text.slice(0, at).trim(), `## ${OPENING_STORY_HEADING[language]}`, story, text.slice(at).trim()].filter(Boolean).join("\n\n");
}
