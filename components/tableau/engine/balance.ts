import { ABORT, ease, el, tween, type Ctx } from "./clock";
import type { Board } from "./board";
import type { Rect } from "./camera";
import { draw } from "./strokes";
import { write } from "./handwriting";
import type { TableauColor } from "@/lib/ai/tableau/types";

/**
 * The balance (prototype lines 538–590): a spring-loaded beam whose pans stay
 * vertical. A positive angle means the right pan goes down; the tilt is a
 * damped spring with ω = 2π·0.9, ζ = 0.3.
 */

export interface PanLabel {
  t: string;
  c?: TableauColor;
  under?: string;
}

export interface Balance {
  box: Rect;
  draw(ctx: Ctx, labels: [PanLabel | null, PanLabel | null]): Promise<void>;
  tilt(ctx: Ctx, to: number, dur?: number): Promise<void>;
  readonly angle: number;
}

export function createBalance(B: Board, layer: Element, cx: number, cy: number, o: { half?: number; hang?: number; panW?: number } = {}): Balance {
  const half = o.half || 250;
  const hang = o.hang || 118;
  const pw = o.panW || 200;
  const { rLine, rArc, rEllipse } = B.paths;
  const g = el("g", null, layer);
  const fixed = el("g", null, g);
  const beam = el("g", null, g);
  const pans = [el("g", null, g), el("g", null, g)];
  let ang = 0;
  const ends = (a: number): [number, number][] => {
    const r = (a * Math.PI) / 180;
    return [
      [cx - Math.cos(r) * half, cy - Math.sin(r) * half],
      [cx + Math.cos(r) * half, cy + Math.sin(r) * half],
    ];
  };
  const e0 = ends(0);
  function place(a: number) {
    ang = a;
    beam.setAttribute("transform", `rotate(${a.toFixed(2)} ${cx} ${cy})`);
    const e = ends(a);
    pans.forEach((p, i) => p.setAttribute("transform", `translate(${(e[i][0] - e0[i][0]).toFixed(2)} ${(e[i][1] - e0[i][1]).toFixed(2)})`));
  }
  const api: Balance = {
    box: { x: cx - half - pw / 2, y: cy - 60, w: half * 2 + pw, h: hang + 260 },
    async draw(ctx, labels) {
      B.cam.follow(api.box);
      await draw(B, ctx, fixed, rLine(cx - 100, cy + 262, cx + 100, cy + 262), "slate", 3.8);
      await draw(B, ctx, fixed, rLine(cx, cy + 14, cx, cy + 260), "slate", 3.8);
      await draw(B, ctx, fixed, `M${cx - 58} ${cy + 262}Q${cx} ${cy + 226} ${cx + 58} ${cy + 262}`, "slate", 3);
      await draw(B, ctx, fixed, rArc(cx, cy, 60, -150, -30), "slate", 2.2);
      await draw(B, ctx, fixed, rLine(cx, cy - 56, cx, cy - 66, 0.2), "slate", 2.2);
      await draw(B, ctx, beam, rLine(cx - half - 10, cy, cx + half + 10, cy), "slate", 4.4);
      await draw(B, ctx, beam, rLine(cx, cy - 4, cx, cy - 50, 0.3), "blue", 3);
      await draw(B, ctx, fixed, rEllipse(cx, cy, 9, 9, 0.1), "slate", 3.2);
      for (const i of [0, 1]) {
        const ex = i ? cx + half : cx - half;
        const by = cy + hang;
        await draw(B, ctx, pans[i], rLine(ex, cy + 5, ex - pw / 2 + 8, by), "slate", 2.4);
        await draw(B, ctx, pans[i], rLine(ex, cy + 5, ex + pw / 2 - 8, by), "slate", 2.4);
        await draw(B, ctx, pans[i], `M${ex - pw / 2} ${by}Q${ex} ${by + 104} ${ex + pw / 2} ${by}`, "slate", 3.6);
        await draw(B, ctx, pans[i], rLine(ex - pw / 2 - 8, by, ex + pw / 2 + 8, by), "slate", 3.6);
        const lb = labels[i];
        if (lb) {
          await write(B, ctx, pans[i], ex, by + 38, lb.t, { size: 27, color: lb.c || "blue", anchor: "middle", maxW: pw - 50, follow: false });
          if (lb.under) await write(B, ctx, pans[i], ex, by + 98, lb.under, { size: 33, color: "slate", anchor: "middle", maxW: 300, follow: false });
        }
      }
    },
    async tilt(ctx, to, dur = 1.9) {
      if (ctx.aborted) throw ABORT;
      const from = ang;
      if (ctx.ff) {
        place(to);
        return;
      }
      const w = 2 * Math.PI * 0.9;
      const z = 0.3;
      const wd = w * Math.sqrt(1 - z * z);
      await tween(
        ctx,
        dur,
        (_e, raw) => {
          const t = raw * dur;
          place(raw >= 1 ? to : to + (from - to) * Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t)));
        },
        ease.lin
      );
    },
    get angle() {
      return ang;
    },
  };
  place(0);
  return api;
}
