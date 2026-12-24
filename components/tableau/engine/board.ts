import type { Jobs, Rng } from "./clock";
import type { Page, Rect } from "./page";
import type { Paths } from "./paths";
import type { Pen } from "./pen";
import type { Type } from "./rich";

/**
 * The per-instance state every drawing helper shares (two overlays must never
 * share a seed, a mask id or a job list). Each pane of the page draws through
 * its own view of the board: same pen, same clock, its own layers.
 */

/** CSS module class names (Tableau.module.css), passed in by the overlay. */
export type ClassMap = Readonly<Record<string, string>>;

export interface BoardIds {
  /** <linearGradient> used by the letter-reveal masks. */
  edge: string;
  /** Prefix of the generated mask ids. */
  prefix: string;
  /** Prefix of the drawings' paints in the overlay's <defs>: `${paint}r-red` (volume), `l-` (lumen), `f-` (fluid), `fib` / `drop` / `mesh` / `rbc` (textures). */
  paint: string;
}

export interface Board {
  root: HTMLElement;
  page: Page;
  /** The pane's layers: washes and highlights under the ink. */
  layers: { hl: SVGGElement; ink: SVGGElement };
  masks: SVGDefsElement;
  cls: ClassMap;
  ids: BoardIds;
  rng: Rng;
  paths: Paths;
  jobs: Jobs;
  pen: Pen;
  type: Type;
  /** A number no other mask of this board has. */
  nextId(): number;
  /** How much faster than a hand the board writes: a beat's writing keeps up with its narration. */
  readonly pace: number;
  /** prefers-reduced-motion is on. */
  gentle: boolean;
}

/** A drawn item's bounding box, plus its group for the marks. */
export interface ItemBox extends Rect {
  g?: SVGGElement;
}

export function classes(B: Board, ...names: string[]): string {
  return names.map((name) => B.cls[name] ?? name).join(" ");
}
