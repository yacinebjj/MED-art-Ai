import { useEffect } from "react";

/**
 * The composer's light: born under the finger, following it, gone in half a
 * second (measured on Gemini's own bar: 100 ms in, 490 ms out, a bell 63 px
 * wide). Two attributes on the element, the rest is CSS on the compositor
 * (.calm-light in app/copilot-calm.css); nothing runs while nobody touches it.
 */
const SHORTEST_MS = 117;

export function useTouchLight(hub: HTMLElement | null): void {
  useEffect(() => {
    if (!hub) return;
    let since = 0;
    let timer = 0;
    let frame = 0;
    let pointer: number | null = null;
    let left = 0;

    const place = (x: number) => hub.style.setProperty("--lx", `${Math.round(x - left)}px`);
    const down = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      window.clearTimeout(timer);
      pointer = event.pointerId;
      left = hub.getBoundingClientRect().left;
      place(event.clientX);
      since = performance.now();
      hub.setAttribute("data-lit", "");
    };
    const move = (event: PointerEvent) => {
      if (pointer !== event.pointerId || frame) return;
      const x = event.clientX;
      frame = requestAnimationFrame(() => {
        frame = 0;
        place(x);
      });
    };
    const up = (event: PointerEvent) => {
      if (pointer !== event.pointerId) return;
      pointer = null;
      // A quick tap still shows its light.
      timer = window.setTimeout(() => hub.removeAttribute("data-lit"), Math.max(0, SHORTEST_MS - (performance.now() - since)));
    };
    hub.addEventListener("pointerdown", down);
    hub.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      hub.removeEventListener("pointerdown", down);
      hub.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.clearTimeout(timer);
      if (frame) cancelAnimationFrame(frame);
      hub.removeAttribute("data-lit");
    };
  }, [hub]);
}
