"use client";

import { useEffect, useState, type RefObject } from "react";

/** The element that scrolls around `node` (a conversation's thread), or null. */
export function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let element = node.parentElement; element; element = element.parentElement) {
    const { overflowY } = getComputedStyle(element);
    if (overflowY === "auto" || overflowY === "scroll") return element;
  }
  return null;
}

/** An older reply asks for its pictures this far before it scrolls into view. */
const AHEAD = "900px 0px";

/**
 * True once the element comes near the visible part of the thread it scrolls
 * in, and from then on. `now`: it is being written on this page, no need to wait.
 */
export function useNearView(ref: RefObject<HTMLElement>, now = false): boolean {
  const [near, setNear] = useState(now);
  if (now && !near) setNear(true);
  useEffect(() => {
    const node = ref.current;
    if (near || !node) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setNear(true);
      },
      // The thread itself as the root: a margin on the page's viewport doesn't reach inside a scrolled thread.
      { root: scrollParent(node), rootMargin: AHEAD }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [near, ref]);
  return near;
}
