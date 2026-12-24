import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { prefersReducedMotion } from "@/lib/motion";

/**
 * A page that never moves by itself.
 *
 * A question just sent goes to the top of the screen, once, in a quarter of a
 * second, and stays there while its answer is written under it: the student
 * reads from the first line, nobody pushes the text up under their eyes. The
 * latest exchange keeps the room of a whole screen, so a short answer holds
 * the same place as a long one. From the first scroll of a finger the page is
 * the student's; the arrow that goes back to the end shows only while they
 * scroll.
 */
type Mode = "anchor" | "end" | "free";

const SEND = { duration: 250, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
/** The arrow leaves this long after the last movement. */
const ARROW_MS = 1600;
/** Closer to the end than this, there is nothing to go back to. */
const ARROW_FROM_PX = 120;
const AT_END_PX = 48;

export interface AnchoredThread {
  /** A conversation opens: from its end — or from its question while its answer is still being written. */
  open: (writing?: boolean) => void;
  toEnd: () => void;
  /** To an exchange the student picked (the Workspace's list of questions). */
  goTo: (exchange: HTMLElement) => void;
  /** The header or the composer changed height, or messages were added above. */
  refit: () => void;
  onScroll: () => void;
  /** Whether the arrow shows. */
  arrow: boolean;
  /** The question whose answer is being read, once its bubble has left the screen. */
  title: string | null;
}

/** `asked`: the question just sent (null for a saved conversation). It goes to the top as it joins the thread. */
export function useAnchoredThread(scrollerRef: RefObject<HTMLDivElement>, thread: { mounted: boolean; revision: unknown; asked: string | null }): AnchoredThread {
  const mode = useRef<Mode>("end");
  const sending = useRef(false);
  const seenAsked = useRef<string | null>(null);
  const opening = useRef(true);
  const atEnd = useRef(true);
  const roomed = useRef<HTMLElement | null>(null);
  const gliding = useRef(0);
  const arrowTimer = useRef(0);
  const frame = useRef(0);
  const [arrow, setArrow] = useState(false);
  const [title, setTitle] = useState<string | null>(null);

  const parts = useCallback(() => {
    const scroller = scrollerRef.current;
    const column = scroller?.firstElementChild as HTMLElement | null | undefined;
    if (!scroller || !column) return null;
    const exchanges = Array.from(column.children).filter((child): child is HTMLElement => child instanceof HTMLElement && child.hasAttribute("data-exchange"));
    return { scroller, column, exchanges, last: exchanges[exchanges.length - 1] ?? null };
  }, [scrollerRef]);

  /** The latest exchange holds a whole screen, between the header and the composer. */
  const fitRoom = useCallback(() => {
    const found = parts();
    if (!found) return;
    if (roomed.current && roomed.current !== found.last) roomed.current.style.minHeight = "";
    roomed.current = found.last;
    if (!found.last) return;
    const style = getComputedStyle(found.column);
    const room = `${Math.max(0, Math.floor(found.scroller.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)))}px`;
    if (found.last.style.minHeight !== room) found.last.style.minHeight = room;
  }, [parts]);

  const aim = useCallback((): number | null => {
    const found = parts();
    if (!found) return null;
    const end = found.scroller.scrollHeight - found.scroller.clientHeight;
    if (mode.current !== "anchor" || !found.last) return end;
    // offsetTop, not a rectangle: the column may be gliding.
    return Math.max(0, Math.min(end, found.last.offsetTop - parseFloat(getComputedStyle(found.column).paddingTop)));
  }, [parts]);

  const pin = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller || mode.current === "free") return;
    const target = aim();
    if (target !== null && Math.abs(scroller.scrollTop - target) > 0.5) scroller.scrollTop = target;
    atEnd.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < AT_END_PX;
  }, [aim, scrollerRef]);

  const readTitle = useCallback(() => {
    const found = parts();
    if (!found) return setTitle(null);
    const line = found.scroller.scrollTop + parseFloat(getComputedStyle(found.column).paddingTop) - 28;
    // From the latest up: it is nearly always the one being read, and this runs as words arrive.
    for (let index = found.exchanges.length - 1; index >= 0; index--) {
      const exchange = found.exchanges[index];
      // A question standing at the top of the page is the one being read: it needs no title.
      if (exchange.offsetTop > line + 72) continue;
      const ask = exchange.querySelector<HTMLElement>("[data-ask]");
      return setTitle(ask && ask.offsetTop + ask.offsetHeight < line + 6 ? (exchange.dataset.exchange ?? null) : null);
    }
    setTitle(null);
  }, [parts]);

  const hideArrow = useCallback(() => {
    window.clearTimeout(arrowTimer.current);
    setArrow(false);
  }, []);

  const onScroll = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const left = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      atEnd.current = left < AT_END_PX;
      readTitle();
      if (left <= ARROW_FROM_PX) return hideArrow();
      if (mode.current !== "free" || performance.now() < gliding.current) return;
      setArrow(true);
      window.clearTimeout(arrowTimer.current);
      arrowTimer.current = window.setTimeout(() => setArrow(false), ARROW_MS);
    });
  }, [hideArrow, readTitle, scrollerRef]);

  // Before the browser paints a question just sent: its place, then the glide from where it was.
  useLayoutEffect(() => {
    if (thread.asked !== seenAsked.current) {
      seenAsked.current = thread.asked;
      sending.current = thread.asked !== null;
      if (sending.current) mode.current = "anchor";
    }
    // Words arriving in the same exchange are the observer's (below): measuring here too would lay the page out twice for each of them.
    if (!sending.current && !opening.current && roomed.current && roomed.current === parts()?.last) return;
    opening.current = false;
    fitRoom();
    const scroller = scrollerRef.current;
    if (sending.current && scroller) {
      sending.current = false;
      const before = scroller.scrollTop;
      const target = aim() ?? before;
      scroller.scrollTop = target;
      const moved = Math.max(-scroller.clientHeight, Math.min(scroller.clientHeight, scroller.scrollTop - before));
      const column = scroller.firstElementChild;
      if (Math.abs(moved) > 1 && column && typeof column.animate === "function" && !prefersReducedMotion()) {
        column.animate([{ transform: `translateY(${moved}px)` }, { transform: "none" }], SEND);
      }
      hideArrow();
    } else pin();
    readTitle();
  }, [thread.revision, thread.mounted, thread.asked, aim, fitRoom, hideArrow, parts, pin, readTitle, scrollerRef]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    const column = scroller?.firstElementChild;
    if (!thread.mounted || !scroller || !column) return;
    // The first touch of the student's own, on the text, a button or the scroll bar: the page is theirs.
    const free = () => {
      mode.current = "free";
    };
    const freeByKey = (event: KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) free();
    };
    scroller.addEventListener("pointerdown", free, { passive: true });
    scroller.addEventListener("wheel", free, { passive: true });
    scroller.addEventListener("touchmove", free, { passive: true });
    scroller.addEventListener("keydown", freeByKey);
    let height = scroller.clientHeight;
    const observer = new ResizeObserver((entries) => {
      if (entries.some((entry) => entry.target === scroller) && scroller.clientHeight !== height) {
        height = scroller.clientHeight;
        // The keyboard came up while the end was being read: the end stays in sight.
        const keepEnd = mode.current === "free" && atEnd.current;
        fitRoom();
        if (keepEnd) scroller.scrollTop = scroller.scrollHeight;
      }
      pin();
      readTitle();
    });
    observer.observe(scroller);
    observer.observe(column);
    return () => {
      scroller.removeEventListener("pointerdown", free);
      scroller.removeEventListener("wheel", free);
      scroller.removeEventListener("touchmove", free);
      scroller.removeEventListener("keydown", freeByKey);
      observer.disconnect();
    };
  }, [thread.mounted, fitRoom, pin, readTitle, scrollerRef]);

  useEffect(
    () => () => {
      window.clearTimeout(arrowTimer.current);
      if (frame.current) cancelAnimationFrame(frame.current);
    },
    []
  );

  const open = useCallback(
    (writing = false) => {
      mode.current = writing ? "anchor" : "end";
      sending.current = false;
      opening.current = true;
      hideArrow();
    },
    [hideArrow]
  );
  const toEnd = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    mode.current = "free";
    gliding.current = performance.now() + 700;
    hideArrow();
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [hideArrow, scrollerRef]);
  const goTo = useCallback(
    (exchange: HTMLElement) => {
      const found = parts();
      if (!found) return;
      mode.current = "free";
      gliding.current = performance.now() + 700;
      hideArrow();
      const top = Math.max(0, exchange.offsetTop - parseFloat(getComputedStyle(found.column).paddingTop));
      found.scroller.scrollTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    },
    [hideArrow, parts]
  );
  const refit = useCallback(() => {
    fitRoom();
    pin();
  }, [fitRoom, pin]);

  return { open, toEnd, goTo, refit, onScroll, arrow, title };
}
