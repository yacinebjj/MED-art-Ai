"use client";

import { memo, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { motion } from "framer-motion";
import { Columns2, FileText, FolderOpen, Loader2, MoreVertical, PanelLeftClose, PanelLeftOpen, Plus, RotateCw, Trash2, TrendingUp } from "lucide-react";
import { preloadCourseViewer } from "@/components/course-viewer";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/Dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/DropdownMenu";
import { ErrorState } from "@/components/ui/ErrorState";
import { GlassArt } from "@/components/ui/GlassArt";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip";
import { tModulePage } from "@/lib/translations/modulePage";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/providers/LanguageProvider";
import type { UploadOptions } from "@/lib/upload-client";
import type { StudioCourseFull, StudioCourseSummary } from "@/types/studio-course";

// Closed on arrival: fetched after the first paint of the page.
const CourseStatsModal = dynamic(() => import("@/components/dashboard/CourseStatsModal").then((m) => m.CourseStatsModal), { ssr: false });
const UploadModal = dynamic(() => import("@/components/dashboard/UploadModal").then((m) => m.UploadModal), { ssr: false });

// Labelled by real file extension (this app's own lucide set has no
// brand-specific PDF/Word/PowerPoint glyphs, so the honest way to visually
// distinguish source types — matching the request's "distinct file type
// badges" ask — is a short type label, not a fake per-format icon). A
// course's title IS its original filename (see the upload flow), so its own
// extension is real, not inferred/guessed. Every badge sits on the same
// neutral tile (FILE_TYPE_BADGE_CLASSES) and only its label carries a muted
// hue, so the list reads as one calm palette rather than a patchwork of
// coloured squares.
const FILE_TYPE_BADGE_CLASSES =
  "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-900/[0.04] text-[9px] font-bold tracking-wide ring-1 ring-inset ring-zinc-900/[0.06] dark:bg-white/[0.06] dark:ring-white/[0.08]";
const FILE_TYPE_STYLES: Record<string, { label: string; className: string }> = {
  pdf: { label: "PDF", className: "text-rose-600/90 dark:text-rose-300/90" },
  docx: { label: "DOCX", className: "text-indigo-600/90 dark:text-indigo-300/90" },
  pptx: { label: "PPTX", className: "text-amber-700/90 dark:text-amber-300/90" },
  txt: { label: "TXT", className: "text-zinc-500 dark:text-zinc-400" },
};
function fileTypeStyleFor(title: string): { label: string; className: string } {
  const ext = title.split(".").pop()?.toLowerCase() ?? "";
  return FILE_TYPE_STYLES[ext] ?? { label: "DOC", className: "text-zinc-500 dark:text-zinc-400" };
}

const GENERATED_SECTION_FIELDS: (keyof StudioCourseFull)[] = ["explication", "resume", "casClinique", "qcms", "exemplesAnalogies", "infographicUrl", "audioUrl"];

/** Word counts per course text, computed once: splitting a long course on every render of the Sources list allocated one string per word, each time. */
const wordCountCache = new Map<string, number>();
const WORD_COUNT_CACHE_LIMIT = 64;

function countWords(text: string): number {
  const cached = wordCountCache.get(text);
  if (cached !== undefined) return cached;
  let words = 0;
  let inWord = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // The same separators as /\s+/ for course text: spaces, tabs, line breaks, no-break and other Unicode spaces.
    const space = code === 32 || (code >= 9 && code <= 13) || code === 160 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000 || code === 0xfeff;
    if (space) inWord = false;
    else if (!inWord) {
      inWord = true;
      words++;
    }
  }
  wordCountCache.set(text, words);
  if (wordCountCache.size > WORD_COUNT_CACHE_LIMIT) {
    const oldest = wordCountCache.keys().next().value;
    if (oldest !== undefined) wordCountCache.delete(oldest);
  }
  return words;
}

function courseMeta(course: StudioCourseFull | undefined): string | null {
  if (!course) return null;
  const words = course.rawText ? countWords(course.rawText) : 0;
  const generated = GENERATED_SECTION_FIELDS.filter((field) => Boolean(course[field])).length;
  return `${words.toLocaleString("fr-FR")} mots · ${generated}/${GENERATED_SECTION_FIELDS.length} sections`;
}

// React.memo — the caller (ModuleWorkspacePage) passes every handler
// prop here as a useCallback-stabilized reference specifically so this skips
// re-rendering on unrelated state changes (a chat-input keystroke, a note
// being typed) instead of re-rendering the whole source list + its dropdown
// menus on every one of them.
export const ModuleSourcesPanel = memo(function ModuleSourcesPanel({
  courses,
  activeCourseId,
  isSwitchingCourse,
  onSubmitFile,
  onSubmitText,
  onRetryWithOcr,
  onSelectCourse,
  onShowCourseFile,
  onDeleteCourse,
  courseMasteryBySlug,
  variant = "desktop",
  isCollapsed = false,
  onToggleCollapse,
  selectedSourceIds,
  uploadRequestNonce = 0,
  loadedCourses,
  loadFailed = false,
  onRetryLoad,
}: {
  courses: StudioCourseSummary[];
  activeCourseId: number | null;
  isSwitchingCourse: boolean;
  onSubmitFile: (file: File, options?: UploadOptions) => Promise<string>;
  onSubmitText: (text: string, title: string) => Promise<string>;
  onRetryWithOcr: (path: string, fileName: string) => Promise<string>;
  onSelectCourse: (id: number) => void;
  onShowCourseFile: (id: number) => void;
  onDeleteCourse: (id: number) => Promise<void>;
  /** Real qcm_attempts-derived mastery, keyed by `studio-course-{id}` — see the `course_mastery` SQL function, which groups purely by course_slug with no join to any courses table, so it already covers this pipeline's synthetic slugs once real attempts exist (they do now that GastriteQcmsStudio here is no longer rendered with isPreview). */
  courseMasteryBySlug: Map<string, { qcmSuccessPct: number; srsMasteryPct: number }>;
  /**
   * "mobile" (the NotebookLM-mobile Sources tab) drops the desktop-only
   * header/close-button and top "Add sources" button/search box — the bottom
   * tab bar already provides navigation, and the source-adding affordance
   * moves to a dedicated bottom action bar (camera icon + "+ Ajouter une
   * source" pill) per the mobile redesign spec. The course list itself
   * (with its full ⋮ menu — Afficher le cours/Statistiques/Supprimer) is
   * identical in both variants.
   */
  variant?: "desktop" | "mobile";
  /** Desktop-only icon rail, mirroring StudioPanel's own collapse — see the page's isSourcesCollapsed. Ignored on the mobile variant (its own tab bar already IS the collapse). */
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  /** Courses included in the Co-pilot's context (chosen from the Co-pilot's own "+" menu) — shown as a count in this panel's header. */
  selectedSourceIds?: Set<number>;
  /** Bumped by the caller (command palette "Ajouter une source") to open the upload modal from outside this panel. */
  uploadRequestNonce?: number;
  /** Full rows already loaded client-side — powers each card's word-count / generated-sections line. */
  loadedCourses?: Map<number, StudioCourseFull>;
  /** The list could not be read: said as such, with a retry — never shown as « aucun cours ». */
  loadFailed?: boolean;
  onRetryLoad?: () => void;
}) {
  const { language } = useLanguage();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [statsCourse, setStatsCourse] = useState<StudioCourseSummary | null>(null);
  const [deleteCourse, setDeleteCourse] = useState<StudioCourseSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  // Starts at the nonce current on mount — a request consumed by a previous
  // instance (before Zen / split-screen / a mobile tab switch remounted this
  // panel) must not pop the modal open again.
  const consumedUploadNonceRef = useRef(uploadRequestNonce);

  useEffect(() => {
    if (uploadRequestNonce === consumedUploadNonceRef.current) return;
    consumedUploadNonceRef.current = uploadRequestNonce;
    setUploadOpen(true);
  }, [uploadRequestNonce]);

  async function handleConfirmDelete() {
    if (!deleteCourse) return;
    setIsDeleting(true);
    try {
      await onDeleteCourse(deleteCourse.id);
      setDeleteCourse(null);
    } finally {
      setIsDeleting(false);
    }
  }

  const isRail = variant === "desktop" && isCollapsed;

  return (
    <>
      {variant === "desktop" && (
        <div className={cn("flex h-12 shrink-0 items-center border-b border-[color-mix(in_oklab,var(--border)_70%,transparent)] px-2 md:h-14 md:px-4", isRail ? "justify-center" : "justify-between")}>
          {!isRail && (
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <FolderOpen className="h-4 w-4 text-primary-500" />
              {tModulePage("sourcesHeading", language)}
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-muted-foreground">{courses.length}</span>
              {selectedSourceIds && selectedSourceIds.size > 0 && (
                <span className="rounded-full bg-primary-100 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-primary-700 dark:bg-primary-900/50 dark:text-primary-300">
                  {selectedSourceIds.size} en contexte
                </span>
              )}
            </h2>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label={tModulePage(isRail ? "openPanelAriaLabel" : "collapsePanelAriaLabel", language)}
                aria-pressed={isRail}
                className="rounded-xl p-2 text-muted-foreground transition-all duration-300 hover:bg-accent hover:text-foreground active:scale-[0.94]"
              >
                {isRail ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">{tModulePage(isRail ? "openPanelAriaLabel" : "collapsePanelAriaLabel", language)}</TooltipContent>
          </Tooltip>
        </div>
      )}

      <div className={cn("flex flex-1 flex-col overflow-y-auto", isRail ? "items-center space-y-1.5 p-2" : "space-y-4 p-4")}>
        {variant === "desktop" && !isRail && (
          <>
            {/* Always enabled — adding a 2nd, 3rd, ... course never disables this, per the multi-course mandate. */}
            <Button variant="outline" size="sm" className="w-full rounded-xl border-dashed" onClick={() => setUploadOpen(true)} data-tour="ws-add-source">
              <Plus className="h-4 w-4" />
              {tModulePage("addSourceLabel", language)}
            </Button>
          </>
        )}

        {isRail ? (
          // Icon-only rail — mirrors StudioPanel's own collapsed grid
          // (aspect-square icon tiles, one per column): a tidy, aligned
          // column of course icons a student can still click to switch
          // sources without the panel eating a third of the screen.
          <>
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              title={tModulePage("addSourceLabel", language)}
              data-tour="ws-add-source"
              className="flex aspect-square w-full items-center justify-center rounded-xl border border-dashed border-border text-muted-foreground transition-all duration-300 hover:border-primary-300 hover:text-primary-600"
            >
              <Plus className="h-4 w-4" />
            </button>
            {loadFailed && courses.length === 0 && (
              <button
                type="button"
                onClick={onRetryLoad}
                title={tModulePage("coursesLoadFailed", language)}
                aria-label={tModulePage("coursesLoadFailed", language)}
                className="flex aspect-square w-full items-center justify-center rounded-xl border border-destructive/40 text-destructive dark:text-red-300"
              >
                <RotateCw className="h-4 w-4" />
              </button>
            )}
            {courses.map((course) => {
              const isActive = course.id === activeCourseId;
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => onSelectCourse(course.id)}
                  disabled={isSwitchingCourse}
                  title={course.title}
                  className={cn(
                    "flex aspect-square w-full items-center justify-center rounded-xl border transition-[background-color,border-color,box-shadow,color] duration-200 disabled:cursor-wait",
                    isActive
                      ? "border-primary-500/30 bg-white text-primary-600 shadow-[0_8px_20px_-14px_rgba(2,132,199,0.6)] dark:border-primary-400/25 dark:bg-white/[0.07] dark:text-primary-300 dark:shadow-[0_8px_22px_-14px_rgba(14,165,233,0.45)]"
                      : "border-black/[0.06] bg-white/60 text-slate-500 hover:border-sky-500/25 hover:bg-white hover:text-slate-900 dark:border-white/[0.07] dark:bg-white/[0.03] dark:text-white/55 dark:hover:border-sky-400/25 dark:hover:bg-white/[0.06] dark:hover:text-white"
                  )}
                >
                  <FileText className="h-5 w-5" />
                </button>
              );
            })}
          </>
        ) : courses.length === 0 && loadFailed ? (
          <ErrorState message={tModulePage("coursesLoadFailed", language)} onRetry={onRetryLoad} />
        ) : courses.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-8 text-center">
            <motion.div animate={{ transform: ["translateY(0px)", "translateY(-5px)", "translateY(0px)"] }} transition={{ repeat: Infinity, duration: 3, ease: "easeInOut" }}>
              {/* An MRI ring at rest with a blank page waiting in front of it: the first course is what wakes it up. */}
              <GlassArt name="sources" size={80} className="h-20 w-20" />
            </motion.div>
            <p className="text-sm font-medium text-muted-foreground">{tModulePage("noSourcesEmptyState", language)}</p>
            <p className="text-xs text-[color-mix(in_oklab,var(--muted-foreground)_70%,transparent)]">
              Ajoutez votre premier PDF ou texte pour commencer.
            </p>
          </div>
        ) : (
          // Oldest first (a new upload appears at the bottom of this list) — matches
          // /api/studio/courses' own ORDER BY created_at ascending.
          <div className="space-y-2">
            {courses.map((course) => {
              const isActive = course.id === activeCourseId;
              // Real course_mastery data (qcm_attempts-derived) — only ever
              // present once the student has real attempts logged for this
              // course; a course with none simply renders no ring at all,
              // never a fake 0%. Averaged (not just QCM alone) so this one
              // ring reflects both raw QCM success AND spaced-repetition
              // progress, same two numbers CourseStatsModal already shows
              // separately — this is their honest combined summary.
              const mastery = courseMasteryBySlug.get(`studio-course-${course.id}`);
              const overallMasteryPct = mastery ? Math.round((mastery.qcmSuccessPct + mastery.srsMasteryPct) / 2) : null;
              return (
                <div
                  key={course.id}
                  data-tour="ws-course"
                  className={cn(
                    "group relative flex items-start gap-2 rounded-2xl border p-3 transition-[background-color,border-color,box-shadow] duration-200",
                    isActive
                      ? "border-primary-500/30 bg-white shadow-[0_10px_28px_-18px_rgba(2,132,199,0.6)] dark:border-primary-400/25 dark:bg-white/[0.07] dark:shadow-[0_10px_30px_-16px_rgba(14,165,233,0.4)]"
                      : "border-black/[0.06] bg-white/60 hover:border-sky-500/25 hover:bg-white hover:shadow-[0_8px_22px_-16px_rgba(14,165,233,0.45)] dark:border-white/[0.07] dark:bg-white/[0.03] dark:hover:border-sky-400/25 dark:hover:bg-white/[0.06]"
                  )}
                >
                  {isActive && <span aria-hidden className="pointer-events-none absolute inset-y-3 left-0 w-[3px] rounded-r-full bg-primary-500" />}
                  <button
                    type="button"
                    onClick={() => onSelectCourse(course.id)}
                    disabled={isSwitchingCourse}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left disabled:cursor-wait"
                  >
                    <span className={cn(FILE_TYPE_BADGE_CLASSES, fileTypeStyleFor(course.title).className)} aria-hidden>
                      {fileTypeStyleFor(course.title).label}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={cn("truncate text-sm text-foreground", isActive ? "font-semibold" : "font-medium")} title={course.title}>
                        {course.title}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                        {isActive && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary-500/10 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-primary-700 ring-1 ring-inset ring-primary-500/20 dark:bg-primary-400/10 dark:text-primary-300 dark:ring-primary-400/25">
                            <span className="h-1 w-1 rounded-full bg-current" />
                            Ouvert
                          </span>
                        )}
                        <span className="truncate">
                          {courseMeta(loadedCourses?.get(course.id)) ?? (isActive ? tModulePage("activeCourseLabel", language) : tModulePage("clickToOpenLabel", language))}
                        </span>
                      </p>
                    </div>
                  </button>

                  {overallMasteryPct !== null && (
                    <ProgressRing
                      completed={overallMasteryPct}
                      total={100}
                      size={30}
                      strokeWidth={3}
                      className="mt-0.5 shrink-0"
                      label={<span className="text-[9px] font-bold text-foreground">{overallMasteryPct}%</span>}
                      aria-label={`${tModulePage("masteryAriaLabel", language)} ${overallMasteryPct}%`}
                    />
                  )}

                  <DropdownMenu onOpenChange={(open) => open && preloadCourseViewer()}>
                    <DropdownMenuTrigger
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-all duration-300 hover:bg-accent hover:text-foreground"
                      aria-label="Options de la source"
                    >
                      <MoreVertical className="h-3.5 w-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => onShowCourseFile(course.id)}>
                        <Columns2 className="h-4 w-4 text-primary-600 dark:text-primary-400" />
                        Afficher le cours
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setStatsCourse(course)}>
                        <TrendingUp className="h-4 w-4 text-primary-600 dark:text-primary-400" />
                        Statistiques
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setDeleteCourse(course)}>
                        <Trash2 className="h-4 w-4" />
                        Supprimer
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {variant === "mobile" && (
        <div className="flex shrink-0 items-center gap-2 border-t border-border p-4">
          <Button className="flex-1 rounded-full" onClick={() => setUploadOpen(true)} data-tour="ws-add-source">
            <Plus className="h-4 w-4" />
            {tModulePage("addSourceLabel", language)}
          </Button>
        </div>
      )}

      <Dialog open={deleteCourse !== null} onOpenChange={(open) => !open && setDeleteCourse(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Supprimer ce cours ?</DialogTitle>
            <DialogDescription>
              « {deleteCourse?.title} » et tout son contenu généré (résumé, QCM, mind map...) seront supprimés définitivement.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDeleteCourse(null)} disabled={isDeleting}>
              Annuler
            </Button>
            <Button type="button" variant="danger" onClick={handleConfirmDelete} disabled={isDeleting}>
              {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Supprimer
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <CourseStatsModal
        open={statsCourse !== null}
        onOpenChange={(open) => !open && setStatsCourse(null)}
        courseTitle={statsCourse?.title ?? ""}
        courseSlug={statsCourse ? `studio-course-${statsCourse.id}` : ""}
        stats={{
          qcmSuccessPct: statsCourse ? courseMasteryBySlug.get(`studio-course-${statsCourse.id}`)?.qcmSuccessPct : undefined,
          srsMasteryPct: statsCourse ? courseMasteryBySlug.get(`studio-course-${statsCourse.id}`)?.srsMasteryPct : undefined,
          // No real per-user reading-progress tracking exists anywhere in the app yet — stays an honest "—", never fabricated.
          readingPct: undefined,
        }}
      />

      <UploadModal
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        onUploaded={() => {}}
        onSubmitFile={onSubmitFile}
        onSubmitText={onSubmitText}
        onRetryWithOcr={onRetryWithOcr}
        title={tModulePage("addSourceLabel", language)}
        description="Importe un document ou colle du texte pour ce module."
      />
    </>
  );
});
