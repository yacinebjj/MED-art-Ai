"use client";

import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Download, Maximize2, X } from "@/components/assistant/CopilotIcons";
import { FIGURE_CONTROL, FIGURE_FRAME, FigureHeader, SvgLiveContext, VIEWER_CONTROL } from "@/components/assistant/SvgFigure";
import { useBackCloses } from "@/hooks/useBackCloses";
import { SCHEMA_FONT, parseSchema, type Measure, type SchemaTheme } from "@/lib/medart-schema";
import { estimateWidth, renderSchema, schemaAlt, schemaEyebrow } from "@/lib/medart-schema-drawing";
import { parseVisual, renderVisual, visualAlt, visualEyebrow } from "@/lib/medart-visuals";

const noSubscription = () => () => undefined;

let canvasContext: CanvasRenderingContext2D | null | undefined;
const textWidths = new Map<string, number>();

/** A text's width in the drawing's own font: measured by a canvas, which resolves system-ui as the image does (estimated where no canvas can). */
const measure: Measure = (text, size, weight) => {
  const key = `${weight} ${size} ${text}`;
  const known = textWidths.get(key);
  if (known !== undefined) return known;
  if (canvasContext === undefined) {
    try {
      canvasContext = document.createElement("canvas").getContext("2d");
    } catch {
      canvasContext = null;
    }
  }
  let width = estimateWidth(text, size, weight);
  if (canvasContext) {
    canvasContext.font = `${weight} ${size}px ${SCHEMA_FONT}`;
    // A font the canvas could not read leaves it on its default (10px sans-serif): the estimate then stands.
    if (canvasContext.font.indexOf(`${size}px`) !== -1) width = canvasContext.measureText(text).width;
  }
  if (textWidths.size > 4000) textWidths.clear();
  textWidths.set(key, width);
  return width;
};

function svgSource(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** "Régulation de la glycémie" → "regulation-de-la-glycemie" (the saved file's name). */
function fileStem(title: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return slug || "schema-medart";
}

function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** The title of a schema whose block is still arriving (its JSON not whole yet), once it is written. */
function arrivingTitle(code: string): string {
  const match = /"title"\s*:\s*"((?:[^"\\\n]|\\.)*)"/.exec(code);
  if (!match) return "";
  try {
    return (JSON.parse(`"${match[1]}"`) as string).replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim().slice(0, 110);
  } catch {
    return "";
  }
}

/**
 * What a block draws: a schema (its logic, lib/medart-schema.ts) or a realistic
 * visual (an ECG, a curve: lib/medart-visuals), with one frame, viewer and download.
 */
interface Drawable {
  title: string;
  note: string;
  english: boolean;
  eyebrow: string;
  alt: string;
  draw: (width: number, theme: SchemaTheme, framed?: boolean) => { svg: string; width: number; height: number };
}

function drawableOf(code: string): Drawable | null {
  const visual = parseVisual(code);
  if (visual) {
    const english = visual.lang === "en";
    return {
      title: visual.title,
      note: visual.note,
      english,
      eyebrow: `${english ? "Visual" : "Visuel"} · ${visualEyebrow(visual)}`,
      alt: visualAlt(visual),
      draw: (width, theme, framed) => renderVisual(visual, { width, theme, measure, framed }),
    };
  }
  const schema = parseSchema(code);
  if (!schema) return null;
  const english = schema.lang === "en";
  return {
    title: schema.title,
    note: schema.note,
    english,
    eyebrow: `${english ? "Diagram" : "Schéma"} · ${schemaEyebrow(schema)}`,
    alt: schemaAlt(schema),
    draw: (width, theme, framed) => renderSchema(schema, { width, theme, measure, framed }),
  };
}

/** The figure as a picture to keep: light, titled and signed, at twice its size (a PNG; its SVG where no canvas can make one). */
async function saveDrawing(figure: Drawable): Promise<void> {
  const drawing = figure.draw(880, "light", true);
  const stem = fileStem(figure.title);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("image"));
      image.src = svgSource(drawing.svg);
    });
    const board = document.createElement("canvas");
    board.width = drawing.width * 2;
    board.height = drawing.height * 2;
    const context = board.getContext("2d");
    if (!context) throw new Error("canvas");
    context.scale(2, 2);
    context.drawImage(image, 0, 0, drawing.width, drawing.height);
    const png = await new Promise<Blob | null>((resolve) => board.toBlob(resolve, "image/png"));
    if (!png) throw new Error("png");
    saveFile(png, `${stem}.png`);
  } catch {
    saveFile(new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${drawing.svg}\n`], { type: "image/svg+xml" }), `${stem}.svg`);
  }
}

/**
 * A MedArt schema (a ```medart-schema block of a Copilot reply: its
 * structure as JSON, see lib/medart-schema.ts), drawn as a figure:
 *  - laid out for the very width it is shown at, again when that width
 *    changes: its words read at their true size, on a phone too;
 *  - in the light and the dark theme alike, by CSS (both drawings are there,
 *    one shown); a copy of the reply without classes (the PDF export, a saved
 *    note — MessageActions.replyHtml) keeps the light one alone;
 *  - shown through an <img> with a data: address, isolated from the page;
 *  - Agrandir opens it full screen (the browser's full screen where it has
 *    one), Télécharger saves it as a picture, titled and signed.
 * While its block is still arriving, its frame shows (its title as soon as
 * it is written) over a quiet placeholder; the drawing then fades in whole.
 */
export function SchemaFigure({ code }: { code: string }) {
  const live = useContext(SvgLiveContext);
  const inBrowser = useSyncExternalStore(noSubscription, () => true, () => false);
  const figure = useMemo(() => drawableOf(code), [code]);
  // Mounted while its block was still arriving: the drawing fades in once it is whole.
  const [arriving] = useState(() => live && !figure);
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState(false);
  const [pannable, setPannable] = useState(false);
  const fullscreenRef = useRef(false);
  const bodyObserverRef = useRef<ResizeObserver | null>(null);
  const stageObserverRef = useRef<ResizeObserver | null>(null);

  // The width the drawing is laid out for; a change of a few pixels (a scroll bar) only scales it.
  const bodyRef = useCallback((body: HTMLDivElement | null) => {
    bodyObserverRef.current?.disconnect();
    bodyObserverRef.current = null;
    if (!body) return;
    const update = () => {
      const next = Math.floor(body.clientWidth);
      if (next > 0) setWidth((current) => (!current || Math.abs(next - current) >= 24 ? next : current));
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(body);
    bodyObserverRef.current = observer;
  }, []);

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

  // Both themes' drawings (never a throw: a failure here would print the reply's code instead).
  const drawn = useMemo(() => {
    if (!figure || !inBrowser || width <= 0) return null;
    try {
      const light = figure.draw(width, "light");
      const dark = figure.draw(width, "dark");
      return { width: light.width, height: light.height, light: svgSource(light.svg), dark: svgSource(dark.svg) };
    } catch {
      return null;
    }
  }, [figure, inBrowser, width]);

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
    if (figure) void saveDrawing(figure).catch(() => undefined);
  }

  if (!figure && live) {
    const english = /"lang"\s*:\s*"en"/.test(code);
    const visual = /"type"\s*:\s*"(?:ecg|ekg|graph|curve|courbe)"/i.test(code);
    const eyebrow = visual ? (english ? "Visual" : "Visuel") : english ? "Diagram" : "Schéma";
    const waiting = visual ? (english ? "Drawing the figure…" : "Figure en cours de dessin…") : english ? "Drawing the diagram…" : "Schéma en cours de dessin…";
    return (
      <figure className={FIGURE_FRAME} aria-busy="true">
        <FigureHeader eyebrow={eyebrow} title={arrivingTitle(code) || waiting}>
          {null}
        </FigureHeader>
        <div ref={bodyRef} className="relative">
          <div aria-hidden="true" className="m-3 h-40 animate-pulse rounded-[14px] bg-slate-900/[0.04] motion-reduce:animate-none dark:bg-white/[0.05] sm:m-4" />
        </div>
      </figure>
    );
  }

  if (!figure || (inBrowser && width > 0 && !drawn)) {
    return <p className="not-prose my-[0.6em] text-[0.8125rem] font-medium text-slate-400 dark:text-zinc-500">Ce schéma n&apos;a pas pu être affiché.</p>;
  }

  const { english, alt } = figure;
  const ratio = drawn ? drawn.width / drawn.height : 1;
  // A copy without styles (the PDF export) shows the light drawing at most 560 px wide: within its page's figure.
  const copyWidth = drawn ? Math.min(drawn.width, 560) : 0;
  const copyHeight = Math.round(copyWidth / ratio);
  // Full screen: up to half as large again where the screen allows it, never below its own size on a
  // phone (--svg-floor: 1) nor below it when taller than the screen: the stage then scrolls.
  const viewerSize: CSSProperties | undefined = drawn
    ? {
        aspectRatio: `${drawn.width} / ${drawn.height}`,
        width: `max(min(100vw - var(--svg-gutter-x), ${Math.round(drawn.width * 1.5)}px, max((100svh - var(--svg-gutter-y) - env(safe-area-inset-top) - env(safe-area-inset-bottom)) * ${ratio}, ${drawn.width}px)), calc(var(--svg-floor) * ${drawn.width}px))`,
      }
    : undefined;

  return (
    <figure className={FIGURE_FRAME}>
      <FigureHeader eyebrow={figure.eyebrow} title={figure.title}>
        <button type="button" onClick={openViewer} className={FIGURE_CONTROL} title="Agrandir / plein écran" aria-label="Agrandir / plein écran">
          <Maximize2 className="h-[18px] w-[18px]" strokeWidth={2.1} />
        </button>
        <button type="button" onClick={download} className={FIGURE_CONTROL} title="Télécharger l'image" aria-label="Télécharger l'image">
          <Download className="h-[18px] w-[18px]" strokeWidth={2.1} />
        </button>
      </FigureHeader>
      <div ref={bodyRef} className="relative">
        {drawn ? (
          <>
            {/* One description for both themes' drawings (a saved note, which keeps no picture, then shows none twice). */}
            <span role="img" aria-label={alt} className={arriving ? "copilot-figure-in block" : "block"}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a data: SVG drawn here, isolated from the page on purpose */}
              <img src={drawn.light} alt="" width={copyWidth} height={copyHeight} draggable={false} className="block h-auto w-full dark:hidden" style={{ aspectRatio: `${drawn.width} / ${drawn.height}` }} />
              {/* eslint-disable-next-line @next/next/no-img-element -- the same drawing in the dark palette; `hidden` keeps it out of a copy without classes */}
              <img src={drawn.dark} alt="" width={copyWidth} height={copyHeight} draggable={false} hidden className="h-auto w-full dark:block" style={{ aspectRatio: `${drawn.width} / ${drawn.height}` }} />
            </span>
            <button
              type="button"
              hidden
              onClick={openViewer}
              aria-label={`Agrandir le schéma : ${figure.title}`}
              className="absolute inset-0 block h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500/60"
            />
          </>
        ) : (
          <div aria-hidden="true" className="h-40" />
        )}
      </div>
      {figure.note ? (
        <p dir="auto" className="border-t border-slate-900/[0.06] px-4 py-3 text-[0.8125rem] leading-relaxed text-slate-600 dark:border-white/[0.07] dark:text-zinc-400">
          <span className="font-semibold text-slate-900 dark:text-zinc-100">{english ? "Key point" : "À retenir"} · </span>
          {figure.note}
        </p>
      ) : null}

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
              {drawn ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- same isolated data: SVG, at full size */}
                  <img src={drawn.light} alt={alt} width={drawn.width} height={drawn.height} draggable={false} className="m-auto block h-auto max-w-none shrink-0 rounded-2xl shadow-2xl dark:hidden" style={viewerSize} />
                  {/* eslint-disable-next-line @next/next/no-img-element -- its dark palette */}
                  <img src={drawn.dark} alt={alt} width={drawn.width} height={drawn.height} draggable={false} className="m-auto hidden h-auto max-w-none shrink-0 rounded-2xl shadow-2xl ring-1 ring-white/10 dark:block" style={viewerSize} />
                </>
              ) : null}
            </div>
            <div className="lightbox-chrome pointer-events-none absolute inset-x-0 top-0 flex justify-end gap-2 px-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] sm:px-5 sm:pt-5">
              <button type="button" data-lightbox-control="" onClick={download} aria-label="Télécharger l'image" title="Télécharger l'image" className={VIEWER_CONTROL}>
                <Download className="h-5 w-5" strokeWidth={2.25} />
              </button>
              <DialogPrimitive.Close data-lightbox-control="" title="Fermer" className={VIEWER_CONTROL}>
                <X className="h-5 w-5" strokeWidth={2.25} />
                <span className="sr-only">Fermer</span>
              </DialogPrimitive.Close>
            </div>
            <div className="lightbox-chrome pointer-events-none absolute inset-x-0 bottom-0 px-6 pb-[calc(env(safe-area-inset-bottom)+1rem)] text-center">
              <DialogPrimitive.Title dir="auto" className="mx-auto line-clamp-2 max-w-2xl text-[0.9375rem] font-medium leading-snug text-white/90">
                {figure.title}
              </DialogPrimitive.Title>
              {pannable ? <p className="mt-0.5 text-[0.8125rem] text-white/60">Fais défiler pour voir tout le schéma</p> : null}
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </figure>
  );
}
