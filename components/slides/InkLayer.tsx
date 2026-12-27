"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { STAGE_HEIGHT, STAGE_WIDTH } from "@/lib/slides/constants";
import { ERASER_RADII, INK_COLORS, MARKER_OPACITY, addPoint, erase, stagePoint, strokePath, strokeWidth, thin, type Stroke } from "@/lib/slides/ink";
import type { InkBook } from "@/lib/slides/ink-book";
import p from "./presentation.module.css";

export type InkTool = "pen" | "marker" | "eraser";

export interface InkSettings {
  tool: InkTool;
  color: Stroke["color"];
  /** Each tool keeps its own thickness. */
  sizes: Record<InkTool, Stroke["size"]>;
}

interface Gesture {
  id: number;
  type: string;
  rect: DOMRect;
  /** The stroke being drawn; null when the eraser passes. */
  points: number[] | null;
  last: [number, number];
  /** What the eraser leaves, so far. */
  left: readonly Stroke[];
}

/** A stylus just wrote: the hand that rests on the glass is not a finger that draws. */
const PALM_MS = 15_000;
let stylusAt = -Infinity;

const paths = new WeakMap<Stroke, string>();
function pathOf(stroke: Stroke): string {
  let d = paths.get(stroke);
  if (d === undefined) paths.set(stroke, (d = strokePath(stroke.points)));
  return d;
}

/**
 * The transparent sheet over one slide: what was drawn on it and, when the
 * pen is on, what draws. Everything is in the slide's own 1280 × 720 frame.
 * The stroke under way is written straight into the page, outside React.
 */
export function InkLayer({ book, slide, settings, turned }: { book: InkBook; slide: number; /** Null: the pen is off, the slide below is what the finger touches. */ settings: InkSettings | null; turned: boolean }) {
  const strokes = useSyncExternalStore(book.subscribe, () => book.strokes(slide), () => book.strokes(slide));
  const [rubbed, setRubbed] = useState<readonly Stroke[] | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const live = useRef<SVGPathElement>(null);
  const rubber = useRef<SVGCircleElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef(0);
  const on = settings !== null;

  // The finished stroke is on the page: the live one leaves in the same frame.
  useLayoutEffect(() => {
    if (!gesture.current) live.current?.setAttribute("d", "");
  }, [strokes]);

  // Older iPhones scroll, zoom or select in spite of touch-action.
  useEffect(() => {
    const [element, line] = [svg.current, live.current];
    if (!on || !element) return;
    const hold = (event: Event) => event.cancelable && event.preventDefault();
    element.addEventListener("touchstart", hold, { passive: false });
    element.addEventListener("touchmove", hold, { passive: false });
    return () => {
      element.removeEventListener("touchstart", hold);
      element.removeEventListener("touchmove", hold);
      cancelAnimationFrame(frame.current);
      gesture.current = null;
      setRubbed(null);
      line?.setAttribute("d", "");
    };
  }, [on]);

  const paint = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const current = gesture.current;
      if (!current) return;
      if (current.points) live.current?.setAttribute("d", strokePath(current.points));
      else setRubbed(current.left);
    });
  };

  const moveRubber = (x: number, y: number, shown: boolean) => {
    const circle = rubber.current;
    if (!circle) return;
    circle.setAttribute("cx", String(x));
    circle.setAttribute("cy", String(y));
    circle.style.opacity = shown ? "1" : "0";
  };

  const down = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!settings || !svg.current) return;
    if (event.pointerType === "pen") {
      stylusAt = event.timeStamp;
      // The palm landed first: its line goes, the stylus writes.
      if (gesture.current?.type === "touch") gesture.current = null;
    }
    // The other end of a stylus rubs out.
    const reversed = event.pointerType === "pen" && event.button === 5;
    if (gesture.current || !event.isPrimary || (event.button !== 0 && !reversed)) return;
    if (event.pointerType === "touch" && event.timeStamp - stylusAt < PALM_MS) return;
    const rect = svg.current.getBoundingClientRect();
    const [x, y] = stagePoint(event.clientX, event.clientY, rect, turned);
    const erasing = settings.tool === "eraser" || reversed;
    gesture.current = { id: event.pointerId, type: event.pointerType, rect, points: erasing ? null : [x, y], last: [x, y], left: strokes };
    try {
      svg.current.setPointerCapture(event.pointerId);
    } catch {
      // Already lifted.
    }
    if (erasing) {
      moveRubber(x, y, true);
      gesture.current.left = erase(strokes, x, y, x, y, ERASER_RADII[settings.sizes.eraser]);
    } else {
      const tool = settings.tool === "marker" ? 1 : 0;
      live.current?.setAttribute("stroke", INK_COLORS[settings.color]);
      live.current?.setAttribute("stroke-width", String(strokeWidth({ tool, size: settings.sizes[settings.tool] })));
      live.current?.setAttribute("opacity", tool === 1 ? String(MARKER_OPACITY) : "1");
    }
    paint();
  };

  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!settings) return;
    const current = gesture.current;
    if (!current) {
      if (settings.tool === "eraser" && event.pointerType !== "touch" && svg.current) moveRubber(...stagePoint(event.clientX, event.clientY, svg.current.getBoundingClientRect(), turned), true);
      return;
    }
    if (event.pointerId !== current.id) return;
    if (event.pointerType === "pen") stylusAt = event.timeStamp;
    const native = event.nativeEvent;
    const steps = native.getCoalescedEvents?.() ?? [];
    for (const step of steps.length > 0 ? steps : [native]) {
      const [x, y] = stagePoint(step.clientX, step.clientY, current.rect, turned);
      if (current.points) addPoint(current.points, x, y);
      else current.left = erase(current.left, current.last[0], current.last[1], x, y, ERASER_RADII[settings.sizes.eraser]);
      current.last = [x, y];
    }
    if (!current.points) moveRubber(current.last[0], current.last[1], true);
    paint();
  };

  const finish = (event: ReactPointerEvent<SVGSVGElement>, keep: boolean) => {
    const current = gesture.current;
    if (!settings || !current || event.pointerId !== current.id) return;
    gesture.current = null;
    cancelAnimationFrame(frame.current);
    if (current.type === "touch") moveRubber(0, 0, false);
    if (!keep) live.current?.setAttribute("d", "");
    else if (current.points) {
      const tool = settings.tool === "marker" ? 1 : 0;
      book.change(slide, [...strokes, { tool, color: settings.color, size: settings.sizes[settings.tool], points: thin(current.points) }]);
    } else book.change(slide, current.left);
    setRubbed(null);
  };

  return (
    <svg
      ref={svg}
      aria-hidden="true"
      className={p.ink}
      viewBox={`0 0 ${STAGE_WIDTH} ${STAGE_HEIGHT}`}
      data-on={on || undefined}
      data-tool={settings?.tool}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={(event) => finish(event, true)}
      // iPadOS takes back a touch it recognises as a palm.
      onPointerCancel={(event) => finish(event, event.pointerType !== "touch")}
      onPointerLeave={() => !gesture.current && moveRubber(0, 0, false)}
      onContextMenu={(event) => on && event.preventDefault()}
    >
      {(rubbed ?? strokes).map((stroke, i) => (
        <path key={i} d={pathOf(stroke)} stroke={INK_COLORS[stroke.color]} strokeWidth={strokeWidth(stroke)} opacity={stroke.tool === 1 ? MARKER_OPACITY : undefined} />
      ))}
      <path ref={live} data-live="" />
      {settings?.tool === "eraser" && <circle ref={rubber} r={ERASER_RADII[settings.sizes.eraser]} className={p.rubber} style={{ opacity: 0 }} />}
    </svg>
  );
}
