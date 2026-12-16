"use client";

import { useEffect, useState } from "react";

export interface LoadedComponent<C> {
  /** The component once its chunk is in (from then on, on every render), else null. */
  Component: C | null;
  /** Its chunk could not be loaded (yet): callers show a plain fallback until a retry brings it. */
  failed: boolean;
}

/**
 * After a failed load, the next tries: soon (a weak 3G/4G link drops a
 * request now and then), then less and less often; and at once when the
 * browser says the connection is back.
 */
const RETRY_DELAYS_MS = [1_500, 4_000, 10_000, 30_000];

/**
 * A component kept out of a page's first download and loaded into a
 * module-level slot — without React.lazy / Suspense on purpose: React 18 holds
 * a Suspense boundary's resolved content back for up to 500 ms after its
 * fallback showed, so even an already-downloaded chunk would appear late.
 * Here, once the chunk is in, every render shows the component at once.
 *
 *   const reader = lazyComponent(() => import("./Reader").then((m) => m.Reader));
 *   reader.preload();                               // as early as useful
 *   const { Component, failed } = reader.useLoaded(); // in a component
 */
export function lazyComponent<C>(load: () => Promise<C>) {
  let component: C | null = null;
  let loading: Promise<C> | null = null;

  function preload(): Promise<C> {
    if (!loading) {
      loading = load().then(
        (loaded) => (component = loaded),
        (error: unknown) => {
          // A dropped connection must not stick: the next caller tries again.
          loading = null;
          throw error;
        }
      );
    }
    return loading;
  }

  /** `enabled: false` waits (nothing is fetched until it turns true). */
  function useLoaded(enabled = true): LoadedComponent<C> {
    const [state, setState] = useState<LoadedComponent<C>>(() => ({ Component: component, failed: false }));
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
      if (!enabled || state.Component) return;
      let alive = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const retry = () => {
        if (alive) setAttempt((count) => count + 1);
      };
      preload().then(
        (loaded) => {
          if (alive) setState({ Component: loaded, failed: false });
        },
        () => {
          if (!alive) return;
          setState((current) => (current.failed ? current : { ...current, failed: true }));
          // The fallback shows meanwhile; the component replaces it as soon as a retry brings its chunk.
          timer = setTimeout(retry, RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
          window.addEventListener("online", retry);
        }
      );
      return () => {
        alive = false;
        if (timer !== undefined) clearTimeout(timer);
        window.removeEventListener("online", retry);
      };
    }, [enabled, state.Component, attempt]);
    return state;
  }

  return { preload, useLoaded };
}
