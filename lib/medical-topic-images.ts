import type { VerifiedMedicalImage } from "@/lib/medical-images";
import { ImageSourceUnavailableError, fetchSourceJson, plainText, type ImageCandidate } from "@/lib/medical-image-candidates";
import { foldedWords } from "@/lib/medical-image-relevance";
import { resolveMedicalImage } from "@/lib/medical-image-engine";
import { lookupCommonsFiles } from "@/lib/wikimedia-commons";

/**
 * A reply's TOPIC pictures (product orders 2026-12-16: every medical
 * explanation of both Copilots comes with abundant verified pictures from
 * several sources, without the student asking) — for the reply's gallery
 * (components/assistant/TopicImages.tsx). From the reply's subjects, best
 * first (lib/reply-image-topic.ts):
 *
 *  1. The Wikipedia article on the first subject that names one, in the
 *     reply's language, and its English twin (the interlanguage link): their
 *     illustrations, in the articles' own order — chosen by the
 *     encyclopedia's editors, so relevant by construction. Only files that
 *     live on Wikimedia Commons (free licenses) are kept — never an article's
 *     local "fair use" upload — and never an icon, a logo, a map, a flag or
 *     a portrait.
 *  2. The Copilot's own engine (lib/medical-image-engine.ts) searching every
 *     open repository at once — Commons (with the CDC's and the NIH's public
 *     domain plates), PubMed Central Open Access through the NIH's Open-i,
 *     Wellcome Collection — with the English article title (the repositories
 *     are indexed in English), else the first subject.
 * Interleaved, the encyclopedia first, each picture once, at most
 * MAX_TOPIC_IMAGES. Copyrighted atlases (Radiopaedia, Kenhub, TeachMeAnatomy,
 * MSD Manuals…) are never embedded. Costs nothing: public APIs, no AI.
 * Answers are kept in memory (pictures 12 h, "none" 1 h), one lookup per
 * topic at a time.
 */

export type TopicLanguage = "fr" | "en" | "ar";
export const MAX_TOPIC_IMAGES = 16;

const WIKIPEDIA_TIMEOUT_MS = 6_000;
/** Files read from the articles (their first ones: lead image, infobox, then the body), and pictures kept from them. */
const ARTICLE_FILES = 40;
const ARTICLE_IMAGES = 10;
const FOUND_TTL_MS = 12 * 60 * 60 * 1000;
const NONE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

/** Not teaching pictures: the encyclopedia's furniture (icons, logos, banners), maps, flags, portraits, signatures, stamps. */
const NOT_ILLUSTRATION =
  /(?:\blogo|\bicon|\bsymbol|\bambox|question[ _]book|edit-clear|crystal[ _]clear|nuvola|oojs|padlock|\block-|wiki(?:data|versity|books|quote|source|news|media|tionary|voyage|species|pedia)|disambig|\bportal|flag[ _]of|coat[ _]of[ _]arms|signature|\bstub\b|red[ _]pencil|gnome-|emblem|pictogram|\bmaps?\b|location[ _]map|blank[ _]map|\bportraits?\b|\bstamps?\b|\bbanknotes?\b|\bcoins?\b|\bdeaths? (?:from|per)\b|\bdaly\b|world[ _]map|\bstatues?\b|\bgraves?\b)/i;
const NOT_ILLUSTRATION_CATEGORY = /\b(?:portraits?|people of|\d{3,4} (?:births|deaths)|signatures?|maps? of|flags? of|coats? of arms|postage stamps|logos?|icons?|statues?|graves?|busts? of)\b/i;
const PICTURE_FILE = /\.(?:svg|png|jpe?g|gif|webp|tiff?)$/i;

interface WikipediaSearch {
  query?: { search?: { title?: string; redirecttitle?: string }[] };
}
interface WikipediaParse {
  parse?: { images?: string[]; langlinks?: { lang?: string; title?: string }[] };
}

function wikipediaUrl(language: TopicLanguage, params: Record<string, string>): URL {
  const url = new URL(`https://${language}.wikipedia.org/w/api.php`);
  for (const [key, value] of Object.entries({ format: "json", formatversion: "2", ...params })) url.searchParams.set(key, value);
  return url;
}

/** Words of a title or subject, for comparing: folded (accents, synonyms, French→English) for Latin scripts; as written for Arabic. */
function comparable(text: string, language: TopicLanguage): Set<string> {
  if (language === "ar") return new Set(text.split(/[\s،،:()«»"'.\-–—]+/).filter((word) => word.length >= 3));
  return new Set(foldedWords(text).filter((word) => word.length >= 3));
}

function shareWord(a: Set<string>, b: Set<string>): boolean {
  for (const word of Array.from(a)) if (b.has(word)) return true;
  return false;
}

/**
 * The article the encyclopedia's own search gives for a subject — only one
 * whose title, or the redirect that led to it (« HTA » → « Hypertension
 * artérielle »), shares a word with it: a search always answers something.
 */
async function findArticle(subject: string, language: TopicLanguage): Promise<string | null> {
  const data = (await fetchSourceJson(
    "wikimedia",
    wikipediaUrl(language, { action: "query", list: "search", srsearch: subject, srlimit: "3", srnamespace: "0", srprop: "redirecttitle" }),
    WIKIPEDIA_TIMEOUT_MS
  )) as WikipediaSearch;
  const wanted = comparable(subject, language);
  for (const hit of data?.query?.search ?? []) {
    const title = typeof hit?.title === "string" ? hit.title : "";
    if (!title || /\((?:homonymie|disambiguation|توضيح)\)/i.test(title)) continue;
    if (shareWord(comparable(title, language), wanted)) return title;
    if (typeof hit.redirecttitle === "string" && shareWord(comparable(hit.redirecttitle, language), wanted)) return title;
  }
  return null;
}

/** An article's picture files, in its own order, and (when asked) its English twin's title. */
async function articleFiles(language: TopicLanguage, title: string, withEnglish: boolean): Promise<{ files: string[]; english: string | null }> {
  const data = (await fetchSourceJson(
    "wikimedia",
    wikipediaUrl(language, { action: "parse", page: title, prop: withEnglish ? "images|langlinks" : "images", redirects: "1" }),
    WIKIPEDIA_TIMEOUT_MS
  )) as WikipediaParse;
  const files = (data?.parse?.images ?? []).filter((name): name is string => typeof name === "string" && PICTURE_FILE.test(name) && !NOT_ILLUSTRATION.test(name));
  const twin = withEnglish ? data?.parse?.langlinks?.find((link) => link?.lang === "en")?.title : undefined;
  return { files, english: typeof twin === "string" && twin ? twin : null };
}

function isIllustration(candidate: ImageCandidate): boolean {
  return !NOT_ILLUSTRATION.test(`${candidate.image.title} ${candidate.text.primary}`) && !NOT_ILLUSTRATION_CATEGORY.test(candidate.text.full);
}

/** The engine's best picture and alternatives for a subject, every repository searched. */
async function repositoryImages(subject: string): Promise<VerifiedMedicalImage[]> {
  const resolution = await resolveMedicalImage({ fileName: null, keywords: "", alt: plainText(subject, 200) }, { broad: true });
  return resolution ? [resolution.image, ...resolution.alternatives] : [];
}

function interleave(first: readonly VerifiedMedicalImage[], second: readonly VerifiedMedicalImage[]): VerifiedMedicalImage[] {
  const seen = new Set<string>();
  const out: VerifiedMedicalImage[] = [];
  for (let index = 0; index < Math.max(first.length, second.length) && out.length < MAX_TOPIC_IMAGES; index++) {
    for (const image of [first[index], second[index]]) {
      if (image && !seen.has(image.src) && out.length < MAX_TOPIC_IMAGES) {
        seen.add(image.src);
        out.push(image);
      }
    }
  }
  return out;
}

/** Every source asked; `complete` false when one failed (the answer is shown, not kept). Throws only when all failed. */
async function lookTopicUp(subjects: readonly string[], language: TopicLanguage): Promise<{ images: VerifiedMedicalImage[]; complete: boolean }> {
  const status: { complete: boolean; failure: unknown } = { complete: true, failure: undefined };
  const note = (error: unknown) => {
    status.complete = false;
    if (status.failure === undefined) status.failure = error;
  };

  // 1. The article: the first subject, in order, that names one (asked at once).
  let title: string | null = null;
  for (const outcome of await Promise.allSettled(subjects.map((subject) => findArticle(subject, language)))) {
    if (outcome.status === "rejected") note(outcome.reason);
    else if (outcome.value && !title) title = outcome.value;
  }
  let files: string[] = [];
  let english: string | null = language === "en" ? title : null;
  if (title) {
    try {
      const native = await articleFiles(language, title, language !== "en");
      files = native.files;
      if (language !== "en") english = native.english;
    } catch (error) {
      note(error);
    }
  }

  // 2. The repositories, searched with the English title, beside the English twin's files and the files' details.
  const repositories = repositoryImages(english ?? subjects[0]).catch((error: unknown) => {
    note(error);
    return [] as VerifiedMedicalImage[];
  });
  if (english && language !== "en") {
    try {
      files = files.concat((await articleFiles("en", english, false)).files);
    } catch (error) {
      note(error);
    }
  }
  let article: VerifiedMedicalImage[] = [];
  const unique = Array.from(new Set(files.map((name) => name.replace(/_/g, " ")))).slice(0, ARTICLE_FILES);
  if (unique.length > 0) {
    try {
      article = (await lookupCommonsFiles(unique, language)).filter(isIllustration).slice(0, ARTICLE_IMAGES).map((candidate) => candidate.image);
    } catch (error) {
      note(error);
    }
  }
  const found = await repositories;

  if (article.length === 0 && found.length === 0 && status.failure !== undefined) {
    throw status.failure instanceof ImageSourceUnavailableError ? status.failure : new ImageSourceUnavailableError("wikimedia", "Banques d'images injoignables.");
  }
  return { images: interleave(article, found), complete: status.complete };
}

const answers = new Map<string, { images: VerifiedMedicalImage[]; expires: number }>();
const inFlight = new Map<string, Promise<VerifiedMedicalImage[]>>();

function remember(key: string, images: VerifiedMedicalImage[]): void {
  if (!answers.has(key) && answers.size >= CACHE_MAX_ENTRIES) {
    const oldest = answers.keys().next().value;
    if (oldest !== undefined) answers.delete(oldest);
  }
  answers.set(key, { images, expires: Date.now() + (images.length > 0 ? FOUND_TTL_MS : NONE_TTL_MS) });
}

/**
 * The verified pictures for a reply's subjects (best first; possibly none).
 * Throws ImageSourceUnavailableError only when every source failed — an
 * outage is never remembered, nor is half an answer.
 */
export async function findTopicImages(subjects: readonly string[], language: TopicLanguage): Promise<VerifiedMedicalImage[]> {
  const key = `${language}\u0000${subjects.join("\u0001").toLowerCase()}`;
  const known = answers.get(key);
  if (known && known.expires > Date.now()) return known.images;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const lookup = lookTopicUp(subjects, language)
    .then(({ images, complete }) => {
      if (complete) remember(key, images);
      return images;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, lookup);
  return lookup;
}
