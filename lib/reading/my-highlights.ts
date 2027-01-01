import { highlightNamespace } from "@/lib/reading/highlight";
import { highlightChanges } from "@/lib/reading/highlight-changes";
import { tabMemory } from "@/lib/tab-memory";
import type { MyHighlights } from "@/types/my-highlights";

const NO_HIGHLIGHTS: MyHighlights = { highlights: [], complete: true, courses: [], modules: [] };

/** « Mes surlignages », held in memory between two visits. */
export const myHighlights = tabMemory<MyHighlights>({
  load: async () => {
    // What was highlighted or taken off without network leaves first: the answer counts it.
    await highlightChanges.send();
    const res = await fetch("/api/highlights/mine", { cache: "no-store" });
    const { success, ...book } = (await res.json()) as MyHighlights & { success?: boolean };
    if (!success) return null;
    const takenOff = new Set(highlightChanges.waiting().flatMap((change) => (change.highlight === null ? [`${change.ns}|${change.key}`] : [])));
    return { ...book, highlights: book.highlights.filter((highlight) => !takenOff.has(`${highlightNamespace(highlight.surface)}|${highlight.id}`)) };
  },
  empty: NO_HIGHLIGHTS,
  same: (a, b) =>
    a.complete === b.complete &&
    a.highlights.length === b.highlights.length &&
    a.highlights.every((highlight, i) => highlight.id === b.highlights[i].id && highlight.surface === b.highlights[i].surface) &&
    JSON.stringify([a.courses, a.modules]) === JSON.stringify([b.courses, b.modules]),
});
