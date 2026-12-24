"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { settledReplyContent, subscribeReply } from "@/lib/copilot-reply-runner";
import { getReplyMarks, type ReplyPrep } from "@/lib/reply-marks";
import { createStreamFlusher } from "@/lib/stream-flush";

interface WatchedMessage {
  id: string;
  content: string;
  prep?: ReplyPrep;
  /** The Dashboard: a saved reply still awaited. */
  pending?: boolean;
}

/** A reply once settled: its text, and what its preparation really was (« Comment c'est préparé ») with the time its first word took. */
export function settledMessage<M extends WatchedMessage>(message: M, content: string, marks = getReplyMarks(message.id)): M {
  const settled = { ...message, content };
  delete settled.pending;
  if (settled.prep && marks?.firstWordAt !== undefined) settled.prep = { ...settled.prep, firstWordMs: marks.firstWordAt - marks.startedAt };
  return settled;
}

export interface ReplyWatch {
  /** A reply is being prepared or written. */
  writing: boolean;
  /** Its id. */
  current: MutableRefObject<string | null>;
  /**
   * Shows a reply in the thread as it arrives (one paint per frame, ~20 a
   * second at most — lib/stream-flush.ts), then settles it there. Resolves to
   * its text — or to what came of it when the page stops watching (the thread
   * was left on purpose, or the page was while the reply carries on).
   */
  watch: (id: string, onText?: (soFar: string) => void) => Promise<string>;
  /** The thread is left: what is being written goes on without it. */
  leave: () => void;
}

/** A page following the replies of its conversation (both Copilots): they run in lib/copilot-reply-runner.ts, with or without it. */
export function useReplyWatch<M extends WatchedMessage>(setMessages: Dispatch<SetStateAction<M[]>>): ReplyWatch {
  const [writing, setWriting] = useState(false);
  const current = useRef<string | null>(null);
  const watchers = useRef(new Map<string, () => void>());

  const watch = useCallback(
    (id: string, onText?: (soFar: string) => void) => {
      current.current = id;
      setWriting(true);
      return new Promise<string>((resolve) => {
        let latest = "";
        let unsubscribe: () => void = () => undefined;
        const flusher = createStreamFlusher(() => {
          setMessages((prev) => prev.map((message) => (message.id === id ? { ...message, content: latest } : message)));
        });
        const stopWatching = (text: string) => {
          flusher.cancel();
          unsubscribe();
          watchers.current.delete(id);
          resolve(text);
        };
        watchers.current.set(id, () => stopWatching(latest));
        unsubscribe = subscribeReply(id, (snapshot) => {
          if (snapshot.status === "streaming") {
            latest = snapshot.text;
            flusher.schedule();
            if (latest) onText?.(latest);
            return;
          }
          // Settled: the text, the "⚠️ …" error line, or nothing (stopped before its first word).
          const content = settledReplyContent(snapshot);
          setMessages((prev) => (content === null ? prev.filter((message) => message.id !== id) : prev.map((message) => (message.id === id ? settledMessage(message, content) : message))));
          if (current.current === id) {
            current.current = null;
            setWriting(false);
          }
          stopWatching(content ?? "");
        });
      });
    },
    [setMessages]
  );

  const leave = useCallback(() => {
    watchers.current.forEach((stopWatching) => stopWatching());
    current.current = null;
    setWriting(false);
  }, []);

  // The page is left: a reply still being written is not stopped (it is announced when it is ready).
  useEffect(() => {
    const held = watchers.current;
    return () => held.forEach((stopWatching) => stopWatching());
  }, []);

  return { writing, current, watch, leave };
}
