import { useLayoutEffect, useState } from "react";

/**
 * The first of these texts that holds on one line in the field, so a
 * placeholder is never cut (« Demande au Copi… » on a small phone). Measured
 * with the field's own font, again when its width changes.
 */
export function useFittingText(box: HTMLElement | null, texts: readonly string[], active: boolean): string {
  const key = texts.join("\u0000");
  const [text, setText] = useState(texts[0] ?? "");
  useLayoutEffect(() => {
    if (!box || !active) return;
    const candidates = key.split("\u0000");
    const context = document.createElement("canvas").getContext("2d");
    const choose = () => {
      const field = box.querySelector("textarea");
      if (!field || !context) return;
      const style = getComputedStyle(field);
      const room = field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 2;
      if (room <= 0) return;
      context.font = `400 ${style.fontSize} ${style.fontFamily}`;
      setText(candidates.find((candidate) => context.measureText(candidate).width <= room) ?? candidates[candidates.length - 1]);
    };
    choose();
    const observer = new ResizeObserver(choose);
    observer.observe(box);
    // The app's own font may arrive after the first measure.
    void document.fonts?.ready.then(choose);
    return () => observer.disconnect();
  }, [box, key, active]);
  return key.split("\u0000").includes(text) ? text : (texts[0] ?? "");
}
