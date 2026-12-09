import { clamp, lerp } from "./clock";

/**
 * Camera (prototype lines 258–312): the SVG viewBox frames the active zone
 * inside the safe area (top bar and dock excluded). Smoothing
 * k = 1 − e^(−3.2·dt); the zoom is eased in log space.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * T: the lesson's title band above zone A (first board). CD / BCD: down to zone D, the closing question under
 * the golden rule. ALL holds every zone.
 */
export const RG = {
  T: { x: 70, y: -125, w: 1490, h: 150 },
  TA: { x: 70, y: -125, w: 1490, h: 575 },
  A: { x: 70, y: 30, w: 1490, h: 420 },
  AB: { x: 70, y: 30, w: 1490, h: 870 },
  B: { x: 70, y: 450, w: 1490, h: 450 },
  BC: { x: 70, y: 450, w: 1490, h: 700 },
  C: { x: 70, y: 800, w: 1490, h: 350 },
  CD: { x: 70, y: 800, w: 1490, h: 490 },
  BCD: { x: 70, y: 450, w: 1490, h: 840 },
  ALL: { x: 50, y: -125, w: 1520, h: 1415 },
} as const satisfies Record<string, Rect>;

export type RegionName = keyof typeof RG;

export const QA_R: Rect = { x: 1700, y: 110, w: 820, h: 660 };

const MIN_READ = 0.5;
const MAX_S = 1.3;

export interface SafeArea {
  W: number;
  H: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export class Camera {
  cx = 800;
  cy = 550;
  s = 0.6;
  tcx = 800;
  tcy = 550;
  ts = 0.6;
  region: Rect = RG.ALL;
  item: Rect | null = null;
  overview = true;
  snap = true;
  manualUntil = 0;
  sa: SafeArea | null = null;
  private lastVB = "";

  constructor(
    private readonly svg: SVGSVGElement,
    /** The dot-grid rect, kept under the viewBox so panning never reaches its edge. */
    private readonly grid: SVGRectElement | null,
    private readonly measureSafeArea: () => SafeArea,
    /** prefers-reduced-motion: slower, gentler moves. */
    private readonly gentle: boolean
  ) {}

  safeArea(): SafeArea {
    return this.sa || (this.sa = this.measureSafeArea());
  }

  target(): void {
    const sa = this.safeArea();
    const r = this.region;
    const pad = 24;
    let s = Math.min(sa.w / (r.w + pad * 2), sa.h / (r.h + pad * 2), MAX_S);
    let cx = r.x + r.w / 2;
    let cy = r.y + r.h / 2;
    if (s < MIN_READ && !this.overview) {
      // Narrow screen: stay readable and follow what the pen is writing.
      s = MIN_READ;
      const vw = sa.w / s;
      const vh = sa.h / s;
      const it = this.item;
      if (it) {
        cx = it.x + Math.min(it.w, vw * 0.9) / 2;
        cy = it.y + it.h / 2;
      }
      cx = r.w + pad * 2 > vw ? clamp(cx, r.x - pad + vw / 2, r.x + r.w + pad - vw / 2) : r.x + r.w / 2;
      cy = r.h + pad * 2 > vh ? clamp(cy, r.y - pad + vh / 2, r.y + r.h + pad - vh / 2) : r.y + r.h / 2;
    }
    this.tcx = cx;
    this.tcy = cy;
    this.ts = s;
  }

  setRegion(r: Rect | null | undefined, overview = false): void {
    if (!r) return;
    this.region = r;
    this.overview = overview;
    this.item = null;
    this.target();
  }

  follow(b: Rect): void {
    this.item = b;
    this.target();
  }

  refresh(snap: boolean): void {
    this.sa = this.measureSafeArea();
    this.target();
    if (snap) this.snap = true;
  }

  step(dt: number): void {
    if (performance.now() >= this.manualUntil) {
      const k = this.snap ? 1 : 1 - Math.exp(-dt * (this.gentle ? 2 : 3.2));
      this.cx = lerp(this.cx, this.tcx, k);
      this.cy = lerp(this.cy, this.tcy, k);
      this.s = Math.exp(lerp(Math.log(this.s), Math.log(this.ts), k));
      this.snap = false;
    }
    const sa = this.safeArea();
    const s = this.s;
    const x = this.cx - (sa.x + sa.w / 2) / s;
    const y = this.cy - (sa.y + sa.h / 2) / s;
    const w = sa.W / s;
    const h = sa.H / s;
    const vb = `${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`;
    if (vb === this.lastVB) return;
    this.svg.setAttribute("viewBox", vb);
    this.lastVB = vb;
    if (this.grid) {
      // Snapped to the 36-unit pattern; the pattern is anchored to world space anyway.
      const gx = Math.floor(x / 36) * 36 - 72;
      const gy = Math.floor(y / 36) * 36 - 72;
      this.grid.setAttribute("x", String(gx));
      this.grid.setAttribute("y", String(gy));
      this.grid.setAttribute("width", String(Math.ceil(w / 36) * 36 + 216));
      this.grid.setAttribute("height", String(Math.ceil(h / 36) * 36 + 216));
    }
  }

  /** World point → overlay pixel (the frame the safe area is measured in), with the camera of this frame. */
  toScreen(wx: number, wy: number): { x: number; y: number } {
    const sa = this.safeArea();
    return { x: sa.x + sa.w / 2 + (wx - this.cx) * this.s, y: sa.y + sa.h / 2 + (wy - this.cy) * this.s };
  }

  /** Screen pixel → world point (for pinch / wheel zoom around the fingers). */
  zoomAround(clientX: number, clientY: number, nextScale: number): void {
    const sa = this.safeArea();
    const ox = clientX - (sa.x + sa.w / 2);
    const oy = clientY - (sa.y + sa.h / 2);
    const wx = this.cx + ox / this.s;
    const wy = this.cy + oy / this.s;
    this.s = clamp(nextScale, 0.15, 2.6);
    this.cx = wx - ox / this.s;
    this.cy = wy - oy / this.s;
  }
}
