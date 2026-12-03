"use client";

import { useEffect, useState } from "react";

export interface LoadedComponent<C> {
  /** The component once its chunk is in (from then on, on every render), else null. */
  Component: C | null;
  /** Its chunk could not be loaded: callers show a plain fallback (a later mount tries again). */
  failed: boolean;
}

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
    useEffect(() => {
      if (!enabled || state.Component) return;
      let alive = true;
      preload().then(
        (loaded) => {
          if (alive) setState({ Component: loaded, failed: false });
        },
        () => {
          if (alive) setState((current) => ({ ...current, failed: true }));
        }
      );
      return () => {
        alive = false;
      };
    }, [enabled, state.Component]);
    return state;
  }

  return { preload, useLoaded };
}
