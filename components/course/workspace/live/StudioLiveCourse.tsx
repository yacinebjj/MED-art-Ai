"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Check, Mic, Palette, Play, Presentation, RefreshCw, ScrollText } from "lucide-react";
import { ReportErrorButton } from "@/components/support/ReportErrorButton";
import { TableauSession, type TableauSessionText } from "@/components/tableau/session";
import { loadTableauOverlay } from "@/components/tableau/useTableauLauncher";
import { tTableau } from "@/lib/translations/tableau";
import type { TableauLanguage } from "@/lib/ai/tableau/types";
import { chooseGenerationLanguage } from "@/lib/generation-language-gate";
import { awaitLive, calledLive, endLiveCall, readLive, useLiveCourse } from "@/lib/live-courses";

/**
 * Cours au Tableau Live — the Studio tile that replaced « Exemples &
 * Analogies »: the student's whole course, explained word by word on the
 * Mode Tableau board, chapter after chapter (app/api/studio/live/route.ts).
 * One Studio generation per course and language; saved chapters replay for
 * free. While a chapter is taught, the next one is already being written,
 * and it follows on its own when the board reaches the end.
 */

const TableauOverlay = dynamic(() => import("@/components/tableau/TableauOverlay"), {
  ssr: false,
  loading: () => <div aria-hidden="true" className="fixed inset-0 z-[9998] bg-[#F8FAFC] dark:bg-[#060910]" />,
});

/** The board says the chapter is over, then the next one starts. */
const NEXT_CHAPTER_DELAY_MS = 1800;

const TEXT = {
  fr: {
    kicker: "Ton professeur au tableau",
    title: "Cours au Tableau Live",
    lead: "Ton cours entier, expliqué mot à mot par un professeur qui parle et dessine : chaque phrase, chaque notion, de la première ligne à la dernière. Les chapitres s'enchaînent tout seuls.",
    features: ["Tout le cours, sans rien sauter", "Dessins et schémas en couleurs", "Pause et question au micro"],
    language: "Langue du cours",
    loading: "Préparation du cours…",
    error: "Impossible de vérifier ce cours pour l'instant : tu peux quand même le lancer.",
    unavailable: "Le Cours au Tableau Live arrive très bientôt sur ton compte.",
    empty: "Ce cours ne contient pas encore de texte à expliquer.",
    fresh: (n: number) => `${n} chapitre${n > 1 ? "s" : ""}, expliqué${n > 1 ? "s" : ""} mot à mot. Une génération Studio, puis tu le revois gratuitement, à l'infini.`,
    savedAll: (n: number) => `Enregistré : ${n} chapitre${n > 1 ? "s" : ""}. Revois-le gratuitement, autant de fois que tu veux.`,
    savedSome: (s: number, n: number) => `${s} chapitre${s > 1 ? "s" : ""} sur ${n} enregistré${s > 1 ? "s" : ""}. Revoir est gratuit : la suite s'écrit pendant que tu regardes.`,
    launch: "Lancer le cours",
    replay: "Revoir le cours",
    regenerate: "Régénérer",
    confirm: "Confirmer : nouvelle version (1 génération)",
    cancel: "Annuler",
  },
  en: {
    kicker: "Your teacher at the board",
    title: "Live Board Course",
    lead: "Your whole course, explained word by word by a teacher who talks and draws: every sentence, every notion, from the first line to the last. Chapters follow one another on their own.",
    features: ["The whole course, nothing skipped", "Colour drawings and diagrams", "Pause and ask at the mic"],
    language: "Course language",
    loading: "Preparing the course…",
    error: "This course can't be checked right now: you can still start it.",
    unavailable: "Live Board Course is coming to your account very soon.",
    empty: "This course has no text to explain yet.",
    fresh: (n: number) => `${n} chapter${n > 1 ? "s" : ""}, explained word by word. One Studio generation, then replay it free, forever.`,
    savedAll: (n: number) => `Saved: ${n} chapter${n > 1 ? "s" : ""}. Replay it free, as often as you like.`,
    savedSome: (s: number, n: number) => `${s} of ${n} chapters saved. Replaying is free: the rest is written while you watch.`,
    launch: "Start the course",
    replay: "Replay the course",
    regenerate: "Regenerate",
    confirm: "Confirm: new version (1 generation)",
    cancel: "Cancel",
  },
};

const FEATURE_ICONS = [ScrollText, Palette, Mic] as const;

function sessionText(lang: TableauLanguage): TableauSessionText {
  return { connectionLost: tTableau("connectionLost", lang), lessonFailed: tTableau("lessonFailed", lang) };
}

/** One playing of the course: the chapter on the board, and the next one written ahead. */
class LiveCourseRun {
  private readonly sessions: (TableauSession | undefined)[] = [];
  index = 0;
  private total: number | null = null;
  private closed = false;

  constructor(
    private readonly courseId: number,
    readonly lang: TableauLanguage,
    private readonly regenerate: boolean
  ) {}

  begin(): TableauSession {
    return this.load(0);
  }

  /** The chapter after the one that just ended, or null at the end of the course. */
  advance(): TableauSession | null {
    if (this.closed || this.total === null || this.index + 1 >= this.total) return null;
    this.index += 1;
    const session = this.sessions[this.index] ?? this.load(this.index);
    this.prefetch();
    return session;
  }

  /** The chapter on the board could not be prepared: ask again (a first chapter that failed was given back). */
  retry(): TableauSession {
    this.sessions[this.index]?.abort();
    return this.load(this.index);
  }

  /** True: a chapter was still on its way. The server finishes it and saves it. */
  close(): boolean {
    this.closed = true;
    const writing = this.sessions.some((session) => session !== undefined && !session.finished);
    for (const session of this.sessions) session?.abort();
    return writing;
  }

  private load(index: number): TableauSession {
    const session = TableauSession.startCourse(
      { courseId: this.courseId, language: this.lang, chapter: index, regenerate: index === 0 && this.regenerate },
      sessionText(this.lang)
    );
    this.sessions[index] = session;
    session.onSettled((settled) => {
      if (typeof settled.meta?.chapters === "number") this.total = settled.meta.chapters;
      this.prefetch();
    });
    return session;
  }

  /** One chapter ahead: the next one is written while this one is taught. */
  private prefetch(): void {
    const current = this.sessions[this.index];
    const next = this.index + 1;
    if (this.closed || !current || !current.finished || current.aborted || current.beats.length === 0) return;
    if (this.total === null || next >= this.total || this.sessions[next]) return;
    this.load(next);
  }
}

export function StudioLiveCourse({ courseId, courseTitle, uiLanguage }: { courseId: number; courseTitle: string; uiLanguage: string }) {
  const ui = TEXT[uiLanguage === "en" ? "en" : "fr"];
  const [lang, setLang] = useState<TableauLanguage>(() => calledLive(courseId) ?? (uiLanguage === "en" ? "en" : "fr"));
  const live = useLiveCourse(courseId);
  const status = live.status ?? (live.failed ? "error" : null);
  const [refresh, setRefresh] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [session, setSession] = useState<TableauSession | null>(null);
  const runRef = useRef<LiveCourseRun | null>(null);
  const labelId = useId();

  useEffect(() => {
    const ref = runRef;
    return () => void ref.current?.close();
  }, []);

  const launch = useCallback(
    (regenerate: boolean, language: TableauLanguage) => {
      runRef.current?.close();
      setLang(language);
      const run = new LiveCourseRun(courseId, language, regenerate);
      runRef.current = run;
      setConfirming(false);
      setSession(run.begin());
    },
    [courseId]
  );

  useEffect(() => {
    let cancelled = false;
    if (calledLive(courseId)) void loadTableauOverlay().catch(() => undefined);
    void readLive(courseId).then((read) => {
      if (cancelled) return;
      // Chosen in the list of results: played again at once — a course that is saved, never a new one.
      const chosen = calledLive(courseId);
      endLiveCall();
      if (chosen && read && read.saved[chosen] > 0) launch(false, chosen);
    });
    return () => {
      cancelled = true;
    };
  }, [courseId, launch, refresh]);

  // "Which language?" before a real generation (lib/generation-language-gate.ts) — a
  // first launch with nothing saved, or a regeneration. Replaying saved chapters is free and never asks.
  const launchGenerating = useCallback(
    async (regenerate: boolean) => {
      const chosen = await chooseGenerationLanguage(ui.title);
      if (chosen) launch(regenerate, chosen);
    },
    [launch, ui.title]
  );

  const close = useCallback(() => {
    const run = runRef.current;
    runRef.current = null;
    if (run?.close()) awaitLive(courseId, run.lang);
    setSession(null);
    setRefresh((k) => k + 1);
  }, [courseId]);

  const retry = useCallback(() => {
    const run = runRef.current;
    if (run) setSession(run.retry());
  }, []);

  const ended = useCallback(() => {
    const run = runRef.current;
    if (!run) return;
    const from = run.index;
    window.setTimeout(() => {
      if (runRef.current !== run || run.index !== from) return;
      const next = run.advance();
      if (next) setSession(next);
    }, NEXT_CHAPTER_DELAY_MS);
  }, []);

  const prefetchBoard = useCallback(() => {
    loadTableauOverlay().catch(() => undefined);
  }, []);

  const known = status !== null && status !== "error" ? status : null;
  const chapters = known?.chapters ?? 0;
  const saved = known ? Math.min(known.saved[lang], chapters) : 0;
  const blocked = known !== null && (!known.available || chapters === 0);
  const line =
    status === null
      ? ui.loading
      : status === "error"
        ? ui.error
        : !status.available
          ? ui.unavailable
          : chapters === 0
            ? ui.empty
            : saved >= chapters
              ? ui.savedAll(chapters)
              : saved > 0
                ? ui.savedSome(saved, chapters)
                : ui.fresh(chapters);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col px-4 py-6 sm:px-6 sm:py-10">
      <div className="relative overflow-hidden rounded-3xl border border-black/[0.06] bg-white/80 p-6 shadow-soft dark:border-white/[0.08] dark:bg-white/[0.04] sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-sky-500/10 blur-3xl" />
        <div className="relative flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-500/10 text-sky-600 ring-1 ring-sky-500/20 dark:text-sky-300">
            <Presentation className="h-6 w-6" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-600 dark:text-sky-300">{ui.kicker}</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{ui.title}</h2>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{courseTitle}</p>
          </div>
        </div>
        <p className="relative mt-4 text-sm leading-relaxed text-muted-foreground">{ui.lead}</p>

        <ul className="relative mt-5 grid gap-2 sm:grid-cols-3">
          {ui.features.map((label, i) => {
            const Icon = FEATURE_ICONS[i];
            return (
              <li
                key={label}
                className="flex items-center gap-2 rounded-xl border border-black/[0.05] bg-black/[0.02] px-3 py-2 text-xs font-medium text-foreground/80 dark:border-white/[0.06] dark:bg-white/[0.03]"
              >
                <Icon className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-300" aria-hidden="true" />
                {label}
              </li>
            );
          })}
        </ul>

        <div className="relative mt-6">
          <p id={labelId} className="text-xs font-medium text-muted-foreground">
            {ui.language}
          </p>
          <div
            role="radiogroup"
            aria-labelledby={labelId}
            className="mt-2 inline-flex rounded-xl border border-black/[0.08] bg-black/[0.03] p-1 dark:border-white/[0.08] dark:bg-white/[0.04]"
          >
            {(["fr", "en"] as const).map((code) => (
              <button
                key={code}
                type="button"
                role="radio"
                aria-checked={lang === code}
                onClick={() => {
                  setLang(code);
                  setConfirming(false);
                }}
                className={`rounded-lg px-4 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 ${
                  lang === code ? "bg-white text-foreground shadow-sm dark:bg-white/[0.12]" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {code === "fr" ? "Français" : "English"}
              </button>
            ))}
          </div>
        </div>

        <p className="relative mt-5 flex items-start gap-2 text-sm text-muted-foreground" aria-live="polite">
          {saved > 0 && <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
          <span>{line}</span>
        </p>

        <div className="relative mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => (saved > 0 ? launch(false, lang) : void launchGenerating(false))}
            onPointerEnter={prefetchBoard}
            onFocus={prefetchBoard}
            disabled={status === null || blocked}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            {saved > 0 ? ui.replay : ui.launch}
          </button>
          {saved > 0 && !confirming && (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={blocked}
              className="inline-flex items-center gap-2 rounded-xl border border-black/[0.08] bg-white/70 px-4 py-2.5 text-sm font-medium text-foreground transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.04] dark:hover:bg-white/[0.08]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              {ui.regenerate}
            </button>
          )}
          {saved > 0 && confirming && (
            <span className="inline-flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void launchGenerating(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm font-medium text-amber-800 transition hover:bg-amber-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 dark:text-amber-200"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                {ui.confirm}
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
                {ui.cancel}
              </button>
            </span>
          )}
        </div>
        {saved > 0 && <ReportErrorButton place={`${ui.title} — ${courseTitle}`} className="-ml-1.5 mt-4" />}
      </div>
      {session && <TableauOverlay key={session.key} session={session} onClose={close} onRetry={retry} onEnded={ended} />}
    </div>
  );
}
