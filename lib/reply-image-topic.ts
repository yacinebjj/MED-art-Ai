import { readWords } from "@/lib/conversation-language";
import { isMedicalTerm, leadingMedicalWord, namesMedicine, speaksOfMedicine } from "@/lib/medical-domain";
import { ARABIC, asSubject, isFollowUp, normalized, plain, questionSubject, subjectOf, typed } from "@/lib/question-subject";

/**
 * What a reply's pictures must be about — the EXACT medical subject, or
 * nothing (components/assistant/ReplyImages.tsx, lib/medical-topic-images.ts).
 * The same way in both Copilots, in two steps:
 *
 * threadTopics() reads the student's questions in order (lib/question-subject.ts
 * says what each one names). « C'est quoi l'onde P sur un ECG ? » names a
 * subject; « Plus de détail », « Plus des images »,
 * « et le traitement ? » name none: they are about the one before (they used
 * to be searched as they were, or on whatever word the reply opened with —
 * a bare "wave" brought surfers, 2026-12-23), and ask for the next pictures
 * of it, not the same ones.
 *
 * replyImageTopic() then settles it with the reply's first TOPIC_WINDOW
 * characters (so a reply still streaming gives the same answer once it is
 * that long, and its pictures can be asked for early), in order of trust:
 *   1. for a follow-up, the thread's subject;
 *   2. its first heading that names a subject (not « Définition ») — both
 *      Copilots open a medical answer on one that names the exact subject;
 *   3. the subject of the student's question — only when the reply names it
 *      in the same words: the student's own wording (darja, arabizi, typos,
 *      personal context) is never searched. It comes before a heading that
 *      says no medicine (« Le rythme et la fréquence », under a question on
 *      the ECG);
 *   4. its first bolded terms.
 * Each is cleaned of decoration (« en un coup d'œil », « c'est quoi ? »,
 * emojis…) — the encyclopedia's search wants every word to match. One that
 * does not say medicine by itself (« onde P ») is only kept with the medical
 * subject it belongs to (`context`), which the reply must speak of too. Null
 * when the reply is not a medical explanation worth illustrating: too short,
 * not about medicine, or a QCM, flashcards or a clinical case (a picture
 * could give the answer away).
 */

export interface ReplyImageTopic {
  /** Subjects to try, best first (at most MAX_CANDIDATES), each 1–8 words. */
  candidates: string[];
  lang: "fr" | "en" | "ar";
  /** The medical subject beside a candidate that does not say medicine by itself. */
  context: string | null;
  /** 0 for the subject's first pictures, then the next ones. */
  round: number;
}

/** What one question of a conversation is about. */
export interface ThreadTopic {
  /** The subject it names, or the one it follows up on. */
  subject: string | null;
  /** The last medical subject of the conversation, this question included. */
  medical: string | null;
  /** How many replies on this subject came before. */
  round: number;
  /** « Plus de détail », « encore », « et le traitement ? »: the subject is the previous question's. */
  followUp: boolean;
  /** About the student's work or life (« planning de révision »), not a lesson: nothing to illustrate. */
  study: boolean;
}

const MIN_REPLY_CHARS = 400;
export const TOPIC_WINDOW = 1500;
const MAX_CANDIDATES = 4;
const HEADINGS_READ = 5;
const BOLD_TERMS = 2;
/** A context that is hardly spoken of anchors nothing. */
const CONTEXT_MENTIONS = 3;
/** As many next pictures as the banks are asked for (lib/medical-topic-images.ts). */
const MAX_ROUND = 5;

/** The student's work or life, not a lesson: no picture, whatever medical words come with it (« planning de cardiologie »). */
const STUDY =
  /\b(?:plannings?|planifi\w+|programme de (?:r[ée]visions?|travail|la semaine)|(?:mes|tes|ses|nos|les) r[ée]visions|emploi du temps|pomodoro|m[ée]thode de travail|m[ée]thodologie|motivation|motiver|procrastin\w+|organiser?\s+(?:mon|ma|mes|son|sa|ses|le|la|les)\b|organisation (?:du|de mon|de ma) (?:temps|travail|semaine|journ[ée]e)|study (?:plan|schedule|routine|tips)|time management|revision (?:plan|schedule)|exam (?:stress|anxiety)|stress (?:des?|avant|de l['’])\s*(?:l['’]|les?\s+|mes\s+)?(?:exam\w*|r[ée]sidanat|concours)|lettre de motivation|entretien d['’]embauche|e-?mails?|courriel)\b/i;
/** « Asthme vs BPCO », « l'asthme et la BPCO »: two subjects. */
const BETWEEN = /\s+(?:(?:vs\.?|versus|contre|et|and|ou|or|avec|with|و)\s+|و(?=ال))/i;
const WORD_BREAK = /[^a-z0-9\u0600-\u06FF]+/;

/** « Asthme vs BPCO », « l'asthme et la BPCO »: each side when both are medical subjects of their own; of two things compared, the medical one (« diabète de type 1 vs type 2 »); else the whole. */
function sides(subject: string | null): string[] {
  if (!subject) return [];
  const parts = subject.split(BETWEEN);
  if (parts.length !== 2) return [subject];
  const medical = parts.map((part) => asSubject(part)).filter((part): part is string => part !== null && namesMedicine(part));
  return medical.length === 2 || (medical.length === 1 && / vs /.test(subject)) ? medical : [subject];
}

/** One subject, however it is spelt: « ECG » and « électrocardiogramme », « les anémies » and « anémie ». */
function sameSubject(subject: string): string {
  return normalized(subject)
    .replace(/\b(?:ekg|electrocardiogram(?:me|mes|s)?|electrocardiographie)\b/g, "ecg")
    .split(WORD_BREAK)
    .map((word) => (word.length > 4 ? word.replace(/[sx]$/, "") : word))
    .join(" ");
}

/** What one question says by itself, whatever was asked before it. */
interface QuestionReading {
  followUp: boolean;
  subject: string | null;
  medical: string | null;
  study: boolean;
}

/** Each reply reads every question before it: one already read is not read again (bounded: a tab left open can't grow it). */
const readings = new Map<string, QuestionReading>();
const MAX_READINGS = 400;

function readQuestion(question: string): QuestionReading {
  const known = readings.get(question);
  if (known) return known;
  let reading: QuestionReading = { followUp: true, subject: null, medical: null, study: false };
  if (!isFollowUp(question)) {
    const subject = questionSubject(question);
    const words = typed(question);
    reading = { followUp: false, subject, medical: subject && namesMedicine(subject) ? sides(subject)[0] : leadingMedicalWord(words, 1), study: STUDY.test(words) };
  }
  if (readings.size >= MAX_READINGS) readings.clear();
  readings.set(question, reading);
  return reading;
}

/**
 * What each question of a conversation is about, in order (see the head of
 * this file). The same questions always give the same answer: a reopened
 * conversation shows the pictures it had.
 */
export function threadTopics(questions: readonly string[]): ThreadTopic[] {
  const asked = new Map<string, number>();
  let subject: string | null = null;
  let medical: string | null = null;
  let study = false;
  return questions.map((question) => {
    const read = readQuestion(question);
    if (!read.followUp) {
      // A new question whose subject cannot be read is about something else than the one before: it inherits nothing.
      subject = read.subject;
      medical = read.medical ?? medical;
      study = read.study;
    }
    const key = subject ? sameSubject(subject) : "";
    const round = key ? (asked.get(key) ?? 0) : 0;
    if (key) asked.set(key, round + 1);
    return { subject, medical, round: Math.min(round, MAX_ROUND), followUp: read.followUp, study };
  });
}

/** The subject the figures of a reply belong to, known before the reply is written: the conversation's last medical one. */
export function figureContext(topic: ThreadTopic | null | undefined): string | null {
  return topic?.medical ?? null;
}

/** How many times the reply speaks of `subject` (its longest word, by its root; « ECG » and « électrocardiogramme » are one). */
function timesSaid(subject: string, reply: string): number {
  const text = normalized(plain(reply));
  const longest = normalized(subject)
    .split(WORD_BREAK)
    .reduce((best, word) => (word.length > best.length ? word : best), "");
  if (longest.length < 2) return 0;
  if (/^(?:ecg|ekg|electrocardio)/.test(longest)) return text.match(/\b(?:ecg|ekg|electrocardio)/g)?.length ?? 0;
  return text.split(longest.length > 7 ? longest.slice(0, longest.length - 3) : longest).length - 1;
}

/** `subject` when every word of it (3 letters or more) is in the reply too, else null. */
function namedByReply(subject: string | null, reply: string): string | null {
  if (!subject) return null;
  const said = new Set(normalized(plain(reply)).split(WORD_BREAK));
  const words = normalized(subject).split(WORD_BREAK).filter((word) => word.length >= 3);
  return words.length > 0 && words.every((word) => said.has(word)) ? subject : null;
}

/** Questions to answer, not a lesson — told by how the reply opens: a lesson that ends on two questions is still a lesson. */
function looksLikeExercise(head: string): boolean {
  if (/\b(?:cas clinique|clinical case|vignette clinique)\b/i.test(head.slice(0, 400))) return true;
  if (/\b(?:recto|verso|flash-?cards?)\b/i.test(head)) return true;
  // Three choices in a row: « A. … », « B. … », « C. … ».
  const choices = head
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => line.match(/^\s*(?:[-*]\s+)?(?:\*\*)?\(?([A-E])[).](?:\*\*)?\s/)?.[1] ?? "");
  return choices.join("|").includes("A|B|C");
}

/** The language the picture banks are asked in: the reply's; French beside Darja or Arabic, where the medical terms are French. */
function bankLanguage(subject: string, head: string): ReplyImageTopic["lang"] {
  if (ARABIC.test(subject)) return "ar";
  return readWords(plain(head)).language === "en" ? "en" : "fr";
}

/** « قصور القلب (insuffisance cardiaque) »: the French or English term beside an Arabic one is the one the picture banks know. */
function latinTerm(raw: string): string | null {
  if (!ARABIC.test(raw)) return null;
  const inside = plain(raw).match(/[([]\s*([A-Za-zÀ-ɏ][^()[\]]{2,70})[)\]]/)?.[1] ?? "";
  const term = inside && !ARABIC.test(inside) ? asSubject(inside) : null;
  return term && namesMedicine(term) ? term : null;
}

/**
 * The subject a reply's pictures are looked for, or null. Read in its first
 * TOPIC_WINDOW characters only, so a reply still being written (`writing`)
 * gives its answer as soon as it is that long, and the same one ever after.
 */
export function replyImageTopic(markdown: string, thread: ThreadTopic | null = null, writing = false): ReplyImageTopic | null {
  const text = markdown.replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/<svg[\s\S]*?(?:<\/svg>|$)/gi, " ");
  if (writing && text.length < TOPIC_WINDOW) return null;
  const head = text.slice(0, TOPIC_WINDOW);
  if (plain(head).length < MIN_REPLY_CHARS || looksLikeExercise(head)) return null;
  if (thread?.study) return null;

  const found: string[] = [];
  if (thread?.followUp && thread.subject && timesSaid(thread.subject, head) > 0) found.push(...sides(thread.subject));
  const headings = head.match(/^#{1,4}[ \t]+.+$/gm) ?? [];
  let heading: string | null = null;
  for (const line of headings.slice(0, HEADINGS_READ)) {
    const title = line.replace(/^#{1,4}[ \t]+/, "").replace(/[ \t]#+[ \t]*$/, "");
    heading = latinTerm(title) ?? subjectOf(title);
    if (heading) break;
  }
  if (heading && STUDY.test(heading)) return null;
  const headed = sides(heading);
  const asked = thread && !thread.followUp ? sides(namedByReply(thread.subject, head)) : [];
  // « ### Le rythme et la fréquence » under « Comment lire un ECG ? »: a part of the subject the student named.
  found.push(...(headed.some(namesMedicine) || !asked.some(namesMedicine) ? [...headed, ...asked] : [...asked, ...headed]));
  const bold = /\*\*([^*\n]{3,90})\*\*(\s*\([^()\n]{3,70}\))?/g;
  let terms = 0;
  for (let match = bold.exec(head); match && terms < BOLD_TERMS; match = bold.exec(head)) {
    const beside = latinTerm(`${match[1]}${match[2] ?? ""}`);
    if (!beside && match[1].split(/\s+/).filter(Boolean).length > 6) continue;
    const term = beside ?? subjectOf(match[1]);
    // « toujours dans le même ordre »: a phrase, not a term.
    if (term && (namesMedicine(term) || term.split(/\s+/).length <= 3)) {
      found.push(term);
      terms++;
    }
  }

  // Beside a subject that doesn't say medicine by itself: the conversation's, when the reply speaks of it too, else what the reply itself speaks of most.
  const around = leadingMedicalWord(head, CONTEXT_MENTIONS);
  const context = thread?.medical && timesSaid(thread.medical, head) > 0 ? thread.medical : around && timesSaid(around, head) >= CONTEXT_MENTIONS ? around : null;

  // « Le cœur », « onde P »: an everyday word is a medical subject in a medical reply only.
  const lesson = speaksOfMedicine(plain(head));
  const seen = new Set<string>();
  const candidates: string[] = [];
  let beside = false;
  for (const subject of found) {
    const key = normalized(subject);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!lesson && !isMedicalTerm(subject)) continue;
    const own = namesMedicine(subject);
    if (!own && !context) continue;
    beside ||= !own;
    candidates.push(subject);
    if (candidates.length === MAX_CANDIDATES) break;
  }
  if (candidates.length === 0) return null;
  // The banks know the French or English term best, whichever the reply says first.
  candidates.sort((one, two) => Number(ARABIC.test(one)) - Number(ARABIC.test(two)));
  // The banks' pictures of a subject are numbered by the subject itself: a reply about something else than the question starts its own.
  const round = thread && thread.subject && (thread.followUp || sameSubject(candidates[0]) === sameSubject(thread.subject) || timesSaid(thread.subject, candidates[0]) > 0) ? thread.round : 0;
  return { candidates, lang: bankLanguage(candidates[0], head), context: beside ? context : null, round };
}
