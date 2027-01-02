"use client";

import { useId, useRef } from "react";
import { Languages } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/Dialog";
import { useLanguage } from "@/providers/LanguageProvider";
import { useLanguageStore, type ContentLanguage } from "@/store/useLanguageStore";
import { answerGenerationLanguage, type GenerationLanguageRequest } from "@/lib/generation-language-gate";
import { cn } from "@/lib/utils";

/**
 * The "which language?" dialog itself — loaded on demand by
 * GenerationLanguageHost (see lib/generation-language-gate.ts for the flow).
 * One tap on a language answers it and the generation starts at once.
 * Flags are inline SVG, not emoji: Windows renders flag emoji as bare letters.
 */

const COPY = {
  fr: {
    title: "Dans quelle langue générer ?",
    fallbackSubject: "Contenu généré par l'IA",
    lead: "Tout le contenu suivra ce choix : titres, explications, questions et corrections.",
    last: "Dernier choix",
    footer: "Ton choix devient la langue par défaut de tes prochaines générations.",
  },
  en: {
    title: "Which language should we generate in?",
    fallbackSubject: "AI-generated content",
    lead: "Everything follows this choice: headings, explanations, questions and answers.",
    last: "Last choice",
    footer: "Your choice becomes the default for your next generations.",
  },
} as const;

const CHOICES: ReadonlyArray<{ id: ContentLanguage; name: string; hint: { fr: string; en: string } }> = [
  { id: "fr", name: "Français", hint: { fr: "Contenu en français", en: "Content in French" } },
  { id: "en", name: "English", hint: { fr: "Contenu en anglais", en: "Content in English" } },
];

function FrenchFlag() {
  return (
    <svg viewBox="0 0 3 2" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden>
      <rect width="1" height="2" fill="#002395" />
      <rect x="1" width="1" height="2" fill="#ffffff" />
      <rect x="2" width="1" height="2" fill="#ED2939" />
    </svg>
  );
}

function BritishFlag() {
  const uid = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 60 30" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden>
      <clipPath id={`${uid}s`}>
        <path d="M0,0 v30 h60 v-30 z" />
      </clipPath>
      <clipPath id={`${uid}t`}>
        <path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
      </clipPath>
      <g clipPath={`url(#${uid}s)`}>
        <path d="M0,0 v30 h60 v-30 z" fill="#012169" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#ffffff" strokeWidth="6" />
        <path d="M0,0 L60,30 M60,0 L0,30" clipPath={`url(#${uid}t)`} stroke="#C8102E" strokeWidth="4" />
        <path d="M30,0 v30 M0,15 h60" stroke="#ffffff" strokeWidth="10" />
        <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6" />
      </g>
    </svg>
  );
}

export function GenerationLanguageDialog({ request }: { request: GenerationLanguageRequest | null }) {
  const { language: uiLanguage, setLanguage: setUiLanguage } = useLanguage();
  const lastChoice = useLanguageStore((state) => state.language);
  const copy = COPY[uiLanguage === "en" ? "en" : "fr"];
  // Kept through the closing animation, when `request` is already null.
  const shown = useRef<GenerationLanguageRequest | null>(request);
  if (request) shown.current = request;
  const buttonRefs = useRef<Partial<Record<ContentLanguage, HTMLButtonElement | null>>>({});
  const subject = shown.current?.subject ?? copy.fallbackSubject;

  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open && request) answerGenerationLanguage(request.id, null);
      }}
    >
      <DialogContent
        className="max-w-md p-5 sm:p-6"
        onOpenAutoFocus={(event) => {
          // The last language used takes the focus: Enter confirms it instantly.
          event.preventDefault();
          buttonRefs.current[lastChoice]?.focus();
        }}
      >
        <div className="flex items-start gap-3 pr-8">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary-500/10 text-primary-600 dark:text-primary-300">
            <Languages className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <DialogTitle className="font-heading text-lg font-bold leading-tight text-foreground">{copy.title}</DialogTitle>
            <DialogDescription className="mt-1 truncate text-sm font-medium text-primary-700 dark:text-primary-300">{subject}</DialogDescription>
          </div>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{copy.lead}</p>
        {shown.current?.note && (
          <p className="mt-3 rounded-xl border border-amber-400/50 bg-amber-500/10 px-3 py-2 text-sm leading-relaxed text-foreground">{shown.current.note}</p>
        )}

        <div className="mt-4 grid grid-cols-2 gap-3">
          {CHOICES.map((choice) => {
            const isLast = choice.id === lastChoice;
            return (
              <button
                key={choice.id}
                ref={(node) => {
                  buttonRefs.current[choice.id] = node;
                }}
                type="button"
                lang={choice.id}
                onClick={() => {
                  const id = shown.current?.id;
                  if (id === undefined) return;
                  // The interface follows: an English result is shown with English labels, never French ones around it.
                  setUiLanguage(choice.id);
                  answerGenerationLanguage(id, choice.id);
                }}
                className={cn(
                  "group relative flex min-h-[9.5rem] flex-col items-center justify-center gap-2.5 rounded-2xl border-2 bg-card px-3 py-4 text-center",
                  "transition-[transform,border-color,background-color] duration-150 ease-out active:scale-[0.97]",
                  "outline-none focus-visible:ring-4 focus-visible:ring-primary-500/30",
                  isLast
                    ? "border-primary-500/70 bg-primary-500/[0.06] dark:border-primary-400/70"
                    : "border-border hover:border-primary-400/70 hover:bg-primary-500/[0.04]"
                )}
              >
                {isLast && (
                  <span className="absolute right-2 top-2 rounded-full bg-primary-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary-700 dark:text-primary-300">
                    {copy.last}
                  </span>
                )}
                <span className="block h-9 w-[3.375rem] overflow-hidden rounded-md shadow-sm ring-1 ring-black/10 transition-transform duration-150 group-hover:scale-105 dark:ring-white/15">
                  {choice.id === "fr" ? <FrenchFlag /> : <BritishFlag />}
                </span>
                <span className="font-heading text-base font-bold text-foreground">{choice.name}</span>
                <span className="text-xs leading-snug text-muted-foreground">{choice.hint[uiLanguage === "en" ? "en" : "fr"]}</span>
              </button>
            );
          })}
        </div>

        <p className="mt-4 text-center text-[11px] leading-snug text-muted-foreground">{copy.footer}</p>
      </DialogContent>
    </Dialog>
  );
}
