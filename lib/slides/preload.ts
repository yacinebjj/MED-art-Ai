import type { DeckView } from "@/lib/slides/types";

/**
 * The illustrations of the slides that come next, asked for before they are
 * shown. They go straight from the browser to the storage's own network, by
 * their signed links, and the slide then finds them in the browser's cache.
 */

/** Kept alive while they may be shown soon, so that the browser does not drop them before. */
const kept = new Map<string, HTMLImageElement>();
const MAX_KEPT = 16;

/** Links to the illustrations of these slides, in order. */
export function picturesOf({ deck, images }: Pick<DeckView, "deck" | "images">, slides: readonly number[]): string[] {
  const links = slides.flatMap((i) => {
    const content = deck.slides[i]?.content;
    return content && "visuals" in content ? content.visuals.map(({ asset_index }) => images[asset_index - 1]?.src) : [];
  });
  return Array.from(new Set(links.filter((link): link is string => Boolean(link))));
}

export function preload(links: readonly string[], fetchPriority: "high" | "low"): void {
  for (const link of links) {
    if (kept.has(link)) continue;
    const image = new Image();
    image.decoding = "async";
    image.fetchPriority = fetchPriority;
    image.onerror = () => kept.delete(link);
    image.src = link;
    kept.set(link, image);
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value as string);
  }
}
