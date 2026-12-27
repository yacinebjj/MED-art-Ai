"use client";

import { useLayoutEffect, useRef } from "react";
import { STAGE_WIDTH } from "@/lib/slides/constants";
import type { SlidesDeck } from "@/lib/slides/schema";
import type { SlideAsset } from "@/lib/slides/types";
import { SlideView } from "./SlideView";
import p from "./presentation.module.css";

/** A real slide in small, as wide as its container. A picture of the slide, not a second one: nothing in it can be pressed. */
export function Miniature({ deck, index, images, drawn = true, urgent }: { deck: SlidesDeck; index: number; images: readonly (SlideAsset | null)[]; drawn?: boolean; urgent?: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const fit = () => element.style.setProperty("--k", String(element.clientWidth / STAGE_WIDTH));
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <span ref={box} className={p.miniature} aria-hidden="true">
      {drawn && (
        <span className={p.miniatureSlide}>
          <SlideView deck={deck} index={index} images={images} live={false} urgent={urgent} />
        </span>
      )}
    </span>
  );
}
