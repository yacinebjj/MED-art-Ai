import { clamp } from "./clock";
import { cancelSpeech } from "./voice";
import type { Engine } from "./runner";

/**
 * Chrome input (prototype lines 1166–1250), scoped to the overlay: keyboard
 * shortcuts, drag to pan, two-finger pinch, wheel / ctrl-wheel zoom
 * (0.15–2.6), a 2.6 s manual hold while playing, double-click re-centre.
 * Every listener is attached on open and removed on close.
 */

export interface InputHooks {
  /** Esc: the overlay cancels a Q&A first, then closes. */
  onEscape(): void;
  /** M: the overlay owns the microphone. */
  onMic(): void;
  /** The page is being hidden for good: stop the mic and the request too. */
  onPageHide(): void;
}

function isTextField(node: EventTarget | null): boolean {
  const el = node as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT";
}

export function attachInput(engine: Engine, hooks: InputHooks): () => void {
  const { root, svg, cam } = engine.B;
  const cleanups: (() => void)[] = [];
  const on = <T extends Event>(target: EventTarget, type: string, fn: (e: T) => void, opts?: AddEventListenerOptions) => {
    target.addEventListener(type, fn as EventListener, opts);
    cleanups.push(() => target.removeEventListener(type, fn as EventListener, opts));
  };

  // Capture phase: the board answers first, and the page's own handlers behind it
  // (an expanded Studio section closing on Esc…) see the key already handled.
  on<KeyboardEvent>(window, "keydown", (e) => {
    if (e.defaultPrevented) return;
    if (e.key === "Escape") {
      e.preventDefault();
      hooks.onEscape();
      return;
    }
    if (isTextField(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const target = e.target as HTMLElement | null;
    // A focused button handles its own Space / Enter.
    if ((k === " " || k === "enter") && target && (target.tagName === "BUTTON" || target.getAttribute("role") === "menuitem")) return;
    if (k === " " || k === "k") {
      e.preventDefault();
      engine.togglePlay();
    } else if (k === "arrowright") {
      e.preventDefault();
      engine.next();
    } else if (k === "arrowleft") {
      e.preventDefault();
      engine.prev();
    } else if (k === "m") {
      e.preventDefault();
      hooks.onMic();
    } else if (k === "d") engine.toggleTheme();
    else if (k === "v") engine.toggleVoice();
    else if (k === "enter") engine.start();
  }, { capture: true });

  on<MouseEvent>(root, "mouseup", () => {
    const a = document.activeElement as HTMLElement | null;
    if (a && a.tagName === "BUTTON" && root.contains(a)) a.blur();
  });

  // iOS Safari: never let a pinch on the overlay zoom the page behind it.
  on(root, "gesturestart", (e) => e.preventDefault());
  on(root, "gesturechange", (e) => e.preventDefault());

  const hold = () => performance.now() + (engine.isPlaying() ? 2600 : 1e9);
  let drag: { x: number; y: number; cx: number; cy: number; id: number; moved: boolean } | null = null;
  let pinch: { x: number; y: number; d: number; s: number; cx: number; cy: number } | null = null;
  const pts = new Map<number, { x: number; y: number }>();
  // Pointer positions relative to the overlay root, the frame the safe area is measured in.
  const local = (e: { clientX: number; clientY: number }) => {
    const r = root.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const mid = () => {
    const [a, b] = Array.from(pts.values());
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
  };
  on<PointerEvent>(svg, "pointerdown", (e) => {
    pts.set(e.pointerId, local(e));
    if (pts.size === 2) {
      const m = mid();
      pinch = { ...m, s: cam.s, cx: cam.cx, cy: cam.cy };
      drag = null;
      return;
    }
    drag = { x: e.clientX, y: e.clientY, cx: cam.cx, cy: cam.cy, id: e.pointerId, moved: false };
  });
  on<PointerEvent>(svg, "pointermove", (e) => {
    if (pts.has(e.pointerId)) pts.set(e.pointerId, local(e));
    if (pinch && pts.size === 2) {
      // Two-finger pinch: zoom around the fingers, follow their midpoint.
      const m = mid();
      const sa = cam.safeArea();
      const ox = sa.x + sa.w / 2;
      const oy = sa.y + sa.h / 2;
      const wx = pinch.cx + (pinch.x - ox) / pinch.s;
      const wy = pinch.cy + (pinch.y - oy) / pinch.s;
      cam.s = clamp(pinch.s * (m.d / pinch.d), 0.15, 2.6);
      cam.cx = wx - (m.x - ox) / cam.s;
      cam.cy = wy - (m.y - oy) / cam.s;
      cam.manualUntil = hold();
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // The pointer may already be gone.
      }
      svg.classList.add(engine.B.cls.drag);
    }
    cam.cx = drag.cx - dx / cam.s;
    cam.cy = drag.cy - dy / cam.s;
    cam.manualUntil = hold();
  });
  const end = (e: PointerEvent) => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    drag = null;
    svg.classList.remove(engine.B.cls.drag);
  };
  on<PointerEvent>(svg, "pointerup", end);
  on<PointerEvent>(svg, "pointercancel", end);
  on<WheelEvent>(
    svg,
    "wheel",
    (e) => {
      e.preventDefault();
      const p = local(e);
      // Firefox may report lines or pages instead of pixels.
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      cam.zoomAround(p.x, p.y, cam.s * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)));
      cam.manualUntil = hold();
    },
    { passive: false }
  );
  on(svg, "dblclick", () => {
    cam.manualUntil = 0;
  });

  on(window, "resize", () => engine.refreshCamera(false));
  if (typeof ResizeObserver !== "undefined") {
    const dock = root.querySelector('[data-tb="dock"]');
    if (dock) {
      const ro = new ResizeObserver(() => engine.refreshCamera(false));
      ro.observe(dock);
      cleanups.push(() => ro.disconnect());
    }
  }
  on(window, "pagehide", () => {
    cancelSpeech();
    hooks.onPageHide();
  });
  on(document, "visibilitychange", () => {
    if (document.hidden) {
      engine.pause();
      engine.suspend();
    } else engine.wake();
  });

  return () => {
    for (const fn of cleanups.splice(0)) fn();
  };
}
