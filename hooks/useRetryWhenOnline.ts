"use client";

import { useEffect } from "react";

/** While something on screen could not be loaded: asks for it again by itself the moment the connection is back. */
export function useRetryWhenOnline(failed: boolean, retry: () => void): void {
  useEffect(() => {
    if (!failed) return;
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [failed, retry]);
}
