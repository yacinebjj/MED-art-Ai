/**
 * Subscribes to a media query's changes; returns the unsubscribe (fits a
 * useEffect cleanup or a useSyncExternalStore subscribe).
 *
 * Safari before 14 (iOS 13 and older) has no MediaQueryList.addEventListener,
 * only the legacy addListener: calling the missing method threw and the
 * route's error screen replaced the page. The listener gets no argument —
 * read `query.matches` (legacy listeners were not always passed an event).
 */
export function onMediaQueryChange(query: MediaQueryList, onChange: () => void): () => void {
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }
  query.addListener(onChange);
  return () => query.removeListener(onChange);
}
