"use client";

import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type SyntheticEvent } from "react";
import { ChevronLeft, ChevronRight, Images } from "@/components/assistant/CopilotIcons";
import { MEDICAL_IMAGE_SOURCE_LABELS, type MedicalImageSource, type VerifiedMedicalImage } from "@/lib/medical-images";
import { MEDICAL_IMAGE_LOAD_TIMEOUT_MS, medicalImageTileSrc, medicalImageViewHref } from "@/lib/medical-image-client";
import { FigureRegistryContext } from "@/lib/medical-figure-registry";
import { MedicalImageLightbox, medicalImageCredit } from "@/components/assistant/MedicalImageLightbox";
import { useLanguage } from "@/providers/LanguageProvider";

const NO_IMAGES: readonly VerifiedMedicalImage[] = [];
const noSubscription = () => () => undefined;
/** Fewer is not a gallery; more is a wall. */
export const MIN_TILES = 2;
export const MAX_TILES = 24;

/** A tile's short repository name (the full names are under the strip, the full credit in the viewer). */
const SHORT_SOURCE: Record<MedicalImageSource, string> = {
  wikimedia: "Commons",
  pmc: "PubMed Central",
  wellcome: "Wellcome",
};

const COPY = {
  fr: { more: "Plus d'images", top: "Images", open: "Agrandir", previous: "Images précédentes", next: "Images suivantes", licence: "licences ouvertes" },
  en: { more: "More images", top: "Images", open: "Enlarge", previous: "Previous images", next: "Next images", licence: "open licences" },
} as const;

const SCROLL_BUTTON =
  "touch-target relative flex h-8 w-8 items-center justify-center rounded-full text-slate-500 ring-1 ring-inset ring-black/[0.07] transition-colors duration-150 hover:bg-black/[0.04] hover:text-slate-900 disabled:opacity-35 disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 dark:text-zinc-400 dark:ring-white/[0.09] dark:hover:bg-white/[0.06] dark:hover:text-white";

function stopPropagation(event: SyntheticEvent) {
  event.stopPropagation();
}

/** A tile's shape: the picture's own, kept between portrait and wide. */
function tileRatio(image: VerifiedMedicalImage): number {
  return image.width && image.height ? Math.min(1.6, Math.max(0.75, image.width / image.height)) : 4 / 3;
}

/**
 * The reply's other pictures (product order 2026-12-15: "ChatGPT-level
 * abundance" of medical images, with their sources): the verified
 * alternatives the reply's figures did not show (lib/medical-figure-registry.ts),
 * in a strip under the finished reply — no extra lookup, no extra model call.
 */
export const ReplyImageGallery = memo(function ReplyImageGallery({ dir }: { dir?: string }) {
  const registry = useContext(FigureRegistryContext);
  const extras = useSyncExternalStore(
    registry ? registry.subscribe : noSubscription,
    () => registry?.extras() ?? NO_IMAGES,
    () => NO_IMAGES
  );
  return <ImageStrip images={extras} dir={dir} variant="more" className="mt-5" />;
});

/**
 * A strip of verified pictures: the reply's topic pictures above it
 * (components/assistant/TopicImages.tsx, "top"), its figures' leftovers
 * under it ("more").
 *  - a light copy of each picture in its tile (medicalImageTileSrc), through
 *    MedArt's own address, loaded only as the strip brings it near;
 *  - the repository on every tile, every repository under the strip, the
 *    full credit (license, author) in the full-screen view;
 *  - a picture that fails to load leaves the strip.
 */
export const ImageStrip = memo(function ImageStrip({
  images,
  dir,
  variant,
  className,
}: {
  images: readonly VerifiedMedicalImage[];
  dir?: string;
  variant: "top" | "more";
  className?: string;
}) {
  const { language } = useLanguage();
  const copy = COPY[language === "en" ? "en" : "fr"];
  const title = copy[variant];
  const [failed, setFailed] = useState<readonly string[]>([]);
  const [viewing, setViewing] = useState<VerifiedMedicalImage | null>(null);
  const [open, setOpen] = useState(false);
  const [edges, setEdges] = useState({ start: true, end: true });
  const stripRef = useRef<HTMLDivElement>(null);

  const tiles = useMemo(() => images.filter((image) => !failed.includes(image.src)).slice(0, MAX_TILES), [images, failed]);
  const sources = useMemo(() => Array.from(new Set(tiles.map((image) => image.source))), [tiles]);
  const shown = tiles.length >= MIN_TILES;

  const giveUp = useCallback((src: string) => setFailed((previous) => (previous.includes(src) ? previous : [...previous, src])), []);

  // Which ends of the strip are reached: the arrows (desktop) say whether there is more.
  const measure = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const travelled = Math.abs(strip.scrollLeft);
    const room = strip.scrollWidth - strip.clientWidth;
    setEdges((previous) => {
      const next = { start: travelled <= 2, end: travelled >= room - 2 };
      return previous.start === next.start && previous.end === next.end ? previous : next;
    });
  }, []);
  useEffect(() => {
    const strip = stripRef.current;
    if (!shown || !strip) return;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [shown, tiles.length, measure]);

  function scrollStrip(direction: 1 | -1) {
    const strip = stripRef.current;
    if (!strip) return;
    const rtl = getComputedStyle(strip).direction === "rtl";
    strip.scrollBy({ left: direction * (rtl ? -1 : 1) * Math.max(160, strip.clientWidth * 0.82), behavior: "smooth" });
  }

  if (!shown) return null;

  return (
    <section dir={dir} aria-label={title} className={className}>
      <div className="mb-2.5 flex items-center gap-2">
        <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-500/10 text-sky-600 dark:bg-sky-400/10 dark:text-sky-300">
          <Images className="h-[15px] w-[15px]" strokeWidth={2.25} />
        </span>
        <span className="text-[14.5px] font-semibold tracking-[-0.01em] text-slate-900 dark:text-white">{title}</span>
        <span className="text-[13px] font-medium tabular-nums text-slate-400 dark:text-zinc-500">{tiles.length}</span>
        <span className="ms-auto hidden items-center gap-1.5 sm:flex">
          <button type="button" onClick={() => scrollStrip(-1)} disabled={edges.start} aria-label={copy.previous} className={SCROLL_BUTTON}>
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" strokeWidth={2.25} />
          </button>
          <button type="button" onClick={() => scrollStrip(1)} disabled={edges.end} aria-label={copy.next} className={SCROLL_BUTTON}>
            <ChevronRight className="h-4 w-4 rtl:rotate-180" strokeWidth={2.25} />
          </button>
        </span>
      </div>
      <div
        ref={stripRef}
        onScroll={measure}
        className="-mx-1 flex snap-x snap-mandatory scroll-px-1 gap-2.5 overflow-x-auto overscroll-x-contain px-1 pb-1.5 pt-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tiles.map((image) => (
          <GalleryTile
            key={image.src}
            image={image}
            label={`${copy.open} : ${image.title} (${MEDICAL_IMAGE_SOURCE_LABELS[image.source]})`}
            onOpen={() => {
              setViewing(image);
              setOpen(true);
            }}
            onFail={giveUp}
          />
        ))}
      </div>
      <p className="mt-1.5 text-[12px] leading-snug text-slate-400 dark:text-zinc-500">
        {sources.map((source) => MEDICAL_IMAGE_SOURCE_LABELS[source]).join(" · ")} · {copy.licence}
      </p>
      {/* Portaled, but React still bubbles its events through here: they stop at the gallery (as MedicalFigure's do). */}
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
          <MedicalImageLightbox key={viewing.src} image={viewing} caption={viewing.title} open={open} onOpenChange={setOpen} />
        </span>
      )}
    </section>
  );
});

/**
 * Where a tile's picture is tried, in order: the light copy through MedArt's
 * own address; the same copy straight from the repository (when the repository
 * turns MedArt's servers away — rate limits on shared cloud addresses — the
 * student's own connection usually still gets it); the usual size through
 * MedArt's address (a repository that refuses the light size).
 */
function tileAddresses(src: string): string[] {
  const light = medicalImageTileSrc(src);
  const all = [medicalImageViewHref(light), light, medicalImageViewHref(src)];
  return all.filter((address, index) => all.indexOf(address) === index);
}

function GalleryTile({ image, label, onOpen, onFail }: { image: VerifiedMedicalImage; label: string; onOpen: () => void; onFail: (src: string) => void }) {
  const addresses = useMemo(() => tileAddresses(image.src), [image.src]);
  const [step, setStep] = useState(0);
  const address = addresses[Math.min(step, addresses.length - 1)];
  const pictureRef = useRef<HTMLImageElement>(null);
  const ratio = tileRatio(image);
  const next = useCallback(() => {
    if (step + 1 < addresses.length) setStep(step + 1);
    else onFail(image.src);
  }, [step, addresses.length, onFail, image.src]);

  // The repository's own address hangs, rather than fails, on a connection that can't reach it.
  useEffect(() => {
    if (address.startsWith("/")) return;
    const timer = window.setTimeout(() => {
      const picture = pictureRef.current;
      if (!picture || !picture.complete || picture.naturalWidth === 0) next();
    }, MEDICAL_IMAGE_LOAD_TIMEOUT_MS.direct);
    return () => window.clearTimeout(timer);
  }, [address, next]);

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      title={medicalImageCredit(image)}
      style={{ aspectRatio: String(ratio) }}
      className="group relative h-[8.75rem] shrink-0 snap-start overflow-hidden rounded-[18px] bg-white ring-1 ring-inset ring-black/[0.07] transition-transform duration-200 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 dark:bg-slate-100 dark:ring-white/[0.1] sm:h-40"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a verified repository picture, served by MedArt's own image route (next/image would bill an optimisation per picture) */}
      <img
        ref={pictureRef}
        src={address}
        alt=""
        width={image.width ?? undefined}
        height={image.height ?? undefined}
        loading="lazy"
        decoding="async"
        draggable={false}
        onLoad={(event) => {
          event.currentTarget.dataset.loaded = "";
        }}
        onError={next}
        className="h-full w-full object-contain opacity-0 transition-[opacity,transform] duration-300 group-hover:scale-[1.03] data-[loaded]:opacity-100"
      />
      <span className="pointer-events-none absolute bottom-1.5 start-1.5 rounded-full bg-slate-950/65 px-2 py-[3px] text-[10.5px] font-semibold leading-none tracking-[0.01em] text-white">
        {SHORT_SOURCE[image.source]}
      </span>
    </button>
  );
}
