"use client";

import { memo, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type SyntheticEvent } from "react";
import { MAX_IMAGE_SRC_CHARS, type MedicalImageResolution, type VerifiedMedicalImage } from "@/lib/medical-images";
import {
  MEDICAL_IMAGE_LOAD_TIMEOUT_MS,
  markMedicalImagePainted,
  medicalImageViewHref,
  peekMedicalImage,
  rememberShownMedicalImage,
  resolveMedicalImageInBrowser,
  wasMedicalImagePainted,
} from "@/lib/medical-image-client";
import { FigureBlockContext, FigureRegistryContext } from "@/lib/medical-figure-registry";
import { MedicalImageLightbox, medicalImageCredit } from "@/components/assistant/MedicalImageLightbox";
import { useCalmReply } from "@/components/assistant/calm/reply-context";

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const noSubscription = () => () => undefined;
/** Places within a reply: block index × this + offset in the block (as MedicalFigure). */
const BLOCK_SPAN = 10_000_000;
/** Held this long, the picture shows as it was published. */
const HOLD_MS = 260;
/** The room kept before the picture's own proportions are known. */
const USUAL_RATIO = 3 / 2;

type Paper = "night" | "paper" | "invert" | "original";
const PAPERS: Paper[] = ["night", "paper", "invert", "original"];
/** Only a drawn trace can be inverted: a photograph or an X-ray inverted would lie. */
const TRACE = /\b(ecg|eeg|emg|électrocardiogramme|electrocardiogram|ekg|tracé|trace|courbe|curve|schéma|schema|diagram|diagramme)/i;

const PAPER_KEY = "medart-copilot-paper";
let remembered: Paper | null = null;
const paperListeners = new Set<() => void>();
function readPaper(): Paper {
  if (remembered) return remembered;
  try {
    const saved = window.localStorage.getItem(PAPER_KEY);
    if (saved && (PAPERS as string[]).includes(saved)) remembered = saved as Paper;
  } catch {
    // Storage unavailable: the choice holds for this visit.
  }
  return remembered ?? "night";
}
function writePaper(paper: Paper) {
  remembered = paper;
  try {
    window.localStorage.setItem(PAPER_KEY, paper);
  } catch {
    // Idem.
  }
  paperListeners.forEach((listener) => listener());
}
const subscribePaper = (listener: () => void) => {
  paperListeners.add(listener);
  return () => {
    paperListeners.delete(listener);
  };
};

const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();

/**
 * A picture a reply shows: the same verified source, the same checks and the
 * same fallbacks as MedicalFigure (shown only if an open repository has it,
 * never the link the model wrote), with three differences for reading at
 * night: its room is kept at its true proportions, so nothing moves when it
 * arrives; white paper is softened in dark mode instead of dazzling; holding
 * a finger on it shows the original at once.
 */
export const NightFigure = memo(function NightFigure({ src, alt, offset = 0 }: { src?: string; alt?: string; offset?: number }) {
  const link = typeof src === "string" ? src.trim() : "";
  const caption = (alt ?? "").replace(/\s+/g, " ").trim();
  if (!/^https?:\/\//i.test(link) || link.length > MAX_IMAGE_SRC_CHARS) return null;
  return <Resolved key={`${link}\u0000${caption}`} link={link} caption={caption} offset={offset} />;
});

function Resolved({ link, caption, offset }: { link: string; caption: string; offset: number }) {
  const { words } = useCalmReply();
  const registry = useContext(FigureRegistryContext);
  const block = useContext(FigureBlockContext);
  const id = useId();
  const order = block * BLOCK_SPAN + offset;
  const [resolution, setResolution] = useState<MedicalImageResolution | null | undefined>(() => peekMedicalImage(link, caption));
  const [failed, setFailed] = useState<readonly string[]>([]);
  const [directOnly, setDirectOnly] = useState<readonly string[]>([]);
  const [loadedView, setLoadedView] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [held, setHeld] = useState(false);
  const paper = useSyncExternalStore(subscribePaper, readPaper, () => "night" as Paper);
  const pictureRef = useRef<HTMLImageElement>(null);
  const hold = useRef<{ timer: number; x: number; y: number; held: boolean } | null>(null);

  useEffect(() => {
    if (resolution !== undefined) return;
    let cancelled = false;
    void resolveMedicalImageInBrowser(link, caption).then((result) => {
      if (!cancelled) setResolution(result);
    });
    return () => {
      cancelled = true;
    };
  }, [resolution, link, caption]);

  const candidates = useMemo(
    () => (resolution ? [resolution.image, ...resolution.alternatives].filter((candidate) => !failed.includes(candidate.src)) : []),
    [resolution, failed]
  );

  useBrowserLayoutEffect(() => {
    if (!registry) return;
    if (candidates.length > 0) registry.register(id, order, candidates);
    else registry.unregister(id);
  }, [registry, id, order, candidates]);
  useEffect(() => () => registry?.unregister(id), [registry, id]);

  const assigned = useSyncExternalStore(
    registry ? registry.subscribe : noSubscription,
    () => (registry ? registry.chosen(id) : undefined),
    () => undefined
  );

  let image: VerifiedMedicalImage | null | undefined;
  if (!registry) image = candidates[0] ?? null;
  else if (candidates.length === 0) image = null;
  else if (assigned === undefined) image = undefined;
  else image = assigned === null ? null : (candidates.find((candidate) => candidate.src === assigned) ?? null);

  const imageSrc = image ? image.src : null;
  const view = imageSrc === null ? null : directOnly.includes(imageSrc) ? imageSrc : medicalImageViewHref(imageSrc);
  const loaded = view !== null && loadedView === view;

  const showPicture = useCallback((address: string) => {
    markMedicalImagePainted(address);
    setLoadedView(address);
  }, []);
  const giveUp = useCallback((address: string, src: string) => {
    if (address === src) setFailed((previous) => (previous.includes(src) ? previous : [...previous, src]));
    else setDirectOnly((previous) => (previous.includes(src) ? previous : [...previous, src]));
  }, []);

  useBrowserLayoutEffect(() => {
    const picture = pictureRef.current;
    if (view !== null && picture?.complete && picture.naturalWidth > 0) showPicture(view);
  }, [view, showPicture]);

  useEffect(() => {
    if (view === null || imageSrc === null || loaded) return;
    const wait = view === imageSrc ? MEDICAL_IMAGE_LOAD_TIMEOUT_MS.direct : MEDICAL_IMAGE_LOAD_TIMEOUT_MS.viaMedArt;
    const timer = window.setTimeout(() => giveUp(view, imageSrc), wait);
    return () => window.clearTimeout(timer);
  }, [view, imageSrc, loaded, giveUp]);

  useEffect(() => {
    if (image) rememberShownMedicalImage(link, image);
  }, [link, image]);

  // The frame takes its proportions once and keeps them: text already read under it never moves.
  const known = image?.width && image?.height ? image.width / image.height : null;
  const frameRatio = useRef<number | null>(null);
  if (frameRatio.current === null && (known !== null || resolution === undefined)) frameRatio.current = known ?? USUAL_RATIO;

  const shown = image ?? null;
  const label = caption || shown?.title || "";
  const trace = TRACE.test(`${caption} ${shown?.title ?? ""}`);
  const effective: Paper = paper === "invert" && !trace ? "night" : paper;

  // The full-screen viewer lives on <body> and is shared with the course workspace:
  // the page tells it which paper this picture is read on.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.setAttribute("data-calm-paper", effective);
    return () => root.removeAttribute("data-calm-paper");
  }, [open, effective]);

  if (resolution === null || (resolution !== undefined && image === null)) return null;

  const names: Record<Paper, string> = { night: words.paperNight, paper: words.paperPaper, invert: words.paperInvert, original: words.paperOriginal };
  const nextPaper = () => {
    const choices = trace ? PAPERS : PAPERS.filter((item) => item !== "invert");
    writePaper(choices[(choices.indexOf(effective) + 1) % choices.length]);
  };

  const endHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    if (held) setHeld(false);
  };

  return (
    <span role={loaded ? "figure" : undefined} aria-label={loaded ? label : undefined} className="calm-figure">
      <span
        role={loaded ? "button" : undefined}
        tabIndex={loaded ? 0 : undefined}
        aria-haspopup={loaded ? "dialog" : undefined}
        aria-label={loaded ? `Agrandir l'image : ${label}` : undefined}
        className="calm-paper"
        data-paper={effective}
        data-ready={loaded ? "" : undefined}
        data-still={loaded && view && wasMedicalImagePainted(view) ? "" : undefined}
        data-held={held ? "" : undefined}
        style={{ aspectRatio: String(frameRatio.current ?? USUAL_RATIO) }}
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (!loaded || event.button !== 0) return;
          hold.current = {
            x: event.clientX,
            y: event.clientY,
            held: false,
            timer: window.setTimeout(() => {
              if (hold.current) hold.current.held = true;
              setHeld(true);
            }, HOLD_MS),
          };
        }}
        onPointerMove={(event) => {
          if (hold.current && Math.hypot(event.clientX - hold.current.x, event.clientY - hold.current.y) > 9) endHold();
        }}
        onPointerUp={endHold}
        onPointerCancel={endHold}
        onPointerLeave={endHold}
        onClick={() => {
          // A held picture showed its original: letting go isn't a tap.
          if (loaded && !hold.current?.held) setOpen(true);
          hold.current = null;
        }}
        onKeyDown={(event) => {
          if (loaded && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {shown && view && (
          // eslint-disable-next-line @next/next/no-img-element -- a verified repository picture, served by MedArt's own image route
          <img
            key={view}
            ref={pictureRef}
            src={view}
            width={shown.width ?? undefined}
            height={shown.height ?? undefined}
            alt={label}
            decoding="async"
            draggable={false}
            onLoad={() => showPicture(view)}
            onError={() => giveUp(view, shown.src)}
          />
        )}
      </span>
      <span dir="auto" className="calm-figure-cap">
        <span>
          {caption && <b>{caption}</b>}
          {shown && loaded ? medicalImageCredit(shown) : "\u00a0"}
        </span>
        {loaded && (
          <button type="button" data-ui="" className="calm-figure-mode" onClick={nextPaper}>
            {names[effective]}
          </button>
        )}
      </span>
      {loaded && shown && (
        <span
          data-ui=""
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
          <MedicalImageLightbox key={shown.src} image={shown} caption={caption} open={open} onOpenChange={setOpen} />
        </span>
      )}
    </span>
  );
}
