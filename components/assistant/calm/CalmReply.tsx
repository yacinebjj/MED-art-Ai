"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Presentation } from "@/components/assistant/CopilotIcons";
import { MessageActions } from "@/components/assistant/MessageActions";
import type { CitationReading } from "@/components/assistant/calm/CitationMark";
import { CalmMarkdown, countSections } from "@/components/assistant/calm/CalmMarkdown";
import { FollowUps } from "@/components/assistant/calm/FollowUps";
import { ReplyRecovering, ReplyStatus } from "@/components/assistant/calm/ReplyStatus";
import { CalmReplyContext, type CalmReplyValue } from "@/components/assistant/calm/reply-context";
import { wholeWords } from "@/components/assistant/calm/reply-plugins";
import { useWrittenSoFar } from "@/components/assistant/calm/useWrittenSoFar";
import { createWordClock, endFades, wordsLeftMs, type WordClock } from "@/components/assistant/calm/word-fades";
import { cleanAssistantMarkdown } from "@/lib/assistant-markdown";
import type { AssistantMode } from "@/lib/assistant-modes";
import { extractCitations, type ChatCitation } from "@/lib/chat-citations";
import { isFailedReply } from "@/lib/chat-history";
import { haptic } from "@/lib/haptics";
import { normalizeCallouts } from "@/lib/markdown";
import { splitFollowUps } from "@/lib/reply-follow-ups";
import { setFormulasApart } from "@/lib/reply-formula";
import { readTrail, replyLanguage } from "@/lib/reply-language";
import type { ReplyPrep } from "@/lib/reply-marks";
import { quizAsked } from "@/lib/reply-quiz";
import { STREAM_CUT_MESSAGE } from "@/lib/stream-watchdog";
import { tAssistant } from "@/lib/translations/assistant";
import { CALM_WORDS } from "@/lib/translations/copilot-calm";
import { tTableau } from "@/lib/translations/tableau";
import { useLanguage } from "@/providers/LanguageProvider";

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** What a reply is shown from: a message of either Copilot. */
export interface CalmReplyMessage {
  id: string;
  /** Once settled: while it is being written, the reply follows its own words (useWrittenSoFar). */
  content: string;
  prep?: ReplyPrep;
}

const NO_CITATIONS: readonly ChatCitation[] = [];

/** From this many sections on, a reply can be read again in thirty seconds. */
const BRIEF_FROM_SECTIONS = 3;

/** What MedArt writes under a reply cut halfway (lib/copilot-reply-runner.ts, hooks/useCourseChat.ts, lib/stream-watchdog.ts). */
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

/**
 * One reply: its status line, its page, what can be done with it, and what
 * comes next. The same one in both Copilots (the dashboard's and the
 * Workspace's): what a Copilot adds comes as a prop, never as a second version.
 */
export const CalmReply = memo(function CalmReply({
  message,
  trail,
  questionText,
  questionMode,
  illustrate,
  reading = null,
  isStreaming,
  isLatest,
  onAsk,
  onKeep,
  onRefresh,
  onDelete,
  onSave,
  replayKey,
  onReplayTableau,
}: {
  message: CalmReplyMessage;
  /** The conversation's questions up to this one (questionTrail): the reply's language, its subject. */
  trail: string;
  questionText: string | null;
  /** The quick action the question was sent with. */
  questionMode?: AssistantMode;
  illustrate: boolean;
  /** The Workspace: the course texts its citations are checked in. */
  reading?: CitationReading | null;
  isStreaming: boolean;
  isLatest: boolean;
  onAsk: (text: string, mode?: AssistantMode) => void;
  onKeep: (text: string, question: string | null) => Promise<boolean>;
  onRefresh: (id: string) => void;
  onDelete?: (id: string) => void;
  onSave?: (html: string) => Promise<void>;
  /** « Revoir au tableau »: only while the lesson is in this tab's memory. */
  replayKey?: string;
  onReplayTableau?: (key: string) => void;
}) {
  const { language: interfaceLanguage } = useLanguage();
  const content = useWrittenSoFar(message.id, isStreaming, message.content ?? "");
  const whole = isStreaming ? null : content;
  const language = useMemo(() => replyLanguage(readTrail(trail), interfaceLanguage, whole), [trail, interfaceLanguage, whole]);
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
  // As new words join the page, those that have appeared are done with their fade: one frame for both.
  useBrowserLayoutEffect(() => {
    if (clockRef.current) endFades(clockRef.current);
  });

  // Still arriving, every line is the assistant's own.
  const { text, error } = useMemo(() => (isStreaming ? { text: content, error: null } : splitError(content)), [content, isStreaming]);
  const waiting = isStreaming && !text.trim();
  const cited = reading !== null;
  // Citations come out first, from the reply exactly as written: their passages are looked for in the course word for word.
  const { body, followUps, citations } = useMemo(() => {
    const written = isStreaming ? wholeWords(text) : `${text}\n`;
    const { markdown, citations } = cited ? extractCitations(normalizeCallouts(written)) : { markdown: written, citations: NO_CITATIONS };
    return { ...splitFollowUps(cleanAssistantMarkdown(setFormulasApart(markdown, isStreaming)), isStreaming), citations };
  }, [text, isStreaming, cited]);
  const settled = !isStreaming && !appearing;

  const value = useMemo<CalmReplyValue>(
    () => ({ language, settled, onAsk, onKeep: (trap) => onKeep(trap, questionText) }),
    [language, settled, onAsk, onKeep, questionText]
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
        <ReplyStatus id={message.id} waiting={waiting || (isStreaming && !body)} writing={!settled} prep={message.prep} language={language} pictures={/!\[[^\]]*\]\(/.test(text)} />
        {brief && (
          <button type="button" dir={language === "ar" ? "rtl" : "ltr"} className="calm-brief-on" onClick={toggleBrief}>
            {CALM_WORDS[language].briefOn}
            <b>{CALM_WORDS[language].briefOff}</b>
          </button>
        )}
        {text && (
          <CalmMarkdown
            ref={proseRef}
            body={body}
            streaming={isStreaming}
            appearing={appearing}
            clock={clockRef.current}
            language={language}
            quizAsked={asked}
            illustrate={illustrate}
            trail={trail}
            citations={citations}
            reading={reading}
          />
        )}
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
            {replayKey && onReplayTableau && (
              <div style={{ paddingTop: 14 }}>
                <button type="button" className="calm-chip" onClick={() => onReplayTableau(replayKey)}>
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
              onSave={onSave}
              brief={countSections(body) >= BRIEF_FROM_SECTIONS ? { active: brief, onToggle: toggleBrief, language } : null}
            />
            {isLatest && followUps && <FollowUps followUps={followUps} />}
          </>
        )}
      </div>
    </CalmReplyContext.Provider>
  );
});
