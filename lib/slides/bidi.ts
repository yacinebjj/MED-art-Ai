/** How the words of a deck are set: line ends that never cut a value, Latin runs inside Arabic. */

/**
 * Arabic slides are full of Latin words, doses and ranges (« 2,5–10 mg »,
 * « FEVG < 40 % »). Left to the browser, a range can be read backwards: each
 * Latin run is set apart, to be shown left to right exactly as written.
 */
export interface TextRun {
  text: string;
  latin: boolean;
}

const ARABIC = "\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF";
/** Starts on a letter, a figure or a sign in front of a figure, and ends on a letter, a figure or a unit. */
const LATIN_RUN = new RegExp(`(?:[<>≤≥≈±+−-]\\s?(?=\\d))?[A-Za-zÀ-ÿ0-9α-ωΑ-Ω](?:[^${ARABIC}\\n،؛؟]*[A-Za-zÀ-ÿ0-9α-ωΑ-Ω%°)⁺⁻²³])?`, "g");

export function latinRuns(text: string): TextRun[] {
  const runs: TextRun[] = [];
  let from = 0;
  for (const match of Array.from(text.matchAll(LATIN_RUN))) {
    let run = match[0];
    // A bracket closed here but opened before the run belongs to the Arabic sentence.
    while (run.endsWith(")") && run.split(")").length > run.split("(").length) run = run.slice(0, -1).trimEnd();
    if (match.index > from) runs.push({ text: text.slice(from, match.index), latin: false });
    runs.push({ text: run, latin: true });
    from = match.index + run.length;
  }
  if (from < text.length) runs.push({ text: text.slice(from), latin: false });
  return runs;
}

const UNITS = "%|‰|°C|°|mmHg|cmH2O|mmol|µmol|mol|mg|µg|ng|pg|kg|g|mL|µL|dL|L|cm|mm|µm|nm|m|UI|IU|Gy|kPa|Hz|h|min|s|ms|ans|mois|jours|semaines";
const GLUED = [
  // French: « : », « ; », « ? », « ! » and guillemets never start or end a line alone.
  [/ (?=[:;?!%»])/g, "\u00a0"],
  [/« /g, "«\u00a0"],
  // A figure stays with its sign and its unit: « ≤ 40 % », « 25 mmHg ».
  [/([<>≤≥=±≈×+−]) (?=\d)/g, "$1\u00a0"],
  [new RegExp(`(\\d) (?=(?:${UNITS})(?![A-Za-zÀ-ÿ]))`, "g"), "$1\u00a0"],
] as const;

/** The same text, never cut at the end of a line where it would be misread. */
export function tidy(text: string): string {
  return GLUED.reduce((current, [pattern, glue]) => current.replace(pattern, glue), text);
}
