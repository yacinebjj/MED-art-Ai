import { clamp, el, lerp } from "./clock";

/**
 * Mode Tableau — the board as one page that grows downwards and scrolls like
 * any page: the browser scrolls it, so a finger always gets its own frame
 * rate. The page is measured in units; `--s` (pixels per unit) scales it all.
 *
 *  - Panes: one <svg> per section, so a letter being written only repaints
 *    its own section. Their coordinates are the page's.
 *  - Following: the page glides so that what is being written stays in the
 *    upper half of the screen. The student's own scroll stops it at once;
 *    « Suivre la leçon », or scrolling back to the pen, starts it again.
 *  - Zoom: two fingers, Ctrl + wheel, or a tap on a picture. A CSS transform
 *    during the gesture, then the real size: the ink is sharp again.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The pixels around the visible part of the page: the top bar above it, the dock under it. */
export interface Chrome {
  W: number;
  H: number;
  top: number;
  bottom: number;
}

export interface Pane {
  svg: SVGSVGElement;
  masks: SVGDefsElement;
  hl: SVGGElement;
  ink: SVGGElement;
  y0: number;
  h: number;
}

/** From this visible width (pixels) the board is laid out for a computer: pictures beside the text. */
const WIDE_FROM = 860;
/** Page widths, in units. Few of them, so that a small resize never lays the lesson out again. */
const NARROW: readonly number[] = [540, 600, 680, 800, 940, 1080];
const WIDE: readonly number[] = [1180, 1320, 1460, 1600];
export const MAX_ZOOM = 3;

/** The page for a visible width: its width in units and its scale. */
export function pageFor(safeW: number): { wide: boolean; W: number; s: number } {
  const wide = safeW >= WIDE_FROM;
  const list = wide ? WIDE : NARROW;
  const limit = wide ? 0.96 : 0.66;
  const W = list.find((w) => safeW / w <= limit) ?? list[list.length - 1];
  return { wide, W, s: wide ? Math.min(1, safeW / W) : safeW / W };
}

/** Critically damped: starts and stops softly, and can be sent somewhere else on the way. */
function damp(cur: number, target: number, vel: number, smooth: number, dt: number): [number, number] {
  const omega = 2 / smooth;
  const x = omega * dt;
  const k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel + omega * change) * dt;
  return [target + (change + temp) * k, (vel - omega * temp) * k];
}

interface Gesture {
  /** Page units under the fingers when it started, the zoom then, and where the page's corner was on screen. */
  wx: number;
  wy: number;
  zoom: number;
  ox: number;
  oy: number;
  k: number;
  x: number;
  y: number;
}

interface ZoomRun {
  t: number;
  dur: number;
  from: { zoom: number; x: number; y: number };
  to: { zoom: number; x: number; y: number };
  follow: boolean;
}

export class Page {
  W = 600;
  s = 0.6;
  wide = false;
  zoom = 1;
  /** Height of what is written, in units. */
  H = 0;
  following = true;
  private chrome: Chrome = { W: 0, H: 0, top: 64, bottom: 180 };
  /** Scroll position as last set or reported. */
  private top = 0;
  private lastSet = 0;
  private glide: { target: number; vel: number } | null = null;
  private spot: Rect | null = null;
  private userAt = -1e9;
  private touching = false;
  /** The page stays where it is until then: the student is drawing on it. */
  private heldUntil = 0;
  private gesture: Gesture | null = null;
  private zoomRun: ZoomRun | null = null;
  private readonly panes: Pane[] = [];

  constructor(
    readonly scroller: HTMLElement,
    private readonly sheet: HTMLElement,
    readonly node: HTMLElement,
    /** The real pictures, under the writing. */
    readonly pictures: HTMLElement,
    private readonly notes: SVGSVGElement,
    private readonly paneClass: string,
    private readonly measureChrome: () => Chrome,
    /** prefers-reduced-motion: gentler glides. */
    private readonly gentle: boolean
  ) {
    this.measure();
  }

  /** Pixels per unit, zoom included. */
  get scale(): number {
    return this.s * this.zoom;
  }

  /** Height of the visible part of the page, in pixels. */
  get viewH(): number {
    return Math.max(120, this.chrome.H - this.chrome.top - this.chrome.bottom);
  }

  /** Reads the screen again; true when the page has another width in units: its text must be laid out again. */
  measure(): boolean {
    const chrome = this.measureChrome();
    const side = chrome.W < 640 ? 10 : 26;
    const { wide, W, s } = pageFor(Math.max(260, chrome.W - 2 * side));
    const relayout = W !== this.W || wide !== this.wide;
    // The line being read stays where it is while the scale changes.
    const anchor = this.scale > 0 ? this.top / this.scale : 0;
    const rescaled = Math.abs(s - this.s) > 1e-4;
    this.chrome = chrome;
    this.W = W;
    this.s = s;
    this.wide = wide;
    this.apply();
    if (rescaled && !relayout && this.H > 0) this.scrollTo(anchor * this.scale);
    return relayout;
  }

  /** Writes the page's size: called when its scale, its height or the screen changed, never while something is written. */
  private apply(): void {
    const { scale, chrome } = this;
    const width = this.W * scale;
    const side = chrome.W < 640 ? 10 : 26;
    const sheetW = Math.max(chrome.W, width + 2 * side);
    this.node.style.setProperty("--s", scale.toFixed(4));
    this.node.style.setProperty("--W", String(this.W));
    this.node.style.width = `${width.toFixed(2)}px`;
    this.node.style.height = `${(this.H * scale).toFixed(2)}px`;
    this.node.style.left = `${Math.max(side, (sheetW - width) / 2).toFixed(2)}px`;
    this.node.style.top = `${chrome.top.toFixed(1)}px`;
    this.sheet.style.width = this.zoom > 1.001 ? `${sheetW.toFixed(1)}px` : "100%";
    // Room under the last line: it can always be read in the middle of the screen.
    this.sheet.style.height = `${Math.ceil(chrome.top + this.H * scale + chrome.bottom + this.viewH * 0.45)}px`;
    this.notes.setAttribute("viewBox", `0 0 ${this.W} ${Math.max(1, Math.ceil(this.H))}`);
  }

  /** The page now holds writing down to `h`. It never shrinks, except when it is cleared. */
  grow(h: number): void {
    if (h <= this.H) return;
    this.H = h;
    this.apply();
  }

  // ───────────── panes ─────────────

  pane(index: number): Pane | undefined {
    return this.panes[index];
  }

  openPane(y0: number): Pane {
    const svg = el("svg", { class: this.paneClass, "aria-hidden": "true" });
    const masks = el("defs", null, svg);
    const hl = el("g", null, svg);
    const ink = el("g", null, svg);
    const pane: Pane = { svg, masks, hl, ink, y0, h: 0 };
    svg.style.setProperty("--y", String(Math.round(y0)));
    this.panes.push(pane);
    this.sizePane(pane, y0 + 10);
    this.node.insertBefore(svg, this.notes);
    return pane;
  }

  sizePane(pane: Pane, bottom: number): void {
    const h = Math.ceil(bottom - pane.y0);
    if (h <= pane.h) return;
    pane.h = h;
    pane.svg.setAttribute("viewBox", `0 ${Math.round(pane.y0)} ${this.W} ${h}`);
    pane.svg.style.setProperty("--h", String(h));
  }

  clear(): void {
    for (const pane of this.panes.splice(0)) pane.svg.remove();
    this.pictures.textContent = "";
    this.H = 0;
    this.spot = null;
    this.glide = null;
    this.apply();
  }

  // ───────────── following ─────────────

  /** Something is being written at `r`: the page glides to it when it leaves the comfortable part of the screen. */
  follow(r: Rect): void {
    this.spot = r;
    if (!this.following || this.touching || this.heldUntil || this.zoom > 1.01 || this.zooming) return;
    const s = this.scale;
    const viewH = this.viewH;
    const from = this.glide ? this.glide.target : this.top;
    const top = r.y * s - from;
    const bottom = top + r.h * s;
    const tall = r.h * s > viewH * 0.62;
    if (top >= viewH * 0.02 && bottom <= viewH * (tall ? 1 : 0.76)) return;
    this.glideTo(r.y * s - viewH * (tall ? 0.05 : 0.32));
  }

  private glideTo(y: number): void {
    const target = Math.max(0, y);
    if (Math.abs(target - this.top) < 1) return;
    this.glide = { target, vel: this.glide?.vel ?? 0 };
  }

  /** Back to the pen, and following again. */
  resume(): void {
    this.following = true;
    this.heldUntil = 0;
    this.userAt = -1e9;
    if (this.zoom > 1.01) {
      this.resetZoom(true);
      return;
    }
    if (this.spot) this.follow(this.spot);
  }

  /** Where the page is, in units. */
  position(): number {
    return this.top / this.scale;
  }

  /** At once: to `y` (units), or to what was written last (null). */
  restore(y: number | null): void {
    this.glide = null;
    if (y !== null) this.scrollTo(y * this.scale);
    else if (this.spot) this.scrollTo(this.spot.y * this.scale - this.viewH * 0.32);
  }

  /** The student's pen is on the board, or has just left it: the page does not move under it. */
  hold(on: boolean): void {
    this.heldUntil = on ? Infinity : performance.now() + 2600;
    if (on) this.glide = null;
  }

  /** The lesson goes on out of sight. */
  get away(): boolean {
    return !this.following && !this.spotInSight();
  }

  /** The student scrolled: the page is theirs. */
  userMoved(): void {
    this.userAt = performance.now();
    this.glide = null;
    this.following = false;
  }

  touch(down: boolean): void {
    this.touching = down;
    this.userAt = performance.now();
    if (down) this.glide = null;
    // A tap stopped the page on its way: it goes on.
    else if (this.spot) this.follow(this.spot);
  }

  /** The scroller moved: us, or the student (a wheel, a finger, the scrollbar, a key). */
  scrolled(): void {
    const y = this.scroller.scrollTop;
    this.top = y;
    if (this.glide || this.gesture || this.zoomRun || Math.abs(y - this.lastSet) <= 3) return;
    this.lastSet = y;
    this.userMoved();
  }

  /** Scrolls by a key: glides there. */
  scrollBy(dy: number): void {
    const from = this.glide && !this.following ? this.glide : { target: this.top, vel: 0 };
    this.userMoved();
    const max = Math.max(0, this.scroller.scrollHeight - this.scroller.clientHeight);
    this.glide = { target: clamp(from.target + dy, 0, max), vel: from.vel };
  }

  /** Dragged with the mouse. */
  drag(dx: number, dy: number): void {
    this.userMoved();
    this.scroller.scrollTop -= dy;
    this.scroller.scrollLeft -= dx;
    this.top = this.scroller.scrollTop;
    this.lastSet = this.top;
  }

  scrollTo(y: number): void {
    const v = Math.max(0, y);
    this.top = v;
    this.lastSet = v;
    this.scroller.scrollTop = v;
  }

  /** The start of the page, at once. */
  home(): void {
    this.glide = null;
    this.zoomRun = null;
    this.gesture = null;
    this.node.style.transform = "";
    if (this.zoom !== 1) {
      this.zoom = 1;
      this.scroller.dataset.zoomed = "false";
      this.apply();
    }
    this.scrollTo(0);
    this.scroller.scrollLeft = 0;
    this.spot = null;
    this.following = true;
    this.heldUntil = 0;
  }

  /** Whether the pen's spot is in sight. */
  private spotInSight(): boolean {
    if (!this.spot || this.zoom > 1.01) return false;
    const y = (this.spot.y + this.spot.h / 2) * this.scale - this.top;
    return y > this.viewH * 0.04 && y < this.viewH * 0.9;
  }

  /** Every frame. */
  step(dt: number, now: number): void {
    if (this.zoomRun) this.stepZoom(dt);
    if (this.heldUntil && now >= this.heldUntil) {
      this.heldUntil = 0;
      if (this.spot) this.follow(this.spot);
    }
    if (this.glide) {
      const [y, vel] = damp(this.top, this.glide.target, this.glide.vel, this.gentle ? 0.6 : 0.42, dt);
      const done = Math.abs(y - this.glide.target) < 0.4 && Math.abs(vel) < 6;
      const next = done ? this.glide.target : y;
      if (Math.abs(next - this.lastSet) >= 0.2 || done) this.scrollTo(next);
      else this.top = next;
      if (done) this.glide = null;
      else this.glide.vel = vel;
      return;
    }
    // Scrolled back to the pen, and at rest: the lesson takes the page again.
    if (!this.following && !this.touching && !this.zooming && now - this.userAt > 900 && this.spotInSight()) this.following = true;
  }

  // ───────────── zoom ─────────────

  /** A point of the screen, in page units. */
  toPage(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.node.getBoundingClientRect();
    return { x: (clientX - r.left) / this.scale, y: (clientY - r.top) / this.scale };
  }

  get zooming(): boolean {
    return this.gesture !== null || this.zoomRun !== null;
  }

  beginZoom(clientX: number, clientY: number): void {
    if (this.zoomRun) this.finishZoomRun();
    this.glide = null;
    const r = this.node.getBoundingClientRect();
    const { scale } = this;
    this.gesture = { wx: (clientX - r.left) / scale, wy: (clientY - r.top) / scale, zoom: this.zoom, ox: r.left, oy: r.top, k: 1, x: clientX, y: clientY };
    this.node.style.transformOrigin = "0 0";
    this.node.style.willChange = "transform";
  }

  /** The gesture enlarged the page `k` times and its focal point is now at (clientX, clientY). */
  moveZoom(k: number, clientX: number, clientY: number): void {
    const g = this.gesture;
    if (!g) return;
    g.k = clamp(g.zoom * k, 1, MAX_ZOOM) / g.zoom;
    g.x = clientX;
    g.y = clientY;
    const scale = this.s * g.zoom * g.k;
    this.node.style.transform = `translate3d(${(clientX - g.wx * scale - g.ox).toFixed(1)}px,${(clientY - g.wy * scale - g.oy).toFixed(1)}px,0) scale(${g.k.toFixed(4)})`;
  }

  endZoom(): void {
    const g = this.gesture;
    if (!g) return;
    this.gesture = null;
    this.commitZoom(clamp(g.zoom * g.k, 1, MAX_ZOOM), g.wx, g.wy, g.x, g.y);
    this.userMoved();
  }

  /** Gives the page its real size at `zoom`, the point (wx, wy) of the page at (x, y) on the screen. */
  private commitZoom(zoom: number, wx: number, wy: number, x: number, y: number): void {
    this.zoom = zoom < 1.02 ? 1 : zoom;
    this.node.style.transform = "";
    this.node.style.willChange = "";
    this.apply();
    const box = this.scroller.getBoundingClientRect();
    const left = parseFloat(this.node.style.left) || 0;
    this.scrollTo(this.chrome.top + wy * this.scale - (y - box.top));
    this.scroller.scrollLeft = Math.max(0, left + wx * this.scale - (x - box.left));
    this.scroller.dataset.zoomed = String(this.zoom > 1);
  }

  /** Glides in on a part of the page (a picture that was tapped). */
  zoomOn(r: Rect, at: { x: number; y: number }): void {
    if (this.zooming) return;
    const s = this.s;
    const fit = Math.min((this.chrome.W * 0.94) / (r.w * s), (this.viewH * 0.94) / (r.h * s));
    const fill = Math.max((this.chrome.W * 0.94) / (r.w * s), (this.viewH * 0.8) / (r.h * s));
    // A plate lying down on a phone: as tall as the screen allows, the student slides along it.
    const zoom = clamp(fit > 1.5 ? fit : Math.min(fill, 2.6), 1.5, MAX_ZOOM);
    const box = this.scroller.getBoundingClientRect();
    const midX = box.left + this.chrome.W / 2;
    const midY = box.top + this.chrome.top + this.viewH / 2;
    // Never past the picture's edges when it is larger than the screen.
    const halfW = this.chrome.W / 2 / (s * zoom);
    const halfH = this.viewH / 2 / (s * zoom);
    const wx = r.w > 2 * halfW ? clamp(at.x, r.x + halfW, r.x + r.w - halfW) : r.x + r.w / 2;
    const wy = r.h > 2 * halfH ? clamp(at.y, r.y + halfH, r.y + r.h - halfH) : r.y + r.h / 2;
    this.userMoved();
    this.runZoom(zoom, wx, wy, midX, midY, false);
  }

  /** Back to the whole page's width, `follow`: then back to the pen. */
  resetZoom(follow = false): void {
    if (this.zoom <= 1.01 || this.zooming) return;
    const box = this.scroller.getBoundingClientRect();
    const midX = box.left + this.chrome.W / 2;
    const midY = box.top + this.chrome.top + this.viewH / 2;
    const at = this.toPage(midX, midY);
    this.runZoom(1, this.W / 2, at.y, midX, midY, follow);
  }

  private runZoom(zoom: number, wx: number, wy: number, x: number, y: number, follow: boolean): void {
    const r = this.node.getBoundingClientRect();
    const from = { zoom: this.zoom, x: r.left + wx * this.scale, y: r.top + wy * this.scale };
    this.beginZoom(from.x, from.y);
    this.zoomRun = { t: 0, dur: this.gentle ? 0.5 : 0.34, from, to: { zoom, x, y }, follow };
  }

  private stepZoom(dt: number): void {
    const run = this.zoomRun;
    if (!run) return;
    run.t = Math.min(run.dur, run.t + dt);
    const p = run.t / run.dur;
    const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    const zoom = Math.exp(lerp(Math.log(run.from.zoom), Math.log(run.to.zoom), e));
    this.moveZoom(zoom / run.from.zoom, lerp(run.from.x, run.to.x, e), lerp(run.from.y, run.to.y, e));
    if (p >= 1) this.finishZoomRun();
  }

  private finishZoomRun(): void {
    const run = this.zoomRun;
    const g = this.gesture;
    this.zoomRun = null;
    this.gesture = null;
    if (!run || !g) return;
    this.commitZoom(run.to.zoom, g.wx, g.wy, run.to.x, run.to.y);
    if (run.follow && this.spot) this.follow(this.spot);
  }
}
