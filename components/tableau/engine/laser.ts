import { plainWords } from "@/lib/ai/tableau/plates";
import type { Board } from "./board";
import { SPOT_STOP, type Spot } from "./figures";

const SVGNS = "http://www.w3.org/2000/svg";
/** A one-letter name (P, T, 0) is pointed at only right after one of these (l'onde P, phase 0, the T wave). */
const LETTER_CUE = new Set(["onde", "ondes", "wave", "waves", "phase", "segment", "intervalle", "interval", "complexe", "complex", "pic", "peak", "point", "pole"]);
/** Seconds the dot rests on what was named before it fades. */
const HOLD = 1.8;

const tokensOf = (word: string): string[] => plainWords(word).split(" ").filter(Boolean);
/** The same word, give or take a plural. */
const same = (a: string, b: string): boolean => a === b || (a.length > 3 && b.length > 3 && a.replace(/[sx]$/, "") === b.replace(/[sx]$/, ""));

/** The spot the caption word `i` names: a two-word name on its second word (or on a first word no other spot has), else a one-word name; the latest drawing first. */
function find(words: readonly string[], i: number, spots: readonly Spot[]): Spot | null {
  const own = tokensOf(words[i]);
  if (!own.length) return null;
  const before = i > 0 ? tokensOf(words[i - 1]) : [];
  const stream = before.concat(own);
  let best: Spot | null = null;
  let bestScore = 0;
  for (let j = before.length; j < stream.length; j++) {
    const t = stream[j];
    if (SPOT_STOP.has(t)) continue;
    const prev = j > 0 ? stream[j - 1] : "";
    for (let s = spots.length - 1; s >= 0; s--) {
      const k = spots[s].tokens;
      let score = 0;
      if (k.length === 2) {
        if (same(t, k[1]) && same(prev, k[0])) score = 3;
        else if (k[0].length >= 6 && same(t, k[0]) && !spots.some((o, n) => n !== s && o.tokens.some((x) => same(x, k[0])))) score = 1;
      } else if (k.length === 1 && same(t, k[0]) && (t.length > 1 || LETTER_CUE.has(prev))) score = 2;
      if (score > bestScore) {
        best = spots[s];
        bestScore = score;
      }
    }
  }
  return best;
}

/**
 * Tableau Live 2.0 — the laser pointer. When the voice names something drawn on the board (a pin, a callout,
 * a node of a tree, a step of a cascade…), a red dot glides to it, rests, then fades. Three plain circles moved
 * by a transform: no filter, no layout, and nothing at all to do once it has faded.
 */
export class Laser {
  private x = 0;
  private y = 0;
  private tx = 0;
  private ty = 0;
  private alpha = 0;
  private hold = 0;

  constructor(
    private readonly g: SVGGElement | null,
    private readonly B: Board
  ) {
    if (!g) return;
    for (const [r, o] of [
      [26, 0.13],
      [13, 0.28],
      [6.5, 0.95],
    ] as const) {
      const c = document.createElementNS(SVGNS, "circle");
      c.setAttribute("r", String(r));
      c.setAttribute("fill-opacity", String(o));
      g.appendChild(c);
    }
    g.style.opacity = "0";
  }

  /** The caption reached word `i`: the dot goes to the spot it names, if any. */
  word(words: readonly string[], i: number, spots: readonly Spot[]): void {
    if (!this.g || !spots.length) return;
    const spot = find(words, i, spots);
    if (!spot) return;
    this.tx = spot.x;
    this.ty = spot.y;
    // From nowhere (or with reduced motion) it appears in place; else it glides.
    if (this.alpha < 0.05 || this.B.gentle) this.place(spot.x, spot.y);
    this.hold = HOLD;
  }

  tick(dt: number): void {
    if (!this.g || (this.hold <= 0 && this.alpha <= 0)) return;
    this.hold = Math.max(0, this.hold - dt);
    const a = this.hold > 0 ? Math.min(1, this.alpha + dt / 0.15) : Math.max(0, this.alpha - dt / 0.4);
    if (a !== this.alpha) {
      this.alpha = a;
      this.g.style.opacity = a.toFixed(3);
    }
    const dx = this.tx - this.x;
    const dy = this.ty - this.y;
    if (Math.abs(dx) > 0.3 || Math.abs(dy) > 0.3) {
      const k = 1 - Math.exp(-dt / 0.09);
      this.place(this.x + dx * k, this.y + dy * k);
    } else if (dx || dy) this.place(this.tx, this.ty);
  }

  /** Off at once (a wiped or turned board). */
  hide(): void {
    this.hold = 0;
    this.alpha = 0;
    if (this.g) this.g.style.opacity = "0";
  }

  private place(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.g?.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  }
}
