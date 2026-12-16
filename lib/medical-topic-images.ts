import type { VerifiedMedicalImage } from "@/lib/medical-images";
import { fetchSourceJson, type ImageCandidate } from "@/lib/medical-image-candidates";
import { foldedWords, relevance, searchWords } from "@/lib/medical-image-relevance";
import { searchOpenI } from "@/lib/open-i";
import { searchWellcome } from "@/lib/wellcome-collection";
import { lookupCommonsFiles, searchCommons } from "@/lib/wikimedia-commons";

/**
 * A reply's TOPIC pictures (product orders 2026-12-16: every medical
 * explanation of both Copilots comes with abundant verified pictures from
 * many sources, without the student asking, ChatGPT-style) — the strip at the
 * top of the reply (components/assistant/TopicImages.tsx). From the reply's
 * subjects, best first (lib/reply-image-topic.ts), two sets asked side by side:
 *
 * "main" — answered in a second or two:
 *  1. The Wikipedia article on the first subject that names one, in the
 *     reply's language, and its English twin: their illustrations (lead image
 *     first) — chosen by the encyclopedia's editors, so relevant by
 *     construction. Only files that live on Wikimedia Commons (free licenses)
 *     are kept — never an article's local "fair use" upload — and never an
 *     icon, a logo, a map, a flag or a portrait.
 *  2. Wikimedia Commons searched in English (the CDC's and the NIH's public
 *     domain plates, Servier Medical Art, Blausen, OpenStax… live there).
 *  3. Wellcome Collection.
 * "pmc" — PubMed Central Open Access figures through the NIH's Open-i, which
 * takes several seconds: asked beside "main", shown when it comes.
 *
 * Every source answers on its own: one failing (Wikimedia's anonymous rate
 * limit above all, lib/medical-image-candidates.ts) only leaves its pictures
 * out. Repository pictures must fit the subject (lib/medical-image-relevance.ts).
 * Copyrighted atlases (Radiopaedia, Kenhub, TeachMeAnatomy, MSD Manuals…) are
 * never embedded. Costs nothing: public APIs, no AI. Four Wikimedia requests
 * per topic at most. Answers are kept in memory (whole ones 12 h, "none" 1 h,
 * partial ones 2 min), one lookup per topic at a time.
 */

export type TopicLanguage = "fr" | "en" | "ar";
export type TopicImageSet = "main" | "pmc";
export const MAX_TOPIC_IMAGES = 20;

const WIKIPEDIA_TIMEOUT_MS = 6_000;
const OPEN_I_TIMEOUT_MS = 9_000;
/** Files read from the articles (lead image first), and pictures kept from them. */
const ARTICLE_FILES = 50;
const ARTICLE_IMAGES = 12;
const COMMONS_RESULTS = 20;
const COMMONS_IMAGES = 8;
const WELLCOME_IMAGES = 5;
const PMC_IMAGES = 8;
const FOUND_TTL_MS = 12 * 60 * 60 * 1000;
const NONE_TTL_MS = 60 * 60 * 1000;
const PARTIAL_TTL_MS = 2 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

/** Not teaching pictures: the encyclopedia's furniture (icons, logos, banners), maps, flags, portraits, signatures, stamps. */
const NOT_ILLUSTRATION =
  /(?:\blogo|\bicon|\bsymbol|\bambox|question[ _]book|edit-clear|crystal[ _]clear|nuvola|oojs|padlock|\block-|wiki(?:data|versity|books|quote|source|news|media|tionary|voyage|species|pedia)|disambig|\bportal|flag[ _]of|coat[ _]of[ _]arms|signature|\bstub\b|red[ _]pencil|gnome-|emblem|pictogram|\bmaps?\b|location[ _]map|blank[ _]map|\bportraits?\b|\bstamps?\b|\bbanknotes?\b|\bcoins?\b|\bdeaths? (?:from|per)\b|\bdaly\b|world[ _]map|\bstatues?\b|\bgraves?\b)/i;
const NOT_ILLUSTRATION_CATEGORY =
  /\b(?:portraits?|people of|\d{3,4} (?:births|deaths)|signatures?|maps? of|flags? of|coats? of arms|postage stamps|logos?|icons?|statues?|graves?|busts? of|caricatures?|cartoons?|satire|satirical|comic art)\b/i;
const PICTURE_FILE = /\.(?:svg|png|jpe?g|gif|webp|tiff?)$/i;
/** An abbreviation (« HTA », « BPCO », « AVC »): the encyclopedia's top hit is its redirect's target, whose title shares no word with it. */
const ACRONYM = /^[A-Z0-9ÀÂÄÇÉÈÊËÎÏÔÖÙÛÜ]{2,6}$/;

interface WikipediaPage {
  title?: string;
  index?: number;
  pageimage?: string;
  images?: { title?: string }[];
  langlinks?: { lang?: string; title?: string }[];
}

interface Article {
  files: string[];
  english: string | null;
}

function wikipediaUrl(language: TopicLanguage, params: Record<string, string>): URL {
  const url = new URL(`https://${language}.wikipedia.org/w/api.php`);
  for (const [key, value] of Object.entries({ format: "json", formatversion: "2", ...params })) url.searchParams.set(key, value);
  return url;
}

/** Words of a title or subject, for comparing: folded (accents, synonyms, French→English) for Latin scripts; as written for Arabic. */
function comparable(text: string, language: TopicLanguage): Set<string> {
  if (language === "ar") return new Set(text.split(/[\s،:()«»"'.\-–—]+/).filter((word) => word.length >= 3));
  return new Set(foldedWords(text).filter((word) => word.length >= 3));
}

function shareWord(a: Set<string>, b: Set<string>): boolean {
  for (const word of Array.from(a)) if (b.has(word)) return true;
  return false;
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
 * The article the encyclopedia's own search gives for `subject`, its picture
 * files and its English twin's title — in ONE request. Only an article whose
 * title shares a word with one of the reply's subjects (a search always
 * answers something), or an abbreviation's top hit.
 */
async function findArticle(subject: string, subjects: readonly string[], language: TopicLanguage): Promise<Article | null> {
  const data = (await fetchSourceJson(
    "wikimedia",
    wikipediaUrl(language, {
      action: "query",
      generator: "search",
      gsrsearch: subject,
      gsrlimit: "3",
      gsrnamespace: "0",
      redirects: "1",
      prop: "images|langlinks|pageimages",
      imlimit: "max",
      lllang: "en",
      lllimit: "max",
      piprop: "name",
    }),
    WIKIPEDIA_TIMEOUT_MS
  )) as { query?: { pages?: WikipediaPage[] } };
  const pages = (data?.query?.pages ?? []).slice().sort((a, b) => (a?.index ?? 99) - (b?.index ?? 99));
  const wanted = subjects.map((one) => comparable(one, language));
  for (let rank = 0; rank < pages.length; rank++) {
    const page = pages[rank];
    const title = typeof page?.title === "string" ? page.title : "";
    if (!title || /\((?:homonymie|disambiguation|توضيح)\)/i.test(title)) continue;
    const words = comparable(title, language);
    if (!wanted.some((one) => shareWord(words, one)) && !(rank === 0 && ACRONYM.test(subject.trim()))) continue;
    const twin = page.langlinks?.find((link) => link?.lang === "en")?.title;
    return { files: pictureFiles(page), english: language === "en" ? title : typeof twin === "string" && twin ? twin : null };
  }
  return null;
}

/** The English article's picture files (it is often the better illustrated one). One request. */
async function englishFiles(title: string): Promise<string[]> {
  const data = (await fetchSourceJson(
    "wikimedia",
    wikipediaUrl("en", { action: "query", titles: title, redirects: "1", prop: "images|pageimages", imlimit: "max", piprop: "name" }),
    WIKIPEDIA_TIMEOUT_MS
  )) as { query?: { pages?: WikipediaPage[] } };
  const page = data?.query?.pages?.[0];
  return page ? pictureFiles(page) : [];
}

function isIllustration(candidate: ImageCandidate): boolean {
  return !NOT_ILLUSTRATION.test(`${candidate.image.title} ${candidate.text.primary}`) && !NOT_ILLUSTRATION_CATEGORY.test(candidate.text.full);
}

/** A repository's pictures that fit `words`, the best fitting first, at most `keep`. */
function fitting(candidates: readonly ImageCandidate[], words: string, keep: number): VerifiedMedicalImage[] {
  const scored: { candidate: ImageCandidate; score: number }[] = [];
  for (const candidate of candidates) {
    if (!isIllustration(candidate)) continue;
    const score = relevance(words, candidate.text);
    if (score !== null) scored.push({ candidate, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.candidate.rank - b.candidate.rank)
    .slice(0, keep)
    .map((entry) => entry.candidate.image);
}

/** A picture's series (« Molecular model of renin 2 » and « … 3 »): shown once. */
function seriesOf(image: VerifiedMedicalImage): string {
  return image.title.toLowerCase().replace(/[\d_.,;:()[\]\-–—]+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * The pictures in showing order: the article's first two (its lead image, its
 * infobox), then one from each source in turn — the first screen already
 * shows several sources — each picture and each series once.
 */
function assemble(lists: readonly (readonly VerifiedMedicalImage[])[]): VerifiedMedicalImage[] {
  const seen = new Set<string>();
  const out: VerifiedMedicalImage[] = [];
  const take = (image: VerifiedMedicalImage | undefined) => {
    if (!image || out.length >= MAX_TOPIC_IMAGES) return;
    const series = seriesOf(image);
    if (seen.has(image.src) || (series && seen.has(series))) return;
    seen.add(image.src);
    if (series) seen.add(series);
    out.push(image);
  };
  (lists[0] ?? []).slice(0, 2).forEach(take);
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let index = 0; index < longest && out.length < MAX_TOPIC_IMAGES; index++) for (const list of lists) take(list[index]);
  return out;
}

type Lookup = { images: VerifiedMedicalImage[]; complete: boolean };

async function lookMainUp(subjects: readonly string[], language: TopicLanguage): Promise<Lookup> {
  const status = { complete: true };
  const missing = <T>(fallback: T) => (): T => {
    status.complete = false;
    return fallback;
  };

  // 1. The article: the first subjects, in order, until one names it (a request each, two at most).
  let article: Article | null = null;
  for (let index = 0; index < Math.min(2, subjects.length) && !article; index++) {
    try {
      article = await findArticle(subjects[index], subjects, language);
    } catch {
      // The encyclopedia is out or pausing (lib/medical-image-candidates.ts): not asked again; the others answer.
      status.complete = false;
      break;
    }
  }
  const english = article?.english ?? null;
  const words = searchWords(english ?? plainSubject(subjects));

  // 2. At once: the English twin's files, Commons searched, Wellcome.
  const [twinFiles, commons, wellcome] = await Promise.all([
    english && language !== "en" ? englishFiles(english).catch(missing<string[]>([])) : Promise.resolve<string[]>([]),
    words ? searchCommons(words, "en", COMMONS_RESULTS).catch(missing<ImageCandidate[]>([])) : Promise.resolve<ImageCandidate[]>([]),
    words
      ? searchWellcome(words)
          // A narrative title (« An old gallant is hosed down…; thus… »): a satirical print, not a teaching picture.
          .then((found) => found.filter((candidate) => candidate.image.title.length <= 90 && !candidate.image.title.includes(";")))
          .catch(missing<ImageCandidate[]>([]))
      : Promise.resolve<ImageCandidate[]>([]),
  ]);

  // 3. The articles' files, their details in one request.
  const files = Array.from(new Set([...(article?.files ?? []), ...twinFiles])).slice(0, ARTICLE_FILES);
  const fromArticles =
    files.length > 0
      ? (await lookupCommonsFiles(files, language).catch(missing<ImageCandidate[]>([])))
          .filter(isIllustration)
          .slice(0, ARTICLE_IMAGES)
          .map((candidate) => candidate.image)
      : [];

  return {
    images: assemble([fromArticles, fitting(commons, words, COMMONS_IMAGES), fitting(wellcome, words, WELLCOME_IMAGES)]),
    complete: status.complete,
  };
}

/** The first subject that is not an abbreviation (the repositories don't expand « HTA »), for searches folded to English. */
function plainSubject(subjects: readonly string[]): string {
  return subjects.find((subject) => !ACRONYM.test(subject.trim())) ?? subjects[0];
}

async function lookPmcUp(subjects: readonly string[]): Promise<Lookup> {
  // Open-i's index is English.
  const words = searchWords(plainSubject(subjects));
  if (!words) return { images: [], complete: true };
  return { images: assemble([fitting(await searchOpenI(words, OPEN_I_TIMEOUT_MS), words, PMC_IMAGES)]), complete: true };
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

/**
 * The verified pictures of `set` for a reply's subjects (best first; possibly
 * none) and whether every source answered. "main" never throws: a source that
 * fails only leaves its pictures out. "pmc" throws ImageSourceUnavailableError
 * when Open-i fails (nothing to show from it).
 */
export async function findTopicImages(subjects: readonly string[], language: TopicLanguage, set: TopicImageSet = "main"): Promise<Lookup> {
  const key = `${set}\u0000${language}\u0000${subjects.join("\u0001").toLowerCase()}`;
  const known = answers.get(key);
  if (known && known.expires > Date.now()) return known.lookup;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const lookup = (set === "pmc" ? lookPmcUp(subjects) : lookMainUp(subjects, language))
    .then((result) => {
      remember(key, result);
      return result;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, lookup);
  return lookup;
}
