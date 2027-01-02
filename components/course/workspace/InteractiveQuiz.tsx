"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTheme } from "next-themes";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  CheckCircle2,
  XCircle,
  ListChecks,
  PenLine,
  ThumbsUp,
  ThumbsDown,
  Trophy,
  Square,
  CheckSquare,
  AlertTriangle,
  Eye,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/ui/Toast";
import { findBestMatchingSection } from "@/lib/weakness-matching";
import { stripStudioVisuals } from "@/lib/studio-visuals";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/Dialog";
import { ReportErrorButton, reportedQuestion } from "@/components/support/ReportErrorButton";
import { PROSE_CLASSES, DARK_PROSE_CLASSES, MARKDOWN_COMPONENTS, DARK_MARKDOWN_COMPONENTS, normalizeCallouts } from "@/lib/markdown";
import { createClient } from "@/lib/supabase/client";
import { putSyncDoc, reconcileValue } from "@/lib/user-sync";
import { recordQuizAnswer } from "@/lib/quiz-answers";
import { useToolTour } from "@/lib/onboarding/onboarding-context";
import { useLanguage } from "@/providers/LanguageProvider";
import { CalibrationReport, ConcoursModeBar, ConfidencePicker, type Confidence, type TimerMode } from "@/components/course/workspace/exam/ConcoursToolkit";

/**
 * Shared interactive quiz engine — used by both GastriteQcmsStudio.tsx (the
 * generic, AI-generated pipeline) and ExamQcmStudio.tsx (the hardcoded
 * Appendicite legacy demo), which previously each hand-rolled an
 * near-identical, non-interactive "reveal the answer key" UI. This is a real
 * click-to-answer quiz: locking on submit, red/green per-option feedback,
 * live score tracking, and an end-of-quiz summary out of /20 — see the
 * multi-answer note on QcmCard below for why single- and multi-answer
 * questions need two different interaction models, not one simplified for
 * both.
 */

export interface ExplicationQCM {
  globale: string;
  A: string;
  B: string;
  C: string;
  D: string;
  E: string;
}

export interface QcmOption {
  label: string;
  text: string;
}

export interface Qcm {
  id: number;
  question: string;
  options: QcmOption[];
  reponsesCorrectes: string[];
  explication: ExplicationQCM;
}

export interface Qroc {
  id: number;
  question: string;
  reponseOfficielle: string;
}

/** One QCM's answer state — deliberately shaped so a future "submit the whole session" endpoint could just serialize Object.values(this) per quiz; no such endpoint exists yet (out of scope for now). */
export interface QcmAnswerState {
  selected: string[];
  isCorrect: boolean;
}

const EXPLICATION_LETTERS: (keyof ExplicationQCM)[] = ["A", "B", "C", "D", "E"];

/** True set-equality, order-independent — a multi-answer QCM is correct only if the student picked EXACTLY the right set, matching how these are graded on a real exam (no partial credit). */
/** The quiz's own words follow the interface language (set by the generation-language choice). */
const QUIZ_UI = {
  fr: {
    several: "Plusieurs réponses sont correctes — coche-les toutes, puis valide.",
    honest: "Sois honnête, ça t'aide à réviser :",
    validate: "Valider mes réponses",
    passed: "Réussi — programmé pour une prochaine révision",
    failed: "Raté — reprogrammé pour bientôt",
    gotIt: "J'ai réussi",
    missedIt: "J'ai raté",
    reveal: "Voir le corrigé (Mots-clés)",
    rubric: "Barème — Mots-clés attendus",
    excellent: "Excellent futur médecin ! Ce cours est maîtrisé.",
    good: "Pas mal ! Quelques révisions cibleraient tes points faibles.",
    review: "Il faut réviser ce cours avant l'examen !",
    correctOf: (correct: number, total: number) => `${correct} bonne${correct === 1 ? "" : "s"} réponse${correct === 1 ? "" : "s"} sur ${total} QCM`,
    weakPoints: "Notions à revoir",
    viewConcept: "Voir le concept",
    mcqTitle: (count: number) => `Épreuve QCM (${count} questions)`,
    qrocTitle: (count: number) => `Épreuve QROC (${count} questions)`,
    progress: (answered: number, total: number, correct: number) => `${answered}/${total} répondues · ${correct} correcte${correct === 1 ? "" : "s"}`,
    restoredTitle: "Progression restaurée",
    restoredBody: "Tu reprends exactement où tu t'étais arrêté(e).",
    keptTitle: "Réponse gardée sur cet appareil",
    keptBody: "Elle n'a pas pu partir. Elle sera envoyée toute seule dès que possible, et comptera dans ta progression.",
    trackingTitle: "Suivi de révision indisponible",
    trackingBody: "Connecte-toi pour suivre ta progression.",
    trackingLost: "Cette réponse n'a pas pu être enregistrée.",
    locale: "fr-FR",
  },
  en: {
    several: "Several answers are correct: tick them all, then submit.",
    honest: "Be honest, it helps you review:",
    validate: "Submit my answers",
    passed: "Passed — scheduled for a later review",
    failed: "Missed — rescheduled soon",
    gotIt: "I got it",
    missedIt: "I missed it",
    reveal: "Show the answer (keywords)",
    rubric: "Marking scheme — expected keywords",
    excellent: "Excellent future doctor! You have mastered this course.",
    good: "Not bad! A little review would target your weak points.",
    review: "Review this course before the exam!",
    correctOf: (correct: number, total: number) => `${correct} correct answer${correct === 1 ? "" : "s"} out of ${total} MCQs`,
    weakPoints: "Concepts to review",
    viewConcept: "View the concept",
    mcqTitle: (count: number) => `MCQ test (${count} questions)`,
    qrocTitle: (count: number) => `Short-answer test (${count} questions)`,
    progress: (answered: number, total: number, correct: number) => `${answered}/${total} answered · ${correct} correct`,
    restoredTitle: "Progress restored",
    restoredBody: "You pick up exactly where you left off.",
    keptTitle: "Answer kept on this device",
    keptBody: "It couldn't be sent. It will go by itself as soon as possible, and count in your progress.",
    trackingTitle: "Review tracking unavailable",
    trackingBody: "Sign in to track your progress.",
    trackingLost: "This answer couldn't be recorded.",
    locale: "en-GB",
  },
};

type QuizUi = (typeof QUIZ_UI)["fr"];

function useQuizUi(): QuizUi {
  const { language } = useLanguage();
  return QUIZ_UI[language === "en" ? "en" : "fr"];
}

export function isExactMatch(selected: string[], correct: string[]): boolean {
  if (selected.length !== correct.length) return false;
  const correctSet = new Set(correct);
  return selected.every((label) => correctSet.has(label));
}

/**
 * One option's visual state, computed the same way for both interaction
 * modes: once answered, the true correct option(s) always light up green
 * (so a wrong guess still shows what the right answer was); a WRONG option
 * the student actually picked lights up red; a wrong option they didn't
 * pick stays muted — never a lie about what "wrong" means.
 */
function optionClasses(label: string, answered: boolean, selected: string[], correct: string[]) {
  const isCorrectOption = correct.includes(label);
  const wasSelected = selected.includes(label);

  if (!answered) {
    return "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/40 text-slate-700 dark:text-slate-300";
  }
  if (isCorrectOption) {
    return "border-emerald-500 bg-emerald-100 dark:border-emerald-600 dark:bg-emerald-900/30 text-emerald-900 dark:text-emerald-200";
  }
  if (wasSelected) {
    return "border-rose-500 bg-rose-100 dark:border-rose-600 dark:bg-rose-900/30 text-rose-900 dark:text-rose-200";
  }
  return "border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900/40 text-slate-400 dark:text-slate-600";
}

/**
 * The professor's « Commentaire » (`explication.globale`): its lead line — the
 * notion the question tests — and the structured lines after it (« - … »,
 * « 1- … », lib/ai/studio-prompts.ts). A one-line commentary (every set
 * written before 2026-11-17) has no rest and renders exactly as before.
 */
function splitCommentary(text: string): { lead: string; rest: string } {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return { lead: lines[0] ?? "", rest: lines.slice(1).join("\n") };
}

function ExplicationBlock({ qcm }: { qcm: Qcm }) {
  const commentary = splitCommentary(qcm.explication.globale);
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      dir="auto"
      className="rounded-r-xl border-l-4 border-sky-500 bg-sky-50 dark:bg-sky-950/30 p-4 space-y-2"
    >
      <p className="text-sm font-bold text-sky-900 dark:text-sky-200 leading-relaxed">{commentary.lead}</p>
      {commentary.rest && <p className="whitespace-pre-line text-sm text-sky-900 dark:text-sky-100 leading-relaxed">{commentary.rest}</p>}
      <ul className="space-y-1.5 text-sm text-sky-800 dark:text-sky-300 leading-relaxed">
        {EXPLICATION_LETTERS.filter((letter) => qcm.options.some((opt) => opt.label === letter)).map((letter) => (
          <li key={letter}>
            <strong className="text-sky-900 dark:text-sky-100">{letter}.</strong> {qcm.explication[letter]}
          </li>
        ))}
      </ul>
    </motion.div>
  );
}

/**
 * A single QCM. Two interaction models depending on `reponsesCorrectes.length`:
 *  - Single answer: each option IS the submit action — click = answer,
 *    locks immediately (matches the spec's "au clic, verrouillage").
 *  - Multiple correct answers: options become checkboxes (toggle freely
 *    until submit), plus an explicit "Valider" button — a real QCM with
 *    several correct answers can't be graded off a single click without
 *    losing the actual skill being tested (picking ALL correct options).
 */
export function QcmCard({ qcm, answer, onAnswer }: { qcm: Qcm; answer: QcmAnswerState | undefined; onAnswer: (selected: string[]) => void }) {
  const ui = useQuizUi();
  const [pending, setPending] = useState<string[]>([]);
  const isMultiAnswer = qcm.reponsesCorrectes.length > 1;
  const answered = answer !== undefined;
  const selected = answer?.selected ?? pending;

  function toggleChoice(label: string) {
    setPending((prev) => (prev.includes(label) ? prev.filter((l) => l !== label) : [...prev, label]));
  }

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 md:p-6 shadow-sm space-y-4" data-tour="qcm-card">
      <div className="flex items-start gap-3">
        <span className="shrink-0 w-8 h-8 rounded-lg bg-sky-600 text-white flex items-center justify-center font-black text-sm">{qcm.id}</span>
        <p dir="auto" className="text-sm md:text-base font-semibold text-slate-800 dark:text-slate-100 leading-relaxed pt-0.5">
          {qcm.question}
        </p>
      </div>

      {isMultiAnswer && !answered && (
        <p className="text-xs font-medium text-slate-400 dark:text-slate-500">{ui.several}</p>
      )}

      <div className="space-y-2">
        {qcm.options.map((opt) => {
          const classes = optionClasses(opt.label, answered, selected, qcm.reponsesCorrectes);
          const isCorrectOption = qcm.reponsesCorrectes.includes(opt.label);
          const wasSelected = selected.includes(opt.label);

          if (isMultiAnswer) {
            return (
              <button
                key={opt.label}
                type="button"
                dir="auto"
                disabled={answered}
                onClick={() => toggleChoice(opt.label)}
                className={cn(
                  "flex w-full items-start gap-2 rounded-xl border px-3 py-2.5 text-sm text-left transition-colors duration-300 disabled:cursor-not-allowed",
                  classes,
                  !answered && wasSelected && "border-sky-400 bg-sky-50 dark:border-sky-700 dark:bg-sky-950/30"
                )}
              >
                {!answered && (wasSelected ? <CheckSquare className="h-4 w-4 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" /> : <Square className="h-4 w-4 shrink-0 mt-0.5 text-slate-400" />)}
                <span className="font-black shrink-0">{opt.label}.</span>
                <span className="flex-1">{opt.text}</span>
                {answered && isCorrectOption && <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />}
                {answered && !isCorrectOption && wasSelected && <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />}
              </button>
            );
          }

          return (
            <button
              key={opt.label}
              type="button"
              dir="auto"
              disabled={answered}
              onClick={() => onAnswer([opt.label])}
              className={cn(
                "flex w-full items-start gap-2 rounded-xl border px-3 py-2.5 text-sm text-left transition-colors duration-300 disabled:cursor-not-allowed",
                classes
              )}
            >
              <span className="font-black shrink-0">{opt.label}.</span>
              <span className="flex-1">{opt.text}</span>
              {answered && isCorrectOption && <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />}
              {answered && !isCorrectOption && wasSelected && <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />}
            </button>
          );
        })}
      </div>

      {isMultiAnswer && !answered && (
        <button
          type="button"
          disabled={pending.length === 0}
          onClick={() => onAnswer(pending)}
          className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold shadow-sm transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {ui.validate}
        </button>
      )}

      <AnimatePresence>{answered && <ExplicationBlock qcm={qcm} />}</AnimatePresence>
      {answered && (
        <div className="flex justify-end">
          <ReportErrorButton
            about={() =>
              reportedQuestion(
                qcm.question,
                qcm.options.map(({ label, text }) => ({ label, text, right: qcm.reponsesCorrectes.includes(label) })),
                [qcm.explication.globale, ...qcm.options.map(({ label }) => qcm.explication[label as keyof ExplicationQCM] && `${label}. ${qcm.explication[label as keyof ExplicationQCM]}`)]
              )
            }
          />
        </div>
      )}
    </div>
  );
}

/** Self-graded, since a free-text answer has no clickable "correct option" to detect automatically — identical mechanic to before. */
function GradeButtons({ graded, onGrade }: { graded: boolean | null; onGrade: (isCorrect: boolean) => void }) {
  const ui = useQuizUi();
  if (graded !== null) {
    return (
      <div className={cn("flex items-center gap-1.5 text-xs font-semibold", graded ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
        {graded ? <ThumbsUp className="h-3.5 w-3.5" /> : <ThumbsDown className="h-3.5 w-3.5" />}
        {graded ? ui.passed : ui.failed}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <span className="mr-1 text-xs text-slate-400 dark:text-slate-500">{ui.honest}</span>
      <button
        type="button"
        onClick={() => onGrade(true)}
        className="flex items-center gap-1.5 rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-700 transition-colors hover:bg-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
      >
        <ThumbsUp className="h-3.5 w-3.5" />
        {ui.gotIt}
      </button>
      <button
        type="button"
        onClick={() => onGrade(false)}
        className="flex items-center gap-1.5 rounded-lg bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-200 dark:bg-rose-900/40 dark:text-rose-300 dark:hover:bg-rose-900/60"
      >
        <ThumbsDown className="h-3.5 w-3.5" />
        {ui.missedIt}
      </button>
    </div>
  );
}

export function QrocCard({ qroc, revealed, onReveal, graded, onGrade }: {
  qroc: Qroc;
  revealed: boolean;
  onReveal: () => void;
  graded: boolean | null;
  onGrade: (isCorrect: boolean) => void;
}) {
  const ui = useQuizUi();
  return (
    <div className="rounded-2xl border border-orange-200 dark:border-orange-900/40 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-3">
      <div className="flex items-start gap-3">
        <span className="shrink-0 w-8 h-8 rounded-lg bg-orange-600 text-white flex items-center justify-center font-black text-sm">{qroc.id}</span>
        <p dir="auto" className="text-sm md:text-base font-semibold text-slate-800 dark:text-slate-100 leading-relaxed pt-0.5">
          {qroc.question}
        </p>
      </div>

      {!revealed ? (
        <button
          onClick={onReveal}
          className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold shadow-sm transition-colors duration-200"
        >
          {ui.reveal}
        </button>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          dir="auto"
          className="rounded-xl border-2 border-dashed border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/20 p-4"
        >
          <p className="text-[10px] font-black uppercase tracking-wide text-orange-600 dark:text-orange-400 mb-1.5">{ui.rubric}</p>
          <p className="text-sm font-medium text-orange-900 dark:text-orange-200 leading-relaxed">{qroc.reponseOfficielle}</p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-orange-200 dark:border-orange-900/40 pt-3">
            <GradeButtons graded={graded} onGrade={onGrade} />
            <ReportErrorButton about={() => reportedQuestion(qroc.question, [], [qroc.reponseOfficielle])} className="ml-auto" />
          </div>
        </motion.div>
      )}
    </div>
  );
}

/** Score message tiers — thresholds match the user's own spec (>16 excellent, <10 needs review). */
function scoreMessage(score20: number, ui: QuizUi): { emoji: string; text: string } {
  if (score20 >= 16) return { emoji: "🏆", text: ui.excellent };
  if (score20 >= 10) return { emoji: "👍", text: ui.good };
  return { emoji: "📚", text: ui.review };
}

function EndScreen({ score20, correctCount, total }: { score20: number; correctCount: number; total: number }) {
  const ui = useQuizUi();
  const { emoji, text } = scoreMessage(score20, ui);
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.24 }}
      className="rounded-3xl border-2 border-sky-300 dark:border-sky-800 bg-gradient-to-br from-sky-50 to-emerald-50 dark:from-sky-950/40 dark:to-emerald-950/20 p-8 text-center space-y-3"
    >
      <Trophy className="mx-auto h-10 w-10 text-sky-600 dark:text-sky-400" />
      <p className="text-4xl font-black text-sky-800 dark:text-sky-200">
        {score20.toLocaleString(ui.locale, { maximumFractionDigits: 1 })}/20
      </p>
      <p className="text-sm text-sky-700 dark:text-sky-300">
        {ui.correctOf(correctCount, total)}
      </p>
      <p className="text-base font-bold text-slate-700 dark:text-slate-200">
        {emoji} {text}
      </p>
    </motion.div>
  );
}

/**
 * Post-quiz weakness targeting — lists every missed QCM with its real,
 * already-generated `explication.globale` (never a fabricated summary) and a
 * "Voir le concept" button that opens the matched chapter of the Explication
 * in-place, in a modal (see ConceptModal below) — no page navigation, the
 * QCM list stays mounted underneath. Renders nothing if there are no wrong
 * answers.
 */
function WeakPointsPanel({ wrongQcms, onViewConcept }: { wrongQcms: Qcm[]; onViewConcept: (qcm: Qcm) => void }) {
  const ui = useQuizUi();
  if (wrongQcms.length === 0) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, delay: 0.1 }}
      className="rounded-3xl border-2 border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/20 p-6 space-y-4"
    >
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
        <h3 className="text-sm font-black uppercase tracking-wide text-amber-800 dark:text-amber-300">
          {ui.weakPoints}
        </h3>
      </div>

      <div className="space-y-3">
        {wrongQcms.map((qcm) => (
          <div
            key={qcm.id}
            className="rounded-xl border border-amber-200 dark:border-amber-900/40 bg-white dark:bg-slate-900 p-4 space-y-2"
          >
            <p dir="auto" className="text-sm font-semibold text-slate-800 dark:text-slate-100">{qcm.question}</p>
            <p dir="auto" className="text-sm text-amber-800 dark:text-amber-300 leading-relaxed">{splitCommentary(qcm.explication.globale).lead}</p>
            <button
              type="button"
              onClick={() => onViewConcept(qcm)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-400 hover:underline"
            >
              <Eye className="h-3.5 w-3.5" />
              {ui.viewConcept}
            </button>
          </div>
        ))}
      </div>
    </motion.div>
  );
}

interface ConceptModalState {
  title: string;
  content: string;
}

/**
 * "Voir le concept" — the matched Explication chapter (or, when no chapter
 * clears the minimum keyword overlap, the QCM's own explanation as an
 * honest fallback — never a fabricated summary either way), rendered
 * in-place over a blurred backdrop so the student never loses their QCM
 * session underneath. Closing it resumes the quiz exactly where it was.
 *
 * z-[1000] on both layers: StudioPanel's own "Agrandir" fullscreen view
 * (components/course/workspace/StudioPanel.tsx) portals to document.body at
 * z-[999] — the QCM tab is routinely viewed that way — so anything lower
 * (the Dialog's z-50 default) would render invisibly underneath it.
 */
function ConceptModal({ state, onClose, isDark }: { state: ConceptModalState | null; onClose: () => void; isDark: boolean }) {
  return (
    <Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        overlayClassName="z-[1000] backdrop-blur-md"
        className="z-[1000] max-h-[80vh] max-w-2xl overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>{state?.title ?? "Concept"}</DialogTitle>
        </DialogHeader>
        {state && (
          <article dir="auto" className={cn(isDark ? DARK_PROSE_CLASSES : PROSE_CLASSES, "prose-sm md:prose-base max-w-none")}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={isDark ? DARK_MARKDOWN_COMPONENTS : MARKDOWN_COMPONENTS}>
              {normalizeCallouts(state.content)}
            </ReactMarkdown>
          </article>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Everything auto-saved/restored for one quiz session — see the two effects below. */
interface PersistedQuizState {
  qcmAnswers: Record<number, QcmAnswerState>;
  revealedQrocs: Record<number, boolean>;
  gradedQrocs: Record<number, boolean>;
  /** Mode Concours confidence ratings — absent in progress saved before that mode existed. */
  confidence?: Record<number, Confidence>;
  /** Mode Concours countdown, so a remount (full-screen toggle, Zen) resumes the same timed run. */
  timer?: { mode: TimerMode; startedAt: number | null };
  /** When this progress was last changed (ms) — decides which device wins in cross-device sync. Absent in older saves (treated as 0). */
  savedAt?: number;
}

const QUIZ_PROGRESS_STORAGE_PREFIX = "medart:quiz-progress:";

/** Cross-device sync (lib/user-sync.ts): one document per course, keyed by its slug. */
const QUIZ_PROGRESS_SYNC_NS = "quiz-progress";

function quizProgressSyncKey(courseSlug: string): string {
  return courseSlug.trim().slice(0, 200) || "_";
}

/** JSON with sorted object keys — the server (jsonb) does not keep key order, so content is compared on this form. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Content fingerprint of a saved state, ignoring `savedAt`. */
function quizStateFingerprint(state: PersistedQuizState): string {
  const content: PersistedQuizState = { ...state };
  delete content.savedAt;
  return stableStringify(content);
}

/**
 * SECURITY FIX: previously keyed ONLY by courseSlug, with no user component
 * — harmless for Studio's own generated courses (courseSlug there is
 * "studio-course-<id>", and studio_courses.id is already globally unique
 * per row, so it can never collide across students), but a REAL leak for
 * the shared, fixed-slug public courses (Pleurésie/Gastrite/Appendicite):
 * every student reading the SAME public course used the exact same key, so
 * on a shared/lab computer, Student A's own QCM answers/progress could show
 * up for Student B the next time they opened that same public course.
 * Found during the same security audit that caught the identical pattern in
 * ActiveFlashcardsDeck.tsx and the Workspace module page. Now namespaced by
 * userId (resolved client-side, see the restore-on-mount effect below).
 */
function quizProgressStorageKey(userId: string, courseSlug: string): string {
  return `${QUIZ_PROGRESS_STORAGE_PREFIX}${userId}:${courseSlug}`;
}

/** Removes every OTHER quiz-progress entry in this browser's storage — the old unscoped key format, and any DIFFERENT user's own scoped entries left behind on a shared device. Safe: pure "resume where I left off" convenience, the real attempt record already lives server-side (see /api/srs/attempt) — losing a stale local entry just means that other session's local restore starts fresh next time. */
function purgeForeignQuizProgress(currentKey: string): void {
  try {
    for (const existingKey of Object.keys(localStorage)) {
      if (existingKey.startsWith(QUIZ_PROGRESS_STORAGE_PREFIX) && existingKey !== currentKey) {
        localStorage.removeItem(existingKey);
      }
    }
  } catch {
    // Storage unavailable — nothing to clean up either way.
  }
}

export function InteractiveQuiz({
  qcms,
  qrocs,
  courseSlug,
  explicationMarkdown,
  isPreview = false,
  concoursTools = false,
}: {
  qcms: Qcm[];
  qrocs: Qroc[];
  courseSlug: string;
  /** Opt-in "Mode Concours" (module workspace only): confidence rating before each answer, a calibration report, and a concours-pace countdown — see ConcoursToolkit.tsx. Defaults to false: the showcase course pages are unchanged. */
  concoursTools?: boolean;
  /** The course's Explication content — enables the "Voir le concept" modal to show the matched chapter instead of just the QCM's own explanation. */
  explicationMarkdown?: string;
  /** Studio preview mode (an ephemeral, unpersisted course): keeps every visual/interactive behavior (click-to-answer, score, explanations) but skips the /api/srs/attempt network write, which would 404/fail since courseSlug isn't a real Supabase row. Defaults to false — zero behavior change for the real Pleurésie/Gastrite/Appendicite pages. */
  isPreview?: boolean;
}) {
  const ui = useQuizUi();
  const [qcmAnswers, setQcmAnswers] = useState<Record<number, QcmAnswerState>>({});
  const [revealedQrocs, setRevealedQrocs] = useState<Record<number, boolean>>({});
  const [gradedQrocs, setGradedQrocs] = useState<Record<number, boolean>>({});
  const [conceptModal, setConceptModal] = useState<ConceptModalState | null>(null);
  const [confidence, setConfidence] = useState<Record<number, Confidence>>({});
  const [timerMode, setTimerMode] = useState<TimerMode>("libre");
  const [timerStartedAt, setTimerStartedAt] = useState<number | null>(null);
  // The QCM tour covers the workspace's Mode Concours only, and never opens over a running countdown.
  useToolTour("tool-qcm", concoursTools && timerMode === "libre");
  const { toast } = useToast();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  // Guards the restore-on-mount effect against firing twice (React 18
  // StrictMode — enabled in next.config.mjs — intentionally double-invokes
  // effects in dev to surface missing-cleanup bugs; without this guard the
  // toast below would show twice on every load).
  const hasRestoredRef = useRef(false);
  const toldKeptRef = useRef(false);
  // Fingerprint of the progress last saved/restored — the auto-save effect
  // only writes (and syncs) when the content actually changed.
  const syncedFingerprintRef = useRef<string | null>(null);
  // Resolved once on mount — see quizProgressStorageKey's own comment for
  // why both the restore and auto-save effects below are gated on this
  // being non-null first (never touch storage before knowing WHOSE slot it
  // is). Also gates isPreview, since a Studio preview course has no real
  // signed-in reader guaranteed either way.
  const [userId, setUserId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    // Read from this device: without network, nothing would be saved here otherwise.
    createClient()
      .auth.getSession()
      .then(({ data }) => {
        if (!cancelled && data.session) setUserId(data.session.user.id);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Restore-on-mount: runs once per course, once userId resolves. Only sets
  // local UI state (never re-POSTs to /api/srs/attempt — those attempts
  // were already recorded server-side the first time they happened,
  // re-sending them would just be redundant network calls).
  useEffect(() => {
    if (hasRestoredRef.current || !userId) return;
    hasRestoredRef.current = true;

    const key = quizProgressStorageKey(userId, courseSlug);
    purgeForeignQuizProgress(key);

    let saved: PersistedQuizState | null = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw) saved = JSON.parse(raw) as PersistedQuizState;
    } catch {
      saved = null; // Corrupted or unavailable localStorage — start fresh, never crash the quiz over it.
    }

    let toasted = false;
    /** Applies a saved state to the UI; returns the state the auto-save effect will then see (so it doesn't re-save it as "new"). */
    const applySaved = (state: PersistedQuizState): PersistedQuizState => {
      // Mode Concours state is restored even before any answer exists — the
      // student may have rated certainty or started the clock, then remounted.
      if (concoursTools) {
        setConfidence(state.confidence ?? {});
        if (state.timer) {
          setTimerMode(state.timer.mode);
          setTimerStartedAt(state.timer.startedAt);
        }
      }
      const hasAnswers = Object.keys(state.qcmAnswers ?? {}).length > 0;
      setQcmAnswers(hasAnswers ? state.qcmAnswers : {});
      setRevealedQrocs(hasAnswers ? state.revealedQrocs ?? {} : {});
      setGradedQrocs(hasAnswers ? state.gradedQrocs ?? {} : {});
      if (hasAnswers) {
        if (!toasted) {
          toasted = true;
          toast({
            variant: "info",
            title: ui.restoredTitle,
            description: ui.restoredBody,
          });
        }
      }
      return {
        qcmAnswers: hasAnswers ? state.qcmAnswers : {},
        revealedQrocs: hasAnswers ? state.revealedQrocs ?? {} : {},
        gradedQrocs: hasAnswers ? state.gradedQrocs ?? {} : {},
        ...(concoursTools ? { confidence: state.confidence ?? {}, timer: state.timer ?? { mode: "libre" as TimerMode, startedAt: null } } : {}),
      };
    };

    if (saved) syncedFingerprintRef.current = quizStateFingerprint(applySaved(saved));
    if (isPreview) return;

    // Cross-device: after the local first paint, adopt another device's newer
    // progress — unless the student already interacted in the meantime.
    const localFingerprint = syncedFingerprintRef.current;
    const local = saved ? { value: saved, savedAt: saved.savedAt ?? 0 } : null;
    void reconcileValue<PersistedQuizState>(QUIZ_PROGRESS_SYNC_NS, quizProgressSyncKey(courseSlug), local).then((winner) => {
      if (!winner || winner === local || !winner.value || typeof winner.value !== "object") return;
      if (local && winner.savedAt <= local.savedAt) return;
      if (syncedFingerprintRef.current !== localFingerprint) return;
      const remote: PersistedQuizState = { ...winner.value, savedAt: winner.savedAt };
      try {
        localStorage.setItem(key, JSON.stringify(remote));
      } catch {
        // Storage blocked — the remote progress still shows for this visit.
      }
      syncedFingerprintRef.current = quizStateFingerprint(applySaved(remote));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseSlug, userId]);

  // Auto-save: fires after every interaction that changes answer state (the
  // effect runs post-commit, so it always sees the fresh value — never a
  // stale closure). A plain localStorage write triggers no state update, so
  // this can't cycle back into itself.
  useEffect(() => {
    if (!userId) return;
    const hasConcoursState = concoursTools && (Object.keys(confidence).length > 0 || timerMode !== "libre");
    if (Object.keys(qcmAnswers).length === 0 && Object.keys(revealedQrocs).length === 0 && !hasConcoursState) return;
    const state: PersistedQuizState = {
      qcmAnswers,
      revealedQrocs,
      gradedQrocs,
      ...(concoursTools ? { confidence, timer: { mode: timerMode, startedAt: timerStartedAt } } : {}),
    };
    // Unchanged content (e.g. right after a restore) keeps its original
    // `savedAt` — re-stamping it would make this device "win" sync for nothing.
    const fingerprint = quizStateFingerprint(state);
    if (fingerprint === syncedFingerprintRef.current) return;
    syncedFingerprintRef.current = fingerprint;
    state.savedAt = Date.now();
    try {
      localStorage.setItem(quizProgressStorageKey(userId, courseSlug), JSON.stringify(state));
    } catch {
      // Quota exceeded / private mode — losing the local save is not worth interrupting the quiz over.
    }
    if (!isPreview) putSyncDoc(QUIZ_PROGRESS_SYNC_NS, quizProgressSyncKey(courseSlug), { value: state, savedAt: state.savedAt });
  }, [courseSlug, userId, qcmAnswers, revealedQrocs, gradedQrocs, confidence, concoursTools, timerMode, timerStartedAt, isPreview]);

  function handleTimerModeChange(mode: TimerMode) {
    setTimerMode(mode);
    // Every switch to a timed mode starts a fresh countdown from now.
    setTimerStartedAt(mode === "libre" ? null : Date.now());
  }

  function handleViewConcept(qcm: Qcm) {
    const matchedSection = explicationMarkdown
      ? findBestMatchingSection(explicationMarkdown, `${qcm.question} ${qcm.explication.globale}`)
      : null;
    setConceptModal(
      matchedSection
        ? // This excerpt renders as plain Markdown: no diagram code or picture tag (lib/studio-visuals.ts).
          { title: matchedSection.headingText, content: stripStudioVisuals(matchedSection.content) }
        : // Markdown here: hard breaks keep the commentary's lines apart.
          { title: "Explication de cette question", content: qcm.explication.globale.replace(/\r?\n/g, "  \n") }
    );
  }

  /** The student sees their own result at once, whatever happens here. An answer that cannot leave is kept on this device and sent later (lib/quiz-answers.ts): said once per visit. */
  async function recordAttempt(qcmId: string, isCorrect: boolean) {
    if (isPreview) return; // Studio preview: local answer state already updated by the caller, nothing to persist.
    const outcome = await recordQuizAnswer({ courseSlug, qcmId, isCorrect });
    if (outcome === "waiting" && !toldKeptRef.current) {
      toldKeptRef.current = true;
      toast({ variant: "info", title: ui.keptTitle, description: ui.keptBody });
    }
    if (outcome === "refused") toast({ variant: "error", title: ui.trackingTitle, description: userId ? ui.trackingLost : ui.trackingBody });
  }

  function handleAnswer(qcm: Qcm, selected: string[]) {
    const isCorrect = isExactMatch(selected, qcm.reponsesCorrectes);
    setQcmAnswers((prev) => ({ ...prev, [qcm.id]: { selected, isCorrect } }));
    recordAttempt(`qcm-${qcm.id}`, isCorrect);
  }

  function recordQrocAttempt(id: number, isCorrect: boolean) {
    setGradedQrocs((prev) => ({ ...prev, [id]: isCorrect }));
    void recordAttempt(`qroc-${id}`, isCorrect);
  }

  const answeredCount = Object.keys(qcmAnswers).length;
  const correctCount = useMemo(() => Object.values(qcmAnswers).filter((a) => a.isCorrect).length, [qcmAnswers]);
  const allAnswered = qcms.length > 0 && answeredCount === qcms.length;
  const score20 = qcms.length > 0 ? Math.round((correctCount / qcms.length) * 20 * 10) / 10 : 0;
  const wrongQcms = useMemo(
    () => qcms.filter((qcm) => qcmAnswers[qcm.id] && !qcmAnswers[qcm.id].isCorrect),
    [qcms, qcmAnswers]
  );

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2 border-b-2 border-sky-200 dark:border-sky-900/40 pb-2">
          <div className="flex items-center gap-2">
            <ListChecks className="w-5 h-5 text-sky-600 dark:text-sky-400" />
            <h2 className="text-lg font-black uppercase tracking-wide text-sky-700 dark:text-sky-400">{ui.mcqTitle(qcms.length)}</h2>
          </div>
          {answeredCount > 0 && !allAnswered && (
            <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">
              {ui.progress(answeredCount, qcms.length, correctCount)}
            </span>
          )}
        </div>

        {concoursTools && (
          <ConcoursModeBar
            mode={timerMode}
            onModeChange={handleTimerModeChange}
            startedAt={timerStartedAt}
            questionCount={qcms.length}
            answeredCount={answeredCount}
            finished={allAnswered}
          />
        )}

        {allAnswered && <EndScreen score20={score20} correctCount={correctCount} total={qcms.length} />}
        {allAnswered && concoursTools && (
          <CalibrationReport
            items={qcms.map((qcm, index) => ({
              questionNumber: index + 1,
              confidence: confidence[qcm.id],
              isCorrect: qcmAnswers[qcm.id]?.isCorrect ?? false,
            }))}
          />
        )}
        {allAnswered && <WeakPointsPanel wrongQcms={wrongQcms} onViewConcept={handleViewConcept} />}

        <div className="space-y-4">
          {qcms.map((qcm) =>
            concoursTools ? (
              <div key={qcm.id} className="space-y-1.5">
                <ConfidencePicker
                  value={confidence[qcm.id]}
                  locked={Boolean(qcmAnswers[qcm.id])}
                  onChange={(value) => setConfidence((prev) => ({ ...prev, [qcm.id]: value }))}
                />
                <QcmCard qcm={qcm} answer={qcmAnswers[qcm.id]} onAnswer={(selected) => handleAnswer(qcm, selected)} />
              </div>
            ) : (
              <QcmCard key={qcm.id} qcm={qcm} answer={qcmAnswers[qcm.id]} onAnswer={(selected) => handleAnswer(qcm, selected)} />
            )
          )}
        </div>
      </section>

      {qrocs.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center gap-2 border-b-2 border-orange-200 dark:border-orange-900/40 pb-2">
            <PenLine className="w-5 h-5 text-orange-600 dark:text-orange-400" />
            <h2 className="text-lg font-black uppercase tracking-wide text-orange-700 dark:text-orange-400">{ui.qrocTitle(qrocs.length)}</h2>
          </div>
          <div className="space-y-4">
            {qrocs.map((qroc) => (
              <QrocCard
                key={qroc.id}
                qroc={qroc}
                revealed={!!revealedQrocs[qroc.id]}
                onReveal={() => setRevealedQrocs((prev) => ({ ...prev, [qroc.id]: true }))}
                graded={gradedQrocs[qroc.id] ?? null}
                onGrade={(isCorrect) => recordQrocAttempt(qroc.id, isCorrect)}
              />
            ))}
          </div>
        </section>
      )}

      <ConceptModal state={conceptModal} onClose={() => setConceptModal(null)} isDark={isDark} />
    </div>
  );
}
