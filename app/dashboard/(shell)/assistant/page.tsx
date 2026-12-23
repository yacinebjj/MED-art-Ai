"use client";

import {
  Suspense,
  lazy,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import "@/app/copilot-calm.css";
import { ArrowDown, ArrowUp, ChevronLeft, FileText, Headphones, Loader2, Menu, Mic, AudioLines, PanelLeftClose, PanelLeftOpen, Plus, Presentation, Square, SquarePen, X } from "@/components/assistant/CopilotIcons";
import dynamic from "next/dynamic";

import { playChime } from "@/lib/voice/chime";
import { acquireMic, closeMicNow, releaseMic, sharedAudioContext, takeMicTip } from "@/lib/voice/mic";
import { DICTATION_MAX_SECONDS, DICTATION_MIN_MS, createDictationRecorder, transcribeDictationClip } from "@/lib/voice/dictation";
import { spokenLanguageFor, type SpokenClip } from "@/lib/voice/spoken-language";

// The voice studio is its own chunk — only downloaded when voice mode opens.
const VoiceModeOverlay = dynamic(() => import("@/components/assistant/VoiceModeOverlay").then((m) => m.VoiceModeOverlay), { ssr: false });

// The answer renderer (react-markdown, remark/rehype, code highlighting: about 70 KB over the network) is its own
// chunk too. The dashboard prefetches this page for its dock, so every dashboard visit used to download and parse
// it; this page now starts loading it as soon as it mounts, alongside the conversation history (AssistantPage).
const loadReply = () => import("@/components/assistant/calm/CalmReply");
const LazyReply = lazy(() => loadReply().then((m) => ({ default: m.CalmReply })));
function Reply(props: ComponentPropsWithoutRef<typeof CalmReplyComponent>) {
  return (
    <Suspense fallback={null}>
      <LazyReply {...props} />
    </Suspense>
  );
}
import { cn } from "@/lib/utils";
import { generateId } from "@/lib/generate-id";
import { copilotAttachmentImages, type CopilotImage, type CopilotMessageAttachment } from "@/lib/copilot-attachments";
import { useCopilotAttachments, type CopilotPickKind, type CopilotTakenAttachments } from "@/hooks/useCopilotAttachments";
import { CopilotAttachmentTray, CopilotSentFiles } from "@/components/assistant/CopilotAttachmentTray";
import { COPILOT_POPOVER_CLASSES, CopilotAttachTiles, CopilotFilePickers, CopilotMenuRows, type CopilotFilePickersHandle } from "@/components/assistant/CopilotAttachMenu";
import { haptic } from "@/lib/haptics";
import { DEFAULT_ASSISTANT_PREFS, type AssistantMode } from "@/lib/assistant-modes";
import { useSidebarState } from "@/providers/SidebarProvider";
import { useLanguage } from "@/providers/LanguageProvider";
import { tAssistant } from "@/lib/translations/assistant";
import { COPILOT_MESSAGE_MAX_CHARS } from "@/lib/chat-constants";
import { useAuth } from "@/providers/AuthProvider";
import { useAssistantConversations, type ChatMessage, type ReplyPrep } from "@/hooks/useAssistantConversations";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { stopSpeaking } from "@/hooks/useSpeechSynthesis";
import { useVisualViewportBox } from "@/hooks/useVisualViewportBox";
import { useStableCallback } from "@/hooks/useStableCallback";
import { ConversationSidebar } from "@/components/assistant/ConversationSidebar";
import { CopilotLengthCounter, dockFloor, publishCopilotInsets } from "@/components/assistant/CopilotParts";
import { CopilotComposerField, useComposerShape, visibleComposerMaxHeight, type CopilotComposerFieldHandle } from "@/components/assistant/CopilotComposerField";
import { CopilotSheet } from "@/components/assistant/CopilotSheet";
import { useThreadWindow } from "@/hooks/useThreadWindow";
import { displayFirstName } from "@/lib/display-name";
import { UserMessageBubble } from "@/components/assistant/UserMessageBubble";
import { QUICK_ACTIONS } from "@/components/assistant/QuickActionBar";
import { CalmHome } from "@/components/assistant/calm/CalmHome";
import type { CalmReply as CalmReplyComponent } from "@/components/assistant/calm/CalmReply";
import { useAnchoredThread } from "@/components/assistant/calm/useAnchoredThread";
import { useFittingText } from "@/components/assistant/calm/useFittingText";
import { useTouchLight } from "@/components/assistant/calm/useTouchLight";
import { VoiceMeter } from "@/components/assistant/VoiceMeter";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip";
import { useToast } from "@/components/ui/Toast";
import { ASSISTANT_PREFILL_KEY } from "@/lib/dashboard/assistant-prefill";
import { useTourBlocker } from "@/lib/onboarding/onboarding-context";
import { dominantDirection } from "@/lib/text-direction";
import { replyLanguage } from "@/lib/reply-language";
import { compactHistoryForUpload } from "@/lib/chat-history";
import { forgetReply, getReplyMarks, getReplySnapshot, resumeReply, settledReplyContent, startReply, stopReply, subscribeReply, type ReplyCopy } from "@/lib/copilot-reply-runner";
import { createStreamFlusher } from "@/lib/stream-flush";
import { usePaywall } from "@/components/billing/PaywallProvider";
import { TableauChip } from "@/components/tableau/TableauChip";
import { CALM_WORDS } from "@/lib/translations/copilot-calm";
import { hasCachedLesson, type TableauSession } from "@/components/tableau/session";
import { tableauEntryView, useTableauQuota } from "@/components/tableau/useTableauQuota";
import { tableauFixtureFromUrl, useTableauLauncher } from "@/components/tableau/useTableauLauncher";
import { buildNarrationMarkdown } from "@/lib/ai/tableau/narration";
import { onMediaQueryChange } from "@/lib/media-query";
import { tTableau } from "@/lib/translations/tableau";

interface HistoryTurn {
  role: "user" | "assistant";
  content: string;
}

/** The student's own message: one neutral bubble, whatever it carries. */
const Question = memo(function Question({
  message,
  rise,
  onEdit,
}: {
  message: ChatMessage;
  /** Sent while the thread was open: it rises in. A saved one is simply there. */
  rise: boolean;
  /** « Modifier » in a sent message's menu: its text back in the composer. */
  onEdit: (text: string) => void;
}) {
  const { language } = useLanguage();
  // An image/document attachment is stored as a small JSON envelope inside
  // `content` (see decodeAttachmentEnvelope below) — decoded back into an
  // actual thumbnail/file chip instead of showing the raw JSON string.
  const attachment = decodeAttachmentEnvelope(message.content);
  const action = message.mode ? QUICK_ACTIONS.find((candidate) => candidate.mode === message.mode) : undefined;
  const text = attachment ? (attachment.caption ?? "") : message.content;
  return (
    <div data-message-id={message.id} data-ask="" data-rise={rise ? "" : undefined} className="calm-ask">
      {action && (
        <span className="calm-tag">
          <action.icon />
          {tAssistant(action.label, language)}
        </span>
      )}
      {message.tableau && !action && (
        <span className="calm-tag">
          <Presentation />
          {tTableau("entry", language)}
        </span>
      )}
      {attachment?.kind === IMAGE_ENVELOPE_KIND && (
        // eslint-disable-next-line @next/next/no-img-element -- data: URL from the chat envelope; next/image cannot optimise it
        <img src={attachment.dataUrl} alt={attachment.fileName ?? "Image envoyée"} className="calm-sent-image" />
      )}
      {(attachment?.kind === DOCUMENT_ENVELOPE_KIND || attachment?.kind === AUDIO_ENVELOPE_KIND) && (
        <div className="calm-sent-file">
          {attachment.kind === DOCUMENT_ENVELOPE_KIND ? <FileText /> : <Headphones />}
          <span>{attachment.fileName}</span>
        </div>
      )}
      {attachment?.kind === FILES_ENVELOPE_KIND && <SentFiles envelope={attachment} />}
      {(!attachment || attachment.caption) && (
        // A message in Arabic/Darija reads right-to-left (dominantDirection);
        // a tap opens its menu — copy, edit (components/assistant/UserMessageBubble.tsx).
        <UserMessageBubble text={text} dir={dominantDirection(text) ?? "auto"} onEdit={onEdit} />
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
/** Quick actions whose replies get no topic pictures — as app/api/dashboard-assistant's NO_IMAGE_MODES: a picture could give the answer away. */
const NO_TOPIC_IMAGE_MODES: ReadonlySet<AssistantMode | undefined> = new Set<AssistantMode | undefined>(["mcq", "flashcards", "clinical_case"]);

interface Exchange {
  key: string;
  question: ChatMessage | null;
  replies: ChatMessage[];
}

const AssistantThread = memo(function AssistantThread({
  messages,
  isTyping,
  risingId,
  onAsk,
  onKeep,
  onRefresh,
  onDelete,
  onEdit,
  onReplayTableau,
  scrollerRef,
  onGrownAbove,
}: {
  messages: ChatMessage[];
  isTyping: boolean;
  /** The question just sent, the only one that moves in. */
  risingId: string | null;
  onAsk: (text: string, mode?: AssistantMode) => void;
  onKeep: (text: string, question: string | null) => Promise<boolean>;
  onRefresh: (id: string) => void;
  onDelete: (id: string) => void;
  onEdit: (text: string) => void;
  onReplayTableau?: (key: string) => void;
  scrollerRef: RefObject<HTMLDivElement>;
  /** Older messages were mounted above: a page held in place is held there again. */
  onGrownAbove: () => void;
}) {
  const { from: mounted } = useThreadWindow(messages);
  // Never an answer cut from its question.
  let from = mounted;
  while (from > 0 && messages[from]?.role === "assistant") from--;

  const exchanges = useMemo(() => {
    const list: Exchange[] = [];
    for (const message of messages.slice(from)) {
      if (message.role === "user") list.push({ key: message.id, question: message, replies: [] });
      else if (list.length === 0) list.push({ key: message.id, question: null, replies: [message] });
      else list[list.length - 1].replies.push(message);
    }
    return list;
  }, [messages, from]);

  const firstId = messages[0]?.id ?? null;
  const measureRef = useRef({ firstId, from, height: 0 });
  useLayoutEffect(() => {
    const thread = scrollerRef.current;
    const previous = measureRef.current;
    if (thread && previous.firstId === firstId && from < previous.from) {
      if (!hasNativeScrollAnchoring()) thread.scrollTop += thread.scrollHeight - previous.height;
      onGrownAbove();
    }
    // Read only while messages are still to come in above, where the browser doesn't hold the page itself: this runs at every arrival of words, and reading the height lays the whole page out.
    measureRef.current = { firstId, from, height: from > 0 && !hasNativeScrollAnchoring() ? (thread?.scrollHeight ?? 0) : 0 };
  });

  const last = messages[messages.length - 1];
  return (
    <>
      {exchanges.map((exchange) => {
        const { question, replies } = exchange;
        const questionText = question ? questionTextFor(question) : null;
        return (
          <section key={exchange.key} data-exchange={questionText?.replace(/\s+/g, " ").slice(0, 90) ?? ""} className="calm-exchange">
            {question && <Question message={question} rise={question.id === risingId} onEdit={onEdit} />}
            {replies.map((message) => {
              const replayKey = message.tableau?.replayKey;
              return (
                <Reply
                  key={message.id}
                  message={message}
                  questionText={questionText}
                  questionMode={question?.mode}
                  // Its topic pictures — not after a QCM, flashcards or clinical case, nor under a board lesson.
                  illustrate={!message.tableau && !NO_TOPIC_IMAGE_MODES.has(question?.mode)}
                  isStreaming={isTyping && message === last}
                  isLatest={message === last}
                  canAsk={!isTyping}
                  onAsk={onAsk}
                  onKeep={onKeep}
                  onRefresh={onRefresh}
                  onDelete={onDelete}
                  onReplayTableau={onReplayTableau && replayKey && hasCachedLesson(replayKey) ? () => onReplayTableau(replayKey) : undefined}
                />
              );
            })}
          </section>
        );
      })}
    </>
  );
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

/** A sent message's files in its bubble: the photos as a tight grid, then the PDF or the audio clip. */
function SentFiles({ envelope }: { envelope: FilesAttachmentEnvelope }) {
  const images = useMemo(() => (envelope.images ?? []).map((image) => ({ src: image.thumb, fileName: image.fileName })), [envelope.images]);
  const file = envelope.document ? { kind: "pdf" as const, name: envelope.document.fileName } : envelope.audio ? { kind: "audio" as const, name: envelope.audio.fileName } : undefined;
  return <CopilotSentFiles images={images} file={file} />;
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

// The one-image, one-document and one-audio envelopes above stay readable:
// conversations saved before the multi-file tray (2026-12-15) still hold
// them, and « Régénérer » rebuilds their request (buildOutgoingPayload). The
// image envelope in particular is kept for messages a student sent
// before this switch, still sitting in their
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

/** A reply once settled: its text, and what its preparation really was (« Comment c'est préparé ») with the time its first word took. */
function settledMessage(message: ChatMessage, content: string, marks = getReplyMarks(message.id)): ChatMessage {
  const firstWordMs = marks?.firstWordAt === undefined ? undefined : marks.firstWordAt - marks.startedAt;
  return {
    id: message.id,
    role: message.role,
    content,
    ...(message.prep ? { prep: firstWordMs === undefined ? message.prep : { ...message.prep, firstWordMs } } : {}),
  };
}

export default function AssistantPage() {
  // The answer renderer's chunk (see Reply above): fetched now, ready before the first reply.
  useEffect(() => {
    loadReply().catch(() => undefined);
  }, []);
  const { isDesktopSidebarOpen, toggleDesktopSidebar } = useSidebarState();
  const { language } = useLanguage();
  const auth = useAuth() ?? {};
  const { conversations, activeId, hydrated, saveMessages, startNewConversation, selectConversation, deleteConversation, restoreConversation } =
    useAssistantConversations(auth.user?.id ?? null);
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
  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const [isAttachmentMenuOpen, setIsAttachmentMenuOpen] = useState(false);
  const { toast } = useToast();
  // The files staged in the composer (up to five photos, a PDF, or an audio
  // clip — hooks/useCopilotAttachments.ts, shared with the Workspace): sending
  // waits while one is still being prepared.
  const attachments = useCopilotAttachments((title, description) => toast({ variant: "error", title, description }));
  const attachmentsPreparing = attachments.preparing;
  // Starts closed everywhere (SSR-safe default, matches the server-rendered
  // markup) — below lg the history rail is a mobile drawer that must never
  // cover the chat on first paint. The effect below flips it open on desktop
  // right after mount, once `window.matchMedia` is actually available.
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  // False until the effect below has read the breakpoint: meanwhile the rail
  // holds its desktop column open in CSS alone (lg+), so the server-rendered
  // page already has the column's final width and nothing shifts on load.
  const [historyKnown, setHistoryKnown] = useState(false);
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

  // The composer (CopilotComposerField) holds the text being typed; `input` is
  // the page's copy, updated as a transition — it can be a frame behind.
  const composerRef = useRef<CopilotComposerFieldHandle>(null);
  // The pill keeps one row while the text holds on one line (the field reports it) and no file is attached.
  const [composerMultiline, setComposerMultiline] = useState(false);
  const composerShape = useComposerShape(composerMultiline, attachments.items.length > 0, composerRef);
  // The bar itself: its light under the finger, and the room its placeholder has.
  const [composerHub, setComposerHub] = useState<HTMLDivElement | null>(null);
  const setShapeHub = composerShape.hubRef;
  const hubRef = useCallback(
    (node: HTMLDivElement | null) => {
      setShapeHub(node);
      setComposerHub(node);
    },
    [setShapeHub]
  );
  useTouchLight(composerHub);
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
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // The glass header (phones) and composer dock float over the thread; the
  // chat column publishes their measured heights (layout effect below).
  const chatColumnRef = useRef<HTMLDivElement>(null);
  const phoneHeaderRef = useRef<HTMLDivElement>(null);
  const composerDockRef = useRef<HTMLDivElement>(null);
  /** The question just sent: it rises in. */
  const sentIdRef = useRef<string | null>(null);
  // MediaRecorder-based dictation (replaces the old browser SpeechRecognition
  // path, which silently died whenever the browser's remote recognition
  // service was unreachable post-permission — see toggleListening below).
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const dictationBaseRef = useRef("");
  // The clips that landed in the composer, each with the language it was spoken in (lib/voice/spoken-language.ts).
  const spokenClipsRef = useRef<SpokenClip[]>([]);
  const dictationStartedAtRef = useRef(0);
  /** Stops a clip at DICTATION_MAX_SECONDS. */
  const dictationLimitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const filePickersRef = useRef<CopilotFilePickersHandle>(null);
  // « Envoyer » on the recording row: the clip is transcribed, then sent at once.
  const sendAfterDictationRef = useRef(false);
  const submitRef = useRef<() => void>(() => undefined);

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
  // Menus and sheets open outside this page's own box: they read the calm look from <html>.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-copilot-calm", "");
    return () => root.removeAttribute("data-copilot-calm");
  }, []);
  // No guided tour opens over a loading history, a reply, a dictation, voice mode, an attachment or the phone keyboard.
  useTourBlocker(!hydrated || isTyping || isListening || isTranscribing || voiceModeOpen || attachmentsPreparing || keyboardOpen || tableau.isOpen);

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
    setHistoryKnown(true);
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia("(min-width: 1024px)");
    setIsHistoryOpen(mql.matches);
    return onMediaQueryChange(mql, () => setIsHistoryOpen(mql.matches));
  }, []);

  // The page never moves by itself (components/assistant/calm/useAnchoredThread.ts):
  // a question goes to the top once, its answer is written under it, and the
  // student's first scroll takes over.
  const anchored = useAnchoredThread(scrollContainerRef, {
    mounted: !isEmpty,
    revision: `${messages.length}:${messages[messages.length - 1]?.id ?? ""}`,
  });
  const refitThread = anchored.refit;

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
      publishCopilotInsets(column, header?.offsetHeight ?? 0, dock?.offsetHeight ?? 0, dockFloor(dock));
      refitThread();
    };
    publish();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(publish);
    if (header) observer.observe(header);
    if (dock) observer.observe(dock, { box: "border-box" }); // its padding moves with the keyboard
    return () => observer.disconnect();
  }, [isPhoneLayout, isEmpty, refitThread]);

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
    // Escape closes it too, as any dialog (the + button gets the focus back).
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      setIsAttachmentMenuOpen(false);
      attachmentButtonRef.current?.focus();
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isAttachmentMenuOpen, isPhoneLayout]);

  useEffect(() => {
    if (!hydrated || !activeId) return;
    const active = conversations.find((c) => c.id === activeId);
    if (active) openThread(active.messages);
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
      replyWatchersRef.current.get(replyId)?.();
      activeReplyIdRef.current = null;
      const content = snapshot ? settledReplyContent(snapshot.status === "streaming" ? { ...snapshot, status: "stopped" } : snapshot) : null;
      const thread = messagesRef.current;
      saveMessages(content === null ? thread.filter((m) => m.id !== replyId) : thread.map((m) => (m.id === replyId ? settledMessage(m, content, marks) : m)));
      setIsTyping(false);
    }
    setMode(null);
    setTableauArmed(false);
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
          content === null ? prev.filter((m) => m.id !== replyId) : prev.map((m) => (m.id === replyId ? settledMessage(m, content) : m))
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
      // Dictated, and still the dictation: the reply is locked to the language it was spoken in.
      const spokenLanguage = spokenLanguageFor(userText, spokenClipsRef.current);
      spokenClipsRef.current = [];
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
          ...(attachments?.images?.length ? { images: attachments.images } : {}),
          ...(attachments?.document ? { document: attachments.document } : {}),
          ...(attachments?.audio ? { audio: attachments.audio } : {}),
          ...(bypassCache ? { bypassCache: true } : {}),
          ...(spokenLanguage ? { spokenLanguage } : {}),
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

  /** `direct`: a next step tapped under a reply — what is being written, attached or armed in the composer stays there. */
  async function sendMessage(rawText: string, direct?: { mode?: AssistantMode }) {
    const text = rawText.trim();
    if (isTyping || (!direct && attachmentsPreparing)) return;
    // The staged files leave with this message (the tray empties).
    const taken = !direct && attachments.hasReady ? attachments.take() : null;
    if (taken) {
      haptic(10);
      await sendAttachmentMessage(
        encodeFilesMessage(taken, text),
        text || defaultFilesPrompt({ images: taken.images.length, pdf: taken.pdf?.fileName, audio: Boolean(taken.audio) }),
        taken.attachment
      );
      return;
    }
    if (!text) return;

    haptic(10);
    const sendMode = direct ? (direct.mode ?? null) : mode;
    const userMessage: ChatMessage = { id: generateId(), role: "user", content: text, ...(sendMode ? { mode: sendMode } : {}) };
    const historyForRequest = toHistoryTurns(messages);

    sentIdRef.current = userMessage.id;
    anchored.anchorNext(); // the question goes to the top of the screen, once
    setMessages((prev) => [...prev, userMessage]);
    if (!direct) {
      clearComposer();
      setMode(null); // an armed quick action applies to ONE message
    }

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
    const images = copilotAttachmentImages(attachments);
    if (images.length > 0) rememberImages(userMessage.id, images);

    sentIdRef.current = userMessage.id;
    anchored.anchorNext();
    setMessages((prev) => [...prev, userMessage]);
    clearComposer();
    setMode(null);

    await streamAssistantReply(outgoingText, historyForRequest, attachments, undefined, sendMode ?? undefined);
  }



  /** A "+" tile: the matching native picker opens inside the tap (iOS requires it), and the menu closes. */
  function pickFiles(kind: CopilotPickKind) {
    setIsAttachmentMenuOpen(false);
    filePickersRef.current?.open(kind);
  }

  /** Picked files join the composer's tray; the student adds a question and sends them together. */
  function handlePickedFiles(files: File[]) {
    attachments.add(files);
    if (!isPhoneLayout) composerRef.current?.focus();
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
    await streamAssistantReply(payload.message, historyForRequest, { image: payload.image, images: payload.images, document: payload.document, audio: payload.audio }, true, precedingUser.mode);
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

  /** « Garder »: a trap, in the student's notes, filed with the others by its title. */
  const keepTrap = useStableCallback(async (text: string, question: string | null): Promise<boolean> => {
    const subject = (question ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    const words = CALM_WORDS[language];
    try {
      const response = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: subject ? `${words.trapsTitle} · ${subject}` : words.trapsTitle, content: `<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>` }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data?.error);
      toast({ variant: "success", title: words.trapKept, description: words.trapKeptWhere });
      return true;
    } catch (error) {
      toast({ variant: "error", title: tAssistant("noteSaveFailed", language), description: error instanceof Error && error.message ? error.message : undefined });
      return false;
    }
  });

  /**
   * Send while Mode Tableau is armed: the question joins the thread and the
   * board opens; the lesson request starts inside this tap (no chat reply is
   * requested). The board disarms the composer: it applies to one message.
   */
  function sendTableauLesson(rawText: string) {
    const text = rawText.trim();
    if (!text || isTyping || attachmentsPreparing || tableau.isOpen) return;
    haptic(10);
    const userMessage: ChatMessage = { id: generateId(), role: "user", content: text, tableau: {} };
    const history = toHistoryTurns(messages);
    sentIdRef.current = userMessage.id;
    anchored.anchorNext();
    setMessages((prev) => [...prev, userMessage]);
    clearComposer();
    attachments.clear(); // a lesson takes text only
    setTableauArmed(false);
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
    attachments.clear(); // typed or dictated text only
    setTableauArmed(true);
    tableau.prefetch();
    if (!isPhoneLayout) requestAnimationFrame(() => composerRef.current?.focus());
  }

  function handleSubmit() {
    const text = composerText();
    if (text.length > COPILOT_MESSAGE_MAX_CHARS) {
      toast({ variant: "error", title: tAssistant("messageTooLong", language), description: tAssistant("messageTooLongHint", language) });
      return;
    }
    if (tableauArmed) {
      sendTableauLesson(text);
      return;
    }
    void sendMessage(text);
  }

  /**
   * Uploads the just-recorded clip to /api/assistant/transcribe and appends
   * the returned text onto whatever was already typed (dictationBaseRef —
   * same "append to existing composer content" contract the old
   * SpeechRecognition path had), with the language it was spoken in
   * (spokenClipsRef). A clip with nothing audible leaves the composer as it
   * was; any failure (network, rate limit, every engine down) surfaces as a
   * toast — the old path had NO equivalent feedback at all.
   */
  const transcribeRecording = useCallback(async (blob: Blob) => {
    // Send (instead of Stop) while dictating: the clip is sent as soon as it is text.
    const sendAfter = sendAfterDictationRef.current;
    sendAfterDictationRef.current = false;
    if (blob.size === 0) {
      setIsTranscribing(false);
      return;
    }
    setIsTranscribing(true);
    try {
      const { text: transcript, language: spokenLanguage } = await transcribeDictationClip(blob);
      // Silence or noise only: the composer stays as it was, without a word.
      if (!transcript || !isMountedRef.current) return;
      if (spokenLanguage) spokenClipsRef.current.push({ text: transcript, language: spokenLanguage });
      const base = dictationBaseRef.current.trim();
      const merged = base ? `${base} ${transcript}`.trim() : transcript;
      dictationBaseRef.current = merged;
      fillComposer(merged);
      if (sendAfter) requestAnimationFrame(() => submitRef.current());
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
  // on every tap any more (iOS, Firefox). Stop transcribes the clip into the
  // composer, Send transcribes and sends it, Escape drops it.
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
      const tip = takeMicTip(language);
      if (tip) toast({ variant: "info", title: tip.title, description: tip.description });
      try {
        const recorder = createDictationRecorder(stream);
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
          if (dictationLimitRef.current) clearTimeout(dictationLimitRef.current);
          // Escape, or an accidental tap: dropped, never transcribed.
          if (discardDictationRef.current || Date.now() - dictationStartedAtRef.current < DICTATION_MIN_MS) {
            discardDictationRef.current = false;
            sendAfterDictationRef.current = false;
            return;
          }
          void transcribeRecording(blob);
        };
        recorder.start();
        dictationStartedAtRef.current = Date.now();
        // A question this long stops by itself and is transcribed.
        dictationLimitRef.current = setTimeout(() => {
          if (mediaRecorderRef.current === recorder && recorder.state === "recording") stopDictation();
        }, DICTATION_MAX_SECONDS * 1000);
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

  /** Stop — the clip is transcribed into the composer. */
  function stopDictation() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    playChime("stop");
    setIsListening(false);
  }

  /** Send while dictating — the clip is transcribed, then sent as it is. */
  function sendDictation() {
    sendAfterDictationRef.current = mediaRecorderRef.current?.state === "recording";
    stopDictation();
  }

  /** Escape — the clip is dropped; what was typed stays. */
  function cancelDictation() {
    sendAfterDictationRef.current = false;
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

  // Over the limit the send button stays: tapping it says why (handleSubmit), the red counter shows by how much.
  const canSend = (input.trim().length > 0 || attachments.hasReady) && !isTyping && !attachmentsPreparing;
  submitRef.current = handleSubmit;
  // Enter on a computer, Ctrl/⌘+Enter anywhere (CopilotComposerField); a phone's Return writes a new line.
  const onComposerSubmit = useStableCallback(handleSubmit);
  const historyLabel =
    language === "en" ? (isHistoryOpen ? "Hide conversations" : "Show conversations") : isHistoryOpen ? "Masquer les conversations" : "Afficher les conversations";
  const activeAction = mode ? QUICK_ACTIONS.find((action) => action.mode === mode) : undefined;
  // Never cut: the longest of these that holds on one line in the field, in the language of the conversation.
  const lastQuestion = [...messages].reverse().find((message) => message.role === "user");
  const threadLanguage = lastQuestion ? replyLanguage(questionTextFor(lastQuestion), language) : language;
  const arabicThread = threadLanguage === "ar";
  const shortPlaceholder = language === "en" ? "Your question…" : "Ta question…";
  const placeholders = tableauArmed
    ? [tTableau("armedPlaceholder", language), shortPlaceholder]
    : activeAction
      ? [tAssistant(activeAction.placeholder, language), language === "en" ? "Your topic…" : "Ton sujet…"]
      : { fr: ["Demande au Copilot…", "Ta question…"], en: ["Ask the Copilot…", "Your question…"], ar: ["اكتب سؤالك هنا…", "سؤالك…"] }[threadLanguage];
  const composerPlaceholder = useFittingText(composerHub, placeholders, !isListening);
  // The question being read stays named in the header; the last one keeps its words while it fades out.
  const shownTitleRef = useRef("");
  if (anchored.title) shownTitleRef.current = anchored.title;
  const threadTitle = (
    <span className="calm-title" dir="auto" data-on={anchored.title ? "" : undefined} aria-hidden={!anchored.title}>
      {shownTitleRef.current}
    </span>
  );

  // The "+" (Gemini's format, components/assistant/CopilotAttachMenu.tsx):
  // the quick-action tiles, then Mode Tableau as a full-width row with its
  // count. Mode Tableau armed means a written-only question: the tiles rest.
  const attachMenuBody = (
    <>
      <CopilotAttachTiles onPick={pickFiles} language={language} disabled={tableauArmed} disabledHint={tTableau("attachmentsOff", language)} />
      <CopilotMenuRows
        rows={[
          {
            id: "tableau",
            icon: Presentation,
            label: tTableau("entry", language),
            hint: tableauEntry.badge ?? tTableau("entryHint", language),
            onSelect: selectTableauEntry,
            disabled: tableauEntry.disabled,
            active: tableauArmed,
          },
        ]}
      />
    </>
  );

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

      {/* The chat column. Its header (phones) and composer dock float OVER
          the thread, which scrolls on under them
          (.copilot-thread-fade): their measured heights live here as
          --copilot-header-h / --copilot-composer-h (see the layout effect
          above), and the thread and empty state pad by exactly that much. */}
      <div ref={chatColumnRef} className="relative flex w-full min-w-0 max-w-full flex-1 flex-col overflow-hidden">
        {/* The horizon behind the empty home; it leaves with the first message. */}
        <div className="calm-halo" data-off={isEmpty ? undefined : ""} aria-hidden="true">
          <i />
        </div>

        {/* Phone header — the shell hides its Topbar and bottom nav on this
            route below lg (see CHROMELESS_MOBILE_ROUTES), so this page owns
            the full screen and needs its own way back out. */}
        <div ref={phoneHeaderRef} className="calm-head absolute inset-x-0 top-0 z-20 flex items-center px-1 pb-1 pt-[calc(env(safe-area-inset-top)+0.25rem)] lg:hidden">
          <Link href="/dashboard" aria-label={language === "en" ? "Back to the dashboard" : "Retour au tableau de bord"} className="calm-ib">
            <ChevronLeft />
          </Link>
          {/* ≡ — the conversations slide in from the left (ConversationSidebar). */}
          <button type="button" data-tour="asst-history-phone" onClick={() => setIsHistoryOpen(true)} aria-label={historyLabel} aria-expanded={isHistoryOpen} className="calm-ib">
            <Menu />
          </button>
          <div className="min-w-0 flex-1 px-1">{threadTitle}</div>
          <button type="button" onClick={handleNewConversation} disabled={isEmpty} aria-label={language === "en" ? "New conversation" : "Nouvelle conversation"} className="calm-ib">
            <SquarePen />
          </button>
        </div>

        <div className="calm-head relative z-20 flex shrink-0 items-center gap-1 px-4 pt-3 max-lg:hidden">
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" onClick={isHistoryOpen ? closeHistory : openHistory} aria-label={historyLabel} aria-expanded={isHistoryOpen} className="calm-ib">
                <Menu />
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
                className="calm-ib"
              >
                {isDesktopSidebarOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{isDesktopSidebarOpen ? tAssistant("collapseSidebar", language) : tAssistant("expandSidebar", language)}</TooltipContent>
          </Tooltip>
          <div className="pointer-events-none absolute inset-x-0 mx-auto w-full max-w-[32rem] px-6">{threadTitle}</div>
        </div>

        {isEmpty ? (
          <CalmHome firstName={displayFirstName(auth.profile?.fullName)} talking={input.trim().length > 0 || attachments.items.length > 0} />
        ) : (
          <div className="calm-thread">
            {/* overflow-x hidden and touch-action pan-y: a long token, a wide
                table or a stray horizontal swipe can never move the page
                sideways. Tables scroll INSIDE their own wrappers instead. */}
            <div ref={scrollContainerRef} onScroll={anchored.onScroll} data-copilot-inset data-copilot-fil="" className="calm-fil">
              <div data-copilot-inset className="calm-col">
                <AssistantThread
                  messages={messages}
                  isTyping={isTyping}
                  risingId={sentIdRef.current}
                  onAsk={askNext}
                  onKeep={keepTrap}
                  onRefresh={regenerate}
                  onDelete={deleteMessage}
                  onEdit={editMessage}
                  onReplayTableau={tableau.replay}
                  scrollerRef={scrollContainerRef}
                  onGrownAbove={refitThread}
                />
              </div>
            </div>
            <div className="calm-veil" data-side="top" data-copilot-inset aria-hidden="true" />
            <div className="calm-veil" data-side="bottom" data-copilot-inset aria-hidden="true" />
          </div>
        )}

        {/* The composer dock: chips and bar float over the thread, which
            scrolls on under them (.calm-veil). Bottom safe-area only while the
            keyboard is CLOSED: with it open the home indicator is hidden under
            the keyboard, and keeping that inset is exactly the "awkward gap
            above the keyboard". */}
        <div ref={composerDockRef} className={cn("calm-dock pt-3 lg:pb-7", keyboardOpen ? "pb-2" : "pb-[max(0.75rem,env(safe-area-inset-bottom))]")}>
          {/* Back to the end: there only while the page moves. */}
          <button
            type="button"
            className="calm-down"
            data-on={!isEmpty && anchored.arrow ? "" : undefined}
            tabIndex={anchored.arrow ? 0 : -1}
            onClick={() => {
              haptic();
              anchored.toEnd();
            }}
            aria-label={isTyping ? tAssistant("newResponseInProgress", language) : tAssistant("backToBottom", language)}
          >
            <ArrowDown />
          </button>
          <CopilotLengthCounter length={input.length} max={COPILOT_MESSAGE_MAX_CHARS} />
          <div className="calm-dock-in">
            <div>
              <div
                ref={hubRef}
                data-tour="asst-composer"
                data-expanded={composerShape.expanded || undefined}
                className="calm-hub"
                onClick={(event) => {
                  // The whole bar is the field: a tap beside the words writes too.
                  const target = event.target as HTMLElement;
                  if (target === event.currentTarget || target.classList.contains("copilot-bar") || target.classList.contains("copilot-bar-field")) composerRef.current?.focus();
                }}
              >
                <div className="calm-lights" aria-hidden="true">
                  <i className="calm-glow" />
                  <i className="calm-light" />
                  <div className="calm-rim">
                    <i className="calm-light" data-rim="" />
                  </div>
                </div>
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
                      <div className="flex items-center gap-2 px-3 pt-3">
                        <span className="calm-armed">
                          <activeAction.icon className="h-4 w-4" />
                          {tAssistant(activeAction.label, language)}
                          <button type="button" onClick={() => setMode(null)} aria-label={tAssistant("removeMode", language)} className="touch-target relative flex h-6 w-6 items-center justify-center rounded-full">
                            <X className="h-3.5 w-3.5" />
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

                <CopilotAttachmentTray
                  items={attachments.items}
                  onRemove={attachments.remove}
                  onAddPhotos={() => filePickersRef.current?.open("photos")}
                  language={language}
                />

                {/* The one-row pill ("+", the text, the mic and voice/send) while the text holds on one line;
                    the text on its own full-width row above the tools once it needs more (useComposerShape,
                    .copilot-bar). One structure for both: the field never remounts, the keyboard stays up. */}
                <div className="copilot-bar">
                  <div className="copilot-bar-plus">
                    <button
                      ref={attachmentButtonRef}
                      type="button"
                      data-tour="asst-attach"
                      onClick={() => {
                        haptic();
                        if (!isAttachmentMenuOpen) ensureTableauQuota();
                        setIsAttachmentMenuOpen((prev) => !prev);
                      }}
                      disabled={isListening}
                      aria-label={tAssistant("addAttachment", language)}
                      aria-expanded={isAttachmentMenuOpen}
                      aria-haspopup="dialog"
                      className="calm-ib"
                    >
                      <Plus className={cn("transition-transform duration-200", isAttachmentMenuOpen && "rotate-45")} />
                    </button>

                    {/* The native pickers (gallery, camera, PDF, audio), opened from the menu's tiles inside the tap. */}
                    <CopilotFilePickers ref={filePickersRef} onFiles={handlePickedFiles} />
                    <CopilotSheet bare open={isAttachmentMenuOpen && isPhoneLayout} onOpenChange={setIsAttachmentMenuOpen} title={tAssistant("addAttachment", language)}>
                      <div className="px-4 pb-2">{attachMenuBody}</div>
                    </CopilotSheet>
                  </div>

                  <div className="copilot-bar-field">
                    {isListening ? (
                      <VoiceMeter stream={recordingStream} label={tAssistant("listening", language)} />
                    ) : (
                      // text-[16px] (never smaller): iOS Safari zooms the page when a
                      // field under 16px is focused. The field sizes itself to the
                      // text (CopilotComposerField); past one line it takes the hub's whole width.
                      // dir="auto": Arabic or Darija reads right to left as typed.
                      // Return on a phone's keyboard is a new line; Send sends.
                      <CopilotComposerField
                        ref={composerRef}
                        value={input}
                        onValueChange={setInput}
                        maxHeight={visibleComposerMaxHeight}
                        maxLength={COPILOT_MESSAGE_MAX_CHARS * 2}
                        onSubmit={onComposerSubmit}
                        onMultilineChange={setComposerMultiline}
                        dir={arabicThread && !input ? "rtl" : "auto"}
                        aria-label={tAssistant("composerPlaceholder", language)}
                        placeholder={composerPlaceholder}
                        className="calm-field"
                      />
                    )}
                  </div>

                  <div className="copilot-bar-tools">
                    {/* Mic: dictation starts here; while recording it is Stop (the clip lands in the composer). */}
                    <button
                      type="button"
                      title={micSupported ? (isListening ? (language === "en" ? "Stop (Ctrl+M)" : "Arrêter (Ctrl+M)") : language === "en" ? "Dictate (Ctrl+M)" : "Dicter (Ctrl+M)") : undefined}
                      onClick={() => {
                        haptic();
                        toggleListening();
                      }}
                      disabled={!micSupported || isTranscribing}
                      aria-label={isListening ? tAssistant("stopDictation", language) : tAssistant("startDictation", language)}
                      className="calm-ib"
                    >
                      {isTranscribing ? (
                        <Loader2 className="animate-spin" />
                      ) : isListening ? (
                        <Square className="!h-4 !w-4 fill-current" />
                      ) : (
                        <Mic />
                      )}
                    </button>

                    {/* One fixed slot: voice mode while there's nothing to send, Send once there is (and while
                        dictating: the clip is transcribed, then sent), Stop while a reply streams. They swap in
                        place (the old one leaves at once, so a fast second tap can never land on it). */}
                    <div className="calm-slot">
                      {isTyping ? (
                        <button key="stop" type="button" onClick={stopGeneration} aria-label={tAssistant("stopGeneration", language)} className="calm-ib calm-stop">
                          <i />
                        </button>
                      ) : canSend || isListening || isTranscribing ? (
                        <button
                          key="send"
                          type="button"
                          onClick={() => {
                            if (!isListening) {
                              handleSubmit();
                              return;
                            }
                            haptic();
                            sendDictation();
                          }}
                          disabled={isTranscribing}
                          aria-label={tAssistant("sendMessage", language)}
                          className="calm-ib calm-send"
                        >
                          <ArrowUp />
                        </button>
                      ) : (
                        <button
                          key="voice"
                          type="button"
                          onClick={() => {
                            haptic();
                            // Started inside the tap: iOS keeps an audio context created later suspended.
                            sharedAudioContext();
                            setVoiceModeOpen(true);
                          }}
                          disabled={!micSupported}
                          aria-label={language === "en" ? "Voice mode" : "Mode vocal"}
                          title={language === "en" ? "Voice mode (talk with the Copilot)" : "Mode vocal (conversation à la voix)"}
                          className="calm-ib calm-voice"
                        >
                          <AudioLines />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Desktop: a borderless card right above the composer, quick in and out.
                    Phones and tablets: the same body on a bare bottom sheet (CopilotSheet, by the "+"). */}
                <AnimatePresence>
                  {isAttachmentMenuOpen && !isPhoneLayout && (
                    <motion.div
                      ref={attachmentMenuRef}
                      role="dialog"
                      aria-label={tAssistant("addAttachment", language)}
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.985, transition: { duration: 0.08, ease: "easeIn" } }}
                      transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
                      style={{ transformOrigin: "bottom left" }}
                      className={cn(COPILOT_POPOVER_CLASSES, "calm-pop")}
                    >
                      {attachMenuBody}
                    </motion.div>
                  )}
                </AnimatePresence>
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
