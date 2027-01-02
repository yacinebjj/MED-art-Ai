"use client";

import "./module-card.css";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  BarChart3,
  BookOpen,
  BookOpenText,
  Brain,
  CalendarClock,
  FileQuestion,
  FolderOpen,
  Layers,
  LoaderCircle,
  MoreVertical,
  Target,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguage, type Language } from "@/providers/LanguageProvider";
import { useCockpitStore } from "@/store/useCockpitStore";
import { useToast } from "@/components/ui/Toast";
import { Select } from "@/components/ui/Select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/DropdownMenu";
import { isActionPending, scheduleUndoableAction } from "@/lib/undoable-action";
import { noteFlashcardSelectionChange } from "@/lib/study/flashcard-selection";
import dynamic from "next/dynamic";
import { translateCurriculumName } from "@/lib/translations/curriculumNames";
import { getCartoonIllustration } from "@/lib/curriculum-illustrations";
import { tCockpit } from "@/lib/translations/cockpit";
import { tDiscovery } from "@/lib/translations/discovery";
import type { CurriculumModule, CurriculumYearData } from "@/types/academic";
import type { DashboardModuleStats } from "@/types/dashboard-overview";
import { Cascade, useCascade } from "@/components/layout/Cascade";
import { HOME_CASCADE, MODULE_STEP, Skeleton } from "./primitives";

// Opened on demand from one card's menu: fetched on first open, and only the
// open one is mounted — never one closed Dialog per module card in the grid.
const ModuleStatsModal = dynamic(() => import("@/components/dashboard/ModuleStatsModal").then((m) => m.ModuleStatsModal), { ssr: false });

type StatusFilter = "all" | "not-started" | "in-progress" | "mastered";

/** Mean QCM mastery at or above this = "Maîtrisé". */
const MASTERED_PCT = 80;

interface ModuleEntry {
  module: CurriculumModule;
  unitId: number | null;
  unitTitle: string | null;
  stats: DashboardModuleStats | null;
  examPriority: boolean;
  status: Exclude<StatusFilter, "all">;
}

function statusOf(stats: DashboardModuleStats | null): ModuleEntry["status"] {
  if (!stats || stats.courseCount === 0) return "not-started";
  return stats.progressPct >= MASTERED_PCT ? "mastered" : "in-progress";
}

const STATUS_STYLE: Record<ModuleEntry["status"], string> = {
  "not-started": "bg-slate-100 text-slate-600 dark:bg-slate-800/70 dark:text-slate-300",
  "in-progress": "bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300",
  mastered: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
};

const STATUS_KEY = { "not-started": "statusNotStarted", "in-progress": "statusInProgress", mastered: "statusMastered" } as const;

// ---------------------------------------------------------------------------

/** The card's three quick actions: distinct tiles, each with its own tint and edge. */
const ACTION_TILE =
  "flex min-h-[3.25rem] flex-col items-center justify-center gap-1 rounded-2xl border px-1 py-2 text-[11px] font-bold leading-none transition-[background-color,transform] duration-150 active:scale-95";

const ModuleCard = memo(function ModuleCard({
  entry,
  index,
  language,
  flashcardsActive,
  onLaunchFlashcards,
  launching,
}: {
  entry: ModuleEntry;
  /** Its place in the grid: the cards rise in one after another (HOME_CASCADE.moduleCards) — on arrival, and when a filter brings it in. */
  index: number;
  language: Language;
  flashcardsActive: boolean;
  onLaunchFlashcards: (moduleId: number) => void;
  launching: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const cascade = useCascade(HOME_CASCADE.moduleCards, index, MODULE_STEP);
  const { module: mod, stats } = entry;
  const [statsOpen, setStatsOpen] = useState(false);
  const deleteKey = `module-sources:${mod.id}`;
  // True during the "Annuler" window: the card dims and can't be opened.
  const [pendingDelete, setPendingDelete] = useState(() => isActionPending(deleteKey));
  // A card re-mounted during the window (a filter change) clears itself once the refreshed stats arrive.
  useEffect(() => {
    if (pendingDelete && !isActionPending(deleteKey)) setPendingDelete(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats]);
  const refresh = useCockpitStore((state) => state.refresh);
  const title = translateCurriculumName(mod.title, language);
  const progress = stats?.progressPct ?? 0;
  const href = `/dashboard/module/${mod.id}`;

  /**
   * One click, no confirmation dialog: the deletion is scheduled with an
   * "Annuler" toast (lib/undoable-action.ts) and only sent when that window
   * closes — or at once if the tab is closed meanwhile.
   */
  function handleDeleteSources() {
    setPendingDelete(true);
    const undo = scheduleUndoableAction(deleteKey, async (keepalive) => {
      try {
        const res = await fetch(`/api/studio/courses?moduleId=${mod.id}`, { method: "DELETE", keepalive });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data?.error ?? "Erreur inconnue.");
        void import("@/lib/offline-lessons").then((lessons) => lessons.dropLessons((lesson) => lesson.moduleId === mod.id)).catch(() => {});
        void refresh({ force: true });
      } catch (error) {
        toast({ variant: "error", title: tDiscovery("deleteSourcesFailed", language), description: error instanceof Error ? error.message : "Erreur inconnue." });
      } finally {
        setPendingDelete(false);
      }
    });
    toast({
      variant: "info",
      title: tDiscovery("sourcesDeleted", language),
      description: `« ${title} »`,
      action: {
        label: tCockpit("cancel", language),
        onClick: () => {
          if (!undo()) return;
          setPendingDelete(false);
          toast({ variant: "success", title: tCockpit("deleteUndone", language) });
        },
      },
    });
  }

  return (
    // No `layout` prop: layout animations measure every card on every
    // re-render of the hub (data, auth and language updates all trigger
    // one), which made the dashboard stutter on phones. The entrance is the
    // home's CSS cascade (compositor); framer only plays the exit when a
    // filter takes the card away (AnimatePresence below).
    <motion.div
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.25 }}
      style={cascade.style}
      // .module-card (./module-card.css): the gradient ring, lift and neon hover.
      className={cn(cascade.className, "module-card group relative rounded-3xl p-[1.5px] transition-opacity duration-300", pendingDelete && "pointer-events-none opacity-45 saturate-50")}
      aria-busy={pendingDelete || undefined}
    >
      <div
        role="link"
        tabIndex={0}
        onClick={() => router.push(href)}
        // The card itself navigates programmatically: warm the route on intent so the click switches instantly.
        onPointerEnter={() => router.prefetch(href)}
        onFocus={() => router.prefetch(href)}
        onKeyDown={(e) => {
          if (e.key === "Enter") router.push(href);
        }}
        className="glass-card relative flex h-full cursor-pointer flex-col overflow-hidden rounded-[calc(1.5rem-1.5px)] p-4 shadow-glass focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:shadow-glass-dark"
      >
        {/* Badges + ⋮ */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap gap-1">
            <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold", STATUS_STYLE[entry.status])}>{tCockpit(STATUS_KEY[entry.status], language)}</span>
            {entry.examPriority && (
              <span className="flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                <CalendarClock className="h-3 w-3" />
                {tCockpit("examPriority", language)}
              </span>
            )}
            {flashcardsActive && (
              <span className="flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700 dark:bg-violet-900/50 dark:text-violet-300">
                <Brain className="h-3 w-3" />
                {tCockpit("flashActiveBadge", language)}
              </span>
            )}
          </div>
          <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={tCockpit("moduleOptions", language)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/70 text-slate-500 shadow-sm transition-colors hover:bg-slate-100 hover:text-slate-700 dark:bg-slate-800/80 dark:text-gray-400 dark:hover:bg-neutral-700 dark:hover:text-gray-100"
              >
                <MoreVertical className="h-4 w-4" />
              </DropdownMenuTrigger>
              {/* Only the destructive action stays behind the menu: statistics and the
                  résumé are tiles below. Flashcards stay switchable per UE (toolbar above),
                  in Settings and in the Study page's course picker. */}
              <DropdownMenuContent align="end" className="min-w-[15rem] p-1.5">
                {/* Quiet until pointed at: neutral text and a hairline icon tile, then a soft rose wash — one click deletes, the toast offers "Annuler". */}
                <DropdownMenuItem
                  onSelect={handleDeleteSources}
                  className="group gap-2.5 rounded-xl px-2 py-1.5 text-[13px] font-medium text-slate-600 hover:translate-x-0 focus:bg-rose-500/[0.07] focus:text-rose-700 data-[highlighted]:bg-rose-500/[0.07] data-[highlighted]:text-rose-700 dark:text-slate-300 dark:focus:bg-rose-500/[0.12] dark:focus:text-rose-300 dark:data-[highlighted]:bg-rose-500/[0.12] dark:data-[highlighted]:text-rose-300"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-900/[0.04] text-slate-500 ring-1 ring-inset ring-slate-900/[0.06] transition-colors duration-150 group-data-[highlighted]:bg-rose-500/10 group-data-[highlighted]:text-rose-600 group-data-[highlighted]:ring-rose-500/20 dark:bg-white/[0.06] dark:text-slate-400 dark:ring-white/[0.08] dark:group-data-[highlighted]:bg-rose-400/15 dark:group-data-[highlighted]:text-rose-300 dark:group-data-[highlighted]:ring-rose-400/25">
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </span>
                  {tCockpit("menuDeleteSources", language)}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Identity */}
        <div className="mt-3 flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/30 bg-gradient-to-br from-white/40 to-white/5 text-2xl shadow-inner transition-transform duration-300 dark:border-white/10 [@media(hover:hover)]:group-hover:rotate-[-4deg] [@media(hover:hover)]:group-hover:scale-110">
            {getCartoonIllustration(mod.title)}
          </span>
          <div className="min-w-0">
            <p className="line-clamp-2 text-sm font-bold leading-tight text-foreground">{title}</p>
            {entry.unitTitle && <p className="mt-0.5 truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{translateCurriculumName(entry.unitTitle, language)}</p>}
          </div>
        </div>

        {/* Progress */}
        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between text-[10px] font-semibold text-muted-foreground">
            <span>{tCockpit("moduleProgress", language)}</span>
            <span className="tabular-nums text-foreground">{stats && stats.courseCount > 0 ? `${progress}%` : "—"}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            {/* scaleX, not width: a transform animates without re-running layout on every frame for every card. It fills as the card arrives (.bar-grow, CSS). */}
            <div
              className={cn("bar-grow h-full w-full origin-left rounded-full bg-gradient-to-r", progress >= MASTERED_PCT ? "from-emerald-500 to-teal-400" : "from-primary-500 to-violet-500")}
              style={{ transform: `scaleX(${progress / 100})` }}
            />
          </div>
        </div>

        {/* Metadata */}
        <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded-lg bg-white/40 px-1 py-1.5 dark:bg-white/[0.04]">
            <p className="text-sm font-bold tabular-nums text-foreground">{stats?.courseCount ?? 0}</p>
            <p className="text-[9px] font-medium uppercase tracking-wide text-muted-foreground">{tCockpit("metaCourses", language)}</p>
          </div>
          <div className="rounded-lg bg-white/40 px-1 py-1.5 dark:bg-white/[0.04]">
            <p className="text-sm font-bold tabular-nums text-foreground">
              {stats?.trainedCourses ?? 0}/{stats?.courseCount ?? 0}
            </p>
            <p className="text-[9px] font-medium uppercase tracking-wide text-muted-foreground">{tCockpit("metaTrained", language)}</p>
          </div>
          <div className="rounded-lg bg-white/40 px-1 py-1.5 dark:bg-white/[0.04]">
            <p className="text-sm font-bold tabular-nums text-foreground">{stats?.qcmAccuracyPct === null || stats?.qcmAccuracyPct === undefined ? "—" : `${stats.qcmAccuracyPct}%`}</p>
            <p className="text-[9px] font-medium uppercase tracking-wide text-muted-foreground">{tCockpit("metaAccuracy", language)}</p>
          </div>
        </div>

        {/* Quick actions — always shown, at every width: the three study tiles,
            then the module's statistics and résumé, in the same tile style. */}
        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} className="mt-3 space-y-2">
          <div className="grid grid-cols-3 gap-2">
            <Link
              href={href}
              className={cn(ACTION_TILE, "border-primary-500/25 bg-primary-500/10 text-primary-700 hover:bg-primary-500/20 dark:border-primary-400/25 dark:text-primary-300")}
            >
              <BookOpen className="h-4 w-4" />
              {tCockpit("actionCourses", language)}
            </Link>
            <button
              type="button"
              disabled={launching}
              onClick={() => onLaunchFlashcards(mod.id)}
              className={cn(ACTION_TILE, "border-violet-500/25 bg-violet-500/10 text-violet-700 hover:bg-violet-500/20 disabled:opacity-60 dark:border-violet-400/25 dark:text-violet-300")}
            >
              {launching ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Brain className="h-4 w-4" />}
              {tCockpit("actionFlash", language)}
            </button>
            <Link
              href={`/dashboard/module/${mod.id}/exam`}
              data-tour="exam-module"
              className={cn(ACTION_TILE, "border-rose-500/25 bg-rose-500/10 text-rose-700 hover:bg-rose-500/20 dark:border-rose-400/25 dark:text-rose-300")}
            >
              <FileQuestion className="h-4 w-4" />
              {tCockpit("actionQcm", language)}
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setStatsOpen(true)}
              className={cn(ACTION_TILE, "border-sky-500/25 bg-sky-500/10 text-sky-700 hover:bg-sky-500/20 dark:border-sky-400/25 dark:text-sky-300")}
            >
              <TrendingUp className="h-4 w-4" />
              {tCockpit("actionStats", language)}
            </button>
            <Link
              href={`/dashboard/workspace/module/${mod.id}`}
              className={cn(ACTION_TILE, "border-amber-500/25 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:border-amber-400/25 dark:text-amber-300")}
            >
              <BookOpenText className="h-4 w-4" />
              {tCockpit("actionSummary", language)}
            </Link>
          </div>
        </div>
      </div>

      <div onClick={(e) => e.stopPropagation()}>
        {statsOpen && <ModuleStatsModal open={statsOpen} onOpenChange={setStatsOpen} moduleTitle={mod.title} moduleId={mod.id} />}
      </div>
    </motion.div>
  );
});

// ---------------------------------------------------------------------------

/** The curriculum's place while it loads, on the same beats as what replaces it (the pulse lives on an inner layer: one element, one animation). */
export function CurriculumHubSkeleton() {
  return (
    <div className="space-y-4">
      <Cascade at={HOME_CASCADE.curriculumBody}>
        <Skeleton className="h-11 w-full rounded-2xl" />
      </Cascade>
      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Cascade key={i} at={HOME_CASCADE.moduleCards} index={i} step={MODULE_STEP}>
            <div className="glass-card h-[250px] animate-pulse rounded-3xl" />
          </Cascade>
        ))}
      </div>
    </div>
  );
}

/**
 * Curriculum 3.0 — every module of the student's year as one card with real
 * progress (mean QCM mastery of its courses, /api/dashboard/overview), course
 * and QCM metadata, exam-priority flag (modules of the study plan with the
 * nearest exam), quick actions, and a UE / status toolbar. Modules keep the
 * exam-priority order (the search field and the sort menu were removed).
 */
export function CurriculumHub({ data }: { data: CurriculumYearData }) {
  const router = useRouter();
  const { toast } = useToast();
  const { language } = useLanguage();
  const overview = useCockpitStore((state) => state.overview);
  const refresh = useCockpitStore((state) => state.refresh);

  const [unitFilter, setUnitFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [activeFlashcardModuleIds, setActiveFlashcardModuleIds] = useState<Set<number>>(() => new Set(overview?.flashcardActiveModuleIds));
  const [launchingId, setLaunchingId] = useState<number | null>(null);
  const [unitStatsOpen, setUnitStatsOpen] = useState(false);

  // Seeded from the overview, then owned locally (optimistic toggles below).
  useEffect(() => {
    if (overview) setActiveFlashcardModuleIds(new Set(overview.flashcardActiveModuleIds));
  }, [overview]);

  const entries = useMemo<ModuleEntry[]>(() => {
    const statsById = new Map((overview?.modules ?? []).map((m) => [m.moduleId, m]));
    const examModules = new Set(overview?.nextExam?.moduleIds ?? []);
    const make = (mod: CurriculumModule, unitId: number | null, unitTitle: string | null): ModuleEntry => {
      const stats = statsById.get(mod.id) ?? null;
      return { module: mod, unitId, unitTitle, stats, examPriority: examModules.has(mod.id), status: statusOf(stats) };
    };
    return [
      ...data.teachingUnits.flatMap((unit) => unit.modules.map((mod) => make(mod, unit.id, unit.title))),
      ...data.independentModules.map((mod) => make(mod, null, null)),
    ];
  }, [data, overview]);

  const counts = useMemo(() => {
    const c = { all: entries.length, "not-started": 0, "in-progress": 0, mastered: 0 };
    entries.forEach((e) => (c[e.status] += 1));
    return c;
  }, [entries]);

  const visible = useMemo(() => {
    const filtered = entries.filter((e) => {
      if (statusFilter !== "all" && e.status !== statusFilter) return false;
      if (unitFilter === "independent" && e.unitId !== null) return false;
      if (unitFilter !== "all" && unitFilter !== "independent" && String(e.unitId) !== unitFilter) return false;
      return true;
    });
    // Exam priority: modules of the upcoming exam first, then those with courses but the lowest mastery (most work left), then untouched ones.
    return [...filtered].sort(
      (a, b) =>
        Number(b.examPriority) - Number(a.examPriority) ||
        Number((b.stats?.courseCount ?? 0) > 0) - Number((a.stats?.courseCount ?? 0) > 0) ||
        (a.stats?.progressPct ?? 0) - (b.stats?.progressPct ?? 0) ||
        a.module.displayOrder - b.module.displayOrder
    );
  }, [entries, statusFilter, unitFilter]);

  /** Optimistic toggle — reverted with a toast if the PATCH fails. */
  const toggleFlashcards = useCallback(
    async (moduleIds: number[], next: boolean) => {
      noteFlashcardSelectionChange();
      setActiveFlashcardModuleIds((prev) => {
        const copy = new Set(prev);
        moduleIds.forEach((id) => (next ? copy.add(id) : copy.delete(id)));
        return copy;
      });
      const results = await Promise.allSettled(
        moduleIds.map((id) =>
          fetch(`/api/modules/${id}/flashcards`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active: next }) }).then(async (res) => {
            const body = await res.json().catch(() => ({}));
            if (!res.ok || !body?.success) throw new Error(body?.error ?? "Erreur inconnue.");
          })
        )
      );
      noteFlashcardSelectionChange();
      const failed = moduleIds.filter((_, i) => results[i].status === "rejected");
      if (failed.length > 0) {
        setActiveFlashcardModuleIds((prev) => {
          const copy = new Set(prev);
          failed.forEach((id) => (next ? copy.delete(id) : copy.add(id)));
          return copy;
        });
        toast({ variant: "error", title: tDiscovery("updateFailed", language), description: `${failed.length}/${moduleIds.length}` });
      } else {
        void refresh({ force: true });
      }
    },
    [toast, language, refresh]
  );

  const launchFlashcards = useCallback(
    async (moduleId: number) => {
      setLaunchingId(moduleId);
      try {
        const res = await fetch("/api/flashcards/focus", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ moduleId }) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body?.success) throw new Error(body?.error ?? "Erreur inconnue.");
        noteFlashcardSelectionChange();
        router.push("/dashboard/study?tab=flashcards");
      } catch (error) {
        toast({ variant: "error", title: tCockpit("flashLaunchFailed", language), description: error instanceof Error ? error.message : undefined });
        setLaunchingId(null);
      }
    },
    [router, toast, language]
  );

  const selectedUnit = data.teachingUnits.find((unit) => String(unit.id) === unitFilter) ?? null;
  const selectedUnitIds = selectedUnit?.modules.map((m) => m.id) ?? [];
  const unitAllActive = selectedUnitIds.length > 0 && selectedUnitIds.every((id) => activeFlashcardModuleIds.has(id));

  const unitOptions = [
    { value: "all", label: tCockpit("filterAllUnits", language) },
    ...data.teachingUnits.map((unit) => ({ value: String(unit.id), label: translateCurriculumName(unit.title, language) })),
    ...(data.independentModules.length > 0 && data.teachingUnits.length > 0 ? [{ value: "independent", label: tCockpit("filterIndependent", language) }] : []),
  ];
  const statusChips: { value: StatusFilter; key: "statusAll" | "statusNotStarted" | "statusInProgress" | "statusMastered" }[] = [
    { value: "all", key: "statusAll" },
    { value: "not-started", key: "statusNotStarted" },
    { value: "in-progress", key: "statusInProgress" },
    { value: "mastered", key: "statusMastered" },
  ];

  if (entries.length === 0) {
    return (
      <Cascade at={HOME_CASCADE.curriculumBody} className="glass-card flex flex-col items-center gap-3 rounded-3xl border-dashed px-4 py-12 text-center">
        <FolderOpen className="h-10 w-10 text-muted-foreground/50" />
        <p className="text-sm font-semibold text-foreground">{tCockpit("noModulesTitle", language)}</p>
        <p className="max-w-sm text-xs text-muted-foreground">{tCockpit("noModulesBody", language)}</p>
      </Cascade>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar: the teaching-unit filter (only when the year has teaching units). */}
      {data.teachingUnits.length > 0 && (
        <Cascade
          at={HOME_CASCADE.curriculumBody}
          className="glass-card flex flex-col gap-2.5 rounded-2xl border border-white/30 p-2.5 shadow-glass dark:border-white/[0.06] dark:shadow-glass-dark lg:flex-row lg:items-center"
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Layers className="h-4 w-4 shrink-0 text-muted-foreground" />
              <Select aria-label={tCockpit("filterUnitLabel", language)} value={unitFilter} onValueChange={setUnitFilter} options={unitOptions} className="h-10 w-[11rem] rounded-xl text-xs sm:w-[13rem]" />
            </div>
          </div>
        </Cascade>
      )}

      <Cascade at={HOME_CASCADE.curriculumChips} className="flex flex-wrap items-center gap-1.5">
        {statusChips.map((chip) => (
          <button
            key={chip.value}
            type="button"
            onClick={() => setStatusFilter(chip.value)}
            aria-pressed={statusFilter === chip.value}
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all duration-200",
              statusFilter === chip.value
                ? "border-transparent bg-gradient-to-r from-primary-600 to-violet-600 text-white shadow-md shadow-primary-500/20"
                : "border-border/60 bg-background/50 text-muted-foreground hover:text-foreground"
            )}
          >
            {tCockpit(chip.key, language)}
            <span className={cn("rounded-full px-1.5 text-[10px] tabular-nums", statusFilter === chip.value ? "bg-white/20" : "bg-muted")}>{counts[chip.value]}</span>
          </button>
        ))}
        {selectedUnit && (
          <span className="ml-auto flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void toggleFlashcards(selectedUnitIds, !unitAllActive)}
              className="flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-700 transition-colors hover:bg-violet-100 dark:border-violet-900/50 dark:bg-violet-950/30 dark:text-violet-300"
            >
              <Brain className="h-3.5 w-3.5" />
              {unitAllActive ? tCockpit("unitFlashOff", language) : tCockpit("unitFlashOn", language)}
            </button>
            <button
              type="button"
              onClick={() => setUnitStatsOpen(true)}
              className="flex items-center gap-1.5 rounded-full border border-border/60 bg-background/50 px-3 py-1 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              {tCockpit("unitStats", language)}
            </button>
          </span>
        )}
      </Cascade>

      {visible.length === 0 ? (
        <Cascade at={HOME_CASCADE.moduleCards} className="glass-card flex flex-col items-center gap-2 rounded-3xl border-dashed px-4 py-10 text-center">
          <Target className="h-8 w-8 text-muted-foreground/50" />
          <p className="text-sm text-muted-foreground">{tCockpit("noModuleMatch", language)}</p>
        </Cascade>
      ) : (
        <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-4">
          {/* Exits only (a filter taking cards away): entrances are each card's own CSS cascade. */}
          <AnimatePresence initial={false}>
            {visible.map((entry, index) => (
              <ModuleCard
                key={entry.module.id}
                entry={entry}
                index={index}
                language={language}
                flashcardsActive={activeFlashcardModuleIds.has(entry.module.id)}
                onLaunchFlashcards={launchFlashcards}
                launching={launchingId === entry.module.id}
              />
            ))}
          </AnimatePresence>
        </div>
      )}

      {selectedUnit && unitStatsOpen && (
        <ModuleStatsModal open={unitStatsOpen} onOpenChange={setUnitStatsOpen} moduleTitle={selectedUnit.title} moduleIds={selectedUnitIds} />
      )}
    </div>
  );
}
