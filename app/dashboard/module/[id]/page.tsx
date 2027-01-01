"use client";

import { Suspense, memo, startTransition, useCallback, useEffect, useMemo, useRef, useState, useTransition, type ComponentProps } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  BookOpen,
  ClipboardCheck,
  Columns2,
  FileImage,
  FileText,
  Focus,
  FolderOpen,
  LayoutDashboard,
  Loader2,
  MessageSquarePlus,
  MonitorCog,
  MoreVertical,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  RotateCw,
  Rows3,
  Settings,
  SquarePen,
  SunMoon,
  Trash2,
  TrendingUp,
  Workflow,
} from "lucide-react";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { ClinicalConnectionsPanel } from "@/components/course/workspace/ClinicalConnectionsPanel";
import { useLanguage } from "@/providers/LanguageProvider";
import { useAuth } from "@/providers/AuthProvider";
import { tModulePage } from "@/lib/translations/modulePage";
import { getSectionLabel, tStudio } from "@/lib/translations/studio";
import { cn } from "@/lib/utils";
import { stripStudioVisuals } from "@/lib/studio-visuals";
import { buildRateLimitMessage, buildRateLimitMessageFromSeconds } from "@/lib/rate-limit-message";
import { ficheDrawing, loadExplicationRun, loadTableauNarration, loadUploads, warmWorkspaceTools } from "@/lib/on-demand";
import { requestFileLink } from "@/lib/file-link-client";
import { COPILOT_ATTACHMENT_PROMPT } from "@/lib/copilot-attachments";
import { useCopilotAttachments } from "@/hooks/useCopilotAttachments";
import { postJsonWithHeartbeat } from "@/lib/heartbeat-fetch";
import { wait, randomFakeDelayMs, randomQuickRevealMs } from "@/lib/fake-ai-delay";
import { useToast } from "@/components/ui/Toast";
import { BrandLoader } from "@/components/ui/BrandLoader";
import { Button } from "@/components/ui/Button";
import { GlassArt } from "@/components/ui/GlassArt";
import { ErrorState } from "@/components/ui/ErrorState";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/Dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";
import { WorkspaceCommandBar, type WorkspaceSyncState } from "@/components/course/workspace/os/WorkspaceCommandBar";
import type { CommandItem } from "@/components/course/workspace/os/CommandPalette";
import { ResizeHandle } from "@/components/course/workspace/os/ResizeHandle";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip";
import { ChatDocumentPanel, CHAT_MODE_OPTIONS, type ChatDocumentPanelHandle } from "@/components/course/workspace/ChatDocumentPanel";
import { SOURCES_WIDTH, STUDIO_WIDTH, useWorkspaceLayout } from "@/hooks/useWorkspaceLayout";
import { useStableCallback } from "@/hooks/useStableCallback";
import { useBackCloses } from "@/hooks/useBackCloses";
import { usePageAtRest } from "@/hooks/usePageAtRest";
import { useRetryWhenOnline } from "@/hooks/useRetryWhenOnline";
import { fetchWithEarly, startEarlyFetch } from "@/lib/early-fetch";
import { useHotkeys, useModKeyLabel } from "@/hooks/useHotkeys";
import { LAB_TOOLS, type LabToolId } from "@/lib/workspace-lab";
import { recordLastOpenedCourse } from "@/lib/dashboard/local-activity";
import { keptLessonsOwner } from "@/lib/kept-lessons";
import { keepQuickNote, readQuickNote } from "@/lib/notes/note-drafts";
import { readWorkspaceState, writeWorkspaceState, type WorkspaceReadingState } from "@/lib/reading/workspace-state";
// Global AI-content language: read at REQUEST time (getContentLanguage), so a
// plain tile click generates in the language chosen anywhere in the app — not
// only when the student opens a tile's options popover.
import { getContentLanguage, type ContentLanguage } from "@/store/useLanguageStore";
import { chooseGenerationLanguage } from "@/lib/generation-language-gate";
import type { AssistantMode } from "@/lib/assistant-modes";
import { COPILOT_MESSAGE_MAX_CHARS, type ChatMode } from "@/lib/chat-constants";
import type { CitationSourceText } from "@/lib/chat-citations";
import { ACCEPTED_FILE_TYPES } from "@/lib/constants";
import { MAX_UPLOAD_FILE_BYTES, MAX_UPLOAD_FILE_MB, MAX_UPLOAD_FILES } from "@/lib/upload-limits";
import type { UploadOptions } from "@/lib/upload-client";
import type { CurriculumYearData } from "@/types/academic";
import { StudioPanel, type SectionStatus, type TileGenerationOptions } from "@/components/course/workspace/StudioPanel";
import { StudioTileSkeleton } from "@/components/course/workspace/StudioTileSkeleton";
import { explicationReader, preloadWorkspaceReaders } from "@/components/reader/lazy-readers";
import { ReaderModeHost } from "@/components/reader/ReaderModeHost";
import { CourseReadNotice } from "@/components/course/workspace/CourseReadNotice";

// The Markdown engine (react-markdown, remark/rehype, the medical callouts, the
// citation chips, the Mermaid loader) was a large part of this page's first
// download, before the Co-pilot or the Studio could even start. The readers
// are their own chunks now (components/reader/lazy-readers.ts), requested the
// moment this page's code runs: they download while the page hydrates and its
// data loads — the course and the conversation never wait for them.
preloadWorkspaceReaders();
import { MobileWorkspaceTabBar, type MobileWorkspaceTab } from "@/components/course/workspace/MobileWorkspaceTabBar";
import { MobileStudioCards } from "@/components/course/workspace/MobileStudioCards";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useCourseChat } from "@/hooks/useCourseChat";
import type { SpokenLanguage } from "@/lib/voice/spoken-language";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";
import { useSafeAreaInsetBottom } from "@/hooks/useSafeAreaInsetBottom";
import { useTourBlocker } from "@/lib/onboarding/onboarding-context";
import { MAX_LEITNER_BOX } from "@/lib/srs";
import { MARKDOWN_COMPONENTS } from "@/lib/markdown";
import { DEMO_SECTIONS, visibleStudioSections, type DemoSectionId } from "@/lib/demo-content";
import { SLIDES_ENABLED } from "@/lib/feature-flags";
import { callLive, useLiveMarks, type LiveMark } from "@/lib/live-courses";
import { tileHalo } from "@/lib/tile-halo";
import { callDeck, useSlidesDecks, type DeckAct } from "@/lib/slides/client";
import type { DeckMark } from "@/lib/slides/types";
import { TRANSLATE_INSTRUCTION, buildQuotedChatMessage } from "@/lib/quoted-message";
import { readUnfinishedExplication, type UnfinishedExplication } from "@/lib/studio-explication-resume";
import { getInFlightGeneration, trackGeneration } from "@/lib/studio-generation-tracker";
import { PodcastGeneratingLabel } from "@/components/course/workspace/PodcastGeneratingLabel";
import { ExplicationGeneratingLabel, type ExplicationProgressView } from "@/components/course/workspace/ExplicationGeneratingLabel";
import { isFichePlanView, type FichePlanView } from "@/lib/infographic-fiche-key";
import { createClient } from "@/lib/supabase/client";
import type { CurriculumModule } from "@/types/academic";
import type { StudioCourseFull, StudioCourseSummary } from "@/types/studio-course";
import { CourseViewer, preloadCourseViewer } from "@/components/course-viewer";
import { TABLEAU_QUESTION_MAX_CHARS, type TableauSession } from "@/components/tableau/session";
import { tableauFixtureFromUrl, useTableauLauncher } from "@/components/tableau/useTableauLauncher";
import { generateId } from "@/lib/generate-id";
import { RequestDeadlineError, deadlineFor, fetchWithDeadline } from "@/lib/fetch-deadline";

/**
 * Each of these 3 is a genuinely heavy render tree (multi-mode tabs,
 * dozens of cards, a full interactive quiz engine) that most visits to this
 * page never even open — code-splitting them out of the initial bundle via
 * `next/dynamic` (rather than a static import) means their JS only downloads
 * the moment a student actually opens that specific Studio tile, with the
 * `<Suspense>` boundary around them (see the render below) showing
 * `StudioTileSkeleton` for that brief moment instead of blocking the click.
 * `ssr: false` is safe here — this whole page is already client-rendered
 * (useParams + client-only state), so there's no SSR output to lose.
 */
/**
 * Dialogs that are closed on arrival (stats, upload, command palette):
 * code-split out of the course page's initial bundle, fetched after first
 * paint instead of blocking it. The course file viewer is its own
 * self-contained, already code-split module (components/course-viewer).
 */
const CourseStatsModal = dynamic(() => import("@/components/dashboard/CourseStatsModal").then((m) => m.CourseStatsModal), { ssr: false });
const UploadModal = dynamic(() => import("@/components/dashboard/UploadModal").then((m) => m.UploadModal), { ssr: false });
const CommandPalette = dynamic(() => import("@/components/course/workspace/os/CommandPalette").then((m) => m.CommandPalette), { ssr: false });

const GastriteResumeStudio = dynamic(
  () => import("@/components/course/workspace/GastriteResumeStudio").then((m) => m.GastriteResumeStudio),
  { ssr: false }
);
const GastriteCasCliniqueStudio = dynamic(
  () => import("@/components/course/workspace/GastriteCasCliniqueStudio").then((m) => m.GastriteCasCliniqueStudio),
  { ssr: false }
);
const StudioLiveCourse = dynamic(() => import("@/components/course/workspace/live/StudioLiveCourse").then((m) => m.StudioLiveCourse), {
  ssr: false,
  loading: () => <StudioTileSkeleton />,
});
const StudioSlides = dynamic(() => import("@/components/slides/StudioSlides").then((m) => m.StudioSlides), {
  ssr: false,
  loading: () => <StudioTileSkeleton />,
});
/** 1ère année's replacement for the cas_clinique tile — a motivational essay, never a fabricated patient. See its own file for why it's a separate component from GastriteCasCliniqueStudio above. */
const ClinicalRelevanceStudio = dynamic(
  () => import("@/components/course/workspace/ClinicalRelevanceStudio").then((m) => m.ClinicalRelevanceStudio),
  { ssr: false }
);
const GastriteQcmsStudio = dynamic(
  () => import("@/components/course/workspace/GastriteQcmsStudio").then((m) => m.GastriteQcmsStudio),
  { ssr: false }
);
const InfographicViewer = dynamic(
  () => import("@/components/course/workspace/InfographicViewer").then((m) => m.InfographicViewer),
  { ssr: false }
);
const AudioPodcastViewer = dynamic(
  () => import("@/components/course/workspace/AudioPodcastViewer").then((m) => m.AudioPodcastViewer),
  { ssr: false }
);

// MedArt Lab tools — same code-splitting reasoning as the Studio tiles
// above: each is a full interactive engine most visits never open.
const ClinicalCaseSimulator = dynamic(
  () => import("@/components/course/workspace/lab/ClinicalCaseSimulator").then((m) => m.ClinicalCaseSimulator),
  { ssr: false, loading: () => <StudioTileSkeleton /> }
);
const MedicalMatrixStudio = dynamic(
  () => import("@/components/course/workspace/lab/MedicalMatrixStudio").then((m) => m.MedicalMatrixStudio),
  { ssr: false, loading: () => <StudioTileSkeleton /> }
);
const MindMapLab = dynamic(
  () => import("@/components/course/workspace/lab/MindMapLab").then((m) => m.MindMapLab),
  { ssr: false, loading: () => <StudioTileSkeleton /> }
);

/** The Explication as plain text — only if its reader's chunk could not load: never a blank pane. */
function ExplicationPlainText({ markdown }: { markdown: string }) {
  return (
    <article dir="auto" className="whitespace-pre-wrap break-words px-1 text-[15px] leading-relaxed text-foreground">
      {markdown}
    </article>
  );
}

/** One formatter for the chat's date label (toLocaleDateString builds a new one per call, on every render). */
const FR_DATE = new Intl.DateTimeFormat("fr-FR");
/** The Studio's tiles (a build-time flag): one array, so the memoized panes that receive it hold. */
const STUDIO_SECTIONS = visibleStudioSections();

/** Zen mode on a phone: how far its way out (34 px, 10 px of air on each side) lifts the Copilot's bar, whose own gap is 12 px. */
const ZEN_EXIT_LIFT = 42;
/** A lesson stays on screen this long before it is written on the phone. */
const KEEP_LESSON_AFTER_MS = 2_500;

/**
 * Reads/writes one Studio tile's value on a StudioCourseFull — the single
 * place that maps DemoSectionId ("qcm") to the course object's own field
 * name ("qcms"), mirroring app/api/studio/courses/[id]/route.ts's
 * SECTION_TO_COLUMN so the two never drift apart silently.
 */
function getSectionValue(course: StudioCourseFull, section: DemoSectionId): unknown {
  switch (section) {
    case "explication":
      return course.explication;
    case "resume":
      return course.resume;
    case "cas_clinique":
      return course.casClinique;
    case "qcm":
      return course.qcms;
    case "tableau_live":
    case "slides":
      return null;
    case "infographic":
      return course.infographicUrl;
    case "audio":
      return course.audioUrl;
  }
}

/**
 * Every real shape a generated section's value can take — one member per
 * StudioCourseFull field this function can write to. Not a per-`section`
 * discriminated match (that would need the CALLER's `resultValue`, which
 * comes from more than one generation pathway, to already be narrowed by
 * section — a larger change than this function's own scope) but still a
 * real, closed type: it rejects anything that isn't a genuine section value
 * shape, which a bare `any` did not.
 */
type StudioSectionValue =
  | StudioCourseFull["explication"]
  | StudioCourseFull["resume"]
  | StudioCourseFull["casClinique"]
  | StudioCourseFull["qcms"]
  | StudioCourseFull["exemplesAnalogies"]
  | StudioCourseFull["infographicUrl"]
  | StudioCourseFull["audioUrl"];

/** The `{success, data, error, cached}` shape /api/studio/generate actually returns — `data` stays `unknown` deliberately, since its real shape depends on which `actionType` was requested; it only becomes a `StudioSectionValue` once withSectionValue's own explicit cast is applied, at the one call site that already knows which section it is. */
interface StudioGenerateResponse {
  success: boolean;
  error?: string;
  data?: unknown;
  cached?: boolean;
}

function withSectionValue(course: StudioCourseFull, section: DemoSectionId, value: StudioSectionValue): StudioCourseFull {
  // A per-case cast is still needed here: TS narrows `section` inside each
  // branch, but has no way to correlate that with `value`'s type, since
  // `value` isn't itself a member of a union discriminated by `section` (see
  // StudioSectionValue's own comment for why — that would need the CALLER's
  // return value, which comes from more than one generation pathway, to
  // already be tagged by section). Each cast asserts exactly the single
  // field type that case writes to — narrower than the last `any` was, and
  // it's what actually catches a wrong TYPE FAMILY (e.g. a bare number, or
  // an object shape matching none of the seven real sections) at the call
  // site below, which `any` did not.
  switch (section) {
    case "explication":
      return { ...course, explication: value as StudioCourseFull["explication"] };
    case "resume":
      return { ...course, resume: value as StudioCourseFull["resume"] };
    case "cas_clinique":
      return { ...course, casClinique: value as StudioCourseFull["casClinique"] };
    case "qcm":
      return { ...course, qcms: value as StudioCourseFull["qcms"] };
    case "tableau_live":
    case "slides":
      return course;
    case "infographic":
      return { ...course, infographicUrl: value as StudioCourseFull["infographicUrl"] };
    case "audio":
      return { ...course, audioUrl: value as StudioCourseFull["audioUrl"] };
  }
}

/** Composite key for the generating-by-key Set below — course-scoped so an in-flight section on one course can never bleed into another's identically-named tile. */
function sectionKey(courseId: number, section: DemoSectionId): string {
  return `${courseId}:${section}`;
}

/**
 * Step 1 of the Studio "Infographie / Fiche de Synthèse": the sheet's plan
 * (title + six key topics, read from the course by a text model), shown as a
 * preview while step 2 draws the image. Null when the plan route can't be
 * reached or failed on its side (a 401 included: it can be a passing session
 * refresh race) — the image route then builds the plan itself. Throws only on
 * an answer the image route would give too (missing course, too little
 * content, rate limit).
 */
async function requestFichePlan(courseId: number, language: ContentLanguage): Promise<FichePlanView | null> {
  let res: Response;
  try {
    res = await fetch("/api/studio/infographic/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId, language }),
    });
  } catch {
    return null;
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok && data?.success && isFichePlanView(data.outline)) return data.outline;
  if (res.status === 429) throw new Error(buildRateLimitMessage(res));
  if (res.status === 400 || res.status === 404) {
    throw new Error(typeof data?.error === "string" ? data.error : "La génération a échoué.");
  }
  return null;
}

/**
 * Starts downloading a generated Fiche de Synthèse as soon as its URL is
 * known — before the cache-hit reveal and before InfographicViewer's chunk
 * loads — in the same CORS mode as the viewer's <img>, so it is served from
 * the browser cache when the viewer shows it.
 */
function preloadFicheImage(url: string): void {
  if (typeof Image === "undefined") return;
  requestFileLink(url).then(
    (link) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.decoding = "async";
      image.src = link;
    },
    () => undefined // The viewer asks again.
  );
}

/** Derives the plain `Set<DemoSectionId>` StudioPanel/MobileStudioCards expect, scoped to whichever course is currently active — see generatingByKey's own comment for the bug this exists to fix. */
function scopeToActiveCourse(byKey: Set<string>, activeCourseId: number | null): Set<DemoSectionId> {
  const scoped = new Set<DemoSectionId>();
  if (activeCourseId === null) return scoped;
  const prefix = `${activeCourseId}:`;
  for (const key of byKey) {
    if (key.startsWith(prefix)) scoped.add(key.slice(prefix.length) as DemoSectionId);
  }
  return scoped;
}

/**
 * Generic workspace for ANY curriculum module — this is the landing page
 * every module card in <CurriculumView> pushes to (/dashboard/module/[id]),
 * with no exception for filière/année. NotebookLM-style 3-column shell
 * (WorkspaceTopbar + ChatDocumentPanel + StudioPanel) — UNCHANGED shared
 * components; only this page's own state/handlers are real.
 *
 * Golden Standard Part 2 (Auto-Save + Multi-Cours): every uploaded course is
 * a real row in Supabase's `studio_courses` table (app/api/studio/courses/*),
 * not just in-memory state. Uploading a course creates a row; opening a
 * Studio tile generates + immediately PATCHes that section's content back to
 * its row; switching the active course in the sidebar loads whatever is
 * already saved instead of ever regenerating it. Each Studio tile is
 * rendered through the EXACT same luxurious components Pleurésie/Gastrite
 * use (GastriteResumeStudio, GastriteCasCliniqueStudio, GastriteQcmsStudio in
 * preview mode) for résumé/cas clinique/QCM, never a bespoke Markdown
 * renderer.
 */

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

// React.memo — the caller (ModuleWorkspacePage below) passes every handler
// prop here as a useCallback-stabilized reference specifically so this skips
// re-rendering on unrelated state changes (a chat-input keystroke, a note
// being typed) instead of re-rendering the whole source list + its dropdown
// menus on every one of them.
const ModuleSourcesPanel = memo(function ModuleSourcesPanel({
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
  /** Desktop-only icon rail, mirroring StudioPanel's own collapse — see this page's isSourcesCollapsed. Ignored on the mobile variant (its own tab bar already IS the collapse). */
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

export default function ModuleWorkspacePage() {
  const params = useParams<{ id: string }>();
  const moduleId = Number(params.id);
  const { language } = useLanguage();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const { toast } = useToast();
  const supabase = useMemo(() => createClient(), []);
  /**
   * The Cas Clinique tile's own year-based adaptation (both its label and
   * its AI prompt/schema, resolveCasCliniqueSystemPrompt/resolveStudioSchema
   * in app/api/studio/generate/route.ts) keys off exactly this value — every
   * other Studio tile ignores it entirely. `null` for a student with no
   * curriculum profile yet, or whose year is neither 1 nor 2, falls through
   * to the standard "Cas Cliniques" behavior.
   */
  const { curriculumProfile, user: authUser } = useAuth();
  const studyYear = curriculumProfile?.academicYear?.level ?? null;

  const [module, setModule] = useState<CurriculumModule | null>(null);
  const [loading, setLoading] = useState(true);
  /** The server answered: this module does not exist. */
  const [notFound, setNotFound] = useState(false);
  /** The request itself failed (network, server): said as such and asked for again, never « introuvable ». */
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const retryLoad = useCallback(() => setLoadAttempt((n) => n + 1), []);
  useRetryWhenOnline(loadFailed, retryLoad);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    setLoadFailed(false);

    fetch(`/api/curriculum/modules/${params.id}`)
      .then(async (res) => {
        if (res.status === 404 || res.status === 400) return null;
        if (!res.ok) throw new Error("module unreadable");
        const body = await res.json();
        return body.module as CurriculumModule;
      })
      .then((mod) => {
        if (cancelled) return;
        if (mod) setModule(mod);
        else setNotFound(true);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [params.id, loadAttempt]);

  // NotebookLM-mobile redesign: below md, the 3-column desktop shell is
  // replaced entirely by a single-view-at-a-time tabbed layout (bottom nav —
  // see MobileWorkspaceTabBar). `useMediaQuery` (rather than pure CSS
  // `hidden md:flex`) picks ONE of the two branches to actually mount, so a
  // phone never pays the cost of a hidden desktop ChatDocumentPanel instance
  // sitting in the DOM (and vice versa on desktop).
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [mobileTab, setMobileTab] = useState<MobileWorkspaceTab>("chat");

  // Mobile keyboard handling for the Chat tab — same two-part fix already
  // proven on app/dashboard/(shell)/assistant/page.tsx (this page renders its
  // own standalone shell instead of the dashboard (shell) layout, so it never
  // got either half of that fix "for free"):
  //  1. useKeyboardInset() — iOS Safari doesn't shrink `h-dvh` for the
  //     on-screen keyboard at all, so without this the keyboard simply
  //     overlaid the bottom of the page with nothing reflowing underneath it.
  //     Applied as bottom padding on the mobile column below (see its own
  //     comment for why padding, not a replacement height).
  //  2. isMobileChatInputFocused — hides MobileWorkspaceTabBar the instant
  //     the composer is focused (mirroring MobileBottomNav's identical
  //     focus-driven hide in the shell layout), so the tab bar never sits
  //     uselessly underneath the keyboard and the composer gets the reclaimed
  //     space instead.
  const keyboardInset = useKeyboardInset();
  const [isMobileChatInputFocused, setIsMobileChatInputFocused] = useState(false);
  // The phone tab bar is a glass sheet laid over the panes (MobileWorkspaceTabBar):
  // its measured height is reserved below the Sources/Studio panes and lifts
  // the chat's composer, and it slides away while the student reads down
  // the chat (onReadingScroll), back as soon as they scroll up.
  const [tabBarHeight, setTabBarHeight] = useState(0);
  const [isTabBarScrollHidden, setIsTabBarScrollHidden] = useState(false);
  const safeAreaBottom = useSafeAreaInsetBottom();
  const handleChatReadingScroll = useCallback((direction: "up" | "down") => setIsTabBarScrollHidden(direction === "down"), []);
  // Measured whenever the bar mounts (it doesn't while the page loads), then on every resize.
  const tabBarObserverRef = useRef<ResizeObserver | null>(null);
  const setTabBarNode = useCallback((node: HTMLElement | null) => {
    tabBarObserverRef.current?.disconnect();
    tabBarObserverRef.current = null;
    if (!node) return;
    const measure = () => setTabBarHeight(node.offsetHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    tabBarObserverRef.current = new ResizeObserver(measure);
    tabBarObserverRef.current.observe(node);
  }, []);

  const chatPanelRef = useRef<ChatDocumentPanelHandle>(null);
  const [isSplitScreen, setIsSplitScreen] = useState(false);

  // --- MedArt OS shell state ---------------------------------------------
  const router = useRouter();
  const { setTheme } = useTheme();
  const modKey = useModKeyLabel();
  const { layout, resizeSources, resizeStudio, resetSources, resetStudio, setDensity } = useWorkspaceLayout();
  const isCompact = layout.density === "compact";
  /** Zen / Focus mode: only the co-pilot stays on screen (Sources and Studio hidden). */
  const [isZen, setIsZen] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [chatMode, setChatMode] = useState<ChatMode>("standard");
  const [openedLabTool, setOpenedLabTool] = useState<LabToolId | null>(null);
  const [noteTitle, setNoteTitle] = useState("");
  /** Notes in "Mes notes" tied to this module — null until the first fetch lands. */
  const [notesCount, setNotesCount] = useState<number | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  /** Bumped whenever courseCacheRef gains a row outside a state update (background fetches), so memos reading the cache recompute. */
  const [cacheVersion, setCacheVersion] = useState(0);
  const [uploadsInFlight, setUploadsInFlight] = useState(0);
  const [uploadRequestNonce, setUploadRequestNonce] = useState(0);
  const [paletteModules, setPaletteModules] = useState<{ id: number; title: string }[] | null>(null);

  // The answer mode is a per-student habit, not a per-visit one.
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("medart:chat-mode");
      if (stored && CHAT_MODE_OPTIONS.some((option) => option.id === stored)) setChatMode(stored as ChatMode);
    } catch {
      // Storage blocked — the default mode is fine.
    }
  }, []);

  const handleChatModeChange = useCallback((mode: ChatMode) => {
    setChatMode(mode);
    try {
      window.localStorage.setItem("medart:chat-mode", mode);
    } catch {
      // Storage blocked — the mode still applies for this visit.
    }
  }, []);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  /** Total notes in "Mes notes", read from the server — never guessed client-side (a save may append to an existing module note rather than create one). */
  const refreshNotesCount = useCallback(async () => {
    try {
      // Count only (app/api/notes ?count=1): never the notes' contents, just for a badge.
      const res = await fetch("/api/notes?count=1");
      const data = (await res.json().catch(() => null)) as { success?: boolean; count?: unknown } | null;
      if (res.ok && data?.success && typeof data.count === "number") setNotesCount(data.count);
    } catch {
      // The counter simply keeps its last value (or stays hidden).
    }
  }, []);

  useEffect(() => {
    void refreshNotesCount();
  }, [refreshNotesCount]);

  const [openedSection, setOpenedSection] = useState<DemoSectionId | null>(null);
  /** Read by a generation finishing in the background (the Fiche de Synthèse "ready" toast). */
  const openedSectionRef = useRef<DemoSectionId | null>(null);
  openedSectionRef.current = openedSection;
  const [isNoteOpen, setIsNoteOpen] = useState(false);
  const [noteContent, setNoteContent] = useState("");
  const [isSavingNote, setIsSavingNote] = useState(false);
  // Kept on this device until it is saved or thrown away: leaving the module or closing the app never erases it.
  const quickNoteOfRef = useRef<number | null>(null);
  useEffect(() => {
    if (!authUser?.id || !Number.isFinite(moduleId)) return;
    const kept = readQuickNote(authUser.id, moduleId);
    if (kept) {
      setNoteTitle((title) => title || kept.title);
      setNoteContent((content) => content || kept.content);
    }
    quickNoteOfRef.current = moduleId;
  }, [authUser?.id, moduleId]);
  const quickNoteWrittenRef = useRef(false);
  useEffect(() => {
    if (!authUser?.id || quickNoteOfRef.current !== moduleId) return;
    // Nothing was written yet on this visit: an empty editor must not erase what is being read back.
    if (!noteContent && !quickNoteWrittenRef.current) return;
    quickNoteWrittenRef.current = true;
    keepQuickNote(authUser.id, moduleId, { title: noteTitle, content: noteContent });
  }, [authUser?.id, moduleId, noteTitle, noteContent]);

  // Golden Standard Part 2: every course is a real Supabase row
  // (studio_courses, see app/api/studio/courses/*) — `courses` is the
  // lightweight sidebar list, `activeCourse` is the full row for whichever
  // one is currently open (fetched on demand, not all at once).
  const [courses, setCourses] = useState<StudioCourseSummary[]>([]);
  /** The list could not be read: an empty sidebar would look like lost courses. */
  const [coursesFailed, setCoursesFailed] = useState(false);
  const [coursesAttempt, setCoursesAttempt] = useState(0);
  const retryCourses = useCallback(() => setCoursesAttempt((n) => n + 1), []);
  useRetryWhenOnline(coursesFailed, retryCourses);
  const [activeCourse, setActiveCourse] = useState<StudioCourseFull | null>(null);
  // Mirrors StudioPanel's own internal collapse toggle purely so this page's
  // fixed-width <aside> wrapper (which StudioPanel doesn't own) can shrink in
  // lockstep — see StudioPanel's onCollapsedChange doc comment.
  const [isStudioCollapsed, setIsStudioCollapsed] = useState(false);
  // Sources' own icon-rail collapse (Point 1) — same "shrink the fixed-width
  // <aside> to w-20" mechanism Studio already had, so Chat's flex-1 middle
  // section naturally reclaims the freed width with zero grid changes.
  const [isSourcesCollapsed, setIsSourcesCollapsed] = useState(false);
  useEffect(() => {
    if (window.innerWidth < 1024) setIsSourcesCollapsed(true);
  }, []);
  // Multi-select CHAT-CONTEXT sources (Point 2) — deliberately independent
  // of `activeCourse` (which course's Studio tiles are showing): a student
  // can check several sources into the Chat's context without "opening"
  // every one of them in Studio. Seeded with the active course whenever it
  // changes (see the effect below `handleSelectCourse`) so the pre-existing
  // single-course behavior still feels continuous by default.
  const [selectedSourceIds, setSelectedSourceIds] = useState<Set<number>>(() => new Set());
  // Client-side cache of every full course row fetched this page visit,
  // keyed by id — switching back to a course you already opened is instant
  // (no network roundtrip), and every place that mutates `activeCourse`
  // (generate, a fresh upload) mirrors its result in here too so
  // a later cache hit is never stale. A plain ref (not state) since writing
  // to it must never itself trigger a re-render — only `activeCourse` does.
  const courseCacheRef = useRef<Map<number, StudioCourseFull>>(new Map());
  const [isSwitchingCourse, setIsSwitchingCourse] = useState(false);
  // A Set, not a single DemoSectionId — a student can now generate
  // several Studio sections concurrently (e.g. click Résumé, then Cas
  // Clinique, without waiting for the first to finish) instead of every
  // OTHER tile's click being silently ignored while one is in flight. The
  // backend already handles each /api/studio/generate call as its own
  // independent, stateless request — this was purely a client-side
  // single-value bottleneck, not a real backend constraint.
  //
  // Keyed by `${courseId}:${sectionId}` (sectionKey below), NOT by bare
  // section id — a real, reported bug: with a bare-section-id Set, starting
  // "Résumé" on Course A then switching to Course B (before it finished)
  // made Course B's OWN "Résumé" tile show as generating too (same section
  // id, no course scoping at all), and could even silently swallow a click
  // on Course B's "Résumé" — `if (generatingSections.has(id)) return;` saw
  // the id as already "generating" globally and did nothing. `generatingSections`
  // below is the derived, ACTIVE-course-scoped view StudioPanel/MobileStudioCards
  // actually consume — their own Set<DemoSectionId> contract is unchanged,
  // only this page's bookkeeping became course-aware.
  const [generatingByKey, setGeneratingByKey] = useState<Set<string>>(() => new Set());
  const activeCourseIdForSections = activeCourse?.id ?? null;
  const generatingSections = useMemo(() => scopeToActiveCourse(generatingByKey, activeCourseIdForSections), [generatingByKey, activeCourseIdForSections]);
  // Live per-part progress for the multi-request Explication pipeline — see
  // the onProgress call site below for why surfacing this matters.
  const [explicationProgress, setExplicationProgress] = useState<ExplicationProgressView | null>(null);
  // The open course's Explication when it is not finished, for its tile: it
  // waits for the connection, or an earlier run stopped with parts already
  // written (read again from this device whenever a run ends).
  const isWritingExplication = generatingSections.has("explication");
  const [stoppedExplication, setStoppedExplication] = useState<UnfinishedExplication | null>(null);
  useEffect(() => {
    setStoppedExplication(activeCourseIdForSections === null || isWritingExplication ? null : readUnfinishedExplication(activeCourseIdForSections));
  }, [activeCourseIdForSections, isWritingExplication]);
  const hasExplication = Boolean(activeCourse?.explication);
  const unfinishedExplication = useMemo(() => {
    if (isWritingExplication) {
      const progress = explicationProgress?.courseId === activeCourseIdForSections ? explicationProgress : null;
      return progress?.waitingForConnection ? { completedParts: progress.completedParts, totalParts: progress.totalParts, waiting: true } : null;
    }
    return stoppedExplication && !hasExplication ? { ...stoppedExplication, waiting: false } : null;
  }, [isWritingExplication, explicationProgress, activeCourseIdForSections, stoppedExplication, hasExplication]);
  // Infographie / Fiche de Synthèse: each course's plan (step 1), previewed
  // while its image is drawn (step 2).
  const [fichePlans, setFichePlans] = useState<Record<number, FichePlanView>>({});
  /** When each course's Fiche de Synthèse generation started — the preview's elapsed time survives switching tiles. */
  const [ficheStartedAt, setFicheStartedAt] = useState<Record<number, number>>({});
  // "Afficher le cours" — the self-contained CourseViewer module, decoupled
  // from the isSplitScreen/studioPanel system entirely, showing whichever
  // course's file was requested from the Sources list.
  const [fileViewerCourse, setFileViewerCourse] = useState<StudioCourseFull | null>(null);
  // Marks the state updates that swap in a heavy detail pane (a freshly
  // switched-to course, or a just-opened Studio tile rendering
  // GastriteQcmsStudio's 30+ interactive questions) as non-urgent, so React
  // keeps the click responsive and the CURRENT view visible/interactive
  // instead of the update blocking the main thread synchronously.
  const [, startNavTransition] = useTransition();

  // studio_courses has no matching row in the `courses` table the shared
  // chat endpoint normally looks slugs up against — this slug only ever
  // needs to be a stable, unique key for course_chat_history and the
  // semantic cache, so a synthetic one works fine. Course context itself is
  // sent inline via sendChatMessage's `sourceText` option below instead of
  // relying on that (nonexistent) DB lookup.
  // Whichever course is opened becomes part of the Chat's context by
  // default — matches the single-source behavior this page always had,
  // while never un-checking a source the student already added on top.
  useEffect(() => {
    if (!activeCourse) return;
    setSelectedSourceIds((prev) => (prev.has(activeCourse.id) ? prev : new Set(prev).add(activeCourse.id)));
    // Deliberately keyed on the id only — re-running on every activeCourse
    // CONTENT update (a generation landing, a cache refresh) would be
    // wasted work, since only a genuine course SWITCH should ever seed a
    // new id into the selection. Same pattern as this file's other
    // id-scoped effects (e.g. the generation-tracker reconciliation below).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCourse?.id]);

  const courseChatSlug = activeCourse ? `studio-course-${activeCourse.id}` : undefined;
  // Sent with every chat turn: the checked sources become the server-side
  // RAG context (ownership-checked there), `structured` turns on the medical
  // callouts + verifiable citations this page renders.
  const chatRequestExtras = useMemo(
    () => ({ mode: chatMode, sourceCourseIds: Array.from(selectedSourceIds), structured: true }),
    [chatMode, selectedSourceIds]
  );
  const {
    chatMessages,
    chatInput,
    setChatInput,
    // From send until the reply is whole: the guard against a second overlapping request.
    isStreaming: isChatBusy,
    risingId: risingQuestionId,
    sendChatMessage,
    stop: stopReply,
    regenerateFrom,
    clearMessages,
    historyReady: isChatHistoryReady,
    earlier: earlierMessages,
    loadEarlier,
    appendMessages,
    sentAttachment,
  } = useCourseChat(courseChatSlug, chatRequestExtras, {
    course: activeCourse?.title,
    path: activeCourse ? `/dashboard/module/${moduleId}?course=${activeCourse.id}` : undefined,
  });
  /**
   * The files staged with the next message (the composer's tray, shared with
   * the MedArt Copilot): up to five images downsized here, a PDF uploaded to
   * the student's own storage folder (the Co-pilot reads it there), or an
   * audio note. A removal outdates a preparation still running.
   */
  const attachments = useCopilotAttachments((title, description) => toast({ variant: "error", title, description }));

  // Mode Tableau (components/tableau) from the Co-pilot's "+": the lesson reads
  // the same checked sources as the chat, and once it has at least one beat its
  // question and narration join this course's conversation (the lesson route
  // saved both in course_chat_history) — unless the student switched course meanwhile.
  const courseChatSlugRef = useRef(courseChatSlug);
  courseChatSlugRef.current = courseChatSlug;
  const recordTableauLesson = useCallback(
    (session: TableauSession, context: { slug: string; question: string; userMessageId: string; replyId: string }) => {
      const meta = session.meta;
      if (!meta || session.beats.length === 0 || courseChatSlugRef.current !== context.slug) return;
      // Should its code not come (network lost), the conversation has both at its next opening: the lesson route saved them.
      void loadTableauNarration().then(({ buildNarrationMarkdown }) => {
        if (courseChatSlugRef.current !== context.slug) return;
        const narration = buildNarrationMarkdown({ title: meta.title, outline: meta.outline, beats: session.beats }, [], session.language);
        appendMessages([
          { id: context.userMessageId, role: "user", content: context.question, tableau: {} },
          { id: context.replyId, role: "assistant", content: narration, tableau: { title: meta.title, replayKey: session.key } },
        ]);
      }, () => undefined);
    },
    [appendMessages]
  );
  const tableau = useTableauLauncher<{ slug: string; question: string; userMessageId: string; replyId: string }>({ onRecord: recordTableauLesson });

  // A cleared, switched or not-yet-loaded conversation starts with the phone tab bar in view.
  useEffect(() => {
    if (chatMessages.length === 0) setIsTabBarScrollHidden(false);
  }, [chatMessages.length]);

  useEffect(() => {
    if (!Number.isFinite(moduleId)) return;
    let cancelled = false;
    setCoursesFailed(false);

    fetch(`/api/studio/courses?moduleId=${moduleId}`)
      .then((res) => res.json())
      .then((body) => {
        if (cancelled) return;
        if (!body.success || !Array.isArray(body.courses)) throw new Error("courses unreadable");
        setCourses(body.courses);
      })
      .catch(() => {
        // The student can still upload, but is told that the list is missing, not empty.
        if (!cancelled) setCoursesFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [moduleId, coursesAttempt]);

  // Real QCM mastery (qcm_attempts, aggregated in Postgres by the
  // course_mastery function — see app/api/srs/course-mastery/route.ts). That
  // function groups purely by course_slug with no join to any courses table,
  // so it already covers this page's `studio-course-{id}` slugs the moment
  // real attempts exist for them. Fetched once per module visit, same
  // pattern as the dashboard's own courseMastery fetch.
  const [courseMastery, setCourseMastery] = useState<
    { course_slug: string; mastery_pct: number; avg_leitner_box: number | null }[]
  >([]);

  useEffect(() => {
    fetch("/api/srs/course-mastery")
      .then((res) => res.json())
      .then((data) => setCourseMastery(data.mastery ?? []))
      .catch(() => setCourseMastery([]));
  }, [moduleId]);

  const courseMasteryBySlug = useMemo(() => {
    const map = new Map<string, { qcmSuccessPct: number; srsMasteryPct: number }>();
    for (const row of courseMastery) {
      const srsMasteryPct =
        row.avg_leitner_box != null ? Math.max(0, Math.min(100, ((row.avg_leitner_box - 1) / (MAX_LEITNER_BOX - 1)) * 100)) : 0;
      map.set(row.course_slug, { qcmSuccessPct: row.mastery_pct, srsMasteryPct });
    }
    return map;
  }, [courseMastery]);

  // Real, already-fetched QCM mastery for the active course's own tile (see
  // StudioPanel/MobileStudioCards' own sectionMasteryPct doc comment) — never
  // fabricated: a course with no course_mastery row yet (courseMasteryBySlug
  // has no entry) simply passes undefined, so the tile keeps its plain dot.
  const activeCourseMastery = activeCourse ? courseMasteryBySlug.get(`studio-course-${activeCourse.id}`) : undefined;
  // Memoized: a new object on every render would re-render the memoized StudioPanel on each keystroke.
  const sectionMasteryPct = useMemo(
    () => (activeCourseMastery ? { qcm: Math.round(activeCourseMastery.qcmSuccessPct) } : undefined),
    [activeCourseMastery]
  );

  const today = FR_DATE.format(new Date());
  const openedSectionLabel = openedSection ? getSectionLabel(openedSection, language, studyYear) : "";
  const moduleTitle = module?.title ?? "Module";

  /** Applies a newly-created course to sidebar/active state — shared by both the file and pasted-text creation paths below. useCallback with empty deps: only ever touches stable setState dispatchers and the stable courseCacheRef, so this reference never changes across the component's lifetime. */
  const applyCreatedCourse = useCallback((created: StudioCourseSummary, rawText: string, sourceFileUrl: string | null) => {
    setCourses((prev) => [...prev, created]); // appended at the bottom — matches the sidebar's oldest-first order
    const fullCourse: StudioCourseFull = {
      id: created.id,
      title: created.title,
      rawText,
      explication: null,
      resume: null,
      casClinique: null,
      qcms: null,
      exemplesAnalogies: null,
      sourceFileUrl,
      updatedAt: created.createdAt,
      infographicUrl: null,
      audioUrl: null,
    };
    courseCacheRef.current.set(created.id, fullCourse);
    setActiveCourse(fullCourse);
    setOpenedSection(null);
  }, []);

  /** Returns the new course's id (as a string, matching UploadModal's generic contract) or throws — UploadModal shows the thrown message inline instead of a toast, so the student sees exactly why an upload failed without losing the dialog. useCallback so ModuleSourcesPanel's React.memo isn't defeated by a fresh reference every render. */
  const handleFileSelected = useCallback(async (file: File, options?: UploadOptions): Promise<string> => {
    // Direct-to-storage upload (lib/upload-client.ts) — the file bytes go
    // straight to Supabase Storage, never through this Next.js server, and
    // passing `moduleId` here has the server create the studio_courses row
    // in the SAME request that extracts the text (see /api/upload/finalize's
    // own comment) instead of sending a potentially huge extracted-text
    // payload back to the browser only to immediately POST it again to
    // /api/studio/courses — both are what actually fix large course PDFs
    // failing to upload (Vercel's ~4.5 MB request-body ceiling applies to
    // every Node Function regardless of any size limit this app's own code
    // declares, in EITHER direction of a client-initiated request).
    const { uploadDocumentDirect } = await loadUploads();
    const uploaded = await uploadDocumentDirect(file, moduleId, options);
    if (!uploaded.course) throw new Error("La création du cours a échoué.");

    applyCreatedCourse(uploaded.course, uploaded.text, uploaded.fileUrl);
    toast({ variant: "success", title: tModulePage("toastSourceAdded", language), description: `${file.name} a été importé et sauvegardé.` });
    return String(uploaded.course.id);
  }, [moduleId, applyCreatedCourse, toast, language]);

  /** Explicit OCR retry after handleFileSelected throws lib/upload-client.ts's OcrSuggestedError (a scanned PDF with no real text layer) — a real, billed OpenRouter call, only ever triggered by the student's own click on UploadModal's "Essayer l'OCR" action, never automatically. */
  const handleOcrRetry = useCallback(async (path: string, fileName: string): Promise<string> => {
    const { retryUploadWithOcr } = await loadUploads();
    const uploaded = await retryUploadWithOcr(path, fileName, moduleId);
    if (!uploaded.course) throw new Error("La création du cours a échoué.");

    applyCreatedCourse(uploaded.course, uploaded.text, uploaded.fileUrl);
    toast({ variant: "success", title: tModulePage("toastSourceAdded", language), description: `${fileName} a été importé (OCR) et sauvegardé.` });
    return String(uploaded.course.id);
  }, [moduleId, applyCreatedCourse, toast, language]);

  /** "Texte brut" tab of the unified Add-sources modal — skips /api/upload entirely (no file to extract from) and creates the course directly from the pasted text. */
  const handleTextSubmitted = useCallback(async (text: string, title: string): Promise<string> => {
    const createRes = await fetch("/api/studio/courses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ moduleId, title: title.trim() || "Cours (texte collé)", rawText: text }),
    });
    const createData = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !createData.success) throw new Error(createData?.error ?? "La création du cours a échoué.");

    const created: StudioCourseSummary = createData.course;
    applyCreatedCourse(created, text, null);
    toast({ variant: "success", title: tModulePage("toastSourceAdded", language), description: `${created.title} a été ajouté.` });
    return String(created.id);
  }, [moduleId, applyCreatedCourse, toast, language]);

  /**
   * Context switching: clears the detail pane immediately (the Studio must
   * show nothing from the previous course while the new one loads) and
   * loads whatever this course already has saved — instant if it was fully
   * generated before, since nothing here ever re-calls the AI for content
   * that already exists.
   */
  /** Returns the loaded course (or the already-active one, or null on failure) — handleShowCourseFile below needs the freshly-loaded row immediately, not just the fire-and-forget state update. useCallback (dep on the full `activeCourse` object, not just its id, so the early-return path is never stale) so ModuleSourcesPanel's React.memo isn't defeated by a fresh reference every render. */
  const handleSelectCourse = useCallback(async (courseId: number): Promise<StudioCourseFull | null> => {
    if (courseId === activeCourse?.id) return activeCourse;

    startNavTransition(() => setOpenedSection(null));

    // Cache hit — this course was already fully loaded once this page visit
    // (kept in sync by every mutation site: generate, upload).
    // Switching back to it is then a pure state update, zero network
    // roundtrip, so it never needs the "Chargement du cours..." spinner.
    const cached = courseCacheRef.current.get(courseId);
    if (cached) {
      startNavTransition(() => setActiveCourse(cached));
      return cached;
    }

    setIsSwitchingCourse(true);
    try {
      // Often already on its way: requested at mount when this is the course being reopened (see the early-fetch effect).
      const res = await fetchWithEarly(`/api/studio/courses/${courseId}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data?.error ?? "Impossible de charger ce cours.");
      courseCacheRef.current.set(courseId, data.course);
      startNavTransition(() => setActiveCourse(data.course));
      return data.course as StudioCourseFull;
    } catch (error) {
      const kept = await import("@/lib/offline-lessons").then((lessons) => lessons.keptLessonAddress(courseId)).catch(() => null);
      toast({
        variant: "error",
        title: tModulePage("toastLoadFailed", language),
        description: error instanceof Error ? error.message : "Erreur inconnue.",
        action: kept ? { label: tModulePage("readSavedLesson", language), onClick: () => window.location.assign(kept) } : undefined,
      });
      return null;
    } finally {
      setIsSwitchingCourse(false);
    }
  }, [activeCourse, toast, language]);

  /**
   * Silent background refresh — reads this course fresh from Supabase and
   * updates cache/activeCourse if it's still the one on screen, with no
   * loading spinner and no error toast (unlike handleSelectCourse above,
   * this is never a direct student action; a transient failure here just
   * means the student sees the result on their NEXT manual refresh/switch
   * instead of instantly, not a broken experience worth interrupting them
   * over). Used by the tracker-reconciliation effect below to pick up a
   * generation that finished after THIS page (re)mounted, kept
   * running by a previous, since-unmounted instance.
   */
  const refreshCourseFromServer = useCallback(async (courseId: number) => {
    try {
      const res = await fetch(`/api/studio/courses/${courseId}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) return;
      courseCacheRef.current.set(courseId, data.course);
      setActiveCourse((prev) => (prev && prev.id === courseId ? data.course : prev));
    } catch {
      // Best-effort — see this function's own comment.
    }
  }, []);

  // Matches the Pleurésie "Golden Standard" flow, using StudioPanel's
  // contract (generatingSections + getSectionStatus drive the list row;
  // openedSection drives the detail pane — generatingSections is now a Set,
  // so several tiles can each show their own spinner concurrently instead
  // of only one at a time) — StudioPanel calls this same onItemClick for
  // BOTH a grid tile and a "recent generations" list row, so the three
  // cases below are distinguished purely by this page's own state, never by
  // touching the component:
  //  1. Not generated yet, nothing in flight for THIS id -> start
  //     generating (a different id already generating no longer blocks
  //     this). Do NOT open the detail pane: StudioPanel already surfaces
  //     this as a spinning row in its own "recent generations" list purely
  //     because generatingSections.has(id), with no code needed here for
  //     that part.
  //  2. Already generated -> THIS click (on the now-ready list row, or on
  //     the grid tile again) is what opens the detail pane full-screen.
  //  3. Currently generating (a click on the spinning list row, or a second
  //     click before it resolves) -> ignored, nothing to open yet.
  // Wrapped in useCallback (not a plain function statement) specifically so
  // MobileStudioCards' React.memo actually holds: without a stable identity
  // here, every unrelated parent re-render (a chat-input keystroke, a typing
  // indicator toggling) would recreate this function and force the memoized
  // card grid to re-render right along with it.
  const handleStudioItemClick = useCallback(async (id: DemoSectionId, options?: TileGenerationOptions) => {
    if (!activeCourse) {
      toast(
        coursesFailed
          ? { variant: "warning", title: tModulePage("toastLoadFailed", language), description: tModulePage("coursesLoadFailed", language) }
          : {
              variant: "info",
              title: "Ajoute une source",
              description: "Importe d'abord un PDF dans Sources pour générer ce contenu.",
            }
      );
      return;
    }

    // Cours au Tableau Live: nothing to generate up front — its own panel
    // launches the board (one generation per course, replays free). Slides:
    // the same, its panel creates and opens the course's presentation.
    if (id === "tableau_live" || id === "slides") {
      startNavTransition(() => setOpenedSection(id));
      return;
    }

    // Every Studio section is independently generatable — the earlier
    // "Explication Ultra-Détaillée required first" gate (product decision,
    // now reversed) was removed by explicit request after real students hit
    // it as a hard blocker on mobile. lockedSections is no longer passed to
    // StudioPanel/MobileStudioCards for the matching visual-lock removal.
    if (getSectionValue(activeCourse, id)) {
      startNavTransition(() => setOpenedSection(id));
      return;
    }

    // Only THIS id's own spinner, on THIS course, blocks a re-click on
    // itself — a different tile (or the same tile on a DIFFERENT course)
    // already generating no longer blocks a new one from starting.
    if (generatingSections.has(id)) return;
    // "Which language?" before a plain tile click generates (lib/generation-language-gate.ts).
    // The options menu already carries an explicit choice (language, or a podcast dialect): no
    // second question. Dismissing the dialog generates nothing and charges nothing.
    if (!options) {
      // Parts already written only go on in their own language: said before the choice, which stays the student's.
      const written = id === "explication" ? readUnfinishedExplication(activeCourse.id) : null;
      const note = written ? tStudio(written.language === "en" ? "continueInEnglish" : "continueInFrench", language) : undefined;
      const chosen = await chooseGenerationLanguage(getSectionLabel(id, language, studyYear), note);
      if (!chosen) return;
      // The podcast keeps its own dialect logic, which reads the global language the pick just set.
      if (id !== "audio") options = { language: chosen };
    }

    const courseId = activeCourse.id;
    const key = sectionKey(courseId, id);

    setGeneratingByKey((prev) => new Set(prev).add(key));
    // The Fiche de Synthèse opens at once on its live preview (its plan, then
    // the finished sheet) rather than leaving a spinner on its tile.
    if (id === "infographic") startNavTransition(() => setOpenedSection(id));

    // Wrapped in its own promise, registered with trackGeneration BEFORE
    // being awaited — this is what survives a navigation away from this
    // page (see lib/studio-generation-tracker.ts's own header comment for
    // the real bug this fixes: the request itself was NEVER actually
    // aborted by SPA navigation, only this component's OWN knowledge that
    // it was running, which risked a student re-clicking and paying for a
    // second real generation). The promise never rejects (the catch below
    // handles its own error, no rethrow) — nothing outside this function
    // needs to react to a rejection, only to "has it settled yet".
    const generationPromise = (async () => {
      try {
        // "infographic" and "audio" are NOT among the 5 JSON sections (see
        // lib/demo-content.ts's JsonSectionId comment) — each calls its own
        // dedicated route (image/audio response, its own cross-student cache
        // table, no studio_courses column to save into) instead of
        // postStudioGenerate below. All three branches converge back onto
        // the exact same withSectionValue/cache-update/UX-illusion handling
        // immediately after, so the surrounding spinner/tracker machinery
        // stays identical for every tile.
        let resultValue: unknown;
        let cached: boolean;

        if (id === "infographic") {
          // Fiche de Synthèse, in two steps: the plan (a text model reads the
          // course — free Omni first, ultra-cheap fallback), previewed while
          // the image model draws the sheet from it.
          setFicheStartedAt((prev) => ({ ...prev, [courseId]: Date.now() }));
          const ficheLanguage = options?.language ?? getContentLanguage();
          const plan = await requestFichePlan(courseId, ficheLanguage);
          if (plan) setFichePlans((prev) => ({ ...prev, [courseId]: plan }));
          const res = await fetch("/api/studio/infographic", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ courseId, language: ficheLanguage }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success) {
            throw new Error(res.status === 429 ? buildRateLimitMessage(res) : data?.error ?? "La génération a échoué.");
          }
          resultValue = data.imageUrl;
          cached = Boolean(data.cached);
          // The image starts downloading NOW, while the reveal below plays and
          // the viewer's chunk loads — it is on screen the moment the viewer is.
          if (typeof data.imageUrl === "string") preloadFicheImage(data.imageUrl);
        } else if (id === "audio") {
          // Same dedicated-route pattern as "infographic" above —
          // a single narrated episode (studio_podcast_cache), never routed
          // through postStudioGenerate. Real latency is the highest of any
          // Studio tile (a script-writing call plus one streamed audio
          // narration, ~1-4 min total). Uses postJsonWithHeartbeat — the
          // route streams a heartbeat over one held-open connection while it
          // works (see that route's own header comment for why this, not a
          // background-job/poll design, is the architecture actually proven
          // reliable this session: a live diagnostic proved a real
          // OpenRouter call run via `waitUntil` can hang for 450+ seconds
          // and never resolve, while the same call directly awaited in the
          // foreground completes reliably).
          // postJsonWithHeartbeat never throws — every outcome carries a
          // `diagnostic` string naming concretely what happened (see
          // lib/heartbeat-fetch.ts's own comment), appended below so a
          // failure toast is actual forensic evidence, not another bare
          // "échec de génération".
          const outcome = await postJsonWithHeartbeat("/api/studio/podcast", { courseId, dialect: options?.dialect ?? (getContentLanguage() === "en" ? "en" : undefined) }, 320_000);
          if (!outcome.ok || outcome.data.success !== true) {
            const baseError =
              outcome.status === 429
                ? buildRateLimitMessageFromSeconds(outcome.retryAfterSeconds)
                : typeof outcome.data.error === "string"
                  ? outcome.data.error
                  : "La génération a échoué.";
            throw new Error(`${baseError} [${outcome.diagnostic}]`);
          }
          resultValue = outcome.data.audioUrl;
          cached = Boolean(outcome.data.cached);
        } else if (id === "explication") {
          // Client-driven, multi-request pipeline — see
          // lib/studio-explication-client.ts's own header comment. Replaces
          // a single postStudioGenerate call: a multi-minute "ultra-détaillée"
          // generation could not reliably survive one HTTP
          // request/serverless invocation against Vercel's real duration
          // ceiling (the actual cause of repeated "échec de génération" +
          // truncation reported in production). Retries happen per-part,
          // automatically, inside generateExplicationInParts — a toast here
          // only fires on genuine, fully-exhausted failure.
          // onProgress is what makes the per-part retry/subdivision recovery
          // VISIBLE. It used to be omitted entirely, so a part quietly
          // retrying for minutes looked identical to a frozen app — which is
          // exactly how a real production report concluded "the client did
          // NOT auto-retry" about logic that was in fact retrying.
          const { generateExplicationInParts } = await loadExplicationRun();
          const result = await generateExplicationInParts(
            courseId,
            { language: options?.language ?? getContentLanguage(), customPrompt: options?.customPrompt },
            (progress) => setExplicationProgress({ ...progress, courseId })
          );
          setExplicationProgress(null);
          if (!result.success) {
            throw new Error(result.error ?? "La génération a échoué.");
          }
          resultValue = result.data;
          cached = Boolean(result.cached);
        } else {
          // /api/studio/generate now saves to Supabase itself before returning
          // success (atomic generate-then-save — see that route's header
          // comment), so there's no separate PATCH here anymore: a refresh
          // right after this resolves already reloads straight from Supabase,
          // and a refresh/tab-close mid-generation never burns an OpenRouter
          // call for a result that never gets saved. Note: no course text is
          // sent in this request anymore — the backend fetches its own raw_text
          // by courseId (see that route's own comment) instead of trusting this
          // client to resend a 60,000-char payload on every single click.
          // Every section (Explication, Résumé, Cas Clinique, QCM,
          // Exemples&Analogies) generates its complete content in ONE request
          // on first open — Résumé's earlier lazy per-mode loading was
          // reverted by explicit product direction; since 2026-11-18 the
          // server writes its modes in parallel parts within that one
          // request (lib/ai/studio-resume.ts).
          const { res, data } = await postStudioGenerate(id, courseId, {
            language: options?.language ?? getContentLanguage(),
            customPrompt: options?.customPrompt,
          });
          if (!res.ok || !data.success) {
            throw new Error(res.status === 429 ? buildRateLimitMessage(res) : data?.error ?? "La génération a échoué.");
          }
          resultValue = data.data;
          cached = Boolean(data.cached);
        }

        // UX ILLUSION (product direction) — a cache hit is instant, but the
        // student should still feel like the AI is actively working on it
        // rather than seeing a suspiciously-fast result. The "generating"
        // spinner/rotating label above stays visible for this whole delay,
        // since it's cleared only in the `finally` block below, after this
        // resolves. Never applied to a genuine cache miss — a real generation
        // already takes real time.
        // The Fiche de Synthèse gets a short reveal instead (students found it
        // slow to appear — see randomQuickRevealMs).
        if (cached) {
          await wait(id === "infographic" ? randomQuickRevealMs() : randomFakeDelayMs());
        }

        // Keyed off the cache (not the `activeCourse` closure, which may now
        // point at a different course if the student switched mid-generation)
        // so the cache stays the single source of truth for this id regardless
        // of what's currently on screen.
        const baseCourse = courseCacheRef.current.get(courseId);
        if (baseCourse) {
          // updatedAt bumped to now — mirrors the real `updated_at` bump
          // /api/studio/generate just did server-side, so the "Récemment
          // généré" list's relative-time label reflects this generation
          // immediately, without waiting for a refetch.
          // `resultValue` is genuinely `unknown` here — it's assigned from
          // one of several different generation call sites above
          // (postStudioGenerate, the Explication pipeline, the podcast
          // route), each with its own real response shape, and none of them
          // narrow it by `id`/`section` before this point. This cast is the
          // one place that trust boundary is crossed, made explicit instead
          // of silent — see withSectionValue's own comment for the rest of
          // the story.
          const updated = {
            ...withSectionValue(baseCourse, id, resultValue as StudioSectionValue),
            updatedAt: new Date().toISOString(),
          };
          courseCacheRef.current.set(courseId, updated);
          // Only apply to the visible state if the student hasn't switched to a different course while this was generating.
          setActiveCourse((prev) => (prev && prev.id === courseId ? updated : prev));
        }

        // The Fiche de Synthèse is the slowest tile: the student often goes on
        // revising elsewhere meanwhile. When it lands and they aren't looking
        // at it, say so — with a shortcut to it while they're on its course.
        if (id === "infographic" && !(openedSectionRef.current === "infographic" && activeCourseRef.current?.id === courseId)) {
          const onThisCourse = activeCourseRef.current?.id === courseId;
          toast({
            variant: "success",
            title: language === "en" ? "Your summary sheet is ready" : "Ta fiche de synthèse est prête",
            description: onThisCourse ? undefined : language === "en" ? "Open its course in Sources to see it." : "Ouvre son cours dans Sources pour la voir.",
            action: onThisCourse ? { label: language === "en" ? "View" : "Voir", onClick: () => startNavTransition(() => setOpenedSection("infographic")) } : undefined,
          });
        }
      } catch (error) {
        toast({
          variant: "error",
          title: tModulePage("toastGenerationFailed", language),
          description: error instanceof Error ? error.message : "Erreur inconnue.",
        });
      } finally {
        setGeneratingByKey((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
        // Cleared here too (not only on the success path) so a failed
        // Explication never leaves a stale "Partie 3/7 — tentative 2" label
        // behind for the next generation to inherit.
        setExplicationProgress(null);
      }
    })();

    trackGeneration(courseId, id, generationPromise);
    await generationPromise;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCourse, coursesFailed, generatingSections, toast, studyYear, language]);

  /** Stable reference so the desktop ModuleSourcesPanel instance's React.memo actually holds. */
  const handleToggleSourcesCollapsed = useCallback(() => setIsSourcesCollapsed((prev) => !prev), []);

  /**
   * Stable reference so the desktop ModuleSourcesPanel instance's React.memo
   * actually holds. Checking a source the student never "opened" (so it has
   * no cached rawText yet — courseCacheRef only ever holds courses actually
   * loaded via handleSelectCourse/applyCreatedCourse) fetches it in the
   * background, same best-effort pattern as refreshCourseFromServer: no
   * loading spinner, no error toast, since this isn't a direct "open this
   * course" action — a transient failure here just means that source's text
   * is silently missing from the NEXT chat message's context, not a broken
   * experience worth interrupting the student over. Deliberately does NOT
   * touch `activeCourse` — checking a source for chat context must never
   * switch which course's Studio tiles are showing.
   */
  const handleToggleSelectedSource = useCallback((id: number) => {
    setSelectedSourceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
        if (!courseCacheRef.current.has(id)) {
          fetch(`/api/studio/courses/${id}`)
            .then((res) => res.json())
            .then((data) => {
              if (data?.success) {
                courseCacheRef.current.set(id, data.course);
                setCacheVersion((v) => v + 1);
              }
            })
            .catch(() => {});
        }
      }
      return next;
    });
  }, []);

  /** Stable reference so MobileWorkspaceTabBar's React.memo actually holds. */
  const handleMobileTabChange = useCallback((tab: MobileWorkspaceTab) => {
    // A tab is always opened with the tab bar in view.
    setIsTabBarScrollHidden(false);
    startNavTransition(() => setMobileTab(tab));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Slides are kept apart from the course's own row: what exists for this course is read and followed by lib/slides/client.ts.
  const slidesDecks = useSlidesDecks(SLIDES_ENABLED && activeCourse ? activeCourse.id : null);
  const handleSlidesDeck = useCallback(
    (deck: DeckMark, act: DeckAct) => {
      if (!activeCourse) return;
      callDeck(activeCourse.id, deck, act);
      void handleStudioItemClick("slides");
    },
    [activeCourse, handleStudioItemClick]
  );

  // So is the course on the board: lib/live-courses.ts.
  const liveMarks = useLiveMarks(activeCourse ? activeCourse.id : null);
  const handleLiveMark = useCallback(
    (mark: LiveMark) => {
      if (!activeCourse) return;
      callLive(activeCourse.id, mark.language);
      void handleStudioItemClick("tableau_live");
    },
    [activeCourse, handleStudioItemClick]
  );

  /** Shared by both the desktop studioPanel and MobileStudioCards — one stable reference (useCallback) instead of two separate inline arrows recreated every render. */
  const getSectionStatus = useCallback(
    (id: DemoSectionId): SectionStatus => {
      const exists = id === "slides" ? slidesDecks.length > 0 : id === "tableau_live" ? liveMarks.length > 0 : activeCourse && getSectionValue(activeCourse, id);
      return exists ? "available" : "needs_generation";
    },
    [activeCourse, liveMarks, slidesDecks]
  );

  /**
   * One attempt at /api/studio/generate — network errors (fetch() itself
   * throwing: dropped wifi, a router hiccup) are NOT caught here, they
   * propagate to the caller, which is what lets postStudioGenerate below
   * distinguish "the request never landed" from "it landed and the server
   * said no".
   *
   * Deliberately does NOT send `documentContext` (the course's raw text)
   * anymore — the backend now fetches it itself from `studio_courses` by
   * `courseId` (see that route's own comment). Previously this resent the
   * full text (up to 60,000 chars) from the browser on every single Studio
   * click, purely a bandwidth cost (it never affected the actual OpenRouter
   * bill either way — Anthropic's cache_control only ever discounts what
   * the SERVER sends to the model, not where the server got it from).
   */
  async function requestStudioGeneration(
    actionType: DemoSectionId,
    courseId: number,
    extra?: Record<string, unknown>
  ): Promise<{ res: Response; data: StudioGenerateResponse }> {
    // A dead connection must not hold the tile on "generating" forever (lib/fetch-deadline.ts).
    const res = await fetchWithDeadline("/api/studio/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // studyYear is sent unconditionally (not folded into `extra`) — it
      // must reach the backend for every cas_clinique generation regardless
      // of whether the caller went through the ChevronDown options menu.
      body: JSON.stringify({ actionType, courseId, studyYear, ...extra }),
    }, deadlineFor(300)); // app/api/studio/generate's maxDuration
    const data = (await res.json().catch(() => ({}))) as StudioGenerateResponse;
    return { res, data };
  }

  /**
   * Wraps one generation call with two independent, silent recovery layers
   * — the student never sees an error banner for either unless BOTH the
   * original attempt and its one retry fail:
   *  1. A thrown network error (connection dropped mid-request, a brief
   *     wifi hiccup) gets one retry after a short pause — no toast, no
   *     visible interruption, just a slightly longer wait.
   *  2. A 401 doesn't necessarily mean the student is actually logged out —
   *     Supabase's refresh tokens are single-use, and a concurrent request
   *     elsewhere in the app can win the race to rotate the same cookie
   *     first (see lib/supabase/session-server.ts). Forcing this browser
   *     client to resolve the current session, then retrying once, recovers
   *     from that transient race instead of surfacing a false "you're
   *     logged out" error mid-generation.
   */
  async function postStudioGenerate(actionType: DemoSectionId, courseId: number, extra?: Record<string, unknown>) {
    let attempt: { res: Response; data: StudioGenerateResponse };
    try {
      attempt = await requestStudioGeneration(actionType, courseId, extra);
    } catch (error) {
      // Past the deadline the first request has most likely finished on the
      // server: replaying it at once could charge the student twice.
      if (error instanceof RequestDeadlineError) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
      attempt = await requestStudioGeneration(actionType, courseId, extra);
    }

    if (attempt.res.status === 401) {
      await supabase.auth.getUser();
      attempt = await requestStudioGeneration(actionType, courseId, extra);
    }

    return attempt;
  }

  // Course context for the chat is resolved SERVER-side from the checked
  // sources' indexed chunks (chatRequestExtras.sourceCourseIds — see
  // app/api/courses/chat/route.ts). This page used to also inline every
  // checked course's full raw text as `sourceText` on each message: the
  // route never reads that field, so it was pure upload weight — and with a
  // few long polycops checked it could push the request past the
  // platform's ~4.5 MB body ceiling and fail the message outright.
  /** The composer's message; `spokenLanguage` when it was dictated (the reply is locked to it). True once it left. */
  function handleSend(rawText: string, spokenLanguage?: SpokenLanguage): boolean {
    const text = rawText.trim();
    if (attachments.preparing || isChatBusy || (!text && !attachments.hasReady)) return false;

    setChatInput("");
    const taken = attachments.take();
    if (taken) {
      // The files' names head the message (kept in the saved conversation); the files themselves go alongside.
      const fallback = taken.audio
        ? COPILOT_ATTACHMENT_PROMPT.audio
        : taken.images.length > 1
          ? "Analyse ces images et explique-moi ce qu'elles montrent."
          : taken.images.length === 1
            ? COPILOT_ATTACHMENT_PROMPT.image
            : COPILOT_ATTACHMENT_PROMPT.pdf;
      const question = (text || fallback).slice(0, Math.max(0, COPILOT_MESSAGE_MAX_CHARS - taken.summary.length - 1));
      void sendChatMessage(`${taken.summary}\n${question}`, { attachment: taken.attachment, spokenLanguage });
    } else {
      void sendChatMessage(text, spokenLanguage ? { spokenLanguage } : undefined);
    }
    return true;
  }

  /** A next step tapped under a reply, or what was said in voice mode: sent as it is, the composer keeps what is being written in it. Resolves to the reply. */
  async function askInChat(text: string, options?: { study?: AssistantMode; onText?: (soFar: string) => void }): Promise<string> {
    if (isChatBusy || !text.trim()) return "";
    return sendChatMessage(text.trim(), options);
  }

  function sayBusy() {
    toast(
      language === "en"
        ? { variant: "error", title: "MedArt is already answering", description: "Wait for the current reply to finish." }
        : { variant: "error", title: "MedArt répond déjà", description: "Attends la fin de la réponse en cours." }
    );
  }

  function sayNoCourse() {
    toast(
      language === "en"
        ? { variant: "info", title: "Add a source", description: "Import a course in Sources first, then chat with the Copilot." }
        : { variant: "info", title: "Ajoute une source", description: "Importe d'abord un cours dans Sources pour discuter avec le Copilot." }
    );
  }

  /** The Co-pilot's composer while Mode Tableau is armed: opens the board on this question, the lesson request starting inside the tap. False when nothing started. */
  function handleStartTableau(rawQuestion: string): boolean {
    const question = rawQuestion.trim().slice(0, TABLEAU_QUESTION_MAX_CHARS);
    if (!question || tableau.isOpen) return false;
    if (isChatBusy) {
      sayBusy();
      return false;
    }
    if (!activeCourse || !courseChatSlug) {
      sayNoCourse();
      return false;
    }
    setChatInput("");
    tableau.launch(
      { question, surface: "workspace", language, slug: courseChatSlug, sourceCourseIds: Array.from(selectedSourceIds), fixture: tableauFixtureFromUrl() },
      { slug: courseChatSlug, question, userMessageId: generateId(), replyId: generateId() }
    );
    return true;
  }

  /** Starter suggestions and Lab tools ("Approfondir dans le chat") — sends a ready-made prompt straight away, bringing the chat into view first. */
  function handleSendPrompt(prompt: string) {
    if (isChatBusy) {
      sayBusy();
      return;
    }
    if (!activeCourse) {
      sayNoCourse();
      return;
    }
    setIsZen(false);
    if (!isDesktop) setMobileTab("chat");
    sendChatMessage(prompt);
  }

  /**
   * Shared by "Ask MedArt" and "Translate". These USED to only stage the
   * selection as a quote (setQuotedText/setQuotedMode) and silently wait for
   * the student to notice the citation chip and press Send themselves — from
   * a student's perspective that read as "I clicked the button and nothing
   * happened", which is exactly the "doesn't work / inconsistent" complaint
   * this was rewritten to fix. Both quick actions now send immediately: the
   * quote + question appear as a real chat bubble right away and the reply
   * starts streaming in, with no extra manual step required on either
   * desktop or mobile.
   *
   * Still switches to the chat view first (split-screen on desktop, the Chat
   * tab on mobile) so the new message/reply is actually visible the instant
   * it's sent — this is the one part of the old staging behavior worth
   * keeping, and keeping it identical on both layouts is what makes the two
   * platforms behave consistently instead of diverging here.
   */
  function sendSelectionQuickAction(text: string, mode: "ask" | "translate") {
    // Mirrors handleSend's own guard — never fire a second overlapping
    // request while one is still streaming in.
    if (isChatBusy) {
      sayBusy();
      return;
    }

    if (isDesktop) {
      setIsSplitScreen(true);
    } else {
      setMobileTab("chat");
    }

    const isTranslate = mode === "translate";
    // Any question the student had already been typing before selecting
    // text is preserved as their question/instruction alongside the quote,
    // exactly as the old manual-Send flow would have combined them —
    // switching to instant-send must not silently discard it.
    const typedText = chatInput.trim();
    const fullMessage = buildQuotedChatMessage(
      text,
      typedText || (isTranslate ? TRANSLATE_INSTRUCTION : "")
    );
    setChatInput("");
    sendChatMessage(fullMessage, {
      concise: !isTranslate,
      translate: isTranslate,
      excludeFromHistory: true,
      selectedText: text,
    });
  }

  function handleAskSelection(text: string) {
    sendSelectionQuickAction(text, "ask");
  }

  function handleTranslateSelection(text: string) {
    sendSelectionQuickAction(text, "translate");
  }

  const handleDeleteCourse = useCallback(async (courseId: number) => {
    const res = await fetch(`/api/studio/courses/${courseId}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      toast({ variant: "error", title: tModulePage("toastDeleteFailed", language), description: data?.error ?? "Erreur inconnue." });
      return;
    }
    courseCacheRef.current.delete(courseId);
    void import("@/lib/offline-lessons").then((lessons) => lessons.dropLessons((lesson) => lesson.id === courseId)).catch(() => {});
    setCourses((prev) => prev.filter((c) => c.id !== courseId));
    if (activeCourse?.id === courseId) {
      setActiveCourse(null);
      setOpenedSection(null);
      setIsSplitScreen(false);
    }
    toast({ variant: "success", title: "Cours supprimé" });
  }, [activeCourse, toast, language]);

  /**
   * Opens a source's document WITHOUT making it the active course — used by
   * citation chips and source-search hits. Switching the active course
   * would swap the chat to that course's own thread (history is per
   * course), wiping the conversation the student was reading.
   */
  const handleViewSourceFile = useCallback(
    async (courseId: number) => {
      const cached = courseCacheRef.current.get(courseId);
      if (cached) {
        setFileViewerCourse(cached);
        return;
      }
      try {
        const res = await fetch(`/api/studio/courses/${courseId}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data?.error ?? "Impossible de charger ce cours.");
        courseCacheRef.current.set(courseId, data.course);
        setCacheVersion((v) => v + 1);
        setFileViewerCourse(data.course as StudioCourseFull);
      } catch (error) {
        toast({ variant: "error", title: tModulePage("toastLoadFailed", language), description: error instanceof Error ? error.message : "Erreur inconnue." });
      }
    },
    [toast, language]
  );

  /** "Afficher le cours" — opens CourseViewer for this course, loading it first if it isn't already the active one. Fully decoupled from the chat/Studio split-screen. */
  const closeFileViewer = useCallback(() => setFileViewerCourse(null), []);

  const handleShowCourseFile = useCallback(async (courseId: number) => {
    const course = await handleSelectCourse(courseId);
    if (course) setFileViewerCourse(course);
  }, [handleSelectCourse]);

  /**
   * Point 6 fix, other half — reconciles this page's own "generating"
   * state against lib/studio-generation-tracker.ts whenever a course becomes
   * active (mount, or switching back to a course). Covers exactly the case
   * handleStudioItemClick's own registration can't: a generation started by a
   * PREVIOUS mount of this same page (before a navigation away) that's still
   * running now. Re-shows the spinner immediately (so a re-click is
   * correctly blocked instead of firing a second paid call) and, once the
   * tracked promise settles, refetches this course fresh from Supabase — the
   * ORIGINAL closure that will eventually update ITS OWN activeCourse/
   * courseCacheRef belongs to that previous, now-unmounted instance, so THIS
   * instance needs its own refresh to pick up the result. Idempotent/harmless
   * for the common case (nothing tracked for this course): every check below
   * is a no-op.
   */
  useEffect(() => {
    if (!activeCourse) return;
    const courseId = activeCourse.id;

    for (const section of DEMO_SECTIONS) {
      const generating = getInFlightGeneration(courseId, section.id);
      if (generating) {
        const key = sectionKey(courseId, section.id);
        setGeneratingByKey((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));
        generating.then(() => refreshCourseFromServer(courseId));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCourse?.id]);

  /** Studio's "Add note" panel real save — posts to /api/notes (Mes notes), defaulting the title to the active course's own title. */
  async function handleSaveNote() {
    const content = noteContent.trim();
    if (!content) return;

    setIsSavingNote(true);
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // No moduleId on purpose: with one, /api/notes appends to the single
        // per-module note and discards this note's own title.
        body: JSON.stringify({ title: noteTitle.trim() || activeCourse?.title || moduleTitle, content }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data?.error ?? "L'enregistrement de la note a échoué.");

      void refreshNotesCount();
      setIsNoteOpen(false);
      setNoteContent("");
      setNoteTitle("");
      toast({ variant: "success", title: "Note enregistrée", description: "Retrouve-la dans « Mes notes »." });
    } catch (error) {
      toast({
        variant: "error",
        title: "Échec de l'enregistrement",
        description: error instanceof Error ? error.message : "Erreur inconnue.",
      });
    } finally {
      setIsSavingNote(false);
    }
  }

  // ---------------------------------------------------------------------
  // MedArt OS wiring — every hook below runs before the early returns.

  // The Lab and a Studio section share the right pane's detail area: opening
  // a section closes whichever Lab tool was open.
  useEffect(() => {
    if (openedSection) setOpenedLabTool(null);
  }, [openedSection]);

  // Deep link ?course=<id> — used by the "📎 Source" links the note editor
  // inserts (note → course). Read once the module's course list is known.
  const activeCourseRef = useRef<StudioCourseFull | null>(null);
  activeCourseRef.current = activeCourse;

  // Reopening a module: the course the student will land on (a ?course= link, else
  // the one open here last time) and that course's conversation are requested now,
  // alongside the module's course list, instead of one after the other once the list
  // has arrived (lib/early-fetch.ts). handleSelectCourse and useCourseChat take them
  // over; a course that turns out not to be in the list is simply never used.
  const earlyFetchedModuleRef = useRef<number | null>(null);
  useEffect(() => {
    if (!authUser?.id || !Number.isFinite(moduleId) || earlyFetchedModuleRef.current === moduleId) return;
    earlyFetchedModuleRef.current = moduleId;
    const requested = Number(new URLSearchParams(window.location.search).get("course"));
    const courseId = Number.isInteger(requested) && requested > 0 ? requested : readWorkspaceState(authUser.id, moduleId)?.courseId;
    if (!courseId) return;
    startEarlyFetch(`/api/studio/courses/${courseId}`);
    startEarlyFetch(`/api/courses/chat?slug=${encodeURIComponent(`studio-course-${courseId}`)}`);
  }, [authUser?.id, moduleId]);

  const deepLinkHandledRef = useRef(false);
  // Where the student was reading in this module last time (lib/reading/workspace-state.ts),
  // applied once that course is loaded (see the effect below).
  const pendingReadingRestoreRef = useRef<WorkspaceReadingState | null>(null);
  useEffect(() => {
    if (deepLinkHandledRef.current || courses.length === 0) return;
    deepLinkHandledRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const requested = Number(params.get("course"));
    const requestedIsValid = Number.isInteger(requested) && courses.some((c) => c.id === requested);
    // ?lab=<tool> — the dashboard's Lab launcher opens a Lab tool directly on the requested course.
    const requestedLab = params.get("lab");
    const labTool = LAB_TOOLS.find((tool) => tool.id === requestedLab);
    // Without a ?course= link: back to the course the student had open here last time.
    const saved = authUser?.id ? readWorkspaceState(authUser.id, moduleId) : null;
    const savedIsValid = saved !== null && courses.some((c) => c.id === saved.courseId);
    if (requestedIsValid) void handleSelectCourse(requested);
    else if (savedIsValid) void handleSelectCourse(saved.courseId);
    // …and to the section / Lab tool they were reading in it, unless a link asks for a tool itself.
    const targetCourseId = requestedIsValid ? requested : savedIsValid ? saved.courseId : null;
    if (!labTool && saved && saved.courseId === targetCourseId && (saved.section || saved.lab)) pendingReadingRestoreRef.current = saved;
    if (labTool) openLabTool(labTool.id);
    if (requestedLab !== null) {
      // One-shot: a reload or a copied link must not re-open the tool.
      const url = new URL(window.location.href);
      url.searchParams.delete("lab");
      window.history.replaceState(window.history.state, "", url.toString());
    }
    // handleSelectCourse / openLabTool are intentionally not dependencies: this must run once, for the first list load only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courses]);

  // "Reprendre la révision" on the dashboard: the course actually OPENED last
  // (studio_courses.updated_at only moves on generation, not on reading).
  useEffect(() => {
    if (!activeCourse || !authUser?.id) return;
    recordLastOpenedCourse(authUser.id, { courseId: activeCourse.id, moduleId, title: activeCourse.title });
  }, [activeCourse, authUser?.id, moduleId]);

  // The lesson on screen stays on this phone, to be read without network
  // (public/offline.html). Once the page is at rest: nothing waits for it.
  useEffect(() => {
    if (!activeCourse) return;
    const timer = window.setTimeout(() => {
      import("@/lib/offline-lessons").then((lessons) => lessons.keepLesson(activeCourse, { id: moduleId, title: moduleTitle })).catch(() => {});
    }, KEEP_LESSON_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [activeCourse, moduleId, moduleTitle]);

  // Back to the section / Lab tool the student was reading in this course
  // last time — only content that already exists (never a generation), once
  // the course itself is loaded. Its reading surface then restores the
  // position (hooks/useReadingSurface.ts).
  useEffect(() => {
    const pending = pendingReadingRestoreRef.current;
    if (!pending || !activeCourse || activeCourse.id !== pending.courseId) return;
    pendingReadingRestoreRef.current = null;
    const section = visibleStudioSections().find((s) => s.id === pending.section)?.id ?? null;
    if (section && getSectionValue(activeCourse, section)) {
      startNavTransition(() => setOpenedSection(section));
      if (!isDesktop && pending.tab === "studio") setMobileTab("studio");
      return;
    }
    const tool = LAB_TOOLS.find((t) => t.id === pending.lab);
    if (tool) openLabTool(tool.id);
    // openLabTool is stable for a given layout; this runs once per restore.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCourse]);

  // What is open right now, for the next visit (lib/reading/workspace-state.ts).
  useEffect(() => {
    if (!activeCourse || !authUser?.id) return;
    writeWorkspaceState(authUser.id, moduleId, { courseId: activeCourse.id, section: openedSection, lab: openedLabTool, tab: mobileTab });
  }, [activeCourse, openedSection, openedLabTool, mobileTab, authUser?.id, moduleId]);

  // Back closes Zen mode before it leaves the course.
  useBackCloses(isZen, () => setIsZen(false));

  // A step in the history can bring back the address of the course open before:
  // counted together with the router's own update, so that what follows runs after it.
  const [historySteps, setHistorySteps] = useState(0);
  useEffect(() => {
    const onStep = () => startTransition(() => setHistorySteps((steps) => steps + 1));
    window.addEventListener("popstate", onStep);
    return () => window.removeEventListener("popstate", onStep);
  }, []);

  // Keeps ?course= in the address bar in sync with the open course, so a
  // copied workspace link reopens the same polycop.
  useEffect(() => {
    if (!activeCourse) return;
    const url = new URL(window.location.href);
    if (url.pathname !== `/dashboard/module/${moduleId}` || url.searchParams.get("course") === String(activeCourse.id)) return;
    url.searchParams.set("course", String(activeCourse.id));
    window.history.replaceState(window.history.state, "", url.toString());
  }, [activeCourse, historySteps, moduleId]);

  const citationSources = useMemo<CitationSourceText[]>(() => {
    const ids = new Set(selectedSourceIds);
    if (activeCourse) ids.add(activeCourse.id);
    return Array.from(ids)
      .map((id) => courseCacheRef.current.get(id))
      .filter((c): c is StudioCourseFull => Boolean(c))
      // A citation's context is shown as text: never with diagram code or a picture tag (lib/studio-visuals.ts).
      .map((c) => ({ id: c.id, title: c.title, rawText: c.rawText, explication: c.explication ? stripStudioVisuals(c.explication) : c.explication }));
    // cacheVersion: the cache is a ref — this is what makes a background-loaded source count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSourceIds, activeCourse, cacheVersion]);

  const loadedCourses = useMemo(
    () => new Map(courseCacheRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeCourse, cacheVersion, courses]
  );

  /** Files dropped on (or attached in) the co-pilot become new sources — same direct-to-storage pipeline as the Add-source modal. */
  const handleImportFiles = useCallback(
    async (files: File[]) => {
      if (files.length > MAX_UPLOAD_FILES) {
        toast({ variant: "error", title: "Trop de fichiers", description: `${MAX_UPLOAD_FILES} fichiers max à la fois — seuls les ${MAX_UPLOAD_FILES} premiers sont importés.` });
      }
      for (const file of files.slice(0, MAX_UPLOAD_FILES)) {
        if (file.size > MAX_UPLOAD_FILE_BYTES) {
          toast({ variant: "error", title: "Fichier trop volumineux", description: `${file.name} dépasse ${MAX_UPLOAD_FILE_MB} Mo.` });
          continue;
        }
        if (!ACCEPTED_FILE_TYPES.some((ext) => file.name.toLowerCase().endsWith(ext))) continue;
        setUploadsInFlight((n) => n + 1);
        toast({ variant: "info", title: "Import en cours", description: `${file.name} — extraction du texte…` });
        try {
          if (!activeCourseRef.current) {
            await handleFileSelected(file);
          } else {
            const { uploadDocumentDirect } = await loadUploads();
            const uploaded = await uploadDocumentDirect(file, moduleId);
            if (!uploaded.course) throw new Error("La création du cours a échoué.");
            const created = uploaded.course;
            setCourses((prev) => [...prev, created]);
            courseCacheRef.current.set(created.id, {
              id: created.id,
              title: created.title,
              rawText: uploaded.text,
              explication: null,
              resume: null,
              casClinique: null,
              qcms: null,
              exemplesAnalogies: null,
              sourceFileUrl: uploaded.fileUrl,
              updatedAt: created.createdAt,
              infographicUrl: null,
              audioUrl: null,
            });
            setCacheVersion((v) => v + 1);
            setSelectedSourceIds((prev) => new Set(prev).add(created.id));
            toast({ variant: "success", title: tModulePage("toastSourceAdded", language), description: `${file.name} est ajouté et coché comme source du co-pilote.` });
          }
        } catch (error) {
          const scanned = error instanceof Error && error.name === "OcrSuggestedError";
          toast({
            variant: "error",
            title: scanned ? "PDF scanné détecté" : "Import impossible",
            description:
              scanned
                ? `${file.name} ne contient pas de texte sélectionnable. Utilise « Ajouter une source » pour lancer la reconnaissance OCR.`
                : error instanceof Error
                  ? error.message
                  : "Erreur inconnue.",
          });
        } finally {
          setUploadsInFlight((n) => n - 1);
        }
      }
    },
    [handleFileSelected, toast, moduleId, language]
  );

  const openLabTool = useCallback(
    (id: LabToolId) => {
      setIsZen(false);
      setIsNoteOpen(false);
      startNavTransition(() => {
        setOpenedSection(null);
        setOpenedLabTool(id);
      });
      setIsStudioCollapsed(false);
      if (!isDesktop) setMobileTab("studio");
    },
    [isDesktop]
  );

  const openStudioSection = useCallback(
    (id: DemoSectionId) => {
      setIsZen(false);
      setIsStudioCollapsed(false);
      if (!isDesktop) setMobileTab("studio");
      void handleStudioItemClick(id);
    },
    [isDesktop, handleStudioItemClick]
  );

  const openQuickNote = useCallback(() => {
    setIsZen(false);
    setIsStudioCollapsed(false);
    startNavTransition(() => {
      setOpenedSection(null);
      setOpenedLabTool(null);
    });
    if (!isDesktop) setMobileTab("studio");
    setNoteTitle((prev) => prev || activeCourse?.title || "");
    setIsNoteOpen(true);
  }, [isDesktop, activeCourse]);

  const toggleZen = useCallback(() => {
    setIsZen((prev) => {
      const next = !prev;
      if (next && !isDesktop) setMobileTab("chat");
      return next;
    });
  }, [isDesktop]);

  const toggleTheme = useCallback(() => setTheme(isDark ? "light" : "dark"), [isDark, setTheme]);

  const focusComposer = useCallback(() => {
    if (!isDesktop) setMobileTab("chat");
    requestAnimationFrame(() => chatPanelRef.current?.focusInput());
  }, [isDesktop]);

  // Stable props for the memoized panes (WorkspaceCommandBar, StudioPanel,
  // ChatDocumentPanel and its message rows): a keystroke in the Co-pilot or a
  // streamed paint re-renders this page, never a pane whose inputs didn't change.
  const openPalette = useCallback(() => setIsPaletteOpen(true), []);
  const closeStudioSection = useCallback(() => setOpenedSection(null), []);
  const openNoteEditor = useCallback(() => setIsNoteOpen(true), []);
  const closeNoteEditor = useCallback(() => setIsNoteOpen(false), []);
  const discardNote = useCallback(() => {
    setIsNoteOpen(false);
    setNoteContent("");
    setNoteTitle("");
  }, []);
  const closeLabTool = useCallback(() => setOpenedLabTool(null), []);
  const toggleSplitScreen = useCallback(() => setIsSplitScreen((prev) => !prev), []);
  const resizeStudioPane = useCallback((delta: number) => resizeStudio(-delta), [resizeStudio]);
  /** Computers: the Studio beside the Copilot. Zen mode has the Copilot alone. */
  const splitScreen = useMemo(() => (isZen ? undefined : { active: isSplitScreen, onToggle: toggleSplitScreen }), [isZen, isSplitScreen, toggleSplitScreen]);
  const sendFromComposer = useStableCallback(handleSend);
  const askCopilot = useStableCallback(askInChat);
  const sendPromptToChat = useStableCallback(handleSendPrompt);
  const askSelection = useStableCallback(handleAskSelection);
  const translateSelection = useStableCallback(handleTranslateSelection);
  const onNoteSaved = useStableCallback(() => void refreshNotesCount());
  const saveNote = useStableCallback(handleSaveNote);
  const clearChat = useStableCallback(clearMessages);
  const regenerateReply = useStableCallback((assistantId: string) => void regenerateFrom(assistantId));
  const startTableau = useStableCallback(handleStartTableau);
  const chatSources = useMemo(() => courses.map((c) => ({ id: c.id, title: c.title })), [courses]);
  const noteSourceLink = useMemo(
    () => (activeCourse ? { label: activeCourse.title, href: `/dashboard/module/${moduleId}?course=${activeCourse.id}` } : null),
    [activeCourse, moduleId]
  );

  // The lazily loaded readers (components/reader/lazy-readers.ts): a skeleton
  // until their chunk is in — or, if it cannot load, the text itself.
  const { Component: ExplicationReader, failed: explicationReaderFailed } = explicationReader.useLoaded();
  const { Component: FicheDrawing } = ficheDrawing.useLoaded(generatingSections.has("infographic"));

  // What only runs after a gesture (lib/on-demand.ts), once the page is on screen and at rest.
  const atRest = usePageAtRest();
  useEffect(() => {
    if (atRest && !loading) warmWorkspaceTools();
  }, [atRest, loading]);

  // The Studio's opened section, built when what it shows changes — not on every
  // keystroke or streamed paint (the memoized StudioPanel then skips those).
  // Every branch is keyed: they share one slot, and without keys React
  // would reuse the same div, so its animate-fade-in would never replay
  // when a loader gives way to the content. The progressive Explication
  // and the finished one share a key — the student is already reading it.
  const studioDetail = useMemo(
    () =>
      isSwitchingCourse ? (
        <div key="switching" className="animate-fade-in flex h-full flex-col items-center justify-center gap-3 py-20">
          <BrandLoader className="h-6 w-6" />
          <p className="text-sm text-muted-foreground">Chargement du cours...</p>
        </div>
      ) : openedSection === "tableau_live" && activeCourse ? (
        <div key={`live:${activeCourse.id}`} className="animate-fade-in h-full">
          <StudioLiveCourse courseId={activeCourse.id} courseTitle={activeCourse.title} uiLanguage={language} />
        </div>
      ) : openedSection === "slides" && activeCourse ? (
        <div key={`slides:${activeCourse.id}`} className="animate-fade-in h-full">
          <StudioSlides courseId={activeCourse.id} courseTitle={activeCourse.title} uiLanguage={language} />
        </div>
      ) : openedSection && generatingSections.has(openedSection) ? (
        openedSection === "explication" && explicationProgress?.previewMarkdown && explicationProgress.courseId === activeCourse?.id ? (
          // PROGRESSIVE DISPLAY: every part is readable the moment it is
          // ready (in order), while the following parts keep generating.
          <div key={`explication:${activeCourse?.id ?? ""}`} className="animate-fade-in">
            <div className="mb-3 flex items-center gap-2 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2">
              <BrandLoader className="h-4 w-4 shrink-0" />
              <ExplicationGeneratingLabel className="text-xs font-semibold text-foreground" progress={explicationProgress} />
            </div>
            {ExplicationReader ? (
              <ExplicationReader markdown={explicationProgress.previewMarkdown} />
            ) : explicationReaderFailed ? (
              <ExplicationPlainText markdown={explicationProgress.previewMarkdown} />
            ) : (
              <StudioTileSkeleton />
            )}
          </div>
        ) : openedSection === "infographic" ? (
          // The sheet takes shape: its plan (title + six boxes) as soon as
          // step 1 has it, while the image is drawn.
          <div key={`generating-infographic:${activeCourse?.id ?? ""}`} className="animate-fade-in">
            {FicheDrawing ? (
              <FicheDrawing
                plan={activeCourse ? fichePlans[activeCourse.id] ?? null : null}
                startedAt={activeCourse ? ficheStartedAt[activeCourse.id] : undefined}
              />
            ) : (
              <div className="flex justify-center py-20">
                <BrandLoader className="h-6 w-6" />
              </div>
            )}
          </div>
        ) : (
        <div key="generating" className="animate-fade-in flex h-full flex-col items-center justify-center gap-3 py-20">
          <BrandLoader className="h-6 w-6" />
          {/* Podcast Audio genuinely takes ~1-4 min (a script-writing call
              plus one streamed ~10-15 min narration) — a rotating,
              feature-specific message reads as "working", where the generic
              static line would read as stalled over that much longer wait. */}
          {openedSection === "audio" ? (
            <PodcastGeneratingLabel className="text-sm text-muted-foreground" />
          ) : openedSection === "explication" ? (
            <ExplicationGeneratingLabel className="text-sm text-muted-foreground" progress={explicationProgress} />
          ) : (
            <p className="text-sm text-muted-foreground">Génération en cours...</p>
          )}
        </div>
        )
      ) : openedSection && activeCourse && getSectionValue(activeCourse, openedSection) ? (
        <div key={`${openedSection}:${activeCourse.id}`} className="animate-fade-in">
          <CourseReadNotice tool={openedSection} rawText={activeCourse.rawText} explication={activeCourse.explication} language={language} />
          <ReaderModeHost
            enabled={openedSection !== "audio"}
            docKey={`${openedSection}:${activeCourse.id}`}
            title={`${openedSectionLabel} — ${activeCourse.title}`}
            language={language}
          >
            {openedSection === "explication" &&
              (ExplicationReader ? (
                <ExplicationReader
                  key={activeCourse.id}
                  markdown={activeCourse.explication!}
                  footer={<ClinicalConnectionsPanel key={activeCourse.id} courseId={activeCourse.id} />}
                />
              ) : explicationReaderFailed ? (
                <ExplicationPlainText markdown={activeCourse.explication!} />
              ) : (
                <StudioTileSkeleton />
              ))}
            {/*
              key={activeCourse.id} on every stateful tile below: without it,
              React sees "the same GastriteQcmsStudio instance" across a course
              switch (same position in the tree) and only re-renders it with
              new props — internal useState (InteractiveQuiz's qcmAnswers,
              GastriteResumeStudio's activeModeId, GastriteCasCliniqueStudio's
              activeIndex) SURVIVES the switch instead of resetting. Concretely:
              InteractiveQuiz numbers every course's QCMs 1, 2, 3... (same ids
              across different courses, by design), so without this key,
              answering Course A's QCM 1 then opening Course B's QCM tab would
              show Course B's (unrelated) question 1 as already
              answered/highlighted — real cross-course state bleed, not just a
              cosmetic glitch. The key forces a full unmount/remount on every
              course switch, so each course's tiles always start from a clean
              slate.
            */}
            <Suspense fallback={<StudioTileSkeleton />}>
              {openedSection === "resume" && activeCourse.resume && (
                <GastriteResumeStudio
                  key={activeCourse.id}
                  data={{ slug: `studio-course-${activeCourse.id}`, section: "resume", ...activeCourse.resume }}
                />
              )}
              {openedSection === "cas_clinique" && activeCourse.casClinique && (
                // Shape-based, not studyYear-based: whichever shape was
                // actually stored is what renders, since the student's CURRENT
                // year may differ from the year this content was generated
                // under (see StudioCourseFull.casClinique's own comment).
                "paragraphes" in activeCourse.casClinique ? (
                  <ClinicalRelevanceStudio key={activeCourse.id} data={activeCourse.casClinique} />
                ) : (
                  <GastriteCasCliniqueStudio
                    key={activeCourse.id}
                    data={{ slug: `studio-course-${activeCourse.id}`, section: "cas_clinique", ...activeCourse.casClinique }}
                  />
                )
              )}
              {openedSection === "qcm" && activeCourse.qcms && (
                <GastriteQcmsStudio
                  key={activeCourse.id}
                  data={activeCourse.qcms}
                  courseSlug={`studio-course-${activeCourse.id}`}
                  explicationMarkdown={activeCourse.explication ?? undefined}
                  concoursTools
                />
              )}
              {openedSection === "infographic" && activeCourse.infographicUrl && (
                <InfographicViewer key={activeCourse.id} imageUrl={activeCourse.infographicUrl} courseTitle={activeCourse.title} />
              )}
              {openedSection === "audio" && activeCourse.audioUrl && (
                <AudioPodcastViewer key={activeCourse.id} audioUrl={activeCourse.audioUrl} courseTitle={activeCourse.title} />
              )}
            </Suspense>
          </ReaderModeHost>
        </div>
      ) : openedSection === "infographic" && activeCourse ? (
        // Opened without a sheet (its generation failed — the toast says why —
        // or another course was picked meanwhile): one click to generate it,
        // never a blank pane.
        <div key={`infographic-idle:${activeCourse.id}`} className="animate-fade-in flex h-full flex-col items-center justify-center gap-3 py-16 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-border bg-card shadow-soft">
            <FileImage className="h-5 w-5 text-muted-foreground" />
          </span>
          <p className="text-sm font-medium text-foreground">{language === "fr" ? "Ta fiche de synthèse n'est pas encore prête" : "Your summary sheet isn't ready yet"}</p>
          <p className="max-w-sm text-xs text-muted-foreground">
            {language === "fr"
              ? "Une fiche illustrée du cours : son titre, ses six notions clés et des schémas médicaux, en une seule image."
              : "One illustrated sheet of the course: its title, its six key topics and medical drawings, in a single image."}
          </p>
          <Button
            type="button"
            size="sm"
            className="bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
            onClick={() => void handleStudioItemClick("infographic")}
          >
            {language === "fr" ? "Générer la fiche" : "Generate the sheet"}
          </Button>
        </div>
      ) : openedSection && !activeCourse ? (
        <div key="no-source" className="animate-fade-in flex h-full flex-col items-center justify-center gap-2 py-20 text-center">
          <p className="text-sm font-medium text-foreground">Ajoute une source pour générer ce contenu</p>
          <p className="max-w-sm text-xs text-muted-foreground">
            Importe un PDF dans le panneau Sources à gauche, puis reclique sur « {openedSectionLabel} ».
          </p>
        </div>
      ) : null,
    [
      isSwitchingCourse,
      openedSection,
      generatingSections,
      explicationProgress,
      activeCourse,
      fichePlans,
      ficheStartedAt,
      language,
      handleStudioItemClick,
      openedSectionLabel,
      ExplicationReader,
      explicationReaderFailed,
      FicheDrawing,
    ]
  );

  const labContent = useMemo(
    () =>
      !openedLabTool ? null : !activeCourse ? (
        <div className="animate-fade-in flex flex-col items-center justify-center gap-2 py-20 text-center">
          <p className="text-sm font-medium text-foreground">Ouvre une source pour utiliser cet outil</p>
          <p className="max-w-sm text-xs text-muted-foreground">Les outils du Lab travaillent sur le cours ouvert : importe ou sélectionne un cours dans le panneau Sources.</p>
        </div>
      ) : (
        <>
          <CourseReadNotice tool={openedLabTool} rawText={activeCourse.rawText} explication={activeCourse.explication} language={language} />
          {openedLabTool === "case-simulator" ? (
            <ClinicalCaseSimulator key={activeCourse.id} courseId={activeCourse.id} courseTitle={activeCourse.title} onAskInChat={sendPromptToChat} />
          ) : openedLabTool === "matrix" ? (
            <ReaderModeHost
              key={`matrix:${activeCourse.id}`}
              docKey={`lab-matrix:${activeCourse.id}`}
              title={`${language === "en" ? "Medical matrix" : "Matrice médicale"} — ${activeCourse.title}`}
              language={language}
            >
              <MedicalMatrixStudio key={activeCourse.id} courseId={activeCourse.id} courseTitle={activeCourse.title} onAskInChat={sendPromptToChat} />
            </ReaderModeHost>
          ) : (
            <ReaderModeHost
              key={`mindmap:${activeCourse.id}`}
              docKey={`lab-mindmap:${activeCourse.id}`}
              title={`${language === "en" ? "Mind map" : "Carte mentale"} — ${activeCourse.title}`}
              language={language}
            >
              <MindMapLab key={activeCourse.id} courseId={activeCourse.id} courseTitle={activeCourse.title} onAskInChat={sendPromptToChat} />
            </ReaderModeHost>
          )}
        </>
      ),
    [openedLabTool, activeCourse, sendPromptToChat, language]
  );

  useHotkeys([
    { combo: "mod+k", allowInInputs: true, handler: () => setIsPaletteOpen((open) => !open) },
    { combo: "mod+/", allowInInputs: true, handler: toggleZen },
    { combo: "mod+shift+l", allowInInputs: true, handler: toggleTheme },
    { combo: "shift+n", handler: openQuickNote, enabled: !isPaletteOpen },
    { combo: "/", handler: focusComposer, enabled: !isPaletteOpen },
  ]);

  // The palette's "Modules" group — the student's own curriculum year,
  // loaded the first time the palette opens (same endpoint as the dashboard).
  const curriculumSpecialtyName = curriculumProfile?.specialty?.name ?? null;
  useEffect(() => {
    if (!isPaletteOpen || paletteModules !== null || !curriculumSpecialtyName || studyYear == null) return;
    let cancelled = false;
    fetch(`/api/curriculum?specialty=${encodeURIComponent(curriculumSpecialtyName)}&level=${studyYear}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: CurriculumYearData | null) => {
        if (cancelled || !data) return;
        const all = [...data.teachingUnits.flatMap((unit) => unit.modules), ...data.independentModules];
        setPaletteModules(all.map((m) => ({ id: m.id, title: m.title })));
      })
      .catch(() => {
        if (!cancelled) setPaletteModules([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isPaletteOpen, paletteModules, curriculumSpecialtyName, studyYear]);

  const pendingGenerations = generatingByKey.size;
  const syncState: WorkspaceSyncState = !isOnline ? "offline" : pendingGenerations + uploadsInFlight > 0 || isChatBusy ? "working" : "synced";
  const syncDetail = !isOnline
    ? "Hors ligne — tes cours et générations déjà enregistrés restent sur ton compte ; reconnecte-toi pour continuer."
    : syncState === "working"
      ? [
          pendingGenerations > 0 ? `${pendingGenerations} génération${pendingGenerations > 1 ? "s" : ""} en cours` : null,
          uploadsInFlight > 0 ? `${uploadsInFlight} import${uploadsInFlight > 1 ? "s" : ""} en cours` : null,
          isChatBusy ? "le Copilot rédige" : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : "Synchronisé — chaque cours et chaque contenu généré est enregistré automatiquement sur ton compte.";

  // The module tour waits until the page is loaded and settled: nothing
  // generating, importing or replying, no palette, course viewer or note open.
  useTourBlocker(loading || syncState === "working" || isSwitchingCourse || isPaletteOpen || fileViewerCourse !== null || isNoteOpen);

  if (loading) {
    return (
      <div className="copilot-canvas flex h-dvh items-center justify-center">
        <BrandLoader />
      </div>
    );
  }

  if (!notFound && (loadFailed || !module)) {
    return (
      <div className="copilot-canvas flex h-dvh flex-col items-center justify-center gap-4 px-4">
        <ErrorState message={tModulePage("moduleLoadFailed", language)} onRetry={retryLoad} />
        <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          {tModulePage("backToDashboard", language)}
        </Link>
      </div>
    );
  }

  if (notFound || !module) {
    return (
      <div className="copilot-canvas flex h-dvh flex-col items-center justify-center gap-4">
        <p className="text-sm font-medium text-muted-foreground">Ce module est introuvable.</p>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-bold text-white shadow-soft transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary-500 hover:shadow-glow"
        >
          <ArrowLeft className="h-4 w-4" />
          Retour au Dashboard
        </Link>
      </div>
    );
  }


  const PALETTE_GROUPS = ["Co-pilote", "Studio", "Lab", "Sources", "Espace de travail", "Navigation", "Modules"];
  const paletteItems: CommandItem[] = [
    {
      id: "ask",
      group: "Co-pilote",
      label: "Poser une question au co-pilote",
      icon: MessageSquarePlus,
      shortcut: ["/"],
      keywords: ["chat", "question", "assistant"],
      run: focusComposer,
    },
    ...CHAT_MODE_OPTIONS.map<CommandItem>((option) => ({
      id: `mode-${option.id}`,
      group: "Co-pilote",
      label: `${option.id === chatMode ? "✓ " : ""}Mode de réponse : ${option.label}`,
      description: option.description,
      icon: option.icon,
      keywords: ["mode", option.id],
      run: () => handleChatModeChange(option.id),
    })),
    {
      id: "new-conversation",
      group: "Co-pilote",
      label: "Nouvelle conversation",
      description: "Efface l'historique du chat pour ce cours",
      icon: Trash2,
      disabled: chatMessages.length === 0,
      run: () => void clearMessages(),
    },
    ...visibleStudioSections().map<CommandItem>((section) => ({
      id: `studio-${section.id}`,
      group: "Studio",
      label: getSectionLabel(section.id, language, studyYear),
      description: activeCourse && getSectionValue(activeCourse, section.id) ? "Déjà généré — ouvrir" : "Générer pour le cours ouvert",
      icon: section.icon,
      disabled: !activeCourse,
      run: () => openStudioSection(section.id),
    })),
    ...LAB_TOOLS.map<CommandItem>((tool) => ({
      id: `lab-${tool.id}`,
      group: "Lab",
      label: tool.label,
      description: tool.description,
      icon: tool.icon,
      keywords: tool.keywords,
      run: () => openLabTool(tool.id),
    })),
    {
      id: "add-source",
      group: "Sources",
      label: "Ajouter une source",
      description: "PDF, DOCX, PPTX, TXT, texte collé ou lien web",
      icon: Plus,
      keywords: ["importer", "upload", "polycop"],
      run: () => {
        setIsZen(false);
        setIsSourcesCollapsed(false);
        setIsSplitScreen(false);
        if (!isDesktop) setMobileTab("sources");
        setUploadRequestNonce((n) => n + 1);
      },
    },
    ...courses.map<CommandItem>((course) => ({
      id: `source-${course.id}`,
      group: "Sources",
      label: course.title,
      description: course.id === activeCourse?.id ? "Cours ouvert — afficher le document" : "Ouvrir ce cours",
      icon: course.id === activeCourse?.id ? BookOpen : FileText,
      run: () => (course.id === activeCourse?.id ? void handleShowCourseFile(course.id) : void handleSelectCourse(course.id)),
    })),
    {
      id: "quick-note",
      group: "Espace de travail",
      label: "Note rapide",
      icon: SquarePen,
      shortcut: ["⇧", "N"],
      run: openQuickNote,
    },
    {
      id: "zen",
      group: "Espace de travail",
      label: isZen ? "Quitter le mode Zen" : "Mode Zen — focus sur le co-pilote",
      icon: Focus,
      shortcut: [modKey, "/"],
      run: toggleZen,
    },
    {
      id: "split",
      group: "Espace de travail",
      label: isSplitScreen ? "Quitter l'écran partagé" : "Écran partagé Chat + Studio",
      icon: Columns2,
      disabled: !isDesktop,
      run: () => setIsSplitScreen((prev) => !prev),
    },
    {
      id: "theme",
      group: "Espace de travail",
      label: isDark ? "Passer en mode clair" : "Passer en mode sombre",
      icon: SunMoon,
      shortcut: [modKey, "⇧", "L"],
      run: toggleTheme,
    },
    {
      id: "density",
      group: "Espace de travail",
      label: isCompact ? "Densité confortable" : "Densité compacte",
      icon: Rows3,
      run: () => setDensity(isCompact ? "comfortable" : "compact"),
    },
    {
      id: "reset-layout",
      group: "Espace de travail",
      label: "Réinitialiser la disposition des panneaux",
      icon: RotateCcw,
      run: () => {
        resetSources();
        resetStudio();
        setIsSourcesCollapsed(false);
        setIsStudioCollapsed(false);
        setIsSplitScreen(false);
        setIsZen(false);
      },
    },
    { id: "nav-dashboard", group: "Navigation", label: "Tableau de bord", icon: LayoutDashboard, run: () => router.push("/dashboard") },
    { id: "nav-exam", group: "Navigation", label: "Examen de module (Semaine Bloquée)", icon: ClipboardCheck, run: () => router.push(`/dashboard/module/${moduleId}/exam`) },
    { id: "nav-synthesis", group: "Navigation", label: "Synthèse du module", icon: Workflow, run: () => router.push(`/dashboard/workspace/module/${moduleId}`) },
    { id: "nav-notes", group: "Navigation", label: "Mes notes", icon: NotebookPen, run: () => router.push("/dashboard/notes") },
    { id: "nav-assistant", group: "Navigation", label: "MedArt Assistant", icon: MessageSquarePlus, run: () => router.push("/dashboard/assistant") },
    { id: "nav-settings", group: "Navigation", label: "Paramètres du compte", icon: Settings, run: () => router.push("/dashboard/settings") },
    ...(paletteModules ?? [])
      .filter((m) => m.id !== moduleId)
      .map<CommandItem>((m) => ({
        id: `module-${m.id}`,
        group: "Modules",
        label: m.title,
        description: "Ouvrir le workspace de ce module",
        icon: MonitorCog,
        run: () => router.push(`/dashboard/module/${m.id}`),
      })),
  ];

  // Phones: the glass tab bar shows unless the student is typing (keyboard
  // up, or the chat composer focused) or reading down a conversation; Zen
  // mode has none.
  const hasMobileTabBar = !isDesktop && !isZen;
  const isMobileTabBarShown =
    hasMobileTabBar &&
    keyboardInset === 0 &&
    !(mobileTab === "chat" && isMobileChatInputFocused) &&
    !(mobileTab === "chat" && isTabBarScrollHidden && chatMessages.length > 0);
  // What the chat's composer must clear at the screen's bottom edge: the tab
  // bar while it shows, else the home-indicator strip beyond the composer's
  // own 12 px gap, and nothing above an open keyboard. A focused composer on a
  // phone means the keyboard is up even when iOS pans the page instead of
  // reporting it (keyboardInset 0): the home-indicator lift would then float
  // the composer above the keyboard.
  // Zen mode: its way out takes the tab bar's place, under the composer.
  const isWritingOnPhone = !isDesktop && (keyboardInset > 0 || isMobileChatInputFocused);
  const mobileChatBottomInset = isWritingOnPhone ? 0 : isZen ? safeAreaBottom + ZEN_EXIT_LIFT : isMobileTabBarShown ? tabBarHeight : Math.max(0, safeAreaBottom - 12);

  const copilotProps: ComponentProps<typeof ChatDocumentPanel> = {
    title: moduleTitle,
    dateLabel: today,
    messages: chatMessages,
    busy: isChatBusy,
    isHistoryLoading: !isChatHistoryReady,
    earlier: earlierMessages,
    onLoadEarlier: loadEarlier,
    risingId: risingQuestionId,
    input: chatInput,
    onInputChange: setChatInput,
    onSend: sendFromComposer,
    onAsk: askCopilot,
    onStop: stopReply,
    onRegenerate: regenerateReply,
    onClearHistory: clearChat,
    onAskSelection: askSelection,
    onTranslateSelection: translateSelection,
    onStartTableau: startTableau,
    onReplayTableau: tableau.replay,
    isTableauOpen: tableau.isOpen,
    attachments,
    sentAttachment,
    mode: chatMode,
    onModeChange: handleChatModeChange,
    sources: chatSources,
    onImportFiles: handleImportFiles,
    citationSources,
    onOpenCitationSource: handleViewSourceFile,
    moduleId,
    courseTitle: activeCourse?.title,
    courseSlug: courseChatSlug,
    sourceTextLength: activeCourse?.rawText?.length,
    onNoteSaved,
  };
  const chatPanel = <ChatDocumentPanel ref={chatPanelRef} {...copilotProps} selectedSourceIds={selectedSourceIds} onToggleSource={handleToggleSelectedSource} splitScreen={splitScreen} />;
  // Phones, the chat tab: the same panel, standing on the glass tab bar. Its sources become the course the conversation is about.
  const mobileChatPanel = (
    <ChatDocumentPanel
      ref={chatPanelRef}
      {...copilotProps}
      activeSourceId={activeCourse?.id ?? null}
      onSelectSource={handleSelectCourse}
      onInputFocusChange={setIsMobileChatInputFocused}
      bottomInset={mobileChatBottomInset}
      onReadingScroll={handleChatReadingScroll}
    />
  );

  const studioPanel = (
    <StudioPanel
      sections={STUDIO_SECTIONS}
      openedSection={openedSection}
      openedLabel={openedSectionLabel}
      studyYear={studyYear}
      onItemClick={handleStudioItemClick}
      onCloseSection={closeStudioSection}
      getSectionStatus={getSectionStatus}
      generatingSections={generatingSections}
      lastGeneratedAt={activeCourse?.updatedAt ?? null}
      slidesDecks={slidesDecks}
      onSlidesDeck={handleSlidesDeck}
      liveMarks={liveMarks}
      onLiveMark={handleLiveMark}
      isNoteOpen={isNoteOpen}
      onOpenNote={openNoteEditor}
      onBackFromNote={closeNoteEditor}
      onDeleteNote={discardNote}
      noteContent={noteContent}
      onNoteContentChange={setNoteContent}
      onSaveNote={saveNote}
      isSavingNote={isSavingNote}
      onAskSelection={askSelection}
      onTranslateSelection={translateSelection}
      moduleId={moduleId}
      courseTitle={activeCourse?.title}
      readingKey={activeCourse ? `course-${activeCourse.id}` : null}
      readingReady={!isSwitchingCourse && !(openedSection !== null && generatingSections.has(openedSection))}
      onCollapsedChange={setIsStudioCollapsed}
      collapsed={isStudioCollapsed}
      sectionMasteryPct={sectionMasteryPct}
      unfinishedExplication={unfinishedExplication}
      labTools={LAB_TOOLS}
      openedLabTool={openedLabTool}
      onOpenLabTool={openLabTool}
      onCloseLabTool={closeLabTool}
      labContent={labContent}
      noteTitle={noteTitle}
      onNoteTitleChange={setNoteTitle}
      noteSourceLink={noteSourceLink}
    >
      {studioDetail}
    </StudioPanel>
  );

  // Every pane sits straight on the page's one canvas (.copilot-canvas, painted by the
  // root below): no surface of its own, just a hairline edge — so Sources, the
  // Co-pilot and Studio read as one seamless OLED/gradient space, in both themes.
  const panelShellClasses = cn(
    "flex flex-col overflow-hidden border border-black/[0.06] transition-[border-radius] duration-300 dark:border-white/[0.08]",
    isCompact ? "rounded-2xl" : "rounded-3xl"
  );
  const showSourcesPane = !isZen && !isSplitScreen;
  const showStudioPane = !isZen;
  // Phones: the one pane on screen (Zen keeps the chat whatever the tab).
  const mobilePaneKey =
    isZen || mobileTab === "chat"
      ? "chat"
      : mobileTab === "sources"
        ? "sources"
        : openedSection || openedLabTool || isNoteOpen
          ? "studio-detail"
          : "studio-browse";
  // Phones on the chat: no frame at all — the page's canvas runs to the
  // screen's edges, under the top bar and the glass tab bar alike.
  const isMobileChatPane = !isDesktop && mobilePaneKey === "chat";

  const sourcesPanelProps = {
    courses,
    activeCourseId: activeCourse?.id ?? null,
    isSwitchingCourse,
    onSubmitFile: handleFileSelected,
    onSubmitText: handleTextSubmitted,
    onRetryWithOcr: handleOcrRetry,
    onSelectCourse: handleSelectCourse,
    onShowCourseFile: handleShowCourseFile,
    onDeleteCourse: handleDeleteCourse,
    courseMasteryBySlug,
    uploadRequestNonce,
    loadedCourses,
    loadFailed: coursesFailed,
    onRetryLoad: retryCourses,
  };

  return (
    <div className="copilot-canvas relative flex h-dvh flex-col overflow-hidden" data-density={layout.density}>
      <WorkspaceCommandBar
        moduleTitle={moduleTitle}
        moduleId={moduleId}
        courseTitle={activeCourse?.title ?? null}
        sourceCount={courses.length}
        contextCount={selectedSourceIds.size}
        notesCount={notesCount}
        syncState={syncState}
        syncDetail={syncDetail}
        density={layout.density}
        onDensityChange={setDensity}
        zen={isZen}
        onToggleZen={toggleZen}
        onOpenPalette={openPalette}
        onQuickNote={openQuickNote}
        modKey={modKey}
      />

      {/* On every tab of the phone and in Zen too: without it, a failed list reads as « pas encore de cours ». */}
      {coursesFailed && courses.length === 0 && (
        <div role="alert" className="flex shrink-0 items-center justify-center gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs font-medium text-amber-900 dark:text-amber-100">
          <span className="min-w-0">{tModulePage("coursesLoadFailed", language)}</span>
          <button type="button" onClick={retryCourses} className="shrink-0 rounded-full border border-current px-3 py-1 font-bold">
            {tModulePage("retry", language)}
          </button>
          {keptLessonsOwner() === authUser?.id && (
            <a href="/offline.html" className="shrink-0 rounded-full border border-current px-3 py-1 font-bold">
              {tModulePage("savedLessons", language)}
            </a>
          )}
        </div>
      )}

      {/* Desktop (md+) — resizable 3-pane shell: Sources | Co-pilot | Studio & Lab.
          Each side pane keeps its own icon-rail collapse; the splitters
          between them drag (or ←/→ with the keyboard) and double-click to
          reset. `isDesktop` (useMediaQuery) mounts exactly one of this block
          or the mobile one below. */}
      {isDesktop && (
        <div className={cn("flex min-h-0 flex-1 flex-row overflow-hidden", isCompact ? "gap-2 p-2" : "gap-3 p-3 xl:gap-4 xl:p-4", isZen && "pb-14 xl:pb-14")}>
          <AnimatePresence initial={false}>
            {showSourcesPane && (
              <motion.aside
                key="sources-pane"
                initial={{ opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ type: "spring", stiffness: 420, damping: 38 }}
                className={cn(panelShellClasses, "min-w-0")}
                style={{
                  flex: `0 1 ${isSourcesCollapsed ? 80 : layout.sourcesWidth}px`,
                  minWidth: isSourcesCollapsed ? 80 : Math.round(SOURCES_WIDTH.min * 0.85),
                }}
              >
                <ModuleSourcesPanel
                  {...sourcesPanelProps}
                  isCollapsed={isSourcesCollapsed}
                  onToggleCollapse={handleToggleSourcesCollapsed}
                  selectedSourceIds={selectedSourceIds}
                />
              </motion.aside>
            )}
          </AnimatePresence>

          {showSourcesPane && !isSourcesCollapsed && (
            <ResizeHandle
              onResize={resizeSources}
              onReset={resetSources}
              label="Redimensionner le panneau Sources"
              valueNow={layout.sourcesWidth}
              valueMin={SOURCES_WIDTH.min}
              valueMax={SOURCES_WIDTH.max}
              keyboardDirection={1}
            />
          )}

          {/* min-w — the co-pilot is the one pane that must never be
              squeezed unreadable; the side panes shrink first. */}
          <main className={cn(panelShellClasses, "min-w-[320px] flex-1", isZen && "mx-auto w-full max-w-4xl")}>{chatPanel}</main>

          {showStudioPane && !isStudioCollapsed && !isSplitScreen && (
            <ResizeHandle
              onResize={resizeStudioPane}
              onReset={resetStudio}
              label="Redimensionner le Studio"
              valueNow={layout.studioWidth}
              valueMin={STUDIO_WIDTH.min}
              valueMax={STUDIO_WIDTH.max}
              keyboardDirection={1}
            />
          )}

          <AnimatePresence initial={false}>
            {showStudioPane && (
              <motion.aside
                key="studio-pane"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 16 }}
                transition={{ type: "spring", stiffness: 420, damping: 38 }}
                className={cn(panelShellClasses, "min-w-0")}
                style={
                  isSplitScreen && !isStudioCollapsed
                    ? { flex: "1 1 0px", minWidth: 300 }
                    : { flex: `0 1 ${isStudioCollapsed ? 80 : layout.studioWidth}px`, minWidth: isStudioCollapsed ? 80 : 280 }
                }
              >
                {studioPanel}
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Mobile (<md) — exactly one of Sources/Chat/Studio at a time,
          switched via the bottom tab bar. The Studio tab shows the same
          detail view (studioPanel) as desktop once a section, a Lab tool or
          the note editor is opened; only the browse grid gets the large-card
          mobile treatment. */}
      {!isDesktop && (
        <div
          className="relative flex min-h-0 flex-1 flex-col overflow-hidden transition-[padding-bottom] duration-200 ease-out"
          style={keyboardInset > 0 ? { paddingBottom: keyboardInset } : undefined}
        >
          {/* Edge-to-edge on phones: the whole width goes to Sources / Chat /
              Studio. The chat has no frame at all — its canvas runs to the
              screen's edges and under the glass tab bar, which lifts the
              composer instead (bottomInset); the other panes keep their
              surface and end above the bar. */}
          <div
            className={cn(
              "min-h-0 flex-1",
              isMobileChatPane ? "flex flex-col overflow-hidden" : cn(panelShellClasses, "rounded-none border-0")
            )}
            style={!isMobileChatPane && isMobileTabBarShown ? { paddingBottom: tabBarHeight } : undefined}
          >
            {/* One keyed pane per tab (and per Studio browse / detail view):
                each switch replays motion-swap (app/globals.css) instead of
                swapping the whole screen in a single frame. */}
            <div key={mobilePaneKey} className="motion-swap flex min-h-0 flex-1 flex-col">
            {mobilePaneKey === "sources" && <ModuleSourcesPanel variant="mobile" {...sourcesPanelProps} />}
            {mobilePaneKey === "chat" && mobileChatPanel}
            {mobilePaneKey === "studio-detail" && studioPanel}
            {mobilePaneKey === "studio-browse" && (
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                  <div className="shrink-0">
                  <MobileStudioCards
                    sections={STUDIO_SECTIONS}
                    getSectionStatus={getSectionStatus}
                    generatingSections={generatingSections}
                    onItemClick={handleStudioItemClick}
                    studyYear={studyYear}
                    sectionMasteryPct={sectionMasteryPct}
                    unfinishedExplication={unfinishedExplication}
                  />
                  </div>
                  {/* The pane ends above the glass tab bar (its height is reserved as padding below the pane): no clearance, just air. */}
                  <section aria-label="MedArt Lab" className="space-y-2 px-3 pb-6 pt-1" data-tour="ws-lab">
                    <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">MedArt Lab</p>
                    <div className="grid grid-cols-2 gap-2" onClickCapture={tileHalo}>
                      {LAB_TOOLS.map((tool) => {
                        const ToolIcon = tool.icon;
                        return (
                          <motion.button
                            key={tool.id}
                            type="button"
                            data-halo
                            whileTap={{ scale: 0.97 }}
                            onClick={() => openLabTool(tool.id)}
                            className={cn("flex min-h-[72px] flex-col items-start justify-between gap-2 rounded-2xl border p-3 text-left", tool.tint.bg)}
                          >
                            <ToolIcon className={cn("h-5 w-5", tool.tint.icon)} />
                            <span className="text-xs font-semibold leading-tight text-foreground">{tool.label}</span>
                          </motion.button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={openQuickNote}
                      data-tour="ws-note"
                      className="mt-1 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 py-3 text-sm font-semibold text-white shadow-[0_8px_20px_-8px_rgba(14,165,233,0.75)]"
                    >
                      <SquarePen className="h-4 w-4" />
                      Ajouter une note
                    </button>
                  </section>
                </div>
              )}
            </div>
          </div>

          {/* Glass, over the pane; slides away while the student types or reads down the chat. None in Zen mode. */}
          {hasMobileTabBar && (
            <MobileWorkspaceTabBar ref={setTabBarNode} active={mobileTab} onChange={handleMobileTabChange} hidden={!isMobileTabBarShown} />
          )}
        </div>
      )}

      <AnimatePresence>
        {/* On a strip of its own under the Copilot, never over its bar or its text; gone while a phone's keyboard is up. */}
        {isZen && !isWritingOnPhone && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="pointer-events-none fixed inset-x-0 bottom-[11px] z-30 flex justify-center max-md:bottom-[calc(env(safe-area-inset-bottom)+10px)]"
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={toggleZen}
                  className="pointer-events-auto flex items-center gap-2 rounded-full border border-[color-mix(in_oklab,var(--border)_80%,transparent)] bg-[color-mix(in_oklab,var(--card)_90%,transparent)] px-4 py-2 text-xs font-semibold text-foreground shadow-glass backdrop-blur-md transition-colors hover:border-primary-300"
                >
                  <Focus className="h-3.5 w-3.5 text-primary-500" />
                  Mode Zen — afficher tous les panneaux
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {modKey} + / pour basculer
              </TooltipContent>
            </Tooltip>
          </motion.div>
        )}
      </AnimatePresence>

      <CommandPalette open={isPaletteOpen} onOpenChange={setIsPaletteOpen} items={paletteItems} groupOrder={PALETTE_GROUPS} />

      {fileViewerCourse !== null && (
        <CourseViewer
          title={fileViewerCourse.title}
          fileUrl={fileViewerCourse.sourceFileUrl ?? null}
          rawText={fileViewerCourse.rawText ?? ""}
          onClose={closeFileViewer}
        />
      )}

      {tableau.overlay}
    </div>
  );
}
