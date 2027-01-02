"use client";

import { createContext, useContext } from "react";
import { Flag } from "lucide-react";
import type { SupportAbout } from "@/lib/support";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/providers/LanguageProvider";
import { useCockpitUi } from "@/store/useCockpitUi";

const LABEL = { fr: "Signaler une erreur", en: "Report an error" };

/** The lesson on screen, for the buttons inside it: « QCM — Insuffisance cardiaque ». */
export const LessonOnScreen = createContext<string | undefined>(undefined);

/** Opens « Support & Avis » (components/support/SupportDialog.tsx) on a medical error: on which lesson, and the words it points at. */
export function reportMedicalError(place?: string, about?: SupportAbout): void {
  useCockpitUi.getState().openSupport({ view: "issue", category: "medical", place, about });
}

/** A question as a report shows it: its choices, those given as right ticked, then what the correction says. */
export function reportedQuestion(question: string, choices: { label: string; text: string; right: boolean }[], correction: (string | undefined)[]): SupportAbout {
  const lines = choices.map(({ label, text, right }) => `${label}. ${text}${right ? " ✓" : ""}`);
  return { kind: "question", text: [[question, ...lines].join("\n"), correction.filter(Boolean).join("\n")].filter(Boolean).join("\n\n") };
}

interface ReportErrorButtonProps {
  /** The lesson's name; by default, the one on screen. */
  place?: string;
  /** What it points at, read when the button is pressed; without it, the whole lesson. */
  about?: () => SupportAbout;
  className?: string;
}

/**
 * « Signaler une erreur », next to what the AI wrote: a lesson, a question, an
 * answer. Quiet, and never part of the lesson itself: left out of the exports
 * (data-ui) and of the text the highlights are found in (data-reading-skip).
 */
export function ReportErrorButton({ place, about, className }: ReportErrorButtonProps) {
  const { language } = useLanguage();
  const lesson = useContext(LessonOnScreen);
  return (
    <button
      type="button"
      data-ui
      data-reading-skip
      onClick={() => reportMedicalError(place ?? lesson, about?.())}
      className={cn(
        "touch-target press-feedback relative inline-flex min-h-8 shrink-0 select-none items-center gap-1.5 rounded-lg px-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      <Flag className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {LABEL[language]}
    </button>
  );
}
