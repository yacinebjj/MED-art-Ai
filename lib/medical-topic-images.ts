import type { VerifiedMedicalImage } from "@/lib/medical-images";
import { ImageSourceUnavailableError, fetchSourceJson, plainText, type ImageCandidate } from "@/lib/medical-image-candidates";
import { foldedWords } from "@/lib/medical-image-relevance";
import { resolveMedicalImage } from "@/lib/medical-image-engine";
import { lookupCommonsFiles } from "@/lib/wikimedia-commons";

/**
 * A reply's TOPIC pictures (product order 2026-12-16: every medical
 * explanation of both Copilots comes with as many relevant verified pictures
 * as possible, from several authoritative sources) — for the reply's gallery,
 * whether or not the model wrote figures (components/assistant/TopicImages.tsx):
 *
 *  1. The illustrations of the Wikipedia article on the topic (in the reply's
 *     language), in the article's order: chosen by the encyclopedia's editors,
 *     so relevant by construction. Only files that live on Wikimedia Commons
 *     (free licenses) are kept — never an article's local "fair use" upload —
 *     and never an icon, a logo, a map, a flag or a portrait.
 *  2. The Copilot's own engine (lib/medical-image-engine.ts) searching every
 *     open repository at once with the topic: Commons, PubMed Central Open
 *     Access (NIH), Wellcome Collection.
 * Interleaved, the encyclopedia first, each picture once, at most
 * MAX_TOPIC_IMAGES. Copyrighted atlases (Radiopaedia, Kenhub, TeachMeAnatomy,
 * MSD Manuals…) are never embedded. Costs nothing: public APIs, no AI.
 * Answers are kept in memory (pictures 12 h, "none" 1 h), one lookup per
 * topic at a time.
 */

export type TopicLanguage = "fr" | "en" | "ar";
export const MAX_TOPIC_IMAGES = 12;

const WIKIPEDIA_TIMEOUT_MS = 6_000;
/** Files read from the article (its first ones: lead image, infobox, then the body). */
const ARTICLE_FILES = 30;
const ARTICLE_IMAGES = 8;
const FOUND_TTL_MS = 12 * 60 * 60 * 1000;
const NONE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

/** Not teaching pictures: the encyclopedia's furniture (icons, logos, banners), maps, flags, portraits, signatures, stamps. */
const NOT_ILLUSTRATION =
  /(?:\blogo|\bicon|\bsymbol|\bambox|question[ _]book|edit-clear|crystal[ _]clear|nuvola|oojs|padlock|\block-|wiki(?:data|versity|books|quote|source|news|media|tionary|voyage|species|pedia)|disambig|\bportal|flag[ _]of|coat[ _]of[ _]arms|signature|\bstub\b|red[ _]pencil|gnome-|emblem|pictogram|\bmaps?\b|location[ _]map|blank[ _]map|\bportraits?\b|\bstamps?\b|\bbanknotes?\b|\bcoins?\b|\bdeaths? (?:from|per)\b|\bdaly\b|world[ _]map|\bstatues?\b|\bgraves?\b)/i;
const NOT_ILLUSTRATION_CATEGORY = /\b(?:portraits?|people of|\d{3,4} (?:births|deaths)|signatures?|maps? of|flags? of|coats? of arms|postage stamps|logos?|icons?|statues?|graves?|busts? of)\b/i;

interface WikipediaSearch {
  query?: { search?: { title?: string }[] };
}
interface WikipediaParse {
  parse?: { title?: string; images?: string[] };
}

function wikipediaUrl(language: TopicLanguage, params: Record<string, string>): URL {
  const url = new URL(`https://${language}.wikipedia.org/w/api.php`);
  for (const [key, value] of Object.entries({ format: "json", formatversion: "2", ...params })) url.searchParams.set(key, value);
  return url;
}

/** Words of a title or topic, for comparing: folded (accents, synonyms, French→English) for Latin scripts; as written for Arabic. */
function comparable(text: string, language: TopicLanguage): Set<string> {
  if (language === "ar") return new Set(text.split(/[\s،،:()«»"'.\-–—]+/).filter((word) => word.length >= 3));
  return new Set(foldedWords(text).filter((word) => word.length >= 3));
}

/** The article the encyclopedia's own search gives for the topic — only one whose title shares a word with it (a search always answers something). */
async function findArticle(topic: string, language: TopicLanguage): Promise<string | null> {
  const data = (await fetchSourceJson(
    "wikimedia",
    wikipediaUrl(language, { action: "query", list: "search", srsearch: topic, srlimit: "3", srnamespace: "0", srprop: "" }),
    WIKIPEDIA_TIMEOUT_MS
  )) as WikipediaSearch;
  const wanted = comparable(topic, language);
  for (const hit of data?.query?.search ?? []) {
    const title = typeof hit?.title === "string" ? hit.title : "";
    if (!title || /\((?:homonymie|disambiguation|توضيح)\)/i.test(title)) continue;
    const words = comparable(title, language);
    for (const word of Array.from(words)) if (wanted.has(word)) return title;
  }
  return null;
}

function isIllustration(candidate: ImageCandidate): boolean {
  const name = `${candidate.image.title} ${candidate.text.primary}`;
  return !NOT_ILLUSTRATION.test(name) && !NOT_ILLUSTRATION_CATEGORY.test(candidate.text.full);
}

/** The article's free illustrations, in its own order. */
async function articleImages(topic: string, language: TopicLanguage): Promise<VerifiedMedicalImage[]> {
  const title = await findArticle(topic, language);
  if (!title) return [];
  const data = (await fetchSourceJson(
    "wikimedia",
    wikipediaUrl(language, { action: "parse", page: title, prop: "images", redirects: "1" }),
    WIKIPEDIA_TIMEOUT_MS
  )) as WikipediaParse;
  const files = (data?.parse?.images ?? [])
    .filter((name): name is string => typeof name === "string" && !NOT_ILLUSTRATION.test(name) && /\.(?:svg|png|jpe?g|gif|webp|tiff?)$/i.test(name))
    .slice(0, ARTICLE_FILES);
  if (files.length === 0) return [];
  const candidates = await lookupCommonsFiles(files, language);
  return candidates.filter(isIllustration).slice(0, ARTICLE_IMAGES).map((candidate) => candidate.image);
}

/** The engine's best picture and alternatives for the topic, every repository searched. */
async function repositoryImages(topic: string): Promise<VerifiedMedicalImage[]> {
  const resolution = await resolveMedicalImage({ fileName: null, keywords: "", alt: plainText(topic, 200) }, { broad: true });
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
 * The topic's verified pictures (possibly none). Throws
 * ImageSourceUnavailableError only when every source failed — an outage is
 * never remembered.
 */
export async function findTopicImages(topic: string, language: TopicLanguage): Promise<VerifiedMedicalImage[]> {
  const key = `${language}\u0000${topic.toLowerCase()}`;
  const known = answers.get(key);
  if (known && known.expires > Date.now()) return known.images;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const lookup = Promise.allSettled([articleImages(topic, language), repositoryImages(topic)])
    .then(([article, repositories]) => {
      if (article.status === "rejected" && repositories.status === "rejected") {
        throw article.reason instanceof ImageSourceUnavailableError ? article.reason : new ImageSourceUnavailableError("wikimedia", "Banques d'images injoignables.");
      }
      const images = interleave(article.status === "fulfilled" ? article.value : [], repositories.status === "fulfilled" ? repositories.value : []);
      // Half an answer (one source down) is shown but not kept: the next reader may get all of it.
      if (article.status === "fulfilled" && repositories.status === "fulfilled") remember(key, images);
      return images;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, lookup);
  return lookup;
}
