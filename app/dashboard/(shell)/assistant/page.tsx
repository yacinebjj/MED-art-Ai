"use client";

import {
  Suspense,
  forwardRef,
  lazy,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type MutableRefObject,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  ChevronLeft,
  FileText,
  Headphones,
  ImageIcon,
  Menu,
  Mic,
  AudioLines,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Presentation,
  RefreshCw,
  Square,
  SquarePen,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { resizeImageToDataUrl } from "@/lib/assistant/image-resize";
import { playChime } from "@/lib/voice/chime";
import { acquireMic, closeMicNow, releaseMic, sharedAudioContext } from "@/lib/voice/mic";

// The voice studio is its own chunk — only downloaded when voice mode opens.
const VoiceModeOverlay = dynamic(() => import("@/components/assistant/VoiceModeOverlay").then((m) => m.VoiceModeOverlay), { ssr: false });

// The answer renderer (react-markdown, remark/rehype, code highlighting: about 70 KB over the network) is its own
// chunk too. The dashboard prefetches this page for its dock, so every dashboard visit used to download and parse
// it; this page now starts loading it as soon as it mounts, alongside the conversation history (AssistantPage).
// React.lazy behind forwardRef rather than next/dynamic: MessageActions reads the rendered answer through the ref.
const loadStreamedMarkdown = () => import("@/components/assistant/StreamedMarkdown");
const LazyStreamedMarkdown = lazy(() => loadStreamedMarkdown().then((m) => ({ default: m.StreamedMarkdown })));
const StreamedMarkdown = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<typeof StreamedMarkdownComponent>>(function StreamedMarkdown(props, ref) {
  return (
    <Suspense fallback={null}>
      <LazyStreamedMarkdown ref={ref} {...props} />
    </Suspense>
  );
});
import { cn } from "@/lib/utils";
import { generateId } from "@/lib/generate-id";
import { uploadDocumentDirect } from "@/lib/upload-client";
import { COPILOT_AUDIO_ACCEPT, prepareCopilotAudio, type CopilotMessageAttachment } from "@/lib/copilot-attachments";
import { haptic } from "@/lib/haptics";
import { DEFAULT_ASSISTANT_PREFS, type AssistantMode } from "@/lib/assistant-modes";
import { useSidebarState } from "@/providers/SidebarProvider";
import { useLanguage } from "@/providers/LanguageProvider";
import { tAssistant } from "@/lib/translations/assistant";
import { useAuth } from "@/providers/AuthProvider";
import { useAssistantConversations, type ChatMessage } from "@/hooks/useAssistantConversations";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { stopSpeaking } from "@/hooks/useSpeechSynthesis";
import { useVisualViewportBox } from "@/hooks/useVisualViewportBox";
import { useStableCallback } from "@/hooks/useStableCallback";
import { ConversationSidebar } from "@/components/assistant/ConversationSidebar";
import {
  AssistantAvatar,
  COPILOT_HUB_CLASSES,
  COPILOT_MENU_DISC_CLASSES,
  CopilotAmbience,
  CopilotWelcome,
  TypingIndicator,
  publishCopilotInsets,
} from "@/components/assistant/CopilotParts";
import { CopilotComposerField, type CopilotComposerFieldHandle } from "@/components/assistant/CopilotComposerField";
import { CopilotSheet } from "@/components/assistant/CopilotSheet";
import { useThreadWindow } from "@/hooks/useThreadWindow";
import { displayFirstName } from "@/lib/display-name";
import { MessageActions } from "@/components/assistant/MessageActions";
import { UserMessageBubble } from "@/components/assistant/UserMessageBubble";
import { QUICK_ACTIONS } from "@/components/assistant/QuickActionBar";
import type { StreamedMarkdown as StreamedMarkdownComponent } from "@/components/assistant/StreamedMarkdown";
import { VoiceMeter } from "@/components/assistant/VoiceMeter";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip";
import { useToast } from "@/components/ui/Toast";
import { ASSISTANT_PREFILL_KEY } from "@/lib/dashboard/assistant-prefill";
import { useTourBlocker } from "@/lib/onboarding/onboarding-context";
import { dominantDirection } from "@/lib/text-direction";
import { compactHistoryForUpload } from "@/lib/chat-history";
import { forgetReply, getReplySnapshot, resumeReply, settledReplyContent, startReply, stopReply, subscribeReply, type ReplyCopy } from "@/lib/copilot-reply-runner";
import { createStreamFlusher } from "@/lib/stream-flush";
import { usePaywall } from "@/components/billing/PaywallProvider";
import { TableauChip } from "@/components/tableau/TableauChip";
import { hasCachedLesson, type TableauSession } from "@/components/tableau/session";
import { tableauEntryView, useTableauQuota } from "@/components/tableau/useTableauQuota";
import { tableauFixtureFromUrl, useTableauLauncher } from "@/components/tableau/useTableauLauncher";
import { buildNarrationMarkdown } from "@/lib/ai/tableau/narration";
import { tTableau } from "@/lib/translations/tableau";

interface HistoryTurn {
  role: "user" | "assistant";
  content: string;
}

const ChatBubble = memo(function ChatBubble({
  message,
  rise,
  isStreaming,
  questionText,
  onRefresh,
  onDelete,
  onEdit,
  onReplayTableau,
}: {
  message: ChatMessage;
  /** Arrived while the thread was open: it rises in (.copilot-rise). History, mounted progressively above, simply appears. */
  rise: boolean;
  /** True only for the reply currently arriving — its newest words fade in, and its action bar waits until it is complete. */
  isStreaming: boolean;
  /** For an assistant reply: the question it answers (names the saved note). */
  questionText: string | null;
  onRefresh: (id: string) => void;
  onDelete: (id: string) => void;
  /** « Modifier » in a sent message's menu: its text back in the composer. */
  onEdit: (text: string) => void;
  /** « Revoir au tableau » under a Mode Tableau lesson, while it is in this tab's memory. */
  onReplayTableau?: (key: string) => void;
}) {
  const { language } = useLanguage();
  const proseRef = useRef<HTMLDivElement>(null);
  const isUser = message.role === "user";

  if (isUser) {
    // An image/document attachment is stored as a small JSON envelope inside
    // `content` (see decodeAttachmentEnvelope above) — decode it back into an
    // actual thumbnail/file chip instead of showing the raw JSON string.
    const attachment = decodeAttachmentEnvelope(message.content);
    const action = message.mode ? QUICK_ACTIONS.find((candidate) => candidate.mode === message.mode) : undefined;

    return (
      <div data-message-id={message.id} className={cn("flex w-full min-w-0 justify-end", rise && "copilot-rise")}>
        <div className="flex min-w-0 max-w-[88%] flex-col items-end gap-1.5 sm:max-w-[75%]">
          {action && (
            <span className="flex items-center gap-1 rounded-full bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
              <action.icon className="h-3 w-3" />
              {tAssistant(action.label, language)}
            </span>
          )}
          {message.tableau && !action && (
            <span className="flex items-center gap-1 rounded-full bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
              <Presentation className="h-3 w-3" />
              {tTableau("entry", language)}
            </span>
          )}
          {attachment?.kind === IMAGE_ENVELOPE_KIND && (
            // eslint-disable-next-line @next/next/no-img-element -- data: URL from the chat envelope; next/image cannot optimise it
            <img
              src={attachment.dataUrl}
              alt={attachment.fileName ?? "Image envoyée"}
              className="max-h-64 w-auto max-w-full rounded-3xl rounded-br-lg border border-sky-500/20 object-cover shadow-sm"
            />
          )}
          {attachment?.kind === DOCUMENT_ENVELOPE_KIND && (
            <div className="flex max-w-full items-center gap-2 rounded-3xl rounded-br-lg border border-sky-500/20 bg-sky-50/80 px-3.5 py-2.5 text-sky-800 shadow-sm dark:bg-sky-950/30 dark:text-sky-200">
              <FileText className="h-4 w-4 shrink-0" />
              <span className="min-w-0 max-w-[14rem] truncate text-sm font-medium">{attachment.fileName}</span>
            </div>
          )}
          {attachment?.kind === AUDIO_ENVELOPE_KIND && (
            <div className="flex max-w-full items-center gap-2 rounded-3xl rounded-br-lg border border-sky-500/20 bg-sky-50/80 px-3.5 py-2.5 text-sky-800 shadow-sm dark:bg-sky-950/30 dark:text-sky-200">
              <Headphones className="h-4 w-4 shrink-0" />
              <span className="min-w-0 max-w-[14rem] truncate text-sm font-medium">{attachment.fileName}</span>
            </div>
          )}
          {(!attachment || attachment.caption) && (
            // A message in Arabic/Darija reads right-to-left (dominantDirection);
            // a tap opens its menu — copy, edit (components/assistant/UserMessageBubble.tsx).
            <UserMessageBubble
              text={attachment ? (attachment.caption ?? "") : message.content}
              dir={dominantDirection(attachment ? (attachment.caption ?? "") : message.content) ?? "auto"}
              onEdit={onEdit}
            />
          )}
        </div>
      </div>
    );
  }

  const isPending = (message.content ?? "").trim().length === 0;
  // The stream reports failures by flushing a "⚠️ …" line into the same
  // content field (see streamAssistantReply) rather than a separate error
  // field — purely a rendering fork on that already-existing text: a failed
  // reply gets its own unmistakable look and a one-click retry.
  const isError = !isPending && (message.content ?? "").trimStart().startsWith("⚠️");
  const tableauReplayKey = message.tableau?.replayKey;
  const canReplayTableau = Boolean(onReplayTableau && tableauReplayKey && hasCachedLesson(tableauReplayKey));

  return (
    <div data-message-id={message.id} className={cn("flex w-full min-w-0 flex-col items-start", rise && "copilot-rise")}>
      {/* Edge-to-edge on phones: no avatar column, so the reply uses the whole
          width between the thread's px-3 gutters. The avatar returns at sm+. */}
      <div className="flex w-full min-w-0 items-start gap-2.5">
        <div className="hidden sm:block">
          <AssistantAvatar isPending={isPending} />
        </div>
        <div className="min-w-0 max-w-full flex-1 pt-0.5">
          {isPending ? (
            <TypingIndicator />
          ) : isError ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300/60 bg-amber-50/80 px-3.5 py-3 text-[15px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="break-words leading-relaxed">{message.content.trimStart().replace(/^⚠️\s*/, "")}</p>
                <button
                  type="button"
                  onClick={() => onRefresh(message.id)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-amber-500/15 px-3.5 text-sm font-medium text-amber-900 transition-[transform,background-color] active:scale-95 hover:bg-amber-500/25 dark:text-amber-100"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Réessayer
                </button>
              </div>
            </div>
          ) : (
            <StreamedMarkdown ref={proseRef} content={message.content} isStreaming={isStreaming} />
          )}
        </div>
      </div>
      {canReplayTableau && !isStreaming && tableauReplayKey && (
        <div className="w-full min-w-0 pt-2 sm:pl-[3.125rem]">
          <button
            type="button"
            onClick={() => onReplayTableau?.(tableauReplayKey)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-sky-500/10 px-3.5 text-sm font-semibold text-sky-700 transition-[transform,background-color] hover:bg-sky-500/15 active:scale-95 dark:text-sky-300"
          >
            <Presentation className="h-4 w-4" />
            {tTableau("reviewOnBoard", language)}
          </button>
        </div>
      )}
      {!isPending && !isError && !isStreaming && (
        <div className="w-full min-w-0 sm:pl-[3.125rem]">
          <MessageActions
            messageId={message.id}
            content={message.content}
            contentRef={proseRef}
            questionText={questionText}
            onRefresh={onRefresh}
            onDelete={onDelete}
          />
        </div>
      )}
    </div>
  );
});

/** Engines with native scroll anchoring keep the reading position on their own when older messages mount above. */
let nativeScrollAnchoring: boolean | null = null;
function hasNativeScrollAnchoring(): boolean {
  if (nativeScrollAnchoring === null) {
    nativeScrollAnchoring = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("overflow-anchor", "auto");
  }
  return nativeScrollAnchoring;
}

/**
 * The conversation itself, memoized as a whole: a keystroke in the composer
 * never walks it, and a streamed paint re-renders only the reply being
 * written (ChatBubble is memoized; its handlers are stable).
 *
 * A long conversation used to mount every message — each a rich Markdown
 * reply — in one task when it opened, and the page froze on it. Its latest
 * messages mount at once and the older ones are added above in idle time
 * (useThreadWindow, as in the workspace Co-pilot). Where the engine has no
 * scroll anchoring (Safari), the reading position is kept by hand.
 */
const AssistantThread = memo(function AssistantThread({
  messages,
  isTyping,
  onRefresh,
  onDelete,
  onEdit,
  onReplayTableau,
  scrollerRef,
  followRef,
}: {
  messages: ChatMessage[];
  isTyping: boolean;
  onRefresh: (id: string) => void;
  onDelete: (id: string) => void;
  onEdit: (text: string) => void;
  onReplayTableau?: (key: string) => void;
  /** The thread's scroller, and whether the student follows the latest message. */
  scrollerRef: RefObject<HTMLDivElement>;
  followRef: MutableRefObject<boolean>;
}) {
  const { from, animateFrom } = useThreadWindow(messages);
  const firstId = messages[0]?.id ?? null;
  const measureRef = useRef({ firstId, from, height: 0 });
  useLayoutEffect(() => {
    if (hasNativeScrollAnchoring()) return;
    const thread = scrollerRef.current;
    const previous = measureRef.current;
    if (thread && previous.firstId === firstId && from < previous.from) {
      if (followRef.current) thread.scrollTop = thread.scrollHeight;
      else thread.scrollTop += thread.scrollHeight - previous.height;
    }
    measureRef.current = { firstId, from, height: thread?.scrollHeight ?? 0 };
  });
  return (
    <>
      {messages.slice(from).map((message, offset) => {
        const index = from + offset;
        return (
          <ChatBubble
            key={message.id}
            message={message}
            rise={index >= animateFrom}
            isStreaming={isTyping && index === messages.length - 1}
            questionText={message.role === "assistant" && messages[index - 1]?.role === "user" ? questionTextFor(messages[index - 1]) : null}
            onRefresh={onRefresh}
            onDelete={onDelete}
            onEdit={onEdit}
            onReplayTableau={onReplayTableau}
          />
        );
      })}
    </>
  );
});

const ATTACHMENT_ITEMS = [
  { kind: "image" as const, icon: ImageIcon, label: "Importer une image" },
  { kind: "pdf" as const, icon: FileText, label: "Importer un PDF" },
  { kind: "camera" as const, icon: Camera, label: "Prendre une photo" },
  { kind: "audio" as const, icon: Headphones, label: "Importer un audio" },
];

type AttachmentKind = (typeof ATTACHMENT_ITEMS)[number]["kind"];

/** One line under each attachment choice (desktop menu). */
const ATTACHMENT_HINTS: Record<AttachmentKind, Record<"fr" | "en", string>> = {
  image: { fr: "Schéma, ECG, radio, page de cours", en: "Diagram, ECG, X-ray, course page" },
  pdf: { fr: "Polycopié ou article : le texte est lu", en: "Handout or article: its text is read" },
  camera: { fr: "Photographier une page ou un tableau", en: "Snap a page or a whiteboard" },
  audio: { fr: "Note vocale ou extrait de cours (2,5 Mo max)", en: "Voice note or lecture clip (2.5 MB max)" },
};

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

type AttachmentEnvelope = ImageAttachmentEnvelope | DocumentAttachmentEnvelope | AudioAttachmentEnvelope;

/** An image message: the (downsized) picture + the student's caption, rendered as a bubble with the photo. */
function encodeImageMessage(payload: Omit<ImageAttachmentEnvelope, "kind">): string {
  return JSON.stringify({ kind: IMAGE_ENVELOPE_KIND, ...payload });
}

function encodeDocumentMessage(payload: Omit<DocumentAttachmentEnvelope, "kind">): string {
  return JSON.stringify({ kind: DOCUMENT_ENVELOPE_KIND, ...payload });
}

function encodeAudioMessage(payload: Omit<AudioAttachmentEnvelope, "kind">): string {
  return JSON.stringify({ kind: AUDIO_ENVELOPE_KIND, ...payload });
}

/**
 * The sound of the latest audio messages, by message id — in this tab's
 * memory only, never in the saved thread: « Régénérer » sends it again. Only
 * the last few are kept (each is up to a few MB).
 */
const audioClips = new Map<string, { dataUrl: string; fileName: string }>();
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
  document?: { fileName: string; text: string; path?: string };
  audio?: { dataUrl: string; fileName: string };
  /** An audio message whose sound is no longer in this tab's memory (the page was reloaded). */
  audioLost?: boolean;
} {
  const envelope = decodeAttachmentEnvelope(content);
  if (!envelope) return { message: content };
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
  if (envelope.kind === IMAGE_ENVELOPE_KIND) {
    return `[Image envoyée${envelope.fileName ? ` : ${envelope.fileName}` : ""}]${envelope.caption ? ` ${envelope.caption}` : ""}`;
  }
  if (envelope.kind === AUDIO_ENVELOPE_KIND) {
    return `[Audio envoyé : ${envelope.fileName}]${envelope.caption ? ` ${envelope.caption}` : ""}`;
  }
  return `[Document importé : ${envelope.fileName}]${envelope.caption ? ` ${envelope.caption}` : ""}`;
}

/**
 * summarizeForHistory, once per message. The thread names each reply's question
 * on EVERY render of this page (each keystroke, each painted chunk of a streaming
 * reply), and an attachment message is a JSON envelope — an old photo's base64 or
 * a whole PDF's extracted text — that it would otherwise parse every time. A
 * message object never changes in place (an edit makes a new one), so the
 * summary is keyed by the object itself.
 */
const questionTextCache = new WeakMap<ChatMessage, string>();
function questionTextFor(message: ChatMessage): string {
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

// Client-side image resize (Anthropic vision sweet spot, ~1568px long edge)
// removed — the Dashboard Assistant is now free-tier/text-only, and
// handleImageFileChosen no longer calls into any resize path (see its own
// comment). DEFAULT_IMAGE_PROMPT above still has to stay: it's used by
// buildOutgoingPayload to correctly reconstruct a "Régénérer" request for an
// image message a student sent BEFORE this switch, still sitting in their
// saved conversation history.

/**
 * getUserMedia rejects with a DOMException whose `.name` is one of a fixed
 * set of spec'd values — but `.message` is NOT standardized across browsers:
 * Firefox's generic text for NotFoundError is the terse, English "The object
 * can not be found here.", which a student saw verbatim in a French UI with
 * no idea what it meant. Branching on `.name` (stable across browsers, unlike
 * `.message`) gives an actually actionable, translated reason instead of
 * whatever string a given browser happens to use internally.
 */
function describeMicError(error: unknown): string {
  if (error instanceof DOMException) {
    switch (error.name) {
      case "NotFoundError":
      case "DevicesNotFoundError":
        return "Aucun microphone détecté sur cet appareil. Vérifie qu'un micro est branché et sélectionné comme périphérique par défaut.";
      case "NotAllowedError":
      case "PermissionDeniedError":
      case "SecurityError":
        return "Accès au micro refusé. Autorise le micro pour ce site dans les réglages de ton navigateur, puis réessaie.";
      case "NotReadableError":
      case "TrackStartError":
        return "Le micro est déjà utilisé par une autre application. Ferme-la puis réessaie.";
      case "OverconstrainedError":
      case "ConstraintNotSatisfiedError":
        return "Le microphone détecté ne convient pas. Réessaie avec un autre micro si possible.";
      default:
        break;
    }
  }
  return error instanceof Error ? error.message : "Autorise l'accès au micro pour dicter ta question.";
}

export default function AssistantPage() {
  // The answer renderer's chunk (see StreamedMarkdown above): fetched now, ready before the first reply.
  useEffect(() => {
    loadStreamedMarkdown().catch(() => undefined);
  }, []);
  const { isDesktopSidebarOpen, toggleDesktopSidebar } = useSidebarState();
  const { language } = useLanguage();
  const auth = useAuth() ?? {};
  const firstName = displayFirstName(auth.profile?.fullName) ?? "Étudiant(e)";
  const { conversations, activeId, hydrated, saveMessages, startNewConversation, selectConversation, deleteConversation, restoreConversation } =
    useAssistantConversations(auth.user?.id ?? null);
  const activeConversationTitle = conversations.find((conversation) => conversation.id === activeId)?.title;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  // isListening: mic is actively recording (MediaRecorder running).
  // isTranscribing: recording just stopped and the clip is being uploaded to
  // /api/assistant/transcribe — a distinct state so the mic button can show
  // a clear "working on it" spinner instead of silently doing nothing for
  // the second or two a Whisper call takes (the old SpeechRecognition path
  // gave NO feedback at all during its equivalent window, which is a big
  // part of why it read as "broken").
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [micSupported, setMicSupported] = useState(false);
  // Image picked but not sent yet — previewed above the composer, sent with the caption.
  const [pendingImage, setPendingImage] = useState<{ dataUrl: string; fileName: string } | null>(null);
  // Audio picked but not sent yet — shown above the composer, sent with the caption (one file per message).
  const [pendingAudio, setPendingAudio] = useState<{ dataUrl: string; fileName: string } | null>(null);
  const [isPreparingImage, setIsPreparingImage] = useState(false);
  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const [isAttachmentMenuOpen, setIsAttachmentMenuOpen] = useState(false);
  const { toast } = useToast();
  // Covers the async window between picking a file and the resulting message
  // actually being appended (image resize + the /api/upload extraction round
  // trip for a PDF) — distinct from `isTyping` (the AI reply itself
  // streaming), so the Send button and Enter-to-submit stay blocked for the
  // whole attachment pipeline, not just its final streaming leg.
  const [isAttachmentBusy, setIsAttachmentBusy] = useState(false);
  // Starts closed everywhere (SSR-safe default, matches the server-rendered
  // markup) — below lg the history rail is a mobile drawer that must never
  // cover the chat on first paint. The effect below flips it open on desktop
  // right after mount, once `window.matchMedia` is actually available.
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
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
  // Quick action ("QCM", "Flashcards"…) armed for the NEXT message only.
  const [mode, setMode] = useState<AssistantMode | null>(null);
  // Mode Tableau (components/tableau), armed from the "+" menu for the NEXT
  // message only, like a quick action: that message opens a live board lesson
  // instead of a chat reply, and the lesson's narration joins the thread.
  const [tableauArmed, setTableauArmed] = useState(false);
  const { openPaywall } = usePaywall();
  const { state: tableauQuota, ensureFresh: ensureTableauQuota } = useTableauQuota();
  const tableauEntry = tableauEntryView(tableauQuota, language);
  const [recordingStream, setRecordingStream] = useState<MediaStream | null>(null);
  // The reply this thread is waiting for (lib/copilot-reply-runner.ts runs it),
  // and how to stop watching each reply the page follows.
  const activeReplyIdRef = useRef<string | null>(null);
  const replyWatchersRef = useRef(new Map<string, () => void>());
  // Whether the student is currently scrolled near the latest message.
  // Starts true (a freshly opened/empty thread has nothing to scroll away
  // from). Purely a scroll-position/UI concern — see the effect below and
  // handleScroll for how it's kept in sync.
  const [isAtBottom, setIsAtBottom] = useState(true);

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
      setInput(prefill.slice(0, 4000));
      requestAnimationFrame(() => composerRef.current?.focus());
    }
  }, []);

  // « Modifier » in a sent message's menu: the text back in the composer, the
  // caret at its end. The focus is taken right away, inside the tap, so a
  // phone opens its keyboard (iOS ignores a focus that comes later).
  const editMessage = useCallback((text: string) => fillComposer(text.slice(0, 4000), true), [fillComposer]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // The glass header (phones) and composer dock float over the thread; the
  // chat column publishes their measured heights (layout effect below).
  const chatColumnRef = useRef<HTMLDivElement>(null);
  const phoneHeaderRef = useRef<HTMLDivElement>(null);
  const composerDockRef = useRef<HTMLDivElement>(null);
  const isAtBottomRef = useRef(true);
  // MediaRecorder-based dictation (replaces the old browser SpeechRecognition
  // path, which silently died whenever the browser's remote recognition
  // service was unreachable post-permission — see toggleListening below).
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const dictationBaseRef = useRef("");
  // × while recording (or the page closing mid-clip): the clip is thrown away instead of transcribed.
  const discardDictationRef = useRef(false);
  const dictationStartingRef = useRef(false);

  // Guards streamAssistantReply's loop below against setState on an unmounted
  // component — a student can send a message then immediately navigate away
  // (another sidebar page, "Nouvelle conversation") while the reply is still
  // streaming in. Found during a memory-leak audit.
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const attachmentMenuRef = useRef<HTMLDivElement>(null);
  const attachmentButtonRef = useRef<HTMLButtonElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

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

  const isEmpty = messages.length === 0;
  // No guided tour opens over a loading history, a reply, a dictation, voice mode, an attachment or the phone keyboard.
  useTourBlocker(!hydrated || isTyping || isListening || isTranscribing || voiceModeOpen || isAttachmentBusy || isPreparingImage || keyboardOpen || tableau.isOpen);

  useEffect(() => {
    setMicSupported(
      typeof navigator !== "undefined" &&
        typeof navigator.mediaDevices?.getUserMedia === "function" &&
        typeof MediaRecorder !== "undefined"
    );
  }, []);

  // Never leave a reply being read aloud behind a page the student has left.
  // A reply still being generated is NOT stopped: it keeps running
  // (lib/copilot-reply-runner.ts), settles into its saved conversation and is
  // announced — the page only stops watching it.
  useEffect(() => {
    const watchers = replyWatchersRef.current;
    return () => {
      stopSpeaking();
      watchers.forEach((stopWatching) => stopWatching());
    };
  }, []);


  // Drawer-vs-column breakpoint for the history rail. Reads matchMedia only
  // inside the effect (client-only, post-mount) rather than during render,
  // so the server-rendered markup and the first client render agree (both
  // "closed") and React never complains about a hydration mismatch. Also
  // keeps listening for the min-width match to flip — e.g. rotating a
  // tablet across the 1024px line — not just the one-time value at mount.
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia("(min-width: 1024px)");
    setIsHistoryOpen(mql.matches);
    function handleChange(e: MediaQueryListEvent) {
      setIsHistoryOpen(e.matches);
    }
    mql.addEventListener("change", handleChange);
    return () => mql.removeEventListener("change", handleChange);
  }, []);

  // Auto-follows new content only while the student is already near the
  // latest message. Without this guard, every streamed chunk (each is a
  // `messages` update — see flush() in streamAssistantReply) would yank
  // them back down even after they deliberately scrolled up mid-generation
  // to re-read something earlier. When they've scrolled away, the floating
  // "revenir en bas" button (rendered below) takes over instead.
  //
  // The follow is INSTANT while a reply streams (behavior "auto" — this scroller
  // has no CSS scroll-behavior, so that means a jump): firing a smooth
  // scroll for every streamed chunk makes each one chase a target the next
  // chunk has already moved, which reads as lag and jitter. Smooth is kept for
  // the moments nothing is streaming (sending a message, opening a thread).
  useEffect(() => {
    if (!isAtBottom) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: isTyping ? "auto" : "smooth" });
  }, [messages, isAtBottom, isTyping]);

  useEffect(() => {
    isAtBottomRef.current = isAtBottom;
  }, [isAtBottom]);

  // The thread reserves exactly what the floating glass header and composer
  // cover — measured, never guessed: the composer grows with the text, the
  // armed-mode chip and the image preview, and loses its quick-action row
  // while the keyboard is up. Written as CSS variables onto the few elements
  // that read them (publishCopilotInsets: the thread, its content, the
  // welcome), never onto an ancestor of the conversation — each new line
  // typed used to restyle every message — and a height change never
  // re-renders this page. Re-attached when the surface remounts (phones
  // portal it into <body>) and when the welcome gives way to the thread.
  useLayoutEffect(() => {
    const column = chatColumnRef.current;
    if (!column) return;
    const header = phoneHeaderRef.current;
    const dock = composerDockRef.current;
    const publish = () => {
      publishCopilotInsets(column, header?.offsetHeight ?? 0, dock?.offsetHeight ?? 0);
      // Following along: the latest message stays right above the composer as it grows.
      const thread = scrollContainerRef.current;
      if (thread && isAtBottomRef.current) thread.scrollTop = thread.scrollHeight;
    };
    publish();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(publish);
    if (header) observer.observe(header);
    if (dock) observer.observe(dock);
    return () => observer.disconnect();
  }, [isPhoneLayout, isEmpty]);

  /** Tracks proximity to the bottom of the scrollable message list — feeds both the auto-follow effect above and the floating "revenir en bas" button's visibility. A generous 150px threshold so it doesn't flicker on tiny scroll jitters. */
  function handleScroll() {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsAtBottom(distanceFromBottom < 150);
  }

  function scrollToBottom() {
    setIsAtBottom(true);
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }

  // Unmount safety net — a student navigating away mid-dictation must never
  // leave the mic indicator stuck on (an open MediaStream track keeps the
  // browser/OS "microphone in use" light lit until every track is stopped).
  useEffect(() => {
    return () => {
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        discardDictationRef.current = true;
        recorder.stop(); // its onstop closes the microphone (the page is gone)
      } else {
        closeMicNow();
      }
    };
  }, []);

  // Desktop popover only: the phone/tablet bottom sheet (a Dialog) handles outside taps itself.
  useEffect(() => {
    if (!isAttachmentMenuOpen || isPhoneLayout) return;
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (attachmentMenuRef.current?.contains(target) || attachmentButtonRef.current?.contains(target)) return;
      setIsAttachmentMenuOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isAttachmentMenuOpen, isPhoneLayout]);

  useEffect(() => {
    if (!hydrated || !activeId) return;
    const active = conversations.find((c) => c.id === activeId);
    if (active) {
      setMessages(active.messages);
      resumePendingReply(active.messages);
    }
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

  /** Leaving the current thread on purpose: stop whatever is still being read aloud or generated for it — what already arrived stays with that thread. */
  function settleCurrentThread() {
    stopSpeaking();
    const replyId = activeReplyIdRef.current;
    if (replyId) {
      const snapshot = getReplySnapshot(replyId);
      forgetReply(replyId);
      stopReply(replyId);
      replyWatchersRef.current.get(replyId)?.();
      activeReplyIdRef.current = null;
      const content = snapshot ? settledReplyContent(snapshot.status === "streaming" ? { ...snapshot, status: "stopped" } : snapshot) : null;
      const thread = messagesRef.current;
      saveMessages(content === null ? thread.filter((m) => m.id !== replyId) : thread.map((m) => (m.id === replyId ? { id: m.id, role: m.role, content } : m)));
      setIsTyping(false);
    }
    setMode(null);
    setTableauArmed(false);
  }

  function handleNewConversation() {
    settleCurrentThread();
    setMessages([]);
    clearComposer();
    setIsAtBottom(true);
    startNewConversation();
  }

  function handleSelectConversation(id: string) {
    const found = selectConversation(id);
    if (found) {
      settleCurrentThread();
      setMessages(found.messages);
      setIsAtBottom(true);
      resumePendingReply(found.messages);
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
          if (wasActive) {
            setMessages(snapshot.messages);
            setIsAtBottom(true);
          }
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
  const replyCopy = useCallback(
    (): ReplyCopy => ({
      noReply: tAssistant("assistantNoReplyError", language),
      empty: "L'assistant n'a rien renvoyé. Réessaie.",
      interrupted: tAssistant("replyInterrupted", language),
      readyTitle: tAssistant("replyReadyTitle", language),
    }),
    [language]
  );

  /**
   * Shows a reply as it arrives (one paint per frame, ~20 a second at most —
   * lib/stream-flush.ts) and settles it in the thread. Resolves when it
   * settles — or when the page stops watching (the thread left on purpose, or
   * the page left while the reply carries on).
   */
  const watchReply = useCallback((replyId: string) => {
    activeReplyIdRef.current = replyId;
    setIsTyping(true);
    return new Promise<void>((resolve) => {
      let latest = "";
      let unsubscribe: () => void = () => undefined;
      const flusher = createStreamFlusher(() => {
        setMessages((prev) => prev.map((m) => (m.id === replyId ? { ...m, content: latest } : m)));
      });
      const stopWatching = () => {
        flusher.cancel();
        unsubscribe();
        replyWatchersRef.current.delete(replyId);
        resolve();
      };
      replyWatchersRef.current.set(replyId, stopWatching);
      unsubscribe = subscribeReply(replyId, (snapshot) => {
        if (snapshot.status === "streaming") {
          latest = snapshot.text;
          flusher.schedule();
          return;
        }
        // Settled: the text, the "⚠️ …" error line, or nothing (stopped before its first word).
        const content = settledReplyContent(snapshot);
        setMessages((prev) =>
          content === null ? prev.filter((m) => m.id !== replyId) : prev.map((m) => (m.id === replyId ? { id: m.id, role: m.role, content } : m))
        );
        if (activeReplyIdRef.current === replyId) activeReplyIdRef.current = null;
        setIsTyping(false);
        stopWatching();
      });
    });
  }, []);

  const streamAssistantReply = useCallback(
    async (
      userText: string,
      historyForRequest: HistoryTurn[],
      attachments?: OutgoingAttachments,
      bypassCache?: boolean,
      requestMode?: AssistantMode
    ) => {
      const assistantId = generateId();
      // Pending until it settles — saved with the thread right away (see the save effect above).
      setMessages((prev) => [...prev, { id: assistantId, role: "assistant", content: "", pending: true }]);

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
        userId,
        {
          message: userText,
          history: historyForRequest,
          language,
          // The default answer style (no longer adjustable in the chip bar) +
          // the armed quick action; the server validates each against a
          // whitelist (lib/assistant-modes.ts).
          style: DEFAULT_ASSISTANT_PREFS.style,
          stepByStep: DEFAULT_ASSISTANT_PREFS.stepByStep,
          ...(requestMode ? { mode: requestMode } : {}),
          ...(attachments?.image ? { image: attachments.image } : {}),
          ...(attachments?.document ? { document: attachments.document } : {}),
          ...(attachments?.audio ? { audio: attachments.audio } : {}),
          ...(bypassCache ? { bypassCache: true } : {}),
        },
        replyCopy()
      );
      await watchReply(assistantId);
    },
    [language, userId, replyCopy, watchReply]
  );

  function stopGeneration() {
    haptic();
    if (activeReplyIdRef.current) stopReply(activeReplyIdRef.current);
  }

  /** A thread saved with its last reply still pending (the page was left mid-answer): pick it up — still arriving in this tab, or finished on the server. */
  function resumePendingReply(thread: ChatMessage[]) {
    const last = thread[thread.length - 1];
    if (!last || last.role !== "assistant" || !last.pending || activeReplyIdRef.current === last.id) return;
    resumeReply(last.id, userId, replyCopy(), last.content);
    void watchReply(last.id);
  }

  async function sendMessage(rawText: string) {
    const text = rawText.trim();
    if (pendingImage && !isTyping && !isAttachmentBusy) {
      const image = pendingImage;
      setPendingImage(null);
      haptic(10);
      await sendAttachmentMessage(encodeImageMessage({ dataUrl: image.dataUrl, fileName: image.fileName, caption: text }), text || DEFAULT_IMAGE_PROMPT, {
        image: { dataUrl: image.dataUrl, fileName: image.fileName },
      });
      return;
    }
    if (pendingAudio && !isTyping && !isAttachmentBusy) {
      const audio = pendingAudio;
      setPendingAudio(null);
      haptic(10);
      await sendAttachmentMessage(encodeAudioMessage({ fileName: audio.fileName, caption: text }), text || DEFAULT_AUDIO_PROMPT, { audio });
      return;
    }
    if (!text || isTyping || isAttachmentBusy) return;

    haptic(10);
    const sendMode = mode;
    const userMessage: ChatMessage = { id: generateId(), role: "user", content: text, ...(sendMode ? { mode: sendMode } : {}) };
    const historyForRequest = toHistoryTurns(messages);

    setMessages((prev) => [...prev, userMessage]);
    clearComposer();
    setMode(null); // an armed quick action applies to ONE message
    setIsAtBottom(true); // sending implies wanting to watch the reply arrive, even if scrolled up reading earlier context

    await streamAssistantReply(text, historyForRequest, undefined, undefined, sendMode ?? undefined);
  }

  /** Shared tail end of both attachment-send paths below: append the encoded envelope as a user message, clear the composer, and kick off the actual multimodal/document-augmented request. */
  async function sendAttachmentMessage(
    envelopeContent: string,
    outgoingText: string,
    attachments: OutgoingAttachments
  ) {
    const sendMode = mode;
    const userMessage: ChatMessage = { id: generateId(), role: "user", content: envelopeContent, ...(sendMode ? { mode: sendMode } : {}) };
    const historyForRequest = toHistoryTurns(messages);
    if (attachments.audio) rememberAudioClip(userMessage.id, attachments.audio);

    setMessages((prev) => [...prev, userMessage]);
    clearComposer();
    setMode(null);
    setIsAtBottom(true);

    await streamAssistantReply(outgoingText, historyForRequest, attachments, undefined, sendMode ?? undefined);
  }

  async function sendDocumentMessage(fileName: string, extractedText: string, path?: string) {
    if (isTyping || isAttachmentBusy) return;
    const caption = composerText().trim();
    const content = encodeDocumentMessage({ fileName, caption, extractedText, ...(path ? { path } : {}) });
    await sendAttachmentMessage(
      content,
      caption || `Voici le contenu du document "${fileName}" que je viens d'importer — aide-moi à le comprendre.`,
      { document: { fileName, text: extractedText, ...(path ? { path } : {}) } }
    );
  }

  /** Surfaces an attachment-pipeline failure (image unreadable, PDF extraction failed, upload rejected) using the exact same "⚠️ …" convention streamAssistantReply's own catch block already uses — reuses ChatBubble's existing amber error treatment instead of introducing a second error UI. */
  function pushSystemErrorMessage(text: string) {
    setMessages((prev) => [...prev, { id: generateId(), role: "assistant", content: `⚠️ ${text}` }]);
    setIsAtBottom(true);
  }

  async function handleImageFileChosen(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // reset so choosing the exact same file again still fires onChange
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      pushSystemErrorMessage("Ce fichier n'est pas une image valide.");
      return;
    }
    // Downsized client-side (~1568 px JPEG), then staged as a thumbnail above
    // the composer: the student adds a question and sends both together.
    setIsPreparingImage(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setPendingImage({ dataUrl, fileName: file.name || "image.jpg" });
      setPendingAudio(null); // one file per message
      composerRef.current?.focus();
    } catch (error) {
      pushSystemErrorMessage(error instanceof Error ? error.message : "Cette image n'a pas pu être lue.");
    } finally {
      setIsPreparingImage(false);
    }
  }

  /** "Importer un PDF" — direct-to-storage upload (lib/upload-client.ts), same officeparser-backed extraction pipeline as the rest of the app (see lib/document-extraction.ts) under the hood, just never routed through this Next.js server's own request body — that's what lets a large PDF attachment actually upload instead of hitting Vercel's ~4.5 MB request-body ceiling. */
  async function handlePdfFileChosen(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setIsAttachmentBusy(true);
    try {
      const uploaded = await uploadDocumentDirect(file);
      await sendDocumentMessage(file.name, uploaded.text, uploaded.path);
    } catch (error) {
      pushSystemErrorMessage(error instanceof Error ? error.message : "Impossible d'importer ce document.");
    } finally {
      setIsAttachmentBusy(false);
    }
  }

  /** "Importer un audio" — a voice note or a lecture clip, read here (2.5 MB max) and staged above the composer like an image; the model hears it directly. */
  async function handleAudioFileChosen(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const clip = await prepareCopilotAudio(file);
      setPendingAudio(clip);
      setPendingImage(null); // one file per message
      composerRef.current?.focus();
    } catch (error) {
      pushSystemErrorMessage(error instanceof Error ? error.message : "Cet audio n'a pas pu être lu.");
    }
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
    await streamAssistantReply(payload.message, historyForRequest, { image: payload.image, document: payload.document, audio: payload.audio }, true, precedingUser.mode);
    // streamAssistantReply is a plain function redefined every render (it
    // closes over `language`, which can change) — listing it here isn't
    // just satisfying the linter: omitting it was a real stale-closure bug,
    // since this callback's own empty deps meant it would keep calling
    // whichever streamAssistantReply existed at mount, forever using the
    // language active on the FIRST render even after the student switched.
  }, [streamAssistantReply]);

  const deleteMessage = useCallback((id: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  // One identity for the page's life (it still runs the latest regenerateResponse,
  // which changes on every render): the memoized bubbles hold.
  const regenerate = useStableCallback(regenerateResponse);

  /**
   * Send while Mode Tableau is armed: the question joins the thread and the
   * board opens; the lesson request starts inside this tap (no chat reply is
   * requested). The board disarms the composer: it applies to one message.
   */
  function sendTableauLesson(rawText: string) {
    const text = rawText.trim();
    if (!text || isTyping || isAttachmentBusy || isPreparingImage || tableau.isOpen) return;
    haptic(10);
    const userMessage: ChatMessage = { id: generateId(), role: "user", content: text, tableau: {} };
    const history = toHistoryTurns(messages);
    setMessages((prev) => [...prev, userMessage]);
    clearComposer();
    setPendingImage(null); // a lesson takes text only
    setPendingAudio(null);
    setTableauArmed(false);
    setIsAtBottom(true);
    tableau.launch(
      { question: text, surface: "dashboard", language, history, fixture: tableauFixtureFromUrl() },
      { userMessageId: userMessage.id, replyId: generateId() }
    );
  }

  /** The "+" entry: arms the composer — or opens the pro_tableau paywall (trial used: no request), or explains the daily cap. A second tap disarms. */
  function selectTableauEntry() {
    setIsAttachmentMenuOpen(false);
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
    setMode(null);
    setPendingImage(null); // typed or dictated text only
    setPendingAudio(null);
    setTableauArmed(true);
    tableau.prefetch();
    if (!isPhoneLayout) requestAnimationFrame(() => composerRef.current?.focus());
  }

  function handleSubmit() {
    const text = composerText();
    if (tableauArmed) {
      sendTableauLesson(text);
      return;
    }
    void sendMessage(text);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  }

  /**
   * Uploads the just-recorded clip to /api/assistant/transcribe and appends
   * the returned text onto whatever was already typed (dictationBaseRef —
   * same "append to existing composer content" contract the old
   * SpeechRecognition path had). Any failure (network, empty/silent clip,
   * rate limit, OpenRouter error) surfaces as a toast — the old path had
   * NO equivalent feedback at all, which was the core of the reported bug.
   */
  const transcribeRecording = useCallback(async (blob: Blob) => {
    if (blob.size === 0) {
      setIsTranscribing(false);
      return;
    }
    setIsTranscribing(true);
    try {
      const extension = blob.type.includes("ogg") ? "ogg" : blob.type.includes("mp4") ? "m4a" : blob.type.includes("wav") ? "wav" : "webm";
      const formData = new FormData();
      formData.append("file", blob, `dictation.${extension}`);

      const res = await fetch("/api/assistant/transcribe", { method: "POST", body: formData });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.success) {
        throw new Error(typeof data?.error === "string" ? data.error : "La transcription a échoué.");
      }

      const transcript = typeof data.text === "string" ? data.text.trim() : "";
      if (!transcript) {
        toast({
          variant: "error",
          title: "Rien entendu",
          description: "Aucune parole détectée dans l'enregistrement — réessaie en parlant un peu plus fort.",
        });
        return;
      }

      if (!isMountedRef.current) return;
      const base = dictationBaseRef.current.trim();
      const merged = base ? `${base} ${transcript}`.trim() : transcript;
      dictationBaseRef.current = merged;
      fillComposer(merged);
    } catch (error) {
      toast({
        variant: "error",
        title: "Transcription impossible",
        description: error instanceof Error ? error.message : "La dictée vocale a échoué. Réessaie.",
      });
    } finally {
      if (isMountedRef.current) setIsTranscribing(false);
    }
  }, [toast, fillComposer]);

  // Dictation records on the visit's one microphone (lib/voice/mic.ts): the
  // first tap asks for it, the next ones reuse it — no « Autoriser le micro ? »
  // on every tap any more (iOS, Firefox). ✓ transcribes the clip, × drops it.
  async function startDictation() {
    if (!micSupported || mediaRecorderRef.current || dictationStartingRef.current) return;
    dictationStartingRef.current = true;
    // The level meter's audio graph starts inside this tap (iOS keeps one created later suspended).
    sharedAudioContext();
    const base = composerText();
    setInput(base);
    try {
      let stream: MediaStream;
      try {
        stream = await acquireMic();
      } catch (error) {
        toast({ variant: "error", title: "Micro inaccessible", description: describeMicError(error) });
        return;
      }
      if (!isMountedRef.current) {
        releaseMic({ now: true });
        return;
      }
      try {
        const recorder = new MediaRecorder(stream);
        recordedChunksRef.current = [];
        dictationBaseRef.current = base;
        discardDictationRef.current = false;
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) recordedChunksRef.current.push(e.data);
        };
        recorder.onstop = () => {
          const mimeType = recorder.mimeType || "audio/webm";
          const blob = new Blob(recordedChunksRef.current, { type: mimeType });
          recordedChunksRef.current = [];
          mediaRecorderRef.current = null;
          recordingStreamRef.current = null;
          // Silent at once, closed after a few idle minutes — at once when the page is gone.
          releaseMic(isMountedRef.current ? undefined : { now: true });
          if (!isMountedRef.current) return;
          setRecordingStream(null);
          if (discardDictationRef.current) {
            discardDictationRef.current = false;
            return;
          }
          void transcribeRecording(blob);
        };
        recorder.start();
        mediaRecorderRef.current = recorder;
        recordingStreamRef.current = stream;
        setRecordingStream(stream);
        playChime("start");
        setIsListening(true);
      } catch (error) {
        mediaRecorderRef.current = null;
        recordingStreamRef.current = null;
        releaseMic();
        setIsListening(false);
        toast({ variant: "error", title: "Micro inaccessible", description: describeMicError(error) });
      }
    } finally {
      dictationStartingRef.current = false;
    }
  }

  /** ✓ — the clip is transcribed into the composer. */
  function stopDictation() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    playChime("stop");
    setIsListening(false);
  }

  /** × (or Escape) — the clip is dropped; what was typed stays. */
  function cancelDictation() {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    discardDictationRef.current = true;
    recorder.stop();
    setIsListening(false);
  }

  function toggleListening() {
    if (isListening) {
      stopDictation();
      return;
    }
    void startDictation();
  }

  // Desktop shortcut: Ctrl+M / Cmd+M starts dictation, the same keys stop and transcribe.
  const toggleListeningRef = useRef(toggleListening);
  toggleListeningRef.current = toggleListening;
  const cancelDictationRef = useRef(cancelDictation);
  cancelDictationRef.current = cancelDictation;
  const tableauOpen = tableau.isOpen;
  useEffect(() => {
    function handleShortcut(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape" && mediaRecorderRef.current?.state === "recording") {
        e.preventDefault();
        cancelDictationRef.current();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        // The board owns the microphone while it is open.
        if (!voiceModeOpen && !tableauOpen) toggleListeningRef.current();
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [voiceModeOpen, tableauOpen]);

  /** Voice mode: one spoken turn → same conversation as the chat; resolves with the assistant's reply text. */
  async function askFromVoice(text: string, onPartial?: (soFar: string) => void): Promise<string> {
    // Only a reply after this question counts (never the previous turn's, when this one fails before replying).
    const before = messagesRef.current.length;
    const reply = () => {
      const thread = messagesRef.current;
      const last = thread[thread.length - 1];
      return thread.length - 1 > before && last && last.role === "assistant" ? last.content.replace(/^⚠️\s*/, "") : "";
    };
    // Live Voice reads the reply while it streams (components/assistant/VoiceModeOverlay.tsx).
    const poll = onPartial
      ? window.setInterval(() => {
          const soFar = reply();
          if (soFar) onPartial(soFar);
        }, 200)
      : 0;
    try {
      await sendMessage(text);
    } finally {
      if (poll) window.clearInterval(poll);
    }
    // Let the last streamed chunk commit before reading the thread.
    await new Promise((resolve) => setTimeout(resolve, 60));
    return reply();
  }

  const canSend = (input.trim().length > 0 || pendingImage !== null || pendingAudio !== null) && !isTyping && !isAttachmentBusy;
  // The composer grows with the text up to ~30% of the visible height, then scrolls inside.
  const composerMaxHeight = Math.min(180, Math.max(96, Math.round((viewportBox?.height ?? 600) * 0.3)));
  const onComposerKeyDown = useStableCallback(handleKeyDown);
  const historyLabel =
    language === "en" ? (isHistoryOpen ? "Hide conversations" : "Show conversations") : isHistoryOpen ? "Masquer les conversations" : "Afficher les conversations";
  const activeAction = mode ? QUICK_ACTIONS.find((action) => action.mode === mode) : undefined;
  const composerPlaceholder = tableauArmed
    ? tTableau("armedPlaceholder", language)
    : activeAction
      ? tAssistant(activeAction.placeholder, language)
      : tAssistant("composerPlaceholder", language);

  function attachmentLabel(kind: AttachmentKind, fallback: string): string {
    if (kind === "audio") return language === "en" ? "Upload audio" : fallback;
    return kind === "image" ? tAssistant("attachImage", language) : kind === "camera" ? tAssistant("attachCamera", language) : fallback;
  }

  /** Closes the menu or sheet and opens the matching native picker — still inside the tap, as iOS requires. */
  function pickAttachment(kind: AttachmentKind) {
    setIsAttachmentMenuOpen(false);
    if (kind === "image") imageInputRef.current?.click();
    else if (kind === "camera") cameraInputRef.current?.click();
    else if (kind === "audio") audioInputRef.current?.click();
    else pdfInputRef.current?.click();
  }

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
      // .copilot-canvas (app/globals.css): the Copilot's own opaque
      // atmosphere — no aurora, mesh grid or video behind the conversation.
      // Below lg this full-screen surface paints it; from lg the shell paints
      // it behind everything (app/dashboard/(shell)/layout.tsx) and this
      // surface stays transparent, with no panel edge boxing the light in.
      className={cn(
        "flex w-full max-w-full overflow-hidden overscroll-none max-lg:copilot-canvas lg:h-full",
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
        onToggle={closeHistory}
        conversations={conversations}
        activeId={activeId}
        onSelect={onSelectConversation}
        onNewConversation={onNewConversation}
        onDelete={onDeleteConversation}
      />

      {/* The chat column. Its header (phones) and composer dock float OVER
          the thread, which dissolves before it reaches them
          (.copilot-thread-fade): their measured heights live here as
          --copilot-header-h / --copilot-composer-h (see the layout effect
          above), and the thread and empty state pad by exactly that much. */}
      <div ref={chatColumnRef} className="relative flex w-full min-w-0 max-w-full flex-1 flex-col overflow-hidden">
        {/* The living light rising from the composer — behind the welcome, the thread and the dock (CopilotParts). */}
        <CopilotAmbience variant={isEmpty ? "welcome" : "thread"} active={isTyping} />

        {/* Phone header — the shell hides its Topbar and bottom nav on this
            route below lg (see CHROMELESS_MOBILE_ROUTES), so this page owns
            the full screen and needs its own way back out. .copilot-topbar
            (app/globals.css) gives its buttons one 44 px pitch and its glyphs
            one size, stroke and tone, matched to the back chevron. */}
        <div
          ref={phoneHeaderRef}
          className="copilot-topbar absolute inset-x-0 top-0 z-20 flex items-center px-1.5 pb-3 pt-[calc(env(safe-area-inset-top)+0.375rem)] lg:hidden"
        >
          <Link
            href="/dashboard"
            aria-label="Retour au tableau de bord"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground transition-transform active:scale-90 active:bg-accent"
          >
            <ChevronLeft className="h-6 w-6" />
          </Link>
          {/* ≡ — the conversations slide in from the left (ConversationSidebar). */}
          <button
            type="button"
            data-tour="asst-history-phone"
            onClick={() => setIsHistoryOpen(true)}
            aria-label={historyLabel}
            aria-expanded={isHistoryOpen}
            className="flex shrink-0 items-center justify-center rounded-full text-foreground transition-transform active:scale-90"
          >
            <span className={COPILOT_MENU_DISC_CLASSES}>
              <Menu className="!h-5 !w-5" />
            </span>
          </button>
          <div className="min-w-0 flex-1 px-1">
            <p className="truncate text-[15.5px] font-semibold tracking-[-0.012em] text-foreground">{isEmpty ? "MedArt Copilot" : activeConversationTitle || "MedArt Copilot"}</p>
          </div>
          <button
            type="button"
            onClick={handleNewConversation}
            disabled={isEmpty}
            aria-label="Nouvelle conversation"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-transform active:scale-90 active:bg-accent disabled:opacity-40"
          >
            <SquarePen className="h-5 w-5" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 px-4 pt-3 max-lg:hidden sm:px-6">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={isHistoryOpen ? closeHistory : openHistory}
                aria-label={historyLabel}
                aria-expanded={isHistoryOpen}
                className="flex items-center justify-center rounded-full text-slate-800 transition-transform active:scale-90 dark:text-white/90"
              >
                <span className={cn(COPILOT_MENU_DISC_CLASSES, "hover:bg-black/[0.08] dark:hover:bg-white/[0.12]")}>
                  <Menu className="h-5 w-5" strokeWidth={2} />
                </span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{historyLabel}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggleDesktopSidebar}
                aria-label={isDesktopSidebarOpen ? tAssistant("collapseSidebar", language) : tAssistant("expandSidebar", language)}
                className="hidden h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:flex"
              >
                {isDesktopSidebarOpen ? <PanelLeftClose className="h-[18px] w-[18px]" /> : <PanelLeftOpen className="h-[18px] w-[18px]" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{isDesktopSidebarOpen ? tAssistant("collapseSidebar", language) : tAssistant("expandSidebar", language)}</TooltipContent>
          </Tooltip>
        </div>

        {isEmpty ? (
          <CopilotWelcome firstName={firstName} />
        ) : (
          // motion-swap: the thread rises in where the welcome screen was (its
          // AnimatePresence mounts with it, so the bubbles' own entrance is skipped).
          <div className="motion-swap relative min-h-0 w-full max-w-full flex-1">
            {/* The thread: overflow-x-hidden + overscroll-x-none + touch-action
                pan-y(+pinch-zoom) means a long token, a wide table or a stray
                horizontal swipe can never move the page sideways. Tables and
                code blocks scroll INSIDE their own wrappers instead. */}
            <div
              ref={scrollContainerRef}
              onScroll={handleScroll}
              data-copilot-inset
              className="copilot-thread-fade h-full w-full max-w-full overflow-y-auto overflow-x-hidden overscroll-none [-ms-overflow-style:none] [scrollbar-width:none] [touch-action:pan-y_pinch-zoom] [&::-webkit-scrollbar]:hidden"
            >
              <div
                data-copilot-inset
                className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-6 px-3 pb-[calc(var(--copilot-composer-h,0px)+2rem)] pt-[calc(var(--copilot-header-h,0px)+1rem)] sm:gap-7 sm:px-5 md:px-6 md:pb-[calc(var(--copilot-composer-h,0px)+2.5rem)] md:pt-[calc(var(--copilot-header-h,0px)+1.5rem)]"
              >
                <AssistantThread
                  messages={messages}
                  isTyping={isTyping}
                  onRefresh={regenerate}
                  onDelete={deleteMessage}
                  onEdit={editMessage}
                  onReplayTableau={tableau.replay}
                  scrollerRef={scrollContainerRef}
                  followRef={isAtBottomRef}
                />
                <div ref={bottomRef} />
              </div>
            </div>
          </div>
        )}

        {/* The composer dock: chips and hub float on the atmosphere itself —
            no bar behind them; the thread dissolves before it gets there
            (.copilot-thread-fade). Bottom safe-area only while the keyboard is
            CLOSED: with it open the home indicator is hidden under the
            keyboard, and keeping that inset is exactly the "awkward gap above
            the keyboard". */}
        <div
          ref={composerDockRef}
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 z-20 pt-4 lg:pb-6",
            keyboardOpen ? "pb-2" : "pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          )}
        >
          {/* Back to the latest message: a round arrow that surfaces once the student has scrolled away, filled blue while a reply is streaming (the moment missing it matters most). It rides on the dock, right above the composer whatever its height. Centred with inset-x-0 + mx-auto, not a translate: framer-motion owns its transform. */}
          <AnimatePresence>
            {!isEmpty && !isAtBottom && (
              <motion.button
                type="button"
                onClick={() => {
                  haptic();
                  scrollToBottom();
                }}
                aria-label={isTyping ? tAssistant("newResponseInProgress", language) : tAssistant("backToBottom", language)}
                initial={{ opacity: 0, y: 10, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.9 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className={cn(
                  "touch-target pointer-events-auto absolute inset-x-0 bottom-full z-10 mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border shadow-glass transition-colors dark:shadow-glass-dark",
                  isTyping
                    ? "border-sky-500/30 bg-sky-600 text-white hover:bg-sky-700"
                    : "border-black/[0.06] bg-white text-foreground hover:bg-slate-50 dark:border-white/10 dark:bg-[#16191d] dark:hover:bg-[#1b1f24]"
                )}
              >
                <ArrowDown strokeWidth={2} className="h-[18px] w-[18px]" />
              </motion.button>
            )}
          </AnimatePresence>
          <div className="mx-auto w-full max-w-[52rem]">
            <div className="px-3 sm:px-4">
              <div data-tour="asst-composer" className={COPILOT_HUB_CLASSES}>
                <AnimatePresence initial={false}>
                  {activeAction && (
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
                          <activeAction.icon className="h-3.5 w-3.5" />
                          {tAssistant(activeAction.label, language)}
                          <button
                            type="button"
                            onClick={() => setMode(null)}
                            aria-label={tAssistant("removeMode", language)}
                            className="touch-target relative flex h-5 w-5 items-center justify-center rounded-full transition-colors active:bg-white/25 hover:bg-white/20"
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

                {(pendingImage || isPreparingImage) && (
                  <div className="flex items-center gap-3 px-4 pt-3.5">
                    <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-border bg-muted">
                      {pendingImage ? (
                        // eslint-disable-next-line @next/next/no-img-element -- local data: URL preview
                        <img src={pendingImage.dataUrl} alt={pendingImage.fileName} className="h-full w-full object-cover" />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center">
                          <RefreshCw className="h-5 w-5 animate-spin text-muted-foreground" />
                        </span>
                      )}
                      {pendingImage && (
                        <button
                          type="button"
                          onClick={() => setPendingImage(null)}
                          aria-label="Retirer l'image"
                          className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white transition-colors hover:bg-black"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="min-w-0 text-xs text-muted-foreground">
                      {isPreparingImage ? "Préparation de l'image…" : "Image prête : ajoute ta question (ou envoie directement) pour une analyse médicale détaillée."}
                    </p>
                  </div>
                )}

                {pendingAudio && (
                  <div className="flex items-center gap-3 px-4 pt-3.5">
                    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-border bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                      <Headphones className="h-6 w-6" />
                      <button
                        type="button"
                        onClick={() => setPendingAudio(null)}
                        aria-label="Retirer l'audio"
                        className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white transition-colors hover:bg-black"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="min-w-0 text-xs text-muted-foreground">
                      <span className="block truncate font-medium text-foreground">{pendingAudio.fileName}</span>
                      Audio prêt : ajoute ta question (ou envoie directement), il sera écouté tel quel.
                    </p>
                  </div>
                )}

                <div className="flex w-full items-end gap-1.5 p-4">
                  <div className="relative shrink-0">
                    {isListening ? (
                      <button
                        type="button"
                        onClick={() => {
                          haptic();
                          cancelDictation();
                        }}
                        aria-label={language === "en" ? "Cancel dictation" : "Annuler la dictée"}
                        title={language === "en" ? "Cancel (Esc)" : "Annuler (Échap)"}
                        className="flex h-11 w-11 items-center justify-center rounded-full bg-black/[0.05] text-slate-700 transition-[transform,background-color] duration-150 hover:bg-black/[0.08] active:scale-90 dark:bg-white/[0.08] dark:text-white/85 dark:hover:bg-white/[0.12]"
                      >
                        <X strokeWidth={2.2} className="h-5 w-5" />
                      </button>
                    ) : (
                      <button
                        ref={attachmentButtonRef}
                        type="button"
                        data-tour="asst-attach"
                        onClick={() => {
                          haptic();
                          if (!isAttachmentMenuOpen) ensureTableauQuota();
                          setIsAttachmentMenuOpen((prev) => !prev);
                        }}
                        disabled={isAttachmentBusy}
                        aria-label={tAssistant("addAttachment", language)}
                        aria-expanded={isAttachmentMenuOpen}
                        className={cn(
                          "flex h-11 w-11 items-center justify-center rounded-full text-slate-800 transition-[transform,background-color,color] duration-150 active:scale-90 dark:text-white",
                          isAttachmentBusy ? "cursor-not-allowed opacity-40" : "hover:bg-black/[0.06] dark:hover:bg-white/[0.1]"
                        )}
                      >
                        {isAttachmentBusy ? (
                          <RefreshCw strokeWidth={2} className="h-6 w-6 animate-spin" />
                        ) : (
                          <Plus strokeWidth={2} className={cn("h-6 w-6 transition-transform duration-200", isAttachmentMenuOpen && "rotate-45")} />
                        )}
                      </button>
                    )}

                    {/* Hidden native file inputs, one per attachment kind (camera gets its own `capture` input rather than sharing the gallery one, matching the ChatRoom.tsx group-chat pattern this mirrors) — triggered programmatically from the menu items below. */}
                    <input ref={imageInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageFileChosen} />
                    <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleImageFileChosen} />
                    <input ref={pdfInputRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={handlePdfFileChosen} />
                    <input ref={audioInputRef} type="file" accept={COPILOT_AUDIO_ACCEPT} className="hidden" onChange={handleAudioFileChosen} />

                    {/* Desktop: a small popover above the button, opaque and quick (no blur
                        over the conversation, no staggered entrances). Phones and tablets
                        get the light bottom sheet below instead (CopilotSheet). */}
                    <AnimatePresence>
                      {isAttachmentMenuOpen && !isPhoneLayout && (
                        <motion.div
                          ref={attachmentMenuRef}
                          initial={{ opacity: 0, y: 8, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 6, scale: 0.98, transition: { duration: 0.1, ease: "easeIn" } }}
                          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                          style={{ transformOrigin: "bottom left" }}
                          className="absolute bottom-full left-0 z-50 mb-3 w-80 overflow-hidden rounded-3xl border border-black/[0.06] bg-white p-1.5 text-popover-foreground shadow-[0_24px_60px_-18px_rgba(15,23,42,0.35)] dark:border-white/10 dark:bg-[#14171b] dark:shadow-[0_28px_70px_-18px_rgba(0,0,0,0.85)]"
                        >
                          {ATTACHMENT_ITEMS.map(({ kind, icon: Icon, label }) => (
                            <button
                              key={kind}
                              type="button"
                              onClick={() => pickAttachment(kind)}
                              disabled={tableauArmed}
                              className="flex min-h-[60px] w-full cursor-pointer items-center gap-3 rounded-2xl px-2.5 text-left transition-colors hover:bg-sky-500/[0.08] focus-visible:bg-sky-500/[0.1] focus-visible:outline-none active:bg-sky-500/[0.14] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
                            >
                              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-[0_8px_18px_-8px_rgba(14,165,233,0.8)]">
                                <Icon className="h-5 w-5" strokeWidth={1.75} />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-[15px] font-medium text-foreground">{attachmentLabel(kind, label)}</span>
                                <span className="block truncate text-xs text-muted-foreground">{tableauArmed ? tTableau("attachmentsOff", language) : ATTACHMENT_HINTS[kind][language]}</span>
                              </span>
                            </button>
                          ))}
                          {/* Mode Tableau: its own entry, apart from the attachments (components/tableau). */}
                          <div aria-hidden="true" className="mx-3 my-1 h-px bg-black/[0.06] dark:bg-white/10" />
                          <button
                            type="button"
                            onClick={selectTableauEntry}
                            disabled={tableauEntry.disabled}
                            aria-pressed={tableauArmed}
                            className={cn(
                              "flex min-h-[60px] w-full cursor-pointer items-center gap-3 rounded-2xl px-2.5 text-left transition-colors hover:bg-sky-500/[0.08] focus-visible:bg-sky-500/[0.1] focus-visible:outline-none active:bg-sky-500/[0.14] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent",
                              tableauArmed && "bg-sky-500/[0.08]"
                            )}
                          >
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-[0_8px_18px_-8px_rgba(14,165,233,0.8)]">
                              <Presentation className="h-5 w-5" strokeWidth={1.75} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[15px] font-medium text-foreground">{tTableau("entry", language)}</span>
                              <span className="block truncate text-xs text-muted-foreground">{tableauEntry.badge ?? tTableau("entryHint", language)}</span>
                            </span>
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Phones and tablets: the same choices on a light bottom sheet that slides
                        up — no page scroll lock, no blur (CopilotSheet); drag down, tap
                        outside or ✕ to dismiss. */}
                    <CopilotSheet open={isAttachmentMenuOpen && isPhoneLayout} onOpenChange={setIsAttachmentMenuOpen} title={tAssistant("addAttachment", language)}>
                      <div className="grid grid-cols-2 gap-2.5 px-4 pb-3 pt-1">
                        {ATTACHMENT_ITEMS.map(({ kind, icon: Icon, label }) => (
                          <button
                            key={kind}
                            type="button"
                            onClick={() => pickAttachment(kind)}
                            disabled={tableauArmed}
                            className="flex min-h-[104px] flex-col items-center justify-center gap-2.5 rounded-[22px] bg-slate-50 px-2 text-center outline-none ring-1 ring-inset ring-black/[0.05] transition-[transform,background-color] duration-150 focus-visible:ring-2 focus-visible:ring-sky-400/60 active:scale-[0.97] active:bg-sky-500/[0.08] disabled:opacity-45 dark:bg-white/[0.045] dark:ring-white/[0.07]"
                          >
                            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-[0_10px_22px_-10px_rgba(14,165,233,0.85)]">
                              <Icon className="h-6 w-6" strokeWidth={1.75} />
                            </span>
                            <span className="text-[13px] font-semibold leading-tight text-foreground">{attachmentLabel(kind, label)}</span>
                          </button>
                        ))}
                      </div>
                      {/* Mode Tableau: its own entry under the attachments (components/tableau). */}
                      <div className="px-4 pb-2">
                        <button
                          type="button"
                          onClick={selectTableauEntry}
                          disabled={tableauEntry.disabled}
                          aria-pressed={tableauArmed}
                          className={cn(
                            "flex min-h-[68px] w-full items-center gap-3 rounded-[22px] bg-slate-50 px-3 text-left outline-none ring-1 ring-inset ring-black/[0.05] transition-[transform,background-color] duration-150 focus-visible:ring-2 focus-visible:ring-sky-400/60 active:scale-[0.98] active:bg-sky-500/[0.08] disabled:opacity-50 dark:bg-white/[0.045] dark:ring-white/[0.07]",
                            tableauArmed && "bg-sky-500/[0.08] ring-sky-500/40 dark:bg-sky-400/[0.08] dark:ring-sky-400/40"
                          )}
                        >
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-[0_10px_22px_-10px_rgba(14,165,233,0.85)]">
                              <Presentation className="h-6 w-6" strokeWidth={1.75} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[15px] font-semibold leading-tight text-foreground">{tTableau("entry", language)}</span>
                              <span className="mt-0.5 block truncate text-xs text-muted-foreground">{tableauEntry.badge ?? tTableau("entryHint", language)}</span>
                            </span>
                        </button>
                      </div>
                    </CopilotSheet>
                  </div>

                  {isListening ? (
                    <VoiceMeter stream={recordingStream} label={tAssistant("listening", language)} />
                  ) : (
                    // text-[16px] (never smaller): iOS Safari zooms the page when a
                    // field under 16px is focused. The field sizes itself to the
                    // text (CopilotComposerField); min-w-0 lets it shrink inside the
                    // row. dir="auto": Arabic or Darija reads right to left as typed.
                    <CopilotComposerField
                      ref={composerRef}
                      value={input}
                      onValueChange={setInput}
                      maxHeight={composerMaxHeight}
                      onKeyDown={onComposerKeyDown}
                      enterKeyHint="send"
                      dir="auto"
                      aria-label={tAssistant("composerPlaceholder", language)}
                      placeholder={composerPlaceholder}
                      className="scrollbar-hide min-h-[44px] min-w-0 flex-1 resize-none bg-transparent px-2 py-[10px] text-[16px] font-[450] leading-6 tracking-[-0.003em] text-foreground outline-none animate-in fade-in-0 placeholder:truncate placeholder:font-normal placeholder:text-slate-400 focus:ring-0 dark:placeholder:text-white/40"
                    />
                  )}

                  <button
                    type="button"
                    title={micSupported ? (isListening ? "Transcrire (Ctrl+M)" : "Dicter (Ctrl+M)") : undefined}
                    onClick={() => {
                      haptic();
                      toggleListening();
                    }}
                    disabled={!micSupported || isTranscribing}
                    aria-label={isListening ? tAssistant("stopDictation", language) : tAssistant("startDictation", language)}
                    className={cn(
                      "flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-[transform,background-color,color] duration-150 active:scale-90",
                      isListening
                        ? "bg-slate-900 text-white shadow-[0_10px_24px_-12px_rgba(15,23,42,0.7)] dark:bg-white dark:text-slate-900"
                        : "text-slate-800 hover:bg-black/[0.06] dark:text-white dark:hover:bg-white/[0.1]",
                      (!micSupported || isTranscribing) && "cursor-not-allowed opacity-40"
                    )}
                  >
                    {isTranscribing ? (
                      <RefreshCw strokeWidth={2} className="h-5 w-5 animate-spin" />
                    ) : isListening ? (
                      <Check strokeWidth={2.6} className="h-5 w-5" />
                    ) : (
                      <Mic strokeWidth={2} className="h-6 w-6" />
                    )}
                  </button>

                  {/* One fixed slot: voice mode while there's nothing to send, Send once there is, Stop while a reply streams. They swap in place (the old one leaves at once, so a fast second tap can never land on it), and the row never reflows. */}
                  <div className={cn("relative h-11 w-11 shrink-0", isListening && "hidden")}>
                    <AnimatePresence initial={false}>
                      {isTyping ? (
                        <motion.button
                          key="stop"
                          type="button"
                          onClick={stopGeneration}
                          initial={{ scale: 0.6, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                          whileTap={{ scale: 0.9 }}
                          aria-label={tAssistant("stopGeneration", language)}
                          className="absolute inset-0 flex items-center justify-center rounded-full bg-foreground text-background"
                        >
                          <Square className="h-[18px] w-[18px] fill-current" />
                        </motion.button>
                      ) : canSend && !isListening ? (
                        <motion.button
                          key="send"
                          type="button"
                          onClick={handleSubmit}
                          initial={{ scale: 0.6, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                          whileTap={{ scale: 0.9 }}
                          aria-label={tAssistant("sendMessage", language)}
                          className="absolute inset-0 flex items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-[0_8px_20px_-8px_rgba(14,165,233,0.75)]"
                        >
                          <ArrowUp strokeWidth={2.25} className="h-6 w-6" />
                        </motion.button>
                      ) : (
                        <motion.button
                          key="voice"
                          type="button"
                          onClick={() => {
                            haptic();
                            // Started inside the tap: iOS keeps an audio context created later suspended.
                            sharedAudioContext();
                            setVoiceModeOpen(true);
                          }}
                          disabled={!micSupported || isListening}
                          initial={{ scale: 0.6, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                          whileTap={{ scale: 0.9 }}
                          aria-label="Mode vocal"
                          title="Mode vocal (conversation à la voix)"
                          className="copilot-disc absolute inset-0 flex items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <AudioLines strokeWidth={2} className="h-6 w-6" />
                        </motion.button>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <VoiceModeOverlay open={voiceModeOpen} onClose={() => setVoiceModeOpen(false)} onAsk={askFromVoice} />
      {tableau.overlay}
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
  return isPhoneLayout && typeof document !== "undefined" ? createPortal(surface, document.body) : surface;
}
