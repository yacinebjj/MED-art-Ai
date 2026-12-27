import type { SlidesLanguage } from "@/lib/slides/constants";
import type { SlidesDeck } from "@/lib/slides/schema";

/** What the browser receives of a course's slides (types only: safe in client code). */

/** pending: ordered, nobody draws it yet. drawing: the one image call is running. */
export type SheetState = "pending" | "drawing" | "ready" | "failed";

/** One finished illustration. Null in its place: the slide shows its HTML/SVG version. */
export interface SlideAsset {
  src: string;
  w: number;
  h: number;
  /** The background the model really gave it, sampled in its corners. */
  bg: string;
  /** It had no flat background at its edges: they are faded in CSS. */
  fade: boolean;
}

export interface DeckView {
  deck: SlidesDeck;
  sheet: SheetState;
  /** Twelve entries, by asset_index - 1. */
  images: (SlideAsset | null)[];
}

export interface SlidesStatus {
  /** The generation running for this course, if any. `outlined`: its illustrations are known and can be drawn. */
  running: { deckId: string; language: SlidesLanguage; startedAt: string; outlined: boolean; sheet: SheetState } | null;
  /** The course's current deck. */
  current: DeckView | null;
}
