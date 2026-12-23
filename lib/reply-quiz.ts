/**
 * QCM a reply wrote, made answerable. The assistant gives every question first,
 * then « --- » and a « Correction » section (lib/ai/assistant-prompts.ts, MODE
 * QCM): read as plain text, one glance too low spoils the answer. Here each
 * question's choices become buttons, and its own part of the correction shows
 * only once it has been answered.
 *
 * Strict on purpose, because a student learns from it:
 *  - an « A, B, C… » list is not a quiz: the ABCDE of an emergency, a score's
 *    classes and a mnemonic stay the lists they are;
 *  - a QCM the student sent to be solved is never hidden from them;
 *  - a choice is called right only when that is certain: one letter, announced
 *    as the answer, that the explanations written under it don't contradict.
 *    Several right answers, a doubt, an unusual layout: the choices keep no
 *    verdict, and the whole correction stays one tap away.
 */
export interface QuizOption {
  letter: string;
  text: string;
}

export interface QuizQuestion {
  /** Its place in the reply's blocks, and among the questions. */
  block: number;
  index: number;
  /** What the block says before its choices (often nothing: the statement has its own block). */
  head: string;
  options: QuizOption[];
  answer: string | null;
  why: string;
}

export interface Quiz {
  questions: QuizQuestion[];
  /** The blocks that give the answers away: out of sight until they are asked for. */
  hidden: ReadonlySet<number>;
}

// --- What the student asked for ------------------------------------------------

/** Questions to answer, something about QCM that exist already, or nothing about QCM. */
export type QuizAsked = "yes" | "no" | "unknown";

const QUIZ_WORD = /\b(?:qcm|qcu|qcs|mcqs?|quiz|quizz|multiple[- ]choice)\b|كويز|اختيار من متعدد/i;
/** « Corrige ce QCM », « les QCM 2 et 3 », « this MCQ »: one that is already there. */
const EXISTING_QUIZ = /\b(?:ce|ces|cette|mon|mes|le|les|du|au|aux|this|these|that|those|my|the)\s+(?:[\p{L}'’-]+\s+){0,2}(?:qcm|qcu|qcs|mcqs?|quiz)\b|(?:هاد|هادو|هذا|هذه|هاذ|هاذي)\s+(?:الـ?\s*)?(?:qcm|كويز)/iu;
/** How a message's files are named in its text (summarizeForHistory, the assistant page). */
const HAS_FILE = /^\[(?:image|\d+ images|document|audio)\b/i;

export function quizAsked(question: string | null | undefined, mode?: string): QuizAsked {
  if (mode === "mcq") return "yes";
  const text = (question ?? "").trim();
  if (text.split("\n").filter((line) => OPTION.test(line)).length >= 3 || /(?:^|\s)A[.)]\s.+\sB[.)]\s.+\sC[.)]\s/.test(text)) return "no";
  if (QUIZ_WORD.test(text)) return EXISTING_QUIZ.test(text) ? "no" : "yes";
  return HAS_FILE.test(text) ? "no" : "unknown";
}

// --- Questions -----------------------------------------------------------------

const OPTION = /^\s*(?:[-*•]\s+)?(?:\*\*|__)?\(?([A-F])(?:\*\*|__)?\s*[.)\]:]\s*(?:\*\*|__)?\s*(\S.*?)\s*$/;
const FIRST_CHOICE = /^\s*(?:[-*•]\s+)?(?:\*\*|__)?\(?A(?:\*\*|__)?\s*[.)\]:]/m;
/** « A. Faux : … »: a choice being explained, not offered. */
const JUDGED = /^[\s*_(«"✅❌✔✗☑\ufe0f]*(?:vraie?|faux|fausse|exacte?|inexacte?|juste|correcte?|incorrecte?|true|false|right|wrong|صح|صحيحة?|خطأ|خاطئة?|غلط|غالط)(?![\p{L}])/iu;
const SIGN = "(?:[❓❔📝📌🔹🔸🔷🔶▶➤✅☑✔🟢🩺🧠]\\ufe0f?\\s*)?";
const OPENING = `^\\s{0,3}(?:#{1,6}\\s*)?${SIGN}(?:\\*\\*|__)?\\s*${SIGN}`;
/** « QCM 2 », « Question n° 3 », « MCQ »… */
const LABELLED = new RegExp(`${OPENING}(?:(?:qcm|qcu|qcs|mcq)(?![\\p{L}])|(?:question|q|السؤال|سؤال)\\s*(?:n[°o]\\s*|#\\s*)?\\d)`, "iu");
const LABELLED_NUMBER = new RegExp(`${OPENING}(?:qcm|qcu|qcs|mcq|question|q|r[ée]ponse|answer|السؤال|سؤال|الجواب|جواب|الإجابة)\\s*(?:n[°o]\\s*|#\\s*)?(\\d{1,2})(?!\\d)`, "iu");
const PLAIN_NUMBER = new RegExp(`${OPENING}(\\d{1,2})(?=\\s*(?:[.):\\]–—→=-](?!\\d)|\\*\\*|__|$))`, "u");
/** The ABCDE of an emergency or of a melanoma, the ABCD2 of a TIA. */
const MNEMONIC = /^(?:\*\*|__)?(?:airway|voies?\s|lib[ée]r|asym[ée]tr|asymmetr|[âa]ge\b)/i;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;

interface Candidate {
  block: number;
  /** The first block of its statement. */
  from: number;
  head: string;
  options: QuizOption[];
  number: number | null;
  labelled: boolean;
  /** Its statement asks something. */
  asks: boolean;
  /** « ### 2. Classification » names a part of a lesson, not a question. */
  heading: boolean;
  live: boolean;
}

/** « **A. Fièvre** » opened its bold before the letter: what is left of it closes nothing. */
function wholeBold(text: string): string {
  if ((text.match(/\*\*/g)?.length ?? 0) % 2 === 0) return text;
  const at = text.lastIndexOf("**");
  return (text.slice(0, at) + text.slice(at + 2)).trim();
}

function optionsOf(block: string): { head: string; options: QuizOption[] } | null {
  const lines = block.split("\n");
  // One line of choices: « A. … · B. … · C. … »
  if (lines.length <= 2) {
    const line = lines[lines.length - 1];
    if (/^\s*(?:\*\*)?A(?:\*\*)?[.)]\s/.test(line) && /\s·\s+(?:\*\*)?B(?:\*\*)?[.)]\s/.test(line)) {
      const options = line.split(/\s+·\s+(?=(?:\*\*)?[B-F](?:\*\*)?[.)]\s)/).map((part) => OPTION.exec(part)).filter((m): m is RegExpExecArray => m !== null).map((m) => ({ letter: m[1], text: wholeBold(m[2]) }));
      return { head: lines.slice(0, -1).join("\n"), options };
    }
  }
  const first = lines.findIndex((line) => OPTION.exec(line)?.[1] === "A");
  if (first < 0) return null;
  const options: QuizOption[] = [];
  for (const line of lines.slice(first)) {
    if (!line.trim()) continue;
    const match = OPTION.exec(line);
    if (!match || match[1] !== String.fromCharCode(65 + options.length)) return null;
    options.push({ letter: match[1], text: wholeBold(match[2]) });
  }
  if (options.filter((option) => JUDGED.test(option.text)).length * 2 > options.length) return null;
  return { head: lines.slice(0, first).join("\n").trim(), options };
}

const firstLine = (block: string) => block.replace(/^\s*\n/, "").split("\n")[0];
const numberOf = (line: string): number | null => Number((LABELLED_NUMBER.exec(line) ?? PLAIN_NUMBER.exec(line))?.[1] ?? NaN) || null;

function readCandidates(blocks: string[], streaming: boolean): Candidate[] {
  const found: Candidate[] = [];
  let sectionAt = -1;
  blocks.forEach((block, index) => {
    if (/^\s{0,3}(`{3,}|~{3,}|\||>)/.test(block)) return;
    if (found.length > 0 && opensCorrection(firstLine(block), found.map((candidate) => candidate.number))) sectionAt = index;
    const live = streaming && index === blocks.length - 1;
    if (live && sectionAt >= 0) return;
    // Still being written: only its finished lines, so a choice never grows under a finger.
    const text = live ? block.slice(0, Math.max(0, block.lastIndexOf("\n"))) : block;
    const read = optionsOf(text) ?? (live && /(?:^|\n)\s*(?:\*\*)?A(?:\*\*)?[.)]\s[^\n]*$/.test(block) ? { head: block.replace(/(?:^|\n)[^\n]*$/, ""), options: [] } : null);
    if (!read || (!live && read.options.length < 3)) return;
    // Its statement: in the same block, or in the ones just above it.
    let from = index;
    const parts = [read.head];
    const previous = found[found.length - 1]?.block ?? -1;
    const named = () => LABELLED.test(firstLine(parts[0])) || numberOf(firstLine(parts[0])) !== null;
    while (from - 1 > previous && index - from < 4 && !named() && !RULE.test(blocks[from - 1]) && !(parts[0].trim() && /^\s{0,3}#/.test(firstLine(parts[0])))) {
      from--;
      parts.unshift(blocks[from]);
    }
    if (!named()) {
      // No name in sight: the nearest paragraph is the statement.
      from = read.head || index - 1 <= previous ? index : index - 1;
      parts.splice(0, parts.length, ...(from === index ? [read.head] : [blocks[from], read.head]));
    }
    const number = numberOf(firstLine(parts[0]));
    // After a correction, only a question that wasn't asked yet: the others are being corrected.
    if (sectionAt >= 0 && (number === null || found.some((candidate) => (candidate.number ?? 0) >= number))) return;
    if (sectionAt >= 0) sectionAt = -1;
    const labelled = LABELLED.test(firstLine(parts[0]));
    const asks = parts.some((part) => /[?؟]/.test(part));
    found.push({ block: index, from, head: read.head, options: read.options, number, labelled, asks, heading: /^\s{0,3}#/.test(firstLine(parts[0])), live });
  });
  return found;
}

// --- Corrections -----------------------------------------------------------------

const ANSWER_WORD = "(?:corrections?|corrig[ée]s?|solutions?|r[ée]ponses?|(?:correct(?:ed)?\\s+|right\\s+)?answers?|التصحيح|تصحيح|الإجابات?|الأجوبة|الجواب|جواب|الحلول?)";
const ANSWER_LINE = new RegExp(`${OPENING}(?:(?:la|the|les|voici|here are)\\s+)?(?:(?:bonnes?|the)\\s+)?${ANSWER_WORD}(?![\\p{L}])(.*)$`, "iu");

const LETTERS = "(?:[A-F]{2,6}|[A-F](?:\\s*(?:,|;|\\/|\\+|&|et|and|ou|or|و)\\s*(?:\\*\\*|__)?\\(?[A-F](?![\\p{L}\\p{N}'’]))*)";
/** Opening a line, a letter is an answer only if a sign closes it: « A 60-year-old man » and « D-dimères » announce nothing. */
const LETTERS_CLOSED = new RegExp(`^${LETTERS}(?=\\s*(?:$|[.):;,|(\\]–—*_=→]|-(?!\\p{L})))`, "u");
const LETTERS_ANY = new RegExp(`^${LETTERS}(?![\\p{L}\\p{N}'’]|-\\p{L})`, "u");
/** « E. coli », « C. difficile »: a germ, not a choice. */
const GERM = /^[A-F]\.\s?\p{Ll}/u;

function lettersAt(text: string, pattern: RegExp): { letters: string[]; rest: string } | null {
  const match = GERM.test(text) ? null : pattern.exec(text);
  return match ? { letters: Array.from(new Set(match[0].match(/[A-F]/g) ?? [])), rest: text.slice(match[0].length) } : null;
}

/** The letters a text opens with, when they stand as an answer: « C », « B, C et E », « BCE ». */
const openingLetters = (text: string) => lettersAt(text.replace(/^[\s:.)\]،,=>*_«"'(✅✔☑🟢\ufe0f→–—-]+/u, ""), LETTERS_CLOSED);

const ANNOUNCED = /(?:r[ée]ponses?|answers?|solution|الجواب|الإجابة|جواب|الحل)(?:[\s:*_«"'(=→–—,-]|est|is|are|sont|la|le|les|the|juste|exacte|correcte?s?|bonne|attendue?s?|right|proposition|option|lettre|letter|choice|هي|هو|الصحيحة?)*/giu;
const DENIED = /^[\s:*_)–—,-]*(?:(?:est|is|are|sont)\s+)?(?:une?\s+)?(?:faux|fausse|incorrecte?|inexacte?|false|wrong|خطأ|خاطئة?|غلط)/iu;

/** « La bonne réponse est la C »: the letters a line announces as the answer, wherever it says so. */
function announcedLetters(line: string): { letters: string[]; before: string; rest: string } | null {
  for (const match of Array.from(line.matchAll(ANNOUNCED))) {
    const found = lettersAt(line.slice((match.index ?? 0) + match[0].length), LETTERS_ANY);
    if (found && !DENIED.test(found.rest)) return { ...found, before: line.slice(0, match.index ?? 0) };
  }
  return null;
}

/** « Réponse : C » right under a question answers that one. */
const answersOne = (line: string) => announcedLetters(line) !== null || openingLetters(ANSWER_LINE.exec(line)?.[1] ?? "") !== null;

/** The correction of every question: its title (« ### Correction », « Answer key »), or, without one, « **QCM 1 : C** » once that question has been asked. */
function opensCorrection(line: string, asked: (number | null)[]): boolean {
  if (/[?؟]/.test(line)) return false;
  const number = numberOf(line);
  if (number !== null && asked.includes(number)) {
    const rest = line.slice((LABELLED_NUMBER.exec(line) ?? PLAIN_NUMBER.exec(line))?.[0].length ?? 0);
    return openingLetters(rest) !== null || announcedLetters(line) !== null;
  }
  const after = LABELLED_NUMBER.test(line) || answersOne(line) ? undefined : ANSWER_LINE.exec(line)?.[1];
  return after !== undefined && (after.length <= 60 || /^\s*(?:\*\*|__)?\s*:/.test(after));
}

const VERDICT = /^\s*(?:[-*•]\s+)?(?:\*\*|__)?\(?(?:(?:r[ée]ponse|answer|proposition|option)\s+)?([A-F])(?:\*\*|__)?\s*[.)\]:–—-]*\s*(?:\*\*|__)?[\s:(]*(?:(?:est|is)\s+)?(?:\*\*|__)?\s*(?:(vraie?|exacte?|juste|correcte?|true|right|صح|صحيحة?|✅|✔|☑)|(faux|fausse|inexacte?|incorrecte?|false|wrong|خطأ|خاطئة?|غلط|غالط|❌|✗))(?![\p{L}])/iu;

interface Correction {
  answer: string | null;
  why: string;
}

/** Is there anything left to read in this line once its answer is taken out? */
const saysMore = (text: string) => (text.match(/[\p{L}'’]+/gu) ?? []).filter((word) => !/^(?:la|the|bonnes?|correct|right|c['’]est|donc|so)$/i.test(word)).join("").length >= 3;
const tidyWhy = (text: string) => text.replace(/^(?:\*\*|__)?[\s.):;,–—-]*(?:\*\*|__)?[\s.):;,–—-]*/, "");

/** One question's part of the correction: its answer, if it leaves no doubt, and its explanation. */
function readCorrection(lines: string[]): Correction {
  const kept: string[] = [];
  const announced: string[][] = [];
  const right = new Set<string>();
  const wrong = new Set<string>();
  lines.forEach((line, index) => {
    const opening = index === 0 ? openingLetters(line) : null;
    const spoken = announcedLetters(line);
    const verdict = VERDICT.exec(line);
    if (opening) announced.push(opening.letters);
    if (spoken && !(verdict && opening === null && index > 0)) announced.push(spoken.letters);
    if (verdict && index > 0) (verdict[2] ? right : wrong).add(verdict[1].toUpperCase());
    if (opening) kept.push(tidyWhy(wholeBold(opening.rest)));
    else if (spoken && !saysMore(spoken.before)) {
      const rest = tidyWhy(wholeBold(spoken.rest));
      if (saysMore(rest)) kept.push(rest);
    } else kept.push(index === 0 ? wholeBold(tidyWhy(line)) : line);
  });
  const why = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const letters = new Set(announced.flat());
  let answer: string | null = null;
  if (letters.size === 1) {
    const [letter] = Array.from(letters);
    const onlyRight = Array.from(right).every((other) => other === letter) && !wrong.has(letter);
    // « Laquelle est fausse ? »: the answer is the one false choice.
    const onlyWrong = wrong.size === 1 && wrong.has(letter) && !right.has(letter);
    if (onlyRight || onlyWrong) answer = letter;
  } else if (letters.size === 0 && right.size === 1 && wrong.size >= 2) [answer] = Array.from(right);
  return { answer, why };
}

const PAIR = /(?:^|[\s,;·|/(])(?:\*\*)?(\d{1,2})(?:\*\*)?\s*[-–—:.)=→]*\s*(?:\*\*)?([A-F]{1,6})(?:\*\*)?(?=$|[\s,;·|/).])/gu;

/** « 1-C, 2-B, 3-D »: nothing else on the line. */
function readKey(line: string): [number, string][] | null {
  const pairs = Array.from(line.matchAll(PAIR)).map((match): [number, string] => [Number(match[1]), match[2]]);
  if (pairs.length < 2) return null;
  return /[\p{L}\p{N}]/u.test(line.replace(PAIR, " ").replace(new RegExp(ANSWER_WORD, "giu"), "").replace(/qcm|questions?|mcqs?/gi, "")) ? null : pairs;
}

/** « | 1 | C | … | » read as « 1. C — … ». */
function readRow(line: string): string {
  const cells = /^\s*\|/.test(line) ? line.split("|").slice(1, -1).map((cell) => cell.trim()) : [];
  const number = /^(?:\*\*)?(?:(?:qcm|question|mcq|q)\s*)?(\d{1,2})(?:\*\*)?$/i.exec(cells[0] ?? "")?.[1];
  return number && /^(?:\*\*)?[A-F](?:\*\*)?$/.test(cells[1] ?? "") ? `${number}. ${cells[1].replace(/\*/g, "")} — ${cells.slice(2).join(" ")}` : line;
}

/** The correction's entries, by question number. */
function readSection(lines: string[]): Map<number, Correction> {
  const labelled = lines.some((line) => LABELLED_NUMBER.test(line));
  const entries = new Map<number, string[]>();
  let current: string[] | null = null;
  let last = 0;
  for (const line of lines) {
    const key = readKey(line);
    if (key) {
      key.forEach(([number, letters]) => !entries.has(number) && entries.set(number, [letters]));
      current = null;
      continue;
    }
    const match = labelled ? LABELLED_NUMBER.exec(line) : PLAIN_NUMBER.exec(line);
    const number = match ? Number(match[1]) : 0;
    // A numbered list inside an explanation starts again at 1: it opens no entry.
    if (match && !entries.has(number) && number > last) {
      current = [line.slice(match[0].length)];
      entries.set(number, current);
      last = number;
    } else current?.push(line);
  }
  const byNumber = new Map<number, Correction>();
  entries.forEach((entry, number) => byNumber.set(number, readCorrection(entry)));
  return byNumber;
}

/** « Veux-tu qu'on reprenne le QCM 3 ? »: the reply's own last word is not a part of the correction. */
function isClosing(block: string): boolean {
  return /[?؟][\s*_)»"\p{S}\ufe0f]*$/u.test(block) && !/\n/.test(block.trim()) && !/^\s*(?:[-*•#>|]|\d)/.test(block) && !LABELLED.test(block) && announcedLetters(block) === null;
}

function build(blocks: string[], streaming: boolean, asked: Candidate[]): Quiz {
  const questions = asked.map((candidate, index): QuizQuestion => ({ block: candidate.block, index, head: candidate.head, options: candidate.options, answer: null, why: "" }));
  const hidden = new Set<number>();
  const numbers = asked.map((candidate) => candidate.number);
  const numbered = numbers.some((number) => number !== null);
  const settle = (question: QuizQuestion, correction: Correction | undefined) => {
    if (!correction?.answer || question.answer !== null || !question.options.some((option) => option.letter === correction.answer)) return;
    question.answer = correction.answer;
    question.why = correction.why;
  };
  asked.forEach((candidate, index) => {
    const next = asked[index + 1]?.from ?? blocks.length;
    const before = numbers.slice(0, index + 1);
    let start = candidate.block + 1;
    while (start < next && !(ANSWER_LINE.test(firstLine(blocks[start])) && answersOne(firstLine(blocks[start]))) && !opensCorrection(firstLine(blocks[start]), before)) start++;
    if (start >= next) return;
    const title = firstLine(blocks[start]);
    const titled = ANSWER_LINE.test(title);
    const own = titled && answersOne(title);
    let end = next;
    // An answer of its own ends where something else begins; a correction holds until the next question.
    if (own) for (let i = start + 1; i < end; i++) if (LABELLED.test(firstLine(blocks[i])) || RULE.test(blocks[i]) || /^\s{0,3}#/.test(blocks[i])) end = i;
    while (end > start && RULE.test(blocks[end - 1])) end--;
    if (end === blocks.length && !streaming && end - start > 1 && isClosing(blocks[end - 1])) end--;
    for (let i = start; i < end; i++) hidden.add(i);
    if (start - 1 > candidate.block && RULE.test(blocks[start - 1])) hidden.add(start - 1);
    const lines = blocks.slice(start, end).flatMap((block) => [...block.replace(/^\s*\n/, "").split("\n").map(readRow), ""]);
    if (own) return settle(questions[index], readCorrection(lines));
    if (titled) lines[0] = ANSWER_LINE.exec(title)?.[1] ?? "";
    const byNumber = readSection(lines);
    if (byNumber.size === 0 && questions.length === 1) return settle(questions[0], readCorrection(lines));
    questions.slice(0, index + 1).forEach((question, place) => {
      const number = numbered ? numbers[place] : place + 1;
      // Two questions of the same number: which one is corrected can't be told.
      if (number !== null && numbers.filter((other) => other === number).length <= 1) settle(question, byNumber.get(number));
    });
  });
  return { questions, hidden };
}

export function readQuiz(blocks: string[], streaming: boolean, asked: QuizAsked = "unknown"): Quiz | null {
  if (asked === "no" || !blocks.some((block) => FIRST_CHOICE.test(block))) return null;
  const candidates = readCandidates(blocks, streaming);
  const mnemonic = (candidate: Candidate) => MNEMONIC.test(candidate.options[0]?.text ?? "");
  const wanted = (candidate: Candidate) => candidate.asks || (candidate.number !== null && !candidate.heading && (candidate.live || candidate.options.length >= 4));
  const sure = candidates.filter((candidate) => candidate.labelled || (asked === "yes" && wanted(candidate) && !mnemonic(candidate)));
  if (sure.length > 0) return build(blocks, streaming, sure);
  // Nobody spoke of QCM: only questions whose answers are really there, all of them.
  const likely = candidates.filter((candidate) => candidate.asks && !mnemonic(candidate));
  if (likely.length === 0) return null;
  const quiz = build(blocks, streaming, likely);
  return quiz.questions.every((question) => question.answer !== null) ? quiz : null;
}
