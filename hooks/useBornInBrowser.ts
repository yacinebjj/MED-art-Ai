"use client";

import { useState, useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * True when this component's very first render already happens in the browser
 * — a page opened by a tab change — rather than on the server or while its
 * HTML is being hydrated. What this device already holds (localStorage, the
 * clock, a module that is loaded) can then be used from that first render: no
 * placeholder first and the real thing one effect later. Fixed for the
 * component's life.
 */
export function useBornInBrowser(): boolean {
  const inBrowser = useSyncExternalStore(
    never,
    () => true,
    () => false
  );
  const [born] = useState(inBrowser);
  return born;
}
