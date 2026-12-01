"use client";

import { useEffect, useState } from "react";
import { isEditableFocused, isPinchZoomed } from "@/lib/viewport";

/**
 * How much of the viewport's bottom the on-screen keyboard is currently
 * covering, in pixels — 0 when no keyboard is open. Derived from
 * window.visualViewport, which shrinks live as iOS Safari's keyboard
 * animates open/closed (Android gets the equivalent behavior "for free"
 * from the `interactiveWidget: "resizes-content"` viewport meta in
 * app/layout.tsx, so this hook mostly matters for iOS).
 *
 * Deliberately returns an INSET to add as extra bottom clearance, not a
 * replacement height for the page. An earlier version of this pattern set a
 * page's own container height directly to `visualViewport.height` — that
 * double-counts space already consumed above it (the shared Topbar/shell
 * chrome and, on the routes with the mobile bottom nav, that nav's own
 * floating footprint), so the page ends up TALLER than what's actually
 * visible even with no keyboard open, pushing its bottom-most content (a
 * Save button, a composer) out of view. Adding this inset as bottom
 * padding/margin on top of a naturally-sized (h-full) container avoids that
 * entirely: the container keeps the height its layout already gives it, and
 * only gains extra reserved space at the bottom while the keyboard is open.
 *
 * Measured at most once per animation frame: iOS fires several resize/scroll
 * events per frame while its keyboard slides, and each update re-renders the
 * whole page that uses this. Measuring on the next frame also means focus
 * moving from one field to another reads the new field — no one-frame drop
 * to 0 (and the layout jump it caused) between focusout and focusin.
 */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    let frame: number | null = null;

    function measure() {
      frame = null;
      if (!vv) return;
      // A pinch-zoom shrinks the visual viewport like a keyboard does —
      // without these two checks a zoom padded the page by hundreds of
      // pixels, and the padding could stick after zooming back out.
      if (isPinchZoomed(vv) || !isEditableFocused()) {
        setInset(0);
        return;
      }
      const covered = window.innerHeight - vv.height - vv.offsetTop;
      setInset(Math.max(0, Math.round(covered)));
    }

    function schedule() {
      if (frame === null) frame = window.requestAnimationFrame(measure);
    }

    measure();
    vv.addEventListener("resize", schedule);
    vv.addEventListener("scroll", schedule);
    window.addEventListener("focusin", schedule);
    window.addEventListener("focusout", schedule);
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      vv.removeEventListener("resize", schedule);
      vv.removeEventListener("scroll", schedule);
      window.removeEventListener("focusin", schedule);
      window.removeEventListener("focusout", schedule);
    };
  }, []);

  return inset;
}
