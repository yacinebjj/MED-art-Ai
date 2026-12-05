import { ease, tween, type Ctx } from "./clock";
import type { Board } from "./board";
import { QA_R, type Rect } from "./camera";
import { draw } from "./strokes";
import { write } from "./handwriting";
import { drawGraph } from "./visuals";
import { QA_GRAPH } from "./layout";
import { escapeHtml, type Caption } from "./narration";
import { visibleLength } from "@/lib/ai/tableau/text";
import type { TableauAnswer, TableauAnswerLine } from "@/lib/ai/tableau/types";

/**
 * Mic Q&A drawing (prototype lines 1094–1164): the answer frame grows with
 * its content on the right of the board; a graph answer is 660 tall.
 */

export function qaLineSize(line: TableauAnswerLine): number {
  if (!line.big) return 31;
  const n = visibleLength(line.text);
  return n <= 12 ? 46 : n <= 20 ? 42 : 36;
}

function linesHeight(answer: TableauAnswer): number {
  return answer.lines.reduce((sum, line) => sum + qaLineSize(line) + 35, 0);
}

export function qaRect(answer: TableauAnswer): Rect {
  const hl = linesHeight(answer);
  return { x: QA_R.x, y: QA_R.y, w: QA_R.w, h: answer.graph ? Math.max(QA_R.h, 172 + hl + 290) : Math.max(360, 172 + hl) };
}

/** The question typed into the caption, letter by letter. */
export function typeCap(ctx: Ctx, caption: Caption, who: string, text: string, quotes: [string, string]): Promise<void> {
  const n = text.length;
  return tween(ctx, Math.max(0.9, n / 26), (_e, raw) => caption.set(`<span class="${caption.whoClass}">${escapeHtml(who)}</span> · ${quotes[0]}${escapeHtml(text.slice(0, Math.ceil(raw * n)))}${quotes[1]}`, true), ease.lin);
}

export async function fadeOut(ctx: Ctx, layer: SVGGElement): Promise<void> {
  if (!layer.childNodes.length) return;
  await tween(ctx, 0.4, (e) => {
    layer.style.opacity = String(1 - e);
  });
  layer.textContent = "";
  layer.style.opacity = "";
}

export async function drawQA(B: Board, ctx: Ctx, answer: TableauAnswer, questionPrefix: string): Promise<void> {
  const layer = B.layers.qa;
  const { x, y, w, h } = qaRect(answer);
  const { rLine } = B.paths;
  const { jit } = B.rng;
  for (const [a, b, c, d] of [
    [x, y, x + w, y],
    [x + w, y, x + w, y + h],
    [x + w, y + h, x, y + h],
    [x, y + h, x, y],
  ]) {
    await draw(B, ctx, layer, rLine(a + jit(3), b + jit(3), c + jit(3), d + jit(3)), "slate", 2.2, { speed: 3400, max: 0.32 });
  }
  const qb = await write(B, ctx, layer, x + 40, y + 70, questionPrefix + answer.q, { size: 32, maxW: w - 80 });
  await draw(B, ctx, layer, rLine(qb.x, qb.y + qb.h + 10, qb.x + qb.w, qb.y + qb.h + 10), "slate", 2, { speed: 1800 });
  let yy = y + 152;
  for (const line of answer.lines) {
    const size = qaLineSize(line);
    await write(B, ctx, layer, x + 40, yy, line.text, { size, color: line.color, maxW: w - 80 });
    yy += size + 35;
  }
  if (answer.graph) await drawGraph(B, ctx, layer, answer.graph, { ...QA_GRAPH, oy: y + h - 70 });
}
