"use client";

import { useEffect, useId, useRef, useState, type ReactNode, type RefObject, type TouchEvent } from "react";
import { createPortal } from "react-dom";
import { X } from "@/components/assistant/CopilotIcons";
import { cn } from "@/lib/utils";

/** How far (px) a downward drag on the sheet's head must travel to dismiss it. */
const DISMISS_DRAG_PX = 72;
/** Safety net: a closing sheet unmounts after this even if its animation never reports its end. */
const CLOSE_FALLBACK_MS = 320;

/** True while the element is visible to the student: mounted, or still playing its closing animation. */
function usePresence(open: boolean) {
  const [present, setPresent] = useState(open);
  const [closing, setClosing] = useState(false);
  const presentRef = useRef(present);
  presentRef.current = present;
  useEffect(() => {
    if (open) {
      setPresent(true);
      setClosing(false);
      return;
    }
    if (!presentRef.current) return;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setPresent(false);
      setClosing(false);
    }, CLOSE_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [open]);
  const done = () => {
    setPresent(false);
    setClosing(false);
  };
  return { present, closing, done };
}

/** Focus moves into the layer when it opens, Escape closes it, and the focus returns where it was when it closes. */
function useLayerFocus(open: boolean, panelRef: RefObject<HTMLElement>, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Read when the layer closes, while its panel is still on screen (it slides out first).
    const focusIsInLayer = () => Boolean(panelRef.current?.contains(document.activeElement));
    const frame = requestAnimationFrame(() => {
      const first = panelRef.current?.querySelector<HTMLElement>("[data-autofocus], button:not([disabled]), [href], input, [tabindex]:not([tabindex='-1'])");
      first?.focus({ preventScroll: true });
    });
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
  }, [open, panelRef]);
}

/**
 * The Copilots' bottom sheet on phones (the "+" tools of both Copilots). It
 * replaces a full modal dialog whose scroll lock restyled the whole page —
 * the long conversation behind it included — on every open and close, and
 * whose blurred backdrop recomputed every frame: the "+" lagged. This one is
 * a portal with a plain dim and a panel that slides up on the app's sheet
 * curve (app/globals.css .copilot-sheet-*), drags down or taps outside to
 * close, Escape on a keyboard, and gives the focus back to the "+".
 */
export function CopilotSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  bare = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The sheet's name — shown as its title, or only read by screen readers when `bare`. */
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  /** Gemini's format: no title and no ✕ — the grabber alone, the content flush under it. */
  bare?: boolean;
}) {
  const { present, closing, done } = usePresence(open);
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startY: number; dy: number } | null>(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => setMounted(true), []);
  useLayerFocus(open, panelRef, () => onOpenChange(false));

  if (!mounted || !present) return null;

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    dragRef.current = { startY: event.touches[0].clientY, dy: 0 };
  }
  function handleTouchMove(event: TouchEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    const panel = panelRef.current;
    if (!drag || !panel) return;
    drag.dy = Math.max(0, event.touches[0].clientY - drag.startY);
    panel.style.transform = `translateY(${drag.dy}px)`;
  }
  function handleTouchEnd() {
    const drag = dragRef.current;
    const panel = panelRef.current;
    dragRef.current = null;
    if (!drag || !panel) return;
    panel.style.transform = "";
    if (drag.dy > DISMISS_DRAG_PX) onOpenChange(false);
  }

  return createPortal(
    <>
      <div aria-hidden="true" data-closing={closing ? "" : undefined} onClick={() => onOpenChange(false)} className="copilot-sheet-dim fixed inset-0 z-[100] bg-black/40 dark:bg-black/60" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={bare ? title : undefined}
        aria-labelledby={bare ? undefined : titleId}
        aria-describedby={description ? descriptionId : undefined}
        data-closing={closing ? "" : undefined}
        onAnimationEnd={(event) => {
          if (closing && event.target === event.currentTarget) done();
        }}
        className={cn(
          "copilot-sheet-panel fixed inset-x-0 bottom-0 z-[101] mx-auto flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-[28px] bg-white pb-[max(0.75rem,env(safe-area-inset-bottom))] text-foreground shadow-[0_-24px_60px_-24px_rgba(15,23,42,0.4)] transition-transform duration-200 ease-out",
          bare ? "dark:bg-[#1c1e22]" : "ring-1 ring-black/[0.05] dark:bg-[#15181e] dark:ring-white/[0.08]",
          className
        )}
      >
        <div onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd} onTouchCancel={handleTouchEnd} className={cn("shrink-0 touch-none px-5", bare ? "pb-3 pt-2.5" : "pb-2 pt-2.5")}>
          <div aria-hidden="true" className="mx-auto h-1.5 w-10 rounded-full bg-black/[0.14] dark:bg-white/20" />
          {/* Bare: the focus lands on the sheet itself, not on its first tile (no focus ring on a tile the student never chose). */}
          {bare && <span tabIndex={-1} data-autofocus className="sr-only outline-none" />}
          <div className={cn("mt-3 flex items-center justify-between gap-3", bare && "hidden")}>
            <h2 id={titleId} className="text-[17px] font-semibold tracking-[-0.01em]">
              {title}
            </h2>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Fermer"
              className="-mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/[0.05] text-slate-600 transition-[transform,background-color] active:scale-90 dark:bg-white/[0.08] dark:text-white/70"
            >
              <X className="h-[18px] w-[18px]" strokeWidth={2.2} />
            </button>
          </div>
          {description && (
            <p id={descriptionId} className="sr-only">
              {description}
            </p>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </>,
    document.body
  );
}

/**
 * A drawer sliding in from the left over its container (the workspace
 * Co-pilot's list of questions): absolutely placed inside the nearest
 * positioned ancestor, a plain dim behind it, the same open/close motion and
 * focus handling as CopilotSheet.
 */
export function CopilotDrawer({
  open,
  onOpenChange,
  label,
  children,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const { present, closing, done } = usePresence(open);
  const panelRef = useRef<HTMLDivElement>(null);
  useLayerFocus(open, panelRef, () => onOpenChange(false));
  if (!present) return null;
  return (
    <>
      <div aria-hidden="true" data-closing={closing ? "" : undefined} onClick={() => onOpenChange(false)} className="copilot-sheet-dim absolute inset-0 z-40 bg-black/30 dark:bg-black/55" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-closing={closing ? "" : undefined}
        onAnimationEnd={(event) => {
          if (closing && event.target === event.currentTarget) done();
        }}
        className={cn(
          "copilot-drawer-panel absolute inset-y-0 left-0 z-50 flex w-[min(21rem,86%)] flex-col bg-white shadow-[24px_0_60px_-30px_rgba(15,23,42,0.45)] ring-1 ring-black/[0.05] dark:bg-[#14171c] dark:ring-white/[0.07]",
          className
        )}
      >
        {children}
      </div>
    </>
  );
}
