import { MAX_IMAGE_ALTERNATIVES, type MedicalImageQuery, type MedicalImageResolution, type MedicalImageSource, type VerifiedMedicalImage } from "@/lib/medical-images";
import { ImageSourceUnavailableError, type ImageCandidate } from "@/lib/medical-image-candidates";
import { captionAgrees, contradicts, frenchSearchWords, imageKind, isClinicalFigure, keyWords, relevance, searchWords, type ImageKind } from "@/lib/medical-image-relevance";
import { isUninvited, leadingMedicalWord, namesMedicine } from "@/lib/medical-domain";
import { mayTeach } from "@/lib/medical-picture-gate";
import { readWords } from "@/lib/conversation-language";
import { lookupCommonsFile, searchCommons } from "@/lib/wikimedia-commons";
import { searchOpenI } from "@/lib/open-i";
import { searchWellcome } from "@/lib/wellcome-collection";

/**
 * The Copilot's image engine (see lib/medical-images.ts): turns one image a
 * reply wrote into the best REAL picture, with up to six alternatives (the
 * reply's block of pictures, components/assistant/ReplyImages.tsx), or nothing.
 *
 *  0. For a Copilot's reply (`strict`), every picture goes through the gate
 *     (lib/medical-picture-gate.ts) whatever found it, and nothing is searched
 *     unless the figure — its caption, its file name — says medicine by
 *     itself, or the conversation does for it: « Onde P » under a file named
 *     "P_wave.svg" is looked for beside « électrocardiogramme », never alone
 *     (a bare "wave" once brought surfers and the layers of the Earth).
 *  1. The Commons file the link names, when it exists, is a medical picture
 *     and agrees with the reply's caption: the model's own choice, first; the
 *     search below runs beside that lookup and gives its alternatives, when
 *     it answers within EXACT_ALTERNATIVES_WAIT_MS. (A well-known file under
 *     an unrelated caption — an example copied into another answer — is
 *     ignored, and so is its name.)
 *  2. Otherwise the repositories that are good at that KIND of picture,
 *     searched at once with the link's words, folded to English — then with
 *     the caption's first words, folded to English (a French file name or a
 *     caption-only figure still finds an English-titled picture):
 *       diagram (schema, anatomy, mechanism) → Commons + Wellcome
 *       trace (ECG)                          → Commons + PubMed Central
 *       imaging (X-ray, CT, MRI, echo…)      → PubMed Central + Commons
 *       microscopy (histology)               → Commons + PubMed Central + Wellcome
 *     Every result must pass lib/medical-image-relevance.ts and agree with
 *     the caption; the survivors are ranked by relevance, the repository's
 *     fit for the kind, and their own search rank. Alternatives favour other
 *     repositories first: if the best picture is already shown higher up in
 *     the reply, or fails to load, the next one is different.
 *  3. Otherwise a Commons search with the reply's caption as written (French
 *     descriptions).
 *
 * Commons is the primary repository: its outage is an error (never
 * remembered, asked again later). A secondary repository down only means
 * fewer choices. Answers are kept in memory (a picture 12 h, "none" 1 h).
 */

const SOURCES_BY_KIND: Record<ImageKind, readonly MedicalImageSource[]> = {
  diagram: ["wikimedia", "wellcome"],
  trace: ["wikimedia", "pmc"],
  imaging: ["pmc", "wikimedia"],
  microscopy: ["wikimedia", "pmc", "wellcome"],
};

/**
 * How well each repository fits a kind of picture — added to a candidate's
 * relevance. Case reports (PubMed Central) are the place for real clinical
 * pictures; their histology is mostly pathology, so for a slide the teaching
 * collections (Wellcome micrographs, Commons) come first.
 */
const SOURCE_FIT: Record<ImageKind, Partial<Record<MedicalImageSource, number>>> = {
  diagram: { wikimedia: 0.2 },
  trace: { wikimedia: 0.2, pmc: 0.15 },
  imaging: { pmc: 0.3, wikimedia: 0.15 },
  microscopy: { wellcome: 0.2, wikimedia: 0.15, pmc: 0.1 },
};

/** Per place down a repository's own results. */
const RANK_PENALTY = 0.03;

const FOUND_TTL_MS = 12 * 60 * 60 * 1000;
const NOT_FOUND_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 1000;

/** A caption's subject is in its first words: the rest describes it. */
const CAPTION_QUERY_WORDS = 5;

/** How long the file a link names waits for its alternatives from the search run beside its lookup. */
const EXACT_ALTERNATIVES_WAIT_MS = 2_500;

function searchSource(source: MedicalImageSource, words: string): Promise<ImageCandidate[]> {
  if (source === "pmc") return searchOpenI(words);
  if (source === "wellcome") return searchWellcome(words);
  return searchCommons(words, "en");
}

interface ScoredImage {
  image: VerifiedMedicalImage;
  score: number;
}

/** Whether a picture may be shown at all: always for the Studio's lessons, through the gate for a Copilot's reply. */
type Gate = (candidate: ImageCandidate) => boolean;
const OPEN: Gate = () => true;

/** The Copilots' gate, in the language of the figure's caption; a study's figures (PubMed Central) only when they are a patient's. */
function gateFor(caption: string): Gate {
  const language = readWords(caption).language === "en" ? "en" : "fr";
  return (candidate) => mayTeach(candidate, language) && !contradicts(caption, candidate.text.primary) && !isUninvited(caption, { title: candidate.text.primary, categories: candidate.text.categories }) && (candidate.image.source !== "pmc" || isClinicalFigure(candidate.text));
}

/** The candidates that pass the gate and the relevance check (and agree with the reply's caption), best first, each picture once. */
function rank(candidates: ImageCandidate[], query: string, kind: ImageKind, caption: string, gate: Gate): ScoredImage[] {
  const scored: ScoredImage[] = [];
  for (const candidate of candidates) {
    if (!gate(candidate)) continue;
    const fit = relevance(query, candidate.text);
    if (fit === null || (caption && !captionAgrees(caption, candidate.text))) continue;
    scored.push({ image: candidate.image, score: fit + (SOURCE_FIT[kind][candidate.image.source] ?? 0) - RANK_PENALTY * candidate.rank });
  }
  scored.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  return scored.filter(({ image }) => (seen.has(image.src) ? false : (seen.add(image.src), true)));
}

/** A picture's title without its series number: "… fetal liver (01)" and "… fetal liver (02)" are one picture for variety's sake. */
function seriesTitle(image: VerifiedMedicalImage): string {
  return image.title
    .toLowerCase()
    .replace(/[\s_-]*(?:\(\s*\d+\s*\)|\d+)\s*$/, "")
    .trim();
}

/** `best`, then alternatives from `rest` — one from each other repository first, then the next best — never two of one series. */
function withVariety(best: VerifiedMedicalImage, rest: readonly ScoredImage[]): VerifiedMedicalImage[] {
  const chosen: VerifiedMedicalImage[] = [best];
  const sources = new Set<MedicalImageSource>([best.source]);
  const series = new Set<string>([seriesTitle(best)]);
  const take = (image: VerifiedMedicalImage) => {
    chosen.push(image);
    sources.add(image.source);
    series.add(seriesTitle(image));
  };
  for (const { image } of rest) {
    if (chosen.length > MAX_IMAGE_ALTERNATIVES) break;
    if (image.src !== best.src && !sources.has(image.source) && !series.has(seriesTitle(image))) take(image);
  }
  for (const { image } of rest) {
    if (chosen.length > MAX_IMAGE_ALTERNATIVES) break;
    if (image.src !== best.src && !chosen.includes(image) && !series.has(seriesTitle(image))) take(image);
  }
  return chosen;
}

/** The ranked survivors' best picture, then its alternatives. */
function varied(ranked: readonly ScoredImage[]): VerifiedMedicalImage[] {
  return withVariety(ranked[0].image, ranked.slice(1));
}

/** `promise`'s value, or `fallback` when it fails or takes longer than `ms`. */
function within<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}

/** Every repository, for a broad lookup (MedicalImageSearchOptions.broad). */
const ALL_SOURCES: readonly MedicalImageSource[] = ["wikimedia", "pmc", "wellcome"];

interface Search {
  kind: ImageKind;
  caption: string;
  gate: Gate;
  /** Every repository, not only those good at the kind. */
  broad: boolean;
  /** What the conversation or the caption says of medicine, searched beside words that don't. */
  anchor: string | null;
}

/**
 * The repositories good at the picture's kind (all of them when `broad`),
 * searched at once with `query` folded to English; ranked survivors. Words
 * that say no medicine (« P wave ») are searched beside the anchor — but it is
 * the words themselves the pictures are judged on.
 */
async function searchByKind(query: string, { kind, caption, gate, broad, anchor }: Search): Promise<ScoredImage[]> {
  const words = searchWords(anchor && !namesMedicine(query) ? `${query} ${anchor}` : query);
  if (!words) return [];
  const sources = broad ? ALL_SOURCES : SOURCES_BY_KIND[kind];
  const settled = await Promise.allSettled(sources.map((source) => searchSource(source, words)));
  const candidates: ImageCandidate[] = [];
  for (let index = 0; index < settled.length; index++) {
    const outcome = settled[index];
    if (outcome.status === "fulfilled") candidates.push(...outcome.value);
    else if (sources[index] === "wikimedia") throw outcome.reason;
    else console.warn(`[medical-image] ${sources[index]} indisponible, recherche poursuivie sans :`, outcome.reason instanceof Error ? outcome.reason.message : outcome.reason);
  }
  return rank(candidates, query, kind, caption, gate);
}

async function findImages(query: MedicalImageQuery, { broad = false, strict = false, context = null }: MedicalImageSearchOptions): Promise<VerifiedMedicalImage[]> {
  const kind = imageKind(`${query.keywords} ${query.alt}`);
  const gate = strict ? gateFor(query.alt) : OPEN;
  const anchor = strict ? (leadingMedicalWord(`${query.alt} . ${query.keywords}`, 1) ?? (context && namesMedicine(context) ? context : null)) : null;
  // Neither the figure nor the conversation says medicine: only the very file it names may be shown, if it is a medical one.
  const searchable = !strict || anchor !== null || namesMedicine(query.alt) || namesMedicine(query.keywords);
  const search: Search = { kind, caption: query.alt, gate, broad, anchor };
  // The model's file name is worth searching with — unless it named an existing file unrelated to its own caption.
  let fileNameSaysSomething = Boolean(query.keywords);
  // Started beside the exact lookup: needed anyway when the file doesn't exist, the file's alternatives when it does.
  const byFileName = fileNameSaysSomething && searchable ? searchByKind(query.keywords, search) : null;
  // Its failure is read below only where its answer is needed.
  byFileName?.catch(() => undefined);

  if (query.fileName) {
    const exact = await lookupCommonsFile(query.fileName);
    if (exact && gate(exact) && captionAgrees(query.alt, exact.text, 2)) {
      return withVariety(exact.image, byFileName ? await within(byFileName, EXACT_ALTERNATIVES_WAIT_MS, []) : []);
    }
    if (exact) fileNameSaysSomething = false;
  }

  if (!searchable) return [];

  if (fileNameSaysSomething && byFileName) {
    const ranked = await byFileName;
    if (ranked.length > 0) return varied(ranked);
  }

  // The reply's own caption (often French, often the only thing a caption-only figure has), folded to English.
  const captionQuery = keyWords(query.alt).slice(0, CAPTION_QUERY_WORDS).join(" ");
  if (captionQuery && (!fileNameSaysSomething || searchWords(captionQuery) !== searchWords(query.keywords))) {
    const ranked = await searchByKind(captionQuery, search);
    if (ranked.length > 0) return varied(ranked);
  }

  // Last, Commons' own French descriptions.
  const french = frenchSearchWords(query.alt);
  if (french) {
    const ranked = rank(await searchCommons(anchor && !namesMedicine(query.alt) ? `${french} ${anchor}` : french, "fr"), query.alt, kind, query.alt, gate);
    if (ranked.length > 0) return varied(ranked);
  }
  return [];
}

/** Options of one lookup. */
export interface MedicalImageSearchOptions {
  /**
   * Search every repository, not only those good at the picture's kind: a
   * Studio lesson's FreeMedImage would rather show a fitting picture from any
   * repository than none (a Wellcome anatomical plate for a diagram request,
   * a PubMed Central figure for a histology one). The relevance and caption
   * checks are the same, so a picture still has to fit.
   */
  broad?: boolean;
  /** A Copilot's reply: medical teaching pictures only (lib/medical-picture-gate.ts), and nothing searched on words that don't say medicine. */
  strict?: boolean;
  /** The conversation's subject, for a figure that doesn't say medicine by itself. */
  context?: string | null;
}

// --- Memory of answers -----------------------------------------------------------------

const answers = new Map<string, { resolution: MedicalImageResolution | null; expires: number }>();
const inFlight = new Map<string, Promise<MedicalImageResolution | null>>();

function remember(key: string, resolution: MedicalImageResolution | null): void {
  if (!answers.has(key) && answers.size >= CACHE_MAX_ENTRIES) {
    const oldest = answers.keys().next().value;
    if (oldest !== undefined) answers.delete(oldest);
  }
  answers.set(key, { resolution, expires: Date.now() + (resolution ? FOUND_TTL_MS : NOT_FOUND_TTL_MS) });
}

/**
 * The verified picture (and alternatives) for one image of a reply, or null
 * when no real picture fits. Throws ImageSourceUnavailableError when
 * Wikimedia Commons, the primary repository, is unreachable.
 */
export async function resolveMedicalImage(query: MedicalImageQuery, options: MedicalImageSearchOptions = {}): Promise<MedicalImageResolution | null> {
  const key = [query.fileName ?? "", query.keywords, query.alt, options.broad ? "broad" : "", options.strict ? `strict ${options.context ?? ""}` : ""].join("\u0000");
  const known = answers.get(key);
  if (known && known.expires > Date.now()) return known.resolution;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const lookup = findImages(query, options)
    .then((images) => {
      const resolution = images.length > 0 ? { image: images[0], alternatives: images.slice(1, 1 + MAX_IMAGE_ALTERNATIVES) } : null;
      remember(key, resolution);
      return resolution;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, lookup);
  return lookup;
}

export { ImageSourceUnavailableError };
