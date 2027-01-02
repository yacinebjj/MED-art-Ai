"use client";

import { memo, useEffect, useRef, useState } from "react";
import { ChevronRight } from "@/components/assistant/CopilotIcons";
import { Fold } from "@/components/assistant/calm/Fold";
import { PulseMark } from "@/components/assistant/calm/PulseMark";
import type { ReplyLanguage } from "@/lib/reply-language";
import { getReplyMarks, type ReplyPrep } from "@/lib/reply-marks";
import { CALM_WORDS } from "@/lib/translations/copilot-calm";

/**
 * One line above a reply. While nothing is written yet it says what is really
 * happening, step by step, in the question's language (never an invented
 * search, never a percentage). At the first word the same line, at the same
 * place and height, becomes « Comment c'est préparé »: the page doesn't move.
 *
 * The server answers with the reply's first word, not before (the race in
 * app/api/dashboard-assistant and app/api/courses/chat): the steps follow what
 * was sent with the question — its files, its course, the messages before it —
 * and how long that takes.
 */
const READ_MS = 1000;
const READ_FILE_MS = 2600;
const COURSE_MS = 1500;
const RECALL_MS = 1500;
const BREATHE_AFTER_MS = 6000;
/** A first word comes in about 7 s at worst (lib/ai/omni-routing.ts); a file is read before it. */
const SLOW_AFTER_MS = 9000;
const SLOW_AFTER_FILE_MS = 16000;
const LEAVE_MS = 120;

type Step = "read" | "course" | "recall" | "prepare" | "slow" | "recover";

function useWaitingStep(id: string, prep: ReplyPrep | undefined): { step: Step; long: boolean } {
  const [state, setState] = useState<{ step: Step; long: boolean }>({ step: "read", long: false });
  const since = useRef(0);
  const history = prep?.history ?? 0;
  const file = Boolean(prep?.photos || prep?.file);
  const course = Boolean(prep?.course);
  useEffect(() => {
    since.current = performance.now();
    const began = getReplyMarks(id)?.startedAt ?? Date.now();
    const timer = window.setInterval(() => {
      setState((current) => {
        const shown = performance.now() - since.current;
        const waited = Date.now() - began;
        let step = current.step;
        if (getReplyMarks(id)?.recoveringAt) step = "recover";
        else if (step === "read" && shown > (file ? READ_FILE_MS : READ_MS)) step = course ? "course" : history > 0 ? "recall" : "prepare";
        else if (step === "course" && shown > COURSE_MS) step = history > 0 ? "recall" : "prepare";
        else if (step === "recall" && shown > RECALL_MS) step = "prepare";
        else if (step === "prepare" && waited > (file ? SLOW_AFTER_FILE_MS : SLOW_AFTER_MS) && shown > READ_MS) step = "slow";
        const long = waited > BREATHE_AFTER_MS;
        if (step === current.step && long === current.long) return current;
        if (step !== current.step) since.current = performance.now();
        return { step, long };
      });
    }, 150);
    return () => window.clearInterval(timer);
  }, [id, history, file, course]);
  return state;
}

function Waiting({ id, prep, language }: { id: string; prep?: ReplyPrep; language: ReplyLanguage }) {
  const words = CALM_WORDS[language];
  const { step, long } = useWaitingStep(id, prep);
  const text =
    step === "read"
      ? prep?.photos
        ? words.readingPhoto(prep.photos)
        : prep?.file
          ? words.readingFile(prep.file)
          : words.readingQuestion
      : step === "course"
        ? words.readingCourse
        : step === "recall"
          ? words.recalling(prep?.history ?? 1)
          : step === "slow"
            ? words.slow
            : step === "recover"
              ? words.recovering
              : words.preparing;
  return <StatusLine text={text} language={language} long={long} />;
}

function StatusLine({ text, language, long = false }: { text: string; language: ReplyLanguage; long?: boolean }) {
  // The phrase on screen leaves before the next one comes.
  const [shown, setShown] = useState(text);
  const leaving = shown !== text;
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setShown(text), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving, text]);

  return (
    <div className="calm-status" dir={language === "ar" ? "rtl" : "ltr"} data-long={long ? "" : undefined} role="status">
      <PulseMark state="thinking" />
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" key={shown} className="calm-status-words" data-out={leaving ? "" : undefined}>
        {shown.split(/( +)/).map((part, index) =>
          part.trim() ? (
            <span key={index} style={{ "--i": index / 2 } as React.CSSProperties}>
              {part}
            </span>
          ) : (
            part
          )
        )}
      </span>
    </div>
  );
}

function How({ id, prep, language, pictures, writing }: { id: string; prep: ReplyPrep; language: ReplyLanguage; pictures: boolean; writing: boolean }) {
  const words = CALM_WORDS[language];
  const [open, setOpen] = useState(false);
  const joined = Boolean(prep.photos || prep.file);
  // The server says it with the first word; the reply keeps it once settled (hooks/useReplyWatch.ts).
  const withoutCourse = prep.withoutCourse ?? getReplyMarks(id)?.withoutCourse ?? false;
  const facts: [string, string][] = [
    [words.factLanguage, words.languageName],
    ...(prep.course && !withoutCourse ? ([[words.factCourse, prep.course]] as [string, string][]) : []),
    ...(prep.file ? ([[words.factFile, prep.file]] as [string, string][]) : []),
    ...(prep.photos ? ([[words.factPhotos, String(prep.photos)]] as [string, string][]) : []),
    ...(prep.history > 0 ? ([[words.factHistory, String(prep.history)]] as [string, string][]) : []),
    ...(prep.firstWordMs ? ([[words.factFirstWord, words.seconds(prep.firstWordMs / 1000)]] as [string, string][]) : []),
    ...(pictures ? ([[words.factPictures, words.picturesChecked]] as [string, string][]) : []),
  ];
  return (
    <div dir={language === "ar" ? "rtl" : "ltr"}>
      <button type="button" className="calm-how" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <PulseMark state={writing ? "writing" : "rest"} />
        {words.how}
        <ChevronRight strokeWidth={2} />
      </button>
      <Fold open={open}>
        <div className="calm-facts">
          <dl>
            {facts.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  <bdi>{value}</bdi>
                </dd>
              </div>
            ))}
          </dl>
          {(joined || !withoutCourse) && <p>{joined ? words.fromDocument : prep.course ? words.fromCourse : words.noCourse}</p>}
        </div>
      </Fold>
      {/* Never folded away: the student must know it before reading. */}
      {withoutCourse && <p className="calm-without-course">{words.withoutCourse}</p>}
    </div>
  );
}

/** Under a reply cut halfway, while its rest is collected: silence would look like a frozen page. */
export function ReplyRecovering({ id, language }: { id: string; language: ReplyLanguage }) {
  const [recovering, setRecovering] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setRecovering(Boolean(getReplyMarks(id)?.recoveringAt)), 300);
    return () => window.clearInterval(timer);
  }, [id]);
  return recovering ? (
    <div className="calm-recovering">
      <StatusLine text={CALM_WORDS[language].recovering} language={language} />
    </div>
  ) : null;
}

export const ReplyStatus = memo(function ReplyStatus({
  id,
  waiting,
  writing,
  prep,
  language,
  pictures,
}: {
  id: string;
  /** Nothing is written yet. */
  waiting: boolean;
  /** Its words are still coming. */
  writing: boolean;
  prep?: ReplyPrep;
  language: ReplyLanguage;
  pictures: boolean;
}) {
  if (waiting) return <Waiting id={id} prep={prep} language={language} />;
  // A reply saved before this existed says nothing about itself rather than something guessed.
  return prep ? <How id={id} prep={prep} language={language} pictures={pictures} writing={writing} /> : null;
});
