/**
 * The medical terms one piece of a course shares with the pieces before it.
 *
 * The pieces of an Explication are written at the same time, each one without
 * seeing the others (lib/studio-explication-delta.ts): the prompt's « un terme
 * se définit une seule fois » could therefore only hold inside one piece, and
 * CRP or VS came back with their full definition in every piece that names
 * them. The course's own text says which terms the student has already met:
 * those are listed to the piece, which then explains only their role.
 *
 * A pure function of the course, so rebuildExplication finds the same request.
 */

/** Enough for the terms that really come back, short enough to stay an instruction. */
const MAX_TERMS = 40;

const LETTER = "A-Za-zÀ-ÖØ-öø-ÿŒœ";
const WORD_RE = new RegExp(`[${LETTER}][${LETTER}\\d]*(?:-[${LETTER}\\d]+)*`, "g");

/** French words short enough to look like an abbreviation once in capitals, and list numbering. */
const NOT_ACRONYMS = new Set(
  "LE LA LES DES DU DE UN UNE ET OU EN AU AUX SUR PAR PAS NE CE CES SE SA SON EST SONT QUE QUI NON OUI CAS NB EX RQ REM SI PEU PLUS POUR AVEC SANS SOUS CHEZ TYPE AGE BUT BUTS PLAN SUITE COURS TABLE".split(" ")
);

/** Endings of French medical vocabulary, compared without accents. */
const MEDICAL_ENDING_RE =
  /(?:emie|urie|pathie|algie|pnee|cardie|tomie|stomie|scopie|graphie|plastie|penie|philie|phagie|phasie|plegie|paresie|megalie|trophie|plasie|ctasie|rragie|rrhee|ptysie|therapie|kinesie|esthesie|tension|sclerose|necrose|fibrose|stenose|thrombose|cirrhose|acidose|alcalose|stase|lyse|osmose|cyte|blaste|phage|kine|kinase|aminase|lipase|globuline|globine|glycemie|proteine|lipide|sterone|sterol|corticoide|toxine|cilline|mycine|statine|parine|dipine|prazole|sartan|olol|carcinome|lymphome|sarcome|adenome|gramme|[a-z]{3,}[aio]gene|[a-z]{5,}ite)s?$/;

/** Everyday words that share one of those endings. */
const EVERYDAY = new Set(
  "analyse gramme programme diagramme milligramme microgramme kilogramme centigramme nanogramme conduite ensuite poursuite reussite produite reduite detruite introduite favorite composite explicite implicite illicite merite antisemite homogene heterogene indigene extension academie furie penurie extase sympathie empathie nostalgie photographie geographie orthographie bibliographie".split(" ")
);

/** The words the prompt always has explained, whatever their ending. */
const COMMON_TERMS = new Set(
  "adrenaline noradrenaline insuline bilirubine albumine creatinine histamine dopamine serotonine troponine ferritine transferrine prolactine ocytocine cortisol renine angiotensine heparine bradykinine prostaglandine complement ischemie hypoxie oedeme dyspnee cyanose ictere syncope asthenie anorexie auscultation percussion palpation etiologie semiologie physiopathologie pronostic".split(" ")
);

const plain = (word: string) => word.toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** An abbreviation: two capitals or more, five letters at most (CRP, VS, HbA1c, PaO2, IL-6). */
function isAcronym(word: string): boolean {
  const letters = word.replace(/[\d-]/g, "");
  return letters.length <= 5 && word.length >= 2 && (word.match(/[A-Z]/g) ?? []).length >= 2 && !NOT_ACRONYMS.has(word) && !/^[IVXLC]+$/.test(word);
}

/** One entry per term of the text: its key (no case, accent or plural) and how the text writes it. */
function medicalTerms(text: string): Map<string, string> {
  const terms = new Map<string, string>();
  for (const line of text.split("\n")) {
    // A title in capitals says nothing about which of its words are abbreviations.
    const letters = line.replace(new RegExp(`[^${LETTER}]`, "g"), "");
    const shouted = letters.length > 8 && letters.replace(/[^A-ZÀ-ÖØ-ÞŒ]/g, "").length > letters.length * 0.6;
    for (const word of line.match(WORD_RE) ?? []) {
      if (!shouted && isAcronym(word)) {
        if (!terms.has(word)) terms.set(word, word);
        continue;
      }
      const key = plain(word).replace(/s$/, "");
      if (!COMMON_TERMS.has(key) && (key.length < 5 || EVERYDAY.has(key) || !MEDICAL_ENDING_RE.test(key))) continue;
      if (!terms.has(key)) terms.set(key, word.toLowerCase());
    }
  }
  return terms;
}

/** The medical terms of `current` that `earlier` already contains, in the order `current` first writes them. */
export function termsAlreadyMet(earlier: string, current: string): string[] {
  if (!earlier.trim()) return [];
  const known = medicalTerms(earlier);
  return Array.from(medicalTerms(current))
    .filter(([key]) => known.has(key))
    .map(([, word]) => word)
    .slice(0, MAX_TERMS);
}
