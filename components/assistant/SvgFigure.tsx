"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Download, Maximize2, RotateCcw, X } from "@/components/assistant/CopilotIcons";
import { useBackCloses } from "@/hooks/useBackCloses";
import { sanitizeSvg, type SanitizedSvg } from "@/lib/svg-sanitize";
import { svgMarkupOf, svgTitle } from "@/lib/svg-blocks";

/** True while the reply block holding the figure is still arriving (CalmMarkdown's last block). */
export const SvgLiveContext = createContext(false);

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const query = typeof window !== "undefined" && window.matchMedia ? window.matchMedia(REDUCED_MOTION) : null;
  if (!query) return () => undefined;
  if (query.addEventListener) {
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }
  query.addListener(onChange);
  return () => query.removeListener(onChange);
}

const prefersReducedMotion = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(REDUCED_MOTION).matches : false);
const noSubscription = () => () => undefined;

/** A lone half of a surrogate pair (a character cut in two) made a replacement mark: encodeURIComponent throws on one. */
function wellFormed(text: string): string {
  return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (unit) => (unit.length === 2 ? unit : "\uFFFD"));
}

/** The figure's sanitized drawing, or null (never a throw: a failure here would print the reply's code instead). */
function drawFigure(markup: string, reduceMotion: boolean): SanitizedSvg | null {
  try {
    return sanitizeSvg(wellFormed(markup), { reduceMotion });
  } catch {
    return null;
  }
}

/** "Cycle cardiaque : phases" → "cycle-cardiaque-phases" (the saved file's name). */
function fileName(title: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return `${slug || "schema-medart"}.svg`;
}

/** A frosted disc in the full-screen view, same as the picture viewer's (components/assistant/MedicalImageLightbox.tsx). */
export const VIEWER_CONTROL =
  "touch-target pointer-events-auto relative inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-inset ring-white/15 backdrop-blur-md transition-colors duration-200 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";

/**
 * The card of a Copilot figure — a MedArt schema (components/assistant/SchemaFigure.tsx)
 * or a drawing of an earlier reply — one with the app's cards, light or dark.
 */
export const FIGURE_FRAME =
  "copilot-figure-in not-prose my-[0.9em] w-full min-w-0 max-w-full overflow-hidden rounded-[20px] border border-slate-900/[0.08] bg-white shadow-[0_1px_2px_rgb(15_23_42/0.04),0_10px_30px_-18px_rgb(15_23_42/0.22)] dark:border-white/[0.08] dark:bg-[#14171c] dark:shadow-[0_1px_2px_rgb(0_0_0/0.5),0_18px_40px_-22px_rgb(0_0_0/0.9)]";

// `relative`: .touch-target's 44 px hit area is positioned against the button itself (app/globals.css).
export const FIGURE_CONTROL =
  "touch-target relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-white";

/**
 * A figure's head: its badge, its kind and title, then its actions. The badge
 * and the actions carry `hidden`, overridden here by their display class: a
 * copy of the reply that drops classes (the PDF export, a saved note —
 * MessageActions.replyHtml) keeps the caption's words, never its buttons.
 */
export function FigureHeader({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  return (
    <figcaption className="flex min-w-0 items-center gap-3 border-b border-slate-900/[0.06] py-2.5 pe-2 ps-3 dark:border-white/[0.07] sm:ps-4">
      <div
        hidden
        className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-[0_6px_14px_-6px_rgb(37_99_235/0.65)] ring-1 ring-inset ring-white/20"
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <rect x="8.5" y="2.75" width="7" height="5.5" rx="1.6" />
          <rect x="2.75" y="15.75" width="7" height="5.5" rx="1.6" />
          <rect x="14.25" y="15.75" width="7" height="5.5" rx="1.6" />
          <path d="M12 8.25v3.5M6.25 15.75v-2a2 2 0 0 1 2-2h7.5a2 2 0 0 1 2 2v2" />
        </svg>
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[0.6875rem] font-semibold uppercase leading-4 tracking-[0.08em] text-sky-600 dark:text-sky-400">{eyebrow}</div>
        <div dir="auto" className="line-clamp-2 text-[0.9375rem] font-semibold leading-snug text-slate-900 dark:text-zinc-50">
          {title}
        </div>
      </div>
      <div hidden className="flex shrink-0 items-center">
        {children}
      </div>
    </figcaption>
  );
}

/**
 * An SVG schema the Copilot drew (a ```svg block of its reply, see
 * lib/ai/copilot-brain.ts COPILOT_SVG_DIRECTIVE), as an interactive figure:
 *  - sanitized first (lib/svg-sanitize.ts), then shown through an <img> with a
 *    data: address, where an SVG can neither run a script nor load anything,
 *    nor reach the page's styles and ids;
 *  - on a light "paper" card in both themes (the schemas are drawn for it),
 *    full width and in proportion, never taller than most of the screen;
 *  - Agrandir opens it full screen (the browser's full screen where it has
 *    one), Télécharger .svg saves the sanitized drawing, Rejouer restarts its
 *    animation; with reduced motion asked for, it is shown still.
 * While its code is still arriving it is built out of sight (a status for
 * screen readers only), then fades in whole once its last tag is in.
 */
export function SvgFigure({ code }: { code: string }) {
  const live = useContext(SvgLiveContext);
  // Sanitizing needs the browser; the server (and hydration) render the placeholder.
  const inBrowser = useSyncExternalStore(noSubscription, () => true, () => false);
  const reduceMotion = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
  // The drawing alone, from its <svg to the </svg> that closes it (a stray wrapper or caption around it left out).
  const markup = useMemo(() => svgMarkupOf(code), [code]);
  const complete = markup !== null;
  const figure = useMemo(() => (inBrowser && markup !== null ? drawFigure(markup, reduceMotion) : null), [inBrowser, markup, reduceMotion]);
  const [replay, setReplay] = useState(0);
  const [open, setOpen] = useState(false);
  const [pannable, setPannable] = useState(false);
  const fullscreenRef = useRef(false);
  const stageObserverRef = useRef<ResizeObserver | null>(null);

  // The full-screen stage scrolls when the drawing is larger than the screen (a phone): the viewer then says so.
  const stageRef = useCallback((stage: HTMLDivElement | null) => {
    stageObserverRef.current?.disconnect();
    stageObserverRef.current = null;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() =>
      setPannable(stage.scrollWidth > stage.clientWidth + 1 || stage.scrollHeight > stage.clientHeight + 1)
    );
    observer.observe(stage);
    if (stage.firstElementChild) observer.observe(stage.firstElementChild);
    stageObserverRef.current = observer;
  }, []);

  // A changed address is a new image: that is what restarts its animation.
  const src = useMemo(() => {
    if (!figure) return null;
    try {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(replay ? `${figure.markup}<!--${replay}-->` : figure.markup)}`;
    } catch {
      return null;
    }
  }, [figure, replay]);
  const title = figure?.title || svgTitle(code) || "Schéma";

  // Leaving the browser's full screen (Échap) closes the viewer with it.
  useEffect(() => {
    if (!open) return;
    const onChange = () => {
      if (document.fullscreenElement) return;
      if (fullscreenRef.current) {
        fullscreenRef.current = false;
        setOpen(false);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [open]);

  function openViewer() {
    setOpen(true);
    const root = document.documentElement;
    if (document.fullscreenEnabled && !document.fullscreenElement && typeof root.requestFullscreen === "function") {
      root.requestFullscreen().then(
        () => {
          fullscreenRef.current = true;
        },
        () => undefined
      );
    }
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next && fullscreenRef.current) {
      fullscreenRef.current = false;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    }
  }
  useBackCloses(open, () => handleOpenChange(false));

  function download() {
    if (!figure) return;
    const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${figure.markup}\n`], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName(title);
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  if (!figure || !src) {
    if (live || (complete && !inBrowser)) {
      return (
        <span role="status" className="sr-only">
          Schéma en cours de dessin…
        </span>
      );
    }
    return (
      <p className="not-prose my-[0.6em] text-[0.8125rem] font-medium text-slate-400 dark:text-zinc-500">
        {complete ? "Ce schéma n'a pas pu être affiché." : "Schéma interrompu avant la fin."}
      </p>
    );
  }

  const ratio = `${figure.width} / ${figure.height}`;
  // Full screen: as large as the screen allows (in proportion, so the paper
  // card hugs the drawing); on a narrow or short screen (--svg-floor: 1, a
  // phone) never below the drawing's own size, where its 14-18-unit labels
  // read at 14-18 px, the stage then scrolling to pan across it.
  const viewerSize: CSSProperties = {
    aspectRatio: ratio,
    width: `max(min(100vw - var(--svg-gutter-x), (100svh - var(--svg-gutter-y) - env(safe-area-inset-top) - env(safe-area-inset-bottom)) * ${figure.width / figure.height}), calc(var(--svg-floor) * ${figure.width}px))`,
  };
  return (
    <figure className={FIGURE_FRAME}>
      <FigureHeader eyebrow="Illustration" title={title}>
        {figure.animated ? (
          <button type="button" onClick={() => setReplay((n) => n + 1)} className={FIGURE_CONTROL} title="Rejouer l'animation" aria-label="Rejouer l'animation">
            <RotateCcw className="h-[18px] w-[18px]" strokeWidth={2.1} />
          </button>
        ) : null}
        <button type="button" onClick={openViewer} className={FIGURE_CONTROL} title="Agrandir / plein écran" aria-label="Agrandir / plein écran">
          <Maximize2 className="h-[18px] w-[18px]" strokeWidth={2.1} />
        </button>
        <button type="button" onClick={download} className={FIGURE_CONTROL} title="Télécharger .svg" aria-label="Télécharger .svg">
          <Download className="h-[18px] w-[18px]" strokeWidth={2.1} />
        </button>
      </FigureHeader>
      {/* The drawing on its light paper, in both themes: it was drawn for one. */}
      <button
        type="button"
        onClick={openViewer}
        aria-label={`Agrandir le schéma : ${title}`}
        className="block w-full cursor-zoom-in p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500/60 sm:p-2.5"
      >
        <span className="block overflow-hidden rounded-[14px] bg-[#f8fafc] p-2 ring-1 ring-inset ring-slate-900/[0.05] sm:p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- a data: SVG, isolated from the page on purpose (no script, no load, no shared ids) */}
          <img
            src={src}
            alt={title}
            width={figure.width}
            height={figure.height}
            draggable={false}
            className="mx-auto block h-auto max-h-[70vh] w-full max-w-full object-contain"
            style={{ aspectRatio: ratio }}
          />
        </span>
      </button>

      <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="lightbox-overlay fixed inset-0 z-[1100] bg-black/85 backdrop-blur-xl" />
          {/* --svg-gutter-x/y: the stage's padding around the drawing (px-3 pt pb, then sm:px-12 sm:pt-20 sm:pb-16). */}
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="lightbox-content fixed inset-0 z-[1100] overflow-hidden outline-none [--svg-floor:1] [--svg-gutter-x:1.5rem] [--svg-gutter-y:7.75rem] sm:[--svg-gutter-x:6rem] sm:[--svg-gutter-y:9rem] [@media(min-width:640px)_and_(min-height:500px)]:[--svg-floor:0]"
          >
            {/* m-auto: centred while it fits, scrollable from its first edge once it does not. */}
            <div
              ref={stageRef}
              className="lightbox-stage flex h-full w-full overflow-auto overscroll-contain px-3 pb-[calc(env(safe-area-inset-bottom)+3.5rem)] pt-[calc(env(safe-area-inset-top)+4.25rem)] sm:px-12 sm:pb-16 sm:pt-20"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- same isolated data: SVG, at full size */}
              <img
                src={src}
                alt={title}
                width={figure.width}
                height={figure.height}
                draggable={false}
                className="m-auto block h-auto max-w-none shrink-0 rounded-2xl bg-[#f8fafc] shadow-2xl"
                style={viewerSize}
              />
            </div>
            <div className="lightbox-chrome pointer-events-none absolute inset-x-0 top-0 flex justify-end gap-2 px-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] sm:px-5 sm:pt-5">
              {figure.animated ? (
                <button type="button" data-lightbox-control="" onClick={() => setReplay((n) => n + 1)} aria-label="Rejouer l'animation" title="Rejouer l'animation" className={VIEWER_CONTROL}>
                  <RotateCcw className="h-5 w-5" strokeWidth={2.25} />
                </button>
              ) : null}
              <button type="button" data-lightbox-control="" onClick={download} aria-label="Télécharger .svg" title="Télécharger .svg" className={VIEWER_CONTROL}>
                <Download className="h-5 w-5" strokeWidth={2.25} />
              </button>
              <DialogPrimitive.Close data-lightbox-control="" title="Fermer" className={VIEWER_CONTROL}>
                <X className="h-5 w-5" strokeWidth={2.25} />
                <span className="sr-only">Fermer</span>
              </DialogPrimitive.Close>
            </div>
            <div className="lightbox-chrome pointer-events-none absolute inset-x-0 bottom-0 px-6 pb-[calc(env(safe-area-inset-bottom)+1rem)] text-center">
              <DialogPrimitive.Title dir="auto" className="mx-auto line-clamp-2 max-w-2xl text-[0.9375rem] font-medium leading-snug text-white/90">
                {title}
              </DialogPrimitive.Title>
              {pannable ? <p className="mt-0.5 text-[0.8125rem] text-white/60">Fais défiler pour voir tout le schéma</p> : null}
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </figure>
  );
}
