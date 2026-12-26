"use client";

import { useEffect, useState, useSyncExternalStore, type ComponentType } from "react";

/**
 * A part of a page in its own chunk — code splitting and `ssr: false`, like
 * next/dynamic — that renders at once, in the page's very first frame, when
 * its code is already here: a tab opened again, or a part fetched ahead
 * (`preload`). next/dynamic goes through React.lazy: even with the code in
 * memory it shows its loading state first, and React may hold that one on
 * screen for half a second before revealing the content.
 *
 * A load that fails throws where the part is rendered, for the error
 * boundary around it (components/ui/LocalErrorBoundary.tsx, the route's
 * error.tsx) — as next/dynamic does. Mounted again, it tries again.
 */
export type WarmComponent<P> = ComponentType<P> & { preload: () => Promise<void> };

export function warmComponent<P extends object>(load: () => Promise<ComponentType<P>>, Loading: ComponentType): WarmComponent<P> {
  let ready: ComponentType<P> | null = null;
  let loading: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const preload = (): Promise<void> => {
    loading ??= load().then(
      (component) => {
        ready = component;
        listeners.forEach((listener) => listener());
      },
      (error: unknown) => {
        loading = null;
        throw error;
      }
    );
    return loading;
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  function Warm(props: P) {
    // Null on the server and while hydrating its HTML: both show the loading state.
    const Ready = useSyncExternalStore(
      subscribe,
      () => ready,
      () => null
    );
    const [failure, setFailure] = useState<{ error: unknown } | null>(null);
    useEffect(() => {
      if (Ready) return;
      let mounted = true;
      preload().catch((error: unknown) => {
        if (mounted) setFailure({ error });
      });
      return () => {
        mounted = false;
      };
    }, [Ready]);
    if (Ready) return <Ready {...props} />;
    if (failure) throw failure.error;
    return <Loading />;
  }

  return Object.assign(Warm, { preload });
}
