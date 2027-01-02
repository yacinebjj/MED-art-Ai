"use client";

import { useEffect } from "react";
import { useStableCallback } from "@/hooks/useStableCallback";

/** The full-screen layers open now: 1 for the first, 2 for one opened above it… */
const open = new Set<number>();
const topLayer = (): number => Math.max(0, ...open);

/** How many layers the step of the history we are on stands for (0 on a page's own step). */
const layersHere = (): number => Number(window.history.state?.medartLayer) || 0;

/** A layer that replaces another takes over its step, if it opens within this moment. */
const SETTLE_MS = 50;

/** Steps are being taken out: the browser answers a moment later (popstate). */
let leaving = false;

/** Takes out the steps that no open layer stands for, so that Back does again what it always did. */
function settle(): void {
  const extra = layersHere() - topLayer();
  if (extra <= 0 || leaving) return;
  leaving = true;
  window.addEventListener("popstate", () => void (leaving = false), { once: true, capture: true });
  window.history.go(-extra);
}

/**
 * While `isOpen`, Back (the phone's button or gesture, the browser's arrow)
 * closes this full-screen layer instead of leaving the page: the layer is one
 * step of the history, at the same address.
 */
export function useBackCloses(isOpen: boolean, close: () => void): void {
  const closeLayer = useStableCallback(close);
  useEffect(() => {
    if (!isOpen) return;
    let layer = 0;
    let timer = 0;
    let waits = 20;
    const enter = () => {
      if (leaving && waits-- > 0) {
        timer = window.setTimeout(enter, 25);
        return;
      }
      layer = topLayer() + 1;
      open.add(layer);
      // Next (14) copies its own bookkeeping into the step and restores it on popstate without asking for the page again.
      if (layersHere() < layer) window.history.pushState({ medartLayer: layer }, "");
    };
    const onStep = () => {
      // No state at all: a link to a place in the page (#…), not a step back.
      if (layer > 0 && window.history.state !== null && layersHere() < layer) closeLayer();
    };
    timer = window.setTimeout(enter, 0);
    window.addEventListener("popstate", onStep);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("popstate", onStep);
      if (open.delete(layer)) window.setTimeout(settle, SETTLE_MS);
    };
  }, [isOpen, closeLayer]);
}
