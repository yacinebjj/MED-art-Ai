import { useEffect, useState } from "react";

/** Long enough for a picture, and the strip's small stagger, to have covered it (app/copilot-calm.css: .calm-paper img, .calm-tile img). */
const COVERED_MS = 900;

/**
 * Whether a picture's place still shows its waiting light (.calm-wait): from
 * the start until the picture has faded in over it. Then nothing moves there
 * any more, seen or not.
 */
export function useWaitingLight(ready: boolean): boolean {
  const [covered, setCovered] = useState(ready);
  if (covered && !ready) setCovered(false);
  useEffect(() => {
    if (!ready || covered) return;
    const timer = window.setTimeout(() => setCovered(true), COVERED_MS);
    return () => window.clearTimeout(timer);
  }, [ready, covered]);
  return !covered;
}
