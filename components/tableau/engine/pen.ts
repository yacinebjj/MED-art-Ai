import type { Camera, SafeArea } from "./camera";
import type { TableauColor } from "@/lib/ai/tableau/types";

/**
 * The pen that rides every letter and stroke, and the floating pill beside it saying what MedArt is doing:
 * writing (handwriting), drawing (strokes, washes, highlights) or explaining (the voice runs, the pen rests on
 * its last point). Both are HTML nodes over the board, placed in screen space from the camera every frame, so
 * the pen keeps its size at any zoom. A move keeps the pen busy for 420 ms (prototype lines 314–322).
 */
export type PenColor = TableauColor | "hl" | "sage" | "sky";
export type PenMode = "write" | "draw";
export type PenAction = PenMode | "explain";

const BUSY_MS = 420;

export class Pen {
  private x = 0;
  private y = 0;
  private placed = false;
  private movedAt = -1e9;
  private mode: PenMode = "draw";
  private action: PenAction | null = null;
  private penOn = false;
  private resting = false;
  private pillOn = false;
  private pillSnap = true;
  private px = 0;
  private py = 0;
  private pillW = 0;
  private pillH = 0;
  private lastPen = "";
  private lastPill = "";

  constructor(
    private readonly node: HTMLElement,
    private readonly pill: HTMLElement | null,
    private readonly cam: Camera,
    private readonly labels: Record<PenAction, string>,
    /** CSS module classes: shown, and resting (the pen lifted while the voice explains). */
    private readonly cls: { on: string; rest: string }
  ) {}

  /** The pen tip is at (x, y), in world units, writing or drawing. */
  at(x: number, y: number, color?: PenColor | null, mode: PenMode = "draw"): void {
    this.x = x;
    this.y = y;
    this.placed = true;
    this.mode = mode;
    this.movedAt = performance.now();
    if (color) this.node.style.setProperty("--pc", `var(--${color})`);
  }

  /** A wiped board: no last point to rest on. */
  reset(): void {
    this.placed = false;
    this.movedAt = -1e9;
  }

  /** Every frame, after the camera. `live`: the lesson or an answer is playing; `talking`: the voice runs. */
  tick(now: number, dt: number, live: boolean, talking: boolean): void {
    const busy = this.placed && now - this.movedAt < BUSY_MS;
    const action: PenAction | null = !live ? null : busy ? this.mode : talking ? "explain" : null;
    const sa = this.cam.safeArea();
    const p = this.cam.toScreen(this.x, this.y);
    const inView = this.placed && p.x > sa.x - 2 && p.x < sa.x + sa.w + 2 && p.y > sa.y - 2 && p.y < sa.y + sa.h + 2;
    const showPen = action !== null && inView;
    if (showPen !== this.penOn) {
      this.penOn = showPen;
      this.node.classList.toggle(this.cls.on, showPen);
    }
    const resting = action === "explain";
    if (resting !== this.resting) {
      this.resting = resting;
      this.node.classList.toggle(this.cls.rest, resting);
    }
    if (showPen) {
      const t = `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0)`;
      if (t !== this.lastPen) {
        this.node.style.transform = t;
        this.lastPen = t;
      }
    }
    this.tickPill(dt, action, showPen ? p : null, sa);
  }

  private tickPill(dt: number, action: PenAction | null, at: { x: number; y: number } | null, sa: SafeArea): void {
    const pill = this.pill;
    if (!pill) return;
    if (action !== this.action) {
      this.action = action;
      if (action) {
        pill.textContent = this.labels[action];
        this.pillW = pill.offsetWidth;
        this.pillH = pill.offsetHeight;
      }
    }
    const show = action !== null;
    if (show !== this.pillOn) {
      this.pillOn = show;
      pill.classList.toggle(this.cls.on, show);
      if (show) this.pillSnap = true;
    }
    if (!show) return;
    // Beside the pencil, on the line being written (the words ahead are not there yet, the lines above stay
    // readable); near the right edge, under the pen; without a pen in view, above the dock.
    let tx = at ? at.x + 46 : sa.x + (sa.w - this.pillW) / 2;
    let ty = at ? at.y - 22 - this.pillH / 2 : sa.y + sa.h - this.pillH - 8;
    if (at && tx + this.pillW > sa.x + sa.w - 6) {
      tx = at.x - this.pillW / 2;
      ty = at.y + 18;
    }
    tx = Math.max(sa.x + 6, Math.min(tx, sa.x + sa.w - this.pillW - 6));
    ty = Math.max(sa.y + 4, Math.min(ty, sa.y + sa.h - this.pillH - 4));
    if (this.pillSnap) {
      this.px = tx;
      this.py = ty;
      this.pillSnap = false;
    } else {
      const k = 1 - Math.exp(-dt * 9);
      this.px += (tx - this.px) * k;
      this.py += (ty - this.py) * k;
    }
    const t = `translate3d(${this.px.toFixed(1)}px,${this.py.toFixed(1)}px,0)`;
    if (t !== this.lastPill) {
      pill.style.transform = t;
      this.lastPill = t;
    }
  }
}
