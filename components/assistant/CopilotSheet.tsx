"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject, type TouchEvent as ReactTouchEvent } from "react";
import { createPortal } from "react-dom";
import { prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * What opens over the Copilots (both of them): the « + » sheet on phones, the
 * same menu above the « + » on a computer, the Workspace's list of questions.
 *
 * Each is one element that glides between two places by ONE CSS transition
 * (app/copilot-calm.css, « Menus and sheets »): it always leaves from where it
 * is — under a finger halfway down, in the middle of a closing it is reopened
 * from — so nothing ever jumps. No blur behind them, no scroll lock restyling
 * the page: only a transform and two opacities move.
 */

/** Safety net: a closing layer unmounts after this even if its transition never reports its end. */
const CLOSE_FALLBACK_MS = 700;

/** There while it is open and while it leaves; `shown` once its place off screen has been laid out, in the same frame. */
function useLayer(open: boolean, panel: RefObject<HTMLElement>) {
  const [present, setPresent] = useState(open);
  const [shown, setShown] = useState(false);
  if (open && !present) setPresent(true);
  useLayoutEffect(() => {
    if (!present) return;
    const element = panel.current;
    if (open && element) {
      element.style.removeProperty("--drag");
      element.getBoundingClientRect(); // its starting place is laid out: the glide leaves in the tap's own frame
    }
    setShown(open);
  }, [open, present, panel]);
  useEffect(() => {
    if (open || !present) return;
    const timer = window.setTimeout(() => setPresent(false), CLOSE_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [open, present]);
  return { present, shown: open && shown, gone: () => setPresent(false) };
}

/** Focus moves into the layer when it opens, Escape closes it, and the focus returns where it was when it closes. */
function useLayerFocus(open: boolean, panel: RefObject<HTMLElement>, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Read when the layer closes, while its panel is still on screen (it slides out first).
    const focusIsInLayer = () => Boolean(panel.current?.contains(document.activeElement));
    const frame = requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true }));
    function handleKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    }
    document.addEventListener("keydown", handleKey, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKey, true);
      // Back to the trigger — unless the student moved on to something else meanwhile (a file picker, the composer).
      if (before && (document.activeElement === document.body || focusIsInLayer())) before.focus({ preventScroll: true });
    };
  }, [open, panel]);
}

/** The focus lands on the layer itself: no ring on an entry the student never chose. */
const LayerFocus = () => <span tabIndex={-1} data-autofocus="" className="sr-only outline-none" />;

/** From one of the menu's pages to another, its height glides instead of jumping; `data-scrolls` on the panel while it holds more than it shows. */
function useMenuBody(panel: RefObject<HTMLElement>, present: boolean, page: string) {
  const body = useRef<HTMLDivElement>(null);
  const painted = useRef(0);
  useLayoutEffect(() => {
    const element = body.current;
    if (!present || !element) {
      painted.current = 0;
      return;
    }
    const from = painted.current;
    const to = element.offsetHeight;
    painted.current = to;
    if (from && Math.abs(to - from) > 1 && typeof element.animate === "function") {
      element.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: prefersReducedMotion() ? 160 : 300, easing: "cubic-bezier(0.32, 0.72, 0, 1)" });
    }
  }, [page, present]);
  useLayoutEffect(() => {
    const element = body.current;
    if (!present || !element) return;
    const read = () => {
      painted.current = element.offsetHeight;
      panel.current?.toggleAttribute("data-scrolls", element.scrollHeight > element.clientHeight + 1);
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [present, panel]);
  return body;
}

/** Let go this far down (a share of the sheet's height), or this fast (px/ms), the sheet leaves. */
const DISMISS_SHARE = 0.3;
const DISMISS_SPEED = 0.5;
/** A finger is a tap until it has travelled this far. */
const DRAG_FROM_PX = 7;

interface Pull {
  from: number;
  y: number;
  lastY: number;
  lastAt: number;
  speed: number;
  on: boolean;
}

/**
 * The Copilots' bottom sheet on phones: it glides up from the bottom edge on a
 * soft spring while the page dims behind it, follows the finger that pulls it
 * down, and leaves from wherever it is let go — or on a tap outside, or Escape.
 */
export function CopilotSheet({
  open,
  onOpenChange,
  label,
  page = "root",
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The sheet's name, read by screen readers. */
  label: string;
  /** Which page of the menu it shows. */
  page?: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const dim = useRef<HTMLDivElement>(null);
  const pull = useRef<Pull | null>(null);
  const pulledAt = useRef(-1000);
  const { present, shown, gone } = useLayer(open, panel);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const there = mounted && present;
  const body = useMenuBody(panel, there, page);
  useLayerFocus(open, panel, () => onOpenChange(false));
  // Reopened while it was leaving from under a finger: the page dims fully again.
  useLayoutEffect(() => {
    if (open) dim.current?.style.removeProperty("--pull");
  }, [open]);

  if (!there) return null;

  function startPull(event: ReactTouchEvent) {
    pull.current = null;
    if (event.touches.length !== 1 || !open) return;
    // More than the sheet can show: its list scrolls under the finger, and only its head pulls it down.
    if (panel.current?.hasAttribute("data-scrolls") && body.current?.contains(event.target as Node)) return;
    const y = event.touches[0].clientY;
    pull.current = { from: y, y: 0, lastY: y, lastAt: event.timeStamp, speed: 0, on: false };
  }

  function movePull(event: ReactTouchEvent) {
    const held = pull.current;
    const element = panel.current;
    if (!held || !element) return;
    const y = event.touches[0].clientY;
    if (!held.on) {
      if (Math.abs(y - held.from) < DRAG_FROM_PX) return;
      held.on = true;
      held.from = y; // from here on it moves with the finger: the first few pixels are not caught up
      element.setAttribute("data-drag", "");
      dim.current?.setAttribute("data-drag", "");
    }
    const travelled = y - held.from;
    // Upward it only gives a little.
    held.y = travelled >= 0 ? travelled : -14 * (1 - 1 / (1 - travelled / 60));
    const elapsed = Math.max(1, event.timeStamp - held.lastAt);
    held.speed = held.speed * 0.4 + ((y - held.lastY) / elapsed) * 0.6;
    held.lastY = y;
    held.lastAt = event.timeStamp;
    element.style.setProperty("--drag", `${held.y.toFixed(1)}px`);
    dim.current?.style.setProperty("--pull", Math.min(1, Math.max(0, held.y / element.offsetHeight)).toFixed(3));
  }

  function endPull(event: ReactTouchEvent) {
    const held = pull.current;
    const element = panel.current;
    pull.current = null;
    if (!held?.on || !element) return;
    pulledAt.current = event.timeStamp;
    const resting = event.timeStamp - held.lastAt > 90; // the finger stopped before it left: no throw
    element.removeAttribute("data-drag");
    dim.current?.removeAttribute("data-drag");
    if (held.y > element.offsetHeight * DISMISS_SHARE || (!resting && held.speed > DISMISS_SPEED && held.y > 10)) {
      onOpenChange(false);
      return;
    }
    element.style.removeProperty("--drag");
    dim.current?.style.removeProperty("--pull");
  }

  return createPortal(
    <>
      <div ref={dim} aria-hidden="true" data-open={shown ? "" : undefined} onClick={() => onOpenChange(false)} className="calm-sheet-dim" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-open={shown ? "" : undefined}
        className="calm calm-sheet"
        onTransitionEnd={(event) => {
          if (!open && event.target === event.currentTarget && event.propertyName === "transform") gone();
        }}
        onTouchStart={startPull}
        onTouchMove={movePull}
        onTouchEnd={endPull}
        onTouchCancel={endPull}
        onClickCapture={(event) => {
          // The finger that pulled the sheet and let it go on a tile chose nothing.
          if (event.timeStamp - pulledAt.current > 350) return;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <LayerFocus />
        <div className="calm-sheet-head" aria-hidden="true">
          <i />
        </div>
        <div ref={body} className="calm-sheet-body">
          <div>{children}</div>
        </div>
      </div>
    </>,
    document.body
  );
}

/** The same menu on a computer: a card right above the « + », out of the corner it was opened from. */
export function CopilotPopover({
  open,
  onOpenChange,
  label,
  page = "root",
  anchor,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  page?: string;
  /** The button it belongs to: a press on it is that button's, and Escape gives it the focus back. */
  anchor: RefObject<HTMLElement>;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const { present, shown, gone } = useLayer(open, panel);
  const body = useMenuBody(panel, present, page);
  const close = useRef(onOpenChange);
  close.current = onOpenChange;
  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (target && (panel.current?.contains(target) || anchor.current?.contains(target))) return;
      close.current(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      close.current(false);
      anchor.current?.focus();
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, anchor]);
  if (!present) return null;
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={label}
      data-open={shown ? "" : undefined}
      className="calm-popover"
      onTransitionEnd={(event) => {
        if (!open && event.target === event.currentTarget && event.propertyName === "transform") gone();
      }}
    >
      <div ref={body} className="calm-sheet-body">
        <div>{children}</div>
      </div>
    </div>
  );
}

/** A list sliding in from the left over its container (the Workspace's questions of the conversation), pushed back by the finger. */
export function CopilotDrawer({ open, onOpenChange, label, children, className }: { open: boolean; onOpenChange: (open: boolean) => void; label: string; children: ReactNode; className?: string }) {
  const panel = useRef<HTMLDivElement>(null);
  const push = useRef<{ x: number; y: number; dx: number; at: number; on: boolean } | null>(null);
  const { present, shown, gone } = useLayer(open, panel);
  useLayerFocus(open, panel, () => onOpenChange(false));
  if (!present) return null;

  function movePush(event: ReactTouchEvent) {
    const held = push.current;
    const element = panel.current;
    if (!held || !element) return;
    const { clientX, clientY } = event.touches[0];
    if (!held.on) {
      if (Math.abs(clientY - held.y) > 10) push.current = null;
      else if (clientX - held.x < -10) {
        held.on = true;
        held.x = clientX;
        element.setAttribute("data-drag", "");
      }
      return;
    }
    held.dx = Math.min(0, clientX - held.x);
    element.style.setProperty("--drag", `${held.dx}px`);
  }
  function endPush(event: ReactTouchEvent) {
    const held = push.current;
    const element = panel.current;
    push.current = null;
    if (!held?.on || !element) return;
    element.removeAttribute("data-drag");
    if (held.dx < -90 || held.dx / Math.max(1, event.timeStamp - held.at) < -0.4) onOpenChange(false);
    else element.style.removeProperty("--drag");
  }

  return (
    <>
      <div aria-hidden="true" data-open={shown ? "" : undefined} onClick={() => onOpenChange(false)} className="calm-pane-dim" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-open={shown ? "" : undefined}
        className={cn("calm-pane-drawer", className)}
        onTransitionEnd={(event) => {
          if (!open && event.target === event.currentTarget && event.propertyName === "transform") gone();
        }}
        onTouchStart={(event) => {
          const { clientX, clientY } = event.touches[0];
          push.current = { x: clientX, y: clientY, dx: 0, at: event.timeStamp, on: false };
        }}
        onTouchMove={movePush}
        onTouchEnd={endPush}
        onTouchCancel={endPush}
      >
        <LayerFocus />
        {children}
      </div>
    </>
  );
}
