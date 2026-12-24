/**
 * A threshold keeps its sign. « > 500 ms » at the start of a line, of a list
 * item or of a quiz's choice is Markdown's own mark for a quotation: the sign
 * went away and « 500 ms » was left — another number altogether for a medical
 * student (found in a quiz's choices, 2026-12-24).
 */

/** After a list's or a quotation's mark, a sign before a number is always a sign. */
const IN_ITEM = /^((?:[ \t]*(?:[-*+•]|\d{1,3}[.)])[ \t]+|[ \t]*>[ \t]+)+)>(?=[ \t]*=?[ \t]*\d)/;

/** At the start of a line, only before a measure: a quotation may open on « 3 signes à connaître ». */
const AT_START =
  /^([ \t]{0,3})>(?=[ \t]*=?[ \t]*\d[\d\s.,/×x^-]*(?:[%‰°]|(?:[µμmnkcdp]?(?:g|l|mol|eq|s|m|v|pa|ui|iu|u|hz|da|sv|gy)|mmhg|cmh2o|bpm|kcal|cal|min|mn|h|heures?|hours?|j|jours?|days?|sem|semaines?|weeks?|mois|months?|ans?|ann[ée]es?|years?|db|dioptries?|points?|fois|times)(?![\p{L}\d])))/iu;

/** A reply's Markdown, its leading thresholds written so that they stay thresholds. */
export function keepThresholds(markdown: string): string {
  if (!markdown.includes(">")) return markdown;
  let quoting = false;
  return markdown
    .split("\n")
    .map((line) => {
      const kept = line.replace(IN_ITEM, "$1\\>");
      const own = quoting ? kept : kept.replace(AT_START, "$1\\>");
      quoting = /^[ \t]{0,3}>/.test(own);
      return own;
    })
    .join("\n");
}

/** The last line of a text still arriving, while nothing tells a threshold (« > 50 », before its unit) from a quotation (« > 3 signes », « > 💡 »). */
const UNDECIDED = /(^|\n)[ \t]{0,3}>[ \t]*(?:=[ \t]*)?(?:\d[\d \t.,/]*\p{L}{0,4})?$/u;

/** The same text, that line kept back for the few characters that tell: no box opens on a number, then closes. */
export function holdUndecided(live: string): string {
  return live.includes(">") ? live.replace(UNDECIDED, "$1") : live;
}

/** A few words shown on their own (a quiz's choice): nothing at their start opens a quotation, a list or a heading — « > 350 ms », « - 2,5 DS », « 1952. ». */
export function plainStart(text: string): string {
  return text.replace(/^(\s*)(>|[-+*](?=\s)|#(?=[#\s]))/, "$1\\$2").replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, "$1\\$2");
}

type Language = "fr" | "en" | "ar";
const SPOKEN: Record<Language, Record<string, string>> = {
  fr: { ">": "supérieur à", "<": "inférieur à", "≥": "supérieur ou égal à", "≤": "inférieur ou égal à" },
  en: { ">": "greater than", "<": "less than", "≥": "greater than or equal to", "≤": "less than or equal to" },
  ar: { ">": "أكبر من", "<": "أقل من", "≥": "أكبر من أو يساوي", "≤": "أقل من أو يساوي" },
};

/** The same signs, for a voice: « QTc > 500 ms » is read « QTc supérieur à 500 ms ». */
export function sayThresholds(markdown: string, language: Language): string {
  const words = SPOKEN[language];
  return keepThresholds(markdown)
    .replace(/\\?(>=|=>|<=|=<|[<>≥≤])(?=\s*\d)/g, (sign, mark: string, at: number, whole: string) => {
      // A quotation that opens on a number stays one.
      if (mark === ">" && !sign.startsWith("\\") && /(?:^|\n)[ \t]*$/.test(whole.slice(0, at))) return sign;
      const one = mark === ">=" || mark === "=>" ? "≥" : mark === "<=" || mark === "=<" ? "≤" : mark;
      return ` ${words[one]} `;
    })
    .replace(/([^\s|>-])[ \t]+([<>≥≤])[ \t]+(?=[^\s|])/g, (_, before: string, mark: string) => `${before} ${words[mark]} `);
}
