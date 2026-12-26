"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import "@/app/copilot-calm.css";
import { ChevronLeft, Menu, PanelLeftClose, PanelLeftOpen, SquarePen } from "@/components/assistant/CopilotIcons";
import { ConversationSidebar } from "@/components/assistant/ConversationSidebar";
import type { CopilotComposerFieldHandle } from "@/components/assistant/CopilotComposerField";
import { CalmDock } from "@/components/assistant/calm/CalmDock";
import { CalmHeader } from "@/components/assistant/calm/CalmHeader";
import { CalmHome } from "@/components/assistant/calm/CalmHome";
import { CalmQuestion, type CalmQuestionFiles } from "@/components/assistant/calm/CalmQuestion";
import { CalmThread, type CalmThreadMessage } from "@/components/assistant/calm/CalmThread";
import { VoiceMode } from "@/components/assistant/calm/VoiceMode";
import { calmReply } from "@/components/assistant/calm/load-reply";
import { useThreadLanguage } from "@/components/assistant/calm/thread-questions";
import { useAnchoredThread } from "@/components/assistant/calm/useAnchoredThread";
import { useCalmSurface } from "@/components/assistant/calm/useCalmSurface";
import { useCopilotInsets } from "@/components/assistant/calm/useCopilotInsets";
import type { TableauSession } from "@/components/tableau/session";
import { useTableauEntry } from "@/components/tableau/useTableauEntry";
import { tableauFixtureFromUrl, useTableauLauncher } from "@/components/tableau/useTableauLauncher";
import { useToast } from "@/components/ui/Toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip";
import { patchStoredAssistantMessage, useAssistantConversations, type ChatMessage } from "@/hooks/useAssistantConversations";
import { useBornInBrowser } from "@/hooks/useBornInBrowser";
import { useComposerDictation } from "@/hooks/useComposerDictation";
import { useCopilotAttachments, type CopilotTakenAttachments } from "@/hooks/useCopilotAttachments";
import { useKeepTrap } from "@/hooks/useKeepTrap";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { settledMessage, useReplyWatch } from "@/hooks/useReplyWatch";
import { stopSpeaking } from "@/hooks/useSpeechSynthesis";
import { useStableCallback } from "@/hooks/useStableCallback";
import { useVisualViewportBox } from "@/hooks/useVisualViewportBox";
import { onAccountLeft } from "@/lib/account-memory";
import { buildNarrationMarkdown } from "@/lib/ai/tableau/narration";
import { DEFAULT_ASSISTANT_PREFS, type AssistantMode } from "@/lib/assistant-modes";
import { COPILOT_MESSAGE_MAX_CHARS } from "@/lib/chat-constants";
import { compactHistoryForUpload } from "@/lib/chat-history";
import { copilotAttachmentImages, type CopilotImage, type CopilotMessageAttachment } from "@/lib/copilot-attachments";
import { forgetReply, getReplySnapshot, replyCopy, resumeReply, settledReplyContent, startReply, stopReply, type ReplyHome } from "@/lib/copilot-reply-runner";
import { ASSISTANT_PREFILL_KEY } from "@/lib/dashboard/assistant-prefill";
import { displayFirstName } from "@/lib/display-name";
import { generateId } from "@/lib/generate-id";
import { haptic } from "@/lib/haptics";
import { onMediaQueryChange } from "@/lib/media-query";
import { useTourBlocker } from "@/lib/onboarding/onboarding-context";
import { getReplyMarks, type ReplyPrep } from "@/lib/reply-marks";
import { tAssistant } from "@/lib/translations/assistant";
import { COMPOSER_PLACEHOLDERS } from "@/lib/translations/copilot-calm";
import { tTableau } from "@/lib/translations/tableau";
import { cn } from "@/lib/utils";
import { closeMicNow } from "@/lib/voice/mic";
import type { SpokenLanguage } from "@/lib/voice/spoken-language";
import { useAuth } from "@/providers/AuthProvider";
import { useLanguage } from "@/providers/LanguageProvider";
import { useSidebarState } from "@/providers/SidebarProvider";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** From this width the history rail is a column of the page; below, a drawer over it. */
const HISTORY_COLUMN = "(min-width: 1024px)";

interface HistoryTurn {
  role: "user" | "assistant";
  content: string;
}

/** The student's own message, read back from what the conversation keeps of it (the envelopes below). */
const Question = memo(function Question({ message, rise, onEdit }: { message: CalmThreadMessage; rise: boolean; onEdit: (text: string) => void }) {
  const envelope = useMemo(() => decodeAttachmentEnvelope(message.content), [message.content]);
  const files = useMemo(() => filesOf(envelope), [envelope]);
  return <CalmQuestion message={message} text={envelope ? (envelope.caption ?? "") : message.content} files={files} rise={rise} onEdit={onEdit} />;
});

// --- Image/document attachment envelopes -----------------------------------
// ChatMessage (hooks/useAssistantConversations.ts, out of this mission's
// file perimeter) types `content` as a plain string — it's also what's
// persisted verbatim to localStorage. Rather than widening that shared type,
// an attachment is encoded as a small JSON envelope INSIDE that same string
// field: opaque to the hook (still just a string to persist), decoded only
// here in the page that wrote it. A `kind` discriminant + JSON.parse guarded
// by a leading "{" check keeps this both cheap on the hot path (ordinary text
// messages never even reach JSON.parse) and safe against pre-existing plain
// text conversations already sitting in a student's localStorage.
const IMAGE_ENVELOPE_KIND = "medart-image-attachment";
const DOCUMENT_ENVELOPE_KIND = "medart-document-attachment";
const AUDIO_ENVELOPE_KIND = "medart-audio-attachment";
/** Since 2026-12-15: up to five images, with or without a PDF — or one audio clip — in one message. */
const FILES_ENVELOPE_KIND = "medart-files-attachment";

interface ImageAttachmentEnvelope {
  kind: typeof IMAGE_ENVELOPE_KIND;
  dataUrl: string;
  fileName?: string;
  caption: string;
}

interface DocumentAttachmentEnvelope {
  kind: typeof DOCUMENT_ENVELOPE_KIND;
  fileName: string;
  caption: string;
  extractedText: string;
  /** Where the PDF sits in the student's own storage folder: the route lets Gemini read the file itself. */
  path?: string;
}

/** A voice note or audio clip: only its name is kept in the saved thread (a few MB of audio would not fit there); the sound itself stays in memory (audioClips). */
interface AudioAttachmentEnvelope {
  kind: typeof AUDIO_ENVELOPE_KIND;
  fileName: string;
  caption: string;
}

/**
 * A message's files (the composer's tray, hooks/useCopilotAttachments.ts):
 * the images as their small copies only (~480 px — the full ones stay in this
 * tab's memory for « Régénérer », imageSets below), the PDF's extracted text
 * and storage path, an audio clip's name.
 */
interface FilesAttachmentEnvelope {
  kind: typeof FILES_ENVELOPE_KIND;
  caption: string;
  images?: { thumb: string; fileName?: string }[];
  document?: { fileName: string; extractedText: string; path?: string };
  audio?: { fileName: string };
}

type AttachmentEnvelope = ImageAttachmentEnvelope | DocumentAttachmentEnvelope | AudioAttachmentEnvelope | FilesAttachmentEnvelope;

function encodeFilesMessage(taken: CopilotTakenAttachments, caption: string): string {
  const envelope: FilesAttachmentEnvelope = {
    kind: FILES_ENVELOPE_KIND,
    caption,
    ...(taken.thumbs.length > 0 ? { images: taken.thumbs.map((thumb, index) => ({ thumb, fileName: taken.images[index]?.fileName })) } : {}),
    ...(taken.pdf ? { document: { fileName: taken.pdf.fileName, extractedText: taken.pdf.text, ...(taken.pdf.path ? { path: taken.pdf.path } : {}) } } : {}),
    ...(taken.audio ? { audio: { fileName: taken.audio.fileName } } : {}),
  };
  return JSON.stringify(envelope);
}

/** What a message with files asks when the student typed nothing. */
function defaultFilesPrompt(taken: { images: number; pdf?: string; audio?: boolean }): string {
  if (taken.audio) return DEFAULT_AUDIO_PROMPT;
  if (taken.images > 1) return "Analyse ces images et explique-moi ce qu'elles montrent.";
  if (taken.images === 1) return DEFAULT_IMAGE_PROMPT;
  return `Voici le contenu du document "${taken.pdf ?? "document.pdf"}" que je viens d'importer — aide-moi à le comprendre.`;
}

/** The full-size images of the latest messages, by message id — this tab's memory only (the saved thread keeps the small copies). */
const imageSets = new Map<string, CopilotImage[]>();
const IMAGE_SETS_KEPT = 3;
function rememberImages(messageId: string, images: CopilotImage[]) {
  imageSets.set(messageId, images);
  const excess = imageSets.size - IMAGE_SETS_KEPT;
  if (excess > 0) Array.from(imageSets.keys()).slice(0, excess).forEach((key) => imageSets.delete(key));
}

/** What its bubble shows of a message's files: the photos, then the PDF or the audio clip. */
function filesOf(envelope: AttachmentEnvelope | null): CalmQuestionFiles | null {
  if (!envelope) return null;
  if (envelope.kind === IMAGE_ENVELOPE_KIND) return { images: [{ src: envelope.dataUrl, fileName: envelope.fileName }] };
  if (envelope.kind === DOCUMENT_ENVELOPE_KIND) return { images: [], file: { kind: "pdf", name: envelope.fileName } };
  if (envelope.kind === AUDIO_ENVELOPE_KIND) return { images: [], file: { kind: "audio", name: envelope.fileName } };
  return {
    images: (envelope.images ?? []).map((image) => ({ src: image.thumb, fileName: image.fileName })),
    ...(envelope.document ? { file: { kind: "pdf", name: envelope.document.fileName } } : envelope.audio ? { file: { kind: "audio", name: envelope.audio.fileName } } : {}),
  };
}

/**
 * The sound of the latest audio messages, by message id — in this tab's
 * memory only, never in the saved thread: « Régénérer » sends it again. Only
 * the last few are kept (each is up to a few MB).
 */
const audioClips = new Map<string, { dataUrl: string; fileName: string }>();

// What was attached goes with the account.
onAccountLeft(() => {
  imageSets.clear();
  audioClips.clear();
});
const AUDIO_CLIPS_KEPT = 3;
function rememberAudioClip(messageId: string, clip: { dataUrl: string; fileName: string }) {
  audioClips.set(messageId, clip);
  const excess = audioClips.size - AUDIO_CLIPS_KEPT;
  if (excess > 0) Array.from(audioClips.keys()).slice(0, excess).forEach((key) => audioClips.delete(key));
}

function decodeAttachmentEnvelope(content: string): AttachmentEnvelope | null {
  if (!content.startsWith("{")) return null; // fast bail — the overwhelming majority of messages are plain text
  try {
    const parsed = JSON.parse(content);
    if (parsed?.kind === IMAGE_ENVELOPE_KIND && typeof parsed.dataUrl === "string") return parsed as ImageAttachmentEnvelope;
    if (parsed?.kind === DOCUMENT_ENVELOPE_KIND && typeof parsed.extractedText === "string") return parsed as DocumentAttachmentEnvelope;
    if (parsed?.kind === AUDIO_ENVELOPE_KIND && typeof parsed.fileName === "string") return parsed as AudioAttachmentEnvelope;
    if (parsed?.kind === FILES_ENVELOPE_KIND && typeof parsed.caption === "string") return parsed as FilesAttachmentEnvelope;
  } catch {
    // Not JSON at all — an ordinary text message that happens to start with "{".
  }
  return null;
}

const DEFAULT_IMAGE_PROMPT = "Analyse cette image et explique-moi ce qu'elle montre.";
const DEFAULT_AUDIO_PROMPT = "Écoute cet audio et réponds-moi : s'il contient une question, réponds-y ; si c'est un extrait de cours, restitue-le de façon structurée.";

/** What actually gets POSTed to /api/assistant for a given message's content — decodes an attachment envelope back into the {message, image?, document?} shape the route expects, or passes plain text straight through. Shared by the normal send path and "Régénérer" (which must reconstruct the ORIGINAL request for whichever user turn it's retrying, not resend a raw JSON envelope as if it were text). */
function buildOutgoingPayload(
  content: string,
  messageId?: string
): {
  message: string;
  image?: { dataUrl: string; fileName?: string };
  images?: CopilotImage[];
  document?: { fileName: string; text: string; path?: string };
  audio?: { dataUrl: string; fileName: string };
  /** An audio message whose sound is no longer in this tab's memory (the page was reloaded). */
  audioLost?: boolean;
} {
  const envelope = decodeAttachmentEnvelope(content);
  if (!envelope) return { message: content };
  if (envelope.kind === FILES_ENVELOPE_KIND) {
    const images = envelope.images ?? [];
    const prompt = envelope.caption || defaultFilesPrompt({ images: images.length, pdf: envelope.document?.fileName, audio: Boolean(envelope.audio) });
    if (envelope.audio) {
      const clip = messageId ? audioClips.get(messageId) : undefined;
      return clip ? { message: prompt, audio: clip } : { message: prompt, audioLost: true };
    }
    // The full images while this tab still holds them, else their small copies (the page was reloaded).
    const full = messageId ? imageSets.get(messageId) : undefined;
    const sent = full ?? images.map((image): CopilotImage => ({ dataUrl: image.thumb, fileName: image.fileName }));
    return {
      message: prompt,
      ...(sent.length > 0 ? { images: sent } : {}),
      ...(envelope.document
        ? { document: { fileName: envelope.document.fileName, text: envelope.document.extractedText, ...(envelope.document.path ? { path: envelope.document.path } : {}) } }
        : {}),
    };
  }
  if (envelope.kind === IMAGE_ENVELOPE_KIND) {
    return { message: envelope.caption || DEFAULT_IMAGE_PROMPT, image: { dataUrl: envelope.dataUrl, fileName: envelope.fileName } };
  }
  if (envelope.kind === AUDIO_ENVELOPE_KIND) {
    const clip = messageId ? audioClips.get(messageId) : undefined;
    return clip ? { message: envelope.caption || DEFAULT_AUDIO_PROMPT, audio: clip } : { message: envelope.caption || DEFAULT_AUDIO_PROMPT, audioLost: true };
  }
  return {
    message: envelope.caption || `Voici le contenu du document "${envelope.fileName}" que je viens d'importer — aide-moi à le comprendre.`,
    document: { fileName: envelope.fileName, text: envelope.extractedText, ...(envelope.path ? { path: envelope.path } : {}) },
  };
}

/** Textual stand-in for an attachment message when it appears in `history` (prior turns), instead of re-sending its full payload (an old photo's base64, an old PDF's full extracted text) on every subsequent call — standard chat-app practice: only the CURRENT turn needs the real attachment, older ones just need to stay legible to the model as conversational context. */
function summarizeForHistory(content: string): string {
  const envelope = decodeAttachmentEnvelope(content);
  if (!envelope) return content;
  if (envelope.kind === FILES_ENVELOPE_KIND) {
    const parts: string[] = [];
    const count = envelope.images?.length ?? 0;
    if (count > 0) parts.push(count === 1 ? "[Image envoyée]" : `[${count} images envoyées]`);
    if (envelope.document) parts.push(`[Document importé : ${envelope.document.fileName}]`);
    if (envelope.audio) parts.push(`[Audio envoyé : ${envelope.audio.fileName}]`);
    return `${parts.join(" ")}${envelope.caption ? ` ${envelope.caption}` : ""}`;
  }
  if (envelope.kind === IMAGE_ENVELOPE_KIND) {
    return `[Image envoyée${envelope.fileName ? ` : ${envelope.fileName}` : ""}]${envelope.caption ? ` ${envelope.caption}` : ""}`;
  }
  if (envelope.kind === AUDIO_ENVELOPE_KIND) {
    return `[Audio envoyé : ${envelope.fileName}]${envelope.caption ? ` ${envelope.caption}` : ""}`;
  }
  return `[Document importé : ${envelope.fileName}]${envelope.caption ? ` ${envelope.caption}` : ""}`;
}

/**
 * summarizeForHistory, once per message: an attachment message is a JSON
 * envelope — an old photo's base64 or a whole PDF's extracted text — that the
 * thread and the page would otherwise parse again and again. A message object
 * never changes in place (an edit makes a new one), so the summary is keyed by
 * the object itself.
 */
const questionTextCache = new WeakMap<CalmThreadMessage, string>();
function questionTextFor(message: CalmThreadMessage): string {
  let text = questionTextCache.get(message);
  if (text === undefined) {
    text = summarizeForHistory(message.content);
    questionTextCache.set(message, text);
  }
  return text;
}

/** The file sent along with one message (at most one of them: the route refuses an image and an audio together). */
type OutgoingAttachments = CopilotMessageAttachment;

/** The whole thread as the route's `history`: attachments as their short stand-ins, failed replies left out, bounded for the upload (lib/chat-history.ts). */
function toHistoryTurns(msgs: ChatMessage[]): HistoryTurn[] {
  return compactHistoryForUpload(msgs.map((m) => ({ role: m.role, content: summarizeForHistory(m.content) })));
}

// The one-image, one-document and one-audio envelopes above stay readable:
// conversations saved before the multi-file tray (2026-12-15) still hold
// them, and « Régénérer » rebuilds their request (buildOutgoingPayload). The
// image envelope in particular is kept for messages a student sent
// before this switch, still sitting in their
// saved conversation history.

export default function AssistantPage() {
  // The answers' page, its own chunk: fetched now, alongside the conversations, ready before the first answer.
  useEffect(() => {
    calmReply.preload().catch(() => undefined);
  }, []);
  const { isDesktopSidebarOpen, toggleDesktopSidebar } = useSidebarState();
  const { language } = useLanguage();
  const auth = useAuth() ?? {};
  const { conversations, activeId, hydrated, saveMessages, startNewConversation, selectConversation, deleteConversation, restoreConversation } =
    useAssistantConversations(auth.user?.id ?? null);
  // The open conversation is in the first render when its history is (a tab
  // change). One still waiting for its reply opens on its question: that is
  // openThread's work, right below, before the first paint.
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const thread = conversations.find((c) => c.id === activeId)?.messages ?? [];
    return thread[thread.length - 1]?.pending ? [] : thread;
  });
  const [input, setInput] = useState("");
  // The reply this thread is waiting for: lib/copilot-reply-runner.ts runs it, the page only watches it.
  const { writing: isTyping, current: activeReplyIdRef, watch: watchReply, leave: stopWatching } = useReplyWatch(setMessages);
  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { toast } = useToast();
  // The files staged in the composer (up to five photos, a PDF, or an audio
  // clip — hooks/useCopilotAttachments.ts, shared with the Workspace): sending
  // waits while one is still being prepared.
  const attachments = useCopilotAttachments((title, description) => toast({ variant: "error", title, description }));
  // Starts closed in the server-rendered markup — below lg the history rail is
  // a mobile drawer that must never cover the chat on first paint. The effect
  // below flips it open on desktop right after mount, once `window.matchMedia`
  // is actually available; a page reached by a tab change asks it at once.
  const bornInBrowser = useBornInBrowser();
  const [isHistoryOpen, setIsHistoryOpen] = useState(() => bornInBrowser && window.matchMedia(HISTORY_COLUMN).matches);
  // False until the breakpoint is read: meanwhile the rail holds its desktop
  // column open in CSS alone (lg+), so the server-rendered page already has
  // the column's final width and nothing shifts on load.
  const [historyKnown, setHistoryKnown] = useState(bornInBrowser);
  // Phones: the whole assistant is a `fixed` surface pinned to the VISIBLE
  // viewport (top/height from window.visualViewport, see the root element
  // below), so the composer sits directly on the soft keyboard with no
  // padding arithmetic. iOS Safari doesn't shrink the layout viewport for the
  // keyboard (and scrolls it to reveal the focused field), which is exactly
  // what the old "add the keyboard height as bottom padding" approach got
  // wrong; Android Chrome resizes the layout itself, where this is a no-op.
  const isPhoneLayout = useMediaQuery("(max-width: 1023px)");
  const viewportBox = useVisualViewportBox(isPhoneLayout);
  const keyboardOpen = viewportBox?.keyboardOpen === true;
  // The measured box is applied ONLY when it differs from the plain
  // full-screen layout: keyboard open, or iOS having scrolled the visual
  // viewport. Otherwise the CSS (`inset-0`) alone sizes the surface.
  const dockedBox = viewportBox && (viewportBox.keyboardOpen || viewportBox.top > 0) ? viewportBox : null;

  // The composer (CopilotComposerField) holds the text being typed; `input` is
  // the page's copy, updated as a transition — it can be a frame behind.
  const composerRef = useRef<CopilotComposerFieldHandle>(null);
  /** The composer's text right now. */
  const composerText = () => composerRef.current?.value() ?? input;
  /** Puts text in the composer from the page (an edit, a dictation): through the field while it is on screen. */
  const fillComposer = useCallback((text: string, focus = false) => {
    const field = composerRef.current;
    if (field) field.setValue(text, { focus });
    else setInput(text);
  }, []);
  /** Empties the composer (a message just sent, a new conversation). */
  const clearComposer = useCallback(() => {
    composerRef.current?.clear();
    setInput("");
  }, []);

  // Question typed in the dashboard's Ctrl+K Spotlight ("Ask the
  // assistant…"), handed over in sessionStorage. Only PRE-FILLS the composer
  // (the student still presses Send) and is consumed once.
  useEffect(() => {
    let prefill: string | null = null;
    try {
      prefill = sessionStorage.getItem(ASSISTANT_PREFILL_KEY);
      sessionStorage.removeItem(ASSISTANT_PREFILL_KEY);
    } catch {
      return;
    }
    if (prefill?.trim()) {
      setInput(prefill.slice(0, COPILOT_MESSAGE_MAX_CHARS));
      requestAnimationFrame(() => composerRef.current?.focus());
    }
  }, []);

  // « Modifier » in a sent message's menu: the text back in the composer, the
  // caret at its end. The focus is taken right away, inside the tap, so a
  // phone opens its keyboard (iOS ignores a focus that comes later).
  const editMessage = useCallback((text: string) => fillComposer(text.slice(0, COPILOT_MESSAGE_MAX_CHARS), true), [fillComposer]);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  // The header (phones and tablets) and the bar float over the thread, which keeps clear of them (useCopilotInsets).
  const chatColumnRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  /** The question just sent: it rises in, at the top of the screen. */
  const sentIdRef = useRef<string | null>(null);

  const messagesRef = useRef<ChatMessage[]>([]);
  const isTypingRef = useRef(false);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => { isTypingRef.current = isTyping; }, [isTyping]);

  /**
   * A Mode Tableau lesson in the thread: its narration (and the questions
   * asked on the board) as one plain-text reply right after its question, so
   * later chats simply read it as text. Called when the lesson's stream
   * settles and again when the board closes; nothing with zero beats.
   */
  const recordTableauLesson = useCallback((session: TableauSession, context: { userMessageId: string; replyId: string }) => {
    const meta = session.meta;
    if (!meta || session.beats.length === 0) return;
    const content = buildNarrationMarkdown({ title: meta.title, outline: meta.outline, beats: session.beats }, session.qa, session.language);
    const reply: ChatMessage = { id: context.replyId, role: "assistant", content, tableau: { title: meta.title, replayKey: session.key } };
    setMessages((prev) => {
      const userIndex = prev.findIndex((m) => m.id === context.userMessageId);
      if (userIndex < 0) return prev; // the thread was left meanwhile
      const replyIndex = prev.findIndex((m) => m.id === context.replyId);
      if (replyIndex >= 0) {
        const current = prev[replyIndex];
        return current.content === content && current.tableau?.replayKey === session.key ? prev : prev.map((m, i) => (i === replyIndex ? reply : m));
      }
      return [...prev.slice(0, userIndex + 1), reply, ...prev.slice(userIndex + 1)];
    });
  }, []);
  const tableau = useTableauLauncher<{ userMessageId: string; replyId: string }>({ onRecord: recordTableauLesson });
  // Its line in the « + » menu, armed for the NEXT message only: that message
  // opens a live board lesson instead of a chat reply, and the lesson's
  // narration joins the thread.
  const board = useTableauEntry({
    language,
    closeMenu: () => setMenuOpen(false),
    onArm: () => {
      attachments.clear(); // typed or dictated text only
      if (!isPhoneLayout) requestAnimationFrame(() => composerRef.current?.focus());
    },
  });
  const dictation = useComposerDictation({
    field: composerRef,
    value: input,
    onValueChange: setInput,
    language,
    onSend: handleSubmit,
    // The board and voice mode hold the microphone while they are open.
    shortcut: !voiceModeOpen && !tableau.isOpen,
  });
  // The page is left: the microphone is closed at once, not after its few idle minutes.
  useEffect(() => () => closeMicNow(), []);

  const isEmpty = messages.length === 0;
  useCalmSurface("page");
  // No guided tour opens over a loading history, a reply, a dictation, voice mode, an attachment or the phone keyboard.
  useTourBlocker(!hydrated || isTyping || dictation.recording || dictation.transcribing || voiceModeOpen || attachments.preparing || keyboardOpen || tableau.isOpen);

  // Never leave a reply being read aloud behind a page the student has left.
  // A reply still being generated is NOT stopped: it keeps running
  // (lib/copilot-reply-runner.ts), settles into its saved conversation and is
  // announced — the page only stops watching it (useReplyWatch).
  useEffect(() => () => stopSpeaking(), []);

  // Drawer-vs-column breakpoint for the history rail. On a server-rendered
  // page, matchMedia is read only here (client-only, post-mount) rather than
  // during render, so that markup and the first client render agree (both
  // "closed") and React never complains about a hydration mismatch. Also
  // keeps listening for the min-width match to flip — e.g. rotating a
  // tablet across the 1024px line — not just the one-time value at mount.
  useEffect(() => {
    setHistoryKnown(true);
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia(HISTORY_COLUMN);
    setIsHistoryOpen(mql.matches);
    return onMediaQueryChange(mql, () => setIsHistoryOpen(mql.matches));
  }, []);

  // The page never moves by itself (components/assistant/calm/useAnchoredThread.ts):
  // a question goes to the top once, its answer is written under it, and the
  // student's first scroll takes over.
  const anchored = useAnchoredThread(scrollContainerRef, {
    mounted: !isEmpty,
    revision: `${messages.length}:${messages[messages.length - 1]?.id ?? ""}`,
    asked: sentIdRef.current,
  });

  // Measured again when the welcome gives way to the thread, and when the surface moves to <body> (phones, below).
  useCopilotInsets({ column: chatColumnRef, header: headerRef, dock: dockRef, layout: `${isPhoneLayout} ${isEmpty}`, refit: anchored.refit });

  // Before the paint: the greeting never shows for a moment first.
  useIsomorphicLayoutEffect(() => {
    if (!hydrated || !activeId) return;
    const active = conversations.find((c) => c.id === activeId);
    if (active && active.messages !== messages) openThread(active.messages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  // While a reply streams, the thread is saved once as it starts (the question
  // and the pending reply), not on every chunk: a student who leaves
  // mid-answer finds both again, and the reply settles into them.
  const savedThreadRef = useRef("");
  useEffect(() => {
    const thread = messages.map((m) => m.id).join(",");
    if (isTyping && thread === savedThreadRef.current) return;
    savedThreadRef.current = thread;
    saveMessages(messages);
  }, [messages, isTyping, saveMessages]);

  /** Shows a saved conversation: from its end, or from its question if its answer is still being written. */
  function openThread(thread: ChatMessage[]) {
    sentIdRef.current = null;
    anchored.open(thread[thread.length - 1]?.pending === true);
    setMessages(thread);
    resumePendingReply(thread);
  }

  /** Leaving the current thread on purpose: stop whatever is still being read aloud or generated for it — what already arrived stays with that thread. */
  function settleCurrentThread() {
    stopSpeaking();
    const replyId = activeReplyIdRef.current;
    if (replyId) {
      const snapshot = getReplySnapshot(replyId);
      const marks = getReplyMarks(replyId);
      forgetReply(replyId);
      stopReply(replyId);
      stopWatching();
      const content = snapshot ? settledReplyContent(snapshot.status === "streaming" ? { ...snapshot, status: "stopped" } : snapshot) : null;
      const thread = messagesRef.current;
      saveMessages(content === null ? thread.filter((m) => m.id !== replyId) : thread.map((m) => (m.id === replyId ? settledMessage(m, content, marks) : m)));
    }
    board.disarm();
  }

  function handleNewConversation() {
    settleCurrentThread();
    setMessages([]);
    clearComposer();
    anchored.open();
    startNewConversation();
  }

  function handleSelectConversation(id: string) {
    const found = selectConversation(id);
    if (found) {
      settleCurrentThread();
      openThread(found.messages);
    }
  }

  /** One click deletes; the toast's "Annuler" brings the conversation back (and reopens it if it was open). */
  function handleDeleteConversation(id: string) {
    const snapshot = conversations.find((conversation) => conversation.id === id) ?? null;
    const wasActive = id === activeId;
    deleteConversation(id);
    if (wasActive) setMessages([]);
    if (!snapshot) return;
    toast({
      variant: "info",
      title: tAssistant("conversationDeleted", language),
      description: snapshot.title,
      action: {
        label: tAssistant("undoDelete", language),
        onClick: () => {
          restoreConversation(snapshot, wasActive);
          if (wasActive) openThread(snapshot.messages);
        },
      },
    });
  }

  // Stable props for the memoized history rail (components/assistant/ConversationSidebar.tsx).
  const closeHistory = useCallback(() => setIsHistoryOpen(false), []);
  const openHistory = useCallback(() => setIsHistoryOpen(true), []);
  const onSelectConversation = useStableCallback(handleSelectConversation);
  const onNewConversation = useStableCallback(handleNewConversation);
  const onDeleteConversation = useStableCallback(handleDeleteConversation);

  const userId = auth.user?.id ?? null;
  /** The conversations are this browser's (and its sync store's): a reply that ends with no page watching it is written into its own. */
  const home = useMemo(
    (): ReplyHome => ({
      url: "/api/dashboard-assistant",
      path: "/dashboard/assistant",
      keep: (id, content) => {
        if (userId) patchStoredAssistantMessage(userId, id, content);
      },
    }),
    [userId]
  );

  const streamAssistantReply = useCallback(
    async (
      userText: string,
      historyForRequest: HistoryTurn[],
      {
        attachments,
        bypassCache,
        mode,
        spokenLanguage,
        onText,
      }: {
        attachments?: CopilotMessageAttachment;
        bypassCache?: boolean;
        mode?: AssistantMode;
        spokenLanguage?: SpokenLanguage | null;
        onText?: (soFar: string) => void;
      } = {}
    ): Promise<string> => {
      const assistantId = generateId();
      // Pending until it settles — saved with the thread right away (see the save effect above).
      const photos = attachments ? copilotAttachmentImages(attachments).length : 0;
      const file = attachments?.document ? attachments.document.fileName : attachments?.audio ? "audio" : undefined;
      const prep: ReplyPrep = { history: historyForRequest.length, ...(photos > 0 ? { photos } : {}), ...(file ? { file } : {}) };
      setMessages((prev) => [...prev, { id: assistantId, role: "assistant", content: "", pending: true, prep }]);

      // Dashboard Assistant — free-tier only (see app/api/dashboard-assistant/
      // route.ts), never app/api/assistant/route.ts (paid, Sonnet/Haiku).
      // That route rejects `image` explicitly (the free model chain is
      // verified text-only, no vision) rather than silently ignoring it —
      // sendImageMessage below still exists in the UI, but a sent image now
      // surfaces that route's honest 400 the same "⚠️ …" way as any other
      // failure. The reply runs in lib/copilot-reply-runner.ts: it keeps
      // going if the student leaves, and the page only watches it.
      startReply(
        assistantId,
        home,
        {
          message: userText,
          history: historyForRequest,
          language,
          // The default answer style (no longer adjustable in the chip bar) +
          // the armed quick action; the server validates each against a
          // whitelist (lib/assistant-modes.ts).
          style: DEFAULT_ASSISTANT_PREFS.style,
          stepByStep: DEFAULT_ASSISTANT_PREFS.stepByStep,
          ...(mode ? { mode } : {}),
          ...(attachments?.image ? { image: attachments.image } : {}),
          ...(attachments?.images?.length ? { images: attachments.images } : {}),
          ...(attachments?.document ? { document: attachments.document } : {}),
          ...(attachments?.audio ? { audio: attachments.audio } : {}),
          ...(bypassCache ? { bypassCache: true } : {}),
          ...(spokenLanguage ? { spokenLanguage } : {}),
        },
        replyCopy(language)
      );
      return watchReply(assistantId, onText);
    },
    [language, home, watchReply]
  );

  function stopGeneration() {
    if (activeReplyIdRef.current) stopReply(activeReplyIdRef.current);
  }

  /** A thread saved with its last reply still pending (the page was left mid-answer): pick it up — still arriving in this tab, or finished on the server. */
  function resumePendingReply(thread: ChatMessage[]) {
    const last = thread[thread.length - 1];
    if (!last || last.role !== "assistant" || !last.pending || activeReplyIdRef.current === last.id) return;
    resumeReply(last.id, home, replyCopy(language), last.content);
    void watchReply(last.id);
  }

  /** `direct`: a next step tapped under a reply — what is being written, attached or armed in the composer stays there. Resolves to the reply. */
  async function sendMessage(rawText: string, direct?: { mode?: AssistantMode }, onText?: (soFar: string) => void): Promise<string> {
    const text = rawText.trim();
    if (isTyping || (!direct && attachments.preparing)) return "";
    // The staged files leave with this message (the tray empties).
    const taken = !direct && attachments.hasReady ? attachments.take() : null;
    if (!taken && !text) return "";

    haptic(10);
    // Dictated, and still the dictation: the reply is locked to the language it was spoken in.
    const spokenLanguage = direct ? null : dictation.takeSpokenLanguage(text);
    const userMessage: ChatMessage = {
      id: generateId(),
      role: "user",
      content: taken ? encodeFilesMessage(taken, text) : text,
      ...(direct?.mode ? { mode: direct.mode } : {}),
    };
    if (taken?.audio) rememberAudioClip(userMessage.id, taken.audio);
    if (taken && taken.images.length > 0) rememberImages(userMessage.id, taken.images);
    const historyForRequest = toHistoryTurns(messages);

    sentIdRef.current = userMessage.id; // it goes to the top of the screen, once
    setMessages((prev) => [...prev, userMessage]);
    if (!direct) clearComposer();

    const outgoing = text || (taken ? defaultFilesPrompt({ images: taken.images.length, pdf: taken.pdf?.fileName, audio: Boolean(taken.audio) }) : "");
    return streamAssistantReply(outgoing, historyForRequest, { attachments: taken?.attachment, mode: direct?.mode, spokenLanguage, onText });
  }

  const regenerateResponse = useCallback(async (assistantMessageId: string) => {
    if (isTypingRef.current) return;
    const current = messagesRef.current;
    const index = current.findIndex((m) => m.id === assistantMessageId);
    if (index <= 0) return;
    const precedingUser = current[index - 1];
    if (precedingUser.role !== "user") return;

    const historyForRequest = toHistoryTurns(current.slice(0, index - 1));
    const payload = buildOutgoingPayload(precedingUser.content, precedingUser.id);
    if (payload.audioLost) {
      // Its sound was never saved with the thread (the page was reloaded since): ask for it again rather than answer without it.
      setMessages((prev) => [...prev, { id: generateId(), role: "assistant", content: "⚠️ Cet audio n'est plus disponible après le rechargement de la page : renvoie-le pour obtenir une nouvelle réponse." }]);
      return;
    }
    setMessages((prev) => prev.slice(0, index));
    await streamAssistantReply(payload.message, historyForRequest, {
      attachments: { image: payload.image, images: payload.images, document: payload.document, audio: payload.audio },
      bypassCache: true,
      mode: precedingUser.mode,
    });
    // streamAssistantReply is a plain function redefined every render (it
    // closes over `language`, which can change) — listing it here isn't
    // just satisfying the linter: omitting it was a real stale-closure bug,
    // since this callback's own empty deps meant it would keep calling
    // whichever streamAssistantReply existed at mount, forever using the
    // language active on the FIRST render even after the student switched.
  }, [streamAssistantReply]);

  /** A deleted reply can be put back where it was, as a deleted conversation can: one tap must not lose it. */
  const deleteMessage = useStableCallback((id: string) => {
    const index = messages.findIndex((m) => m.id === id);
    if (index < 0) return;
    const [removed, before] = [messages[index], messages[index - 1]?.id];
    setMessages((prev) => prev.filter((m) => m.id !== id));
    toast({
      variant: "info",
      title: tAssistant("replyDeleted", language),
      action: {
        label: tAssistant("undoDelete", language),
        onClick: () =>
          setMessages((prev) => {
            const at = before === undefined ? 0 : prev.findIndex((m) => m.id === before) + 1;
            // Its question left the screen meanwhile (another conversation, a new one): nothing to put it back under.
            if (prev.some((m) => m.id === id) || (before !== undefined && at === 0)) return prev;
            return [...prev.slice(0, at), removed, ...prev.slice(at)];
          }),
      },
    });
  });

  // One identity for the page's life (it still runs the latest regenerateResponse,
  // which changes on every render): the memoized bubbles hold.
  const regenerate = useStableCallback(regenerateResponse);
  const askNext = useStableCallback((text: string, askMode?: AssistantMode) => void sendMessage(text, { mode: askMode }));

  const keepTrap = useKeepTrap();
  const renderQuestion = useCallback((message: CalmThreadMessage, rise: boolean) => <Question message={message} rise={rise} onEdit={editMessage} />, [editMessage]);

  /**
   * Send while Mode Tableau is armed: the question joins the thread and the
   * board opens; the lesson request starts inside this tap (no chat reply is
   * requested). The board disarms the composer: it applies to one message.
   */
  function sendTableauLesson(rawText: string) {
    const text = rawText.trim();
    if (!text || isTyping || attachments.preparing || tableau.isOpen) return;
    haptic(10);
    const userMessage: ChatMessage = { id: generateId(), role: "user", content: text, tableau: {} };
    const history = toHistoryTurns(messages);
    sentIdRef.current = userMessage.id;
    setMessages((prev) => [...prev, userMessage]);
    clearComposer();
    attachments.clear(); // a lesson takes text only
    board.disarm();
    tableau.launch(
      { question: text, surface: "dashboard", language, history, fixture: tableauFixtureFromUrl() },
      { userMessageId: userMessage.id, replyId: generateId() }
    );
  }

  function handleSubmit() {
    const text = composerText();
    if (text.length > COPILOT_MESSAGE_MAX_CHARS) {
      toast({ variant: "error", title: tAssistant("messageTooLong", language), description: tAssistant("messageTooLongHint", language) });
      return;
    }
    if (board.armed) {
      sendTableauLesson(text);
      return;
    }
    void sendMessage(text);
  }

  const historyLabel =
    language === "en" ? (isHistoryOpen ? "Hide conversations" : "Show conversations") : isHistoryOpen ? "Masquer les conversations" : "Afficher les conversations";
  const sidebarLabel = isDesktopSidebarOpen ? tAssistant("collapseSidebar", language) : tAssistant("expandSidebar", language);
  const threadLanguage = useThreadLanguage(messages, questionTextFor, language);

  const surface = (
    <div
      // Phones: a `fixed` surface pinned to the VISIBLE viewport — top/height
      // come from visualViewport once measured (inline style wins), 100dvh
      // until then. The composer therefore always sits directly on the soft
      // keyboard and nothing behind it can show through or scroll. At lg+
      // it's an ordinary in-flow panel in the shell, as before.
      //
      // overflow-hidden + w-full/max-w-full here and on every wrapper below is
      // the horizontal-sway lock: nothing inside can widen this surface.
      // overscroll-none: the frame itself never rubber-bands (no "void").
      //
      // .calm-canvas (app/copilot-calm.css): one plain colour — no aurora,
      // mesh grid or video behind the conversation. Below lg this full-screen
      // surface paints it; from lg the shell's own canvas takes the same
      // colour behind everything, with no panel edge.
      className={cn(
        "calm flex w-full max-w-full overflow-hidden overscroll-none max-lg:calm-canvas lg:h-full",
        // Portaled on phones, outside the page transition: it fades in over the page it was opened from.
        isPhoneLayout && "copilot-enter",
        // `inset-0` (like the group chat room, proven on real phones) — the
        // surface fills the layout viewport with no JS and no `dvh`
        // dependency, so it can never render at zero size.
        "max-lg:fixed max-lg:inset-0 max-lg:z-50"
      )}
      style={dockedBox ? { top: dockedBox.top, height: dockedBox.height } : undefined}
    >
      <ConversationSidebar
        isOpen={isHistoryOpen}
        openOnDesktop={!historyKnown}
        onToggle={closeHistory}
        conversations={conversations}
        activeId={activeId}
        onSelect={onSelectConversation}
        onNewConversation={onNewConversation}
        onDelete={onDeleteConversation}
      />

      {/* The chat column. Its header (phones and tablets) and its bar float over the thread, which passes under them. */}
      <div ref={chatColumnRef} className="relative flex w-full min-w-0 max-w-full flex-1 flex-col overflow-hidden">
        {/* The horizon behind the empty home; it leaves with the first message. */}
        <div className="calm-halo" data-off={isEmpty ? undefined : ""} aria-hidden="true">
          <i />
        </div>

        {/* Below lg the shell hides its Topbar and bottom nav on this route (CHROMELESS_MOBILE_ROUTES): the page is the
            whole screen and has its own way back out. */}
        <CalmHeader
          ref={headerRef}
          fullScreen
          title={anchored.title}
          leading={
            <>
              <Link href="/dashboard" data-only="narrow" aria-label={language === "en" ? "Back to the dashboard" : "Retour au tableau de bord"} className="calm-ib">
                <ChevronLeft />
              </Link>
              {/* ≡ — the conversations: a drawer from the left on phones, the column beside the thread on a computer (ConversationSidebar). */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    data-tour={isPhoneLayout ? "asst-history-phone" : undefined}
                    onClick={isHistoryOpen ? closeHistory : openHistory}
                    aria-label={historyLabel}
                    aria-expanded={isHistoryOpen}
                    className="calm-ib"
                  >
                    <Menu />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{historyLabel}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button type="button" data-only="wide" onClick={toggleDesktopSidebar} aria-label={sidebarLabel} className="calm-ib">
                    {isDesktopSidebarOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{sidebarLabel}</TooltipContent>
              </Tooltip>
            </>
          }
          trailing={
            <button type="button" data-only="narrow" onClick={handleNewConversation} disabled={isEmpty} aria-label={language === "en" ? "New conversation" : "Nouvelle conversation"} className="calm-ib">
              <SquarePen />
            </button>
          }
        />

        {isEmpty ? (
          <CalmHome firstName={displayFirstName(auth.profile?.fullName)} talking={input.trim().length > 0 || attachments.items.length > 0} />
        ) : (
          <CalmThread
            messages={messages}
            busy={isTyping}
            risingId={sentIdRef.current}
            questionText={questionTextFor}
            renderQuestion={renderQuestion}
            onAsk={askNext}
            onKeep={keepTrap}
            onRefresh={regenerate}
            onDelete={deleteMessage}
            onReplayTableau={tableau.replay}
            scrollerRef={scrollContainerRef}
            onScroll={anchored.onScroll}
            onGrownAbove={anchored.refit}
          />
        )}

        <CalmDock
          language={language}
          phone={isPhoneLayout}
          dockRef={dockRef}
          fieldRef={composerRef}
          // The bottom safe area only while the keyboard is closed: open, it covers the home indicator, and that inset would be a gap above it.
          className={cn("pt-3 lg:pb-7", keyboardOpen ? "pb-2" : "pb-[max(0.75rem,env(safe-area-inset-bottom))]")}
          value={input}
          onValueChange={setInput}
          onSubmit={handleSubmit}
          placeholders={board.armed ? [tTableau("armedPlaceholder", language), COMPOSER_PLACEHOLDERS[language][1]] : COMPOSER_PLACEHOLDERS[threadLanguage]}
          rightToLeft={threadLanguage === "ar"}
          busy={isTyping}
          onStop={stopGeneration}
          files={attachments}
          // A file means a written answer: the board lets go.
          onFilesPicked={board.disarm}
          dictation={dictation}
          onVoice={() => setVoiceModeOpen(true)}
          arrow={!isEmpty && anchored.arrow}
          onToEnd={anchored.toEnd}
          chips={board.chip ? [board.chip] : []}
          menu={{
            open: menuOpen,
            onOpenChange: (open) => {
              if (open) board.ensureFresh();
              setMenuOpen(open);
            },
            groups: [[board.row]],
          }}
          tour={{ bar: "asst-composer", plus: "asst-attach" }}
        />
      </div>
      <VoiceMode open={voiceModeOpen} onClose={() => setVoiceModeOpen(false)} onAsk={(text, onText) => sendMessage(text, undefined, onText)} />
    </div>
  );

  // Phones: render straight into <body>, OUTSIDE every ancestor of the shell.
  // The page normally sits inside the shell's <PageTransition> wrapper, which
  // fades its content in from opacity 0 and keeps a transform while it runs —
  // an ancestor with opacity 0 hides everything below it (leaving only the
  // separately-mounted DNA canvas visible), and a transformed ancestor
  // re-anchors `position: fixed` descendants. A portal removes this surface
  // from that whole chain, so no wrapper state can ever blank or displace it.
  // z-50 sits above the DNA canvas (z-0). Desktop keeps the in-flow layout.
  // The board stays beside that surface: a tablet turned during a lesson changes the surface, never the lesson.
  return (
    <>
      {isPhoneLayout && typeof document !== "undefined" ? createPortal(surface, document.body) : surface}
      {tableau.overlay}
    </>
  );
}
