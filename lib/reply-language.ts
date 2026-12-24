import { conversationLanguage, readWords } from "@/lib/conversation-language";
import { quotedParts } from "@/lib/quoted-message";

/**
 * The language of the few words MedArt itself writes around a reply (the
 * waiting line, « Comment c'est préparé », « Réviser », the pictures…): the
 * reply's own once it is whole, else the one this conversation holds — read
 * exactly as the server reads it to answer (lib/conversation-language.ts), so
 * « Plus de détail » is waited for, and answered, in French. The interface's
 * language only settles what the words don't. Arabic script counts for
 * Arabic and Darija alike; Darija typed in Latin letters reads left to
 * right, with the interface's words.
 */
export type ReplyLanguage = "fr" | "en" | "ar";

/** Between two questions of a conversation passed on as one value (questionTrail). */
const BETWEEN = "\u0001";
/** What a reply knows of the conversation before it: enough for its language and its subject. */
const TRAIL_QUESTIONS = 30;
const TRAIL_CHARS = 300;

/**
 * A conversation's questions up to the one being answered, as one string: a
 * reply compares it by value, so nothing before it re-renders while a new
 * message arrives.
 */
export function questionTrail(questions: readonly string[]): string {
  return questions
    .slice(-TRAIL_QUESTIONS)
    .map(shortened)
    .join(BETWEEN);
}

/** A long question's beginning — and, about a passage of the course, what was asked about it still in sight. */
function shortened(question: string): string {
  const quoted = question.length > TRAIL_CHARS ? quotedParts(question) : null;
  return quoted?.words ? `« ${quoted.passage.slice(0, TRAIL_CHARS / 2)} »\n\n${quoted.words.slice(0, TRAIL_CHARS / 2)}` : question.slice(0, TRAIL_CHARS);
}

export function readTrail(trail: string): string[] {
  return trail.split(BETWEEN);
}

/** `questions`: the conversation's, the one being answered last. `reply`: the answer, once it is whole. */
export function replyLanguage(questions: readonly string[], fallback: "fr" | "en" = "fr", reply?: string | null): ReplyLanguage {
  const question = questions[questions.length - 1] ?? "";
  const written = reply ? readWords(reply.slice(0, 1200)) : null;
  const language = written?.sure ? written.language : conversationLanguage(question, questions.slice(0, -1).map((content) => ({ role: "user", content })), fallback);
  // null: Arabic letters, whichever Arabic they write.
  if (language === null || language === "ar") return "ar";
  if (language === "dz") return (written?.sure ? written : readWords(question)).arabicScript ? "ar" : fallback;
  return language;
}
