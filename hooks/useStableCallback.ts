"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * A function whose identity never changes but that always runs the latest
 * `fn` — the one from the last committed render, with its props and state.
 *
 * For handlers handed to memoized children (React.memo): an inline handler
 * is a new function on every render, which makes every memoized child that
 * receives it render again too — a whole conversation re-rendered on each
 * keystroke in the composer.
 *
 * Only for event handlers and callbacks that run after a commit (clicks,
 * menu selections, timers): never call the returned function during render.
 */
export function useStableCallback<Args extends unknown[], Result>(fn: (...args: Args) => Result): (...args: Args) => Result {
  const ref = useRef(fn);
  useIsomorphicLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: Args) => ref.current(...args), []);
}
