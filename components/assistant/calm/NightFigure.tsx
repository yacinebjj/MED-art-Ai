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
  whenPictureDecoded,
} from "@/lib/medical-image-client";
import { FigureBlockContext, FigureRegistryContext, FigureSubjectContext } from "@/lib/medical-figure-registry";
import { useNearView } from "@/hooks/useNearView";
import { useWaitingLight } from "@/hooks/useWaitingLight";
import { cn } from "@/lib/utils";
import { MedicalImageLightbox, medicalImageCredit } from "@/components/assistant/MedicalImageLightbox";
import { useCalmReply } from "@/components/assistant/calm/reply-context";

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const noSubscription = () => () => undefined;
/** Places within a reply: block index × this + offset in the block (lib/medical-figure-registry.ts). */
const BLOCK_SPAN = 10_000_000;
/** Held this long, the picture shows as it was published. */
const HOLD_MS = 260;
/** The room kept before the picture's own proportions are known. */
const USUAL_RATIO = 3 / 2;
/** A long plate never takes the whole screen: past these proportions it is shown whole on its paper. */
const TALLEST = 0.8;
const WIDEST = 2.8;
/** A figure no picture fits closes in this long (.calm-figure[data-gone]). */
const CLOSE_MS = 340;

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
 * A picture a reply shows: only a verified one, found in an open repository
 * for this caption and the conversation's medical subject — never the link
 * the model wrote, never a picture of something else (lib/medical-image-engine.ts).
 *  - its room is kept from the start, under a soft light: nothing moves when
 *    it arrives, and it fades in once loaded and decoded;
 *  - when no picture fits, the room closes gently: no empty frame stays;
 *  - white paper is softened in dark mode instead of dazzling, and holding a
 *    finger on it shows the original at once.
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
  // Kept as it was when the figure was written: the same picture for the whole visit.
  const subjectNow = useContext(FigureSubjectContext);
  const [subject] = useState(subjectNow);
  const frameRef = useRef<HTMLSpanElement>(null);
  const near = useNearView(frameRef);
  const id = useId();
  const order = block * BLOCK_SPAN + offset;
  const [resolution, setResolution] = useState<MedicalImageResolution | null | undefined>(() => peekMedicalImage(link, caption, subject));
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
    void resolveMedicalImageInBrowser(link, caption, subject).then((result) => {
      if (!cancelled) setResolution(result);
    });
    return () => {
      cancelled = true;
    };
  }, [resolution, link, caption, subject]);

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
  // Seen earlier in this visit (a conversation reopened): it is simply there. Read before this figure marks it itself,
  // or every picture would count as seen, and none would fade in.
  const seen = useRef<{ view: string | null; before: boolean }>({ view: null, before: false });
  if (seen.current.view !== view) seen.current = { view, before: view !== null && wasMedicalImagePainted(view) };
  const still = seen.current.before;
  const light = useWaitingLight(loaded);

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
    if (view === null || imageSrc === null || loaded || !near) return;
    const wait = view === imageSrc ? MEDICAL_IMAGE_LOAD_TIMEOUT_MS.direct : MEDICAL_IMAGE_LOAD_TIMEOUT_MS.viaMedArt;
    const timer = window.setTimeout(() => giveUp(view, imageSrc), wait);
    return () => window.clearTimeout(timer);
  }, [view, imageSrc, loaded, near, giveUp]);

  useEffect(() => {
    if (image) rememberShownMedicalImage(link, image);
  }, [link, image]);

  // The frame takes its proportions once and keeps them: text already read under it never moves.
  const known = image?.width && image?.height ? Math.min(WIDEST, Math.max(TALLEST, image.width / image.height)) : null;
  const frameRatio = useRef<number | null>(null);
  if (frameRatio.current === null && (known !== null || resolution === undefined)) frameRatio.current = known ?? USUAL_RATIO;

  const shown = image ?? null;
  const label = caption || shown?.label || shown?.title || "";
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

  // Nothing fits: known from the start, there is no figure; learnt later, its room closes.
  const nothing = resolution === null || (resolution !== undefined && image === null);
  const [closed, setClosed] = useState(nothing);
  if (closed && !nothing) setClosed(false);
  useEffect(() => {
    if (!nothing || closed) return;
    const timer = window.setTimeout(() => setClosed(true), CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [nothing, closed]);
  if (nothing && closed) return null;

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
    <span role={loaded ? "figure" : undefined} aria-label={loaded ? label : undefined} aria-busy={loaded || nothing ? undefined : true} className="calm-figure" data-gone={nothing ? "" : undefined}>
      <span className="calm-figure-in">
        <span
          ref={frameRef}
          role={loaded ? "button" : undefined}
          tabIndex={loaded ? 0 : undefined}
          aria-haspopup={loaded ? "dialog" : undefined}
          aria-label={loaded ? words.enlarge(label) : undefined}
          className={cn("calm-paper", light && "calm-wait")}
          data-paper={effective}
          data-ready={loaded ? "" : undefined}
          data-still={still ? "" : undefined}
          data-idle={near ? undefined : ""}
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
          {shown && view && (near || still) && (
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
              onLoad={(event) => whenPictureDecoded(event.currentTarget, () => showPicture(view))}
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
