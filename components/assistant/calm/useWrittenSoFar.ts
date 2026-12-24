import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { getReplySnapshot, subscribeReply } from "@/lib/copilot-reply-runner";

/**
 * What a reply says: `content` once it has settled, and while it is being
 * written, its words as they arrive. The reply follows them by itself: they
 * used to go through the conversation's own messages, so the whole page (the
 * Workspace's, with its Studio) was rendered again at each arrival.
 *
 * Rendered at once (flushSync), inside the paint lib/stream-flush.ts paces:
 * that is how it knows what a paint costs on this device.
 */
export function useWrittenSoFar(id: string, writing: boolean, content: string): string {
  const [soFar, setSoFar] = useState(() => (writing ? (getReplySnapshot(id)?.text ?? content) : content));
  useEffect(() => {
    if (!writing) return;
    return subscribeReply(id, (snapshot) => {
      // Once it settles, its message says it (hooks/useReplyWatch.ts).
      if (snapshot.status === "streaming") flushSync(() => setSoFar(snapshot.text));
    });
  }, [id, writing]);
  return writing ? soFar : content;
}
