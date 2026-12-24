import { pictureSeries, type VerifiedMedicalImage } from "@/lib/medical-images";
import { fetchSourceJson, type ImageCandidate } from "@/lib/medical-image-candidates";
import { contradicts, foldedWords, isClinicalFigure, isOrgan, isQualifier, keyWords, namesMoreThanModality, otherLetter, relevance, sameLetters, sameWord, searchWords } from "@/lib/medical-image-relevance";
import { foldField, isFigure, isMedicalArticle, isUninvited, namesMedicine } from "@/lib/medical-domain";
import { NOT_ILLUSTRATION, mayTeach } from "@/lib/medical-picture-gate";
import { searchOpenI } from "@/lib/open-i";
import { searchWellcome } from "@/lib/wellcome-collection";
import { listCommonsCategory, lookupCommonsFiles, searchCommons } from "@/lib/wikimedia-commons";

/**
 * A reply's TOPIC pictures (product orders 2026-12-16: every medical
 * explanation of both Copilots comes with verified pictures from many
 * sources, without the student asking; 2026-12-23: every one of them on the
 * exact medical subject, or none) — the block of pictures of the reply
 * (components/assistant/ReplyImages.tsx). From the reply's subjects, best
 * first (lib/reply-image-topic.ts), two sets asked side by side:
 *
 * "main" — answered in a second or two:
 *  1. The Wikipedia article on the first subject that names one, in the
 *     reply's language, and its English twin: their illustrations (lead image
 *     first). The article itself must be a medical one (its categories, and
 *     the editors' groups in charge of the English one) and named by the
 *     subject; when the reply's language has none on it, the English one is
 *     looked for. Only files that live on Wikimedia Commons (free licenses) are
 *     kept — never an article's local "fair use" upload — and never an icon,
 *     a logo, a map, a flag or a portrait.
 *  2. The Commons category that article links to, sorted by hand by Commons'
 *     editors — or, when it links to none, Commons searched in English (the
 *     CDC's and the NIH's public domain plates, Servier Medical Art, Blausen,
 *     OpenStax… live there).
 *  3. Wellcome Collection.
 * "pmc" — PubMed Central Open Access figures through the NIH's Open-i, which
 * takes several seconds: asked beside "main", shown when it comes. Clinical
 * pictures only (a trace, a radiograph, a slide…), never a study's charts.
 *
 * NEVER A BARE WORD. A subject that does not say medicine by itself (« onde
 * P », « les dérivations », « choc ») is only looked for beside the
 * conversation's own subject (« ECG »): « onde P » alone is also a seismic
 * wave, and "wave" the sea's. Without one, nothing is looked for.
 *
 * THE GATE. Every picture of every source must then speak of medicine in its
 * title, its description or its categories, and of no other field, and teach
 * something — not show the people, the machines or the statistics around the
 * subject (lib/medical-picture-gate.ts). It must also NAME the subject: a
 * repository's in its own words (lib/medical-image-relevance.ts), an
 * article's anywhere in what is said of it — its lead image too (an article's
 * is sometimes its portal's: a DNA helix for the Krebs cycle).
 *
 * `round`: a student who asks for more on the same subject (« plus de
 * détail », « plus d'images ») gets the next pictures, never the same ones.
 *
 * Every source answers on its own: one failing (Wikimedia's anonymous rate
 * limit above all, lib/medical-image-candidates.ts) only leaves its pictures
 * out. Copyrighted atlases (Radiopaedia, Kenhub, TeachMeAnatomy, MSD
 * Manuals…) are never embedded. Costs nothing: public APIs, no AI. Seven
 * Wikimedia requests per topic at most, five as a rule. Answers are kept in memory (whole
 * ones 12 h, "none" 1 h, partial ones 2 min), one lookup per topic at a time.
 */

export type TopicLanguage = "fr" | "en" | "ar";
export type TopicImageSet = "main" | "pmc";
/** Enough to understand a subject; past that, a wall. */
export const MAX_TOPIC_IMAGES = 10;
export const MAX_TOPIC_ROUND = 5;

const WIKIPEDIA_TIMEOUT_MS = 6_000;
const OPEN_I_TIMEOUT_MS = 9_000;
/** Articles read to find the one on the subject, files read from it and its twin (lead image first), pictures kept from them per round. */
const ARTICLES_READ = 5;
const ARTICLE_FILES = 50;
const ARTICLE_IMAGES = 8;
const COMMONS_RESULTS = 20;
const CATEGORY_FILES = 50;
const COMMONS_IMAGES = 6;
const WELLCOME_IMAGES = 3;
const PMC_IMAGES = 4;
/** Fewer than this from an article and its category: the repository is searched too — and what is around the subject may complete them. */
const ENOUGH = 5;
const FOUND_TTL_MS = 12 * 60 * 60 * 1000;
const NONE_TTL_MS = 60 * 60 * 1000;
const PARTIAL_TTL_MS = 2 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

const PICTURE_FILE = /\.(?:svg|png|jpe?g|gif|webp|tiff?)$/i;
/** An abbreviation (« HTA », « BPCO », « AVC »): the encyclopedia's top hit is its redirect's target, whose title shares no word with it. */
const ACRONYM = /^[A-Z0-9ÀÂÄÇÉÈÊËÎÏÔÖÙÛÜ]{2,6}$/;

/** The abbreviations Algerian lecture notes write inside a subject (« AVC ischémique », « prise en charge de l'EP »), as the French encyclopedia titles them. */
const ABBREVIATIONS = new Map<string, string>([
  ["AVC", "accident vasculaire cérébral"], ["AIT", "accident ischémique transitoire"], ["IDM", "infarctus du myocarde"], ["HTA", "hypertension artérielle"],
  ["HTAP", "hypertension artérielle pulmonaire"], ["BPCO", "bronchopneumopathie chronique obstructive"], ["EP", "embolie pulmonaire"], ["TVP", "thrombose veineuse profonde"],
  ["SCA", "syndrome coronarien aigu"], ["SDRA", "syndrome de détresse respiratoire aiguë"], ["SEP", "sclérose en plaques"], ["RGO", "reflux gastro-œsophagien"],
  ["IRC", "insuffisance rénale chronique"], ["IRA", "insuffisance rénale aiguë"], ["BAV", "bloc atrioventriculaire"], ["BBG", "bloc de branche gauche"], ["BBD", "bloc de branche droit"],
  ["HTIC", "hypertension intracrânienne"], ["SOPK", "syndrome des ovaires polykystiques"], ["AOMI", "artériopathie oblitérante des membres inférieurs"], ["CHC", "carcinome hépatocellulaire"],
]);

/** A French subject with its abbreviations spelled out: « AVC ischémique » → « accident vasculaire cérébral ischémique ». And « anthrax » is a cluster of boils in French, the disease English calls so being « le charbon ». */
function spelledOut(subject: string): string {
  return subject
    .replace(/(?<![\p{L}\d])[A-Z]{2,5}(?![\p{L}\d])/gu, (word) => ABBREVIATIONS.get(word) ?? word)
    .replace(/^(\s*(?:l['’]|les |un |des )?anthrax)(\s*)$/i, "$1 staphylococcique$2");
}

/** French names of the body that English does not have, or reads as something else (« le bras » is no bra, « la rate » no rate), for a French subject only. */
const FRENCH_BODY = new Map<string, string>(
  Object.entries({
    aine: "groin", aisselle: "axilla", bras: "arm", cheveu: "hair", conjonctive: "conjunctiva", cou: "neck", dent: "tooth", dents: "teeth", dos: "back", fesse: "buttock",
    front: "forehead", joue: "cheek", larme: "tears", levre: "lip", luette: "uvula", lymphe: "lymph", main: "hand", mamelon: "nipple", menton: "chin", mollet: "calf",
    narine: "nostril", nombril: "navel", nuque: "nape", ombilic: "navel", os: "bone", paume: "palm", paupiere: "eyelid", poil: "hair", poitrine: "chest", pouce: "thumb", pupille: "pupil",
    rachis: "spine", rate: "spleen", salive: "saliva", sueur: "sweat", talon: "heel", tete: "head", vagin: "vagina", ventre: "abdomen", visage: "face",
  })
);

/** A French subject's words for the English-language repositories: « fracture du bras » → "fracture arm". */
function englishWords(subject: string, language: TopicLanguage): string {
  if (language !== "fr") return searchWords(subject);
  // « Côte » is a rib, « côté » a side.
  const said = subject.replace(/(?<!\p{L})côtes?(?!\p{L})/giu, "rib").replace(/\p{L}+/gu, (word) => {
    const plain = word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    return FRENCH_BODY.get(plain) ?? FRENCH_BODY.get(plain.replace(/[sx]$/, "")) ?? word;
  });
  return searchWords(said);
}

/** Words many medical subjects share: alone, they name none of them (« syndrome de Wellens » is not « syndrome coronarien aigu »). Folded, as foldedWords gives them. */
const COMMON_GROUND = new Set([
  "syndrome", "syndromes", "disease", "diseases", "maladie", "maladies", "disorder", "disorders", "trouble", "troubles", "failure", "infection", "infections", "infectieuse", "infectious",
  "cancer", "cancers", "tumor", "tumors", "acute", "chronic", "primary", "primaire", "secondary", "secondaire", "left", "right", "normal", "abnormal", "test", "tests", "exam", "examen", "examens", "examination",
  "sign", "signs", "signe", "signes", "symptom", "symptoms", "symptome", "symptomes", "pain", "douleur", "douleurs", "treatment", "treatments", "traitement", "traitements", "therapy", "therapie",
  "diagnosis", "diagnostic", "management", "definition", "mechanism", "mechanisms", "mecanismes", "physiopathologie", "pathophysiology", "physiology", "physiologique", "pathology", "pathologie", "pathologies",
  "etiologie", "etiology", "causes", "cause", "complications", "complication", "clinique", "clinical", "anatomie", "anatomy", "human", "humain", "humaine", "type", "types", "stade", "stage", "score",
  "classification", "system", "systeme", "bases", "base", "notions", "lecture", "interpretation", "analyse", "analysis", "medical", "medicale", "medecine", "medicine", "cell", "cells", "blood", "tissue", "general", "generale",
]);

/** Words that make it another picture, whatever the article is called: « brûlure du deuxième degré » and « bloc de branche gauche » are both read in a wider one. */
const WHICH_ONE = new Set(["first", "second", "third", "fourth", "left", "right"]);

/** Words of a subject its pictures need not repeat, folded: an angina's picture is a stable one's, unless it says otherwise. */
const UNREMARKABLE = new Set(["stable", "typical", "typique", "classic", "classical", "classique", "common", "commun", "commune", "simple", "isolated", "isole", "isolee", "essential", "essentielle", "idiopathic", "idiopathique"]);

interface WikipediaPage {
  title?: string;
  index?: number;
  description?: string;
  pageimage?: string;
  images?: { title?: string }[];
  langlinks?: { lang?: string; title?: string }[];
  categories?: { title?: string }[];
  iwlinks?: { prefix?: string; title?: string }[];
  /** The other names that lead to it (« Signe de Babinski » → « Réflexe cutané plantaire »). */
  redirects?: { title?: string }[];
  pageassessments?: Record<string, unknown>;
}

interface Article {
  title: string;
  language: TopicLanguage;
  files: string[];
  english: string | null;
  /** The Commons category the article links to. */
  category: string | null;
  /** The article is on the subject itself, not on the conversation's subject beside it. */
  onSubject: boolean;
  /** Words of the subject the article's names do not say (« AVC ischémique » read in « Accident vasculaire cérébral »): its pictures must say them themselves. */
  unsaid: readonly string[];
  /** The article is on a part of the body (« Tête fémorale »), not on an illness. */
  isBodyPart: boolean;
}

/** What is looked for: a subject, and the conversation's own subject beside it when the first does not say medicine by itself. */
interface Aim {
  subject: string;
  beside: string | null;
}

function aimsOf(subjects: readonly string[], context: string | null): Aim[] {
  return subjects.flatMap((subject): Aim[] => {
    if (namesMedicine(subject)) return [{ subject, beside: null }];
    // An abbreviation is looked for as it is: only a medical article is ever read.
    if (ACRONYM.test(subject.trim())) return [{ subject, beside: context }];
    return context ? [{ subject, beside: context }] : [];
  });
}

function wikipediaUrl(language: TopicLanguage, params: Record<string, string>): URL {
  const url = new URL(`https://${language}.wikipedia.org/w/api.php`);
  for (const [key, value] of Object.entries({ format: "json", formatversion: "2", ...params })) url.searchParams.set(key, value);
  return url;
}

/** What each article is asked for beside its files: how to tell a medical one (lib/medical-domain.ts). The editors' groups exist in English only. */
function articleProps(language: TopicLanguage, more = ""): Record<string, string> {
  return {
    prop: `images|pageimages|categories|description|iwlinks${language === "en" ? "|pageassessments" : ""}${more}`,
    imlimit: "max",
    iwprefix: "commons",
    iwlimit: "max",
    piprop: "name",
    cllimit: "max",
    clshow: "!hidden",
    ...(language === "en" ? { palimit: "max" } : {}),
  };
}

function isMedical(page: WikipediaPage): boolean {
  return isMedicalArticle({
    title: page.title ?? "",
    description: page.description ?? "",
    categories: (page.categories ?? []).map((category) => category?.title ?? "").filter(Boolean),
    projects: Object.keys(page.pageassessments ?? {}),
  });
}

/** Filed, or described, as a part of the body (« Squelette du membre inférieur », "Upper limb anatomy", « organe composé de plusieurs couches de tissus »), and as no illness of it. */
function isBodyPart(page: WikipediaPage): boolean {
  const filed = (page.categories ?? []).map((category) => foldField(category?.title ?? ""));
  const isPart =
    "Anatomy" in (page.pageassessments ?? {}) ||
    filed.some((category) => /\b(?:anatom\w*|squelette|visceres?|organes?|organs?|muscles? (?:de|du|des|of)|bones? of|joints?|articulations?|glandes?|glands?|fascia|(?:upper|lower) limb|membre (?:superieur|inferieur)|human (?:body|head))\b/.test(category)) ||
    /^ (?:organe?|partie|part|region|articulation|joint|glande?|muscle|os|bone|tissue?|artere|artery|veine|vein|nerf|nerve|structure (?:anatomique|calcaire|osseuse)|anatomical structure|body part)\b/.test(foldField(page.description ?? ""));
  return isPart && ![page.title ?? "", ...filed].some((said) => namesIllness(said) || /\b(?:maladies?|troubles?|urgences?|symptomes?)\b/.test(foldField(said)));
}

/** The Commons category an article links to (« Category:Electrocardiography »), or null. */
function commonsCategory(page: WikipediaPage): string | null {
  for (const link of page.iwlinks ?? []) {
    const title = typeof link?.title === "string" ? link.title.replace(/[?#].*$/, "").replace(/_/g, " ").trim() : "";
    const name = title.match(/^(?:category|cat[ée]gorie)\s*:\s*(.+)$/i)?.[1];
    if (name && !/[|[\]{}<>]/.test(name)) return `Category:${name}`;
  }
  return null;
}

/** Words of a title or subject, for comparing: folded (accents, synonyms, French→English) for Latin scripts; as written for Arabic. */
function comparable(text: string, language: TopicLanguage): string[] {
  if (language === "ar" && /[\u0600-\u06FF]/.test(text)) return Array.from(new Set(text.split(/[\s،:()«»"'.\-–—]+/).map((word) => word.replace(/^(?:ال|لل)/, "")).filter((word) => word.length >= 3)));
  const own = keyWords(text);
  return own.length > 0 ? own : Array.from(new Set(foldedWords(text)));
}

/** What a subject is first of all — « méningite » bactérienne, bacterial "meningitis" —, among its telling words. */
function headOf(words: readonly string[], language: TopicLanguage): string {
  return language === "en" ? words[words.length - 1] : words[0];
}

/** The words that tell this subject from another — all of them when every one is common ground (« maladie infectieuse »). */
function telling(text: string, language: TopicLanguage): string[] {
  const all = comparable(text, language);
  const own = all.filter((word) => !COMMON_GROUND.has(word));
  return own.length > 0 ? own : all;
}

/** Two forms of one word (lib/medical-image-relevance.ts); an Arabic one keeps its beginning. */
function sameStem(a: string, b: string): boolean {
  const shorter = Math.min(a.length, b.length);
  return sameWord(a, b) || (/[\u0600-\u06FF]/.test(a) && shorter >= 6 && a.slice(0, shorter - 2) === b.slice(0, shorter - 2));
}

/** Every name an article is filed under, its title first: most signs, triangles and syndromes are looked up under a doctor's name, and titled otherwise. */
function namesOf(page: WikipediaPage): string[] {
  return [page.title, ...(page.redirects ?? []).map((link) => link?.title)].filter((name): name is string => typeof name === "string" && name !== "");
}

const said = (word: string, title: readonly string[]): boolean => title.some((other) => sameStem(word, other));

/** How much of `wanted` a title says, 0 to 1. */
function share(wanted: readonly string[], title: readonly string[]): number {
  return wanted.length === 0 ? 0 : wanted.filter((word) => said(word, title)).length / wanted.length;
}

/** An article's picture files (« Fichier:Cœur.png » → « Cœur.png »), its lead image first. */
function pictureFiles(page: WikipediaPage): string[] {
  const names = (page.images ?? [])
    .map((image) => {
      const title = typeof image?.title === "string" ? image.title : "";
      return title.slice(title.indexOf(":") + 1).trim();
    })
    .filter((name) => PICTURE_FILE.test(name) && !NOT_ILLUSTRATION.test(name));
  const lead = typeof page.pageimage === "string" ? page.pageimage.replace(/_/g, " ").trim() : "";
  return lead && PICTURE_FILE.test(lead) && !NOT_ILLUSTRATION.test(lead) ? [lead, ...names.filter((name) => name !== lead)] : names;
}

/**
 * The medical article the encyclopedia's own search gives for an aim, its
 * picture files and its English twin's title — in ONE request. A search
 * always answers something: only a medical article counts, and only one whose
 * title, or another of its names, says at least half of what the subject is
 * about — or, beside a subject that needs it, half of the conversation's own
 * (« onde P » reads the article on the electrocardiogram) — or an
 * abbreviation's top hit.
 */
async function findArticle(aim: Aim, language: TopicLanguage): Promise<Article | null> {
  const acronym = ACRONYM.test(aim.subject.trim());
  // « Histologie du foie » is read in the article on the liver — asked as it is, the search brings hepatitis and cirrhosis first. What must be shown of it is asked of its pictures (VIEWS).
  const thing = thingOf(aim.subject);
  const data = (await fetchSourceJson(
    "wikimedia",
    wikipediaUrl(language, {
      action: "query",
      generator: "search",
      gsrsearch: aim.beside && !acronym ? `${thing} ${aim.beside}` : thing,
      gsrlimit: String(ARTICLES_READ),
      gsrnamespace: "0",
      redirects: "1",
      ...articleProps(language, "|langlinks|redirects"),
      lllang: "en",
      lllimit: "max",
      rdprop: "title",
      rdnamespace: "0",
      rdlimit: "max",
    }),
    WIKIPEDIA_TIMEOUT_MS
  )) as { query?: { pages?: WikipediaPage[] } };
  const pages = (data?.query?.pages ?? []).slice().sort((a, b) => (a?.index ?? 99) - (b?.index ?? 99));
  const subject = telling(thing, language);
  // A healthy organ's article, never one of its illnesses'.
  const healthy = asksHealthy(aim.subject, thing);
  const beside = aim.beside ? telling(aim.beside, language) : [];
  const asked = comparable(`${aim.subject} ${aim.beside ?? ""}`, language);
  let best: { page: WikipediaPage; score: number; onSubject: boolean; unsaid: string[] } | null = null;
  pages.forEach((page, rank) => {
    const title = typeof page?.title === "string" ? page.title : "";
    if (!title || !isMedical(page) || (healthy && namesIllness(title))) return;
    const titled = comparable(title, language);
    // The article on what the subject is part of: « Onde T » and "ECG lead" are only sections of the one on the electrocardiogram.
    const wider = share(beside, titled) >= 0.5 && share(subject, titled) <= 0.5;
    namesOf(page).forEach((name, order) => {
      const named = comparable(name, language);
      const own = share(subject, named);
      const near = order === 0 ? share(beside, named) : 0;
      // Of two names that say as much of the subject, the one that adds the least to it; then the search's own order, and a title before another name.
      const plain = 0.2 * share(telling(name, language), asked) - 0.02 * rank - (order === 0 ? 0 : 0.01);
      // Half a subject is enough only when that half is what it is about: « AVC ischémique » is not « Ischémie ».
      const says = own > 0.5 || (own === 0.5 && named.some((word) => sameStem(headOf(subject, language), word)));
      const topHit = acronym && rank === 0 && order === 0;
      // « Dérivations », beside the ECG, is not "Lewis lead": a name that adds a word of its own is one kind of it.
      const oneKind = aim.beside !== null && telling(name, language).some((word) => !said(word, asked) && !isOrgan(word) && !isQualifier(word));
      const onSubject = (says && !wider && !oneKind && sameLetters(aim.subject, name)) || topHit;
      const score = onSubject ? 1 + (topHit ? 1 : own) + plain : near >= 0.5 ? near + plain : 0;
      if (score > 0 && (!best || score > best.score)) best = { page, score, onSubject, unsaid: onSubject && !topHit ? subject.filter((word) => !said(word, WHICH_ONE.has(word) ? titled : named) && !UNREMARKABLE.has(word)) : [] };
    });
  });
  const found = best as { page: WikipediaPage; onSubject: boolean; unsaid: string[] } | null;
  if (!found) return null;
  const title = found.page.title ?? "";
  const twin = found.page.langlinks?.find((link) => link?.lang === "en")?.title;
  return {
    title,
    language,
    files: pictureFiles(found.page),
    english: language === "en" ? title : typeof twin === "string" && twin ? twin : null,
    category: commonsCategory(found.page),
    onSubject: found.onSubject,
    unsaid: found.unsaid,
    isBodyPart: isBodyPart(found.page),
  };
}

interface Twin {
  files: string[];
  category: string | null;
}

/** The English article's picture files (it is often the better illustrated one) and its Commons category — null when its editors do not count it as a medical one. One request. */
async function englishTwin(title: string): Promise<Twin | null> {
  const data = (await fetchSourceJson(
    "wikimedia",
    wikipediaUrl("en", { action: "query", titles: title, redirects: "1", ...articleProps("en") }),
    WIKIPEDIA_TIMEOUT_MS
  )) as { query?: { pages?: WikipediaPage[] } };
  const page = data?.query?.pages?.[0];
  if (!page) return { files: [], category: null };
  return isMedical(page) ? { files: pictureFiles(page), category: commonsCategory(page) } : null;
}

/** A drawing explains and a trace, a section or a sign teaches: they come before a photograph that says no more than its subject. */
function teachingWeight({ image, text }: ImageCandidate): number {
  return (/\.svg/i.test(image.src) ? 0.1 : 0) + (isFigure({ title: text.primary, description: text.description, categories: text.categories }) ? 0.5 : 0);
}

/** « Anatomie du cœur », « histologie du foie »: what the pictures must show of it (read folded), and the word that asks for it. */
const VIEWS: readonly { asks: RegExp; shows: RegExp; word: string }[] = [
  { asks: /\b(?:histolog|microscop)/, shows: /\b(?:histolog|histopath|micrograph|microscop|stain|h e\b|(?:high|low|intermed\w*) mag)/, word: "histology" },
  { asks: /\b(?:embryolog|embryogen|organogen)/, shows: /\b(?:embryo|fetal|foetal|fetus|develop|gastrul|neurul|\d ?(?:st|nd|rd|th)? weeks?\b)/, word: "embryology" },
  { asks: /\b(?:vascularisation|vascularization|irrigation|blood supply)/, shows: /\b(?:arter|vein|venous|vascul|blood supply|angiogra)/, word: "arteries" },
  { asks: /\binnervation/, shows: /\b(?:nerv|innerv|plexus|dermatome)/, word: "nerves" },
  { asks: /\b(?:anatom|morpholog)/, shows: /\b(?:anatom|diagram|schem|label|structur|gray ?\d|interior|cross section|illustrat|blausen|openstax|cadaver|specimen)/, word: "anatomy" },
];

type View = (typeof VIEWS)[number] | null;
const viewOf = (subject: string): View => VIEWS.find((view) => view.asks.test(foldField(subject))) ?? null;
/** « Histologie du foie », « vascularisation de l'estomac » → « foie », « estomac »: what the view is of. */
function thingOf(subject: string): string {
  const thing = subject.replace(/^(?:l['’]|la |le |les )?(?:histologie|histology|microscopie|embryologie|embryology|embryog[eé]n[eè]se|organog[eé]n[eè]se|vascularisation|vascularization|irrigation|blood supply|innervation|anatomie|anatomy|morphologie|morphology)\s+(?:(?:du|des|de la|de|of the|of)\s+|d['’]|de l['’])(?:l['’])?/i, "");
  return thing.length >= 3 ? thing : subject;
}
const shows = (view: View, { text }: ImageCandidate): boolean => view === null || view.shows.test(foldField(`${text.primary} . ${text.full}`));

/** An illness or an injury, in a picture's own name (folded) — not the healthy words that end like one (anastomosis, mitosis, stroma). */
const ILLNESS =
  /\b(?:(?!(?:anastom|mit|mei|apopt|(?:phag|end|ex|pin|trans)ocyt|osm|aponeur|gomph|synost|kyph|lord|diagn|progn|symbi|metamorph)osis\b)\w{3,}osis|(?!(?:stroma|soma|chroma)s?\b)\w{3,}omas?|(?!dendritic)\w{4,}itic|\w{3,}(?:itis|iasis|opathy|plegia|ectasis|algia|a?emia)|lepr(?:osy|omatous)|malaria\w*|tubercul(?:osis|ous)|cancers?|carcinom\w*|metasta\w*|tumou?rs?|neoplas\w*|infarct\w*|diseases?|disorders?|injur\w*|fractur\w*|ruptur\w*|(?:ligament|tendon|menisc\w+|cuff|muscle|labral) tears?|torn|dislocat\w*|sprain\w*|abscess\w*|ha?emorrhag\w*|failure|lesions?|syndromes?|herniat\w*|hernias?|stenos\w*|dysplas\w*|atroph\w*|hypertroph\w*|abnormal\w*|(?:heart|branch|av|atrioventricular) block|flutter|fibrillation|tachycardia|bradycardia|st (?:segment )?(?:elevation|depression)|arrhythmi\w*|extrasystol\w*|ischa?emi\w*|patholog\w*|edema|oedema|emphysema\w*|ulcers?|polyps?|(?:pseudo)?cysts?|nodules?|anomal\w*|calcif\w*|stones?|calcul(?:us|i)|stents?|thromb(?:us|i|otic)|embol(?:ism|us|i)|aneurysm\w*|perforat\w*|infect\w*|deformit\w*|prolapse\w*|mass(?:es)?|pains?|enlarged|swelling|swollen|narrowing|obstruct\w*|compress(?:ed|ion)|surgery|replacement|prosthe\w*|implants?|arthroplast\w*|transplant\w*|\w+dactyl(?:y|ie)|malformations?|congenital|drops?|plasters?|platre|casts?|burns?|bites?|wounds?|bleed(?:s|ing)?|rash(?:es)?|warts?)\b/;

/** In a title of either language: « cirrhose » is folded to "cirrhosis" first. */
const namesIllness = (title: string): boolean => ILLNESS.test(foldField(title)) || ILLNESS.test(foldedWords(title).join(" "));

/** A healthy structure is asked for (« anatomie du genou », « histologie du foie », « ECG normal »): an illness of it is something else. */
const asksHealthy = (subject: string, wanted: string): boolean => (viewOf(subject) !== null || /\bnormal/.test(foldField(subject))) && !namesIllness(wanted);

/** What a source gave. */
interface Fit {
  /** Pictures of the subject itself. */
  exact: VerifiedMedicalImage[];
  /** Pictures of what it is part of (the ECG, for « onde P »), or of an illness that comes with it: shown only when the first are too few. */
  near: VerifiedMedicalImage[];
}

/** What no picture of a subject may be: its illness when it is asked healthy, its contrary, or the product sold beside it (a vaccine's vial belongs to the vaccine, not to the disease it prevents). */
function isBeside({ text }: ImageCandidate, subject: string, wanted: string): boolean {
  if (/vaccin/i.test(text.primary) && !/vaccin/i.test(wanted)) return true;
  // « The Canadian C-spine rule for those with a normal Glasgow coma scale »: about something else, for who has it.
  const meant = text.primary.match(/^(.*?)\bfor (?:those|patients?|people|persons?|children|adults|wom[ae]n|m[ae]n)\b.{0,40}?\bwith\b/i);
  if (meant && !/treat|manag|therap|surg|algorithm|approach|diagnos|protocol/i.test(meant[1]) && relevance(wanted, { primary: meant[1], full: meant[1] }) === null) return true;
  return contradicts(`${subject} ${wanted}`, text.primary) || isUninvited(`${subject} ${wanted}`, { title: text.primary, categories: text.categories }) || (asksHealthy(subject, wanted) && namesIllness(text.primary));
}

/**
 * A figure of a part of the body — drawn, dissected, sliced, imaged —: all that
 * is shown of a part asked about by its name alone. « L'oreille » had brought
 * somebody's pierced ear, a man who moves his, and the letter that means "ear"
 * in another script. A laboratory's figure (« Spinal cord progenitors grown in
 * culture ») is not the part either.
 */
const isPlate = ({ text }: ImageCandidate): boolean =>
  !FROM_A_LABORATORY.test(foldField(text.primary)) &&
  (isFigure({ title: text.primary, description: text.description, categories: text.categories }) || /\bnormal\b/.test(foldField(`${text.primary} . ${text.description ?? ""}`)));
const FROM_A_LABORATORY = /\b(?:immunofluoresc\w*|confocal|progenitors?|stem cells?|cultures?|cultured|expression|signall?ing)\b/;

/** Each part of a list, the best first. */
function ranked(scored: readonly { candidate: ImageCandidate; score: number; exact: boolean }[]): Fit {
  const part = (exact: boolean) =>
    scored
      .filter((entry) => entry.exact === exact)
      .sort((a, b) => b.score - a.score || a.candidate.rank - b.candidate.rank)
      .map((entry) => entry.candidate.image);
  return { exact: part(true), near: part(false) };
}

/**
 * A repository's pictures that fit what was looked for, the best fitting
 * first. `around`: the conversation's own subject, when the search was for
 * something of it. `sorted`: a whole Commons category — every file carries
 * the category's name, so only the title and the description count.
 */
function fitting(
  candidates: readonly ImageCandidate[],
  subject: string,
  wanted: string,
  { around = null, sorted = false, view = null, healthyFirst = false }: { around?: string | null; sorted?: boolean; view?: View; healthyFirst?: boolean } = {}
): Fit {
  const scored: { candidate: ImageCandidate; score: number; exact: boolean }[] = [];
  for (const candidate of candidates) {
    if (!mayTeach(candidate, "en") || isBeside(candidate, subject, wanted) || !shows(view, candidate) || (healthyFirst && !isPlate(candidate))) continue;
    const text = sorted ? { primary: candidate.text.primary, full: candidate.text.description ?? "" } : candidate.text;
    const exact = relevance(wanted, text);
    const near = exact === null && around && !otherLetter(subject, text.primary) ? relevance(around, text) : null;
    if (exact !== null) scored.push({ candidate, score: exact + teachingWeight(candidate), exact: !(healthyFirst && namesIllness(text.primary)) });
    else if (near !== null) scored.push({ candidate, score: near / 2 + teachingWeight(candidate), exact: false });
  }
  return ranked(scored);
}

/** Words that say how an organ is studied, not what it has. */
const STUDY = new Set(["physiology", "physiologie", "physiopathologie", "pathophysiology", "pathology", "pathologie", "system", "systeme", "function", "fonction", "structure", "examen", "examination", "exam", "bases", "notions", "role", "study", "etude", "general", "generale"]);

/** A name of the subject, as its pictures must say it. */
interface Name {
  /** Its telling words: half of them must be said. */
  words: readonly string[];
  /** What it says beyond the organ (« insuffisance » rénale aiguë): one of these must be said too — a kidney's picture is not a failing kidney's. */
  matter: readonly string[];
}

function nameOf(text: string, language: TopicLanguage): Name {
  const words = telling(text, language);
  return { words, matter: words.some(isOrgan) ? comparable(text, language).filter((word) => !isOrgan(word) && !isQualifier(word) && !STUDY.has(word)) : [] };
}

/** What an article's pictures must name: the subject as the student says it, or the article's title, in either language. */
interface Named {
  /** As the student says it. */
  subject: string;
  names: readonly Name[];
  /** The names of what it is part of, when the article is on that (« onde P », read in the article on the electrocardiogram). */
  wider: readonly Name[];
  /** All of these too: what the article's own name does not say. */
  unsaid: readonly string[];
  /** What must be shown of it (« histologie du foie »). */
  view: View;
  /** A part of the body asked about by its name alone (« la rate », « tête du fémur ») is shown in figures (isPlate) and healthy first: its illnesses only make up the number. */
  healthyFirst: boolean;
}

const saysOne = (names: readonly Name[], words: readonly string[]): boolean => names.some((name) => share(name.words, words) >= 0.5 && (name.matter.length === 0 || name.matter.some((word) => said(word, words))));

/** Whether a text names the subject itself. */
const saysIt = (named: Named, text: string): boolean => {
  const words = comparable(text, "en");
  return saysOne(named.names, words) && named.unsaid.every((word) => said(word, words)) && sameLetters(named.subject, text);
};

/** What a description says before it names an illness: « Endoscopic image of Crohn's » (colitis). */
function beforeIllness(description: string): string {
  const text = foldField(description);
  const at = text.search(ILLNESS);
  return at < 0 ? text : text.slice(0, at);
}

/** An article's pictures that NAME the subject, anywhere in what is said of them, the clearest first (they come in alphabetical order, the lead image ahead). */
function illustrating(candidates: readonly ImageCandidate[], named: Named, wanted: string, language: TopicLanguage): Fit {
  const subject = telling(wanted, "en");
  const scored = candidates.flatMap((candidate) => {
    const { primary, full, description } = candidate.text;
    if (!mayTeach(candidate, language) || isBeside(candidate, named.subject, wanted) || !shows(named.view, candidate) || (named.healthyFirst && !isPlate(candidate))) return [];
    const says = saysIt(named, `${primary} . ${full}`);
    if (!says && (otherLetter(named.subject, primary) || !saysOne(named.wider, comparable(`${primary} . ${full}`, "en")))) return [];
    return {
      candidate,
      // Named after another illness (« Hepatocellular carcinoma », in a cirrhotic liver): beside the subject, not the subject — unless its description starts with it (« CD colitis »).
      exact: says && (!namesIllness(primary) || (!named.healthyFirst && [primary, beforeIllness(description ?? "")].some((text) => saysIt({ ...named, unsaid: [] }, text)))),
      score:
        (candidate.rank === 0 ? 1.5 : 0) +
        3 * teachingWeight(candidate) +
        (relevance(wanted, candidate.text) !== null ? 1 : 0) +
        2 * share(subject, comparable(candidate.text.primary, "en")) +
        share(subject, comparable(candidate.text.description ?? "", "en")) +
        (language !== "en" && new RegExp(`[\\s_(.-]${language}\\)?$`, "i").test(candidate.image.title) ? 0.5 : 0),
    };
  });
  return ranked(scored);
}

/**
 * The pictures in showing order: the article's first two (its lead image, its
 * infobox), then one from each source in turn — the first screen already
 * shows several sources — each picture and each series once, none that `seen`
 * holds already.
 */
function assemble(lists: readonly (readonly VerifiedMedicalImage[])[], seen = new Set<string>(), most = MAX_TOPIC_IMAGES): VerifiedMedicalImage[] {
  const out: VerifiedMedicalImage[] = [];
  const take = (image: VerifiedMedicalImage | undefined) => {
    if (!image || out.length >= most) return;
    const series = pictureSeries(image);
    if (seen.has(image.src) || (series && seen.has(series))) return;
    seen.add(image.src);
    if (series) seen.add(series);
    out.push(image);
  };
  (lists[0] ?? []).slice(0, 2).forEach(take);
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let index = 0; index < longest && out.length < most; index++) for (const list of lists) take(list[index]);
  return out;
}

type Lookup = { images: VerifiedMedicalImage[]; complete: boolean };
const NOTHING: Lookup = { images: [], complete: true };

/** « Cirrhosis (liver) » → « Cirrhosis »: what stands in brackets tells articles apart, not pictures — unless the title needs it to say medicine (« P wave (electrocardiography) »). */
function pictureWords(title: string): string {
  const bare = title.replace(/\s*\([^)]*\)/g, "").trim();
  return bare && namesMedicine(bare) ? bare : title;
}

/** What the repositories are asked for, folded to English: the exact subject, and what is around it (both checked, lib/medical-image-relevance.ts). */
function searchFor(aim: Aim, article: Article | null, language: TopicLanguage): { wanted: string; around: string | null } {
  const english = article?.english ? pictureWords(article.english) : null;
  const beside = aim.beside ? englishWords(aim.beside, language) : null;
  // The article may be on something wider (« AVC ischémique » → "Stroke"): what its name leaves out is asked for too.
  if (english && article?.onSubject) return { wanted: searchWords(`${article.unsaid.join(" ")} ${english}`), around: beside };
  const around = english ? searchWords(english) : beside;
  const subject = englishWords(aim.subject, language);
  return { wanted: around ? searchWords(`${subject} ${around}`) : subject, around };
}

async function lookMainUp(aims: readonly Aim[], language: TopicLanguage, round: number): Promise<Lookup> {
  const status = { complete: true };
  const missing = <T>(fallback: T) => (): T => {
    status.complete = false;
    return fallback;
  };

  // 1. The article: the first subjects, in order, until one names it (a request each, two at most).
  let article: Article | null = null;
  let aim = plainAim(aims);
  for (let index = 0; index < Math.min(2, aims.length) && !article; index++) {
    try {
      article = await findArticle(aims[index], language);
      if (article) aim = aims[index];
    } catch {
      // The encyclopedia is out or pausing (lib/medical-image-candidates.ts): not asked again; the others answer.
      status.complete = false;
      break;
    }
  }
  // Nothing on the subject itself in the reply's language: the English encyclopedia often has it (« onde T » → "T wave").
  const translated = language !== "en" && status.complete && aims.length > 0 && !article?.onSubject ? englishWords(aims[0].subject, language) : "";
  if (translated) {
    const found = await findArticle({ subject: translated, beside: aims[0].beside && englishWords(aims[0].beside, language) }, "en").catch(missing<Article | null>(null));
    if (found?.onSubject) {
      article = found;
      aim = aims[0];
    }
  }
  const { wanted, around } = searchFor(aim, article, language);
  const english = article?.english ?? null;
  const articles = [...(article ? [nameOf(article.title, article.language)] : []), ...(english ? [nameOf(english, "en")] : [])];
  const named: Named = {
    subject: aim.subject,
    names: [nameOf(thingOf(aim.subject), language), ...(article?.onSubject ? articles : [])],
    wider: article?.onSubject ? [] : articles,
    unsaid: article?.unsaid ?? [],
    view: viewOf(aim.subject),
    healthyFirst: !namesIllness(aim.subject) && (article?.onSubject ? article.isBodyPart && article.unsaid.length === 0 : telling(wanted, "en").every(isOrgan)),
  };
  // What the repositories' own search is asked: the thing itself, and what must be shown of it.
  const asked = named.view && !foldField(wanted).includes(` ${named.view.word} `) ? `${wanted} ${named.view.word}` : wanted;
  // Beside a subject that only the conversation places (« onde P »), the category of the wider article is searched, not listed.
  const listed = article?.onSubject ? article.category : null;

  // 2. At once: the English twin, the subject's Commons category, Wellcome.
  const [twin, inCategory, wellcome] = await Promise.all([
    english && article?.language !== "en" ? englishTwin(english).catch(missing<Twin | null>({ files: [], category: null })) : Promise.resolve<Twin | null>({ files: [], category: null }),
    listed ? listCommonsCategory(listed, language, CATEGORY_FILES).catch(missing<ImageCandidate[]>([])) : Promise.resolve<ImageCandidate[]>([]),
    wanted
      ? searchWellcome(asked, round)
          // A narrative title (« An old gallant is hosed down…; thus… »): a satirical print, not a teaching picture.
          .then((found) => found.filter((candidate) => candidate.image.title.length <= 90 && !candidate.image.title.includes(";")))
          .catch(missing<ImageCandidate[]>([]))
      : Promise.resolve<ImageCandidate[]>([]),
  ]);
  // The English editors do not count this article as a medical one: nothing of it is shown.
  const refused = twin === null;
  const twinCategory = !listed && article?.onSubject ? (twin?.category ?? null) : null;

  // 3. The articles' files, their details in one request; and, when the article links to no category of its own, its twin's — or Commons' search.
  const files = refused ? [] : Array.from(new Set([...(article?.files ?? []), ...(twin?.files ?? [])])).slice(0, ARTICLE_FILES);
  const [ofArticles, more] = await Promise.all([
    files.length > 0 ? lookupCommonsFiles(files, language).catch(missing<ImageCandidate[]>([])) : Promise.resolve<ImageCandidate[]>([]),
    twinCategory
      ? listCommonsCategory(twinCategory, language, CATEGORY_FILES).catch(missing<ImageCandidate[]>([]))
      : wanted && inCategory.length === 0
        ? searchCommons(asked, "en", COMMONS_RESULTS, round).catch(missing<ImageCandidate[]>([]))
        : Promise.resolve<ImageCandidate[]>([]),
  ]);
  const ofCategory = refused ? [] : inCategory.length > 0 ? inCategory : twinCategory ? more : [];
  let ofSearch = twinCategory || inCategory.length > 0 ? [] : more;

  // Next pictures: further down each list (the searches were already asked for their next page) — and none that an earlier round gave.
  const illustrations = illustrating(ofArticles, named, wanted, language);
  const { view, healthyFirst } = named;
  const sorted = fitting(ofCategory, aim.subject, wanted, { sorted: true, view, healthyFirst });
  // The article and its category gave little (« hyperthyroïdie »), or are on something wider than what is asked (« histologie du foie »): Commons is searched for it after all.
  if (!refused && ofCategory.length > 0 && illustrations.exact.length + sorted.exact.length < ENOUGH) {
    ofSearch = await searchCommons(asked, "en", COMMONS_RESULTS, round).catch(missing<ImageCandidate[]>([]));
  }
  const searched = fitting(ofSearch, aim.subject, wanted, { around, view, healthyFirst });
  const plates = fitting(wellcome, aim.subject, wanted, { around, view, healthyFirst });
  const part = (of: keyof Fit, at: number) => [
    illustrations[of].slice(at * ARTICLE_IMAGES, (at + 1) * ARTICLE_IMAGES),
    sorted[of].slice(at * COMMONS_IMAGES, (at + 1) * COMMONS_IMAGES),
  ];
  const seen = new Set<string>();
  for (let earlier = 0; earlier < round; earlier++) assemble(part("exact", earlier), seen);
  const images = assemble([...part("exact", round), searched.exact.slice(0, COMMONS_IMAGES), plates.exact.slice(0, WELLCOME_IMAGES)], seen);
  // The subject's own pictures; those around it only to make up a first few.
  if (images.length < ENOUGH) images.push(...assemble([...part("near", round), searched.near, plates.near.slice(0, 1)], seen, ENOUGH - images.length));
  return { images, complete: status.complete };
}

/** The first aim that is not an abbreviation (the repositories don't expand « HTA »), for searches folded to English. */
function plainAim(aims: readonly Aim[]): Aim {
  return aims.find((aim) => !ACRONYM.test(aim.subject.trim())) ?? aims[0];
}

async function lookPmcUp(aims: readonly Aim[], language: TopicLanguage, round: number): Promise<Lookup> {
  // Open-i's index is English. A kind of picture alone (« électrocardiogramme ») would bring any patient's, whatever they had.
  const aim = plainAim(aims);
  const { wanted } = searchFor(aim, null, language);
  if (!wanted || !namesMoreThanModality(wanted)) return NOTHING;
  const figures = (await searchOpenI(wanted, OPEN_I_TIMEOUT_MS, round)).filter((figure) => isClinicalFigure(figure.text));
  return { images: assemble([fitting(figures, aim.subject, wanted).exact.slice(0, PMC_IMAGES)]), complete: true };
}

const answers = new Map<string, { lookup: Lookup; expires: number }>();
const inFlight = new Map<string, Promise<Lookup>>();

function remember(key: string, lookup: Lookup): void {
  if (!answers.has(key) && answers.size >= CACHE_MAX_ENTRIES) {
    const oldest = answers.keys().next().value;
    if (oldest !== undefined) answers.delete(oldest);
  }
  const ttl = !lookup.complete ? PARTIAL_TTL_MS : lookup.images.length > 0 ? FOUND_TTL_MS : NONE_TTL_MS;
  answers.set(key, { lookup, expires: Date.now() + ttl });
}

export interface TopicImageOptions {
  set?: TopicImageSet;
  /** The conversation's subject, beside a reply's own that does not say medicine by itself. */
  context?: string | null;
  /** 0 for a subject's first pictures, 1, 2… for the next ones. */
  round?: number;
}

/**
 * The verified pictures of `set` for a reply's subjects (best first; possibly
 * none) and whether every source answered. "main" never throws: a source that
 * fails only leaves its pictures out. "pmc" throws ImageSourceUnavailableError
 * when Open-i fails (nothing to show from it).
 */
export async function findTopicImages(subjects: readonly string[], language: TopicLanguage, { set = "main", context = null, round = 0 }: TopicImageOptions = {}): Promise<Lookup> {
  // A context that says no medicine anchors nothing.
  const around = context ? spelledOut(context) : null;
  const aims = aimsOf(language === "ar" ? subjects : subjects.map((subject) => (language === "fr" ? spelledOut(subject) : subject)), around && namesMedicine(around) ? around : null);
  if (aims.length === 0) return NOTHING;
  const key = [set, language, round, aims.map((aim) => `${aim.subject}\u0002${aim.beside ?? ""}`).join("\u0001").toLowerCase()].join("\u0000");
  const known = answers.get(key);
  if (known && known.expires > Date.now()) return known.lookup;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const lookup = (set === "pmc" ? lookPmcUp(aims, language, round) : lookMainUp(aims, language, round))
    .then((result) => {
      remember(key, result);
      return result;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, lookup);
  return lookup;
}
