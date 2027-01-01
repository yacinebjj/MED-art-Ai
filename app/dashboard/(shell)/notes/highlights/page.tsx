"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink, Highlighter, NotebookPen, Search, Trash2 } from "lucide-react";
import { CyberHeader, CyberPanel, CyberStage } from "@/components/cyber/primitives";
import { ErrorState } from "@/components/ui/ErrorState";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";
import { useRetryWhenOnline } from "@/hooks/useRetryWhenOnline";
import { useStableCallback } from "@/hooks/useStableCallback";
import { HIGHLIGHT_COLOR_IDS, type HighlightColorId } from "@/lib/reading/highlight";
import { highlightPlace } from "@/lib/reading/highlight-place";
import { addHighlight, removeHighlights } from "@/lib/reading/highlight-store";
import { myHighlights } from "@/lib/reading/my-highlights";
import { askForPassage } from "@/lib/reading/passage-asked";
import { writeWorkspaceState } from "@/lib/reading/workspace-state";
import { useTabMemory } from "@/lib/tab-memory";
import { tCockpit } from "@/lib/translations/cockpit";
import { translateCurriculumName } from "@/lib/translations/curriculumNames";
import { tNotes } from "@/lib/translations/notes";
import { getSectionLabel, isStudioSection } from "@/lib/translations/studio";
import { cn } from "@/lib/utils";
import { LAB_TOOLS } from "@/lib/workspace-lab";
import { useLanguage, type Language } from "@/providers/LanguageProvider";
import type { MyHighlight, MyHighlights } from "@/types/my-highlights";

/** Passages drawn at once; the next ones on request. */
const SHOWN_AT_ONCE = 60;
/** A passage longer than this is folded. */
const LONG_PASSAGE_CHARS = 420;
const ALL_MODULES = "all";

const DOTS: Record<HighlightColorId, string> = { yellow: "bg-yellow-200", green: "bg-green-200", red: "bg-red-200", blue: "bg-blue-200" };
const EDGES: Record<HighlightColorId, string> = { yellow: "border-yellow-300", green: "border-green-300", red: "border-red-300", blue: "border-blue-300" };
const COLOR_NAMES = { yellow: "highlightsYellow", green: "highlightsGreen", red: "highlightsRed", blue: "highlightsBlue" } as const;

const MODULE_PARTS = { chat: "highlightsChat", synthesis: "highlightsSynthesis", exam: "highlightsExam" } as const;

const CONTROL =
  "inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-bold text-slate-300 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60";

interface Lesson {
  title: string;
  /** « Explication Ultra-Détaillée · Cardiologie ». */
  detail: string;
  moduleId: number | null;
  /** Where its passages open; null when the course is in no module. */
  href: string | null;
  /** What the module's workspace opens, in front of the student. */
  workspace: { courseId: number; section: string | null; lab: string | null; tab: string } | null;
}

/** What a reading surface is called, and how to go back to it. */
function lessonOf(surface: string, book: MyHighlights, language: Language): Lesson {
  const place = highlightPlace(surface);
  const course = place && "courseId" in place ? book.courses.find(({ id }) => id === place.courseId) : undefined;
  const moduleId = place && "moduleId" in place ? place.moduleId : (course?.moduleId ?? null);
  const moduleTitle = translateCurriculumName(book.modules.find(({ id }) => id === moduleId)?.title ?? "", language);
  const part = place?.kind === "course" ? place.part : null;
  const section = isStudioSection(part) ? part : null;
  const tool = LAB_TOOLS.find(({ id }) => part === `lab-${id}`)?.id ?? null;
  let name = "";
  if (section) name = getSectionLabel(section, language);
  else if (tool) name = tCockpit(`lab_${tool}`, language);
  else if (place && place.kind !== "course") name = tNotes(MODULE_PARTS[place.kind], language);
  const title = course?.title || moduleTitle || name;
  let href: string | null = null;
  if (moduleId !== null && course) href = `/dashboard/module/${moduleId}?course=${course.id}`;
  else if (moduleId !== null && place?.kind === "synthesis") href = `/dashboard/workspace/module/${moduleId}`;
  else if (moduleId !== null) href = `/dashboard/module/${moduleId}${place?.kind === "exam" ? "/exam" : ""}`;
  return {
    title,
    detail: [name, moduleTitle].filter((line) => line && line !== title).join(" · "),
    moduleId,
    href,
    workspace: course ? { courseId: course.id, section, lab: tool, tab: place?.kind === "chat" ? "chat" : "studio" } : null,
  };
}

/** Without accents nor capitals: « ischemie » finds « Ischémie ». */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** « Mes surlignages »: every passage highlighted in a lesson, whatever the lesson, by colour and by module. */
export default function MyHighlightsPage() {
  const { language } = useLanguage();
  const { toast } = useToast();
  const { account, signedOut, value: book } = useTabMemory(myHighlights);
  const [unreachable, setUnreachable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [color, setColor] = useState<HighlightColorId | null>(null);
  const [moduleId, setModuleId] = useState(ALL_MODULES);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(SHOWN_AT_ONCE);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());

  const reload = useStableCallback(() => {
    setUnreachable(false);
    setAttempt((n) => n + 1);
  });
  useRetryWhenOnline(unreachable, reload);
  useEffect(() => {
    if (account === null && !signedOut) return;
    let left = false;
    void (account === null ? Promise.resolve(false) : myHighlights.refresh(account)).then((answered) => {
      if (!left) setUnreachable(!answered);
    });
    return () => {
      left = true;
    };
  }, [account, signedOut, attempt]);

  // Each lesson with its passages in reading order; the lesson highlighted last comes first.
  const lessons = useMemo(() => {
    if (!book) return [];
    const bySurface = new Map<string, MyHighlight[]>();
    for (const highlight of book.highlights) {
      const same = bySurface.get(highlight.surface);
      if (same) same.push(highlight);
      else bySurface.set(highlight.surface, [highlight]);
    }
    return Array.from(bySurface, ([surface, highlights]) => ({ surface, ...lessonOf(surface, book, language), highlights: highlights.sort((a, b) => a.start - b.start || a.createdAt - b.createdAt) }));
  }, [book, language]);

  const modules = useMemo(() => {
    const used = new Set(lessons.map((lesson) => lesson.moduleId));
    return (book?.modules ?? [])
      .filter(({ id }) => used.has(id))
      .map(({ id, title }) => ({ value: String(id), label: translateCurriculumName(title, language) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [book, lessons, language]);

  const found = useMemo(() => {
    const words = plain(query.trim());
    return lessons
      .filter((lesson) => moduleId === ALL_MODULES || String(lesson.moduleId) === moduleId)
      .map((lesson) => {
        const wholeLesson = words !== "" && plain(lesson.title).includes(words);
        return { ...lesson, highlights: lesson.highlights.filter((highlight) => (!color || highlight.color === color) && (wholeLesson || plain(highlight.text).includes(words))) };
      })
      .filter((lesson) => lesson.highlights.length > 0);
  }, [lessons, color, moduleId, query]);
  const total = found.reduce((sum, lesson) => sum + lesson.highlights.length, 0);

  function filterBy(change: () => void) {
    change();
    setShown(SHOWN_AT_ONCE);
  }

  const putBack = (highlight: MyHighlight) =>
    myHighlights.update(account, (current) => ({ ...current, highlights: [...current.highlights, highlight].sort((a, b) => b.createdAt - a.createdAt) }));

  function takeOff(highlight: MyHighlight) {
    if (!account) return;
    myHighlights.update(account, (current) => ({ ...current, highlights: current.highlights.filter((other) => other !== highlight) }));
    const { surface, olderId, ...saved } = highlight;
    if (olderId) {
      const sent = myHighlights.hold();
      void fetch(`/api/highlights?id=${encodeURIComponent(olderId)}`, { method: "DELETE" })
        .then((res) => res.ok || res.status === 404)
        .catch(() => false)
        .then((gone) => {
          sent();
          if (gone) return toast({ variant: "info", title: tNotes("highlightsRemoved", language) });
          putBack(highlight);
          toast({ variant: "error", title: tNotes("highlightsNotRemoved", language) });
        });
      return;
    }
    removeHighlights(account, surface, [highlight.id]);
    toast({
      variant: "info",
      title: tNotes("highlightsRemoved", language),
      action: {
        label: tNotes("undo", language),
        onClick: () => {
          addHighlight(account, surface, saved);
          putBack(highlight);
        },
      },
    });
  }

  function open(highlight: MyHighlight, lesson: Lesson) {
    if (account && lesson.workspace && lesson.moduleId !== null) writeWorkspaceState(account, lesson.moduleId, lesson.workspace);
    askForPassage(highlight.surface, highlight);
  }

  let room = shown;
  return (
    <CyberStage accent="violet" className="mx-auto max-w-4xl space-y-4">
      <CyberHeader
        icon={Highlighter}
        kicker={tNotes("pageTitle", language)}
        title={tNotes("highlightsTitle", language)}
        subtitle={tNotes("highlightsSubtitle", language)}
        actions={
          <Link href="/dashboard/notes" className={CONTROL}>
            <NotebookPen className="h-3.5 w-3.5" />
            {tNotes("pageTitle", language)}
          </Link>
        }
      />

      {!book ? (
        unreachable ? (
          <ErrorState message={tNotes("highlightsLoadFailed", language)} onRetry={reload} />
        ) : (
          <div role="status" className="space-y-4">
            <span className="sr-only">{tNotes("loading", language)}</span>
            {["h-28", "h-52", "h-40"].map((height) => (
              <div key={height} className={cn("animate-pulse rounded-3xl border border-white/[0.06] bg-white/[0.03]", height)} />
            ))}
          </div>
        )
      ) : book.highlights.length === 0 ? (
        <CyberPanel className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <Highlighter className="h-8 w-8 text-violet-300" />
          <p className="text-base font-black text-white">{tNotes("highlightsEmptyTitle", language)}</p>
          <p className="max-w-md text-sm text-slate-400">{tNotes("highlightsEmptyBody", language)}</p>
        </CyberPanel>
      ) : (
        <>
          <CyberPanel className="space-y-3 p-4">
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => filterBy(() => setQuery(event.target.value))}
                  placeholder={tNotes("highlightsSearch", language)}
                  aria-label={tNotes("highlightsSearch", language)}
                  className="h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-10 pr-3 text-base text-white placeholder:text-slate-500 focus:border-cyan-400/50 focus:outline-none sm:text-sm"
                />
              </div>
              {modules.length > 1 && (
                <div className="sm:w-60">
                  <Select
                    aria-label={tNotes("highlightsAllModules", language)}
                    options={[{ value: ALL_MODULES, label: tNotes("highlightsAllModules", language) }, ...modules]}
                    value={moduleId}
                    onValueChange={(next) => filterBy(() => setModuleId(next))}
                  />
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {[null, ...HIGHLIGHT_COLOR_IDS].map((id) => (
                <button
                  key={id ?? "all"}
                  type="button"
                  aria-pressed={color === id}
                  onClick={() => filterBy(() => setColor(id))}
                  className={cn(CONTROL, color === id && "border-cyan-400/60 bg-cyan-400/15 text-white")}
                >
                  {id && <span aria-hidden className={cn("h-3 w-3 rounded-full ring-1 ring-black/20", DOTS[id])} />}
                  {tNotes(id ? COLOR_NAMES[id] : "highlightsAll", language)}
                </button>
              ))}
            </div>
          </CyberPanel>

          <p role="status" className="px-1 text-xs font-bold text-slate-400">
            {total === 0 ? tNotes("highlightsNoMatch", language) : tNotes(total === 1 ? "highlightsOne" : "highlightsCount", language).replace("{n}", total.toLocaleString(language))}
            {!book.complete && ` ${tNotes("highlightsPartial", language).replace("{n}", book.highlights.length.toLocaleString(language))}`}
          </p>

          {found.map((lesson) => {
            const visible = lesson.highlights.slice(0, Math.max(0, room));
            room -= visible.length;
            if (visible.length === 0) return null;
            return (
              <CyberPanel key={lesson.surface} className="p-4 sm:p-5">
                <h2 dir="auto" className="text-sm font-black text-white">{lesson.title}</h2>
                {lesson.detail && <p className="mt-0.5 text-xs text-slate-400">{lesson.detail}</p>}
                <ul className="mt-3 space-y-3">
                  {visible.map((highlight) => {
                    const long = highlight.text.length > LONG_PASSAGE_CHARS;
                    const folded = long && !unfolded.has(highlight.id);
                    return (
                      <li key={highlight.id} className={cn("border-l-4 pl-3", EDGES[highlight.color])}>
                        <p dir="auto" className={cn("break-words text-sm leading-relaxed text-slate-200", folded && "line-clamp-5")}>{highlight.text}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          {lesson.href && (
                            <Link href={lesson.href} prefetch={false} onClick={() => open(highlight, lesson)} className={CONTROL}>
                              <ExternalLink className="h-3.5 w-3.5" />
                              {tNotes("highlightsOpen", language)}
                            </Link>
                          )}
                          {long && (
                            <button
                              type="button"
                              aria-expanded={!folded}
                              onClick={() => setUnfolded((current) => new Set(folded ? [...Array.from(current), highlight.id] : Array.from(current).filter((id) => id !== highlight.id)))}
                              className={CONTROL}
                            >
                              {tNotes(folded ? "highlightsUnfold" : "highlightsFold", language)}
                            </button>
                          )}
                          <button type="button" onClick={() => takeOff(highlight)} className={CONTROL}>
                            <Trash2 className="h-3.5 w-3.5" />
                            {tNotes("highlightsRemove", language)}
                          </button>
                          <span className="ml-auto text-xs text-slate-500">
                            {new Date(highlight.createdAt).toLocaleDateString(language, { day: "numeric", month: "short", year: "numeric" })}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </CyberPanel>
            );
          })}

          {total > shown && (
            <button type="button" onClick={() => setShown(shown + SHOWN_AT_ONCE)} className={cn(CONTROL, "min-h-12 w-full justify-center text-sm")}>
              {tNotes("highlightsMore", language).replace("{n}", (total - shown).toLocaleString(language))}
            </button>
          )}
        </>
      )}
    </CyberStage>
  );
}
