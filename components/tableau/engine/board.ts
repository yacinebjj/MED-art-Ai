import type { Camera, Rect } from "./camera";
import type { Jobs, Rng } from "./clock";
import type { Paths } from "./paths";
import type { Pen } from "./pen";

/**
 * The per-instance state every drawing helper shares (the prototype kept it
 * in module globals; two overlays must never share a seed, a mask id or a
 * job list).
 */

/** CSS module class names (Tableau.module.css), passed in by the overlay. */
export type ClassMap = Readonly<Record<string, string>>;

export interface BoardIds {
  /** <linearGradient> used by the letter-reveal masks. */
  edge: string;
  /** The highlighter's rough-edge filter. */
  rough: string;
  /** Prefix of the generated mask ids. */
  prefix: string;
}

export interface Board {
  root: HTMLElement;
  svg: SVGSVGElement;
  masks: SVGDefsElement;
  layers: { hl: SVGGElement; ink: SVGGElement; qa: SVGGElement };
  cls: ClassMap;
  ids: BoardIds;
  rng: Rng;
  paths: Paths;
  jobs: Jobs;
  cam: Camera;
  pen: Pen;
  uid: number;
  /** prefers-reduced-motion is on. */
  gentle: boolean;
}

/** A drawn item's bounding box, plus its group for the dark-mode « on-hl » ink. */
export interface ItemBox extends Rect {
  g?: SVGGElement;
}

export function classes(B: Board, ...names: string[]): string {
  return names.map((name) => B.cls[name] ?? name).join(" ");
}
