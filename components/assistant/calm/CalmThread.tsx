"use client";

import { memo, useCallback, useLayoutEffect, useMemo, useRef, type MutableRefObject, type ReactNode } from "react";
import type { CitationReading } from "@/components/assistant/calm/CitationMark";
import { calmReply } from "@/components/assistant/calm/load-reply";
import { CanAskContext } from "@/components/assistant/calm/reply-context";
import { useSameList } from "@/components/assistant/calm/thread-questions";
import { hasCachedLesson } from "@/components/tableau/session";
import type { EarlierMessages } from "@/hooks/useCourseChat";
import { useThreadWindow } from "@/hooks/useThreadWindow";
import { MODES_WITHOUT_PICTURES, type AssistantMode } from "@/lib/assistant-modes";
import { questionTrail } from "@/lib/reply-language";
import type { ReplyPrep } from "@/lib/reply-marks";
import { useLanguage } from "@/providers/LanguageProvider";

/** What a conversation is shown from: the messages of either Copilot. */
export interface CalmThreadMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** The quick action a question was sent with. */
  mode?: AssistantMode;
  /** What a reply was prepared with. */
  prep?: ReplyPrep;
  /** Mode Tableau: a lesson's question, then its written version and the key that replays it. */
  tableau?: { title?: string; replayKey?: string };
}

/** Engines with native scroll anchoring keep the reading position on their own when older messages mount above. */
let nativeScrollAnchoring: boolean | null = null;
function hasNativeScrollAnchoring(): boolean {
  if (nativeScrollAnchoring === null) {
    nativeScrollAnchoring = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("overflow-anchor", "auto");
  }
  return nativeScrollAnchoring;
}

/** Where an exchange starts in the thread, whatever the page is scrolled to. */
const topOf = (exchange: HTMLElement | null): number => exchange?.offsetTop ?? 0;

/** A reply's page is on its way back from a failed download (it is tried again): its words meanwhile, without its drawings' code. */
function PlainReply({ content }: { content: string }) {
  const words = content.replace(/```[^\n]*\n\s*(?:<svg|\{)[\s\S]*?(?:```|$)/g, "").trim();
  return words ? (
    <p dir="auto" className="whitespace-pre-wrap break-words">
      {words}
    </p>
  ) : null;
}

/** Above a conversation: its older messages, or the whole of it when it couldn't be read. */
export function EarlierMessagesButton({ earlier, onLoad }: { earlier: EarlierMessages; onLoad: () => void }) {
  const en = useLanguage().language === "en";
  if (earlier === "none") return null;
  const label =
    earlier === "loading"
      ? en
        ? "Loading your messages…"
        : "Chargement de tes messages…"
      : earlier === "failed"
        ? en
          ? "Your earlier messages couldn't be loaded. Try again"
          : "Tes anciens messages n'ont pas pu être chargés. Réessayer"
        : en
          ? "Show earlier messages"
          : "Afficher les messages précédents";
  return (
    <button type="button" className="calm-earlier" onClick={onLoad} disabled={earlier === "loading"}>
      {label}
    </button>
  );
}

interface Exchange {
  key: string;
  question: CalmThreadMessage | null;
  replies: CalmThreadMessage[];
}

/**
 * The conversation, the same in both Copilots: each question with its answer
 * under it, one after the other.
 *
 * Memoized as a whole: a keystroke in the composer never walks it, and a
 * streamed paint re-renders only the reply being written (every other message
 * is the same object as before; the handlers never change). A long
 * conversation mounts its latest messages at once and the older ones above
 * them in idle time (useThreadWindow); where the engine doesn't hold the page
 * by itself (Safari), the reading position is held here.
 */
export const CalmThread = memo(function CalmThread({
  messages,
  busy,
  risingId,
  questionText,
  renderQuestion,
  illustrated,
  reading = null,
  onAsk,
  onKeep,
  onRefresh,
  onDelete,
  onSave,
  onReplayTableau,
  scrollerRef,
  onScroller,
  onScroll,
  onGrownAbove,
  earlier = "none",
  onEarlier,
}: {
  messages: CalmThreadMessage[];
  /** A reply is being written: the last message. */
  busy: boolean;
  /** The question just sent, the only one that moves in (useAnchoredThread's `asked`). */
  risingId: string | null;
  /** What the student asked, in words (their files named). */
  questionText: (message: CalmThreadMessage) => string;
  renderQuestion: (message: CalmThreadMessage, rise: boolean) => ReactNode;
  /** Whether a question's answer may have pictures of its subject at its head (yes, when not given). */
  illustrated?: (question: CalmThreadMessage) => boolean;
  /** The Workspace: the course texts the citations are checked in. */
  reading?: CitationReading | null;
  onAsk: (text: string, mode?: AssistantMode) => void;
  onKeep: (text: string, question: string | null) => Promise<boolean>;
  onRefresh: (id: string) => void;
  onDelete?: (id: string) => void;
  onSave?: (html: string) => Promise<void>;
  onReplayTableau?: (key: string) => void;
  scrollerRef: MutableRefObject<HTMLDivElement | null>;
  /** The element that scrolls, as it comes and goes. */
  onScroller?: (node: HTMLDivElement | null) => void;
  onScroll: () => void;
  /** Older messages were mounted above: a page held in place is held there again. */
  onGrownAbove: () => void;
  /** The saved conversation has older messages than these (the Workspace). */
  earlier?: EarlierMessages;
  onEarlier?: () => void;
}) {
  const { Component: Reply, failed } = calmReply.useLoaded();
  const { from: mounted } = useThreadWindow(messages);
  // Never an answer cut from its question.
  let from = mounted;
  while (from > 0 && messages[from]?.role === "assistant") from--;

  const exchanges = useMemo(() => {
    const list: Exchange[] = [];
    for (const message of messages.slice(from)) {
      if (message.role === "user") list.push({ key: message.id, question: message, replies: [] });
      else if (list.length === 0) list.push({ key: message.id, question: null, replies: [message] });
      else list[list.length - 1].replies.push(message);
    }
    return list;
  }, [messages, from]);

  // What each reply knows of the questions before it (its language, its subject), worked out once per question.
  const questions = useSameList(messages.filter((message) => message.role === "user"));
  const asked = useMemo(() => {
    const texts = questions.map(questionText);
    const rank = new Map(questions.map((question, index) => [question.id, index]));
    const known = new Map<string, { text: string; name: string; trail: string }>();
    return (question: CalmThreadMessage) => {
      let entry = known.get(question.id);
      if (!entry) {
        const index = rank.get(question.id) ?? 0;
        entry = { text: texts[index], name: texts[index].replace(/\s+/g, " ").trim().slice(0, 90), trail: questionTrail(texts.slice(0, index + 1)) };
        known.set(question.id, entry);
      }
      return entry;
    };
  }, [questions, questionText]);

  const setScroller = useCallback(
    (node: HTMLDivElement | null) => {
      scrollerRef.current = node;
      onScroller?.(node);
    },
    [scrollerRef, onScroller]
  );

  const firstId = messages[0]?.id ?? null;
  const mountedRef = useRef<{ firstId: string | null; from: number; first: HTMLElement | null }>({ firstId, from, first: null });
  useLayoutEffect(() => {
    const thread = scrollerRef.current;
    const previous = mountedRef.current;
    if (thread && previous.firstId === firstId && from < previous.from) {
      // What was the first exchange tells how much came in above it: the reply being written below grows on its own.
      // At the very top, no browser holds the page either (the older messages were asked for there).
      if ((!hasNativeScrollAnchoring() || thread.scrollTop < 1) && previous.first?.isConnected) thread.scrollTop += topOf(previous.first) - topOf(thread.querySelector<HTMLElement>("[data-exchange]"));
      onGrownAbove();
    }
    // Looked for only while messages are still to come in above.
    mountedRef.current = { firstId, from, first: from > 0 ? (thread?.querySelector<HTMLElement>("[data-exchange]") ?? null) : null };
  });

  const last = messages[messages.length - 1];
  // A saved conversation shows once its replies can (their code is still arriving): never the questions alone, then a jump.
  const ready = Reply !== null || failed || !messages.some((message) => message.role === "assistant" && message.content);
  return (
    <div className="calm-thread" data-waiting={ready ? undefined : ""} aria-busy={!ready || undefined}>
      {/* A long word, a wide table or a sideways swipe never moves the page: tables scroll inside their own box. */}
      <div ref={setScroller} onScroll={onScroll} data-copilot-inset data-copilot-fil="" className="calm-fil">
        <div data-copilot-inset className="calm-col">
          <CanAskContext.Provider value={!busy}>
            {from === 0 && onEarlier && <EarlierMessagesButton earlier={earlier} onLoad={onEarlier} />}
            {exchanges.map(({ key, question, replies }) => {
              const known = question ? asked(question) : null;
              const pictures = question === null || (!(question.mode && MODES_WITHOUT_PICTURES.has(question.mode)) && (illustrated?.(question) ?? true));
              return (
                <section key={key} data-exchange={known?.name ?? ""} className="calm-exchange">
                  {question && renderQuestion(question, question.id === risingId)}
                  {replies.map((message) =>
                    Reply ? (
                      <Reply
                        key={message.id}
                        message={message}
                        trail={known?.trail ?? ""}
                        questionText={known?.text ?? null}
                        questionMode={question?.mode}
                        illustrate={pictures && !message.tableau}
                        reading={reading}
                        isStreaming={busy && message === last}
                        isLatest={message === last}
                        onAsk={onAsk}
                        onKeep={onKeep}
                        onRefresh={onRefresh}
                        onDelete={onDelete}
                        onSave={onSave}
                        replayKey={hasCachedLesson(message.tableau?.replayKey) ? message.tableau?.replayKey : undefined}
                        onReplayTableau={onReplayTableau}
                      />
                    ) : (
                      failed && <PlainReply key={message.id} content={message.content} />
                    )
                  )}
                </section>
              );
            })}
          </CanAskContext.Provider>
        </div>
      </div>
      <div className="calm-veil" data-side="top" data-copilot-inset aria-hidden="true" />
      <div className="calm-veil" data-side="bottom" data-copilot-inset aria-hidden="true" />
    </div>
  );
});
