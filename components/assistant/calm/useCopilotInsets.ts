import { useEffect, useLayoutEffect, type RefObject } from "react";
import { settledDockHeight } from "@/components/assistant/CopilotComposerField";
import { dockFloor, publishCopilotInsets } from "@/components/assistant/CopilotParts";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * The conversation keeps clear of exactly what floats over it — the header
 * (phones and tablets) and the composer — measured, never guessed: the
 * composer grows with the text, an armed mode, the files joined to it. The
 * heights are written on the few boxes that read them (publishCopilotInsets),
 * never on an ancestor of the messages, and a height that changes never
 * renders the page again. While the bar glides, the height it is going to is
 * the one published: the page makes room once.
 *
 * `lift`: what stands under the composer besides its own padding (the
 * Workspace's tab bar on phones). `layout`: changes when those boxes are
 * mounted again (the home gives way to the conversation, a phone turns into a
 * wide screen).
 */
export function useCopilotInsets({
  column,
  header,
  dock,
  lift = 0,
  layout,
  refit,
}: {
  column: RefObject<HTMLElement>;
  header: RefObject<HTMLElement>;
  dock: RefObject<HTMLElement>;
  lift?: number;
  layout: string;
  refit: () => void;
}): void {
  useIsomorphicLayoutEffect(() => {
    const box = column.current;
    if (!box) return;
    const head = header.current;
    const bar = dock.current;
    const publish = () => {
      // In the flow of the page (computers), the header covers nothing.
      const covers = head && getComputedStyle(head).position === "absolute" ? head.offsetHeight : 0;
      return publishCopilotInsets(box, covers, (bar ? settledDockHeight(bar) : 0) + lift, dockFloor(bar) + lift);
    };
    publish();
    refit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (publish()) refit();
    });
    if (head) observer.observe(head, { box: "border-box" });
    if (bar) observer.observe(bar, { box: "border-box" }); // its padding moves with the keyboard
    return () => observer.disconnect();
  }, [column, header, dock, lift, layout, refit]);
}
