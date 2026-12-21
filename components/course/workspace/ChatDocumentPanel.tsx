"use client";

import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { flushSync } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, ArrowDown, ArrowUp, BookOpenText, Check, ChevronLeft, Columns2, Copy, Download, FileUp, GraduationCap, Info, Layers, Loader2, Menu, MessageSquareText, Mic, MoreHorizontal, NotebookPen, Plus, Presentation, RefreshCw, Search, Square, SquarePen, Trash2, Volume2, X, Zap } from "@/components/assistant/CopilotIcons";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { stripReasoning } from "@/lib/strip-reasoning";
import { cleanAssistantMarkdown } from "@/lib/assistant-markdown";
import { withVerifiedImages } from "@/lib/medical-image-client";
import { dominantDirection } from "@/lib/text-direction";
import { tAssistant } from "@/lib/translations/assistant";
import { useLanguage } from "@/providers/LanguageProvider";
import { useAuth } from "@/providers/AuthProvider";
import { CHAT_MAX_CONTEXT_CHARS, COPILOT_MESSAGE_MAX_CHARS, MAX_CHAT_SOURCE_COURSES, type ChatMode } from "@/lib/chat-constants";
import { plainTextWithoutSvg } from "@/lib/svg-blocks";
import { stripCitationMarkers, type CitationSourceText } from "@/lib/chat-citations";
import { chatBubbleText } from "@/lib/demo-content";
import { ACCEPTED_FILE_TYPES } from "@/lib/constants";
import { MAX_UPLOAD_FILE_MB } from "@/lib/upload-limits";
import { copilotAttachmentImages, type CopilotMessageAttachment } from "@/lib/copilot-attachments";
import type { CopilotPickKind, CopilotTrayItem } from "@/hooks/useCopilotAttachments";
import { useTextSelection } from "@/hooks/useTextSelection";
import { useReadingSurface } from "@/hooks/useReadingSurface";
import { useThreadWindow } from "@/hooks/useThreadWindow";
import { useStableCallback } from "@/hooks/useStableCallback";
import { readingKey } from "@/lib/reading/keys";
import { useVoiceDictation } from "@/hooks/useVoiceDictation";
import { spokenLanguageFor, type SpokenClip, type SpokenLanguage } from "@/lib/voice/spoken-language";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { isSpeechSupported, speak, stopSpeaking, useSpeakingId } from "@/hooks/useSpeechSynthesis";
import { useToast } from "@/components/ui/Toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/DropdownMenu";
import {
  AssistantAvatar,
  COPILOT_ACTION_BUTTON_CLASSES,
  COPILOT_HUB_CLASSES,
  CopilotLengthCounter,
  COPILOT_MENU_DISC_CLASSES,
  CopilotAmbience,
  CopilotWelcome,
  TypingIndicator,
  dockFloor,
  publishCopilotInsets,
} from "@/components/assistant/CopilotParts";
import { CopilotComposerField, useComposerShape, visibleComposerMaxHeight, type CopilotComposerFieldHandle } from "@/components/assistant/CopilotComposerField";
import { CopilotDrawer, CopilotSheet } from "@/components/assistant/CopilotSheet";
import { displayFirstName } from "@/lib/display-name";
import { UserMessageBubble } from "@/components/assistant/UserMessageBubble";
import { VoiceMeter } from "@/components/assistant/VoiceMeter";
import { takeMicTip } from "@/lib/voice/mic";
import { CopilotAttachmentTray, CopilotSentFiles } from "@/components/assistant/CopilotAttachmentTray";
import {
  COPILOT_POPOVER_CLASSES,
  CopilotAttachTiles,
  CopilotFilePickers,
  CopilotMenuRows,
  type CopilotFilePickersHandle,
  type CopilotMenuRow,
} from "@/components/assistant/CopilotAttachMenu";
import { TextSelectionToolbar } from "@/components/course/workspace/TextSelectionToolbar";
import { replyRenderers, type ReplyRenderers } from "@/components/reader/lazy-readers";
import { usePaywall } from "@/components/billing/PaywallProvider";
import { TableauChip } from "@/components/tableau/TableauChip";
import { tableauEntryView, useTableauQuota } from "@/components/tableau/useTableauQuota";
import { loadTableauOverlay } from "@/components/tableau/useTableauLauncher";
import { tTableau } from "@/lib/translations/tableau";
import type { ChatMessage } from "@/lib/types";

// The replies' Markdown engine (react-markdown, remark/rehype, the citation chips
// and medical callouts) was the bulk of the module workspace's first download.
// It is its own chunk now (components/reader/lazy-readers.ts), requested as the
// workspace's code runs, in parallel with the conversation itself. The thread
// waits for both behind the same placeholder as while the history loads, so
// every reply still mounts fully rendered at once and "follow the latest
// message" measures the final thread.

export interface ChatDocumentPanelHandle {
  focusInput: () => void;
  /** Puts `text` in the composer (replacing it) and focuses it — used by the command palette's "Poser une question". */
  setDraft: (text: string) => void;
}

/** Longest message the Co-pilot takes (lib/chat-constants.ts — app/api/courses/chat/route.ts checks the same). */
const MAX_MESSAGE_CHARS = COPILOT_MESSAGE_MAX_CHARS;

/**
 * Phones read the workspace chat's replies larger than the MedArt Copilot's:
 * 18 px (the Copilot's are 17 px there; from sm both are 18 px). A `max-sm:`
 * class, appended after the base size so it wins there; rem, so
 * app/globals.css's phone type scale leaves it alone. The student's bubbles
 * are the same 17 px in both Copilots (COPILOT_USER_BUBBLE_CLASSES).
 */
const PHONE_REPLY_TEXT = "max-sm:text-[1.125rem]";

/** How far a reading scroll must travel in one direction before the page's chrome reacts. */
const READING_SCROLL_TRAVEL = 24;

export const CHAT_MODE_OPTIONS: { id: ChatMode; label: string; description: string; icon: LucideIcon; placeholder: string }[] = [
  { id: "standard", label: "Standard", description: "Réponse structurée et équilibrée", icon: MessageSquareText, placeholder: "Pose ta question sur le cours…" },
  { id: "examen", label: "Mode Examen", description: "Plan de copie, pièges, QCM d'auto-évaluation", icon: GraduationCap, placeholder: "Quel sujet veux-tu traiter comme à l'examen ?" },
  { id: "detaille", label: "Explication détaillée", description: "Mécanismes pas à pas, analogie, cas concret", icon: BookOpenText, placeholder: "Quel mécanisme veux-tu comprendre en profondeur ?" },
  { id: "express", label: "Synthèse express", description: "5 à 8 puces, l'essentiel à haut rendement", icon: Zap, placeholder: "Que veux-tu réviser en express ?" },
];

/** Nothing staged: one array, so the composer's tray keeps its props from one render to the next. */
const NO_TRAY_ITEMS: CopilotTrayItem[] = [];

/** A reply that failed: useCourseChat writes a single short "⚠️ …" line instead of the answer. */
function isErrorReply(content: string): boolean {
  const text = content.trim();
  return text.startsWith("⚠️") && text.length < 400 && !text.includes("\n");
}

/** A reply as plain, readable Markdown — for the clipboard, Mes notes, read-aloud and the export — each image as the verified Wikimedia file shown (lib/medical-image-client.ts). */
function readableReply(content: string): string {
  return withVerifiedImages(cleanAssistantMarkdown(stripCitationMarkers(content), { formulaBlocks: false, typography: false }));
}

function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

type MenuView = "root" | "mode" | "sources";

interface ComposerMenuProps {
  view: MenuView;
  onViewChange: (view: MenuView) => void;
  onClose: () => void;
  onImport?: () => void;
  /** The tiles (photos, camera, files, audio): files the Co-pilot reads itself with the next message. */
  onPick?: (kind: CopilotPickKind) => void;
  language: "fr" | "en";
  mode: ChatMode;
  onModeChange?: (mode: ChatMode) => void;
  sources?: { id: number; title: string }[];
  selectedSourceIds?: Set<number>;
  onToggleSource?: (id: number) => void;
  activeSourceId?: number | null;
  onSelectSource?: (id: number) => void;
  isLongCourse: boolean;
  /** Mode Tableau's row (components/tableau): its label, its count or status, and whether it is armed. */
  tableau?: { label: string; hint: string; disabled: boolean; armed: boolean; onSelect: () => void };
}

/**
 * What the Workspace needs beyond a plain chat — importing a course, the
 * answer mode (Mode Examen…) and which sources the Co-pilot reads — kept out
 * of sight behind the composer's "+", the way the MedArt Copilot keeps its
 * attachments there. A popover above the "+" on desktop, a bottom sheet on
 * phones; the mode and the sources open as their own page inside it.
 */
function ComposerMenuBody({
  view,
  onViewChange,
  onClose,
  onImport,
  onPick,
  language,
  mode,
  onModeChange,
  sources,
  selectedSourceIds,
  onToggleSource,
  activeSourceId,
  onSelectSource,
  isLongCourse,
  tableau,
}: ComposerMenuProps) {
  const activeMode = CHAT_MODE_OPTIONS.find((option) => option.id === mode) ?? CHAT_MODE_OPTIONS[0];
  const ModeIcon = activeMode.icon;
  const isMulti = Boolean(onToggleSource && selectedSourceIds);
  const hasSources = Boolean(sources && sources.length > 0 && (onToggleSource || onSelectSource));
  const checkedCount = selectedSourceIds ? sources?.filter((source) => selectedSourceIds.has(source.id)).length ?? 0 : 0;
  const activeSourceTitle = sources?.find((source) => source.id === activeSourceId)?.title;

  if (view === "mode" && onModeChange) {
    return (
      <div>
        <MenuHeader title="Mode de réponse" onBack={() => onViewChange("root")} />
        <CopilotMenuRows
          rows={CHAT_MODE_OPTIONS.map((option) => ({
            id: option.id,
            icon: option.icon,
            label: option.label,
            hint: option.description,
            active: option.id === mode,
            onSelect: () => {
              haptic();
              onModeChange(option.id);
              onClose();
            },
          }))}
        />
      </div>
    );
  }

  if (view === "sources" && hasSources && sources) {
    const isOverCap = isMulti && checkedCount > MAX_CHAT_SOURCE_COURSES;
    const listTitle = isMulti ? "Sources en contexte" : "Cours de la discussion";
    return (
      <div>
        <MenuHeader title={listTitle} aside={isMulti ? `${checkedCount}/${MAX_CHAT_SOURCE_COURSES}` : undefined} onBack={() => onViewChange("root")} />
        <div role={isMulti ? "group" : "radiogroup"} aria-label={listTitle}>
          {sources.map((source) => {
            const isChecked = isMulti ? Boolean(selectedSourceIds?.has(source.id)) : source.id === activeSourceId;
            return (
              <button
                key={source.id}
                type="button"
                role={isMulti ? "checkbox" : "radio"}
                aria-checked={isChecked}
                onClick={() => {
                  haptic();
                  if (isMulti) {
                    onToggleSource?.(source.id);
                  } else {
                    onSelectSource?.(source.id);
                    onClose();
                  }
                }}
                className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 text-left transition-colors hover:bg-sky-500/[0.08] focus-visible:bg-sky-500/[0.1] focus-visible:outline-none active:bg-sky-500/[0.14]"
              >
                {isMulti ? (
                  <span
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                      isChecked ? "border-sky-500 bg-sky-500 text-white" : "border-slate-300 dark:border-white/25"
                    )}
                  >
                    {isChecked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                  </span>
                ) : (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                    {isChecked && <Check className="h-4 w-4 text-sky-600 dark:text-sky-400" strokeWidth={2.5} />}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate py-2 text-sm text-foreground">{source.title}</span>
              </button>
            );
          })}
        </div>
        {(isOverCap || isLongCourse) && (
          <div className="space-y-1.5 px-3 pb-2 pt-2.5">
            {isOverCap && (
              <p className="text-xs leading-snug text-amber-700 dark:text-amber-300">
                Seules les {MAX_CHAT_SOURCE_COURSES} premières sources cochées sont lues à chaque message.
              </p>
            )}
            {isLongCourse && (
              <p className="flex items-start gap-1.5 text-xs leading-snug text-muted-foreground">
                <Info className="mt-px h-3.5 w-3.5 shrink-0" />
                Cours très long : le Co-pilote se concentre sur ses passages les plus pertinents.
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  // The root page: the tiles, then borderless rows (the MedArt Copilot's "+" menu).
  const rows: CopilotMenuRow[] = [];
  if (onImport) {
    rows.push({
      id: "import",
      icon: FileUp,
      label: "Ajouter une source",
      hint: "PDF, DOCX, PPTX ou TXT",
      onSelect: () => {
        haptic();
        onImport();
        onClose();
      },
    });
  }
  if (onModeChange) rows.push({ id: "mode", icon: ModeIcon, label: "Mode de réponse", hint: activeMode.label, onSelect: () => onViewChange("mode"), opensPage: true });
  if (tableau) rows.push({ id: "tableau", icon: Presentation, label: tableau.label, hint: tableau.hint, onSelect: tableau.onSelect, disabled: tableau.disabled, active: tableau.armed });
  if (hasSources && sources) {
    rows.push({
      id: "sources",
      icon: Layers,
      label: isMulti ? "Sources en contexte" : "Cours de la discussion",
      hint: isMulti ? `${checkedCount} sur ${sources.length} cochée${checkedCount > 1 ? "s" : ""}` : activeSourceTitle ?? "Aucun cours ouvert",
      onSelect: () => onViewChange("sources"),
      opensPage: true,
    });
  }
  return (
    <div>
      {onPick && <CopilotAttachTiles onPick={onPick} language={language} />}
      <CopilotMenuRows rows={rows} />
    </div>
  );
}

function MenuHeader({ title, aside, onBack }: { title: string; aside?: string; onBack: () => void }) {
  return (
    <div className="flex items-center gap-1 pb-1">
      <button
        type="button"
        onClick={onBack}
        aria-label="Retour"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-black/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 dark:text-white/70 dark:hover:bg-white/[0.08]"
      >
        <ChevronLeft className="h-5 w-5" />
      </button>
      <p className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{title}</p>
      {aside && <span className="pr-3 text-xs tabular-nums text-muted-foreground">{aside}</span>}
    </div>
  );
}

// --- Thread rows -----------------------------------------------------------------
// Every message is its own memoized row. A keystroke in the composer re-renders
// the panel, never the conversation (each reply's action bar is a dozen Radix
// tooltips and buttons), and a streaming paint re-renders only the reply being
// written: useCourseChat keeps every other message object as it was.

// A message that just arrived rises in (.copilot-rise, plain CSS); history,
// mounted progressively above (useThreadWindow), simply appears.

const UserMessageRow = memo(function UserMessageRow({
  id,
  content,
  sent,
  animateEntrance,
  onEdit,
}: {
  id: string;
  content: string;
  /** The files this message carried, while this visit still holds them. */
  sent?: CopilotMessageAttachment;
  animateEntrance: boolean;
  onEdit: (text: string) => void;
}) {
  // An "Ask MedArt" passage shows alone: its internal instruction is for the model only (lib/demo-content.ts).
  // The files show above the bubble: their « 📎 … » line (what the saved conversation keeps) is left out of it.
  const bubbleText = useMemo(() => {
    const text = chatBubbleText(content);
    return sent && (text.startsWith("📎") || text.startsWith("🎧")) ? text.slice(text.indexOf("\n") + 1) : text;
  }, [content, sent]);
  const sentImages = useMemo(() => copilotAttachmentImages(sent).map((image) => ({ src: image.dataUrl, fileName: image.fileName })), [sent]);
  const sentFile = sent?.document ? { kind: "pdf" as const, name: sent.document.fileName } : sent?.audio ? { kind: "audio" as const, name: sent.audio.fileName } : undefined;
  return (
    <div data-message-id={id} className={cn("flex w-full min-w-0 justify-end", animateEntrance && "copilot-rise")}>
      <div className="flex min-w-0 max-w-[88%] flex-col items-end gap-1.5 sm:max-w-[75%]">
        {sent && <CopilotSentFiles images={sentImages} file={sentFile} />}
        {/* A tap opens its menu — copy, edit (components/assistant/UserMessageBubble.tsx). */}
        <UserMessageBubble text={bubbleText} dir={dominantDirection(bubbleText) ?? "auto"} onEdit={onEdit} />
      </div>
    </div>
  );
});

interface AssistantMessageRowProps {
  message: ChatMessage;
  /** The student's question this reply answers (its subject helps find its pictures, components/assistant/TopicImages.tsx). */
  question: string | null;
  animateEntrance: boolean;
  /** The reply being streamed right now (the last one while the panel is busy). */
  isLive: boolean;
  isBusy: boolean;
  pendingThinkingLabel: string | null;
  /** Given: replies use the rich renderer (medical callouts + citation chips). */
  citationSources?: CitationSourceText[];
  onOpenCitationSource?: (sourceId: number) => void;
  canReadAloud: boolean;
  isSpeaking: boolean;
  isCopied: boolean;
  isSaved: boolean;
  /** Stable handlers (useStableCallback): a new function per render would re-render every row. */
  onReadAloud: (messageId: string, content: string) => void;
  onCopy: (messageId: string, content: string) => void;
  onSaveToNotes?: (messageId: string, content: string) => void;
  onRegenerate?: (messageId: string) => void;
  /** The lazily loaded Markdown renderers; null only if they failed to load (plain text then). */
  renderers: ReplyRenderers | null;
}

const AssistantMessageRow = memo(function AssistantMessageRow({
  message,
  question,
  animateEntrance,
  isLive,
  isBusy,
  pendingThinkingLabel,
  citationSources,
  onOpenCitationSource,
  canReadAloud,
  isSpeaking,
  isCopied,
  isSaved,
  onReadAloud,
  onCopy,
  onSaveToNotes,
  onRegenerate,
  renderers,
}: AssistantMessageRowProps) {
  const { language } = useLanguage();
  const cleanContent = useMemo(() => stripReasoning(message.content), [message.content]);
  const isPending = cleanContent.trim().length === 0;
  // A settled reply with no text has nothing to show.
  if (isPending && !isLive) return null;
  const isError = !isPending && isErrorReply(cleanContent);

  return (
    <div data-message-id={message.id} className={cn("flex w-full min-w-0 flex-col items-start", animateEntrance && "copilot-rise")}>
      {/* Edge-to-edge on phones: no avatar column there. */}
      <div className="flex w-full min-w-0 items-start gap-2.5">
        <div className="hidden sm:block">
          <AssistantAvatar isPending={isPending} />
        </div>
        <div className="min-w-0 max-w-full flex-1 pt-0.5">
          {isPending ? (
            <TypingIndicator label={pendingThinkingLabel ? `Analyse de « ${pendingThinkingLabel} »…` : undefined} />
          ) : isError ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300/60 bg-amber-50/80 px-3.5 py-3 text-[15px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="break-words leading-relaxed">{cleanContent.trimStart().replace(/^⚠️\s*/, "")}</p>
                {onRegenerate && (
                  <button
                    type="button"
                    onClick={() => {
                      haptic();
                      onRegenerate(message.id);
                    }}
                    disabled={isBusy}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-amber-500/15 px-3.5 text-sm font-medium text-amber-900 transition-[transform,background-color] hover:bg-amber-500/25 active:scale-95 disabled:opacity-50 dark:text-amber-100"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Réessayer
                  </button>
                )}
              </div>
            </div>
          ) : !renderers ? (
            // The renderers' chunk could not load (yet: it is retried, lib/lazy-component.ts): the reply as text, its schemas named, never their code.
            <p dir="auto" className="whitespace-pre-wrap break-words text-[1.0625rem] leading-[1.55] text-slate-700 dark:text-zinc-300">
              {plainTextWithoutSvg(cleanContent)}
            </p>
          ) : citationSources ? (
            <renderers.ChatRichMarkdown
              content={cleanContent}
              citationSources={citationSources}
              onOpenSource={onOpenCitationSource}
              isStreaming={isLive}
              className={PHONE_REPLY_TEXT}
              topicImages
              topicHint={question}
            />
          ) : (
            <renderers.StreamedMarkdown content={cleanContent} isStreaming={isLive} className={PHONE_REPLY_TEXT} topicImages topicHint={question} />
          )}
        </div>
      </div>

      {!isPending && !isError && !isLive && (
        <div className="w-full min-w-0 sm:pl-[3.125rem]">
          <div className="-ml-2.5 mt-1 flex flex-row items-center gap-1">
            {canReadAloud && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => onReadAloud(message.id, cleanContent)}
                    aria-label={isSpeaking ? tAssistant("stopSpeaking", language) : tAssistant("speak", language)}
                    aria-pressed={isSpeaking}
                    className={cn(
                      COPILOT_ACTION_BUTTON_CLASSES,
                      isSpeaking &&
                        "bg-sky-500/10 text-sky-600 hover:bg-sky-500/15 hover:text-sky-600 dark:bg-sky-400/10 dark:text-sky-300 dark:hover:bg-sky-400/15 dark:hover:text-sky-300"
                    )}
                  >
                    {isSpeaking ? <Square className="h-4 w-4 animate-pulse fill-current" /> : <Volume2 strokeWidth={2} className="h-5 w-5" />}
                  </button>
                </TooltipTrigger>
                <TooltipContent>{isSpeaking ? tAssistant("stopSpeaking", language) : tAssistant("speak", language)}</TooltipContent>
              </Tooltip>
            )}

            <Tooltip open={isCopied ? true : undefined}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => onCopy(message.id, cleanContent)}
                  aria-label={tAssistant("copyMarkdown", language)}
                  className={COPILOT_ACTION_BUTTON_CLASSES}
                >
                  {isCopied ? <Check strokeWidth={2} className="h-5 w-5 text-sky-500" /> : <Copy strokeWidth={2} className="h-5 w-5" />}
                </button>
              </TooltipTrigger>
              <TooltipContent>{isCopied ? tAssistant("copied", language) : tAssistant("copyMarkdown", language)}</TooltipContent>
            </Tooltip>

            {onSaveToNotes && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => onSaveToNotes(message.id, cleanContent)}
                    aria-label={isSaved ? tAssistant("savedToNotes", language) : tAssistant("saveToNotes", language)}
                    className={COPILOT_ACTION_BUTTON_CLASSES}
                  >
                    {isSaved ? <Check strokeWidth={2} className="h-5 w-5 text-sky-500" /> : <NotebookPen strokeWidth={2} className="h-5 w-5" />}
                  </button>
                </TooltipTrigger>
                <TooltipContent>{isSaved ? tAssistant("savedToNotes", language) : tAssistant("saveToNotes", language)}</TooltipContent>
              </Tooltip>
            )}

            {onRegenerate && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => {
                      haptic();
                      onRegenerate(message.id);
                    }}
                    disabled={isBusy}
                    aria-label={tAssistant("regenerateResponse", language)}
                    className={COPILOT_ACTION_BUTTON_CLASSES}
                  >
                    <RefreshCw strokeWidth={2} className="h-5 w-5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{tAssistant("regenerateResponse", language)}</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

interface ChatThreadRowsProps {
  messages: ChatMessage[];
  /** useThreadWindow: the first mounted message, and the first that arrived after the thread opened. */
  from: number;
  animateFrom: number;
  isBusy: boolean;
  pendingThinkingLabel: string | null;
  citationSources?: CitationSourceText[];
  onOpenCitationSource?: (sourceId: number) => void;
  canReadAloud: boolean;
  speakingId: string | null;
  copiedMessageId: string | null;
  savedMessageId: string | null;
  onEdit: (text: string) => void;
  onReadAloud: (messageId: string, content: string) => void;
  onCopy: (messageId: string, content: string) => void;
  onSaveToNotes?: (messageId: string, content: string) => void;
  onRegenerate?: (messageId: string) => void;
  renderers: ReplyRenderers | null;
  sentAttachment?: (messageId: string) => CopilotMessageAttachment | undefined;
}

/** The conversation itself — memoized as a whole, so a keystroke in the composer never even walks the list. */
const ChatThreadRows = memo(function ChatThreadRows({
  messages,
  from,
  animateFrom,
  isBusy,
  pendingThinkingLabel,
  citationSources,
  onOpenCitationSource,
  canReadAloud,
  speakingId,
  copiedMessageId,
  savedMessageId,
  onEdit,
  onReadAloud,
  onCopy,
  onSaveToNotes,
  onRegenerate,
  renderers,
  sentAttachment,
}: ChatThreadRowsProps) {
  return (
    <>
      {messages.slice(from).map((message, offset) => {
        const index = from + offset;
        // History (mounted progressively above) simply appears; a message that just arrived rises in.
        const animateEntrance = index >= animateFrom;
        if (message.role === "user") {
          return <UserMessageRow key={message.id} id={message.id} content={message.content} sent={sentAttachment?.(message.id)} animateEntrance={animateEntrance} onEdit={onEdit} />;
        }
        return (
          <AssistantMessageRow
            key={message.id}
            message={message}
            question={index > 0 && messages[index - 1].role === "user" ? chatBubbleText(messages[index - 1].content) : null}
            animateEntrance={animateEntrance}
            isLive={index === messages.length - 1 && isBusy}
            isBusy={isBusy}
            pendingThinkingLabel={pendingThinkingLabel}
            citationSources={citationSources}
            onOpenCitationSource={onOpenCitationSource}
            canReadAloud={canReadAloud}
            isSpeaking={speakingId === message.id}
            isCopied={copiedMessageId === message.id}
            isSaved={savedMessageId === message.id}
            onReadAloud={onReadAloud}
            onCopy={onCopy}
            onSaveToNotes={onSaveToNotes}
            onRegenerate={onRegenerate}
            renderers={renderers}
          />
        );
      })}
    </>
  );
});

interface ChatDocumentPanelProps {
  title: string;
  dateLabel: string;
  sourceCount: number;
  messages: ChatMessage[];
  isTyping: boolean;
  /** True from send until the reply has fully streamed (isTyping drops at the first chunk). Blocks sends/regenerations meanwhile. Defaults to isTyping. */
  isBusy?: boolean;
  /** The saved conversation is still loading: the welcome screen waits instead of flashing before it. */
  isHistoryLoading?: boolean;
  input: string;
  onInputChange: (value: string) => void;
  /** Sends the composer's text — with the language it was dictated in, when it was (the reply is locked to it). */
  onSend: (spokenLanguage?: SpokenLanguage) => void;
  /** Sends a ready-made prompt directly (starter suggestions). Optional: omitted, the suggestions only fill the composer. */
  onSendPrompt?: (prompt: string) => void;
  onClearHistory: () => void;
  onAskSelection: (text: string) => void;
  onTranslateSelection: (text: string) => void;
  /** Set while a contextual action is awaiting its reply, so the typing indicator can name what's being explained. */
  pendingThinkingLabel: string | null;
  isSplitScreen: boolean;
  onToggleSplitScreen: () => void;
  /** Split-screen is a wide-viewport-only concept — the mobile instance hides the toggle entirely. */
  showSplitScreenToggle?: boolean;
  /** Every course in the current module, for the composer's source selector. */
  sources?: { id: number; title: string }[];
  activeSourceId?: number | null;
  onSelectSource?: (id: number) => void;
  /** The sources the chat really reads (its RAG context, see app/api/courses/chat's sourceCourseIds) — what the welcome counts. With onToggleSource (desktop), the "+" menu checks and unchecks them. */
  selectedSourceIds?: Set<number>;
  onToggleSource?: (id: number) => void;
  moduleId?: number;
  courseTitle?: string;
  courseSlug?: string;
  /** Length of the active course's raw text — surfaces the "very long course" notice. */
  sourceTextLength?: number;
  onInputFocusChange?: (focused: boolean) => void;
  onRegenerate?: (assistantId: string) => void;
  onSaveToNotes?: (content: string) => void;
  /** Composer answer mode (sent with every request by the caller's useCourseChat extras). */
  mode?: ChatMode;
  onModeChange?: (mode: ChatMode) => void;
  /** Course texts citations are verified against. Providing it switches replies to the rich renderer (medical callouts + citation chips). */
  citationSources?: CitationSourceText[];
  onOpenCitationSource?: (sourceId: number) => void;
  /** Files dropped on (or picked from) the chat are imported as new sources of the module. */
  onImportFiles?: (files: File[]) => void;
  /**
   * Phones: how much of the panel's bottom the page's own chrome covers
   * right now (its glass tab bar, or the home-indicator strip), in px. The
   * composer floats that much higher, sliding as it changes.
   */
  bottomInset?: number;
  /**
   * Phones: the student scrolled the thread by hand, down (reading on) or up.
   * The page slides its tab bar away and back with it.
   */
  onReadingScroll?: (direction: "up" | "down") => void;
  /**
   * Mode Tableau (components/tableau): the "+" menu's entry arms the
   * composer, and the next send hands its question here instead of onSend.
   * True when the page started the lesson (the composer then disarms).
   */
  onStartTableau?: (question: string) => boolean;
  /**
   * Files staged with the next message — up to five images (an ECG, an
   * X-ray, a photographed handout), a PDF, or an audio note — that the
   * Co-pilot reads itself: the "+" tiles hand the picked files here, and the
   * composer shows them in its tray until they leave (hooks/useCopilotAttachments.ts).
   */
  attachmentItems?: CopilotTrayItem[];
  onAttachFiles?: (files: File[]) => void;
  onRemoveAttachment?: (id: string) => void;
  onClearAttachments?: () => void;
  /** The files a sent message carried this visit (its bubble shows them). */
  sentAttachment?: (messageId: string) => CopilotMessageAttachment | undefined;
}

/**
 * The module workspace's Co-pilot, in the MedArt Copilot's own design
 * (app/dashboard/(shell)/assistant/page.tsx, shared through
 * components/assistant/CopilotParts.tsx): its liquid-light canvas, the
 * glowing brain and greeting, sky bubbles, the same reply typography and
 * action bar, and the same floating composer. What only the workspace needs
 * stays out of sight until asked for: importing a course, the answer mode and
 * the sources live behind the composer's "+" (an armed mode shows as one chip
 * in the composer, like the Copilot's quick actions), the conversation's
 * options behind one "…", citations and medical callouts inside the replies.
 *
 * Memoized, and so are its message rows: with the page's stable props, a page
 * render that changes nothing here (a Studio progress tick, the keyboard
 * moving) skips the panel, and a keystroke or a streamed paint re-renders the
 * composer or the one reply being written, never the whole conversation.
 */
export const ChatDocumentPanel = memo(forwardRef<ChatDocumentPanelHandle, ChatDocumentPanelProps>(function ChatDocumentPanel(
  {
    title,
    dateLabel,
    sourceCount,
    messages,
    isTyping,
    isBusy: isBusyProp,
    isHistoryLoading = false,
    input,
    onInputChange,
    onSend,
    onSendPrompt,
    onClearHistory,
    onAskSelection,
    onTranslateSelection,
    pendingThinkingLabel,
    isSplitScreen,
    onToggleSplitScreen,
    showSplitScreenToggle = true,
    sources,
    activeSourceId,
    onSelectSource,
    selectedSourceIds,
    onToggleSource,
    moduleId,
    courseTitle,
    courseSlug,
    sourceTextLength,
    onInputFocusChange,
    onRegenerate,
    onSaveToNotes,
    mode = "standard",
    onModeChange,
    citationSources,
    onOpenCitationSource,
    onImportFiles,
    bottomInset = 0,
    onReadingScroll,
    onStartTableau,
    attachmentItems = NO_TRAY_ITEMS,
    onAttachFiles,
    onRemoveAttachment,
    onClearAttachments,
    sentAttachment,
  },
  ref
) {
  const columnRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const [isComposerFocused, setIsComposerFocused] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // The composer (CopilotComposerField) holds the text being typed; `input` is
  // the page's copy, reported as a transition — it can be a frame behind.
  const composerRef = useRef<CopilotComposerFieldHandle>(null);
  // The pill keeps one row while the text holds on one line (the field reports it) and no file is attached.
  const [composerMultiline, setComposerMultiline] = useState(false);
  const composerShape = useComposerShape(composerMultiline, attachmentItems.length > 0, composerRef);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerQuery, setDrawerQuery] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const filePickersRef = useRef<CopilotFilePickersHandle>(null);
  const plusButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { containerRef, container, tooltipRef, selection, clearSelection } = useTextSelection();
  // The conversation is a reading surface for highlights (kept in the account,
  // painted back on every visit). Its scroll stays the thread's own: it
  // follows the latest message, never a remembered position.
  useReadingSurface(container, { key: readingKey("chat", courseSlug ?? (moduleId !== undefined ? `module-${moduleId}` : null)), scroll: false });
  const { language } = useLanguage();
  const { profile } = useAuth();
  const firstName = displayFirstName(profile?.fullName) ?? "Étudiant(e)";
  const { toast } = useToast();
  const speakingId = useSpeakingId();
  // Phones get the "+" menu as a bottom sheet (the module page's own mobile layout starts below md).
  const isCompactMenu = useMediaQuery("(max-width: 767px)");
  const isBusy = isBusyProp ?? isTyping;

  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [savedMessageId, setSavedMessageId] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuView, setMenuView] = useState<MenuView>("root");
  // Mode Tableau, armed for the next send only (onStartTableau).
  const [tableauArmed, setTableauArmed] = useState(false);
  const { openPaywall } = usePaywall();
  const { state: tableauQuota, ensureFresh: ensureTableauQuota } = useTableauQuota();
  const tableauEntry = tableauEntryView(tableauQuota, language);
  // Resolved after mount: speechSynthesis doesn't exist during SSR, so
  // reading it in render would make server and client markup disagree.
  const [canReadAloud, setCanReadAloud] = useState(false);
  useEffect(() => setCanReadAloud(isSpeechSupported()), []);
  const copyResetTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Follow the stream only while the student is already at the bottom —
  // scrolling up to re-read must not be yanked back down on every token.
  const stickToBottomRef = useRef(true);
  const threadWindow = useThreadWindow(messages);
  // Older messages mounted above (useThreadWindow) must not move the thread:
  // pinned to the latest message when the student is there, else the same
  // messages stay under their eyes. overflow-anchor is off on the thread, so
  // this is the only correction, the same on every engine (Safari has none).
  const threadMeasureRef = useRef({ firstId: messages[0]?.id ?? null, from: threadWindow.from, height: 0 });
  useLayoutEffect(() => {
    const thread = scrollRef.current;
    const firstId = messages[0]?.id ?? null;
    const previous = threadMeasureRef.current;
    if (thread && previous.firstId === firstId && threadWindow.from < previous.from) {
      if (stickToBottomRef.current) thread.scrollTop = thread.scrollHeight;
      else thread.scrollTop += thread.scrollHeight - previous.height;
    }
    threadMeasureRef.current = { firstId, from: threadWindow.from, height: thread?.scrollHeight ?? 0 };
  });
  // Reading-scroll tracking (phones, onReadingScroll): only scrolls the
  // student drives by hand count — the thread following a streaming reply
  // must not hide the page's tab bar on its own.
  const lastScrollTopRef = useRef(0);
  const scrollTravelRef = useRef(0);
  const scrollIntentAtRef = useRef(0);
  const lastReadingDirectionRef = useRef<"up" | "down" | null>(null);
  // The composer takes its first position without sliding there (the page measures its tab bar after mount).
  const [isDockAnimated, setIsDockAnimated] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsDockAnimated(true), 600);
    return () => clearTimeout(timer);
  }, []);

  const dictationBaseRef = useRef("");
  // The clips that landed in the composer, each with the language it was spoken in (lib/voice/spoken-language.ts).
  const spokenClipsRef = useRef<SpokenClip[]>([]);
  // Send while dictating: once the clip is text, the composer sends it as it is.
  const sendAfterDictationRef = useRef(false);
  const sendQueuedRef = useRef(false);
  const submitRef = useRef<() => void>(() => undefined);
  const dictation = useVoiceDictation({
    onTranscript: (text, spokenLanguage) => {
      if (spokenLanguage) spokenClipsRef.current.push({ text, language: spokenLanguage });
      const base = dictationBaseRef.current.trim();
      const merged = (base ? `${base} ${text}` : text).slice(0, MAX_MESSAGE_CHARS);
      dictationBaseRef.current = merged;
      const field = composerRef.current;
      if (field) field.setValue(merged);
      else onInputChange(merged);
      if (sendAfterDictationRef.current) sendQueuedRef.current = true;
      else requestAnimationFrame(() => composerRef.current?.focus());
    },
    onError: (errTitle, description) => toast({ variant: "error", title: errTitle, description }),
  });
  const isRecording = dictation.state === "recording";
  const isTranscribing = dictation.state === "transcribing";
  // Back to idle: a queued send leaves now (this render's submit sees the dictation finished); a failed clip sends nothing.
  useEffect(() => {
    if (dictation.state !== "idle") return;
    sendAfterDictationRef.current = false;
    if (!sendQueuedRef.current) return;
    sendQueuedRef.current = false;
    submitRef.current();
  }, [dictation.state]);

  // Safari asked for the microphone again: once, how to allow the site for good (lib/voice/mic.ts).
  useEffect(() => {
    if (dictation.state !== "recording") return;
    const tip = takeMicTip(language);
    if (tip) toast({ variant: "info", title: tip.title, description: tip.description });
  }, [dictation.state, language, toast]);

  /** Send while dictating: the clip is transcribed, then sent. */
  function sendDictation() {
    haptic();
    sendAfterDictationRef.current = true;
    dictation.stop();
  }

  useImperativeHandle(ref, () => ({
    focusInput: () => composerRef.current?.focus(),
    setDraft: (text: string) => {
      const field = composerRef.current;
      if (field) field.setValue(text, { focus: true });
      else onInputChange(text);
    },
  }));

  // « Modifier » in a sent message's menu: the text back in the composer, the
  // caret at its end. The focus is taken right away, inside the tap, so a
  // phone opens its keyboard (iOS ignores a focus that comes later).
  const editMessage = useCallback(
    (text: string) => {
      const next = text.slice(0, MAX_MESSAGE_CHARS);
      const field = composerRef.current;
      if (field) field.setValue(next, { focus: true });
      else onInputChange(next);
    },
    [onInputChange]
  );

  const hasConversation = messages.length > 0;
  // The replies' renderers (their own chunk, requested as the panel mounts): the
  // thread shows once they are there — or failed, then as plain text.
  const { Component: replyRendererSet, failed: replyRenderersFailed } = replyRenderers.useLoaded();
  const repliesReady = replyRendererSet !== null || replyRenderersFailed;
  const hasOptions = showSplitScreenToggle || hasConversation;
  const hasSourcePicker = Boolean(sources && sources.length > 0 && (onToggleSource || onSelectSource));
  const hasMenu = Boolean(onImportFiles || onAttachFiles || onModeChange || hasSourcePicker || onStartTableau);

  // The header (≡, "…") and the composer float over the thread, which
  // scrolls on under them (.copilot-thread-fade, app/globals.css):
  // their measured heights are published as --copilot-header-h /
  // --copilot-composer-h onto the few elements that read them
  // (publishCopilotInsets), exactly as on the MedArt Copilot page — never onto
  // an ancestor of the conversation, whose every message restyled on each new
  // line typed. On phones the composer floats bottomInset higher (above the
  // page's tab bar), so that much counts as composer too.
  useLayoutEffect(() => {
    const column = columnRef.current;
    if (!column) return;
    const header = headerRef.current;
    const dock = dockRef.current;
    const publish = () => {
      publishCopilotInsets(column, header?.offsetHeight ?? 0, (dock?.offsetHeight ?? 0) + bottomInset, dockFloor(dock) + bottomInset);
      // Following along: the latest message stays right above the composer as it grows.
      const thread = scrollRef.current;
      if (thread && stickToBottomRef.current) thread.scrollTop = thread.scrollHeight;
    };
    publish();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(publish);
    if (header) observer.observe(header);
    if (dock) observer.observe(dock, { box: "border-box" }); // its padding moves with the keyboard
    // And the thread's content: every streamed chunk (a smooth scroll per chunk falls behind a fast
    // reply and lets go of the end), a finished reply settling, its pictures and actions arriving —
    // the end of the reply stays above the composer, not behind it.
    const content = scrollRef.current?.firstElementChild;
    if (content) observer.observe(content);
    return () => observer.disconnect();
  }, [hasOptions, bottomInset, hasConversation, repliesReady, isHistoryLoading]);

  // repliesReady: the thread mounts once the reply renderers are loaded, then lands on the latest message.
  useEffect(() => {
    if (!stickToBottomRef.current) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: isTyping ? "smooth" : "auto" });
  }, [messages, isTyping, repliesReady]);

  useEffect(() => {
    return () => {
      if (copyResetTimeoutRef.current) clearTimeout(copyResetTimeoutRef.current);
      // A reply being read aloud must not keep talking once the workspace is gone.
      stopSpeaking();
    };
  }, []);


  // Desktop popover: closes on a click elsewhere or Escape (the phone sheet is a Dialog, which does both itself).
  useEffect(() => {
    if (!menuOpen || isCompactMenu) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (target && (menuRef.current?.contains(target) || plusButtonRef.current?.contains(target))) return;
      setMenuOpen(false);
    }
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      plusButtonRef.current?.focus();
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen, isCompactMenu]);

  // Stable (refs + a stable setter only): a callback ref that is a new function
  // on every render is detached and re-attached on EVERY commit — a second
  // render of this whole panel each time (containerRef sets state twice), a
  // forced layout (scrollTop), and the reading-scroll tracking reset — up to
  // 60 times a second while a reply streams.
  const setMessagesRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (node !== scrollRef.current) {
        // A new thread (or none): reading-scroll tracking starts over with it.
        lastScrollTopRef.current = node?.scrollTop ?? 0;
        scrollTravelRef.current = 0;
        lastReadingDirectionRef.current = null;
      }
      scrollRef.current = node;
      containerRef(node);
    },
    [containerRef]
  );

  function markScrollIntent() {
    scrollIntentAtRef.current = Date.now();
  }

  function reportReadingScroll(direction: "up" | "down") {
    if (lastReadingDirectionRef.current === direction) return;
    lastReadingDirectionRef.current = direction;
    onReadingScroll?.(direction);
  }

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const top = el.scrollTop;
    const distanceFromBottom = el.scrollHeight - top - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 120;
    setShowJumpToLatest(distanceFromBottom > 300);

    if (onReadingScroll) {
      const delta = top - lastScrollTopRef.current;
      // Travel adds up while the direction holds; a turn starts it over.
      scrollTravelRef.current = delta * scrollTravelRef.current >= 0 ? scrollTravelRef.current + delta : delta;
      // A touch, wheel or momentum fling within the last moment: the student is scrolling, not the stream.
      const byHand = Date.now() - scrollIntentAtRef.current < 1200;
      if (top <= 8) reportReadingScroll("up");
      // Not within the last screenful's end: hiding there would shrink the thread under the student's eyes.
      else if (byHand && scrollTravelRef.current > READING_SCROLL_TRAVEL && distanceFromBottom > 160) reportReadingScroll("down");
      else if (byHand && scrollTravelRef.current < -READING_SCROLL_TRAVEL) reportReadingScroll("up");
    }
    lastScrollTopRef.current = top;
  }

  function jumpToLatest() {
    stickToBottomRef.current = true;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }

  // Staged files can be sent on their own (the page adds a default question), once none is still being prepared.
  const attachmentReady = attachmentItems.some((item) => item.status === "ready");
  const attachmentsPreparing = attachmentItems.some((item) => item.status === "preparing");
  // Over the limit the send button stays: tapping it says why (submit), the red counter shows by how much.
  const canSend = (input.trim().length > 0 || attachmentReady) && !isBusy && !isTranscribing && !attachmentsPreparing;
  submitRef.current = submit;

  function submit() {
    // The field's own text: the page's copy can be a keystroke behind (Enter right after typing).
    const text = composerRef.current?.value() ?? input;
    const ready = (text.trim().length > 0 || attachmentReady) && !isBusy && !isTranscribing && !attachmentsPreparing;
    if (!ready || isRecording) return;
    if (text.length > MAX_MESSAGE_CHARS) {
      toast({ variant: "error", title: tAssistant("messageTooLong", language), description: tAssistant("messageTooLongHint", language) });
      return;
    }
    haptic();
    stickToBottomRef.current = true;
    dictationBaseRef.current = "";
    // Dictated, and still the dictation: the reply is locked to the language it was spoken in.
    const spokenLanguage = spokenLanguageFor(text, spokenClipsRef.current) ?? undefined;
    spokenClipsRef.current = [];
    // The page reads its own copy when it sends: brought up to date first, in this tap.
    if (text !== input) flushSync(() => onInputChange(text));
    if (tableauArmed && onStartTableau) {
      if (onStartTableau(text)) {
        setTableauArmed(false);
        composerRef.current?.clear();
      }
      return;
    }
    onSend(spokenLanguage);
  }

  /** ≡ — a question of this conversation, from the drawer: the thread glides to it. Older messages mount in idle time, so it may take a few frames to exist. */
  function jumpToMessage(id: string) {
    setDrawerOpen(false);
    let tries = 0;
    const find = () => {
      const thread = scrollRef.current;
      const row = thread?.querySelector<HTMLElement>(`[data-message-id="${typeof CSS !== "undefined" && CSS.escape ? CSS.escape(id) : id}"]`);
      if (thread && row) {
        stickToBottomRef.current = false;
        const offset = (headerRef.current?.offsetHeight ?? 0) + 12;
        const top = row.getBoundingClientRect().top - thread.getBoundingClientRect().top + thread.scrollTop - offset;
        thread.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
        return;
      }
      tries += 1;
      if (tries < 90) requestAnimationFrame(find);
    };
    requestAnimationFrame(find);
  }

  // The drawer's list: this conversation's questions, newest first, as the student wrote them.
  const drawerQuestions = useMemo(() => {
    if (!drawerOpen) return [];
    const query = drawerQuery.trim().toLowerCase();
    const list: { id: string; n: number; text: string }[] = [];
    let n = 0;
    for (const message of messages) {
      if (message.role !== "user") continue;
      n += 1;
      const text = chatBubbleText(message.content).replace(/\s+/g, " ").trim();
      if (!text || (query && !text.toLowerCase().includes(query))) continue;
      list.push({ id: message.id, n, text: text.length > 160 ? `${text.slice(0, 157)}…` : text });
    }
    return list.reverse();
  }, [drawerOpen, drawerQuery, messages]);

  /** The "+" row: arms the composer — or opens the pro_tableau paywall (trial used: no request), or explains the daily cap. A second tap disarms. */
  function selectTableauEntry() {
    setMenuOpen(false);
    if (tableauArmed) {
      setTableauArmed(false);
      return;
    }
    if (tableauEntry.action === "paywall") {
      openPaywall("pro_tableau");
      return;
    }
    if (tableauEntry.action === "limit") {
      toast({ variant: "info", title: tTableau("entry", language), description: tableauEntry.limitMessage ?? undefined });
      return;
    }
    if (tableauEntry.action !== "arm") return;
    haptic();
    setTableauArmed(true);
    onClearAttachments?.(); // a lesson takes text only
    loadTableauOverlay().catch(() => undefined);
    if (!isCompactMenu) requestAnimationFrame(() => composerRef.current?.focus());
  }


  // Enter on a computer, Ctrl/⌘+Enter anywhere (CopilotComposerField); a phone's Return writes a new line.
  // Stable: the memoized field never re-renders for a new handler.
  const onComposerSubmit = useStableCallback(submit);

  function handleCopy(messageId: string, text: string) {
    if (!navigator.clipboard) return;
    haptic();
    navigator.clipboard
      .writeText(readableReply(text))
      .then(() => {
        setCopiedMessageId(messageId);
        if (copyResetTimeoutRef.current) clearTimeout(copyResetTimeoutRef.current);
        copyResetTimeoutRef.current = setTimeout(() => setCopiedMessageId(null), 1500);
      })
      .catch(() => {});
  }

  function handleSaveToNotes(messageId: string, content: string) {
    haptic();
    onSaveToNotes?.(readableReply(content));
    setSavedMessageId(messageId);
    setTimeout(() => setSavedMessageId((prev) => (prev === messageId ? null : prev)), 1500);
  }

  function handleReadAloud(messageId: string, content: string) {
    haptic();
    if (speakingId === messageId) {
      stopSpeaking();
      return;
    }
    const result = speak(messageId, readableReply(content), language, () =>
      toast({ variant: "error", title: "Lecture interrompue", description: "Le navigateur n'a pas pu lire cette réponse à voix haute." })
    );
    if (!result.ok) {
      toast({
        variant: "error",
        title: "Lecture à voix haute indisponible",
        description: result.reason === "no-voice" ? "Aucune voix installée pour cette langue sur ton appareil." : "Ton navigateur ne prend pas en charge la synthèse vocale.",
      });
    }
  }

  // One identity for the panel's whole life (each still runs the latest
  // handler): the memoized thread rows skip every keystroke and streaming paint.
  const readAloud = useStableCallback(handleReadAloud);
  const copyReply = useStableCallback(handleCopy);
  const saveReplyToNotes = useStableCallback(handleSaveToNotes);
  const regenerate = useStableCallback((messageId: string) => onRegenerate?.(messageId));

  function handleExportConversation() {
    if (messages.length === 0) return;
    const lines = [`# ${title} — Conversation MedArt`, "", `_${dateLabel}_`, ""];
    for (const message of messages) {
      // A student's line as their bubble shows it: an "Ask MedArt" passage without its internal instruction.
      const content = (message.role === "assistant" ? readableReply(stripReasoning(message.content)) : chatBubbleText(message.content)).trim();
      if (!content) continue;
      lines.push(message.role === "user" ? `## ❓ ${content}` : content, "");
    }
    const safeTitle = title.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 60) || "conversation";
    downloadMarkdown(`medart-${safeTitle}.md`, lines.join("\n"));
  }

  const acceptsFile = useCallback((file: File) => ACCEPTED_FILE_TYPES.some((ext) => file.name.toLowerCase().endsWith(ext)), []);

  function handleFiles(fileList: FileList | null) {
    if (!fileList || !onImportFiles) return;
    const files = Array.from(fileList);
    const accepted = files.filter(acceptsFile);
    if (accepted.length < files.length) {
      toast({ variant: "error", title: "Format non pris en charge", description: "Formats acceptés : PDF, DOCX, PPTX, TXT." });
    }
    if (accepted.length > 0) onImportFiles(accepted);
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    if (!onImportFiles || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    setIsDragOver(true);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    // Only file drops are ours — dragged TEXT must still land in the composer normally.
    if (!onImportFiles || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    setIsDragOver(false);
    handleFiles(e.dataTransfer.files);
  }

  function toggleMenu() {
    haptic();
    setMenuView("root");
    if (!menuOpen && onStartTableau) ensureTableauQuota();
    setMenuOpen((prev) => !prev);
  }

  const activeMode = CHAT_MODE_OPTIONS.find((option) => option.id === mode) ?? CHAT_MODE_OPTIONS[0];
  const ArmedModeIcon = activeMode.icon;
  const isLongCourse = sourceTextLength !== undefined && sourceTextLength > CHAT_MAX_CONTEXT_CHARS;

  const menuBodyProps: ComposerMenuProps = {
    view: menuView,
    onViewChange: setMenuView,
    onClose: () => setMenuOpen(false),
    onImport: onImportFiles ? () => fileInputRef.current?.click() : undefined,
    // A staged file means a written answer: Mode Tableau disarms. The picker opens inside the tap (iOS requires it).
    onPick: onAttachFiles
      ? (kind: CopilotPickKind) => {
          setTableauArmed(false);
          setMenuOpen(false);
          filePickersRef.current?.open(kind);
        }
      : undefined,
    language,
    mode,
    // Choosing an answer mode means a written answer: Mode Tableau disarms.
    onModeChange: onModeChange
      ? (next: ChatMode) => {
          setTableauArmed(false);
          onModeChange(next);
        }
      : undefined,
    sources,
    selectedSourceIds,
    onToggleSource,
    activeSourceId,
    onSelectSource,
    isLongCourse,
    tableau: onStartTableau
      ? { label: tTableau("entry", language), hint: tableauEntry.badge ?? tTableau("entryHint", language), disabled: tableauEntry.disabled, armed: tableauArmed, onSelect: selectTableauEntry }
      : undefined,
  };

  return (
    <div
      // No canvas of its own: it sits on the module page's .copilot-canvas, one surface with Sources and Studio.
      className="relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden"
      onDragOver={handleDragOver}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setIsDragOver(false);
      }}
      onDrop={handleDrop}
    >
      <div ref={columnRef} className="relative flex min-h-0 w-full min-w-0 max-w-full flex-1 flex-col overflow-hidden">
        {/* The living light rising from the composer — behind the welcome, the thread and the dock (CopilotParts). */}
        <CopilotAmbience variant={!hasConversation && !isHistoryLoading ? "welcome" : "thread"} active={isBusy} />

        {/* No title bar: ≡ opens this conversation's questions (a drawer from the left), one quiet "…" holds its options. */}
        {hasOptions && (
          <div ref={headerRef} className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between px-2 pt-2 sm:px-3">
            {hasConversation ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => {
                      haptic();
                      setDrawerQuery("");
                      setDrawerOpen(true);
                    }}
                    aria-label={language === "en" ? "This conversation's questions" : "Questions de la conversation"}
                    aria-expanded={drawerOpen}
                    className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full text-slate-800 transition-transform duration-150 active:scale-90 dark:text-white/90"
                  >
                    <span className={cn(COPILOT_MENU_DISC_CLASSES, "hover:bg-black/[0.08] dark:hover:bg-white/[0.12]")}>
                      <Menu className="h-5 w-5" strokeWidth={2} />
                    </span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{language === "en" ? "Questions" : "Questions de la conversation"}</TooltipContent>
              </Tooltip>
            ) : (
              <span aria-hidden="true" />
            )}
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Options de la conversation"
                      className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full text-slate-500 transition-[background-color,color,transform] duration-150 hover:bg-black/[0.06] hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 active:scale-90 dark:text-white/60 dark:hover:bg-white/[0.1] dark:hover:text-white"
                    >
                      <MoreHorizontal className="h-5 w-5" strokeWidth={2} />
                    </button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="bottom">Options de la conversation</TooltipContent>
              </Tooltip>
              <DropdownMenuContent align="end" className="w-72">
                {showSplitScreenToggle && (
                  <DropdownMenuItem onSelect={onToggleSplitScreen}>
                    <Columns2 className="h-4 w-4" />
                    {isSplitScreen ? "Quitter l'écran partagé" : "Écran partagé Chat + Studio"}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={handleExportConversation} disabled={!hasConversation}>
                  <Download className="h-4 w-4" />
                  Exporter la conversation (.md)
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={onClearHistory}
                  disabled={!hasConversation}
                  className="hover:translate-x-0 focus:bg-rose-500/[0.07] focus:text-rose-700 data-[highlighted]:bg-rose-500/[0.07] data-[highlighted]:text-rose-700 dark:focus:bg-rose-500/[0.12] dark:focus:text-rose-300 dark:data-[highlighted]:bg-rose-500/[0.12] dark:data-[highlighted]:text-rose-300"
                >
                  <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  Nouvelle conversation
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}

        {/* ≡ — this conversation's questions, newest first: a tap glides the thread to one. */}
        <CopilotDrawer open={drawerOpen && hasConversation} onOpenChange={setDrawerOpen} label={language === "en" ? "This conversation" : "Cette conversation"}>
          <div className="flex items-center gap-2 px-4 pb-2 pt-4">
            <p className="min-w-0 flex-1 truncate text-[15.5px] font-semibold tracking-[-0.012em] text-foreground">{title || (language === "en" ? "Conversation" : "Conversation")}</p>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label={language === "en" ? "Close" : "Fermer"}
              className="-mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/[0.05] text-slate-600 transition-[transform,background-color] active:scale-90 dark:bg-white/[0.08] dark:text-white/70"
            >
              <X className="h-[18px] w-[18px]" strokeWidth={2.2} />
            </button>
          </div>
          <div className="px-3 pb-2">
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                onClearHistory();
              }}
              className="flex h-11 w-full items-center gap-2.5 rounded-2xl bg-slate-900 px-3.5 text-[14.5px] font-semibold text-white transition-[transform,background-color] active:scale-[0.98] hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-white/90"
            >
              <SquarePen className="h-[18px] w-[18px]" strokeWidth={2} />
              {language === "en" ? "New conversation" : "Nouvelle conversation"}
            </button>
          </div>
          <label className="mx-3 mb-1 flex h-10 items-center gap-2 rounded-xl bg-black/[0.04] px-3 text-muted-foreground focus-within:ring-2 focus-within:ring-sky-500/30 dark:bg-white/[0.06]">
            <Search className="h-4 w-4 shrink-0" strokeWidth={2} />
            <input
              type="search"
              value={drawerQuery}
              onChange={(e) => setDrawerQuery(e.target.value)}
              placeholder={language === "en" ? "Search the questions" : "Chercher une question"}
              aria-label={language === "en" ? "Search the questions" : "Chercher une question"}
              className="min-w-0 flex-1 bg-transparent text-[16px] text-foreground outline-none placeholder:text-muted-foreground sm:text-[14px]"
            />
          </label>
          <p className="px-4 pb-1.5 pt-3 text-[11px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">{language === "en" ? "Questions" : "Questions"}</p>
          <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
            {drawerQuestions.length === 0 ? (
              <p className="px-3 py-6 text-center text-[13.5px] text-muted-foreground">{language === "en" ? "No question matches." : "Aucune question ne correspond."}</p>
            ) : (
              drawerQuestions.map((question) => (
                <button
                  key={question.id}
                  type="button"
                  onClick={() => jumpToMessage(question.id)}
                  className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.06] dark:active:bg-white/[0.09]"
                >
                  <span className="mt-px flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-full bg-sky-500/10 px-1 text-[10.5px] font-semibold tabular-nums text-sky-700 dark:bg-sky-400/15 dark:text-sky-300">
                    {question.n}
                  </span>
                  <span dir="auto" className="line-clamp-2 min-w-0 flex-1 text-[14px] leading-[1.45] text-foreground/90">
                    {question.text}
                  </span>
                </button>
              ))
            )}
          </nav>
          <div className="border-t border-black/[0.06] px-3 py-2.5 dark:border-white/[0.07]">
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                handleExportConversation();
              }}
              className="flex h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-[14px] font-medium text-foreground/80 transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
            >
              <Download className="h-4 w-4" strokeWidth={2} />
              {language === "en" ? "Export the conversation (.md)" : "Exporter la conversation (.md)"}
            </button>
          </div>
        </CopilotDrawer>

        {!hasConversation ? (
          isHistoryLoading ? (
            <div className="flex-1" aria-busy="true" />
          ) : (
            // The welcome — the same screen as the MedArt Copilot's, in the pane's narrower headline size.
            <CopilotWelcome size="pane" firstName={firstName} />
          )
        ) : !repliesReady ? (
          // The conversation is here but its renderers are still on their way (first visit only, a moment).
          <div className="flex-1" aria-busy="true" />
        ) : (
          // motion-swap: the thread rises in where the welcome was (its
          // AnimatePresence mounts with it, so the bubbles' own entrance is skipped).
          <div className="motion-swap relative min-h-0 w-full max-w-full flex-1">
            {/* overflow-x-hidden + touch-action pan-y: a long token, a wide table or a stray sideways swipe never moves the thread. */}
            <div
              ref={setMessagesRef}
              onScroll={handleScroll}
              onTouchStart={markScrollIntent}
              onTouchMove={markScrollIntent}
              onWheel={markScrollIntent}
              // overflow-anchor: none — older messages mounting above are compensated by hand (threadMeasureRef).
              data-copilot-inset
              className="copilot-thread-fade h-full w-full max-w-full overflow-y-auto overflow-x-hidden overscroll-none [-ms-overflow-style:none] [overflow-anchor:none] [scrollbar-width:none] [touch-action:pan-y_pinch-zoom] [&::-webkit-scrollbar]:hidden"
            >
              <div
                data-copilot-inset
                className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-6 px-3 pb-[calc(var(--copilot-composer-h,0px)+2rem)] pt-[calc(var(--copilot-header-h,0px)+1rem)] sm:gap-7 sm:px-5 md:px-6 md:pb-[calc(var(--copilot-composer-h,0px)+2.5rem)] md:pt-[calc(var(--copilot-header-h,0px)+1.5rem)]"
              >
                <ChatThreadRows
                  messages={messages}
                  from={threadWindow.from}
                  animateFrom={threadWindow.animateFrom}
                  isBusy={isBusy}
                  pendingThinkingLabel={pendingThinkingLabel}
                  citationSources={citationSources}
                  onOpenCitationSource={onOpenCitationSource}
                  canReadAloud={canReadAloud}
                  speakingId={speakingId}
                  copiedMessageId={copiedMessageId}
                  savedMessageId={savedMessageId}
                  onEdit={editMessage}
                  onReadAloud={readAloud}
                  onCopy={copyReply}
                  onSaveToNotes={onSaveToNotes ? saveReplyToNotes : undefined}
                  onRegenerate={onRegenerate ? regenerate : undefined}
                  renderers={replyRendererSet}
                  sentAttachment={sentAttachment}
                />
              </div>
            </div>
          </div>
        )}

        {selection && (
          <TextSelectionToolbar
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
            courseSlug={courseSlug}
            container={container}
          />
        )}

        {/* The composer floats on the canvas — no bar behind it: the thread glides on beneath the translucent pill (veiled, never cut), and only the pill takes clicks, so the thread still scrolls under the dock's margins. */}
        {/* Phones: lifted above the page's glass tab bar (bottomInset), sliding down with it when it hides — a transform, so nothing reflows. */}
        <div
          ref={dockRef}
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 z-20 pb-3 pt-4 md:pb-4",
            // Phone keyboard up: the pill sits right on it.
            isComposerFocused && "max-md:pb-1",
            isDockAnimated && "transition-transform duration-300 ease-out motion-reduce:transition-none"
          )}
          style={bottomInset ? { transform: `translateY(-${bottomInset}px)` } : { transform: "translateY(0px)" }}
        >
          {/* Back to the latest message: a round arrow riding on the dock, right above the composer whatever its height; filled sky while a reply streams. Centred with inset-x-0 + mx-auto: framer-motion owns its transform. */}
          <AnimatePresence>
            {showJumpToLatest && hasConversation && (
              <motion.button
                type="button"
                onClick={() => {
                  haptic();
                  jumpToLatest();
                }}
                aria-label={isBusy ? tAssistant("newResponseInProgress", language) : tAssistant("backToBottom", language)}
                initial={{ opacity: 0, y: 10, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.9 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className={cn(
                  "touch-target pointer-events-auto absolute inset-x-0 bottom-full z-10 mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border shadow-glass transition-colors dark:shadow-glass-dark",
                  isBusy
                    ? "border-sky-500/30 bg-sky-600 text-white hover:bg-sky-700"
                    : "border-black/[0.06] bg-white text-foreground hover:bg-slate-50 dark:border-white/10 dark:bg-[#16191d] dark:hover:bg-[#1b1f24]"
                )}
              >
                <ArrowDown strokeWidth={2} className="h-[18px] w-[18px]" />
              </motion.button>
            )}
          </AnimatePresence>
          <CopilotLengthCounter length={input.length} max={MAX_MESSAGE_CHARS} />
          <div className="mx-auto w-full max-w-[52rem] px-3 sm:px-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
              ref={composerShape.hubRef}
              data-tour="ws-chat"
              data-expanded={composerShape.expanded || undefined}
              className={COPILOT_HUB_CLASSES}
            >
              {/* An answer mode other than Standard shows as one chip, like the Copilot's quick actions; × goes back to Standard. */}
              <AnimatePresence initial={false}>
                {onModeChange && mode !== "standard" && !tableauArmed && (
                  <motion.div
                    key="armed-mode"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.18 }}
                    className="overflow-hidden"
                  >
                    <div className="flex items-center gap-2 px-5 pt-3">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-600 py-1 pl-2.5 pr-1 text-xs font-semibold text-white">
                        <ArmedModeIcon className="h-3.5 w-3.5" />
                        {activeMode.label}
                        <button
                          type="button"
                          onClick={() => onModeChange("standard")}
                          aria-label="Revenir au mode Standard"
                          className="touch-target relative flex h-5 w-5 items-center justify-center rounded-full transition-colors hover:bg-white/20 active:bg-white/25"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    </div>
                  </motion.div>
                )}
                {tableauArmed && (
                  <motion.div
                    key="armed-tableau"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.18 }}
                    className="overflow-hidden"
                  >
                    <div className="flex min-w-0 items-center gap-2 px-5 pt-3">
                      <TableauChip language={language} badge={tableauEntry.badge} onDisarm={() => setTableauArmed(false)} />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {onRemoveAttachment && (
                <CopilotAttachmentTray items={attachmentItems} onRemove={onRemoveAttachment} onAddPhotos={() => filePickersRef.current?.open("photos")} language={language} />
              )}

              {/* The one-row pill ("+", the text, the mic and voice/send) while the text holds on one line;
                  the text on its own full-width row above the tools once it needs more (useComposerShape,
                  .copilot-bar). One structure for both: the field never remounts, the keyboard stays up. */}
              <div className="copilot-bar">
                <div className="copilot-bar-plus">
                {hasMenu && (
                  <button
                    ref={plusButtonRef}
                    type="button"
                    onClick={toggleMenu}
                    disabled={isRecording}
                    aria-label="Outils du Co-pilote"
                    aria-haspopup="dialog"
                    aria-expanded={menuOpen}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-800 transition-[transform,background-color,opacity] duration-150 hover:bg-black/[0.06] active:scale-90 disabled:pointer-events-none disabled:opacity-40 dark:text-white dark:hover:bg-white/[0.1]"
                  >
                    <Plus strokeWidth={2} className={cn("h-6 w-6 transition-transform duration-200", menuOpen && "rotate-45")} />
                  </button>
                )}
                </div>

                <div className="copilot-bar-field">
                  {isRecording ? (
                    <VoiceMeter stream={dictation.stream} label={tAssistant("listening", language)} />
                  ) : (
                    // text-[16px] (never smaller): iOS Safari zooms the page when a field under 16px is focused.
                    // The field sizes itself to the text (CopilotComposerField), past one line across the hub's whole width; dir="auto": Arabic or
                    // Darija reads right to left as typed. Return on a phone's keyboard is a new line; Send sends.
                    <CopilotComposerField
                      ref={composerRef}
                      value={input}
                      onValueChange={onInputChange}
                      maxHeight={visibleComposerMaxHeight}
                      maxLength={MAX_MESSAGE_CHARS * 2}
                      dir="auto"
                      onSubmit={onComposerSubmit}
                      onMultilineChange={setComposerMultiline}
                      onFocus={() => {
                        setIsComposerFocused(true);
                        onInputFocusChange?.(true);
                      }}
                      onBlur={() => {
                        setIsComposerFocused(false);
                        onInputFocusChange?.(false);
                      }}
                      placeholder={isTranscribing ? "Transcription…" : tableauArmed ? tTableau("armedPlaceholder", language) : activeMode.placeholder}
                      aria-label="Message au Co-pilote"
                      className="copilot-type scrollbar-hide block min-h-[44px] w-full min-w-0 resize-none bg-transparent px-2 py-[10px] text-[16px] font-[450] leading-6 tracking-[-0.003em] text-foreground outline-none placeholder:truncate placeholder:font-normal placeholder:text-slate-400 focus:ring-0 dark:placeholder:text-white/40"
                    />
                  )}
                </div>

                <div className="copilot-bar-tools">
                  {/* Mic: dictation starts here; while recording it is Stop (the clip lands in the composer). */}
                  <button
                    type="button"
                    title={dictation.supported ? (isRecording ? tAssistant("stopDictation", language) : tAssistant("startDictation", language)) : undefined}
                    onClick={() => {
                      haptic();
                      if (dictation.state === "idle") {
                        // What is typed stays in front of the dictated text (the field gives way to the meter meanwhile).
                        const base = composerRef.current?.value() ?? input;
                        dictationBaseRef.current = base;
                        if (base !== input) onInputChange(base);
                      }
                      dictation.toggle();
                    }}
                    disabled={!dictation.supported || isTranscribing}
                    aria-label={isRecording ? tAssistant("stopDictation", language) : tAssistant("startDictation", language)}
                    className={cn(
                      "flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-[transform,background-color,color] duration-150 active:scale-90",
                      isRecording
                        ? "bg-black/[0.06] text-slate-900 hover:bg-black/[0.09] dark:bg-white/[0.1] dark:text-white dark:hover:bg-white/[0.15]"
                        : "text-slate-800 hover:bg-black/[0.06] dark:text-white dark:hover:bg-white/[0.1]",
                      (!dictation.supported || isTranscribing) && "cursor-not-allowed opacity-40"
                    )}
                  >
                    {isTranscribing ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : isRecording ? (
                      <Square className="h-4 w-4 fill-current" />
                    ) : (
                      <Mic strokeWidth={2} className="h-6 w-6" />
                    )}
                  </button>

                  {/* One fixed slot: Send once there is something to send (while dictating: the clip is transcribed, then sent), a spinner while the reply streams, a quiet arrow otherwise. They swap in place and the row never reflows. */}
                  <div className="relative h-11 w-11 shrink-0">
                    <AnimatePresence initial={false}>
                      {isBusy ? (
                        <motion.span
                          key="busy"
                          role="status"
                          aria-label="Réponse en cours…"
                          initial={{ scale: 0.6, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                          className="copilot-disc absolute inset-0 flex items-center justify-center rounded-full"
                        >
                          <Loader2 strokeWidth={2.25} className="h-5 w-5 animate-spin" />
                        </motion.span>
                      ) : canSend || isRecording || isTranscribing ? (
                        <motion.button
                          key="send"
                          type={isRecording ? "button" : "submit"}
                          onClick={isRecording ? sendDictation : undefined}
                          disabled={isTranscribing}
                          initial={{ scale: 0.6, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                          whileTap={{ scale: 0.9 }}
                          aria-label="Envoyer"
                          className="absolute inset-0 flex items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-[0_8px_20px_-8px_rgba(14,165,233,0.75)] transition-opacity disabled:opacity-60"
                        >
                          <ArrowUp strokeWidth={2.25} className="h-6 w-6" />
                        </motion.button>
                      ) : (
                        <motion.button
                          key="idle"
                          type="button"
                          disabled
                          initial={{ scale: 0.6, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                          aria-label="Envoyer"
                          className="copilot-disc absolute inset-0 flex items-center justify-center rounded-full"
                        >
                          <ArrowUp strokeWidth={2.25} className="h-6 w-6 opacity-40" />
                        </motion.button>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>

              {/* Desktop: the "+" menu as a borderless card above the composer, quick in and out (phones: the sheet below). */}
              <AnimatePresence>
                {menuOpen && !isCompactMenu && (
                  <motion.div
                    ref={menuRef}
                    role="dialog"
                    aria-label="Outils du Co-pilote"
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.985, transition: { duration: 0.08, ease: "easeIn" } }}
                    transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
                    style={{ transformOrigin: "bottom left" }}
                    className={cn(COPILOT_POPOVER_CLASSES, "max-w-full")}
                  >
                    <div className="max-h-[min(30rem,calc(100dvh-12rem))] overflow-y-auto overscroll-contain">
                      <ComposerMenuBody {...menuBodyProps} />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {onImportFiles && (
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED_FILE_TYPES.join(",")}
                  className="hidden"
                  onChange={(e) => {
                    handleFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              )}
              {onAttachFiles && (
                <CopilotFilePickers
                  ref={filePickersRef}
                  onFiles={(files) => {
                    onAttachFiles(files);
                    if (!isCompactMenu) composerRef.current?.focus();
                  }}
                />
              )}
            </form>
          </div>
        </div>
      </div>

      {/* Phones: the same menu on a bare bottom sheet — tiles, then rows; drag it down or tap outside to dismiss (CopilotSheet). */}
      <CopilotSheet bare open={menuOpen && isCompactMenu} onOpenChange={setMenuOpen} title="Outils du Co-pilote">
        <div className="px-4 pb-2">
          <ComposerMenuBody {...menuBodyProps} />
        </div>
      </CopilotSheet>

      <AnimatePresence>
        {isDragOver && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center gap-2 rounded-[32px] border-2 border-dashed border-sky-400/70 bg-white/80 px-6 text-center text-sky-800 backdrop-blur-xl dark:border-sky-400/50 dark:bg-black/70 dark:text-sky-100"
          >
            <span className="mb-1 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-[0_10px_22px_-10px_rgba(14,165,233,0.85)]">
              <FileUp className="h-7 w-7" strokeWidth={1.75} />
            </span>
            <p className="text-sm font-semibold">Dépose ton polycop pour l&apos;ajouter aux sources</p>
            <p className="text-xs opacity-80">PDF, DOCX, PPTX, TXT — max {MAX_UPLOAD_FILE_MB} Mo</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}));
