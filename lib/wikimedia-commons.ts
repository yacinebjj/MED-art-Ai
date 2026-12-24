import { isWikimediaMediaUrl, type VerifiedMedicalImage } from "@/lib/medical-images";
import { isMedicalTerm } from "@/lib/medical-domain";
import { ImageSourceUnavailableError, fetchSourceJson, plainText, type ImageCandidate } from "@/lib/medical-image-candidates";

/**
 * Wikimedia Commons, for the Copilot's image engine (lib/medical-image-engine.ts):
 * the file a reply names, looked up exactly (redirects followed), and a Commons
 * search. Pictures come back as Wikimedia's API itself gives them — the file,
 * or its thumbnail at a standard width (960 px; any other width is refused on
 * a direct request: HTTP 400, https://w.wiki/GHai) and a 1920 px one for the
 * full-screen view when there is one. Art, icons, tiny files and diagrams
 * labelled in a language other than English or French are left out.
 */

const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
/** A standard Wikimedia thumbnail width (the 2x one the API offers alongside is 1920, standard too). */
const DISPLAY_WIDTH = 960;
const REQUEST_TIMEOUT_MS = 6_000;
const SEARCH_RESULTS = 10;
/** Smaller than this on its longest side: an icon, not an illustration. */
const MIN_SOURCE_PX = 150;
const DISPLAYABLE_MIME = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml", "image/tiff"]);
/** Commons categories of a picture that is not a medical illustration ("Blue eyes in art", "Silk icons", "Heart icons"…). */
const ART_OR_ICON = /\b(?:icons?|symbols?|emoji|emoticons?|logos?|clip[ -]?art|cartoons?|pictograms?|in art|artworks?|paintings?|caricatures?|memes?)\b/i;
/** A title ending in a language code other than English or French: the labels would be unreadable to the student. */
const FOREIGN_LABELS =
  /(?:^|[\s_\-(.])(ar|az|be|bg|bn|bs|ca|cs|cy|da|de|el|eo|es|et|eu|fa|fi|ga|gl|he|hi|hr|hu|hy|id|is|it|ja|ka|kk|ko|ku|lt|lv|mk|ml|mn|mt|nl|nn|no|pl|pt|pt-br|ro|ru|sh|sk|sl|sq|sr|sv|sw|ta|te|th|tl|tr|uk|ur|uz|vi|zh|zh-hans|zh-hant|zh-cn|zh-tw|jp|cn|kr|cz|ua|gr)(?:0\d)?\)?$/i;
/** The same in three capital letters (« Electrical conduction system of the heart HUN »). */
const FOREIGN_LABELS_3 = /[\s_\-(.](?:HUN|DEU|ESP|ITA|POL|RUS|CZE|JPN|CHN|KOR|TUR|NLD|SWE|GRE|UKR|ROU|HRV|SRP|SLK|BUL|HEB|VIE|esp|deu|ita|ger)\)?$/;
/** A title in another script (Cyrillic, Greek, Arabic, Hebrew, Indic, Thai, CJK, Korean): its labels would be too. */
const FOREIGN_SCRIPT = /[Ͱ-ϿЀ-ӿ֐-׿؀-ۿऀ-෿฀-๿぀-ヿ㐀-鿿가-힯]/;

/** Words of a name in German, Dutch, Spanish, Italian or Portuguese that neither French, English nor a doctor's name uses: « Verkalkungen des Knorpels… », « Trompa de Eustaquio ». */
const FOREIGN_NAME =
  /(?<!\p{L})(?:und|bei|vom|zum|zur|het|een|dedos?|manos?|brazo|pierna|espalda|garganta|lengua|nariz|acropaquia|paciente|mujer|hombre|niños?|della|degli|delle|nella|pelo|pela|trompa|cerebro|huesos?|nervios?|rodilla|cabeza|pulmones|higado|sangre|celulas?|musculos?|corazon|oido|estomago|enfermedad|esquema|dibujo|cuore|polmon[ei]|fegato|muscoli|cervello|ginocchio|orecchio|malattia|tavola|coracao|pulmao|figado|doenca|joelho|knie|seite|lunge|\p{L}*gelenk\p{L}*|gesund\p{L}*|herzens|nieren\p{L}*|ausgussstein\p{L}*|knochen\p{L}*|gehirn\p{L}*|muskel\p{L}*|krankheit\p{L}*|\p{L}*krankheiten|r(?:oe|ö)ntgenbild\p{L}*|verkalk\p{L}*|\p{L}{2,}schnitt|\p{L}{3,}bruch|\p{L}*fraktur\p{L}*|\p{L}{4,}fuss|\p{L}*fuß\p{L}*|fusse|hersenen|spieren|ziekte|doorsnede|afbeelding\p{L}*|\p{L}{5,}ung(?:en)?|\p{L}{5,}ische[rnms]?)(?!\p{L})/iu;
/** Drawn, so labelled in the language of its name. */
const DRAWN = /\b(?:diagrams?|drawings?|drawn|illustrations?|schem\w*|infographics?|posters?)\b/i;

interface MetadataField {
  value?: unknown;
}

interface CommonsImageInfo {
  url?: string;
  thumburl?: string;
  width?: number;
  height?: number;
  thumbwidth?: number;
  thumbheight?: number;
  mime?: string;
  responsiveUrls?: Record<string, string>;
  extmetadata?: Record<string, MetadataField | undefined>;
}

interface CommonsPage {
  title?: string;
  index?: number;
  missing?: boolean;
  invalid?: boolean;
  imageinfo?: CommonsImageInfo[];
}

const IMAGE_INFO = {
  prop: "imageinfo",
  iiprop: "url|size|mime|extmetadata",
  iiurlwidth: String(DISPLAY_WIDTH),
  iiextmetadatafilter: "ImageDescription|ObjectName|Artist|LicenseShortName|Categories",
};

async function queryCommons(params: Record<string, string>): Promise<CommonsPage[]> {
  const url = new URL(COMMONS_API);
  for (const [key, value] of Object.entries({ action: "query", format: "json", formatversion: "2", ...params })) {
    url.searchParams.set(key, value);
  }
  const data = (await fetchSourceJson("wikimedia", url, REQUEST_TIMEOUT_MS)) as { query?: { pages?: CommonsPage[] }; error?: { code?: string; info?: string } };
  // An API-level error (lag, read-only, overload) says nothing about the picture: treated as an outage, never remembered.
  if (data && typeof data === "object" && data.error) {
    throw new ImageSourceUnavailableError("wikimedia", `Wikimedia Commons : ${data.error.code ?? "erreur"} ${data.error.info ?? ""}`.trim());
  }
  return Array.isArray(data?.query?.pages) ? data.query.pages : [];
}

function metadata(info: CommonsImageInfo, field: string): unknown {
  return info.extmetadata?.[field]?.value;
}

function titleStem(title: string | undefined): string {
  return (title ?? "").replace(/^File:/i, "").replace(/\.[a-z0-9]{2,5}$/i, "").trim();
}

/** A sentence neither French nor English: « segmentale Dermatome des Menschen », « TAC de las arterias… ». */
const OTHER_LANGUAGE = /[äöüßñãõąęłżźśćčšžřěůőűğışțđøå]|(?:^|\s)(?:der|das|und|mit|von|vom|zum|zur|siehe|eine|einer|eines|menschen|los|las|una|del|della|degli|delle|nella|uma|pelo|pela|para|por|com)(?=\s)/i;

/** Around what a description says: the site it was copied from, its tags, the scanner's settings, the plate's first author. */
const AROUND_THE_WORDS = /^500px provided description:\s*|\s*\[#.*$|\s+(?:parameters|device|keywords)\s*:.*$|\s*\((?:after )?\p{Lu}[\p{L}.]+\)\.?$|\s*\(?CardioNetworks ECGpedia\)?/giu;
/** Nothing of the picture: a book's address, or its owner's own story. */
const NOT_THE_PICTURE = /connexions web ?site|\b(?:my|myself|mine)\b|\bI (?:am|was|had|have|took|got|broke|made|passed)\b/i;

/** The first sentence of a description, in words the student reads, 120 characters at most — or null. */
function firstSentence(description: string): string | null {
  const text = description.replace(/^fig(?:ure)?\.?\s*\d+[a-z]?\s*[.:]?\s*/i, "").replace(AROUND_THE_WORDS, "").trim();
  let end = text.length;
  for (const stop of Array.from(text.matchAll(/[.!?](?=\s+\p{Lu}|\s*$)/gu))) {
    const before = text.slice(0, stop.index);
    if (before.length < 12 || /(?:\b(?:e\.g|i\.e|fig|dr|vs|cf|st|no|approx)|\b\p{Lu})$/iu.test(before)) continue;
    end = before.length;
    break;
  }
  const sentence = text.slice(0, end).trim();
  if (!/\p{L}{4}/u.test(sentence) || FOREIGN_SCRIPT.test(sentence) || OTHER_LANGUAGE.test(sentence) || NOT_THE_PICTURE.test(sentence)) return null;
  return sentence.length <= 120 ? sentence : `${sentence.slice(0, 118).replace(/[\s,;:(–-]+\S*$/, "")}…`;
}

/** An archive's own words and numbers in a name: « PHIL 2215 lores », « Slide 4 ». */
const ARCHIVE_WORDS = /\b(?:phil|lores|hires|slide|image|photo|picture|tekst|copy of|\d+\w*)\b/gi;
/** Categories that say how a file came to Commons, not what it shows. */
const HOUSEKEEPING = /^(?:gray's anatomy|media\b|images?\b|files?\b|(?:unspec |valid )?svg|cc[- ]|pd\b|gfdl|items|pictures|photographs|taken|user|uploaded|licen[sc]e|self|pages|translation|created|location|extracted|media|featured|template|flickr|\d)/i;

/** What Commons files a picture under, when neither its name nor its description says what it shows: « Anatomy of the human knee » (Gray552). */
function filedUnder(categories: readonly string[]): string | null {
  const named = categories.map((category) => category.trim()).find((category) => !HOUSEKEEPING.test(category) && category.length <= 90 && isMedicalTerm(category) && !OTHER_LANGUAGE.test(category));
  if (named) return named;
  const plate = categories.map((category) => category.trim().match(/^(Gray's Anatomy) plates of (.+)$/i)).find(Boolean);
  return plate ? `${plate[1]}: ${plate[2]}` : null;
}

/** A name that tells nobody what the picture shows: an archive's or an article's code (« Gray552 », « Ijms-23-07520-g001 »). */
function isCodeName(name: string): boolean {
  return !/\p{L}{4}/u.test(name.replace(ARCHIVE_WORDS, " ")) || /^(?:gray|sobo|fig|img|dsc\w?)\s?\d+\w*$/i.test(name) || (!/\s/.test(name) && (name.match(/\d/g) ?? []).length >= 4);
}

/** « Blausen 0329 EarAnatomy InternalEar », « 2415 Histology of StomachN-fr », « Illu bronchi lungs »: a collection's number before a real name, its marks after. */
const CATALOGUED = /^(?:(Blausen) \d{4}|(?:\d{1,3} )?\d{3,4}|Illu) (?=\p{L}{3})/u;

function withoutCatalogue(name: string): string {
  const mark = name.match(CATALOGUED);
  let own = mark ? name.slice(mark[0].length) : name;
  if (mark?.[1]) own = own.replace(/(?<=\p{Ll})of(?=\p{Lu})/gu, " of ").replace(/(?<=\p{Ll})(?=\p{Lu})/gu, " ");
  own = own.replace(/[\s-](?:en|fr|eng|intl|num|numlabels)$/i, "").replace(/\s\d{5,}\s+rgb\w*$/i, "");
  if (mark) own = own.replace(/(?<=\p{Ll}{3})N$/u, "");
  // A counter: « Keloid -1 », « System-02 », « Aphtha2 » — not « COVID-19 », « interleukin 6 ».
  own = own.replace(/(?<=\p{L}{3})(?:\s+-\s*\d{1,2}|[\s-]+0\d)$/u, "").replace(/(?<=\p{Ll}{4})\d{1,2}$/u, "");
  return /\p{L}{4}/u.test(own) ? own : name;
}

/** The same thing said as a phrase: « Muscle cou » → « Muscle du cou ». */
function phraseOf(name: string, sentence: string | null): string | null {
  const said = sentence?.toLowerCase() ?? "";
  const words = name.toLowerCase().match(/\p{L}{3,}/gu) ?? [];
  return sentence && sentence.length <= 80 && !/^\d/.test(sentence) && words.length > 1 && words.every((word) => said.includes(word)) ? sentence : null;
}

/**
 * What a picture shows, in words, when its file's name does not say it: an
 * archive's code (« Gray781 », « E0007392 (CardioNetworks ECGpedia) ») or a
 * name written in one word (« Qrswide (ECG) ») gives way to its description's
 * first sentence, else to what it is filed under. A code beside a real name is
 * dropped (« PMC4608198 Shashank 2015 Long QT2 with T-wave alternans »,
 * « Koplik spots, measles 6111 lores »), so is a collection's number. Undefined
 * when the title says it all.
 */
export function readableName(title: string, description: string, categories: readonly string[] = []): string | undefined {
  let name = title
    .replace(/_/g, " ")
    .replace(/\s*\((?:[^()]*ECGpedia|ECG|crop\w*|\d+)\)/gi, "")
    .replace(/^PMC\d+\s+\p{L}+(?:\s+et al\.?)?\s+\d{4}\s+/u, "")
    .replace(/^20\d{4}\s+(?=\p{L}{4})/u, "")
    .replace(/(?<=\p{L}{4}.*?)[\s,.-]*(?:\bPHIL\s+\d+|\b[A-Z\d]*\d[A-Z\d-]*)?\s+lores$/u, "")
    .replace(/[\s-]*\bCAS[\s\d-]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  // « Femoral-triangle-diagram »: words, hyphenated for want of spaces.
  if (!/\s/.test(name) && !/-\d{2}/.test(name) && (name.match(/\p{L}{4,}/gu) ?? []).length >= 2 && name.includes("-")) name = name.replace(/-+/g, " ").trim();
  const plate = CATALOGUED.test(name);
  name = withoutCatalogue(name);
  const isCode =
    isCodeName(name) ||
    // One word (« Qrswide »), whatever letters stand beside it (« Coude fp »).
    (!plate && !/\s/.test(name.replace(ARCHIVE_WORDS, " ").replace(/(?<!\p{L})\p{L}{1,2}(?!\p{L})/gu, " ").trim())) ||
    FOREIGN_NAME.test(name) ||
    /^(?:gray|sobo|fig|img|dsc\w?)[\s\d]|\bhtml\b|\bplate \d+$|\bSTND\b|\bB\d{2}[a-z]\b/i.test(name);
  const sentence = firstSentence(description);
  const says = (isCode ? (sentence ?? (isCodeName(name) || !isMedicalTerm(name) ? filedUnder(categories) : null)) : phraseOf(name, sentence)) || name;
  if (says === title || (!/\p{L}{4}/u.test(says) && !isMedicalTerm(says))) return undefined;
  // « an eye with a contact lens » → « An eye… » (« mRNA » stays).
  return /^\p{Ll}(?:\p{Ll}|\s)/u.test(says) ? says.charAt(0).toUpperCase() + says.slice(1) : says;
}

/** A Commons page as a candidate picture, or null (missing, not an image, an icon or a work of art, a link off Wikimedia). */
function toCandidate(page: CommonsPage, rank: number): ImageCandidate | null {
  const info = page.imageinfo?.[0];
  if (!page.title || page.missing || page.invalid || !info || !info.mime || !DISPLAYABLE_MIME.has(info.mime)) return null;
  // A drawing (SVG) is as sharp at any size: its own few pixels say nothing.
  if (info.mime !== "image/svg+xml" && Math.max(info.width ?? 0, info.height ?? 0) < MIN_SOURCE_PX) return null;
  const categories = plainText(metadata(info, "Categories"), 4000);
  if (ART_OR_ICON.test(categories)) return null;
  const src = info.thumburl || info.url;
  const width = info.thumburl ? info.thumbwidth : info.width;
  const height = info.thumburl ? info.thumbheight : info.height;
  if (!src || !isWikimediaMediaUrl(src)) return null;
  const zoom = info.responsiveUrls?.["2"] ?? info.responsiveUrls?.["1.5"] ?? null;
  const image: VerifiedMedicalImage = {
    src,
    zoomSrc: zoom && isWikimediaMediaUrl(zoom) ? zoom : null,
    width: width && width > 0 ? width : null,
    height: height && height > 0 ? height : null,
    title: titleStem(page.title),
    source: "wikimedia",
    credit: plainText(metadata(info, "Artist"), 120) || null,
    license: plainText(metadata(info, "LicenseShortName"), 40) || null,
  };
  const description = plainText(metadata(info, "ImageDescription"), 1500);
  const label = readableName(image.title, description, categories.split("|"));
  if (label) image.label = label;
  else if (isCodeName(image.title)) return null;
  // Named in a language the student does not read: a photograph or a scan is told in its description's words, a diagram's labels are in that language too.
  if (FOREIGN_NAME.test(image.title) && (!label || FOREIGN_NAME.test(label) || DRAWN.test(`${description} ${categories}`))) return null;
  const text = {
    primary: `${titleStem(page.title)} ${plainText(metadata(info, "ObjectName"), 300)}`,
    full: `${description} ${categories}`,
    description,
    categories: categories.split("|"),
  };
  return { image, text, rank };
}

/** The Commons file `fileName` names (redirects followed), as a candidate, or null when it doesn't exist or isn't a medical picture. */
export async function lookupCommonsFile(fileName: string): Promise<ImageCandidate | null> {
  const pages = await queryCommons({ titles: `File:${fileName}`, redirects: "1", ...IMAGE_INFO, iiextmetadatalanguage: "en" });
  for (const page of pages) {
    const candidate = toCandidate(page, 0);
    if (candidate) return candidate;
  }
  return null;
}

/**
 * The Commons files `fileNames` name (at most 50, redirects followed), as
 * candidates in the order given — those that exist ON COMMONS and are medical
 * pictures. A Wikipedia article's own local files (non-free "fair use"
 * uploads) are not on Commons: they come back missing and are left out.
 */
export async function lookupCommonsFiles(fileNames: readonly string[], language: "en" | "fr" | "ar"): Promise<ImageCandidate[]> {
  const names = Array.from(new Set(fileNames.map((name) => name.replace(/_/g, " ").trim()).filter(Boolean))).slice(0, 50);
  if (names.length === 0) return [];
  const pages = await queryCommons({ titles: names.map((name) => `File:${name}`).join("|"), redirects: "1", ...IMAGE_INFO, iiextmetadatalanguage: language });
  const place = new Map(names.map((name, index) => [`File:${name}`.toLowerCase(), index]));
  return pages
    .map((page) => ({ page, at: place.get((page.title ?? "").toLowerCase()) ?? names.length }))
    .sort((a, b) => a.at - b.at)
    .map(({ page, at }) => toCandidate(page, at))
    .filter((candidate): candidate is ImageCandidate => candidate !== null);
}

/**
 * The files of a Commons category (« Category:Electrocardiography ») — sorted
 * by hand by Commons' editors, so on the subject by construction, and listed
 * without the search engine, which turns anonymous requests away when it is
 * busy. In the category's own (alphabetical) order.
 */
export async function listCommonsCategory(category: string, language: "en" | "fr" | "ar", results = 50): Promise<ImageCandidate[]> {
  const pages = await queryCommons({
    generator: "categorymembers",
    gcmtitle: category,
    gcmtype: "file",
    gcmlimit: String(results),
    ...IMAGE_INFO,
    iiextmetadatalanguage: language,
  });
  return pages.map((page, rank) => toCandidate(page, rank)).filter((candidate): candidate is ImageCandidate => candidate !== null);
}

/** A picture whose labels the student could not read: its title says so (« … de », « … ru », « … HUN », another script). */
export function hasForeignLabels(title: string): boolean {
  return FOREIGN_LABELS.test(title) || FOREIGN_LABELS_3.test(title) || FOREIGN_SCRIPT.test(title);
}

/** Commons pictures for search `words` (bitmaps and drawings only), in search order, labelled in English or French (or not labelled); descriptions in `language`. `page` 1, 2…: the results after those. */
export async function searchCommons(words: string, language: "en" | "fr", results = SEARCH_RESULTS, page = 0): Promise<ImageCandidate[]> {
  if (!words.trim()) return [];
  const pages = await queryCommons({
    generator: "search",
    gsrsearch: `${words} filetype:bitmap|drawing`,
    gsrnamespace: "6",
    gsrlimit: String(results),
    ...(page > 0 ? { gsroffset: String(page * results) } : {}),
    ...IMAGE_INFO,
    iiextmetadatalanguage: language,
  });
  return [...pages]
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .filter((page) => !hasForeignLabels(titleStem(page.title)))
    .map((page, rank) => toCandidate(page, rank))
    .filter((candidate): candidate is ImageCandidate => candidate !== null);
}
