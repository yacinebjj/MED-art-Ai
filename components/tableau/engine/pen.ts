import type { Page } from "./page";
import type { TableauColor } from "@/lib/ai/tableau/types";

/**
 * The pen that rides every letter and stroke, and the small pill under it saying what MedArt is doing: writing
 * (handwriting), drawing (strokes, washes, highlights) or explaining (the voice runs, the pen rests on its last
 * point). Both are HTML nodes of the page: they scroll with the writing, and keep their size at any zoom. A move
 * keeps the pen busy for 420 ms.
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
  private lastPen = "";
  private lastPill = "";
  private color: PenColor | null = null;
  /** The pill waits under this height, in page units, whatever the pen does (null: right under the pen). */
  private floor: number | null = null;

  constructor(
    private readonly node: HTMLElement,
    private readonly pill: HTMLElement | null,
    private readonly page: Page,
    private readonly labels: Record<PenAction, string>,
    /** CSS module classes: shown, and resting (the pen lifted while the voice explains). */
    private readonly cls: { on: string; rest: string }
  ) {}

  /** The pen tip is at (x, y), in page units, writing or drawing. */
  at(x: number, y: number, color?: PenColor | null, mode: PenMode = "draw"): void {
    this.x = x;
    this.y = y;
    this.placed = true;
    this.mode = mode;
    this.movedAt = performance.now();
    if (color && color !== this.color) {
      this.color = color;
      this.node.style.setProperty("--pc", `var(--${color})`);
    }
  }

  /** What is being drawn ends at `y`: the pill waits under it, it never covers a drawing or words already written. */
  under(y: number | null): void {
    this.floor = y;
  }

  /** A wiped page: no last point to rest on. */
  reset(): void {
    this.placed = false;
    this.floor = null;
    this.movedAt = -1e9;
  }

  /** Every frame. `live`: the lesson or an answer is playing; `talking`: the voice runs. */
  tick(now: number, dt: number, live: boolean, talking: boolean): void {
    const busy = this.placed && now - this.movedAt < BUSY_MS;
    const action: PenAction | null = !live || !this.placed ? null : busy ? this.mode : talking ? "explain" : null;
    const shown = action !== null;
    if (shown !== this.penOn) {
      this.penOn = shown;
      this.node.classList.toggle(this.cls.on, shown);
    }
    const resting = action === "explain";
    if (resting !== this.resting) {
      this.resting = resting;
      this.node.classList.toggle(this.cls.rest, resting);
    }
    const s = this.page.scale;
    const x = this.x * s;
    const y = this.y * s;
    if (shown) {
      const t = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
      if (t !== this.lastPen) {
        this.node.style.transform = t;
        this.lastPen = t;
      }
    }
    this.tickPill(dt, action, x, y);
  }

  private tickPill(dt: number, action: PenAction | null, x: number, y: number): void {
    const pill = this.pill;
    if (!pill) return;
    if (action !== this.action) {
      this.action = action;
      if (action) {
        pill.textContent = this.labels[action];
        this.pillW = pill.offsetWidth;
      }
    }
    const show = action !== null;
    if (show !== this.pillOn) {
      this.pillOn = show;
      pill.classList.toggle(this.cls.on, show);
      if (show) this.pillSnap = true;
    }
    if (!show) return;
    // Under the line being written: that part of the page is still blank, the lines above stay readable.
    const tx = Math.max(2, Math.min(x + 16, this.page.W * this.page.scale - this.pillW - 2));
    const ty = this.floor === null ? y + 24 : Math.max(y + 24, this.floor * this.page.scale + 10);
    if (this.pillSnap) {
      this.px = tx;
      this.py = ty;
      this.pillSnap = false;
    } else {
      const k = 1 - Math.exp(-dt * 8);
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
