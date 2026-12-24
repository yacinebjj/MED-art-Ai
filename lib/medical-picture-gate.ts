import type { ImageCandidate } from "@/lib/medical-image-candidates";
import { isMedicalPicture, isTeachingPicture } from "@/lib/medical-domain";
import { hasForeignLabels } from "@/lib/wikimedia-commons";

/**
 * THE GATE every picture of the Copilots goes through, whatever asked for it
 * — a figure the reply wrote (lib/medical-image-engine.ts) or the subject's
 * own pictures (lib/medical-topic-images.ts): medicine and nothing else,
 * something to learn from, readable by this student. Better no picture than
 * one off the subject in front of a medical student (2026-12-23).
 */

/** Not teaching pictures: the encyclopedia's furniture (icons, logos, banners), maps, flags, portraits, signatures, stamps. */
export const NOT_ILLUSTRATION =
  /(?:\blogo|\bicon|\bsymbol|star[ _]of[ _]life|caduce|hygie|asclepi|aesculap|\bambox|blue[ _]pencil|info[ _]simple|confusion[ _]colou?r|question[ _]book|edit-clear|crystal[ _]clear|nuvola|oojs|padlock|\block-|wiki(?:data|versity|books|quote|source|news|media|tionary|voyage|species|pedia)|disambig|\bportal|flag[ _]of|coat[ _]of[ _]arms|signature|\bstub\b|red[ _]pencil|gnome-|emblem|pictogram|\bmaps?\b|location[ _]map|blank[ _]map|\bportraits?\b|\bstamps?\b|\bbanknotes?\b|\bcoins?\b|\bdeaths? (?:from|per)\b|\bdaly\b|world[ _]map|\bstatues?\b|\bgraves?\b)/i;
const NOT_ILLUSTRATION_CATEGORY =
  /\b(?:portraits?|people of|\d{3,4} (?:births|deaths)|signatures?|maps? of|flags? of|coats? of arms|postage stamps|logos?|icons?|statues?|graves?|busts? of|caricatures?|cartoons?|satire|satirical|comic art|wiki loves|out of scope|marriage|weddings?|library of congress|child labou?r|informational signs?|signage|performing electrocardiograms?|ambulances?|emergency telephone numbers?|emergency vehicles?|(?:neuro)?(?:scientists?|physicians?|surgeons?|doctors?|nurses?|researchers?) (?:from|of|in|by))\b/i;

/** Letters neither French nor English titles use (« Pažeistos kepenys », « Riñón »): a name the student cannot read, and labels in the same language. */
const FOREIGN_LETTERS = /[ąćčďđęėěğįıłľĺńňřŕśšşșťțůűųūžźżøåðþñãõáíóúăőýİ]/i;
/** « Japanese version of… », « Hemoglobin fiber Turkish »: labelled in that language — not « Japanese encephalitis », « German measles ». */
const LANGUAGES =
  "japanese|turkish|spanish|german|polish|portuguese|italian|russian|chinese|korean|dutch|greek|hungarian|czech|slovak|sloven(?:e|ian)|swedish|norwegian|danish|finnish|romanian|catalan|basque|galician|hebrew|hindi|bengali|tamil|persian|farsi|vietnamese|thai|indonesian|malay|bulgarian|croatian|serbian|bosnian|pashto|urdu|kurdish|swahili|afrikaans|ukrainian|macedonian|estonian|latvian|lithuanian|esperanto";
const TRANSLATED = new RegExp(`\\b(?:${LANGUAGES})\\s+(?:ver\\w+|translat\\w+|labels?|labell?ed|language|text)\\b|\\b(?:translated (?:in)?to|labels? in|labell?ed in|text in|version in)\\s+(?:${LANGUAGES})\\b`, "i");
/** Anywhere in its title (« Anatomy Heart Portuguese ») — but not in a disease's name. */
const IN_ANOTHER_LANGUAGE = new RegExp(`(?:^|[\\s_(-])(?:${LANGUAGES})(?=\\)?(?:[\\s_).,-]|$))(?![\\s_-]+(?:encephalitis|measles|(?:liver )?flukes?|flu|influenza|spotted|patients?|wom[ae]n|m[ae]n|boy|girl|child))`, "i");

/** The language of its labels, as Commons files it: « Hungarian-language SVG diagrams », « Medical diagrams in Polish », « Images … with labels in Spanish ». */
const LABELS_IN = new RegExp(`^(?:SVG )?(\\p{L}+)-language\\b|\\bin (${LANGUAGES}|english|french|arabic)$`, "iu");

/** None of its languages is one this student reads (French, English, and Arabic for who writes in Arabic). */
function labelledInAnother(categories: readonly string[], language: "fr" | "en" | "ar"): boolean {
  const languages = categories.flatMap((category) => {
    const match = category.trim().match(LABELS_IN);
    return match ? [(match[1] ?? match[2]).toLowerCase()] : [];
  });
  return languages.length > 0 && !languages.some((name) => name === "english" || name === "french" || (language === "ar" && name === "arabic"));
}

/** « Will you marry me warts and all? », « My broken arm »: somebody's own story. */
const PERSONAL = /(?<![\p{L}\d])(?:you|your|my|me|mine)(?![\p{L}\d])/iu;
/**
 * Another century's books and a museum's shelves, scanned to Commons under
 * their shelf mark: « Tonsil guillotine, steel and ivory. Wellcome L0036295 »
 * (see lib/wellcome-collection.ts), « PSM V17 D759 Feet deformed by improperly
 * shaped shoes », « The salicylic treatment of gout… (IA b28146876) »,
 * « Voyage in Space page074 ».
 */
const OLD_SCAN =
  /\bWellcome [LMV]\d{7}|\b(?:Gould Pyle|Fox Plate|Tafel [IVXL\d]+|Plate [IVXL]+[a-z]?|PSM V\d+|EB1911|DPLA|BHL\d+|btv1b\w+|objectnr|Tome \d+|p\d+cut)\b|\bpage ?\d+|\(IA [\w.-]+\)|\b[a-z]{6,}0\d[a-z]{4,8}\b/i;
/** One paper's own files, not its figures as a course would show them: « …-pone.0006612.s004 ». */
const ONE_PAPER = /\bp(?:one|bio|gen|med|pat|ntd|cbi)\.\d{7}\b/i;
/** A category that dates its book, or what it shows, before 1900: « Of Monsters and Prodigies (1649) », « 1870 in Philadelphia ». */
const ANOTHER_CENTURY = /(?:^|\(|, )1[5-8]\d\d(?:\)|$| in\b)|\b1[5-8]\d\d (?:book|illustrations?)\b|^(?:scans from the internet archive|historical photographs)/i;
/** Somebody's body, not a sign on it. */
const UNDRESSED = /\b(?:nud(?:e|es|ity)|naked|topless|cleavage|underwear|lingerie|brassieres?|erotic\w*|fetish\w*|(?:fe)?male model|barefoot|hairy feet|(?:wo)?m[ae]n'?s feet|color palettes?)\b/i;

/** A teaching picture, a medical one, that this student can read. */
export function mayTeach({ image, text }: ImageCandidate, language: "fr" | "en" | "ar"): boolean {
  if (NOT_ILLUSTRATION.test(`${image.title} ${text.primary}`) || NOT_ILLUSTRATION_CATEGORY.test(text.full) || PERSONAL.test(image.title) || OLD_SCAN.test(text.primary) || ONE_PAPER.test(image.title)) return false;
  if (UNDRESSED.test(image.title) || (text.categories ?? []).some((category) => ANOTHER_CENTURY.test(category.trim()) || UNDRESSED.test(category))) return false;
  if (FOREIGN_LETTERS.test(image.title) || IN_ANOTHER_LANGUAGE.test(image.title) || TRANSLATED.test(`${text.primary} . ${text.description ?? ""}`)) return false;
  if (hasForeignLabels(image.title) && !(language !== "en" && new RegExp(`[\\s_(.-]${language}\\)?$`, "i").test(image.title))) return false;
  if (labelledInAnother(text.categories ?? [], language)) return false;
  const said = { title: text.primary, description: text.description, categories: text.categories };
  return isMedicalPicture(said) && isTeachingPicture(said);
}
