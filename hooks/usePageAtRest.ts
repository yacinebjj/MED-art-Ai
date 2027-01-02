"use client";

import { useEffect, useState } from "react";

/** True once the page has loaded and the browser has nothing urgent left: what no screen needs yet may be fetched then. */
export function usePageAtRest(): boolean {
  const [atRest, setAtRest] = useState(false);
  useEffect(() => {
    // Safari has no requestIdleCallback: a plain timer there.
    const idle = typeof window.requestIdleCallback === "function";
    let handle = 0;
    const settle = () => {
      const rest = () => setAtRest(true);
      handle = idle ? window.requestIdleCallback(rest, { timeout: 4000 }) : window.setTimeout(rest, 2500);
    };
    if (document.readyState === "complete") settle();
    else window.addEventListener("load", settle, { once: true });
    return () => {
      window.removeEventListener("load", settle);
      if (idle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, []);
  return atRest;
}
