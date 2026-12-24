import {
  MAX_IMAGE_ALT_CHARS,
  MAX_TOPIC_CHARS,
  MEDICAL_IMAGE_API,
  MEDICAL_IMAGE_FILE_API,
  MEDICAL_IMAGE_VIEW_API,
  MEDICAL_TOPIC_IMAGE_API,
  canonicalImageSrc,
  imageFileSlug,
  isCaptionSearchUrl,
  isVerifiedMedicalImage,
  readMedicalImageResolution,
  type MedicalImageResolution,
  type VerifiedMedicalImage,
} from "@/lib/medical-images";

/**
 * The browser's side of the Copilot's medical images (lib/medical-images.ts):
 * one check per image link (app/api/assistant/medical-image), shared by every
 * reply that shows it and remembered for the rest of the visit, so a reply
 * re-rendering while it streams, or a thread reopened, asks nothing again.
 */

type Answer = MedicalImageResolution | null;

/**
 * Sent with every check and every subject: a browser, and the network's edge,
 * keep answers for a day to a week. What is asked now is judged much more
 * strictly (2026-12-23: the exact medical subject, or nothing): a new
 * parameter is a new address, so the older answers are never read again.
 */
const ANSWER_VERSION = "4";
const MAX_REMEMBERED = 500;
/** Request key → answer (null: no real picture fits). */
const answers = new Map<string, Answer>();
const inFlight = new Map<string, Promise<Answer>>();
/** Canonical link → the picture shown for it (copies of a reply: withVerifiedImages). */
const shownByLink = new Map<string, VerifiedMedicalImage | null>();
/** Pictures already painted once: shown again (a re-mounted block), they don't fade in a second time. */
const painted = new Set<string>();

/** Part of every view address (the CDN keeps pictures by address): raising it fetches every picture anew. */
const VIEW_VERSION = "1";

/**
 * Where a reply's picture is loaded from: MedArt's own address, which fetches
 * it from the repository (app/api/assistant/medical-image/view). The browser
 * never has to reach the repository itself — from some students' connections
 * it can't: on 2026-11-09 every Wikimedia host timed out there, and the
 * picture waited, invisible, under its caption and credit.
 */
export function medicalImageViewHref(src: string): string {
  return `${MEDICAL_IMAGE_VIEW_API}?${new URLSearchParams({ src, v: VIEW_VERSION }).toString()}`;
}

/**
 * How long a figure waits for its picture before trying the next address
 * (components/assistant/calm/NightFigure.tsx). MedArt's address fails fast when
 * it fails (an HTTP error), so its wait is only a safety net. The repository's
 * own address is the one that hangs: on a connection that can't reach it, the
 * request neither loads nor fails. An object, so tests can shorten the waits.
 */
export const MEDICAL_IMAGE_LOAD_TIMEOUT_MS = { viaMedArt: 45_000, direct: 15_000 };

function rememberIn<V>(map: Map<string, V>, key: string, value: V): void {
  if (!map.has(key) && map.size >= MAX_REMEMBERED) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function description(alt: string): string {
  return alt.replace(/\s+/g, " ").trim().slice(0, MAX_IMAGE_ALT_CHARS);
}

/** The conversation's subject beside a figure (lib/reply-image-topic.ts): what places « Onde P » in the ECG. */
function subjectBeside(context: string | null | undefined): string {
  return (context ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TOPIC_CHARS);
}

function requestKey(src: string, alt: string, context?: string | null): string {
  return `${canonicalImageSrc(src)}\u0000${description(alt)}\u0000${subjectBeside(context)}`;
}

/** What is already known about an image: its resolution, null (no picture fits), or undefined (not checked yet). */
export function peekMedicalImage(src: string, alt: string, context?: string | null): Answer | undefined {
  return answers.get(requestKey(src, alt, context));
}

/**
 * The verified picture (and alternatives) for a link a reply wrote, or null.
 * `context`: the conversation's medical subject, for a caption that does not
 * say medicine by itself.
 * A definite answer (found, or 404/400: nothing fits) is remembered; a
 * failure that may pass (offline, 429, a repository down) resolves null for
 * now and is asked again by the next figure that shows this link.
 */
export function resolveMedicalImageInBrowser(src: string, alt: string, context?: string | null): Promise<Answer> {
  const key = requestKey(src, alt, context);
  if (answers.has(key)) return Promise.resolve(answers.get(key) ?? null);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const params = new URLSearchParams({ src: src.trim(), alt: description(alt), v: ANSWER_VERSION });
  const beside = subjectBeside(context);
  if (beside) params.set("ctx", beside);
  const request = fetch(`${MEDICAL_IMAGE_API}?${params.toString()}`, { credentials: "same-origin" })
    .then(async (res): Promise<Answer> => {
      if (res.status === 404 || res.status === 400) {
        rememberIn(answers, key, null);
        rememberIn(shownByLink, canonicalImageSrc(src), null);
        return null;
      }
      if (!res.ok) return null;
      const resolution = readMedicalImageResolution(await res.json().catch(() => null));
      if (!resolution) return null;
      rememberIn(answers, key, resolution);
      return resolution;
    })
    .catch((): Answer => null)
    .finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

/** What a reply's pictures are asked for (lib/reply-image-topic.ts). */
export interface TopicImageRequest {
  /** Best first. */
  candidates: readonly string[];
  lang: "fr" | "en" | "ar";
  /** The medical subject beside a candidate that does not say medicine by itself. */
  context: string | null;
  /** 0 for the subject's first pictures, 1, 2… for the next ones. */
  round: number;
}

/** Subjects → their pictures, for the rest of the visit (a reply re-rendered, a thread reopened, a reply asked for while streaming: nothing asked again). */
const topicAnswers = new Map<string, Promise<VerifiedMedicalImage[]>>();
/** The same, once arrived: a block mounted again shows them at once. */
const topicKnown = new Map<string, VerifiedMedicalImage[]>();

function topicParams({ candidates, lang, context, round }: TopicImageRequest, set: "main" | "pmc"): URLSearchParams {
  const params = new URLSearchParams({ lang, v: ANSWER_VERSION });
  if (set === "pmc") params.set("set", "pmc");
  if (context) params.set("ctx", subjectBeside(context));
  if (round > 0) params.set("round", String(round));
  for (const subject of candidates) params.append("q", subject);
  return params;
}

/** A reply's topic pictures already known, or undefined. */
export function peekTopicImages(topic: TopicImageRequest, set: "main" | "pmc" = "main"): readonly VerifiedMedicalImage[] | undefined {
  return topicKnown.get(topicParams(topic, set).toString());
}

/**
 * A reply's topic pictures (app/api/assistant/medical-image/topic), or none:
 * `set` "main" (the encyclopedia, Commons, Wellcome — fast) or "pmc" (PubMed
 * Central figures — slower, asked beside it). A definite answer (found, none,
 * invalid) is remembered; a failure that may pass (offline, 429, an outage)
 * is asked again by the next reply.
 */
export function fetchTopicImages(topic: TopicImageRequest, set: "main" | "pmc" = "main"): Promise<VerifiedMedicalImage[]> {
  const params = topicParams(topic, set);
  const key = params.toString();
  const known = topicAnswers.get(key);
  if (known) return known;
  const request = fetch(`${MEDICAL_TOPIC_IMAGE_API}?${key}`, { credentials: "same-origin" })
    .then(async (res): Promise<VerifiedMedicalImage[]> => {
      if (res.status === 404 || res.status === 400) return [];
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json().catch(() => null)) as { images?: unknown } | null;
      return Array.isArray(data?.images) ? data.images.filter(isVerifiedMedicalImage).slice(0, 12) : [];
    })
    .then((images) => {
      rememberIn(topicKnown, key, images);
      return images;
    })
    .catch((): VerifiedMedicalImage[] => {
      topicAnswers.delete(key);
      return [];
    });
  rememberIn(topicAnswers, key, request);
  return request;
}

/** Brings a small tile's picture into the browser's cache while its reply is still being written: it is there when the pictures appear. */
export function preloadMedicalImageTile(src: string): void {
  const address = medicalImageViewHref(medicalImageTileSrc(src));
  if (typeof Image === "undefined" || painted.has(address)) return;
  const picture = new Image();
  picture.decoding = "async";
  picture.src = address;
}

/**
 * `done` once a loaded picture is decoded too (or can't tell): fading in a
 * picture the browser is still decoding drops frames, and shows it in two times.
 */
export function whenPictureDecoded(picture: HTMLImageElement, done: () => void): void {
  let told = false;
  const tell = () => {
    if (told) return;
    told = true;
    done();
  };
  if (typeof picture.decode !== "function") return tell();
  // An engine that never answers must not keep the picture hidden.
  window.setTimeout(tell, 1500);
  picture.decode().then(tell, tell);
}

/** The picture a figure ended up showing for `link` (after any switch to an alternative): what copies of the reply carry. */
export function rememberShownMedicalImage(link: string, image: VerifiedMedicalImage): void {
  rememberIn(shownByLink, canonicalImageSrc(link), image);
}

export function markMedicalImagePainted(src: string): void {
  if (painted.size >= MAX_REMEMBERED) painted.clear();
  painted.add(src);
}

export function wasMedicalImagePainted(src: string): boolean {
  return painted.has(src);
}

/**
 * A lighter copy of a picture for a small tile (the reply's gallery): a
 * Commons thumbnail at another standard width (500 px; Wikimedia refuses
 * others), a Wellcome IIIF picture fitted in 480 px. Anything else as is.
 */
export function medicalImageTileSrc(src: string): string {
  // Wikimedia gives its thumbnails on either host, with a query of its own behind (« …/960px-Name.png?utm_source=… »).
  if (/^https:\/\/(?:upload|thumb)\.wikimedia\.org\/[^?]+\/960px-[^/?]+(?:\?.*)?$/.test(src)) return src.replace("/960px-", "/500px-");
  if (/^https:\/\/iiif\.wellcomecollection\.org\/image\/[^/]+\/full\/!960,960\/0\/default\.jpg$/.test(src)) return src.replace("/full/!960,960/", "/full/!480,480/");
  return src;
}

/** "Télécharger": the picture's best version, saved through MedArt's own address (app/api/assistant/medical-image/file). */
export function medicalImageDownloadHref(image: VerifiedMedicalImage, caption: string): string {
  const params = new URLSearchParams({ src: image.zoomSrc ?? image.src, name: imageFileSlug(caption || image.title) });
  return `${MEDICAL_IMAGE_FILE_API}?${params.toString()}`;
}

const IMAGE_MARKDOWN = /!\[([^\]\n]*)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;

/**
 * A reply's Markdown as the student saw it, for what they take away (copy,
 * Mes notes, export): each image link the reply wrote becomes the verified
 * picture it was shown as, an image that was not shown (none fits) is left
 * out, one not checked yet stays as written.
 */
export function withVerifiedImages(markdown: string): string {
  return markdown.replace(IMAGE_MARKDOWN, (whole: string, alt: string, src: string) => {
    const shown = shownByLink.get(canonicalImageSrc(src));
    // A caption-only figure not looked up yet: its caption, never the placeholder link.
    if (shown === undefined) return isCaptionSearchUrl(src) ? (alt.trim() ? `*${alt.trim()}*` : "") : whole;
    return shown ? `![${alt}](${shown.src})` : "";
  });
}
