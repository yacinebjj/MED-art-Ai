/**
 * The assistant ends an explanation with one line of next steps:
 *
 *   **➜ Pour aller plus loin :** A · B · C
 *
 * (« ➜ Going further: » in English, its own words in Arabic — always opened by
 * ➜, lib/ai/copilot-brain.ts). Here that line leaves the text and becomes the
 * reply's own next steps, one tap each. While the reply is still arriving the
 * line is held back until its label is known, so it never shows as raw text
 * first. Any other line opened by an arrow (« ➜ Conclusion : … ») is part of
 * the answer: it stays in it, word for word.
 */
export interface FollowUps {
  label: string;
  items: string[];
}

const MAX_ITEMS = 3;
const MARK = "\u279c";
/** What the line is called, in the languages the assistant answers in. */
const LABEL = /plus loin|approfondir|going further|go(?:ing)? deeper|(?:go|dig|learn|explore) (?:further|more|deeper)|next steps?|للتعم|تتعم|نتعم|للتوس|تتوس|للمزيد|تزيد|نزيد/i;
/** A label is short: past this, an arrow without its colon is a sentence. */
const LONGEST_LABEL = 60;

function plain(text: string): string {
  return text
    .replace(/\*\*|__|`/g, "")
    .replace(/^[\s>*#•\-–—:·]+/, "")
    .replace(/[\s·:]+$/, "")
    .trim();
}

export function splitFollowUps(markdown: string, streaming: boolean): { body: string; followUps: FollowUps | null } {
  const at = markdown.lastIndexOf(MARK);
  if (at < 0) return { body: markdown, followUps: null };
  const lineStart = markdown.lastIndexOf("\n", at) + 1;
  // Only a line of its own, at the end: an arrow used inside a sentence stays where it is.
  if (/[^\s>*#_-]/.test(markdown.slice(lineStart, at))) return { body: markdown, followUps: null };
  const tail = markdown.slice(at + MARK.length);
  if (tail.split(/\n\s*\n/).slice(1).some((part) => part.trim() && !/^\s*(?:[-*•]|\d+[.)])\s/.test(part))) return { body: markdown, followUps: null };

  const body = markdown.slice(0, lineStart).replace(/\s+$/, "");
  const colon = tail.search(/[:\uff1a]/);
  if (colon < 0) return { body: streaming && tail.length <= LONGEST_LABEL ? body : markdown, followUps: null };
  const label = plain(tail.slice(0, colon));
  // Its known name, or at least its form: two leads or three, a « · » between them.
  if (colon > LONGEST_LABEL || !(LABEL.test(label) || /\S\s+·\s+\S/.test(tail.slice(colon)))) return { body: markdown, followUps: null };
  const items = tail
    .slice(colon + 1)
    .split(/\s+[·•|]\s+|\n+/)
    .map((item) => plain(item.replace(/^\s*\d+[.)]\s+/, "")))
    .filter((item) => item.length > 2)
    .slice(0, MAX_ITEMS);
  return { body: items.length > 0 || streaming ? body : markdown, followUps: items.length > 0 ? { label, items } : null };
}
