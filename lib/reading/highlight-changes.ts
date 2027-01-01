import { createOutbox, deliveryOf } from "@/lib/outbox";
import type { ReadingHighlight } from "@/lib/reading/highlight";

export interface HighlightChange {
  /** The lesson's highlights (lib/reading/highlight.ts highlightNamespace), and which one. */
  ns: string;
  key: string;
  /** Null: taken off. */
  highlight: ReadingHighlight | null;
}

/**
 * What was highlighted or taken off, until the student's account has it: a
 * highlight removed without a connection no longer comes back, and one made
 * without it does not wait for its lesson to be opened again.
 */
export const highlightChanges = createOutbox<HighlightChange>("highlights", 1, async (account, [{ ns, key, highlight }]) => {
  try {
    const res = await fetch("/api/user-sync", {
      method: highlight ? "PUT" : "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account, ns, key, ...(highlight && { data: highlight }) }),
      keepalive: true,
    });
    return deliveryOf(res.status);
  } catch {
    return "stopped";
  }
});
