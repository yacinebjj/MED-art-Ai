/**
 * What a tool reads of a course that is too long for it: whole lines, in
 * passages spread evenly from its first page to its last, each one under the
 * heading it belongs to. It used to be the first pages only, and the end of a
 * long handout was never asked about. A course that fits is returned as it
 * is, to the character. Shared by the browser and the server.
 */

/** The longest course the Studio's sections and exams read whole (lib/course-generation-shared.ts MAX_SOURCE_CHARS). */
export const WHOLE_COURSE_CHARS = 60_000;
/** The Lab's tools read less: one short call each. */
export const MIND_MAP_CHARS = 28_000;
export const MATRIX_CHARS = 16_000;
export const CASE_SIMULATOR_CHARS = 14_000;

const MAX_PASSAGES = 24;
/** A shorter passage says too little on its own: a small budget is cut into fewer passages. */
const MIN_PASSAGE_CHARS = 2_000;
const MAX_HEADING_CHARS = 90;
/** Kept aside for what separates two passages: « […] », the heading and the line breaks. */
const SEPARATOR_CHARS = MAX_HEADING_CHARS + 16;

/** « # Titre », « III. … », « B) … », or a short line in capitals. */
const HEADING = /^(?:#{1,5}\s+\S.*|(?:[IVXLC]{1,6}|[A-H])\s*[.)\-–—]\s+\S.{2,})$/;
/** « 2) … », « 1.3 … »: also the shape of a list item, so only used when a course has no other heading. */
const NUMBERED = /^(?:\d{1,2}\s*[.)\-–—]|\d{1,2}(?:\.\d{1,2}){1,3}\.?)\s+\S.{2,}$/;

function isHeading(line: string): boolean {
  if (line.length < 4 || line.length > MAX_HEADING_CHARS) return false;
  if (HEADING.test(line)) return true;
  const letters = line.replace(/[^\p{L}]/gu, "");
  return letters.length >= 4 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

/** The heading each place of the course is under. */
function headingsOf(text: string): (at: number) => string | null {
  const strong: { at: number; line: string }[] = [];
  const numbered: { at: number; line: string }[] = [];
  let at = 0;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (isHeading(line)) strong.push({ at, line });
    else if (line.length <= MAX_HEADING_CHARS && NUMBERED.test(line)) numbered.push({ at, line });
    at += raw.length + 1;
  }
  const headings = strong.length > 0 ? strong : numbered;
  return (place) => {
    let found: string | null = null;
    for (const heading of headings) {
      // The passage opens on a heading of its own.
      if (heading.at === place) return null;
      if (heading.at > place) break;
      found = heading.line;
    }
    return found;
  };
}

/** The first place at or after `from` where a passage may open: a new line, else a new sentence, else a new word. */
function opening(text: string, from: number, reach: number): number {
  const ahead = text.slice(from, from + reach);
  const line = ahead.indexOf("\n");
  if (line !== -1) return from + line + 1;
  const sentence = ahead.search(/[.!?;]\s/);
  if (sentence !== -1) return from + sentence + 2;
  const word = ahead.indexOf(" ");
  return word === -1 ? from : from + word + 1;
}

/** The last place at or before `to` where a passage may stop, by the same rule. */
function closing(text: string, to: number, reach: number): number {
  if (to >= text.length) return text.length;
  const start = Math.max(0, to - reach);
  const behind = text.slice(start, to);
  const line = behind.lastIndexOf("\n");
  if (line !== -1) return start + line;
  const sentences = Array.from(behind.matchAll(/[.!?;](?=\s)/g));
  if (sentences.length > 0) return start + sentences[sentences.length - 1].index! + 1;
  const word = behind.lastIndexOf(" ");
  return word === -1 ? to : start + word;
}

export function courseExcerpt(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const count = Math.min(MAX_PASSAGES, Math.max(4, Math.round((text.length / maxChars) * 4)), Math.floor(maxChars / MIN_PASSAGE_CHARS));
  if (count < 2) return text.slice(0, maxChars);

  const share = Math.floor(maxChars / count) - SEPARATOR_CHARS;
  const reach = Math.min(600, Math.floor(share / 4));
  const stride = (text.length - share) / (count - 1);
  const headingAt = headingsOf(text);
  let excerpt = "";
  let end = 0;
  for (let index = 0; index < count; index += 1) {
    const from = index === 0 ? 0 : Math.max(end, opening(text, Math.floor(index * stride), reach));
    const to = closing(text, from + share, reach);
    if (to <= from) continue;
    if (index > 0 && from > end) {
      const heading = headingAt(from);
      excerpt += heading ? `\n\n[…]\n${heading} […]\n` : "\n\n[…]\n";
    }
    excerpt += text.slice(from, to);
    end = to;
  }
  return excerpt;
}
