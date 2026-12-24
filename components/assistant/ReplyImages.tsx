"use client";

import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type SyntheticEvent } from "react";
import { ChevronLeft, ChevronRight } from "@/components/assistant/CopilotIcons";
import { MedicalImageLightbox, medicalImageCredit } from "@/components/assistant/MedicalImageLightbox";
import { useCalmReply } from "@/components/assistant/calm/reply-context";
import { scrollParent, useNearView } from "@/hooks/useNearView";
import { useWaitingLight } from "@/hooks/useWaitingLight";
import { FigureRegistryContext } from "@/lib/medical-figure-registry";
import {
  MEDICAL_IMAGE_LOAD_TIMEOUT_MS,
  fetchTopicImages,
  markMedicalImagePainted,
  medicalImageTileSrc,
  medicalImageViewHref,
  peekTopicImages,
  preloadMedicalImageTile,
  wasMedicalImagePainted,
  whenPictureDecoded,
} from "@/lib/medical-image-client";
import { MEDICAL_IMAGE_SOURCE_LABELS, isAttributionFreeLicense, pictureSeries, type MedicalImageSource, type VerifiedMedicalImage } from "@/lib/medical-images";
import { TOPIC_WINDOW, replyImageTopic, type ReplyImageTopic, type ThreadTopic } from "@/lib/reply-image-topic";
import { cn } from "@/lib/utils";

type Pictures = readonly VerifiedMedicalImage[];

const NONE: Pictures = [];
const noSubscription = () => () => undefined;
/** The encyclopedia, Commons and Wellcome answer fast; PubMed Central's figures join the end of the strip when they come. */
const SETS = ["main", "pmc"] as const;
/** More is a wall. */
const MAX_TILES = 12;
/** A reply still being written is read again every this many characters while it names no subject. */
const RECHECK_CHARS = 600;
/** The tiles in sight when the strip opens: their pictures are fetched while the reply is still being written. */
const FIRST_TILES = 4;
/** A tile's picture is loaded once the strip is this many of its own widths away. */
const REACH = 2.5;
/** A tile whose picture can't be had closes in this long (.calm-tile[data-gone]). */
const LEAVE_MS = 260;
/** The whole strip closes in this long, when none could be had (.calm-pictures). */
const CLOSE_MS = 440;

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** A repository's short name, for a picture whose licence has no short form. */
const SHORT_SOURCE: Record<MedicalImageSource, string> = { wikimedia: "Commons", pmc: "PubMed", wellcome: "Wellcome" };

/** The one small label every tile carries: « CC BY-SA », « CC0 », « Domaine public » (the full credit is in the viewer). */
function shortLicense(image: VerifiedMedicalImage, publicDomain: string): string {
  const license = image.license ?? "";
  if (/^cc[\s-]*(?:0|zero)\b/i.test(license)) return "CC0";
  if (isAttributionFreeLicense(license)) return publicDomain;
  const terms = license.match(/^CC[\s-]+(BY(?:[\s-]+(?:SA|ND|NC))*)/i);
  return terms ? `CC ${terms[1].toUpperCase().replace(/\s+/g, "-")}` : SHORT_SOURCE[image.source];
}

/** A tile's shape: the picture's own, kept between portrait and wide. Known before the picture: nothing moves when it comes. */
function tileRatio(image: VerifiedMedicalImage): number {
  return image.width && image.height ? Math.min(1.6, Math.max(0.75, image.width / image.height)) : 4 / 3;
}

const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();

function savesData(): boolean {
  return Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
}

/**
 * The reply's subject: settled as soon as its first TOPIC_WINDOW characters are
 * written, or read from a whole reply; the same either way, and kept from then on.
 */
function useReplyTopic(markdown: string, thread: ThreadTopic | null, streaming: boolean): ReplyImageTopic | null {
  const settled = useRef<ReplyImageTopic | null>(null);
  const [early, setEarly] = useState<ReplyImageTopic | null>(null);
  const nextCheck = useRef(TOPIC_WINDOW);
  useEffect(() => {
    if (!streaming || early || markdown.length < nextCheck.current) return;
    const found = replyImageTopic(markdown, thread, true);
    if (found) setEarly(found);
    else nextCheck.current = markdown.length + RECHECK_CHARS;
  }, [streaming, early, markdown, thread]);
  const whole = useMemo(() => (streaming || early ? null : replyImageTopic(markdown, thread)), [streaming, early, markdown, thread]);
  settled.current ??= early ?? whole;
  return settled.current;
}

/** What the banks have for this subject, as it comes in. */
function useTopicPictures(topic: ReplyImageTopic | null, ask: boolean, streaming: boolean): Pictures {
  const [found, setFound] = useState<Record<(typeof SETS)[number], Pictures>>(() => ({
    main: (topic && peekTopicImages(topic, "main")) ?? NONE,
    pmc: (topic && peekTopicImages(topic, "pmc")) ?? NONE,
  }));
  const writing = useRef(streaming);
  writing.current = streaming;
  useEffect(() => {
    if (!topic || !ask) return;
    let live = true;
    for (const set of SETS) {
      void fetchTopicImages(topic, set).then((images) => {
        if (!live || images.length === 0) return;
        // The reply is still being written: by its last word, its first pictures are in the browser.
        if (writing.current && !savesData()) images.slice(0, set === "main" ? FIRST_TILES : 2).forEach((image) => preloadMedicalImageTile(image.src));
        setFound((previous) => (previous[set] === images ? previous : { ...previous, [set]: images }));
      });
    }
    return () => {
      live = false;
    };
  }, [topic, ask]);
  return useMemo(() => (found.pmc.length === 0 ? found.main : [...found.main, ...found.pmc]), [found]);
}

/**
 * The reply's pictures: ONE block, after its text (product order 2026-12-23;
 * it replaces two galleries that repeated one another). Verified pictures of
 * the exact medical subject (lib/reply-image-topic.ts, lib/medical-topic-images.ts),
 * then the other good pictures its own figures found — never one a figure
 * already shows, never two versions of the same one, and nothing at all rather
 * than a picture of something else.
 *
 * They are looked for while the reply is written, so they are there with its
 * last word and nothing is pushed around. Each tile keeps the picture's true
 * proportions from the start, waits under a soft light, and fades in once the
 * picture is loaded AND decoded. An older reply asks as it comes near.
 * Outside what is copied or saved from the reply.
 */
export const ReplyImages = memo(function ReplyImages({
  markdown,
  thread,
  streaming,
  settled,
  dir,
}: {
  markdown: string;
  /** What the reply's question is about. */
  thread: ThreadTopic | null;
  streaming: boolean;
  /** Its last word is on the page. */
  settled: boolean;
  dir: "ltr" | "rtl";
}) {
  const registry = useContext(FigureRegistryContext);
  const subscribe = registry ? registry.subscribe : noSubscription;
  const extras = useSyncExternalStore(subscribe, () => registry?.extras() ?? NONE, () => NONE);
  const figures = useSyncExternalStore(subscribe, () => registry?.shown() ?? NONE, () => NONE);

  const topic = useReplyTopic(markdown, thread, streaming);
  const markerRef = useRef<HTMLSpanElement>(null);
  const near = useNearView(markerRef, streaming);
  const found = useTopicPictures(topic, near, streaming);
  const [failed, setFailed] = useState<readonly string[]>([]);
  const giveUp = useCallback((src: string) => setFailed((previous) => (previous.includes(src) ? previous : [...previous, src])), []);

  // Those already on the page keep their place; what comes later joins the end.
  const placed = useRef<readonly string[]>([]);
  const pictures = useMemo(() => {
    const taken = new Set<string>(failed);
    const isNew = (image: VerifiedMedicalImage) => {
      const series = pictureSeries(image);
      if (taken.has(image.src) || (series && taken.has(series))) return false;
      taken.add(image.src);
      if (series) taken.add(series);
      return true;
    };
    figures.forEach(isNew);
    const list = [...found, ...extras].filter(isNew);
    const place = new Map(placed.current.map((src, index) => [src, index]));
    return list
      .map((image, index) => ({ image, at: place.get(image.src) ?? place.size + index }))
      .sort((one, two) => one.at - two.at)
      .slice(0, MAX_TILES)
      .map(({ image }) => image);
  }, [found, extras, figures, failed]);

  // A picture alone beside a figure of the reply is not a gallery.
  const wanted = settled && pictures.length >= (figures.length > 0 ? 2 : 1);
  const [view, setView] = useState({ open: wanted, still: true, seen: settled });
  // There with the last word (or with a reply read again): its place is taken at once. Later, it opens gently (below).
  if (settled && !view.seen) setView({ open: wanted, still: true, seen: true });

  const boxRef = useRef<HTMLDivElement>(null);
  const keepPlace = useRef(false);
  useBrowserLayoutEffect(() => {
    if (!view.seen || view.open === wanted) return;
    const marker = markerRef.current;
    const scroller = marker ? scrollParent(marker) : null;
    // Opening above what is being read: at once, and the text stays under the student's eyes.
    const above = Boolean(wanted && marker && scroller && marker.getBoundingClientRect().top < scroller.getBoundingClientRect().top);
    keepPlace.current = above;
    setView({ open: wanted, still: above, seen: true });
  }, [wanted, view]);
  useBrowserLayoutEffect(() => {
    if (view.open) placed.current = pictures.map((image) => image.src);
    const marker = markerRef.current;
    if (!keepPlace.current || !view.open || !marker) return;
    keepPlace.current = false;
    const scroller = scrollParent(marker);
    // Where the browser keeps the reading place itself (Safari never does), there is nothing to add.
    if (!scroller || (getComputedStyle(scroller) as CSSStyleDeclaration & { overflowAnchor?: string }).overflowAnchor === "auto") return;
    scroller.scrollTop += boxRef.current?.getBoundingClientRect().height ?? 0;
  }, [view.open, pictures]);

  // What is closing is still there while it closes.
  const [there, setThere] = useState(view.open);
  if (view.open && !there) setThere(true);
  const last = useRef(pictures);
  if (view.open) last.current = pictures;
  useEffect(() => {
    if (view.open || !there) return;
    const timer = window.setTimeout(() => setThere(false), CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [view.open, there]);

  return (
    <>
      {/* One pixel tall (a zero-size target is not reported the same way by every engine), taking no room. */}
      <span ref={markerRef} aria-hidden="true" className="calm-pictures-mark" />
      <div ref={boxRef} className="calm-pictures" data-open={view.open ? "" : undefined} data-still={view.still ? "" : undefined}>
        <div>{(view.open || there) && <Strip pictures={view.open ? pictures : last.current} dir={dir} onFail={giveUp} />}</div>
      </div>
    </>
  );
});

function Strip({ pictures, dir, onFail }: { pictures: Pictures; dir: "ltr" | "rtl"; onFail: (src: string) => void }) {
  const { words } = useCalmReply();
  const stripRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  const [reach, setReach] = useState(FIRST_TILES);
  const [viewing, setViewing] = useState<VerifiedMedicalImage | null>(null);
  const [open, setOpen] = useState(false);
  const sources = useMemo(() => Array.from(new Set(pictures.map((image) => MEDICAL_IMAGE_SOURCE_LABELS[image.source]))), [pictures]);

  /** Which ends are reached (the arrows), and which tiles are close enough to load. */
  const measure = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const travelled = Math.abs(strip.scrollLeft);
    const room = strip.scrollWidth - strip.clientWidth;
    setEdges((previous) => {
      const next = { start: travelled <= 4, end: travelled >= room - 4 };
      return previous.start === next.start && previous.end === next.end ? previous : next;
    });
    const limit = travelled + strip.clientWidth * REACH;
    let count = 0;
    let far = 0;
    for (const tile of Array.from(strip.children)) {
      if (far > limit) break;
      far += tile.getBoundingClientRect().width;
      count++;
    }
    setReach((previous) => Math.max(previous, count));
  }, []);
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    if (typeof ResizeObserver === "undefined") return measure();
    // It reports once as it starts, when the page has been laid out: measuring here too would lay it out twice.
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [pictures.length, measure]);

  function move(direction: 1 | -1) {
    const strip = stripRef.current;
    strip?.scrollBy({ left: direction * (getComputedStyle(strip).direction === "rtl" ? -1 : 1) * Math.max(160, strip.clientWidth * 0.8), behavior: "smooth" });
  }
  const show = useCallback((image: VerifiedMedicalImage) => {
    setViewing(image);
    setOpen(true);
  }, []);

  return (
    <section dir={dir} aria-label={words.pictures}>
      <div className="calm-pictures-head">
        <span>{words.pictures}</span>
        <small>{pictures.length}</small>
        {!(edges.start && edges.end) && (
          <span className="calm-pictures-moves">
            <button type="button" onClick={() => move(-1)} disabled={edges.start} aria-label={words.previousPictures}>
              <ChevronLeft strokeWidth={2} />
            </button>
            <button type="button" onClick={() => move(1)} disabled={edges.end} aria-label={words.nextPictures}>
              <ChevronRight strokeWidth={2} />
            </button>
          </span>
        )}
      </div>
      <div ref={stripRef} className="calm-strip" onScroll={measure}>
        {pictures.map((image, index) => (
          <Tile key={image.src} image={image} index={index} load={index < reach} badge={shortLicense(image, words.publicDomain)} label={words.enlarge(image.label ?? image.title)} onOpen={show} onFail={onFail} />
        ))}
      </div>
      <p className="calm-pictures-from">
        {sources.join(" · ")} · {words.openLicences}
      </p>
      {/* Portaled, but React still bubbles its events through here: they stop at the pictures (as a figure's do). */}
      {viewing && (
        <span
          onClick={stopPropagation}
          onKeyDown={stopPropagation}
          onPointerDown={stopPropagation}
          onPointerMove={stopPropagation}
          onPointerUp={stopPropagation}
          onTouchStart={stopPropagation}
          onTouchMove={stopPropagation}
          onWheel={stopPropagation}
          className="contents"
        >
          <MedicalImageLightbox key={viewing.src} image={viewing} caption={viewing.label ?? viewing.title} open={open} onOpenChange={setOpen} />
        </span>
      )}
    </section>
  );
}

/**
 * Where a tile's picture is tried, in order: the light copy through MedArt's
 * own address; the same copy straight from the repository (when the repository
 * turns MedArt's servers away — rate limits on shared cloud addresses — the
 * student's own connection usually still gets it); the usual size through
 * MedArt's address (a repository that refuses the light size).
 */
function tileAddresses(src: string): string[] {
  const light = medicalImageTileSrc(src);
  return Array.from(new Set([medicalImageViewHref(light), light, medicalImageViewHref(src)]));
}

const Tile = memo(function Tile({
  image,
  index,
  load,
  badge,
  label,
  onOpen,
  onFail,
}: {
  image: VerifiedMedicalImage;
  index: number;
  /** The strip has brought it near. */
  load: boolean;
  badge: string;
  label: string;
  onOpen: (image: VerifiedMedicalImage) => void;
  onFail: (src: string) => void;
}) {
  const addresses = useMemo(() => tileAddresses(image.src), [image.src]);
  // Seen before in this visit: it is simply there.
  const [still] = useState(() => wasMedicalImagePainted(addresses[0]));
  const [ready, setReady] = useState(still);
  const [step, setStep] = useState(0);
  const address = addresses[step];
  const gone = address === undefined;
  const pictureRef = useRef<HTMLImageElement>(null);
  const next = useCallback(() => setStep((current) => current + 1), []);
  const light = useWaitingLight(ready || gone);

  // The repository's own address hangs, rather than fails, on a connection that can't reach it.
  useEffect(() => {
    if (!load || !address || address.startsWith("/")) return;
    const timer = window.setTimeout(() => {
      const picture = pictureRef.current;
      if (!picture || !picture.complete || picture.naturalWidth === 0) next();
    }, MEDICAL_IMAGE_LOAD_TIMEOUT_MS.direct);
    return () => window.clearTimeout(timer);
  }, [load, address, next]);
  useEffect(() => {
    if (!gone) return;
    const timer = window.setTimeout(() => onFail(image.src), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [gone, image.src, onFail]);

  return (
    <button
      type="button"
      onClick={() => onOpen(image)}
      aria-label={label}
      title={`${image.label ?? image.title}\n${medicalImageCredit(image)}`}
      disabled={gone}
      className={cn("calm-tile", light && "calm-wait")}
      data-ready={ready ? "" : undefined}
      data-still={still ? "" : undefined}
      data-idle={load ? undefined : ""}
      data-gone={gone ? "" : undefined}
      style={{ "--r": tileRatio(image).toFixed(4), "--i": Math.min(index, FIRST_TILES) } as CSSProperties}
    >
      {(load || still) && address && (
        // eslint-disable-next-line @next/next/no-img-element -- a verified repository picture, served by MedArt's own image route (next/image would bill an optimisation per picture)
        <img
          ref={pictureRef}
          src={address}
          alt=""
          width={image.width ?? undefined}
          height={image.height ?? undefined}
          decoding="async"
          draggable={false}
          onLoad={(event) =>
            whenPictureDecoded(event.currentTarget, () => {
              markMedicalImagePainted(address);
              setReady(true);
            })
          }
          onError={next}
        />
      )}
      <span aria-hidden="true">{badge}</span>
    </button>
  );
});
