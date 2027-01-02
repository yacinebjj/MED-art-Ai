"use client";

import "@/app/copilot-calm.css";
import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import type { LucideIcon } from "lucide-react";
import { CopilotMenuChoices, CopilotMenuPage, CopilotMenuRows, type CopilotMenuRow } from "@/components/assistant/CopilotAttachMenu";
import type { CopilotComposerFieldHandle } from "@/components/assistant/CopilotComposerField";
import { AlertTriangle, BookOpenText, Columns2, Download, FileUp, GraduationCap, Info, Layers, Menu, MessageSquareText, MoreHorizontal, SquarePen, Zap } from "@/components/assistant/CopilotIcons";
import { CalmDock, type CalmDockChip } from "@/components/assistant/calm/CalmDock";
import { CalmHeader } from "@/components/assistant/calm/CalmHeader";
import { CalmHome } from "@/components/assistant/calm/CalmHome";
import { CalmQuestion, type CalmQuestionFiles } from "@/components/assistant/calm/CalmQuestion";
import { CalmThread, EarlierMessagesButton, type CalmThreadMessage } from "@/components/assistant/calm/CalmThread";
import { VoiceMode } from "@/components/assistant/calm/VoiceMode";
import { useThreadLanguage } from "@/components/assistant/calm/thread-questions";
import { useAnchoredThread } from "@/components/assistant/calm/useAnchoredThread";
import { useCalmSurface } from "@/components/assistant/calm/useCalmSurface";
import { useCopilotInsets } from "@/components/assistant/calm/useCopilotInsets";
import { ConversationQuestions } from "@/components/course/workspace/ConversationQuestions";
import { useReadingScroll } from "@/components/course/workspace/useReadingScroll";
import { LessonOnScreen } from "@/components/support/ReportErrorButton";
import { useTableauEntry } from "@/components/tableau/useTableauEntry";
import { useToast } from "@/components/ui/Toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip";
import { useComposerDictation } from "@/hooks/useComposerDictation";
import type { CopilotAttachments } from "@/hooks/useCopilotAttachments";
import type { EarlierMessages } from "@/hooks/useCourseChat";
import { useKeepTrap } from "@/hooks/useKeepTrap";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useReadingSurface } from "@/hooks/useReadingSurface";
import { stopSpeaking } from "@/hooks/useSpeechSynthesis";
import { useStableCallback } from "@/hooks/useStableCallback";
import { useTextSelection } from "@/hooks/useTextSelection";
import type { AssistantMode } from "@/lib/assistant-modes";
import { shownError } from "@/lib/browser-error";
import { CHAT_MAX_CONTEXT_CHARS, COPILOT_MESSAGE_MAX_CHARS, MAX_CHAT_SOURCE_COURSES, type ChatMode } from "@/lib/chat-constants";
import type { CitationSourceText } from "@/lib/chat-citations";
import { ACCEPTED_FILE_TYPES } from "@/lib/constants";
import { copilotAttachmentImages, type CopilotMessageAttachment } from "@/lib/copilot-attachments";
import { getReplySnapshot } from "@/lib/copilot-reply-runner";
import { displayFirstName } from "@/lib/display-name";
import { haptic } from "@/lib/haptics";
import { postNote } from "@/lib/notes/post-note";
import { loadReadableReply, selectionToolbar } from "@/lib/on-demand";
import { chatBubbleText, isTranslationRequest } from "@/lib/quoted-message";
import { readingKey } from "@/lib/reading/keys";
import { stripReasoning } from "@/lib/strip-reasoning";
import { tAssistant } from "@/lib/translations/assistant";
import { COMPOSER_PLACEHOLDERS } from "@/lib/translations/copilot-calm";
import { tTableau } from "@/lib/translations/tableau";
import type { ChatMessage } from "@/lib/types";
import { MAX_UPLOAD_FILE_MB } from "@/lib/upload-limits";
import { cn } from "@/lib/utils";
import { closeMicNow } from "@/lib/voice/mic";
import type { SpokenLanguage } from "@/lib/voice/spoken-language";
import { useAuth } from "@/providers/AuthProvider";
import { useLanguage } from "@/providers/LanguageProvider";

export interface ChatDocumentPanelHandle {
  focusInput: () => void;
}

interface ChatModeWords {
  label: string;
  description: string;
  placeholder: string;
}

export const CHAT_MODE_OPTIONS: ({ id: ChatMode; icon: LucideIcon; en: ChatModeWords } & ChatModeWords)[] = [
  {
    id: "standard",
    icon: MessageSquareText,
    label: "Standard",
    description: "Réponse structurée et équilibrée",
    placeholder: "Pose ta question sur le cours…",
    en: { label: "Standard", description: "A structured, balanced answer", placeholder: "Ask about the course…" },
  },
  {
    id: "examen",
    icon: GraduationCap,
    label: "Mode Examen",
    description: "Plan de copie, pièges et QCM",
    placeholder: "Quel sujet veux-tu traiter comme à l'examen ?",
    en: { label: "Exam mode", description: "Answer plan, traps and MCQs", placeholder: "Which topic, as in the exam?" },
  },
  {
    id: "detaille",
    icon: BookOpenText,
    label: "Explication détaillée",
    description: "Mécanismes pas à pas, cas concret",
    placeholder: "Quel mécanisme veux-tu comprendre en profondeur ?",
    en: { label: "Detailed explanation", description: "Step-by-step mechanisms, a real case", placeholder: "Which mechanism, in depth?" },
  },
  {
    id: "express",
    icon: Zap,
    label: "Synthèse express",
    description: "L'essentiel en 5 à 8 puces",
    placeholder: "Que veux-tu réviser en express ?",
    en: { label: "Express summary", description: "The essentials in 5 to 8 points", placeholder: "What to revise, fast?" },
  },
];

const COPY = {
  fr: {
    questions: "Questions de la conversation",
    options: "Options de la conversation",
    split: "Écran partagé Chat + Studio",
    unsplit: "Quitter l’écran partagé",
    save: "Exporter la conversation (.md)",
    fresh: "Nouvelle conversation",
    addSource: "Ajouter une source",
    addSourceHint: "PDF, DOCX, PPTX ou TXT",
    mode: "Mode de réponse",
    backToStandard: "Revenir au mode Standard",
    context: "Sources en contexte",
    checked: (count: number, total: number) => `${count} sur ${total} cochée${count > 1 ? "s" : ""}`,
    course: "Cours de la discussion",
    noCourse: "Aucun cours ouvert",
    overCap: `Seules les ${MAX_CHAT_SOURCE_COURSES} premières sources cochées sont lues à chaque message.`,
    longCourse: "Cours très long : le Copilot se concentre sur ses passages les plus pertinents.",
    badFormat: "Format non pris en charge",
    badFormatHint: "Formats acceptés : PDF, DOCX, PPTX, TXT.",
    drop: "Dépose ton polycop pour l’ajouter aux sources",
    dropHint: `PDF, DOCX, PPTX, TXT, jusqu’à ${MAX_UPLOAD_FILE_MB} Mo`,
  },
  en: {
    questions: "This conversation’s questions",
    options: "Conversation options",
    split: "Split screen: Chat + Studio",
    unsplit: "Leave the split screen",
    save: "Export the conversation (.md)",
    fresh: "New conversation",
    addSource: "Add a source",
    addSourceHint: "PDF, DOCX, PPTX or TXT",
    mode: "Answer mode",
    backToStandard: "Back to the Standard mode",
    context: "Sources in context",
    checked: (count: number, total: number) => `${count} of ${total} checked`,
    course: "This conversation’s course",
    noCourse: "No course open",
    overCap: `Only the first ${MAX_CHAT_SOURCE_COURSES} checked sources are read for each message.`,
    longCourse: "Very long course: the Copilot focuses on its most relevant passages.",
    badFormat: "Unsupported format",
    badFormatHint: "Accepted formats: PDF, DOCX, PPTX, TXT.",
    drop: "Drop your handout to add it to the sources",
    dropHint: `PDF, DOCX, PPTX, TXT, up to ${MAX_UPLOAD_FILE_MB} MB`,
  },
};

/** The line a message starts with when files left with it (« 📎 3 images · cours.pdf »): what the saved conversation keeps of them. */
const FILES_LINE = /^(?:📎|🎧)[^\n]*\n?/u;

/** What the student asked, in words: a passage without its internal instruction (lib/quoted-message.ts), a message without its files' line. */
function questionWords(message: Pick<ChatMessage, "content">): string {
  const text = chatBubbleText(message.content);
  return text.replace(FILES_LINE, "").trim() || text;
}

/** A translation has nothing to illustrate. */
const isIllustrated = (question: CalmThreadMessage) => !isTranslationRequest(question.content);

/** The student's own message, its files above it for as long as this visit holds them. */
const Question = memo(function Question({ message, sent, rise, onEdit }: { message: CalmThreadMessage; sent?: CopilotMessageAttachment; rise: boolean; onEdit: (text: string) => void }) {
  const files = useMemo((): CalmQuestionFiles | null => {
    if (!sent) return null;
    return {
      images: copilotAttachmentImages(sent).map((image) => ({ src: image.dataUrl, fileName: image.fileName })),
      ...(sent.document ? { file: { kind: "pdf", name: sent.document.fileName } } : sent.audio ? { file: { kind: "audio", name: sent.audio.fileName } } : {}),
    };
  }, [sent]);
  return <CalmQuestion message={message} text={sent ? chatBubbleText(message.content).replace(FILES_LINE, "") : chatBubbleText(message.content)} files={files} rise={rise} onEdit={onEdit} />;
});

function downloadMarkdown(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

interface ChatDocumentPanelProps {
  /** The module's name. */
  title: string;
  dateLabel: string;
  messages: ChatMessage[];
  /** A reply is being prepared or written. */
  busy: boolean;
  /** The saved conversation is still on its way: an empty page until then, never the greeting before it. */
  isHistoryLoading: boolean;
  /** What is not on screen of the saved conversation, and the way to it (hooks/useCourseChat.ts). */
  earlier: EarlierMessages;
  onLoadEarlier: (all?: boolean) => Promise<ChatMessage[] | null>;
  /** The question just sent (hooks/useCourseChat.ts). */
  risingId: string | null;
  input: string;
  onInputChange: (value: string) => void;
  /** Sends the composer's text with the files joined to it — and the language it was dictated in, when it was (the reply is locked to it). True once it left. */
  onSend: (text: string, spokenLanguage?: SpokenLanguage) => boolean;
  /** Sends a text as it is: a next step tapped under a reply, or what was said in voice mode. Resolves to the reply. */
  onAsk: (text: string, options?: { study?: AssistantMode; onText?: (soFar: string) => void }) => Promise<string>;
  onStop: () => void;
  onRegenerate: (assistantId: string) => void;
  onClearHistory: () => void;
  onAskSelection: (text: string) => void;
  onTranslateSelection: (text: string) => void;
  /** Mode Tableau: true when the page started the lesson. */
  onStartTableau: (question: string) => boolean;
  onReplayTableau: (key: string) => void;
  /** The board is open: it holds the microphone. */
  isTableauOpen: boolean;
  /** The files staged with the next message (hooks/useCopilotAttachments.ts). */
  attachments: CopilotAttachments;
  /** The files a sent message carried this visit. */
  sentAttachment: (messageId: string) => CopilotMessageAttachment | undefined;
  mode: ChatMode;
  onModeChange: (mode: ChatMode) => void;
  /** Every course of the module: those the Copilot reads, checked and unchecked (computers), or the one this conversation is about (phones). */
  sources: { id: number; title: string }[];
  selectedSourceIds?: Set<number>;
  onToggleSource?: (id: number) => void;
  activeSourceId?: number | null;
  onSelectSource?: (id: number) => void;
  /** Files dropped here or picked in « Ajouter une source » become sources of the module. */
  onImportFiles: (files: File[]) => void;
  /** The course texts the citations are checked in. */
  citationSources: CitationSourceText[];
  onOpenCitationSource: (sourceId: number) => void;
  moduleId: number;
  courseTitle?: string;
  courseSlug?: string;
  /** The open course's length, for the « very long course » line. */
  sourceTextLength?: number;
  /** A reply or a trap went to the notes. */
  onNoteSaved: () => void;
  /** Computers only: the Studio beside the conversation. */
  splitScreen?: { active: boolean; onToggle: () => void };
  /** Phones: the student writes; how much of the pane's bottom the page's own bar covers; the student reads on or goes back, by hand. */
  onInputFocusChange?: (focused: boolean) => void;
  bottomInset?: number;
  onReadingScroll?: (direction: "up" | "down") => void;
}

/**
 * The module workspace's Copilot. Everything it shows and does is the
 * Dashboard Copilot's own (components/assistant/calm, CopilotAttachMenu,
 * CopilotSheet): the page, the replies, the bar, its menu, dictation and voice.
 * What only the Workspace has is added to it: the course the answers are read
 * in and their citations, the sources, the answer mode, the questions of the
 * conversation (≡), the text selection's tools and the highlights.
 *
 * Memoized: a page render that changes nothing here (a Studio progress tick, a
 * pane resized) skips it, and a keystroke never walks the conversation.
 */
export const ChatDocumentPanel = memo(
  forwardRef<ChatDocumentPanelHandle, ChatDocumentPanelProps>(function ChatDocumentPanel(
    {
      title,
      dateLabel,
      messages,
      busy,
      isHistoryLoading,
      earlier,
      onLoadEarlier,
      risingId,
      input,
      onInputChange,
      onSend,
      onAsk,
      onStop,
      onRegenerate,
      onClearHistory,
      onAskSelection,
      onTranslateSelection,
      onStartTableau,
      onReplayTableau,
      isTableauOpen,
      attachments,
      sentAttachment,
      mode,
      onModeChange,
      sources,
      selectedSourceIds,
      onToggleSource,
      activeSourceId,
      onSelectSource,
      onImportFiles,
      citationSources,
      onOpenCitationSource,
      moduleId,
      courseTitle,
      courseSlug,
      sourceTextLength,
      onNoteSaved,
      splitScreen,
      onInputFocusChange,
      bottomInset = 0,
      onReadingScroll,
    },
    ref
  ) {
    const { language } = useLanguage();
    const { profile } = useAuth();
    const { toast } = useToast();
    const copy = COPY[language];
    // The module page's own phone layout starts there too.
    const phone = useMediaQuery("(max-width: 767px)");
    useCalmSurface(phone ? "page" : "pane");
    const hasConversation = messages.length > 0;

    const columnRef = useRef<HTMLDivElement>(null);
    const headerRef = useRef<HTMLDivElement>(null);
    const dockRef = useRef<HTMLDivElement>(null);
    const fieldRef = useRef<CopilotComposerFieldHandle>(null);
    const scrollerRef = useRef<HTMLDivElement | null>(null);
    const importRef = useRef<HTMLInputElement>(null);
    useImperativeHandle(ref, () => ({ focusInput: () => fieldRef.current?.focus() }), []);

    // A phone shows one pane at a time: a conversation found again doesn't replay the arrival of its last question.
    const found = useRef(risingId);
    const rising = risingId === found.current ? null : risingId;
    // The page never moves by itself: a question goes to the top once, its answer is written under it.
    const anchored = useAnchoredThread(scrollerRef, {
      mounted: hasConversation,
      revision: `${messages.length}:${messages[messages.length - 1]?.id ?? ""}`,
      asked: rising,
    });
    useCopilotInsets({ column: columnRef, header: headerRef, dock: dockRef, lift: bottomInset, layout: `${phone} ${hasConversation} ${isHistoryLoading}`, refit: anchored.refit });
    // A course's own conversation opens from its end — or from its question while its answer is still being written.
    const { open: openThread, refit } = anchored;
    const answering = useRef(busy);
    answering.current = busy;
    useLayoutEffect(() => {
      openThread(answering.current);
      refit();
    }, [courseSlug, isHistoryLoading, openThread, refit]);

    // The conversation is read as a course is: its passages are highlighted, asked about, translated, noted.
    const { containerRef, container, tooltipRef, selection, clearSelection } = useTextSelection();
    const { Component: SelectionToolbar } = selectionToolbar.useLoaded(selection !== null);
    /** Where a medical error is reported from. */
    const place = courseTitle && `Copilot — ${courseTitle}`;
    useReadingSurface(container, { key: readingKey("chat", courseSlug ?? `module-${moduleId}`), scroll: false });
    const reading = useReadingScroll(onReadingScroll);
    const onScroller = useStableCallback((node: HTMLDivElement | null) => {
      reading.watch(node);
      containerRef(node);
    });
    const onScroll = useStableCallback(() => {
      anchored.onScroll();
      reading.onScroll();
    });

    // Left behind, nothing goes on being read aloud, and the microphone closes at once.
    useEffect(
      () => () => {
        stopSpeaking();
        closeMicNow();
      },
      []
    );

    /** Puts a text in the composer, the caret at its end: inside the tap, so a phone opens its keyboard. */
    const editMessage = useStableCallback((text: string) => {
      const next = text.slice(0, COPILOT_MESSAGE_MAX_CHARS);
      if (fieldRef.current) fieldRef.current.setValue(next, { focus: true });
      else onInputChange(next);
    });
    const renderQuestion = useCallback(
      (message: CalmThreadMessage, rise: boolean) => <Question message={message} sent={sentAttachment(message.id)} rise={rise} onEdit={editMessage} />,
      [sentAttachment, editMessage]
    );
    const threadLanguage = useThreadLanguage(messages, questionWords, language);

    // ---------- « + » ----------
    const [menuOpen, setMenuOpen] = useState(false);
    const [menuPage, setMenuPage] = useState<"root" | "mode" | "sources">("root");
    const board = useTableauEntry({
      language,
      closeMenu: () => setMenuOpen(false),
      onArm: () => {
        attachments.clear(); // a lesson takes text only
        if (!phone) requestAnimationFrame(() => fieldRef.current?.focus());
      },
    });
    const several = Boolean(onToggleSource);
    const isRead = (id: number) => (several ? selectedSourceIds?.has(id) === true : id === activeSourceId);
    const readCount = sources.filter((source) => isRead(source.id)).length;
    const activeMode = CHAT_MODE_OPTIONS.find((option) => option.id === mode) ?? CHAT_MODE_OPTIONS[0];
    const modeWords = language === "en" ? activeMode.en : activeMode;

    const rows: CopilotMenuRow[] = [
      {
        id: "import",
        icon: FileUp,
        label: copy.addSource,
        hint: copy.addSourceHint,
        onSelect: () => {
          setMenuOpen(false);
          importRef.current?.click();
        },
      },
      { id: "mode", icon: activeMode.icon, label: copy.mode, hint: modeWords.label, onSelect: () => setMenuPage("mode"), opensPage: true },
    ];
    if (sources.length > 0) {
      rows.push({
        id: "sources",
        icon: Layers,
        label: several ? copy.context : copy.course,
        hint: several ? copy.checked(readCount, sources.length) : (sources.find((source) => isRead(source.id))?.title ?? copy.noCourse),
        onSelect: () => setMenuPage("sources"),
        opensPage: true,
      });
    }

    const backToRoot = () => setMenuPage("root");
    const page =
      menuPage === "mode" ? (
        <CopilotMenuPage language={language} title={copy.mode} onBack={backToRoot}>
          <CopilotMenuRows
            groups={[
              CHAT_MODE_OPTIONS.map((option) => {
                const words = language === "en" ? option.en : option;
                return {
                  id: option.id,
                  icon: option.icon,
                  label: words.label,
                  hint: words.description,
                  active: option.id === mode,
                  onSelect: () => {
                    setMenuOpen(false);
                    board.disarm(); // an answer mode means a written answer
                    onModeChange(option.id);
                  },
                };
              }),
            ]}
          />
        </CopilotMenuPage>
      ) : menuPage === "sources" ? (
        <CopilotMenuPage language={language} title={several ? copy.context : copy.course} aside={several ? `${readCount}/${MAX_CHAT_SOURCE_COURSES}` : undefined} onBack={backToRoot}>
          <CopilotMenuChoices
            label={several ? copy.context : copy.course}
            choices={sources.map((source) => ({ id: source.id, label: source.title, checked: isRead(source.id) }))}
            several={several}
            onChoose={(id) => {
              if (several) return onToggleSource?.(id);
              setMenuOpen(false);
              onSelectSource?.(id);
            }}
          />
          {several && readCount > MAX_CHAT_SOURCE_COURSES && (
            <p className="calm-menu-note" data-warn="">
              <AlertTriangle />
              {copy.overCap}
            </p>
          )}
          {sourceTextLength !== undefined && sourceTextLength > CHAT_MAX_CONTEXT_CHARS && (
            <p className="calm-menu-note">
              <Info />
              {copy.longCourse}
            </p>
          )}
        </CopilotMenuPage>
      ) : null;

    const chips: CalmDockChip[] = [];
    if (board.chip) chips.push(board.chip);
    else if (mode !== "standard") {
      chips.push({ id: mode, icon: activeMode.icon, label: modeWords.label, onRemove: () => onModeChange("standard"), removeLabel: copy.backToStandard });
    }

    // ---------- Sending ----------
    const [voiceOpen, setVoiceOpen] = useState(false);
    const dictation = useComposerDictation({
      field: fieldRef,
      value: input,
      onValueChange: onInputChange,
      language,
      onSend: submit,
      shortcut: !voiceOpen && !isTableauOpen,
    });
    function submit() {
      // The field's own text: the page's copy can be a keystroke behind.
      const text = fieldRef.current?.value() ?? input;
      if (busy || attachments.preparing || (!text.trim() && !attachments.hasReady)) return;
      if (text.length > COPILOT_MESSAGE_MAX_CHARS) {
        toast({ variant: "error", title: tAssistant("messageTooLong", language), description: tAssistant("messageTooLongHint", language) });
        return;
      }
      haptic(10);
      if (board.armed ? !onStartTableau(text) : !onSend(text, dictation.takeSpokenLanguage(text) ?? undefined)) return;
      board.disarm(); // it applies to one message
      fieldRef.current?.clear();
    }
    const askNext = useStableCallback((text: string, study?: AssistantMode) => {
      haptic(10);
      void onAsk(text, { study });
    });

    // ---------- The replies ----------
    const keepTrap = useKeepTrap(onNoteSaved);
    const citations = useMemo(() => ({ sources: citationSources, onOpen: onOpenCitationSource }), [citationSources, onOpenCitationSource]);
    /** « Enregistrer dans mes notes » under a reply: the module's own note, under its course's name. */
    const saveReply = useStableCallback(async (html: string) => {
      await postNote({ title: `MedArt — ${courseTitle ?? title}`, content: html, ...(courseTitle ? { moduleId, courseTitle } : {}) });
      onNoteSaved();
    });

    // ---------- The conversation ----------
    const [questionsOpen, setQuestionsOpen] = useState(false);
    /** The page glides to a question picked in ≡. The oldest ones mount in idle time: it may take a few frames to be there. */
    function goToQuestion(id: string) {
      let tries = 0;
      const find = () => {
        const exchange = scrollerRef.current?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`)?.closest<HTMLElement>("[data-exchange]");
        if (exchange) anchored.goTo(exchange);
        else if (++tries < 90) requestAnimationFrame(find);
      };
      requestAnimationFrame(find);
    }
    const showEarlier = useStableCallback(() => void onLoadEarlier());
    async function exportConversation() {
      // The whole conversation, or no file: the page may hold its latest messages only.
      const thread = earlier === "none" ? messages : await onLoadEarlier(true);
      if (!thread) return;
      let plain: (content: string) => string;
      try {
        plain = (await loadReadableReply()).readableReply;
      } catch (error) {
        toast({ variant: "error", title: tAssistant("conversationExportFailed", language), description: shownError(error, "") });
        return;
      }
      const lines = [`# ${title} — Conversation MedArt`, "", `_${dateLabel}_`, ""];
      for (const message of thread) {
        // The reply being written: what it says so far (its message holds it once it has settled).
        const text = (message.role === "assistant" ? plain(stripReasoning(message.content || (getReplySnapshot(message.id)?.text ?? ""))) : chatBubbleText(message.content)).trim();
        if (text) lines.push(message.role === "user" ? `## ❓ ${text}` : text, "");
      }
      downloadMarkdown(`medart-${title.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 60) || "conversation"}.md`, lines.join("\n"));
    }

    // ---------- Sources dropped on the page ----------
    const [dragging, setDragging] = useState(false);
    function importFiles(list: FileList | null) {
      const files = Array.from(list ?? []);
      const accepted = files.filter((file) => ACCEPTED_FILE_TYPES.some((extension) => file.name.toLowerCase().endsWith(extension)));
      if (accepted.length < files.length) toast({ variant: "error", title: copy.badFormat, description: copy.badFormatHint });
      if (accepted.length > 0) onImportFiles(accepted);
    }
    /** Files only: a dragged text still lands in the composer. */
    const holdsFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

    // Phones: the bar glides with the page's own, after taking its first place without moving there (that bar is measured once mounted).
    const [writing, setWriting] = useState(false);
    const [settled, setSettled] = useState(false);
    useEffect(() => {
      const timer = window.setTimeout(() => setSettled(true), 600);
      return () => window.clearTimeout(timer);
    }, []);

    const words = COMPOSER_PLACEHOLDERS[threadLanguage];
    const placeholders = board.armed
      ? [tTableau("armedPlaceholder", language), COMPOSER_PLACEHOLDERS[language][1]]
      : mode === "standard" || threadLanguage === "ar"
        ? words
        : [modeWords.placeholder, words[1]];
    return (
      <div
        className="calm calm-canvas relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden"
        onDragOver={(event) => {
          if (!holdsFiles(event)) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(event) => {
          if (!holdsFiles(event)) return;
          event.preventDefault();
          setDragging(false);
          importFiles(event.dataTransfer.files);
        }}
      >
        <div ref={columnRef} className="relative flex min-h-0 w-full min-w-0 max-w-full flex-1 flex-col overflow-hidden">
          {/* The horizon behind the empty home; it leaves with the first message. */}
          <div className="calm-halo" data-off={hasConversation || isHistoryLoading ? "" : undefined} aria-hidden="true">
            <i />
          </div>

          {(hasConversation || splitScreen) && (
            <CalmHeader
              ref={headerRef}
              title={anchored.title}
              leading={
                hasConversation && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => {
                          haptic();
                          setQuestionsOpen(true);
                        }}
                        aria-label={copy.questions}
                        aria-expanded={questionsOpen}
                        className="calm-ib"
                      >
                        <Menu />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">{copy.questions}</TooltipContent>
                  </Tooltip>
                )
              }
              trailing={
                <DropdownMenuPrimitive.Root modal={false}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <DropdownMenuPrimitive.Trigger asChild>
                        <button type="button" aria-label={copy.options} className="calm-ib">
                          <MoreHorizontal />
                        </button>
                      </DropdownMenuPrimitive.Trigger>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">{copy.options}</TooltipContent>
                  </Tooltip>
                  <DropdownMenuPrimitive.Portal>
                    <DropdownMenuPrimitive.Content align="end" sideOffset={2} collisionPadding={12} className="calm-pop z-[9999] w-72 rounded-[20px] p-1.5 animate-in fade-in duration-100">
                      {splitScreen && (
                        <DropdownMenuPrimitive.Item className="calm-pop-row" onSelect={splitScreen.onToggle}>
                          <Columns2 />
                          {splitScreen.active ? copy.unsplit : copy.split}
                        </DropdownMenuPrimitive.Item>
                      )}
                      <DropdownMenuPrimitive.Item className="calm-pop-row" onSelect={exportConversation} disabled={!hasConversation}>
                        <Download />
                        {copy.save}
                      </DropdownMenuPrimitive.Item>
                      <DropdownMenuPrimitive.Item className="calm-pop-row" onSelect={onClearHistory} disabled={!hasConversation}>
                        <SquarePen />
                        {copy.fresh}
                      </DropdownMenuPrimitive.Item>
                    </DropdownMenuPrimitive.Content>
                  </DropdownMenuPrimitive.Portal>
                </DropdownMenuPrimitive.Root>
              }
            />
          )}

          {hasConversation ? (
            <LessonOnScreen.Provider value={place}>
              <CalmThread
                messages={messages}
                busy={busy}
                risingId={rising}
                questionText={questionWords}
                renderQuestion={renderQuestion}
                illustrated={isIllustrated}
                reading={citations}
                onAsk={askNext}
                onKeep={keepTrap}
                onRefresh={onRegenerate}
                onSave={saveReply}
                onReplayTableau={onReplayTableau}
                scrollerRef={scrollerRef}
                onScroller={onScroller}
                onScroll={onScroll}
                onGrownAbove={anchored.refit}
                earlier={earlier}
                onEarlier={showEarlier}
              />
            </LessonOnScreen.Provider>
          ) : isHistoryLoading ? (
            <div className="flex-1" aria-busy="true" />
          ) : (
            <>
              <CalmHome firstName={displayFirstName(profile?.fullName)} talking={input.trim().length > 0 || attachments.items.length > 0} />
              {earlier !== "none" && (
                <div className="calm-earlier-home" data-copilot-inset>
                  <EarlierMessagesButton earlier={earlier} onLoad={showEarlier} />
                </div>
              )}
            </>
          )}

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
              place={place}
              courseSlug={courseSlug}
              container={container}
            />
          )}

          <CalmDock
            language={language}
            phone={phone}
            dockRef={dockRef}
            fieldRef={fieldRef}
            // On a phone it stands on the page's own tab bar (bottomInset) or, while the student writes, on the keyboard.
            className={cn("pb-3 pt-3 md:pb-4", writing && "max-md:pb-2", settled && "transition-transform duration-300 ease-out motion-reduce:transition-none")}
            style={{ transform: `translateY(-${bottomInset}px)` }}
            value={input}
            onValueChange={onInputChange}
            onSubmit={submit}
            onFocusChange={(focused) => {
              setWriting(focused);
              onInputFocusChange?.(focused);
            }}
            placeholders={placeholders}
            rightToLeft={threadLanguage === "ar"}
            busy={busy}
            onStop={onStop}
            files={attachments}
            // A file means a written answer: the board lets go.
            onFilesPicked={board.disarm}
            dictation={dictation}
            onVoice={() => setVoiceOpen(true)}
            arrow={hasConversation && anchored.arrow}
            onToEnd={anchored.toEnd}
            chips={chips}
            menu={{
              open: menuOpen,
              onOpenChange: (open) => {
                if (open) {
                  setMenuPage("root");
                  board.ensureFresh();
                }
                setMenuOpen(open);
              },
              groups: [[board.row], rows],
              page: page && { id: menuPage, node: page },
            }}
            tour={{ bar: "ws-chat" }}
          />
          <input
            ref={importRef}
            type="file"
            multiple
            accept={ACCEPTED_FILE_TYPES.join(",")}
            className="hidden"
            tabIndex={-1}
            onChange={(event) => {
              importFiles(event.target.files);
              event.target.value = ""; // the same file chosen again still fires
            }}
          />
        </div>

        <ConversationQuestions
          open={questionsOpen && hasConversation}
          messages={messages}
          questionText={questionWords}
          onPick={goToQuestion}
          onNew={onClearHistory}
          onExport={exportConversation}
          onClose={() => setQuestionsOpen(false)}
        />
        <VoiceMode open={voiceOpen} onClose={() => setVoiceOpen(false)} onAsk={(text, onText) => onAsk(text, { onText })} />

        <div className="calm-drop" data-on={dragging ? "" : undefined} aria-hidden={!dragging}>
          <span className="calm-menu-plate" data-bright="">
            <FileUp />
          </span>
          <b>{copy.drop}</b>
          <small>{copy.dropHint}</small>
        </div>
      </div>
    );
  })
);
