import { ease, tween, type Ctx } from "./clock";
import { escapeHtml, type Caption } from "./narration";

/** The question typed into the caption, letter by letter. */
export function typeCap(ctx: Ctx, caption: Caption, who: string, text: string, quotes: [string, string]): Promise<void> {
  const n = text.length;
  return tween(ctx, Math.max(0.9, n / 26), (_e, raw) => caption.set(`<span class="${caption.whoClass}">${escapeHtml(who)}</span> · ${quotes[0]}${escapeHtml(text.slice(0, Math.ceil(raw * n)))}${quotes[1]}`, true), ease.lin);
}
