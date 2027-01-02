"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, BookOpenCheck, CheckCircle2, ExternalLink, Trophy } from "lucide-react";
import { isExactMatch, QcmCard, QrocCard, type QcmAnswerState } from "@/components/course/workspace/InteractiveQuiz";
import { CyberPanel } from "@/components/cyber/primitives";
import { DueReviewSkeleton } from "@/components/study/DueReviewSkeleton";
import { LessonOnScreen } from "@/components/support/ReportErrorButton";
import { ErrorState } from "@/components/ui/ErrorState";
import { useToast } from "@/components/ui/Toast";
import { shownError } from "@/lib/browser-error";
import { questionsAnsweredHere, quizAnswers, recordQuizAnswer } from "@/lib/quiz-answers";
import { tStudy } from "@/lib/translations/study";
import { useLanguage } from "@/providers/LanguageProvider";
import { useCockpitStore } from "@/store/useCockpitStore";
import type { DueQuestion, DueQuestions } from "@/types/due-questions";

const CALL_TO_ACTION =
  "flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-300 to-violet-500 px-6 text-sm font-black text-slate-950 shadow-[0_0_30px_rgba(34,211,238,0.45)] transition-transform active:scale-95";

interface Sitting extends DueQuestions {
  /** The question on screen; `items.length` once they are all done. */
  position: number;
  right: number;
}

/** The questions due, without the ones whose answer is still waiting on this device to be sent. */
async function fetchDue(): Promise<DueQuestions> {
  await quizAnswers.send();
  const res = await fetch("/api/srs/due", { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.success) throw new Error(body?.error ?? "");
  const answered = questionsAnsweredHere();
  const due = body as DueQuestions;
  const items = due.items.filter((item) => !answered.has(`${item.courseSlug}|${item.qcmId}`));
  const total = due.total - (due.items.length - items.length);
  // All of these are answered, and the server cannot take the answers for now.
  if (items.length === 0 && total > 0) throw new Error("");
  return { total, items };
}

/**
 * « À revoir »: the questions of the student's courses whose day has come
 * (lib/srs.ts), one at a time, exactly as in the course. Answered here or
 * there, it is the same answer: it decides when the question comes back.
 */
export function DueReview({ onRemaining }: { onRemaining: (count: number) => void }) {
  const { language } = useLanguage();
  const { toast } = useToast();
  const [sitting, setSitting] = useState<Sitting | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [answer, setAnswer] = useState<QcmAnswerState | undefined>(undefined);
  const [revealed, setRevealed] = useState(false);
  const [graded, setGraded] = useState<boolean | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const answeredRef = useRef(false);
  const toldKeptRef = useRef(false);
  const onScreen = useRef(true);

  const clearAnswer = useCallback(() => {
    setAnswer(undefined);
    setRevealed(false);
    setGraded(null);
  }, []);

  const load = useCallback(async () => {
    setFailure(null);
    setSitting(null);
    clearAnswer();
    try {
      const due = await fetchDue();
      if (onScreen.current) setSitting({ ...due, position: 0, right: 0 });
    } catch (error) {
      if (onScreen.current) setFailure(shownError(error, tStudy("reviewLoadFailed", language)));
    }
  }, [clearAnswer, language]);

  useEffect(() => {
    onScreen.current = true;
    void load();
    return () => {
      onScreen.current = false;
      // The bell and the dashboard count again without the questions just done.
      if (answeredRef.current) void quizAnswers.send().then(() => useCockpitStore.getState().refresh({ force: true }));
    };
    // Loaded once; the language only words a failure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current: DueQuestion | undefined = sitting?.items[sitting.position];
  const answered = answer !== undefined || graded !== null;
  const remaining = sitting ? Math.max(0, sitting.total - sitting.position - (answered ? 1 : 0)) : null;
  useEffect(() => {
    if (remaining !== null) onRemaining(remaining);
  }, [remaining, onRemaining]);

  async function record(question: DueQuestion, isCorrect: boolean) {
    answeredRef.current = true;
    setSitting((now) => now && { ...now, right: now.right + (isCorrect ? 1 : 0) });
    const outcome = await recordQuizAnswer({ courseSlug: question.courseSlug, qcmId: question.qcmId, isCorrect });
    if (outcome === "waiting" && !toldKeptRef.current) {
      toldKeptRef.current = true;
      toast({ variant: "info", title: tStudy("reviewKeptTitle", language), description: tStudy("reviewKeptBody", language) });
    }
    if (outcome === "refused") toast({ variant: "error", title: tStudy("reviewNotRecorded", language) });
  }

  function next() {
    clearAnswer();
    setSitting((now) => now && { ...now, position: now.position + 1 });
    // The explanation just read can be long: the next question starts at its beginning.
    if ((topRef.current?.getBoundingClientRect().top ?? 0) < 0) topRef.current?.scrollIntoView({ block: "start" });
  }

  if (failure) return <ErrorState message={failure} onRetry={() => void load()} />;
  if (!sitting) return <DueReviewSkeleton />;

  const { items, total, position, right } = sitting;
  if (!current) {
    const more = total - items.length;
    const nothing = items.length === 0;
    return (
      <CyberPanel laser className="animate-in fade-in-0 duration-300">
        <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950 shadow-[0_0_30px_rgba(52,211,153,0.45)]">
            {nothing ? <CheckCircle2 className="h-6 w-6" /> : <Trophy className="h-6 w-6" />}
          </span>
          <p className="text-base font-black text-white">{tStudy(nothing ? "reviewNothingTitle" : more > 0 ? "reviewPartTitle" : "reviewDoneTitle", language)}</p>
          <p className="max-w-md text-sm text-slate-400">
            {nothing ? tStudy("reviewNothingBody", language) : tStudy("reviewDoneBody", language).replace("{right}", String(right)).replace("{n}", String(items.length))}
          </p>
          {more > 0 && (
            <button type="button" onClick={() => void load()} className={`mt-2 ${CALL_TO_ACTION}`}>
              {tStudy("reviewMore", language).replace("{n}", String(more))}
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </CyberPanel>
    );
  }

  const last = position === items.length - 1;
  return (
    <div ref={topRef} className="scroll-mt-24 space-y-4">
      <CyberPanel className="p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-200 ring-1 ring-inset ring-violet-400/30">
            <BookOpenCheck className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-black text-white">
              {tStudy("reviewProgress", language).replace("{n}", String(position + 1)).replace("{total}", String(total))}
            </p>
            <p dir="auto" className="truncate text-xs text-slate-400">{current.courseTitle}</p>
          </div>
          {current.moduleId !== null && (
            <Link
              href={`/dashboard/module/${current.moduleId}?course=${current.courseId}`}
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-bold text-slate-300 transition-colors hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {tStudy("reviewOpenCourse", language)}
            </Link>
          )}
        </div>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
          <div
            className="h-full w-full origin-left rounded-full bg-gradient-to-r from-cyan-300 to-violet-500 transition-transform duration-500"
            style={{ transform: `scaleX(${(position + (answered ? 1 : 0)) / total})` }}
          />
        </div>
      </CyberPanel>

      <div key={`${current.courseSlug}|${current.qcmId}`} className="animate-in fade-in-0 duration-300">
        <LessonOnScreen.Provider value={`QCM — ${current.courseTitle}`}>
          {current.qcm ? (
            // Its number here, not the one it has in its course.
            <QcmCard
              qcm={{ ...current.qcm, id: position + 1 }}
              answer={answer}
              onAnswer={(selected) => {
                const isCorrect = isExactMatch(selected, current.qcm!.reponsesCorrectes);
                setAnswer({ selected, isCorrect });
                void record(current, isCorrect);
              }}
            />
          ) : (
            <QrocCard
              qroc={{ ...current.qroc!, id: position + 1 }}
              revealed={revealed}
              onReveal={() => setRevealed(true)}
              graded={graded}
              onGrade={(isCorrect) => {
                setGraded(isCorrect);
                void record(current, isCorrect);
              }}
            />
          )}
        </LessonOnScreen.Provider>
      </div>

      {answered && (
        <button type="button" onClick={next} className={`w-full sm:ml-auto sm:w-auto ${CALL_TO_ACTION}`}>
          {tStudy(last ? "reviewFinish" : "reviewNext", language)}
          <ArrowRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
