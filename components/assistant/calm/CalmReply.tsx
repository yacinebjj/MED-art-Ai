"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Presentation } from "@/components/assistant/CopilotIcons";
import { MessageActions } from "@/components/assistant/MessageActions";
import { CalmMarkdown, countSections } from "@/components/assistant/calm/CalmMarkdown";
import { FollowUps } from "@/components/assistant/calm/FollowUps";
import { ReplyRecovering, ReplyStatus } from "@/components/assistant/calm/ReplyStatus";
import { CalmReplyContext, type CalmReplyValue } from "@/components/assistant/calm/reply-context";
import { createWordClock, wholeWords, wordsLeftMs, type WordClock } from "@/components/assistant/calm/reply-plugins";
import type { ChatMessage } from "@/hooks/useAssistantConversations";
import { cleanAssistantMarkdown } from "@/lib/assistant-markdown";
import type { AssistantMode } from "@/lib/assistant-modes";
import { isFailedReply } from "@/lib/chat-history";
import { haptic } from "@/lib/haptics";
import { splitFollowUps } from "@/lib/reply-follow-ups";
import { setFormulasApart } from "@/lib/reply-formula";
import { replyLanguage } from "@/lib/reply-language";
import { quizAsked } from "@/lib/reply-quiz";
import { STREAM_CUT_MESSAGE } from "@/lib/stream-watchdog";
import { tAssistant } from "@/lib/translations/assistant";
import { CALM_WORDS } from "@/lib/translations/copilot-calm";
import { tTableau } from "@/lib/translations/tableau";
import { useLanguage } from "@/providers/LanguageProvider";

/** From this many sections on, a reply can be read again in thirty seconds. */
const BRIEF_FROM_SECTIONS = 3;

/** What MedArt writes under a reply cut halfway (lib/copilot-reply-runner.ts, lib/stream-watchdog.ts). */
const CUT_LINES = [tAssistant("replyInterrupted", "fr"), tAssistant("replyInterrupted", "en"), STREAM_CUT_MESSAGE];

/**
 * A reply that failed: its one « ⚠️ … » line, or MedArt's own under what had
 * already arrived. A « ⚠️ » the assistant wrote (a contraindication, a dose to
 * check) belongs to the answer and stays in it.
 */
function splitError(content: string): { text: string; error: string | null } {
  const whole = content.trim();
  if (isFailedReply(whole)) return { text: "", error: whole.replace(/^⚠️\s*/, "") };
  const cut = CUT_LINES.find((line) => whole.endsWith(`⚠️ ${line}`));
  return cut ? { text: whole.slice(0, whole.lastIndexOf("⚠️")).trimEnd(), error: cut } : { text: content, error: null };
}

/** One reply: its status line, its page, what can be done with it, and what comes next. */
export const CalmReply = memo(function CalmReply({
  message,
  questionText,
  questionMode,
  illustrate,
  isStreaming,
  isLatest,
  canAsk,
  onAsk,
  onKeep,
  onRefresh,
  onDelete,
  onReplayTableau,
}: {
  message: ChatMessage;
  questionText: string | null;
  /** The quick action the question was sent with. */
  questionMode?: AssistantMode;
  illustrate: boolean;
  isStreaming: boolean;
  isLatest: boolean;
  canAsk: boolean;
  onAsk: (text: string, mode?: AssistantMode) => void;
  onKeep: (text: string, question: string | null) => Promise<boolean>;
  onRefresh: (id: string) => void;
  onDelete: (id: string) => void;
  /** « Revoir au tableau »: only while the lesson is in this tab's memory. */
  onReplayTableau?: () => void;
}) {
  const { language: interfaceLanguage } = useLanguage();
  const language = useMemo(() => replyLanguage(questionText, interfaceLanguage), [questionText, interfaceLanguage]);
  const asked = useMemo(() => quizAsked(questionText, questionMode), [questionText, questionMode]);
  const proseRef = useRef<HTMLDivElement>(null);
  const replyRef = useRef<HTMLDivElement>(null);
  const [brief, setBrief] = useState(false);

  // A reply written on this page has a clock; a saved one is simply there.
  const clockRef = useRef<WordClock | null>(null);
  if (isStreaming && !clockRef.current) clockRef.current = createWordClock();
  const [appearing, setAppearing] = useState(isStreaming);
  if (isStreaming && !appearing) setAppearing(true);
  useEffect(() => {
    if (isStreaming || !appearing) return;
    const timer = window.setTimeout(() => setAppearing(false), clockRef.current ? wordsLeftMs(clockRef.current) + 40 : 0);
    return () => window.clearTimeout(timer);
  }, [isStreaming, appearing]);

  // Still arriving, every line is the assistant's own.
  const { text, error } = useMemo(() => (isStreaming ? { text: message.content ?? "", error: null } : splitError(message.content ?? "")), [message.content, isStreaming]);
  const waiting = isStreaming && !text.trim();
  const { body, followUps } = useMemo(
    () => splitFollowUps(cleanAssistantMarkdown(setFormulasApart(isStreaming ? wholeWords(text) : `${text}\n`, isStreaming)), isStreaming),
    [text, isStreaming]
  );
  const settled = !isStreaming && !appearing;

  const value = useMemo<CalmReplyValue>(
    () => ({ language, settled, canAsk, onAsk, onKeep: (trap) => onKeep(trap, questionText) }),
    [language, settled, canAsk, onAsk, onKeep, questionText]
  );

  function toggleBrief() {
    haptic();
    setBrief((previous) => !previous);
    // The shorter page starts where its question is.
    requestAnimationFrame(() => replyRef.current?.closest("[data-exchange]")?.scrollIntoView({ block: "start" }));
  }

  return (
    <CalmReplyContext.Provider value={value}>
      <div ref={replyRef} data-message-id={message.id} className="calm-reply" data-settled={settled ? "" : undefined} data-brief={brief ? "" : undefined}>
        <ReplyStatus id={message.id} waiting={waiting || (isStreaming && !body)} prep={message.prep} language={language} pictures={/!\[[^\]]*\]\(/.test(text)} />
        {brief && (
          <button type="button" dir={language === "ar" ? "rtl" : "ltr"} className="calm-brief-on" onClick={toggleBrief}>
            {CALM_WORDS[language].briefOn}
            <b>{CALM_WORDS[language].briefOff}</b>
          </button>
        )}
        {text && <CalmMarkdown ref={proseRef} body={body} streaming={isStreaming} appearing={appearing} clock={clockRef.current} language={language} quizAsked={asked} topicImages={illustrate} topicHint={questionText} />}
        {isStreaming && body && <ReplyRecovering id={message.id} language={language} />}
        {error && (
          <div className="calm-error" role="alert" style={text ? { marginTop: 18 } : undefined}>
            <p>{error}</p>
            <button type="button" className="calm-chip" onClick={() => onRefresh(message.id)}>
              {interfaceLanguage === "en" ? "Try again" : "Réessayer"}
            </button>
          </div>
        )}
        {settled && text && !error && (
          <>
            {onReplayTableau && (
              <div style={{ paddingTop: 14 }}>
                <button type="button" className="calm-chip" onClick={onReplayTableau}>
                  <Presentation />
                  {tTableau("reviewOnBoard", interfaceLanguage)}
                </button>
              </div>
            )}
            <MessageActions
              messageId={message.id}
              content={text}
              contentRef={proseRef}
              questionText={questionText}
              onRefresh={onRefresh}
              onDelete={onDelete}
              brief={countSections(body) >= BRIEF_FROM_SECTIONS ? { active: brief, onToggle: toggleBrief, language } : null}
            />
            {isLatest && followUps && <FollowUps followUps={followUps} />}
          </>
        )}
      </div>
    </CalmReplyContext.Provider>
  );
});
