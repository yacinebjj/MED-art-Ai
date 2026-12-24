import { useEffect } from "react";

/**
 * The composer's light: white, soft, born under the finger, following it, and
 * fading once it leaves (100 ms in, a little under a second out). The field
 * reached without a finger — the keyboard, the page itself — lights up at its
 * centre, once. Two numbers and one attribute on the element, the rest is CSS
 * on the compositor (.calm-light in app/copilot-calm.css): nothing runs while
 * nobody touches it.
 */

/** A quick tap, or the focus alone, still shows its light this long before it fades. */
const SHORTEST_MS = 260;
/** The focus a tap brings (phones: up to a third of a second after it) is that same light, not a second one. */
const SAME_TAP_MS = 700;

export function useTouchLight(hub: HTMLElement | null): void {
  useEffect(() => {
    if (!hub) return;
    let litAt = 0;
    let pressedAt = -SAME_TAP_MS;
    let timer = 0;
    let frame = 0;
    let pointer: number | null = null;
    let corner = { left: 0, top: 0 };

    const place = (x: number, y: number) => {
      hub.style.setProperty("--lx", `${Math.round(x)}px`);
      hub.style.setProperty("--ly", `${Math.round(y)}px`);
    };
    const light = () => {
      window.clearTimeout(timer);
      litAt = performance.now();
      hub.setAttribute("data-lit", "");
    };
    const fade = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => hub.removeAttribute("data-lit"), Math.max(0, SHORTEST_MS - (performance.now() - litAt)));
    };
    const down = (event: PointerEvent) => {
      pressedAt = performance.now();
      if (event.pointerType === "mouse" && event.button !== 0) return;
      // The « + » menu of a computer is held by the bar, but is not the bar.
      if (event.target instanceof Element && event.target.closest(".calm-popover")) return;
      pointer = event.pointerId;
      corner = hub.getBoundingClientRect();
      place(event.clientX - corner.left, event.clientY - corner.top);
      light();
    };
    const move = (event: PointerEvent) => {
      if (pointer !== event.pointerId || frame) return;
      const x = event.clientX - corner.left;
      const y = event.clientY - corner.top;
      frame = requestAnimationFrame(() => {
        frame = 0;
        place(x, y);
      });
    };
    const up = (event: PointerEvent) => {
      if (pointer !== event.pointerId) return;
      pointer = null;
      pressedAt = performance.now();
      fade();
    };
    const focus = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLTextAreaElement) || pointer !== null || performance.now() - pressedAt < SAME_TAP_MS) return;
      place(hub.offsetWidth / 2, hub.offsetHeight / 2);
      light();
      fade();
    };
    hub.addEventListener("pointerdown", down);
    hub.addEventListener("pointermove", move, { passive: true });
    hub.addEventListener("focusin", focus);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      hub.removeEventListener("pointerdown", down);
      hub.removeEventListener("pointermove", move);
      hub.removeEventListener("focusin", focus);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.clearTimeout(timer);
      if (frame) cancelAnimationFrame(frame);
      hub.removeAttribute("data-lit");
    };
  }, [hub]);
}
