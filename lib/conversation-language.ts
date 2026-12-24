import { quotedParts } from "@/lib/quoted-message";
import type { SpokenLanguage } from "@/lib/voice/spoken-language";

/**
 * Which language a student is writing in, read from their words, and which
 * one a reply must hold — shared by the server (both Copilot routes, the
 * dictation engine) and the browser (the waiting line, the few words MedArt
 * adds around a reply), so the two can never disagree.
 *
 * A follow-up is short: « Plus de détail » has no verb and no subject. It
 * used to be read as « no clear language » and fell back to the interface's
 * — a French conversation went on in English (2026-12-22). Now a message
 * whose words don't settle it follows the CONVERSATION (what the student
 * wrote before, then the last reply), and the interface only when there is
 * none yet.
 *
 * Client-safe and pure.
 */

const ARABIC_LETTER = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LATIN_LETTER = /[a-z\u00E0-\u00FF\u0153]/;
const WORD_SEPARATOR = /[^a-z0-9'\u00E0-\u00FF\u0153\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+/;

/** Words only Algerian Darja uses — never Standard Arabic. */
const DARJA_WORDS = new Set(
  "واش كيفاش علاش وقتاش وين فين قداش شحال بزاف شوية شويا مليح مليحة راني راك راكي راه راهي راهو راهم كاين كاينة كاش ضرك ذرك دروك درك باش برك بركا خلاص تاع تاعو تاعها تاعهم نتاع ديال هاذ هاذي هاذا هادي هادا هذوك بلي ماشي نحب تحب نقدر تقدر نسقسي نسقسيك سقسي كيما والو يعطيك مزال مازال بصح نشوف شوف ندير دير تدير نديرو زعما هكا هكذاك خويا".split(" ")
);
/** Darja's negation wraps the verb: ما…ش (ماكانش، مافهمتش، مانعرفش). */
const DARJA_NEGATION = /^و?ما[\u0600-\u06FF]{2,}ش$/;
/** Darja written in Latin letters (arabizi). */
const ARABIZI_WORDS = new Set(
  "wach wesh wech kifach kifech kifah 3lach 3lah wa9tach bzaf bezzaf bzzaf chwiya chwia mlih rani rak raki rahi raho kayen kayna makach makanch dorka drk derka brk barka khlas ta3 nta3 ntaa belli machi n7ab nhab n9der nsa9si sa9si 9adach ch7al walou ya3tik mazal bessah bsah nchouf chouf ndir za3ma zaama khouya".split(" ")
);
/** Arabizi spells ع ح ق with 3 7 9 before a letter (n9ra, m3a, 7aja) — two letters at least, so T3, B9 or CD3 never count. */
const ARABIZI_DIGITS = /^(?=(?:[^a-z]*[a-z]){2})[a-z]*[379][a-z]+$/;
/** Words of Standard Arabic that Darja does not use (it says واش, نحب, لازم…). */
const FUSHA_WORDS = new Set("ماذا لماذا هل الذي التي الذين يتم تتم ذلك تلك هؤلاء أريد أرجو يجب اشرح وضح".split(" "));
const FUSHA_QUESTION = /(?:^|\s)ما (?:هو|هي)(?:\s|$|[؟?])/;

/** French grammar: one word proves little (« cri du chat », « de novo »), two settle it. */
const FRENCH_WORDS = new Set(
  "le la les un une des du de et est sont ou où que qui quoi quel quelle quels quelles pour dans avec sur sous par pas ne ce cet cette ces je tu il elle nous vous ils elles mon ma mes ton ta tes sa ses leur leurs comment quand combien moi toi mais donc entre chez très plus au aux si en y cela ça ca suite fait fais dit dis peut peux veut veux vas va".split(" ")
);
/** English grammar, and the plain English names of the body: two settle it as well. */
const ENGLISH_WORDS = new Set(
  "is are was were be when where which who whose of and or in at with for from to this that these those i i'm you it it's my your can could does do did should would will about please tell there not without has have had if then than its their them we us heart liver kidney kidneys lung lungs brain blood pressure bone bones skin chest pain failure stroke attack drug drugs surgery pregnancy children fever cough step steps".split(" ")
);
/** Written only in French — a follow-up's own word, or a plain medical one: enough by itself. */
const FRENCH_ONLY = new Set(
  "pourquoi explique expliquer expliquez explication explications aussi détaille détailler détaillez détail détails davantage encore exemple exemples donne donner donnez montre montrer montrez résume résumer résumé schéma schémas dessine dessiner raconte précise préciser développe développer approfondis approfondir approfondi reformule reformuler corrige corriger réponds répondre réponse réponses traduis traduire continuer continuez poursuis poursuivre merci voici traitement traitements maladie maladies cœur coeur foie rein reins poumon poumons cerveau sang peau examens symptôme symptômes symptome symptomes signes physiopathologie différence différences rappel rappels cours fiche fiches leçon lecon chapitre mécanisme mécanismes étape étapes infarctus cirrhose douleur fièvre toux grossesse accouchement enfant nourrisson médicament médicaments posologie chirurgie".split(" ")
);
/** Written only in English — same rule. */
const ENGLISH_ONLY = new Set(
  "the why what what's how explain more further deeper detailed example examples show give summarize summarise summary rewrite simplify answer answers thanks treatment treatments disease diseases symptom symptoms diagnosis pathophysiology difference differences between mechanism mechanisms".split(" ")
);
const FRENCH_ELISION = /^(?:l|d|c|j|n|s|m|t|qu|jusqu|lorsqu|puisqu)'(?=.)/;
/** A French accent… */
const FRENCH_ACCENT = /[\u00E0\u00E2\u00E7\u00E8\u00E9\u00EA\u00EB\u00EE\u00EF\u00F4\u00F9\u00FB\u0153]/;
/** …except in the eponyms and loans English writes with it. */
const ACCENTED_IN_ENGLISH = new Set("barré ménière sjögren café naïve façade cliché déjà behçet sézary fournié".split(" "));
/** Endings French medicine writes and English doesn't (cardiaque, clinique, pulmonaire, respiratoire, veineux, embolie)… */
const FRENCH_ENDING = /(?:aques?|iques?|ismes?|aires?|oires?|eux|euses?|ielles?|[a-z\u00E0-\u00FF]{4}ie)$/;
/** …and the English words that share them. */
const ENGLISH_WITH_FRENCH_ENDING = new Set(
  "plaque plaques opaque macaque macaques technique techniques unique critique critiques oblique obliques physique physiques antique antiques boutique clique cliques mystique questionnaire questionnaires millionaire solitaire repertoire repertoires memoire memoires armoire calorie prairie lingerie zombie cookie rookie selfie genie".split(" ")
);

function isDarjaWord(word: string): boolean {
  return DARJA_WORDS.has(word) || (word.startsWith("و") && DARJA_WORDS.has(word.slice(1))) || DARJA_NEGATION.test(word);
}

function frenchWeight(word: string): number {
  if (FRENCH_ONLY.has(word)) return 2;
  const elision = FRENCH_ELISION.exec(word);
  if (elision) return 1 + frenchWeight(word.slice(elision[0].length));
  if (FRENCH_ACCENT.test(word) && !ACCENTED_IN_ENGLISH.has(word)) return word.length > 3 ? 2 : 1;
  if (FRENCH_WORDS.has(word)) return 1;
  return FRENCH_ENDING.test(word) && !ENGLISH_WITH_FRENCH_ENDING.has(word) ? 2 : 0;
}

function englishWeight(word: string): number {
  return ENGLISH_ONLY.has(word) ? 2 : ENGLISH_WORDS.has(word) ? 1 : 0;
}

export interface WordReading {
  arabicScript: boolean;
  darja: boolean;
  language: SpokenLanguage;
  /** The words settle it: a Darja or Standard Arabic word, arabizi, or French or English clearly ahead. */
  sure: boolean;
  /** As much French as English (often none of either: one bare term). */
  tied: boolean;
}

/** The language of `text`, from its words. */
export function readWords(text: string): WordReading {
  const words = text.toLowerCase().replace(/[’`]/g, "'").split(WORD_SEPARATOR).filter(Boolean);
  const arabic = words.filter((word) => ARABIC_LETTER.test(word));
  const latin = words.filter((word) => !ARABIC_LETTER.test(word) && LATIN_LETTER.test(word));
  // Arabic letters only come from Darja or Arabic, even when French terms sit in the sentence.
  if (arabic.length > latin.length || (arabic.length >= 2 && arabic.length * 10 >= latin.length * 3)) {
    const darja = arabic.some(isDarjaWord);
    const sure = darja || arabic.some((word) => FUSHA_WORDS.has(word)) || FUSHA_QUESTION.test(text);
    return { arabicScript: true, darja, language: darja ? "dz" : "ar", sure, tied: false };
  }
  if (latin.some((word) => ARABIZI_WORDS.has(word) || ARABIZI_DIGITS.test(word))) return { arabicScript: false, darja: true, language: "dz", sure: true, tied: false };
  let french = 0;
  let english = 0;
  for (const word of latin) {
    french += frenchWeight(word);
    english += englishWeight(word);
  }
  if (french !== english) return { arabicScript: false, darja: false, language: french > english ? "fr" : "en", sure: Math.max(french, english) >= 2, tied: false };
  return { arabicScript: false, darja: false, language: english > 0 ? "en" : "fr", sure: false, tied: true };
}

/** One turn of a conversation, as both Copilots keep it. */
export interface LanguageTurn {
  role: "user" | "assistant";
  content: string;
}

/** What the student typed, without the names of the files they joined (« 📎 cours-cardio.pdf ») — and, about a passage of the course, their own words before the passage's. */
function typedWords(content: string): string {
  const quoted = quotedParts(content);
  return (quoted ? quoted.words || quoted.passage : content)
    .split("\n")
    .filter((line) => !/^\s*(?:📎|🎧|🎙)/u.test(line))
    .join("\n")
    .slice(0, 1200);
}

/**
 * The language a reply to `message` must be written in:
 *  1. the message's own, when its words settle it;
 *  2. the conversation's: what the student wrote last in a clear language,
 *     else the language of the last reply;
 *  3. `fallback` (the interface's), only when there is no conversation yet —
 *     never over Arabic letters: null then, and the model mirrors the script.
 */
export function conversationLanguage(message: string, earlier: readonly LanguageTurn[] = [], fallback?: SpokenLanguage): SpokenLanguage | null {
  const read = readWords(typedWords(message));
  if (read.sure) return read.language;
  const fits = (language: SpokenLanguage) => !read.arabicScript || language === "ar" || language === "dz";
  for (let index = earlier.length - 1; index >= 0; index--) {
    if (earlier[index].role !== "user") continue;
    const past = readWords(typedWords(earlier[index].content));
    if (past.sure && fits(past.language)) return past.language;
  }
  for (let index = earlier.length - 1; index >= 0; index--) {
    if (earlier[index].role !== "assistant") continue;
    const past = readWords(earlier[index].content.slice(0, 1200));
    if (past.sure && fits(past.language)) return past.language;
    break;
  }
  return read.arabicScript ? null : (fallback ?? null);
}
