"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type SyntheticEvent } from "react";
import { Download, ExternalLink, ImageOff, Loader2, Maximize2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/Dialog";
import { useFileLink } from "@/hooks/useFileLink";
import { useLanguage } from "@/providers/LanguageProvider";
import {
  composeWatermarkedFromImage,
  composeWatermarkedImage,
  readySignedSheet,
  signedSheetFor,
  signedSheetObjectUrl,
  watermarkLayout,
  WATERMARK_COLORS,
  WATERMARK_LOGO_SRC,
  WATERMARK_TEXT_PARTS,
  WATERMARK_URL_TEXT,
} from "@/lib/infographic-watermark";
import { cn } from "@/lib/utils";

/** The Studio's graphite primary action (no blue in the Studio). */
const GRAPHITE_BUTTON = "bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200";

const LIGHTBOX_ICON_BUTTON =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white/75 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:opacity-50";

const LABELS = {
  fr: {
    heading: "Fiche de synthèse",
    expand: "Agrandir",
    expandAria: "Agrandir la fiche de synthèse",
    download: "Télécharger",
    downloadFailed: "Le téléchargement n'a pas pu être préparé. Réessaie dans un instant.",
    open: "Ouvrir dans un nouvel onglet",
    zoomIn: "Zoom avant",
    zoomOut: "Zoom arrière",
    alt: "Fiche de synthèse illustrée",
    loadError: "L'image n'a pas pu être chargée.",
    retry: "Réessayer",
  },
  en: {
    heading: "Summary sheet",
    expand: "Expand",
    expandAria: "Expand the summary sheet",
    download: "Download",
    downloadFailed: "The download couldn't be prepared. Try again in a moment.",
    open: "Open in a new tab",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    alt: "Illustrated summary sheet",
    loadError: "The image could not be loaded.",
    retry: "Try again",
  },
} as const;

/** "Diabète_type 2.pdf" → "fiche-de-synthese-diabete-type-2". */
function downloadBaseName(courseTitle: string): string {
  const slug = courseTitle
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 60);
  return `fiche-de-synthese${slug ? `-${slug}` : ""}`;
}

/** Runs `callback` when the browser is idle (or after a short delay where idle callbacks don't exist); returns a canceller. */
function whenIdle(callback: () => void, timeoutMs: number): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(callback, { timeout: timeoutMs });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(callback, 300);
  return () => window.clearTimeout(handle);
}

/** Decodes an image URL off-screen, so swapping an <img> to it paints at once. Never throws. */
async function predecode(url: string): Promise<void> {
  try {
    const image = new Image();
    image.src = url;
    if (typeof image.decode === "function") await image.decode();
  } catch {
    // The <img> decodes it itself.
  }
}

/**
 * HTML twin of the signature strip baked into the image
 * (lib/infographic-watermark.ts) — shown under the plain image until the
 * signed one is ready, and for good when it can't be composed in this
 * browser. Given the sheet's natural width, it takes the exact proportions of
 * the baked strip (height ~8% of the width, badge, text and accent scaled
 * with the strip — container query units), so swapping to the signed image
 * moves nothing on screen. The strip is the size container; everything sized
 * in `cqh` sits INSIDE it (a container's own cq units would resolve against
 * its ancestors).
 */
function WatermarkStrip({ className, naturalWidth }: { className?: string; naturalWidth?: number }) {
  const layout = naturalWidth ? watermarkLayout(naturalWidth) : null;
  const percentOfStrip = (value: number) => (layout ? `${((value / layout.height) * 100).toFixed(3)}cqh` : undefined);
  const background = `linear-gradient(90deg, ${WATERMARK_COLORS.stripFrom}, ${WATERMARK_COLORS.stripTo})`;
  const accent = (
    <span
      aria-hidden
      className="absolute inset-x-0 top-0 h-[3px]"
      style={{ backgroundImage: `linear-gradient(90deg, ${WATERMARK_COLORS.accentFrom}, ${WATERMARK_COLORS.accentTo})`, ...(layout ? { height: percentOfStrip(Math.max(2, layout.accent)) } : {}) }}
    />
  );
  const mark = (
    <>
      <span
        aria-hidden
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
        style={{ backgroundColor: WATERMARK_COLORS.badge, ...(layout ? { width: percentOfStrip(layout.badge), height: percentOfStrip(layout.badge) } : {}) }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static brand mark */}
        <img src={WATERMARK_LOGO_SRC} alt="" className="h-[22px] w-[22px]" style={layout ? { width: "80%", height: "80%" } : undefined} />
      </span>
      <span aria-hidden className={cn("whitespace-nowrap", !layout && "text-sm tracking-wide")} style={layout ? { fontSize: percentOfStrip(layout.fontSize), lineHeight: 1 } : undefined}>
        {WATERMARK_TEXT_PARTS.map((part) => (
          <span key={part.text} style={{ color: part.color, fontWeight: part.weight }}>
            {part.text}
          </span>
        ))}
      </span>
    </>
  );

  if (layout && naturalWidth) {
    return (
      <div
        role="img"
        aria-label={`MedArt AI — ${WATERMARK_URL_TEXT}`}
        className={cn("relative w-full", className)}
        style={{ backgroundImage: background, aspectRatio: `${naturalWidth} / ${layout.height}`, containerType: "size" }}
      >
        {accent}
        <div className="flex h-full items-center justify-center" style={{ gap: percentOfStrip(layout.gap), paddingTop: percentOfStrip(layout.accent) }}>
          {mark}
        </div>
      </div>
    );
  }
  return (
    <div
      role="img"
      aria-label={`MedArt AI — ${WATERMARK_URL_TEXT}`}
      className={cn("relative flex items-center justify-center gap-2.5 px-3 pb-2.5 pt-3", className)}
      style={{ backgroundImage: background }}
    >
      {accent}
      {mark}
    </div>
  );
}

/** Where a zoom is anchored: a point of the sheet (fractions of its size) kept under the same point of the view (px from its top-left corner). */
type ZoomAnchor = { fx: number; fy: number; vx: number; vy: number };

/** One step of the zoom buttons. */
const ZOOM_STEP = 1.6;
/** Length of an eased zoom (a button, a click). */
const ZOOM_ANIMATION_MS = 220;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Studio "Infographie / Fiche de Synthèse" — the generated sheet (app/api/studio/infographic),
 * signed with the MedArt AI strip (logo + www.medartai.com).
 *
 * Fast by design (2026-11-18, students found it slow to appear): the sheet is
 * shown THE MOMENT its file arrives — painted progressively by the browser —
 * with the strip in HTML under it, at the baked strip's exact proportions.
 * Only then, when the browser is idle, the signed PNG is drawn from that very
 * <img> (no second download, lib/infographic-watermark.ts) and swapped in,
 * already decoded, so nothing moves. It used to wait for the whole file, a
 * canvas redraw and a PNG encode before showing anything. A sheet signed
 * earlier in the session shows signed at once.
 *
 * Until the signed image is in place, the plain one can't be long-pressed,
 * right-clicked or dragged: what the student saves, opens or downloads always
 * carries the signature, and a download is only ever a signed file. If the
 * signed image can't be composed here, the plain one stays with its HTML
 * strip. Agrandir opens a full-screen view of the poster with a smooth zoom
 * (buttons, a click, Ctrl/⌘ + wheel or a trackpad pinch, two fingers on a
 * touch screen) that keeps the zoomed-on spot in place.
 */
export function InfographicViewer({ imageUrl, courseTitle }: { imageUrl: string; courseTitle: string }) {
  const { language } = useLanguage();
  const t = LABELS[language];
  const [attempt, setAttempt] = useState(0);
  const file = useFileLink(imageUrl);
  /** Empty while the sheet's link is asked for: nothing to load yet. */
  const sourceUrl = file.url === null || attempt === 0 ? file.url ?? "" : `${file.url}${file.url.includes("?") ? "&" : "?"}retry=${attempt}`;
  /** The signed image (object URL + its blob), once composed. */
  const [signed, setSigned] = useState<{ url: string; blob: Blob } | null>(() => readySignedSheet(sourceUrl));
  const [composeFailed, setComposeFailed] = useState(false);
  /** The plain sheet loaded without CORS (its CORS request failed): shown, but it can't be signed from the page. */
  const [plainOnly, setPlainOnly] = useState(false);
  const [loadState, setLoadState] = useState<"loading" | "loaded" | "error">(signed ? "loaded" : "loading");
  const [naturalWidth, setNaturalWidth] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  /** Zoom of the full-screen view: 1 = the whole sheet fits in it. */
  const [zoom, setZoom] = useState(1);
  /** The sheet's width when it fits the full-screen view (zoom 1), and its own width: measured once it shows there. */
  const [fit, setFit] = useState<{ width: number; natural: number } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  /** The full-screen view's scroller as state: it mounts after the dialog opens, and its listeners follow it. */
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  const lightboxImageRef = useRef<HTMLImageElement>(null);
  const zoomRef = useRef(1);
  const zoomTargetRef = useRef(1);
  const anchorRef = useRef<ZoomAnchor | null>(null);
  const zoomFrameRef = useRef(0);

  const displaySrc = signed?.url ?? sourceUrl;
  const alt = `${t.alt} — ${courseTitle.replace(/\.[a-z0-9]{2,5}$/i, "")}`;
  const unavailable = loadState !== "loaded";
  /** The plain sheet is on screen: no native save / drag until the signed one replaces it. */
  const guarded = !signed;

  /** Signs the sheet once per source: from the <img> on screen when it loaded with CORS, else by downloading it. */
  const composeSigned = useCallback((): Promise<Blob> => {
    const image = imageRef.current;
    return signedSheetFor(sourceUrl, () =>
      image && !plainOnly && image.complete && image.naturalWidth > 0
        ? composeWatermarkedFromImage(image).catch(() => composeWatermarkedImage(sourceUrl))
        : composeWatermarkedImage(sourceUrl)
    );
  }, [sourceUrl, plainOnly]);

  // Once the plain sheet is on screen, the signed one is drawn in idle time and swapped in.
  useEffect(() => {
    if (loadState !== "loaded" || signed || composeFailed) return;
    let cancelled = false;
    const cancelIdle = whenIdle(() => {
      composeSigned()
        .then(async (blob) => {
          if (cancelled) return;
          // Shared with every viewer of this sheet (lib/infographic-watermark.ts owns and revokes it).
          const url = signedSheetObjectUrl(sourceUrl, blob);
          await predecode(url);
          if (!cancelled) setSigned({ url, blob });
        })
        .catch((error) => {
          if (cancelled) return;
          console.warn("[InfographicViewer] Signature non intégrée à l'image — bandeau HTML à la place:", error instanceof Error ? error.message : error);
          setComposeFailed(true);
        });
    }, 1_500);
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [loadState, signed, composeFailed, composeSigned, sourceUrl]);

  const noLink = file.failed && file.url === null;
  useEffect(() => {
    if (noLink) setLoadState("error");
  }, [noLink]);

  // An image already decoded can finish before React sees its load event.
  useEffect(() => {
    const image = imageRef.current;
    if (image?.complete && image.naturalWidth > 0) {
      setNaturalWidth((current) => current ?? image.naturalWidth);
      setLoadState("loaded");
    }
  }, [displaySrc]);

  function handleImageLoad(event: SyntheticEvent<HTMLImageElement>) {
    // The signed image is taller (it carries the strip): the plain sheet's width is what the HTML strip mirrors.
    if (!signed) setNaturalWidth(event.currentTarget.naturalWidth || null);
    setLoadState("loaded");
  }

  function handleImageError() {
    if (signed) {
      // The signed copy failed to paint (memory?): back to the plain sheet with its HTML strip.
      setSigned(null);
      setComposeFailed(true);
      return;
    }
    if (!plainOnly) {
      // The CORS request failed: show the sheet anyway, without signing it here.
      setPlainOnly(true);
      return;
    }
    setLoadState("error");
  }

  const preventNativeSave = (event: ReactMouseEvent) => {
    if (guarded) event.preventDefault();
  };

  const download = useCallback(async () => {
    setDownloadFailed(false);
    setDownloading(true);
    try {
      const blob = signed?.blob ?? (await composeSigned());
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = `${downloadBaseName(courseTitle)}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 30_000);
    } catch (error) {
      // Never an unsigned file: the student tries again.
      console.error("[InfographicViewer] Téléchargement signé impossible:", error instanceof Error ? error.message : error);
      setDownloadFailed(true);
    } finally {
      setDownloading(false);
    }
  }, [signed, composeSigned, courseTitle]);

  function retry() {
    file.renew();
    setDownloadFailed(false);
    setComposeFailed(false);
    setPlainOnly(false);
    setSigned(null);
    setNaturalWidth(null);
    setLoadState("loading");
    setAttempt((n) => n + 1);
  }

  /** Up to 1.5× the sheet's own size: at least 4× the fitted view, at most 8×. */
  const maxZoom = fit ? Math.min(8, Math.max(4, (1.5 * fit.natural) / fit.width)) : 1;

  const attachScroll = useCallback((node: HTMLDivElement | null) => {
    scrollRef.current = node;
    setScrollElement(node);
  }, []);

  /** Measures the fitted sheet (zoom 1): the view's inner box at the sheet's proportions, never past its own width. */
  const measureFit = useCallback(() => {
    const container = scrollRef.current;
    const image = lightboxImageRef.current;
    if (!container || !image || !image.naturalWidth || !image.naturalHeight) return;
    const style = window.getComputedStyle(container);
    const innerWidth = container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const innerHeight = container.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (innerWidth <= 0 || innerHeight <= 0) return;
    const natural = image.naturalWidth;
    const width = Math.min(innerWidth, (innerHeight * natural) / image.naturalHeight, natural);
    setFit((current) => (current && current.natural === natural && Math.abs(current.width - width) < 0.5 ? current : { width, natural }));
  }, []);

  /** The point of the sheet under (clientX, clientY), as fractions of its size, and where that point is in the view. */
  const anchorAt = useCallback((clientX: number, clientY: number): ZoomAnchor | null => {
    const container = scrollRef.current;
    const image = lightboxImageRef.current;
    if (!container || !image) return null;
    const view = container.getBoundingClientRect();
    const sheet = image.getBoundingClientRect();
    return {
      fx: sheet.width > 0 ? clamp01((clientX - sheet.left) / sheet.width) : 0.5,
      fy: sheet.height > 0 ? clamp01((clientY - sheet.top) / sheet.height) : 0.5,
      vx: clientX - view.left,
      vy: clientY - view.top,
    };
  }, []);

  /** The view's centre as an anchor (the zoom buttons). */
  const centerAnchor = useCallback((): ZoomAnchor | null => {
    const container = scrollRef.current;
    if (!container) return null;
    const view = container.getBoundingClientRect();
    return anchorAt(view.left + view.width / 2, view.top + view.height / 2);
  }, [anchorAt]);

  /** Scrolls so the anchored point of the sheet sits under its point of the view. */
  const applyAnchor = useCallback(() => {
    const container = scrollRef.current;
    const image = lightboxImageRef.current;
    const anchor = anchorRef.current;
    if (!container || !image || !anchor) return;
    container.scrollLeft = image.offsetLeft + anchor.fx * image.offsetWidth - anchor.vx;
    container.scrollTop = image.offsetTop + anchor.fy * image.offsetHeight - anchor.vy;
  }, []);

  /** Zooms to `target` (clamped) around `anchor`: eased for a button or a click, at once for a wheel or a pinch, which already move smoothly. */
  const zoomTo = useCallback(
    (target: number, anchor: ZoomAnchor | null, animate: boolean) => {
      window.cancelAnimationFrame(zoomFrameRef.current);
      const to = Math.min(maxZoom, Math.max(1, target));
      const from = zoomRef.current;
      zoomTargetRef.current = to;
      anchorRef.current = anchor;
      if (Math.abs(to - from) < 0.001) {
        // Same zoom (a two-finger pan at the limit): only the anchor moves.
        applyAnchor();
        return;
      }
      if (!animate || prefersReducedMotion()) {
        zoomRef.current = to;
        setZoom(to);
        return;
      }
      const startedAt = performance.now();
      const frame = (now: number) => {
        const progress = Math.min(1, (now - startedAt) / ZOOM_ANIMATION_MS);
        const value = from * Math.pow(to / from, 1 - Math.pow(1 - progress, 3));
        zoomRef.current = value;
        setZoom(value);
        if (progress < 1) zoomFrameRef.current = window.requestAnimationFrame(frame);
      };
      zoomFrameRef.current = window.requestAnimationFrame(frame);
    },
    [maxZoom, applyAnchor]
  );

  // Keeps the anchored point of the sheet in place while the zoom changes.
  useLayoutEffect(() => {
    applyAnchor();
  }, [zoom, fit, applyAnchor]);

  // Ctrl/⌘ + wheel and trackpad pinches (sent as Ctrl + wheel) zoom around
  // the pointer; two fingers zoom on touch screens. A plain wheel, or one
  // finger, scrolls the sheet.
  useEffect(() => {
    const container = scrollElement;
    if (!container) return;
    measureFit();
    let pinch: { distance: number; zoom: number; fx: number; fy: number } | null = null;
    const pinchPoint = (touches: TouchList) => {
      const a = touches.item(0);
      const b = touches.item(1);
      if (!a || !b) return null;
      return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) };
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const delta = Math.max(-120, Math.min(120, event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY));
      zoomTo(zoomTargetRef.current * Math.exp(-delta * 0.0025), anchorAt(event.clientX, event.clientY), false);
    };
    const onTouchStart = (event: TouchEvent) => {
      const point = event.touches.length === 2 ? pinchPoint(event.touches) : null;
      const anchor = point && point.distance > 0 ? anchorAt(point.x, point.y) : null;
      pinch = point && anchor ? { distance: point.distance, zoom: zoomRef.current, fx: anchor.fx, fy: anchor.fy } : null;
    };
    const onTouchMove = (event: TouchEvent) => {
      const point = pinch && event.touches.length === 2 ? pinchPoint(event.touches) : null;
      if (!pinch || !point) return;
      if (event.cancelable) event.preventDefault();
      const view = container.getBoundingClientRect();
      zoomTo(pinch.zoom * (point.distance / pinch.distance), { fx: pinch.fx, fy: pinch.fy, vx: point.x - view.left, vy: point.y - view.top }, false);
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) pinch = null;
    };
    container.addEventListener("wheel", onWheel, { passive: false });
    container.addEventListener("touchstart", onTouchStart, { passive: true });
    container.addEventListener("touchmove", onTouchMove, { passive: false });
    container.addEventListener("touchend", onTouchEnd);
    container.addEventListener("touchcancel", onTouchEnd);
    window.addEventListener("resize", measureFit);
    return () => {
      container.removeEventListener("wheel", onWheel);
      container.removeEventListener("touchstart", onTouchStart);
      container.removeEventListener("touchmove", onTouchMove);
      container.removeEventListener("touchend", onTouchEnd);
      container.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("resize", measureFit);
    };
  }, [scrollElement, zoomTo, anchorAt, measureFit]);

  /** A click zooms in on the clicked spot (to the sheet's own size, at least 2×), or back out to the whole sheet. */
  function handleLightboxImageClick(event: ReactMouseEvent<HTMLImageElement>) {
    if (!fit) return;
    if (zoomTargetRef.current > 1.001) {
      zoomTo(1, centerAnchor(), true);
      return;
    }
    zoomTo(Math.max(2, fit.natural / fit.width), anchorAt(event.clientX, event.clientY), true);
  }

  function handleOpenChange(open: boolean) {
    setExpanded(open);
    if (!open) {
      window.cancelAnimationFrame(zoomFrameRef.current);
      anchorRef.current = null;
      zoomRef.current = 1;
      zoomTargetRef.current = 1;
      setZoom(1);
      setFit(null);
    }
  }

  /** No callout menu / drag of the plain sheet on touch and desktop browsers while it is unsigned. */
  const guardStyle: CSSProperties | undefined = guarded ? { WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" } : undefined;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t.heading}</p>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setExpanded(true)} disabled={unavailable}>
            <Maximize2 className="h-4 w-4" />
            {t.expand}
          </Button>
          <Button type="button" size="sm" onClick={download} disabled={downloading || unavailable} className={GRAPHITE_BUTTON}>
            {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {t.download}
          </Button>
        </div>
      </div>

      {downloadFailed && (
        <p role="status" className="text-right text-xs font-medium text-rose-600 dark:text-rose-400">
          {t.downloadFailed}
        </p>
      )}

      {loadState === "error" ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border px-4 py-12 text-center">
          <ImageOff className="h-6 w-6 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t.loadError}</p>
          <Button type="button" variant="outline" size="sm" onClick={retry}>
            <RotateCcw className="h-4 w-4" />
            {t.retry}
          </Button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          disabled={unavailable}
          aria-label={t.expandAria}
          className={cn(
            "group relative block w-full cursor-zoom-in overflow-hidden rounded-2xl border border-border bg-white shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait dark:bg-zinc-900",
            loadState === "loading" && "min-h-[18rem] sm:min-h-[26rem]"
          )}
        >
          {/* Behind the sheet while its first bytes arrive; the sheet paints over it as it downloads. */}
          {loadState === "loading" && <div aria-hidden className="absolute inset-0 animate-pulse bg-zinc-100 dark:bg-zinc-800/60" />}
          {/* eslint-disable-next-line @next/next/no-img-element -- generated image of unknown size, shown as it downloads */}
          <img
            key={plainOnly ? "plain" : "cors"}
            ref={imageRef}
            src={displaySrc || undefined}
            alt={displaySrc ? alt : ""}
            crossOrigin={plainOnly || signed ? undefined : "anonymous"}
            decoding="async"
            draggable={!guarded}
            onContextMenu={preventNativeSave}
            onLoad={handleImageLoad}
            onError={handleImageError}
            style={guardStyle}
            className="relative block h-auto w-full"
          />
          {!signed && loadState === "loaded" && <WatermarkStrip naturalWidth={naturalWidth ?? undefined} className="animate-fade-in" />}
          <span className="pointer-events-none absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-zinc-950/70 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors group-hover:bg-zinc-950/85">
            <Maximize2 className="h-3.5 w-3.5" />
            {t.expand}
          </span>
        </button>
      )}

      {signed && loadState === "loaded" && (
        <a
          href={signed.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 self-center text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          {t.open}
        </a>
      )}

      <Dialog open={expanded} onOpenChange={handleOpenChange}>
        <DialogContent
          sheetOnMobile={false}
          onOverlayClick={() => handleOpenChange(false)}
          className="inset-2 flex h-auto max-h-none w-auto max-w-none translate-x-0 translate-y-0 flex-col overflow-hidden border-white/10 bg-zinc-950 p-0 text-white sm:inset-4 [&>button:last-child:hover]:bg-white/10 [&>button:last-child:hover]:text-white [&>button:last-child]:text-white/75"
        >
          <div className="flex shrink-0 items-center gap-1 border-b border-white/10 py-2 pl-4 pr-14">
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-sm font-semibold text-white">{t.heading}</DialogTitle>
              <DialogDescription className="truncate text-xs text-white/60">{courseTitle}</DialogDescription>
            </div>
            <button
              type="button"
              onClick={() => zoomTo(zoomTargetRef.current / ZOOM_STEP, centerAnchor(), true)}
              disabled={!fit || zoom <= 1.001}
              aria-label={t.zoomOut}
              title={t.zoomOut}
              className={LIGHTBOX_ICON_BUTTON}
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span aria-hidden className="w-11 shrink-0 text-center text-[11px] font-semibold tabular-nums text-white/60">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => zoomTo(zoomTargetRef.current * ZOOM_STEP, centerAnchor(), true)}
              disabled={!fit || zoom >= maxZoom - 0.001}
              aria-label={t.zoomIn}
              title={t.zoomIn}
              className={LIGHTBOX_ICON_BUTTON}
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button type="button" onClick={download} disabled={downloading || unavailable} aria-label={t.download} title={t.download} className={LIGHTBOX_ICON_BUTTON}>
              {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            </button>
          </div>
          {downloadFailed && (
            <p role="status" className="shrink-0 px-4 py-1.5 text-xs font-medium text-rose-300">
              {t.downloadFailed}
            </p>
          )}
          {/* Auto margins centre the sheet while it is smaller than the view and never push it out of reach once it is larger. */}
          <div ref={attachScroll} className="relative flex min-h-0 flex-1 overflow-auto overscroll-contain p-2 sm:p-4" style={{ touchAction: "pan-x pan-y" }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- same image as inline, full size */}
            <img
              ref={lightboxImageRef}
              src={displaySrc || undefined}
              alt={alt}
              crossOrigin={plainOnly || signed ? undefined : "anonymous"}
              draggable={false}
              onContextMenu={preventNativeSave}
              onClick={handleLightboxImageClick}
              onLoad={measureFit}
              style={{ ...(fit ? { width: fit.width * zoom } : {}), ...guardStyle }}
              className={cn(
                "m-auto shrink-0 select-none",
                fit ? "h-auto max-h-none max-w-none" : "max-h-full max-w-full object-contain",
                zoom > 1.001 ? "cursor-zoom-out" : "cursor-zoom-in"
              )}
            />
          </div>
          {!signed && <WatermarkStrip className="shrink-0" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
