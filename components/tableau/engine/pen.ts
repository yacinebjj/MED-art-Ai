import { f1 } from "./clock";
import type { TableauColor } from "@/lib/ai/tableau/types";

/** The pen tip that follows every stroke and letter (prototype lines 314–322); hides 420 ms after the last move. */
export type PenColor = TableauColor | "hl";

export class Pen {
  private hideAt = 0;
  private shown = false;

  constructor(private readonly node: SVGGElement) {}

  at(x: number, y: number, color?: PenColor | null): void {
    this.node.setAttribute("transform", `translate(${f1(x)} ${f1(y)})`);
    if (color) this.node.style.setProperty("--pc", `var(--${color})`);
    if (!this.shown) {
      this.node.style.opacity = "1";
      this.shown = true;
    }
    this.hideAt = performance.now() + 420;
  }

  tick(now: number): void {
    if (this.shown && now > this.hideAt) {
      this.node.style.opacity = "0";
      this.shown = false;
    }
  }

  hide(): void {
    this.node.style.opacity = "0";
    this.shown = false;
  }
}
