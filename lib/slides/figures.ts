/**
 * The figures of a slide are the course's own: a dose, a threshold, a
 * percentage, a duration that the course does not contain is an invention,
 * and the sentence that carries it is removed before the deck exists. Pure
 * text work, no model.
 */

const NUMBER_WORDS: Record<string, number> = {
  deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15,
  seize: 16, vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, cent: 100, mille: 1000, demi: 0.5, moitié: 50,
  two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, hundred: 100, thousand: 1000, half: 0.5, un: 1, une: 1, one: 1,
};

/** What makes a number a value rather than a count, right after it. */
const UNIT_RE =
  /^\s?(?:[%‰٪°]|(?:mg|µg|μg|mcg|ng|pg|kg|g|dl|cl|ml|µl|μl|l|mmol|µmol|μmol|nmol|pmol|mol|meq|ui|iu|u|mmhg|cmh2o|kpa|cm|mm|µm|μm|nm|m|hz|khz|mhz|ms|sec|s|min|mn|h|bpm|kcal|cal|kj|j|w|gy|msv|sv|mv|kv|ma|kda|da|fois|times|x|heures?|hours?|hrs?|jours?|days?|semaines?|weeks?|mois|months?|ans|an|années?|years?|yr|minutes?|secondes?|seconds?|cycles?|gouttes?|drops?|comprimés?|tablets?|gélules?|capsules?|cp|ملغ|مغ|غ|كغ|مل|ل|ملم|سم|دقيقة|دقائق|ثانية|ثوان|ساعة|ساعات|يوم|أيام|يوما|أسبوع|أسابيع|شهر|أشهر|شهرا|سنة|سنوات|عام|مرة|مرات)(?![a-zà-ÿ\u0600-\u06ff]))/i;

/** A comparison right before a number: a threshold. */
const COMPARED_RE = /[<>≤≥=±≈]\s*$/;

function plain(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/(\d)\u066b(?=\d)/g, "$1.")
    .replace(/(\d)\u066c(?=\d)/g, "$1")
    .replace(/(\d),(?=\d{1,2}(?!\d|,\d))/g, "$1.");
}

/** "1.50" → "1.5", "05" → "5": one spelling per value. */
function canonical(token: string): string {
  const value = Number(token);
  return Number.isFinite(value) ? String(value) : token;
}

const NUMBER_RE = /\d+(?:\.\d+)?/g;
/** "1 500" and "1,500" are written both ways. */
const joined = (value: string) => value.replace(/(\d)[ ,](?=\d{3}(?!\d))/g, "$1");

/** Which language a text is mostly in, by its small words. */
const inFrench = (text: string) => (text.match(/\b(?:le|la|les|des|une|est|dans)\b/gi)?.length ?? 0) > (text.match(/\b(?:the|of|and|is|with)\b/gi)?.length ?? 0);

/** "0,125" and a French course's "1,025" as English writes them, "0.125" and "1.025". Elsewhere "1,500" is a thousand and a half. */
function pointed(text: string): string {
  const french = inFrench(text);
  return text.replace(/(^|[^\d,.])(\d+),(\d{3,})(?![\d,]*\d)/g, (found, before: string, whole: string, decimals: string) => (french || whole === "0" || decimals.length > 3 ? `${before}${whole}.${decimals}` : found));
}

/** Every number the course contains, in figures or in words. */
export function courseFigures(course: string): Set<string> {
  const text = plain(course);
  const figures = new Set<string>();
  for (const reading of [text, joined(text), pointed(text)]) for (const match of reading.match(NUMBER_RE) ?? []) figures.add(canonical(match));
  for (const word of text.toLowerCase().match(/[a-zà-ÿ]+/g) ?? []) {
    const value = NUMBER_WORDS[word];
    if (value !== undefined) figures.add(String(value));
  }
  return figures;
}

/** The values of `value` that the course does not contain. Names (CD4, HbA1c, T3) and small counts (3 signes, stade 2) are not values. */
export function unsupportedFigures(value: string, figures: ReadonlySet<string>): string[] {
  const text = joined(plain(value));
  const missing: string[] = [];
  NUMBER_RE.lastIndex = 0;
  for (let match = NUMBER_RE.exec(text); match; match = NUMBER_RE.exec(text)) {
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + match[0].length);
    if (/[A-Za-zÀ-ÿ\u0370-\u03ff]-?$/.test(before)) continue;
    const measured = UNIT_RE.test(after) || COMPARED_RE.test(before);
    if (!measured && /^[A-Za-zÀ-ÿ]/.test(after)) continue;
    const token = canonical(match[0]);
    if (!measured && !match[0].includes(".") && Number(token) <= 12) continue;
    if (!figures.has(token)) missing.push(token);
  }
  return missing;
}

/** `value` without the sentences that carry an invented value ("" when nothing is left). */
export function keepCourseFigures(value: string, figures: ReadonlySet<string>): { text: string; removed: number } {
  if (!/[\d\u0660-\u0669\u06f0-\u06f9]/.test(value) || unsupportedFigures(value, figures).length === 0) return { text: value, removed: 0 };
  const sentences = value.match(/[\s\S]*?[.!?؟;](?=\s|$)|[\s\S]+$/g) ?? [value];
  const kept = sentences.filter((sentence) => unsupportedFigures(sentence, figures).length === 0);
  return { text: kept.join("").trim().replace(/;$/, "").trim(), removed: sentences.length - kept.length };
}
