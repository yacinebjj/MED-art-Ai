"use client";

import { memo, useEffect, useLayoutEffect, useRef, useState, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Bold,
  ChevronDown,
  ChevronRight,
  Code,
  Eye,
  FileDown,
  Heading2,
  Italic,
  LayoutGrid,
  Link2,
  List,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  MoreVertical,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  PencilLine,
  Redo2,
  Sparkles,
  SquarePen,
  Trash2,
  Undo2,
} from "lucide-react";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip";
import { Select } from "@/components/ui/Select";
import { useLanguageStore } from "@/store/useLanguageStore";
import { AiLanguageSelect } from "@/components/course/workspace/AiLanguageSelect";
import { Kbd } from "@/components/course/workspace/os/Kbd";
import { useTheme } from "next-themes";
import { DARK_MARKDOWN_COMPONENTS, DARK_PROSE_CLASSES, MARKDOWN_COMPONENTS, PROSE_CLASSES } from "@/lib/markdown";
import { loadPdfExport, selectionToolbar } from "@/lib/on-demand";
import { LAB_HEADING_ICON, type LabToolDescriptor, type LabToolId } from "@/lib/workspace-lab";
import { TourReplayButton } from "@/components/onboarding/TourReplayButton";
import { useTourBlocker } from "@/lib/onboarding/onboarding-context";
import { STUDIO_TOOL_TOURS } from "@/lib/onboarding/tour-ids";
import { type PodcastDialect } from "@/lib/ai/podcast-prompts";
import type { LiveMark } from "@/lib/live-courses";
import type { DeckAct } from "@/lib/slides/client";
import type { DeckMark } from "@/lib/slides/types";
import { tileHalo } from "@/lib/tile-halo";
import { cn } from "@/lib/utils";
import { useTextSelection } from "@/hooks/useTextSelection";
import { useBackCloses } from "@/hooks/useBackCloses";
import { useReadingSurface } from "@/hooks/useReadingSurface";
import { pasteIntoNote } from "@/hooks/useBlockPaste";
import { readingKey as buildReadingKey } from "@/lib/reading/keys";
import { useLanguage, type Language } from "@/providers/LanguageProvider";
import { tStudio, getSectionLabel, unfinishedExplicationText, type UnfinishedExplicationView } from "@/lib/translations/studio";
import { GeneratingRotatingLabel } from "@/components/course/workspace/GeneratingRotatingLabel";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Button } from "@/components/ui/Button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";
import { plainMarkdown } from "@/components/reader/lazy-readers";
import type { DemoSection, DemoSectionId } from "@/lib/demo-content";

// The note preview's Markdown renderer is its own chunk (components/reader/lazy-readers.ts):
// react-markdown used to ride in the module workspace's first download for this
// rarely opened view. Fetched as the note editor opens, well before "Aperçu" or the PDF export.

/** Resolves once `element` has rendered content (the lazy preview), or after `maxMs` at worst. */
function waitForContent(getElement: () => HTMLElement | null, maxMs: number): Promise<void> {
  const deadline = performance.now() + maxMs;
  return new Promise((resolve) => {
    const check = () => {
      const element = getElement();
      if ((element && element.childElementCount > 0) || performance.now() > deadline) resolve();
      else requestAnimationFrame(check);
    };
    check();
  });
}

export type SectionStatus = "available" | "needs_generation";

/**
 * Pre-generation options gathered from a tile's own arrow/dropdown menu (see
 * TileOptionsMenu below) — a superset covering every section type, with only
 * the fields relevant to the clicked section ever populated by the caller
 * (app/dashboard/module/[id]/page.tsx routes each into the right fetch:
 * language/customPrompt into /api/studio/generate's body, dialect into
 * /api/studio/podcast's).
 */
export interface TileGenerationOptions {
  language?: "fr" | "en";
  /** Explication tile only. */
  customPrompt?: string;
  /** Podcast Audio tile only. */
  dialect?: PodcastDialect;
}

/** Sections whose grid tile gets the arrow/options menu — every real study mode except Exemples & Analogies and the Infographie / Fiche de Synthèse (French only, one fixed image model: nothing to choose), which stay direct, no-menu clicks by explicit product decision. Exported so MobileStudioCards.tsx (a completely separate component tree for the mobile browse view) gates its own equivalent menu identically instead of drifting out of sync. */
export const SECTIONS_WITH_OPTIONS_MENU: ReadonlySet<DemoSectionId> = new Set([
  "explication",
  "resume",
  "cas_clinique",
  "qcm",
  "audio",
]);

/** One row of the list of results. */
interface ResultRow {
  section: DemoSection;
  key: string;
  label: string;
  at: string | null;
  open: () => void;
  remove?: () => void;
}

interface StudioPanelProps {
  sections: DemoSection[];
  openedSection: DemoSectionId | null;
  openedLabel: string;
  onItemClick: (id: DemoSectionId) => void;
  /** Fires from a tile's arrow/options menu "Générer" button — same generation as onItemClick, but carrying the student's chosen language/prompt/model/dialect. Optional: a caller that omits this simply never renders the arrow (every tile falls back to a plain onItemClick-only button). */
  onItemClickWithOptions?: (id: DemoSectionId, options: TileGenerationOptions) => void;
  onCloseSection: () => void;
  getSectionStatus: (id: DemoSectionId) => SectionStatus;
  /** A Set, not a single id — several sections can now generate concurrently (a student clicking Résumé no longer blocks clicking Cas Clinique before the first finishes). Each tile checks its OWN membership (`.has(section.id)`), never a single shared value. */
  generatingSections: Set<DemoSectionId>;
  /** ISO timestamp of the active course's last section save (studio_courses.updated_at) — powers the "Récemment généré" list's relative-time label (RelativeTime). Same value for every row today (row-level, not per-section — see StudioCourseFull's own comment); null before anything has ever been generated. */
  lastGeneratedAt: string | null;
  /** The course's finished presentations (Slides tile): each one is a result of its own, with its language and its date. */
  slidesDecks: readonly DeckMark[];
  onSlidesDeck: (deck: DeckMark, act: DeckAct) => void;
  /** The course as saved on the board (Cours au Tableau Live tile), one result per language too. */
  liveMarks: readonly LiveMark[];
  onLiveMark: (mark: LiveMark) => void;
  isNoteOpen: boolean;
  onOpenNote: () => void;
  onBackFromNote: () => void;
  onDeleteNote: () => void;
  noteContent: string;
  onNoteContentChange: (value: string) => void;
  onSaveNote: () => void;
  isSavingNote: boolean;
  onAskSelection: (text: string) => void;
  onTranslateSelection: (text: string) => void;
  /** Passed straight through to TextSelectionToolbar's "Add Note" — see that component's own doc comment. Optional: omitted by callers with no module in scope. */
  moduleId?: number;
  courseTitle?: string;
  /** Passed straight through to TextSelectionToolbar so a saved highlight POSTs against the right course (see /api/highlights) — omitted by callers with no fixed slug (e.g. the generic numeric-id module workspace, which has no equivalent yet). Without this, TextSelectionToolbar's save silently no-ops. */
  courseSlug?: string;
  /**
   * Identifies the course being read (e.g. `course-42`, lib/reading/keys.ts):
   * every opened section and Lab tool becomes a reading surface under it
   * (hooks/useReadingSurface.ts) — highlights saved to the account and the
   * reading position restored. Omitted, `courseSlug` is used; with neither,
   * nothing is remembered.
   */
  readingKey?: string | null;
  /** False while the opened section is still loading or being generated: its reading position is restored once it is true. */
  readingReady?: boolean;
  /** The course's Explication when it is not finished: waiting for the student's connection, or stopped with parts already written. Null otherwise. */
  unfinishedExplication?: UnfinishedExplicationView | null;
  /** Notified whenever the internal collapse toggle fires — the panel's own root controls its ephemeral (w-20 vs w-full) width, but the page-level `<aside>` wrapping it may want to shrink/grow its own fixed width in lockstep (see app/dashboard/module/[id]/page.tsx). Optional: a caller that omits this still gets a fully working collapse, just without the outer wrapper reacting. */
  onCollapsedChange?: (collapsed: boolean) => void;
  /** Controlled collapse — when provided, the caller owns the state (onCollapsedChange then just requests a change). Lets the page re-open the panel itself, e.g. for a quick note. Omitted, the panel keeps its own internal state. */
  collapsed?: boolean;
  /** The student's own curriculum level (StudentCurriculumProfile.academicYear.level, types/academic.ts) — only ever changes the "Cas Clinique" tile's own label (see lib/translations/studio.ts's getSectionLabel); every other tile ignores it. Optional: a caller that omits this simply always gets the standard "Cas Cliniques" label. */
  studyYear?: number | null;
  /**
   * Purely a VISUAL signal — any actual gate lives entirely in the caller's
   * onItemClick, never here. The caller no longer passes this (the earlier
   * "every section but Explication requires it to exist first" product gate
   * was reversed by explicit request — every Studio section is independently
   * generatable now, on every screen size), so every tile renders unlocked.
   * Kept as a real, general capability for a future caller that DOES want
   * per-tile locking — omitted entirely (or an empty Set) renders every tile
   * unlocked.
   */
  lockedSections?: Set<DemoSectionId>;
  /**
   * Real, already-fetched mastery percentage (0-100) for whichever sections
   * the caller has one for — today only ever "qcm" (course_mastery, see
   * app/dashboard/module/[id]/page.tsx's courseMasteryBySlug). Renders a
   * small ProgressRing on that tile (and its "Récemment généré" row)
   * instead of the plain dot once the section is available. Never
   * fabricated: a section with no entry here just keeps the plain dot.
   */
  sectionMasteryPct?: Partial<Record<DemoSectionId, number>>;
  /** "MedArt Lab" tool cards rendered under the Studio tiles (see lib/workspace-lab.ts). Optional: omitted, no Lab section. */
  labTools?: LabToolDescriptor[];
  openedLabTool?: LabToolId | null;
  onOpenLabTool?: (id: LabToolId) => void;
  onCloseLabTool?: () => void;
  /** The opened Lab tool's own UI, rendered by the caller (same pattern as `children` for a Studio section). */
  labContent?: React.ReactNode;
  /** Note editor title (defaults to the course title upstream). Optional: omitted, the editor shows a static heading. */
  noteTitle?: string;
  onNoteTitleChange?: (value: string) => void;
  /** Markdown link back to the active course, inserted by the note editor's "Lier au cours" button — the note → course half of the link (the course → notes half is the command bar's notes counter). */
  noteSourceLink?: { label: string; href: string } | null;
  children: React.ReactNode;
}

/** Contrasted, interactive icon-button style for panel chrome (collapse/expand controls). */
const PANEL_ICON_BUTTON_CLASSES =
  "p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-accent transition-all duration-300 active:scale-[0.94]";

const TOOLBAR_BUTTON_CLASSES =
  "rounded-lg p-1.5 text-muted-foreground transition-all duration-300 hover:bg-accent hover:text-foreground active:scale-[0.94]";

/**
 * Glassmorphism icon-button style for the exit control on the fullscreen
 * (isSectionExpanded) overlay specifically — deliberately distinct from
 * PANEL_ICON_BUTTON_CLASSES above. Matches, verbatim, the "floating glass
 * pill" back-button recipe already established for full-viewport surfaces
 * elsewhere in the app (see the "Retour aux groupes" link in
 * components/groups/ChatRoom.tsx: border-white/20 + bg-white/10 +
 * backdrop-blur-md + rounded-full), so exiting Studio's own full-viewport
 * mode gets the same affordance a student already knows from that other
 * immersive surface, not a plain flat icon button.
 */
const GLASS_EXIT_BUTTON_CLASSES =
  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10 text-foreground shadow-lg backdrop-blur-md transition-all duration-200 hover:-translate-x-0.5 hover:bg-white/20 active:scale-90";

/**
 * Same "floating glass pill" recipe as GLASS_EXIT_BUTTON_CLASSES above, minus
 * the horizontal hover-shift — that motion reads as "step back" and belongs
 * to the exit control alone. Used for any other icon trigger placed on the
 * same full-viewport glass overlay header (the "..." options menu next to
 * it).
 */
const GLASS_ICON_BUTTON_CLASSES =
  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10 text-foreground shadow-lg backdrop-blur-md transition-all duration-200 hover:bg-white/20 active:scale-90";

/**
 * Solid (non-alpha) background for the detail view, covering the whole right
 * panel while a section is open. Deliberately NOT using `/NN` opacity
 * suffixes — on the fixed, full-viewport expanded overlay below, a
 * translucent background lets the Chat/Sources text underneath show through
 * and overlap with this view's own text, making both unreadable.
 * One surface for every section: the workspace canvas's own clean white and
 * deep blue-black (.copilot-canvas, app/globals.css), so an opened section
 * reads as part of the Co-pilot and Sources space (product order 2026-11-12,
 * replacing the 2026-11-06 zinc).
 */
const SECTION_DETAIL_SURFACE = "bg-[#f8fafc] dark:bg-[#04060a]";
const SECTION_DETAIL_BG: Record<DemoSectionId, string> = {
  explication: SECTION_DETAIL_SURFACE,
  resume: SECTION_DETAIL_SURFACE,
  cas_clinique: SECTION_DETAIL_SURFACE,
  qcm: SECTION_DETAIL_SURFACE,
  tableau_live: SECTION_DETAIL_SURFACE,
  slides: SECTION_DETAIL_SURFACE,
  infographic: SECTION_DETAIL_SURFACE,
  audio: SECTION_DETAIL_SURFACE,
};

/**
 * One identity for every Studio tile, the Co-pilot's own (product order
 * 2026-11-12: "one cohesive palette across Copilot, Studio and Sources" —
 * it replaces the 2026-11-06 graphite): the same deep translucent surface on
 * the shared canvas and the MedArt blue on every icon, like the Copilot's
 * suggestion pills, for all seven modes — the label and the icon tell them
 * apart. `dot`, the "already generated" mark, stays a muted emerald (a
 * state, not decoration). Exported for MobileStudioCards' large-card grid,
 * so both surfaces stay identical. Spelled out as literal classes:
 * Tailwind's JIT scanner only generates CSS for class names it can see
 * verbatim in source.
 */
const STUDIO_TILE_TINT = {
  bg: "border-black/[0.06] bg-white/75 dark:border-white/[0.08] dark:bg-white/[0.04]",
  icon: "text-sky-600 dark:text-sky-300",
  dot: "bg-emerald-500/90 dark:bg-emerald-400/90",
};
export const TILE_TINTS: Record<DemoSectionId, { bg: string; icon: string; dot: string }> = {
  explication: STUDIO_TILE_TINT,
  resume: STUDIO_TILE_TINT,
  cas_clinique: STUDIO_TILE_TINT,
  qcm: STUDIO_TILE_TINT,
  tableau_live: STUDIO_TILE_TINT,
  slides: STUDIO_TILE_TINT,
  infographic: STUDIO_TILE_TINT,
  audio: STUDIO_TILE_TINT,
};

/** Hover for a Studio or Lab tile: the surface firms up and lifts on a soft MedArt-blue glow — no motion of the tile itself (its icon carries the micro-interaction). */
const STUDIO_TILE_HOVER_CLASSES =
  "hover:border-sky-500/25 hover:bg-white hover:shadow-[0_10px_26px_-14px_rgba(14,165,233,0.5)] dark:hover:border-sky-400/25 dark:hover:bg-white/[0.07] dark:hover:shadow-[0_10px_30px_-14px_rgba(14,165,233,0.4)]";

/** The note under the tiles about an Explication that is not finished. */
const UNFINISHED_NOTE_CLASSES =
  "rounded-xl border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300";

/** The icon inside a Studio or Lab tile rises and grows a touch while its tile is hovered. */
const STUDIO_TILE_ICON_MOTION_CLASSES =
  "transition-transform duration-200 ease-out group-hover:-translate-y-1 group-hover:scale-110";

/**
 * "..." trigger + menu for the OPENED section's own detail-view header (both
 * the inline collapsed header and the fullscreen overlay header below) —
 * mirrors the identical DropdownMenu used further down for each "Récemment
 * généré" list row. No Studio tile offers "Régénérer": every section is
 * generated once, then only viewed.
 */
function SectionOptionsMenu({ triggerClassName }: { triggerClassName: string }) {
  const { language } = useLanguage();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Options" className={triggerClassName}>
          <MoreVertical className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem>{tStudio("delete", language)}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Compact trigger for the shared Radix `Select` (components/ui/Select.tsx) inside a tile's generation-options popover. */
const TILE_SELECT_TRIGGER_CLASSES = "rounded-lg px-2.5 py-1.5 text-left text-xs font-medium shadow-none [&>span:first-child]:line-clamp-1";

/** The single language list used by every generation-options popover — Studio tiles (desktop and mobile share TileOptionsMenu). */
const LANGUAGE_OPTIONS = [
  { value: "fr", label: "🇫🇷 Français" },
  { value: "en", label: "🇬🇧 English" },
];

const PODCAST_DIALECT_OPTIONS = [
  { value: "fr", label: "🇫🇷 Français" },
  { value: "en", label: "🇬🇧 English" },
];

/**
 * Pre-generation options popover for one grid tile — a hand-rolled floating
 * panel (not the shared DropdownMenu/Radix primitive used everywhere else in
 * this file) specifically because it hosts real form controls (a `<select>`,
 * a `<textarea>`) that Radix's DropdownMenuContent would auto-close on
 * interacting with, since it isn't built to host a form. A fixed
 * transparent backdrop behind it (z-40, this panel at z-50) closes it on any
 * outside click — the same "click away to dismiss" behavior a Radix menu
 * gets for free.
 */
/** Exported so MobileStudioCards.tsx (mobile's own separate browse-view component, not this file's grid) can reuse the exact same pre-generation options popover instead of maintaining a second, divergent implementation. */
export function TileOptionsMenu({
  sectionId,
  language,
  onClose,
  onGenerate,
}: {
  sectionId: DemoSectionId;
  language: Language;
  onClose: () => void;
  onGenerate: (options: TileGenerationOptions) => void;
}) {
  // The content language is the GLOBAL choice (store/useLanguageStore.ts):
  // changing it here changes it for every other tile and Lab tool too, and a
  // plain tile click (no popover) generates in it as well.
  const contentLanguage = useLanguageStore((state) => state.language);
  const setContentLanguage = useLanguageStore((state) => state.setLanguage);
  const [draftCustomPrompt, setDraftCustomPrompt] = useState("");
  // Podcast keeps its own dialect list; it starts on the global language
  // (plain English, not the mixed Darija variant) when English is selected.
  const [draftDialect, setDraftDialect] = useState<PodcastDialect>(() => (contentLanguage === "en" ? "en" : "fr"));

  // Rendered in a portal with fixed positioning, anchored to the tile: as a
  // plain `absolute` child it lived inside the Studio's scrolling grid
  // (overflow-y-auto), which clipped it near the panel's edges.
  const anchorRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const PANEL_WIDTH = 256;
    const MARGIN = 8;
    function place() {
      const anchor = anchorRef.current?.parentElement;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const panelHeight = panelRef.current?.offsetHeight ?? 220;
      const spaceBelow = window.innerHeight - rect.bottom - MARGIN;
      const openAbove = spaceBelow < panelHeight && rect.top - MARGIN > spaceBelow;
      const top = openAbove
        ? Math.max(MARGIN, rect.top - panelHeight - 4)
        : Math.max(MARGIN, Math.min(rect.bottom + 4, window.innerHeight - panelHeight - MARGIN));
      const left = Math.max(MARGIN, Math.min(rect.right - PANEL_WIDTH, window.innerWidth - PANEL_WIDTH - MARGIN));
      setPosition((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left }));
    }
    place();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    if (panelRef.current) observer?.observe(panelRef.current);
    window.addEventListener("resize", place);
    // capture: also follows scrolling of the Studio panel itself, not just the window.
    window.addEventListener("scroll", place, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  function handleGenerate() {
    const options: TileGenerationOptions =
      sectionId === "audio"
        ? { dialect: draftDialect }
        : sectionId === "explication"
          ? { language: contentLanguage, customPrompt: draftCustomPrompt.trim() || undefined }
          : { language: contentLanguage };
    onGenerate(options);
    onClose();
  }

  return (
    <>
      <span ref={anchorRef} hidden aria-hidden />
      {createPortal(
        <>
          <button
            type="button"
            aria-label={tStudio("collapsePanelAria", language)}
            tabIndex={-1}
            className="fixed inset-0 z-[1040] cursor-default"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
          />
          <div
            ref={panelRef}
            role="dialog"
            aria-label={language === "fr" ? "Options de génération" : "Generation options"}
            onClick={(e) => e.stopPropagation()}
            style={position ? { top: position.top, left: position.left } : { top: 0, left: 0, visibility: "hidden" }}
            className="fixed z-[1050] w-64 space-y-2.5 rounded-xl border border-border bg-card p-3 text-left shadow-glass dark:shadow-glass-dark"
          >
            {sectionId === "audio" ? (
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {language === "fr" ? "Langue / dialecte" : "Language / dialect"}
                </p>
                <Select
                  aria-label={language === "fr" ? "Langue / dialecte" : "Language / dialect"}
                  value={draftDialect}
                  onValueChange={(value) => setDraftDialect(value as PodcastDialect)}
                  options={PODCAST_DIALECT_OPTIONS}
                  className={TILE_SELECT_TRIGGER_CLASSES}
                />
              </div>
            ) : (
              <>
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {language === "fr" ? "Langue (tout le Studio et le Lab)" : "Language (whole Studio and Lab)"}
                  </p>
                  <Select
                    aria-label={language === "fr" ? "Langue (tout le Studio et le Lab)" : "Language (whole Studio and Lab)"}
                    value={contentLanguage}
                    onValueChange={(value) => setContentLanguage(value === "en" ? "en" : "fr")}
                    options={LANGUAGE_OPTIONS}
                    className={TILE_SELECT_TRIGGER_CLASSES}
                  />
                </div>
                {sectionId === "explication" && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {language === "fr" ? "Consigne personnalisée" : "Custom instructions"}
                    </p>
                    <textarea
                      value={draftCustomPrompt}
                      onChange={(e) => setDraftCustomPrompt(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      placeholder={language === "fr" ? "Décris ce que tu veux détailler..." : "Describe what you want to detail..."}
                      rows={3}
                      className="w-full resize-none rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary-400"
                    />
                  </div>
                )}
              </>
            )}
            <Button size="sm" className="w-full rounded-lg" onClick={handleGenerate}>
              {tStudio("generateAction", language)}
            </Button>
          </div>
        </>,
        document.body
      )}
    </>
  );
}

/**
 * Right "Studio" panel: a grid of the course's real study modes (no
 * fabricated "Audio Overview"/"Flashcards" tiles for features this app
 * doesn't have — every tile here leads to a real, working section) plus a
 * "recent generations" list, an "Add note" FAB, and a note-editor mockup.
 * Toggles between "browse" (grid + list) and "detail" (opened section
 * content, rendered by the caller and passed as `children`) internally, and
 * the detail view can itself expand into a full-viewport overlay.
 *
 * Memoized: the module page re-renders on every keystroke in its Co-pilot and
 * every streamed paint; with stable props (the page's useCallback/useMemo) the
 * Studio skips those renders.
 */
export const StudioPanel = memo(function StudioPanel({
  sections,
  openedSection,
  openedLabel,
  onItemClick,
  onItemClickWithOptions,
  onCloseSection,
  getSectionStatus,
  generatingSections,
  lastGeneratedAt,
  slidesDecks,
  onSlidesDeck,
  liveMarks,
  onLiveMark,
  isNoteOpen,
  onOpenNote,
  onBackFromNote,
  onDeleteNote,
  noteContent,
  onNoteContentChange,
  onSaveNote,
  isSavingNote,
  onAskSelection,
  onTranslateSelection,
  moduleId,
  courseTitle,
  courseSlug,
  readingKey,
  readingReady = true,
  onCollapsedChange,
  collapsed,
  studyYear,
  lockedSections,
  sectionMasteryPct,
  labTools,
  openedLabTool = null,
  onOpenLabTool,
  onCloseLabTool,
  labContent,
  noteTitle,
  onNoteTitleChange,
  noteSourceLink,
  unfinishedExplication,
  children,
}: StudioPanelProps) {
  const { language } = useLanguage();
  const [isSectionExpanded, setIsSectionExpanded] = useState(false);
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const isCollapsed = collapsed ?? internalCollapsed;
  const [optionsMenuFor, setOptionsMenuFor] = useState<DemoSectionId | null>(null);
  const { containerRef, container, tooltipRef, selection, clearSelection } = useTextSelection();
  const { Component: SelectionToolbar } = selectionToolbar.useLoaded(selection !== null);
  const noteTextareaRef = useRef<HTMLTextAreaElement>(null);
  const notePreviewRef = useRef<HTMLDivElement>(null);
  const [isNotePreview, setIsNotePreview] = useState(false);
  const [isExportingNote, setIsExportingNote] = useState(false);
  // The preview's renderer, fetched as the note editor opens.
  const { Component: PlainMarkdown } = plainMarkdown.useLoaded(isNoteOpen);
  // Only read by the note preview, which renders after a click — never during SSR.
  const { resolvedTheme } = useTheme();
  const isDarkTheme = resolvedTheme === "dark";
  // A Lab tool only counts as "open" while no Studio section is — the two
  // share the detail area, and a section always wins.
  const openedLab = !openedSection && openedLabTool ? labTools?.find((tool) => tool.id === openedLabTool) ?? null : null;
  const isDetailOpen = Boolean(openedSection || openedLab);
  const detailContent = openedSection ? children : openedLab ? labContent : null;

  // The opened section (or Lab tool) is a reading surface: its highlights are
  // kept in the student's account and its reading position is restored —
  // inline or in the expanded overlay alike (both use `containerRef`).
  const readingBase = readingKey ?? (courseSlug ? buildReadingKey("slug", courseSlug) : null);
  const openedReadingPart = openedSection ?? (openedLab ? `lab-${openedLab.id}` : null);
  const surfaceKey = readingBase && openedReadingPart ? buildReadingKey(readingBase, openedReadingPart) : null;
  useReadingSurface(isNoteOpen ? null : container, { key: surfaceKey, ready: readingReady });

  /** Inserts `text` at the cursor (replacing any selection) — used by the heading/list/source-link buttons. */
  function insertAtNoteCursor(text: string) {
    const el = noteTextareaRef.current;
    if (!el) {
      onNoteContentChange(`${noteContent}${text}`);
      return;
    }
    const { selectionStart, selectionEnd, value } = el;
    const next = `${value.slice(0, selectionStart)}${text}${value.slice(selectionEnd)}`;
    onNoteContentChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = selectionStart + text.length;
      el.setSelectionRange(cursor, cursor);
    });
  }

  /** Prefixes the current line(s) with a Markdown block marker ("## ", "- "). */
  function prefixNoteLines(prefix: string) {
    const el = noteTextareaRef.current;
    if (!el) return;
    const { selectionStart, selectionEnd, value } = el;
    const lineStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
    const block = value.slice(lineStart, selectionEnd);
    const prefixed = block
      .split("\n")
      .map((line) => (line.startsWith(prefix) ? line : `${prefix}${line}`))
      .join("\n");
    onNoteContentChange(`${value.slice(0, lineStart)}${prefixed}${value.slice(selectionEnd)}`);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(lineStart, lineStart + prefixed.length);
    });
  }

  /** Print-to-PDF through the same isolated iframe pipeline the Assistant's "Exporter en PDF" uses (lib/assistant-export.ts) — the app's own @media print guard never applies inside that iframe. */
  async function handleExportNotePdf() {
    if (!noteContent.trim()) return;
    setIsExportingNote(true);
    // The preview's renderer is a lazy chunk: loaded before the preview shows.
    await plainMarkdown.preload().catch(() => undefined);
    setIsNotePreview(true);
    // One frame so the preview (the HTML source of the export) is mounted…
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    // …and its Markdown actually rendered (never an empty export).
    await waitForContent(() => notePreviewRef.current, 3000);
    try {
      const html = notePreviewRef.current?.innerHTML ?? "";
      const { exportReplyToPdf } = await loadPdfExport();
      await exportReplyToPdf({ title: noteTitle?.trim() || courseTitle || "Note MedArt", html });
    } catch (error) {
      console.error("[studio:note] Export PDF impossible:", error);
    } finally {
      setIsExportingNote(false);
    }
  }

  const noteWordCount = noteContent.trim() ? noteContent.trim().split(/\s+/).length : 0;

  /**
   * The note editor is a plain <textarea> (Markdown source, rendered as
   * Markdown elsewhere in the app — same convention as Notes), not a
   * contentEditable rich-text surface, so there's no execCommand-style
   * "apply bold" to call. Wrapping the current selection in the matching
   * Markdown markers is the correct, real equivalent for a plain-text
   * input — was previously entirely unwired (every toolbar button below
   * had no onClick at all).
   */
  function wrapNoteSelection(before: string, after: string = before) {
    const el = noteTextareaRef.current;
    if (!el) return;
    const { selectionStart, selectionEnd, value } = el;
    const selected = value.slice(selectionStart, selectionEnd);
    const next = `${value.slice(0, selectionStart)}${before}${selected}${after}${value.slice(selectionEnd)}`;
    onNoteContentChange(next);
    // Restore focus + a sensible selection (the wrapped text itself, or the
    // cursor between the markers if nothing was selected) on the NEXT tick —
    // onNoteContentChange re-renders the controlled value first.
    requestAnimationFrame(() => {
      el.focus();
      const cursorStart = selectionStart + before.length;
      const cursorEnd = cursorStart + selected.length;
      el.setSelectionRange(cursorStart, cursorEnd);
    });
  }

  /** Strips the common Markdown markers this toolbar itself inserts from the current selection — the "Normal" (clear formatting) button. */
  function clearNoteSelectionFormatting() {
    const el = noteTextareaRef.current;
    if (!el) return;
    const { selectionStart, selectionEnd, value } = el;
    const selected = value.slice(selectionStart, selectionEnd);
    const cleaned = selected.replace(/\*\*(.*?)\*\*/g, "$1").replace(/\*(.*?)\*/g, "$1").replace(/`(.*?)`/g, "$1");
    const next = `${value.slice(0, selectionStart)}${cleaned}${value.slice(selectionEnd)}`;
    onNoteContentChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(selectionStart, selectionStart + cleaned.length);
    });
  }

  /** Native undo/redo history for the textarea — a controlled React input still accumulates the browser's own edit history as the student types, so execCommand can drive it directly; there is no simpler reliable equivalent for a plain <textarea>. */
  function triggerNoteHistory(command: "undo" | "redo") {
    noteTextareaRef.current?.focus();
    document.execCommand(command);
  }

  function toggleCollapsed() {
    if (collapsed !== undefined) {
      onCollapsedChange?.(!collapsed);
      return;
    }
    setInternalCollapsed((prev) => {
      const next = !prev;
      onCollapsedChange?.(next);
      return next;
    });
  }

  const detailBg = openedSection ? SECTION_DETAIL_BG[openedSection] : "";

  // A freshly-opened (or closed) section always starts collapsed — otherwise
  // switching from an expanded item straight to another one would carry the
  // expanded state over to content the student never asked to maximize.
  useEffect(() => {
    setIsSectionExpanded(false);
  }, [openedSection, openedLabTool]);

  // Escape closes the expanded overlay, matching every real Dialog in this
  // app (Radix's DismissableLayer closes on Escape by default) — this
  // overlay is a hand-rolled portal, not a Dialog, so it never got that for
  // free. Only listens while actually expanded, so it can never intercept
  // Escape meant for something else (a Radix Dialog stacked on top, a
  // browser feature) the rest of the time.
  useEffect(() => {
    if (!isSectionExpanded) return;
    function handleKeyDown(e: KeyboardEvent) {
      // A tool inside the overlay that already handled Escape (deselecting a
      // mind-map node, cancelling a bookmark edit) must not also close it.
      if (e.key === "Escape" && !e.defaultPrevented) setIsSectionExpanded(false);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSectionExpanded]);

  useBackCloses(isSectionExpanded && isDetailOpen, () => setIsSectionExpanded(false));

  // The expanded overlay's portal sits above any tour: none may start under it.
  useTourBlocker(isSectionExpanded);

  // Portal-mount guard: `document` doesn't exist during SSR, and mounting a
  // portal on the very first client render (before hydration settles) can
  // still race in some setups — flipping this in an effect keeps the portal
  // strictly client-and-post-mount only.
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);

  const generations = sections.filter(
    (section) => getSectionStatus(section.id) === "available" || generatingSections.has(section.id)
  );
  // One row per result: Slides and the board course have one per language.
  const results = generations.flatMap((section): ResultRow[] => {
    const label = getSectionLabel(section.id, language, studyYear);
    if (section.id === "tableau_live") {
      return liveMarks.map((mark) => ({ section, key: `live-${mark.language}`, label: `${label} · ${mark.language.toUpperCase()}`, at: mark.at, open: () => onLiveMark(mark) }));
    }
    if (section.id !== "slides") return [{ section, key: section.id, label, at: lastGeneratedAt, open: () => onItemClick(section.id) }];
    return slidesDecks.map((deck) => ({
      section,
      key: deck.deckId,
      label: `${label} · ${deck.language.toUpperCase()}`,
      at: deck.at,
      open: () => onSlidesDeck(deck, "open"),
      remove: () => onSlidesDeck(deck, "remove"),
    }));
  });

  // Looked up once here (rather than re-deriving inline in three places
  // below: the collapsed header, the expanded-overlay header, and its icon
  // chip) so the opened section's own icon/tint can ride along the "Studio /
  // {label}" breadcrumb — the whole point being that a student glancing at
  // the header instantly recognizes which of the study modes they're in by
  // its familiar color+icon identity, the same one they just clicked in the
  // browse grid, never just a bare label.
  const openedSectionData = openedSection ? sections.find((s) => s.id === openedSection) : undefined;
  const openedTint = openedSection ? TILE_TINTS[openedSection] : undefined;

  return (
    <div
      className={cn(
        "flex h-full flex-col overflow-hidden transition-all duration-300",
        isCollapsed ? "w-20" : "w-full"
      )}
    >
      <div
        className={cn(
          "flex items-center justify-between border-b border-border p-2 transition-colors duration-300 md:p-4",
          !isNoteOpen && detailBg
        )}
      >
        {isNoteOpen ? (
          <button
            type="button"
            onClick={onBackFromNote}
            className={cn(PANEL_ICON_BUTTON_CLASSES, "flex items-center gap-2 !px-3 text-sm font-medium")}
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            {!isCollapsed && tStudio("studioHeading", language)}
          </button>
        ) : openedSection ? (
          // "Studio / {label}" breadcrumb + the section's own icon+tint (the
          // exact identity it carries in the browse grid) — a student
          // stepping into a detail view always sees both where they came
          // from and which of the study modes they're now in, never just an
          // ambiguous back arrow + title.
          <button
            type="button"
            onClick={onCloseSection}
            className="group flex min-w-0 items-center gap-2 rounded-lg py-1 pr-2 text-sm font-semibold text-foreground transition-all duration-300 hover:-translate-x-0.5"
          >
            <ArrowLeft className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
            {!isCollapsed && (
              <>
                <span className="hidden text-muted-foreground transition-colors group-hover:text-foreground sm:inline">{tStudio("studioHeading", language)}</span>
                <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground sm:inline" />
                {openedTint && openedSectionData && (
                  <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border shadow-sm", openedTint.bg, openedTint.icon)}>
                    <openedSectionData.icon className="h-3.5 w-3.5" />
                  </span>
                )}
                <span className="truncate">{openedLabel}</span>
              </>
            )}
          </button>
        ) : openedLab ? (
          <button
            type="button"
            onClick={onCloseLabTool}
            className="group flex min-w-0 items-center gap-2 rounded-lg py-1 pr-2 text-sm font-semibold text-foreground transition-all duration-300 hover:-translate-x-0.5"
          >
            <ArrowLeft className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
            {!isCollapsed && (
              <>
                <span className="hidden text-muted-foreground transition-colors group-hover:text-foreground sm:inline">Lab</span>
                <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground sm:inline" />
                <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border shadow-sm", STUDIO_TILE_TINT.bg, STUDIO_TILE_TINT.icon)}>
                  <openedLab.icon className="h-3.5 w-3.5" />
                </span>
                <span className="truncate">{openedLab.label}</span>
              </>
            )}
          </button>
        ) : (
          // Browse-grid header: the "Studio" title, aligned with the middle
          // column's "MedArt Assistant" header (same top border + p-4 header
          // bar), so both columns read as titled panels. Same type and icon
          // treatment as the left pane's "Sources" heading (module/[id]/page.tsx),
          // so the two side panels mirror each other. Hidden in the w-20
          // collapsed rail, matching the other header controls' !isCollapsed
          // guards below.
          !isCollapsed ? (
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <LayoutGrid className="h-4 w-4 text-primary-500" />
              {tStudio("studioHeading", language)}
            </h2>
          ) : (
            <div />
          )
        )}

        <div className="flex items-center gap-1">
          {isNoteOpen ? (
            <button
              type="button"
              onClick={onDeleteNote}
              aria-label={tStudio("deleteNoteAria", language)}
              className={PANEL_ICON_BUTTON_CLASSES}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : (
            <>
              {/* Global AI-content language — one switch for every tile and Lab tool. */}
              {!isCollapsed && <AiLanguageSelect variant="toggle" className="mr-0.5" />}
              {openedSection && !isCollapsed && (
                <SectionOptionsMenu triggerClassName={PANEL_ICON_BUTTON_CLASSES} />
              )}
              {isDetailOpen && !isCollapsed && (
                <TourReplayButton tour={STUDIO_TOOL_TOURS[openedSection ?? openedLab?.id ?? ""] ?? null} className="h-8 w-8" />
              )}
              {isDetailOpen && !isCollapsed && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setIsSectionExpanded(true)}
                      aria-label={tStudio("expandAria", language)}
                      className={PANEL_ICON_BUTTON_CLASSES}
                    >
                      <Maximize2 className="h-4 w-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Plein écran</TooltipContent>
                </Tooltip>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={toggleCollapsed}
                    aria-label={tStudio(isCollapsed ? "openPanelAria" : "collapsePanelAria", language)}
                    aria-pressed={isCollapsed}
                    className={PANEL_ICON_BUTTON_CLASSES}
                  >
                    {isCollapsed ? <PanelRightOpen className="h-4 w-4" /> : <PanelRightClose className="h-4 w-4" />}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="left">{tStudio(isCollapsed ? "openPanelAria" : "collapsePanelAria", language)}</TooltipContent>
              </Tooltip>
            </>
          )}
        </div>
      </div>

      <div className="relative flex-1 overflow-hidden">
        {/* overflow-x-hidden: with overflow-y on auto, the browser makes the
            horizontal axis scrollable too — any content one pixel too wide let
            the whole panel slide sideways under the student's thumb. The panel
            is now fixed horizontally; wide content (tables) scrolls inside its
            own overflow-x-auto wrapper. */}
        <div className={cn("h-full overflow-y-auto overflow-x-hidden", openedSection && detailBg)}>
          {/* Keyed views: the section view and the browse grid are both divs
              in one slot, so without keys React would reuse one for the other
              and the grid's motion-swap entrance (app/globals.css) would never
              play when the student comes back to it. */}
          {openedSection ? (
            isSectionExpanded ? null : (
              // text-select-stable — see its own comment in app/globals.css:
              // fixes a sub-pixel blur on text selection under this panel's
              // own Framer Motion (motion.*) ancestors' transform.
              <div key="section" ref={containerRef} data-selectable className="text-select-stable p-2 md:p-4">
                {children}
              </div>
            )
          ) : openedLab ? (
            isSectionExpanded ? null : (
              <motion.div
                key={openedLab.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
                ref={containerRef}
                data-selectable
                className="text-select-stable p-2 md:p-4"
              >
                {labContent}
              </motion.div>
            )
          ) : (
            <div key="browse" className={cn("motion-swap space-y-3 p-2 pb-20 md:space-y-6 md:p-4 md:pb-24", isCollapsed && "px-2")}>
              <div className={cn("grid gap-1.5 md:gap-2", isCollapsed ? "grid-cols-1" : "grid-cols-2")} data-tour="ws-studio" onClickCapture={tileHalo}>
                {sections.map((section) => {
                  const Icon = section.icon;
                  const isGenerating = generatingSections.has(section.id);
                  const tint = TILE_TINTS[section.id];
                  const isDone = getSectionStatus(section.id) === "available";
                  // Visual-only — see StudioPanelProps.lockedSections' own doc
                  // comment. The real gate lives entirely in the caller's
                  // onItemClick, unaffected by this.
                  const isLocked = lockedSections?.has(section.id) ?? false;
                  const masteryPct = sectionMasteryPct?.[section.id];
                  // The arrow/options menu only makes sense BEFORE a section
                  // has ever been generated — once it exists, the section is
                  // only viewed (no tile offers a fresh set of
                  // language/prompt options). Exemples & Analogies never gets
                  // one at all, by explicit product decision (direct click
                  // only) — see SECTIONS_WITH_OPTIONS_MENU's own comment.
                  const showOptionsMenu =
                    Boolean(onItemClickWithOptions) &&
                    !isCollapsed &&
                    !isDone &&
                    !isGenerating &&
                    SECTIONS_WITH_OPTIONS_MENU.has(section.id);
                  return (
                    // min-w-0 — grid items default to `min-width: auto`
                    // (unlike flex, which already resolves this for its own
                    // children elsewhere in this file), so without it this
                    // tile refuses to shrink below its label's intrinsic
                    // width. That's exactly what let a long label overlap/
                    // deform its neighbors whenever the panel itself
                    // narrows — during the collapse transition (grid-cols-2
                    // -> grid-cols-1 lands at the same moment as the width
                    // animation, briefly mismatched) or simply at an
                    // in-between desktop width.
                    <div key={section.id} className="relative min-w-0">
                      <button
                        type="button"
                        data-halo
                        disabled={isGenerating}
                        onClick={() => onItemClick(section.id)}
                        // Always set (not just when collapsed) — a long
                        // label ("Ultra-Detailed Summary", "Examples &
                        // Analogies...") can still overflow this row even
                        // uncollapsed, and the native title tooltip is the
                        // one fallback that works at any width without
                        // guessing.
                        title={isLocked ? tStudio("lockedTileTooltip", language) : getSectionLabel(section.id, language, studyYear)}
                        className={cn(
                          // Compacted per explicit product direction — was
                          // p-3/md:p-4 + text-sm/md:text-base, reading as
                          // oversized blocks instead of an elegant, dense
                          // tool list.
                          // The tile itself stays put on hover (its icon moves
                          // instead, STUDIO_TILE_ICON_MOTION_CLASSES): a
                          // hovered box that shifts can slide out from under
                          // the cursor and flicker.
                          "group relative flex w-full items-center gap-2 rounded-xl border text-xs font-medium text-slate-800 transition-[background-color,border-color,box-shadow,opacity] duration-200 disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:shadow-none dark:text-white/90 md:text-sm",
                          STUDIO_TILE_HOVER_CLASSES,
                          isGenerating && "disabled:cursor-wait",
                          isLocked && "opacity-50 saturate-[0.4] hover:shadow-none",
                          // Fixed h-14 (uncollapsed) — CSS Grid rows stretch
                          // items WITHIN one row to match automatically, but
                          // each ROW still auto-sizes to ITS OWN tallest
                          // tile (a 2-line-label row vs. an all-1-line-label
                          // row), which is exactly what made tiles in
                          // different rows visibly different sizes. A fixed
                          // height on every tile removes that row-to-row
                          // variance entirely — line-clamp-2 above still
                          // wraps a long label onto 2 lines, just centered
                          // (items-center) within the same fixed box a
                          // short 1-line label also fills.
                          isCollapsed ? "aspect-square flex-col justify-center p-2" : "h-14 justify-between px-3 py-2 text-left",
                          tint.bg
                        )}
                      >
                        {!isCollapsed && (
                          // line-clamp-2 (not truncate/whitespace-nowrap) —
                          // a long label ("Ultra-Detailed Summary",
                          // "Examples & Analogies") used to hard-truncate to
                          // one illegible line; now it wraps onto a 2nd line
                          // first, only ellipsizing past that. min-w-0 lets
                          // this span actually shrink inside the flex row
                          // (it wouldn't wrap at all otherwise).
                          <span className={cn("min-w-0 line-clamp-2 break-words", showOptionsMenu && "pr-5")}>
                            {getSectionLabel(section.id, language, studyYear)}
                          </span>
                        )}
                        {isGenerating ? (
                          <Loader2 className={cn("shrink-0 animate-spin text-muted-foreground", isCollapsed ? "h-6 w-6" : "h-4 w-4")} />
                        ) : (
                          <span className="flex shrink-0 items-center gap-1">
                            <Icon
                              className={cn(
                                "shrink-0",
                                STUDIO_TILE_ICON_MOTION_CLASSES,
                                isCollapsed ? "h-6 w-6" : "h-4 w-4",
                                tint.icon
                              )}
                            />
                          </span>
                        )}
                        {/* A quiet "already generated" tell (no separate label,
                            no layout shift) so a returning student can tell
                            apart a tile they already have content in from one
                            they haven't opened yet at a glance, before even
                            reading the "recent generations" list below. A
                            real mastery ring (never fabricated — only ever
                            set for a section the caller has real data for,
                            see sectionMasteryPct's own doc comment) replaces
                            the plain dot when available. */}
                        {isDone && !isGenerating && (
                          typeof masteryPct === "number" ? (
                            <ProgressRing
                              completed={masteryPct}
                              total={100}
                              size={isCollapsed ? 18 : 22}
                              strokeWidth={2.5}
                              showLabel={false}
                              className="absolute right-1 top-1"
                              aria-label={`${tStudio("masteryAriaLabel", language)} ${masteryPct}%`}
                            />
                          ) : (
                            <span
                              aria-hidden
                              className={cn("absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full", tint.dot)}
                            />
                          )
                        )}
                        {isLocked && (
                          <span
                            aria-label={tStudio("lockedTileAriaLabel", language)}
                            className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--background)_80%,transparent)] text-muted-foreground shadow-sm"
                          >
                            <Lock className="h-2.5 w-2.5" />
                          </span>
                        )}
                      </button>
                      {showOptionsMenu && (
                        <button
                          type="button"
                          aria-label={tStudio("optionsMenuAria", language)}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOptionsMenuFor((prev) => (prev === section.id ? null : section.id));
                          }}
                          className="absolute right-1.5 top-1.5 z-10 rounded-md p-0.5 text-[color-mix(in_oklab,var(--foreground)_50%,transparent)] transition-colors hover:bg-black/5 hover:text-foreground dark:hover:bg-white/10"
                        >
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {optionsMenuFor === section.id && (
                        <TileOptionsMenu
                          sectionId={section.id}
                          language={language}
                          onClose={() => setOptionsMenuFor(null)}
                          onGenerate={(options) => onItemClickWithOptions?.(section.id, options)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {!isCollapsed && unfinishedExplication?.waiting && (
                <p role="status" className={cn(UNFINISHED_NOTE_CLASSES, "font-medium")}>
                  {unfinishedExplicationText(unfinishedExplication, language)}
                </p>
              )}
              {!isCollapsed && unfinishedExplication && !unfinishedExplication.waiting && (
                <button
                  type="button"
                  onClick={() => onItemClick("explication")}
                  className={cn(UNFINISHED_NOTE_CLASSES, "w-full text-left transition-colors hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-amber-500/20")}
                >
                  <span className="block font-semibold">{getSectionLabel("explication", language, studyYear)}</span>
                  {unfinishedExplicationText(unfinishedExplication, language)}
                </button>
              )}

              {!isCollapsed && generations.length > 0 && (
                <div className="flex flex-col gap-1">
                  <p className="flex items-center gap-1.5 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <Sparkles className="h-3 w-3" />
                    {tStudio("recentlyGenerated", language)}
                  </p>
                  {results.map(({ section, key, label, at, open, remove }) => {
                    const Icon = section.icon;
                    const isGenerating = generatingSections.has(section.id);
                    // What is pressed in the menu of a row that has one of its own never presses the row too.
                    const apart = remove && ((event: SyntheticEvent) => event.stopPropagation());

                    if (isGenerating) {
                      return (
                        <div
                          key={key}
                          className="flex items-center gap-3 rounded-xl px-2 py-2.5 text-sm text-muted-foreground"
                        >
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                          <GeneratingRotatingLabel className="truncate" />
                        </div>
                      );
                    }

                    return (
                      <div
                        key={key}
                        role="button"
                        tabIndex={0}
                        onClick={open}
                        onKeyDown={(e) => e.key === "Enter" && open()}
                        className="group flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 transition-all duration-300 hover:translate-x-0.5 hover:bg-accent"
                      >
                        <Icon className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">{label}</p>
                          <p className="text-xs text-muted-foreground">
                            <RelativeTime timestamp={at} />
                          </p>
                        </div>
                        {typeof sectionMasteryPct?.[section.id] === "number" && (
                          <ProgressRing
                            completed={sectionMasteryPct[section.id]!}
                            total={100}
                            size={30}
                            strokeWidth={3}
                            className="shrink-0"
                            label={<span className="text-[9px] font-bold text-foreground">{sectionMasteryPct[section.id]}%</span>}
                            aria-label={`${tStudio("masteryAriaLabel", language)} ${sectionMasteryPct[section.id]}%`}
                          />
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={apart}
                              aria-label="Options"
                              className="shrink-0 rounded-full p-1.5 text-muted-foreground transition-all duration-300 hover:bg-accent hover:text-foreground"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" onClick={apart} onKeyDown={apart}>
                            <DropdownMenuItem onSelect={remove}>{tStudio("delete", language)}</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    );
                  })}
                </div>
              )}

              {labTools && labTools.length > 0 && onOpenLabTool && (
                <section aria-label="MedArt Lab" className="space-y-1.5" data-tour="ws-lab">
                  {!isCollapsed && (
                    <p className="flex items-center gap-1.5 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      <LAB_HEADING_ICON className="h-3 w-3" />
                      MedArt Lab
                    </p>
                  )}
                  <div className={cn("grid gap-1.5 md:gap-2", isCollapsed ? "grid-cols-1" : "grid-cols-1 min-[420px]:grid-cols-2")} onClickCapture={tileHalo}>
                    {labTools.map((tool, index) => {
                      const ToolIcon = tool.icon;
                      return (
                        <Tooltip key={tool.id}>
                          <TooltipTrigger asChild>
                            <motion.button
                              type="button"
                              data-halo
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: index * 0.04, type: "spring", stiffness: 420, damping: 32 }}
                              whileTap={{ scale: 0.97 }}
                              onClick={() => onOpenLabTool(tool.id)}
                              aria-label={tool.label}
                              // Same surface, blue icon and hover as the Studio
                              // tiles above (the tool's own hue stays for the
                              // dashboard's Lab launcher).
                              className={cn(
                                "group relative flex min-w-0 items-center gap-2.5 rounded-xl border text-left transition-[background-color,border-color,box-shadow] duration-200",
                                isCollapsed ? "aspect-square justify-center p-2" : "px-3 py-2.5",
                                STUDIO_TILE_TINT.bg,
                                STUDIO_TILE_HOVER_CLASSES
                              )}
                            >
                              <span
                                className={cn(
                                  "flex shrink-0 items-center justify-center rounded-lg bg-sky-500/[0.08] ring-1 ring-inset ring-sky-500/[0.12] dark:bg-sky-400/[0.1] dark:ring-sky-400/[0.14]",
                                  STUDIO_TILE_ICON_MOTION_CLASSES,
                                  isCollapsed ? "h-9 w-9" : "h-8 w-8",
                                  STUDIO_TILE_TINT.icon
                                )}
                              >
                                <ToolIcon className={isCollapsed ? "h-5 w-5" : "h-4 w-4"} />
                              </span>
                              {!isCollapsed && (
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-xs font-semibold text-foreground md:text-sm">{tool.label}</span>
                                  <span className="block truncate text-[11px] text-muted-foreground">{tool.description}</span>
                                </span>
                              )}
                            </motion.button>
                          </TooltipTrigger>
                          <TooltipContent side="left" className="max-w-[16rem] whitespace-normal">
                            {tool.description}
                            {" — généré une seule fois pour tous : gratuit s'il existe déjà pour ce cours, sinon 1 crédit de ton forfait."}
                          </TooltipContent>
                        </Tooltip>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>

        {!openedSection && !openedLab && !isNoteOpen && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onOpenNote}
                aria-label="Ajouter une note"
                data-tour="ws-note"
                className={cn(
                  "absolute bottom-6 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-sm font-medium text-white shadow-[0_8px_20px_-8px_rgba(14,165,233,0.75)] transition-all duration-300 hover:-translate-y-0.5 hover:brightness-110 active:scale-[0.96]",
                  isCollapsed ? "p-3" : "px-6 py-3"
                )}
              >
                <SquarePen className="h-4 w-4" />
                {!isCollapsed && "Ajouter une note"}
              </button>
            </TooltipTrigger>
            <TooltipContent className="flex items-center gap-2">
              Note rapide
              <span className="flex items-center gap-0.5">
                <Kbd tone="inverse">⇧</Kbd>
                <Kbd tone="inverse">N</Kbd>
              </span>
            </TooltipContent>
          </Tooltip>
        )}

        {isNoteOpen && (
          <div data-own-text className="animate-fade-in absolute inset-0 z-20 flex flex-col rounded-3xl bg-card">
            <div className="flex flex-wrap items-center gap-0.5 gap-y-1 border-b border-border px-2 py-1.5">
              <button type="button" aria-label={tStudio("undoAria", language)} title={tStudio("undoAria", language)} onClick={() => triggerNoteHistory("undo")} disabled={isNotePreview} className={TOOLBAR_BUTTON_CLASSES}>
                <Undo2 className="h-4 w-4" />
              </button>
              <button type="button" aria-label={tStudio("redoAria", language)} title={tStudio("redoAria", language)} onClick={() => triggerNoteHistory("redo")} disabled={isNotePreview} className={TOOLBAR_BUTTON_CLASSES}>
                <Redo2 className="h-4 w-4" />
              </button>
              <span className="mx-1 h-4 w-px shrink-0 bg-border" />
              <button
                type="button"
                onClick={clearNoteSelectionFormatting}
                disabled={isNotePreview}
                title="Retirer la mise en forme de la sélection"
                className={cn(TOOLBAR_BUTTON_CLASSES, "px-2 text-xs font-medium")}
              >
                {tStudio("normal", language)}
              </button>
              <button type="button" aria-label="Titre de section" title="Titre de section" onClick={() => prefixNoteLines("## ")} disabled={isNotePreview} className={TOOLBAR_BUTTON_CLASSES}>
                <Heading2 className="h-4 w-4" />
              </button>
              <button type="button" aria-label={tStudio("boldAria", language)} title={tStudio("boldAria", language)} onClick={() => wrapNoteSelection("**")} disabled={isNotePreview} className={TOOLBAR_BUTTON_CLASSES}>
                <Bold className="h-4 w-4" />
              </button>
              <button type="button" aria-label={tStudio("italicAria", language)} title={tStudio("italicAria", language)} onClick={() => wrapNoteSelection("*")} disabled={isNotePreview} className={TOOLBAR_BUTTON_CLASSES}>
                <Italic className="h-4 w-4" />
              </button>
              <button type="button" aria-label="Liste à puces" title="Liste à puces" onClick={() => prefixNoteLines("- ")} disabled={isNotePreview} className={TOOLBAR_BUTTON_CLASSES}>
                <List className="h-4 w-4" />
              </button>
              <button type="button" aria-label={tStudio("linkAria", language)} title={tStudio("linkAria", language)} onClick={() => wrapNoteSelection("[", "](https://)")} disabled={isNotePreview} className={TOOLBAR_BUTTON_CLASSES}>
                <Link2 className="h-4 w-4" />
              </button>
              <button type="button" aria-label={tStudio("codeAria", language)} title={tStudio("codeAria", language)} onClick={() => wrapNoteSelection("`")} disabled={isNotePreview} className={TOOLBAR_BUTTON_CLASSES}>
                <Code className="h-4 w-4" />
              </button>
              {noteSourceLink && (
                <button
                  type="button"
                  aria-label="Lier la note au cours"
                  title={`Insérer un lien vers « ${noteSourceLink.label} »`}
                  onClick={() => insertAtNoteCursor(`\n> 📎 Source : [${noteSourceLink.label}](${noteSourceLink.href})\n`)}
                  disabled={isNotePreview}
                  className={TOOLBAR_BUTTON_CLASSES}
                >
                  <Paperclip className="h-4 w-4" />
                </button>
              )}
              <span className="ml-auto flex shrink-0 items-center rounded-lg border border-border p-0.5" role="group" aria-label="Mode d'affichage de la note">
                <button
                  type="button"
                  onClick={() => setIsNotePreview(false)}
                  aria-pressed={!isNotePreview}
                  className={cn("flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors", !isNotePreview ? "bg-primary-600 text-white dark:bg-primary-500" : "text-muted-foreground hover:text-foreground")}
                >
                  <PencilLine className="h-3 w-3" />
                  Écrire
                </button>
                <button
                  type="button"
                  onClick={() => setIsNotePreview(true)}
                  aria-pressed={isNotePreview}
                  className={cn("flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors", isNotePreview ? "bg-primary-600 text-white dark:bg-primary-500" : "text-muted-foreground hover:text-foreground")}
                >
                  <Eye className="h-3 w-3" />
                  Aperçu
                </button>
              </span>
            </div>

            {onNoteTitleChange ? (
              <input
                value={noteTitle ?? ""}
                onChange={(e) => onNoteTitleChange(e.target.value)}
                placeholder="Titre de la note"
                aria-label="Titre de la note"
                maxLength={160}
                className="mx-4 mt-3 border-b border-transparent bg-transparent pb-1 text-base font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary-300"
              />
            ) : (
              <p className="px-4 pt-3 text-sm font-semibold text-foreground">Nouvelle note</p>
            )}

            {/* Écrire ↔ Aperçu: each side settles in instead of swapping in one frame. */}
            {isNotePreview ? (
              <div className="motion-swap min-h-0 flex-1 overflow-y-auto px-4 py-3">
                {noteContent.trim() ? (
                  <div ref={notePreviewRef} className={cn(isDarkTheme ? DARK_PROSE_CLASSES : PROSE_CLASSES, "prose-base md:prose-base max-w-none md:max-w-none")}>
                    {PlainMarkdown ? (
                      <PlainMarkdown markdown={noteContent} components={isDarkTheme ? DARK_MARKDOWN_COMPONENTS : MARKDOWN_COMPONENTS} />
                    ) : (
                      <p className="whitespace-pre-wrap">{noteContent}</p>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Rien à afficher pour l&apos;instant — écris ta note en Markdown.</p>
                )}
              </div>
            ) : (
              <textarea
                ref={noteTextareaRef}
                value={noteContent}
                onChange={(e) => onNoteContentChange(e.target.value)}
                onPaste={pasteIntoNote}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                    e.preventDefault();
                    if (!isSavingNote && noteContent.trim()) onSaveNote();
                  }
                }}
                placeholder={tStudio("notePlaceholder", language)}
                autoFocus
                className="text-reading min-h-0 flex-1 resize-none bg-transparent p-4 text-foreground outline-none animate-in fade-in-0 duration-300 placeholder:text-muted-foreground"
              />
            )}

            <div className="flex items-center gap-2 border-t border-border p-3">
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {noteWordCount} mot{noteWordCount > 1 ? "s" : ""}
              </span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={handleExportNotePdf}
                    disabled={!noteContent.trim() || isExportingNote}
                    aria-label="Exporter la note en PDF"
                    className="ml-auto flex h-8 items-center gap-1.5 rounded-xl border border-border px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
                  >
                    {isExportingNote ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
                    PDF
                  </button>
                </TooltipTrigger>
                <TooltipContent>Exporter la note en PDF</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="sm" className="rounded-xl" onClick={onSaveNote} disabled={isSavingNote || !noteContent.trim()}>
                    {isSavingNote && <Loader2 className="h-4 w-4 animate-spin" />}
                    {tStudio("save", language)}
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="flex items-center gap-2">
                  Enregistrer dans Mes notes
                  <span className="flex items-center gap-0.5">
                    <Kbd tone="inverse">Ctrl</Kbd>
                    <Kbd tone="inverse">S</Kbd>
                  </span>
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
        )}
      </div>

      {selection && SelectionToolbar && (
        <SelectionToolbar
          ref={tooltipRef}
          selection={selection}
          onAsk={(text) => {
            onAskSelection(text);
            clearSelection();
          }}
          onTranslate={(text) => {
            onTranslateSelection(text);
            clearSelection();
          }}
          moduleId={moduleId}
          courseTitle={courseTitle}
          place={[openedSection ? openedLabel : openedLab?.label, courseTitle].filter(Boolean).join(" — ")}
          courseSlug={courseSlug}
          container={container}
        />
      )}

      {isSectionExpanded &&
        isDetailOpen &&
        isMounted &&
        createPortal(
          // Rendered via a portal straight to <body> — deliberately, not for
          // style. `position: fixed` is only viewport-relative as long as no
          // ancestor sets `transform`/`filter`/`will-change` (which creates a
          // new containing block and traps a "fixed" child inside it instead
          // of the real viewport). This panel sits under several such
          // ancestors elsewhere in the app (Framer Motion's `motion.*`
          // components, used by Button, set `transform`), so a portal is the
          // reliable fix rather than hoping the DOM tree never grows one.
          <div
            className={cn(
              // True edge-to-edge (inset-0, no rounding) below sm — this is
              // the actual "100dvh fullscreen" mode the mobile bottom-sheet
              // spec asked for, not a floating panel with margins. From sm:
              // up (real trackpad/mouse precision, no thumb reaching for a
              // corner), the softer inset-4 floating-card treatment returns.
              "animate-fade-in fixed inset-0 z-[999] isolate flex flex-col rounded-none shadow-glass dark:shadow-glass-dark sm:inset-4 sm:rounded-3xl",
              "max-sm:pb-[env(safe-area-inset-bottom)] max-sm:pl-[env(safe-area-inset-left)] max-sm:pr-[env(safe-area-inset-right)] max-sm:pt-[env(safe-area-inset-top)]",
              detailBg || "bg-card"
            )}
          >
            <div className="flex items-center gap-2 border-b border-border p-4">
              {openedSection && openedTint && openedSectionData && (
                <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border shadow-sm", openedTint.bg, openedTint.icon)}>
                  <openedSectionData.icon className="h-4 w-4" />
                </span>
              )}
              {openedLab && (
                <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border shadow-sm", STUDIO_TILE_TINT.bg, STUDIO_TILE_TINT.icon)}>
                  <openedLab.icon className="h-4 w-4" />
                </span>
              )}
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{openedSection ? openedLabel : openedLab?.label}</span>
              {openedSection && (
                <SectionOptionsMenu triggerClassName={GLASS_ICON_BUTTON_CLASSES} />
              )}
              <button
                type="button"
                onClick={() => setIsSectionExpanded(false)}
                aria-label={tStudio("minimizeAria", language)}
                className={GLASS_EXIT_BUTTON_CLASSES}
              >
                <Minimize2 className="h-4 w-4" />
              </button>
            </div>
            {/* text-select-stable — see its own comment in app/globals.css. */}
            <div ref={containerRef} data-selectable className="text-select-stable flex-1 overflow-y-auto overflow-x-hidden p-6">
              {detailContent}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
});
