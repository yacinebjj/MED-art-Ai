/**
 * A message about a passage the student selected in the Workspace — « Ask
 * MedArt », « Traduire », or a question of their own typed about it. Client-safe
 * and pure: the page builds and shows it, the server reads its language in it.
 */

import { COPILOT_PASSAGE_MAX_CHARS } from "@/lib/chat-constants";

/**
 * What "Ask MedArt" asks about the passage when the student typed no question
 * of their own. INTERNAL: the model reads it, the student never does — their
 * bubble, its Copier/Modifier menu and the exported conversation show the
 * passage alone (chatBubbleText below). It travels inside the message itself,
 * not only in the server's Ask MedArt prompt (lib/chat-system-prompt.ts's
 * ASK_MEDART_SYSTEM_PROMPT_*): a saved message is asked again from its own
 * words alone (passageRequest below).
 */
const ASK_MEDART_INSTRUCTION =
  "Explique-moi ce passage en profondeur, comme un professeur agrégé de médecine : d'abord l'idée centrale et où elle se joue, puis le raisonnement complet, chaque étape découlant de la précédente — les structures en cause, le mécanisme précis, les signes qui en découlent, les valeurs et les seuils utiles, ce que cela change pour le diagnostic et le traitement. Reste fidèle au passage, garde ses termes médicaux exacts en les définissant, et termine par ce qu'il faut en retenir et le piège à éviter.";

/** Earlier wordings of ASK_MEDART_INSTRUCTION, still inside saved conversations (course_chat_history) — hidden the same way. */
const PAST_ASK_MEDART_INSTRUCTIONS: readonly string[] = [
  "Explique-moi ce passage pour que je le comprenne vraiment, même sans aucune notion de médecine : pars d'une image de la vie de tous les jours, puis déroule le raisonnement étape par étape, chaque étape découlant de la précédente, en paragraphes fluides et sans liste à puces. Reste fidèle au passage, garde ses termes médicaux exacts en les rendant concrets, et termine par ce qu'il faut en retenir.",
  "Agis comme un professeur de médecine expert. L'étudiant n'a pas compris cette partie du cours. Explique ce passage en détail, de manière pédagogique, très précise et professionnelle, en te basant strictement sur le passage sélectionné ci-dessus.",
];

/** What « Traduire » asks about the passage. */
export const TRANSLATE_INSTRUCTION = "Traduis ce texte médical sélectionné.";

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

/** Whether `content` is a composer citation built by buildQuotedChatMessage above — used to recognize & re-exclude an "Ask MedArt" exchange loaded back from persisted history (course_chat_history has no separate flag column for this), since a fresh page load otherwise loses the live session's exclusion and reintroduces the same leak on the next message. */
export function isQuotedChatMessage(content: string): boolean {
  return content.startsWith("> ") && content.includes("\n\n");
}

/** A « Traduire » request: its answer is a translation, with nothing to illustrate. */
export function isTranslationRequest(content: string): boolean {
  return content.startsWith("> ") && content.endsWith(`\n\n${TRANSLATE_INSTRUCTION}`);
}

export interface QuotedParts {
  /** The passage, as the student selected it. */
  passage: string;
  /** What they asked about it; "" when they typed nothing. */
  words: string;
}

/** As the student sees it (chatBubbleText below), back in its two parts. */
const SHOWN = /^« ([\s\S]+) »\n\n([\s\S]+)$/;

/** A source's small number, left out of a selection, leaves its space behind: « tout le tube digestif . » */
function tidy(passage: string): string {
  return passage.replace(/[ \u00a0\u202f]+([.,])(?=\s|$)/g, "$1").trim();
}

/** A message as it was sent, back in its two parts; null when it is not about a passage. */
function sentParts(content: string): QuotedParts | null {
  if (!isQuotedChatMessage(content)) return null;
  for (const instruction of [ASK_MEDART_INSTRUCTION, ...PAST_ASK_MEDART_INSTRUCTIONS]) {
    if (!content.endsWith(`\n\n${instruction}`)) continue;
    const passage = content.slice(2, -(instruction.length + 2)).trim();
    return passage ? { passage, words: "" } : null;
  }
  // A passage may hold several paragraphs; a question typed about it, hardly ever.
  const cut = content.lastIndexOf("\n\n");
  const passage = content.slice(2, cut).trim();
  const words = content.slice(cut + 2).trim();
  return passage && words ? { passage, words } : null;
}

/** A message about a passage in its two parts, as it was sent or as it is shown; null for any other message. */
export function quotedParts(content: string): QuotedParts | null {
  const shown = SHOWN.exec(content);
  if (shown) return { passage: shown[1], words: shown[2] };
  const sent = sentParts(content);
  return sent && { ...sent, passage: tidy(sent.passage) };
}

/**
 * What a message about a passage asked, to ask it again word for word
 * (« Régénérer »): a translation stays one, instead of a question of the
 * conversation, held to the passage's own language. Null for any other
 * message, and for a passage longer than the route takes.
 */
export function passageRequest(content: string): { selectedText: string; translate: boolean; concise: boolean } | null {
  const sent = sentParts(content);
  if (!sent || sent.passage.length > COPILOT_PASSAGE_MAX_CHARS) return null;
  const translate = isTranslationRequest(content);
  return { selectedText: sent.passage, translate, concise: !translate };
}

/**
 * The text of a student's own message as it is copied, edited, listed and
 * exported: the passage alone when they typed nothing about it, else the
 * passage between quotation marks, then their words — never the internal
 * instruction, never the « > » the message is stored with. Display only: the
 * message itself (what is sent, saved, re-sent by « Régénérer » and recognized
 * by isQuotedChatMessage) never changes.
 */
export function chatBubbleText(content: string): string {
  const quoted = quotedParts(content);
  if (!quoted) return content;
  return quoted.words ? `« ${quoted.passage} »\n\n${quoted.words}` : quoted.passage;
}
