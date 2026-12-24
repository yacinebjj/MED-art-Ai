import { clamp, el, f1 } from "./clock";
import { classes } from "./board";
import { cancelSpeech } from "./voice";
import type { Engine } from "./runner";

/**
 * Chrome input, scoped to the overlay: keyboard shortcuts, two-finger and
 * Ctrl-wheel zoom, the mouse dragging the page, a tap on a picture (seen
 * closely) or on the closing question (the answer field opens). Scrolling is
 * the browser's own: nothing here slows a finger down. In draw mode
 * (Dessiner), one finger or the mouse draws the student's strokes and two
 * fingers still move the page. Every listener is attached on open and removed
 * on close.
 */

export interface InputHooks {
  /** Esc: the overlay leaves a picture or a question first, then closes. */
  onEscape(): void;
  /** M: the overlay owns the microphone. */
  onMic(): void;
  /** The page is being hidden for good: stop the mic and the request too. */
  onPageHide(): void;
}

interface Point {
  x: number;
  y: number;
}

/** A smooth path through the points (quadratic curves through their midpoints). */
function smoothPath(pts: Point[]): string {
  const [a] = pts;
  if (pts.length < 3) return `M${f1(a.x)} ${f1(a.y)}` + (pts.length === 2 ? `L${f1(pts[1].x)} ${f1(pts[1].y)}` : "l0.01 0");
  let d = `M${f1(a.x)} ${f1(a.y)}`;
  for (let i = 1; i < pts.length - 1; i++) d += `Q${f1(pts[i].x)} ${f1(pts[i].y)} ${f1((pts[i].x + pts[i + 1].x) / 2)} ${f1((pts[i].y + pts[i + 1].y) / 2)}`;
  const z = pts[pts.length - 1];
  return `${d}L${f1(z.x)} ${f1(z.y)}`;
}

function isTextField(node: EventTarget | null): boolean {
  const el = node as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT";
}

export function attachInput(engine: Engine, hooks: InputHooks): () => void {
  const { root } = engine.B;
  const { page } = engine;
  const { scroller } = page;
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
    if ((k === " " || k === "enter") && target && target.tagName === "BUTTON") return;
    const leap = scroller.clientHeight * 0.7;
    const scroll: Record<string, number | undefined> = { arrowdown: 130, arrowup: -130, pagedown: leap, pageup: -leap, home: -1e7, end: 1e7 };
    const dy = scroll[k];
    if (dy !== undefined) {
      e.preventDefault();
      page.scrollBy(dy);
    } else if (k === " " || k === "k") {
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

  on(scroller, "scroll", () => page.scrolled(), { passive: true });

  // ───────────── zoom ─────────────

  // iOS Safari: never let a pinch on the overlay zoom the page behind it.
  on(root, "gesturestart", (e) => e.preventDefault());
  on(root, "gesturechange", (e) => e.preventDefault());

  let pinch: number | null = null;
  const between = (t: TouchList) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1 });
  on<TouchEvent>(
    scroller,
    "touchstart",
    (e) => {
      page.touch(true);
      if (e.touches.length !== 2) return;
      // A second finger: a pinch, not a stroke (a short one was its first finger).
      if (ink) endInk(ink.pts.length > 8);
      const m = between(e.touches);
      pinch = m.d;
      page.beginZoom(m.x, m.y);
    },
    { passive: true }
  );
  on<TouchEvent>(
    scroller,
    "touchmove",
    (e) => {
      if (pinch === null || e.touches.length < 2) return;
      if (e.cancelable) e.preventDefault();
      const m = between(e.touches);
      page.moveZoom(m.d / pinch, m.x, m.y);
    },
    { passive: false }
  );
  const lift = (e: TouchEvent) => {
    if (pinch !== null && e.touches.length < 2) {
      pinch = null;
      page.endZoom();
    }
    if (!e.touches.length) page.touch(false);
  };
  on<TouchEvent>(scroller, "touchend", lift, { passive: true });
  on<TouchEvent>(scroller, "touchcancel", lift, { passive: true });

  let wheel: { k: number; timer: number } | null = null;
  on<WheelEvent>(
    scroller,
    "wheel",
    (e) => {
      if (!e.ctrlKey && !e.metaKey) {
        if (wheel) e.preventDefault();
        else page.userMoved();
        return;
      }
      e.preventDefault();
      // Firefox may report lines or pages instead of pixels.
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      if (!wheel) {
        wheel = { k: 1, timer: 0 };
        page.beginZoom(e.clientX, e.clientY);
      }
      window.clearTimeout(wheel.timer);
      wheel.k = clamp(wheel.k * Math.exp(-dy * 0.01), 0.2, 5);
      page.moveZoom(wheel.k, e.clientX, e.clientY);
      wheel.timer = window.setTimeout(() => {
        wheel = null;
        page.endZoom();
      }, 160);
    },
    { passive: false }
  );
  cleanups.push(() => window.clearTimeout(wheel?.timer));

  // ───────────── drawing, dragging, tapping ─────────────

  /** The student's stroke being drawn (draw mode), in page units. */
  let ink: { id: number; path: SVGPathElement; pts: Point[]; sx: number; sy: number } | null = null;
  let drag: { id: number; x: number; y: number; moved: boolean } | null = null;
  /** The last press drew or dragged the page: the click that follows is not a tap. */
  let moved = false;
  const endInk = (keep: boolean) => {
    if (!ink) return;
    if (keep) engine.noteAdded();
    else ink.path.remove();
    ink = null;
    page.hold(false);
  };
  const capture = (id: number) => {
    try {
      scroller.setPointerCapture(id);
    } catch {
      // The pointer may already be gone.
    }
  };
  on<PointerEvent>(scroller, "pointerdown", (e) => {
    moved = false;
    if (e.button !== 0 || !e.isPrimary) return;
    if (engine.drawMode) {
      const p = page.toPage(e.clientX, e.clientY);
      const path = el("path", { class: classes(engine.B, "note"), "stroke-width": f1(clamp(3.4 / page.scale, 1.6, 12)), d: smoothPath([p]) }, engine.noteLayer);
      ink = { id: e.pointerId, path, pts: [p], sx: e.clientX, sy: e.clientY };
      page.hold(true);
      capture(e.pointerId);
      return;
    }
    // The scrollbar is the browser's; so is a finger.
    if (e.pointerType !== "touch" && e.clientX < scroller.getBoundingClientRect().left + scroller.clientWidth) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    else if (e.pointerType !== "touch") page.userMoved();
  });
  on<PointerEvent>(scroller, "pointermove", (e) => {
    if (ink && e.pointerId === ink.id) {
      if (Math.hypot(e.clientX - ink.sx, e.clientY - ink.sy) < 1.5) return;
      ink.sx = e.clientX;
      ink.sy = e.clientY;
      ink.pts.push(page.toPage(e.clientX, e.clientY));
      ink.path.setAttribute("d", smoothPath(ink.pts));
      moved = true;
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      moved = true;
      capture(e.pointerId);
      scroller.classList.add(engine.B.cls.drag);
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    page.drag(dx, dy);
  });
  const end = (e: PointerEvent) => {
    if (ink && e.pointerId === ink.id) endInk(e.type !== "pointercancel");
    drag = null;
    scroller.classList.remove(engine.B.cls.drag);
  };
  on<PointerEvent>(scroller, "pointerup", end);
  on<PointerEvent>(scroller, "pointercancel", end);

  on<MouseEvent>(scroller, "click", (e) => {
    if (moved || engine.drawMode) return;
    const target = e.target as Element | null;
    // The closing question's box: the overlay opens the answer field.
    const box = target?.closest?.("[data-ask]");
    if (box) return engine.askFromBoard(box.getAttribute("data-ask") || "");
    const picture = target?.closest?.<HTMLElement>("[data-pic]");
    // From the keyboard, a click has no place: the picture's middle.
    if (!picture) return;
    const r = picture.getBoundingClientRect();
    const at = e.detail > 0 ? { x: e.clientX, y: e.clientY } : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    engine.lookAt(picture.dataset.pic ?? "", page.toPage(at.x, at.y));
  });
  on<MouseEvent>(scroller, "dblclick", (e) => {
    if (engine.drawMode || (e.target as Element | null)?.closest?.("[data-pic]")) return;
    page.resetZoom(false);
  });

  // ───────────── the screen ─────────────

  on(window, "resize", () => engine.refresh());
  if (typeof ResizeObserver !== "undefined") {
    const dock = root.querySelector('[data-tb="dock"]');
    if (dock) {
      const ro = new ResizeObserver(() => engine.refresh());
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
