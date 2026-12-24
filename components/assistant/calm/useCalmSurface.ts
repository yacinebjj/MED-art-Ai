import { useEffect, useLayoutEffect } from "react";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * What a Copilot is on screen, written on <html> for what opens outside its
 * own box (a message's menu, an enlarged picture, a toast) and for the canvas
 * around it (app/copilot-calm.css): "page", the whole screen; "pane", one of
 * the Workspace's panes on a computer. Nothing once it has left.
 */
export function useCalmSurface(surface: "page" | "pane"): void {
  useIsomorphicLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-copilot-calm", surface);
    return () => root.removeAttribute("data-copilot-calm");
  }, [surface]);
}
