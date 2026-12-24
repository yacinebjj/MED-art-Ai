import { ensureAtlasPass, forgetAtlasPass } from "@/components/atlas/atlas-pass";
import { isFreeAtlas } from "@/lib/atlas-access";
import { MEDICAL_IMAGE_LOAD_TIMEOUT_MS, fetchTopicImages, medicalImageViewHref, peekTopicImages, whenPictureDecoded, type TopicImageRequest } from "@/lib/medical-image-client";
import { MEDICAL_IMAGE_SOURCE_LABELS, pictureSeries, type VerifiedMedicalImage } from "@/lib/medical-images";
import type { Board } from "./board";
import type { Rect } from "./page";
import type { TableauOp, TableauPicturePin, TableauSpeechLang } from "@/lib/ai/tableau/types";

/**
 * The board's real pictures: MedArt's own Atlas plates, and pictures of the
 * medical banks through the Copilot's strict filter (lib/medical-images.ts:
 * the exact medical subject, or nothing). Nothing is ever generated here, and
 * nothing the filter refused can be shown.
 *
 * A picture is asked for as soon as the lesson names it, long before the
 * voice reaches it: its frame goes on the board at its exact proportions, a
 * soft shimmer in it until the file is there. The same picture, or another of
 * its series, is never shown twice in a lesson.
 */

type AtlasOp = Extract<TableauOp, { op: "atlas" }>;
type ImageOp = Extract<TableauOp, { op: "image" }>;
export type PictureOp = AtlasOp | ImageOp;

export interface BoardPicture {
  id: string;
  w: number;
  h: number;
  /** Its caption, in the lesson's language ("" for none). */
  title: string;
  /** Where it comes from, under it. */
  credit: string;
  pins: TableauPicturePin[];
  atlas: boolean;
  img: HTMLImageElement;
  /** Loaded and decoded. */
  ready: boolean;
  /** A sharper file, loaded when the student looks at it closely. */
  sharp: string | null;
  sharpImg: HTMLImageElement | null;
}

interface Ask {
  op: PictureOp;
  /** "looking" until a picture is found (its size known) or none is. */
  state: "looking" | BoardPicture | null;
  /** The other pictures found for this subject, should the first one's file fail. */
  rest: VerifiedMedicalImage[];
}

export interface DeskHost {
  lang: TableauSpeechLang;
  userId: string | null;
  /** « Atlas MedArt ». */
  atlasCredit: string;
  /** A picture already on the board could not be loaded: it leaves its place. */
  failed(pic: BoardPicture): void;
}

/** A smaller file would be blurred at the size the board gives it. */
const MIN_WIDTH = 320;
const GOOD_WIDTH = 480;
/** A pause before the banks are asked again, when they did not answer at all (ms). */
const ASK_AGAIN = 6000;

/** The kind of view a subject names: a caption never promises a slide or a scan the picture is not. */
const VIEW = /histo|cyto|microscop|biops|radiogra|x-?ray|scann|tomograph|\bct\b|\birm\b|\bmri\b|[ée]chogra|ultraso|sonogra|[ée]lectro|\becg\b|\bekg\b|\beeg\b|angiogra|scintigra|endoscop|coloscop|colonoscop|frottis|smear|macroscop|autops/i;

export class PictureDesk {
  private readonly asks = new Map<string, Ask>();
  private readonly used = new Set<string>();
  private topic = "";
  private spares: VerifiedMedicalImage[] = [];
  private spareCount = 0;
  private gone = false;

  constructor(private readonly host: DeskHost) {}

  /** The lesson's subject: what a subject is looked for beside, and the pictures that replace one not found. */
  setTopic(topic: string): void {
    if (!topic || this.topic) return;
    this.topic = topic;
    void this.found({ candidates: [topic], lang: this.host.lang, context: null, round: 0 }, "main").then((images) => {
      this.spares = images.filter((image) => image.width && image.height);
    });
  }

  ask(op: PictureOp): void {
    if (this.asks.has(op.id) || this.gone) return;
    const ask: Ask = { op, state: "looking", rest: [] };
    this.asks.set(op.id, ask);
    if (op.op === "atlas") void this.atlas(ask, op);
    else void this.search(ask, op);
  }

  /** The picture of an op: undefined while it is looked for, null when there is none. */
  peek(id: string): BoardPicture | null | undefined {
    const ask = this.asks.get(id);
    return !ask || ask.state === "looking" ? undefined : ask.state;
  }

  /** Another picture of the lesson's own subject, not shown yet. */
  spare(): BoardPicture | null {
    for (;;) {
      const image = this.spares.shift();
      if (!image) return null;
      if (!this.reserve(image)) continue;
      const id = `spare${++this.spareCount}`;
      const ask: Ask = { op: { op: "image", id, subject: this.topic, en: "" }, state: "looking", rest: [] };
      this.asks.set(id, ask);
      const pic = this.open(ask, image, this.topic);
      ask.state = pic;
      return pic;
    }
  }

  /** The student looks at it closely: its sharpest file, over the first one once it is there. */
  sharpen(id: string): void {
    const pic = this.peek(id);
    if (!pic || !pic.sharp || pic.sharpImg || !pic.ready) return;
    const img = new Image();
    pic.sharpImg = img;
    img.decoding = "async";
    img.alt = "";
    img.draggable = false;
    img.onload = () =>
      whenPictureDecoded(img, () => {
        if (!this.gone && pic.img.parentElement) pic.img.after(img);
      });
    img.src = pic.sharp;
  }

  destroy(): void {
    this.gone = true;
    for (const { state } of Array.from(this.asks.values())) {
      if (!state || state === "looking") continue;
      state.img.onload = null;
      state.img.onerror = null;
    }
    this.asks.clear();
  }

  // ───────────── finding ─────────────

  private async atlas(ask: Ask, op: AtlasOp): Promise<void> {
    const slug = op.src.split("/")[2] ?? "";
    // A locked atlas is asked for with its pass, and never without the plan that opens it.
    if (!isFreeAtlas(slug) && (await ensureAtlasPass(this.host.userId)) === "free") return this.settle(ask, null);
    if (this.gone) return;
    if (this.used.has(op.src)) return this.settle(ask, null);
    this.used.add(op.src);
    const pic = this.picture(op.id, [op.src], op.title, {
      w: op.w,
      h: op.h,
      title: op.title,
      credit: this.host.atlasCredit,
      pins: op.pins,
      atlas: true,
      sharp: null,
      fail: async () => {
        // The pass may have expired on the way: asked for once more, then the file one last time.
        if (isFreeAtlas(slug)) return this.lost(ask, pic);
        forgetAtlasPass();
        if ((await ensureAtlasPass(this.host.userId)) !== "pass" || this.gone) return this.lost(ask, pic);
        load(pic.img, [op.src], (ok) => (ok ? this.arrived(pic) : this.lost(ask, pic)));
      },
    });
    this.settle(ask, pic);
  }

  /** What the filter lets through, the most lifelike first; asked once more when the banks did not answer at all. */
  private async found(request: TopicImageRequest, set: "main" | "pmc"): Promise<VerifiedMedicalImage[]> {
    let images = await fetchTopicImages(request, set);
    if (!images.length && !peekTopicImages(request, set) && !this.gone) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, ASK_AGAIN));
      if (!this.gone) images = await fetchTopicImages(request, set);
    }
    return this.gone ? [] : sorted(images);
  }

  private async search(ask: Ask, op: ImageOp): Promise<void> {
    // Its English name helps the search, unless it says less than the caption will (« histologie de l'asthme », « asthma »).
    const en = VIEW.test(op.subject) && !VIEW.test(op.en) ? "" : op.en;
    const candidates = [op.subject, en].filter((text, i, all) => text && all.indexOf(text) === i);
    const request = { candidates, lang: this.host.lang, context: this.topic || null, round: 0 };
    for (const set of ["main", "pmc"] as const) {
      const images = await this.found(request, set);
      if (this.gone) return;
      ask.rest.push(...images);
      if (this.next(ask, op.subject)) return;
    }
    this.settle(ask, null);
  }

  /** The best picture left for this subject that the board does not show yet. */
  private next(ask: Ask, title: string): boolean {
    for (;;) {
      const image = ask.rest.shift();
      if (!image) return false;
      if (!this.reserve(image)) continue;
      const pic = this.open(ask, image, title);
      // Its size is not known: the board waits for the file before it gives it a place.
      if (pic.w > 0) this.settle(ask, pic);
      else ask.state = "looking";
      return true;
    }
  }

  private open(ask: Ask, image: VerifiedMedicalImage, title: string): BoardPicture {
    const pic = this.picture(ask.op.id, [medicalImageViewHref(image.src), image.src], title || image.label || image.title, {
      w: image.width ?? 0,
      h: image.height ?? 0,
      title,
      // Some authors' names come with a paragraph on how to quote them.
      credit: [MEDICAL_IMAGE_SOURCE_LABELS[image.source], image.license, image.credit?.replace(/[\s.]*\bWhen using this image\b.*$/i, "")].filter(Boolean).join(" · "),
      pins: [],
      atlas: false,
      sharp: image.zoomSrc && image.zoomSrc !== image.src ? medicalImageViewHref(image.zoomSrc) : null,
      fail: () => this.lost(ask, pic),
    });
    return pic;
  }

  private picture(id: string, addresses: string[], alt: string, o: Omit<BoardPicture, "id" | "img" | "ready" | "sharpImg"> & { fail: () => void }): BoardPicture {
    const { fail, ...rest } = o;
    const img = new Image();
    img.decoding = "async";
    img.draggable = false;
    img.alt = alt;
    const pic: BoardPicture = { id, img, ready: false, sharpImg: null, ...rest };
    load(img, addresses, (ok) => {
      if (this.gone) return;
      if (ok) this.arrived(pic);
      else fail();
    });
    return pic;
  }

  private arrived(pic: BoardPicture): void {
    pic.ready = true;
    if (!pic.w || !pic.h) {
      pic.w = pic.img.naturalWidth;
      pic.h = pic.img.naturalHeight;
      const ask = this.asks.get(pic.id);
      if (ask && ask.state === "looking") {
        if (pic.w >= MIN_WIDTH) return this.settle(ask, pic);
        if (!this.next(ask, ask.op.op === "image" ? ask.op.subject : "")) this.settle(ask, null);
        return;
      }
    }
    const frame = pic.img.closest<HTMLElement>("[data-pic]");
    if (frame) frame.dataset.on = "true";
  }

  /** Its file never came: the next picture of the subject if the board has not placed it yet, else its place is given back. */
  private lost(ask: Ask, pic: BoardPicture): void {
    if (this.gone) return;
    if (pic.img.closest("[data-pic]")) {
      ask.state = null;
      this.host.failed(pic);
      return;
    }
    if (ask.op.op === "image" && this.next(ask, ask.op.subject)) return;
    this.settle(ask, null);
  }

  private settle(ask: Ask, state: BoardPicture | null): void {
    ask.state = state;
  }

  private taken(image: VerifiedMedicalImage): boolean {
    const series = pictureSeries(image);
    return this.used.has(image.src) || (series.length > 2 && this.used.has(series));
  }

  private reserve(image: VerifiedMedicalImage): boolean {
    if (this.taken(image)) return false;
    this.used.add(image.src);
    this.used.add(pictureSeries(image));
    return true;
  }
}

/** Pictures of figures or of a method, not of the thing itself. */
const FIGURES = /\b(?:distribution|incidence|prevalence|mortality|statistics?|chart|graph|algorithm|flow ?chart|pathways?|ladder|timeline|multilingual|scores?|map)\b/i;

/**
 * How real a picture looks, 0 first: a photograph, a scan, a microscope slide or a painted medical plate; then flat
 * colour drawings, line drawings, figures. The filter already vouches for the subject of each one.
 */
function plainness(image: VerifiedMedicalImage): number {
  const name = `${image.src} ${image.title}`;
  if (FIGURES.test(image.title)) return 3;
  if (/blausen/i.test(name)) return 0;
  if (/\.svg/i.test(name)) return 2;
  return /smart[-_ %0-9]*servier/i.test(name) ? 1 : 0;
}

/** The most lifelike first, in the filter's own order; the small ones last, those too small for the board left out. */
function sorted(images: readonly VerifiedMedicalImage[]): VerifiedMedicalImage[] {
  return images
    .map((image, i) => ({ image, i, rank: plainness(image) + (image.width !== null && image.width < GOOD_WIDTH ? 10 : 0) }))
    .filter(({ image }) => image.width === null || image.width >= MIN_WIDTH)
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(({ image }) => image);
}

/** Loads the first address that answers; `done` once the picture can be painted without a hitch. */
function load(img: HTMLImageElement, addresses: readonly string[], done: (ok: boolean) => void): void {
  let i = -1;
  let timer = 0;
  const next = (): void => {
    window.clearTimeout(timer);
    i += 1;
    if (i >= addresses.length) {
      img.onload = null;
      img.onerror = null;
      done(false);
      return;
    }
    timer = window.setTimeout(next, i === 0 ? MEDICAL_IMAGE_LOAD_TIMEOUT_MS.viaMedArt : MEDICAL_IMAGE_LOAD_TIMEOUT_MS.direct);
    img.src = addresses[i];
  };
  img.onload = () => {
    if (!img.naturalWidth) return next();
    window.clearTimeout(timer);
    whenPictureDecoded(img, () => done(true));
  };
  img.onerror = next;
  next();
}

const place = (node: HTMLElement, r: Rect): void => {
  for (const [name, value] of [["--x", r.x], ["--y", r.y], ["--w", r.w], ["--h", r.h]] as const) node.style.setProperty(name, value.toFixed(1));
};

/** Puts a picture in its frame on the page. `still`: the board is drawn again, nothing fades in a second time. */
export function mountPicture(B: Board, pic: BoardPicture, box: Rect, credit: Rect, still: boolean, enlarge: string): void {
  const { cls } = B;
  const frame = document.createElement("button");
  frame.type = "button";
  frame.className = `${cls.pic ?? "pic"}${pic.atlas ? ` ${cls.picAtlas ?? "picAtlas"}` : ""}`;
  frame.dataset.pic = pic.id;
  frame.title = enlarge;
  frame.setAttribute("aria-label", `${enlarge} : ${pic.title || pic.img.alt}`);
  frame.dataset.on = pic.ready ? (still ? "still" : "true") : "false";
  place(frame, box);
  frame.appendChild(pic.img);
  if (pic.sharpImg && pic.sharpImg.complete && pic.sharpImg.naturalWidth) frame.appendChild(pic.sharpImg);
  B.page.pictures.appendChild(frame);
  if (!pic.credit) return;
  const line = document.createElement("small");
  line.className = cls.credit ?? "credit";
  line.textContent = pic.credit;
  place(line, credit);
  B.page.pictures.appendChild(line);
}
