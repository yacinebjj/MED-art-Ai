"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isQuotedChatMessage, passageRequest } from "@/lib/quoted-message";
import { compactHistoryForUpload } from "@/lib/chat-history";
import { useToast } from "@/components/ui/Toast";
import type { ChatMessage } from "@/lib/types";
import { fetchWithEarly } from "@/lib/early-fetch";
import type { ChatMode } from "@/lib/chat-constants";
import type { AssistantMode } from "@/lib/assistant-modes";
import { isBareGreeting } from "@/lib/chat-intent";
import { forgetReply, getReplySnapshot, replyCopy, resumeReply, startReply, stopReply, type ReplyHome } from "@/lib/copilot-reply-runner";
import { generateId } from "@/lib/generate-id";
import { copilotAttachmentImages, type CopilotMessageAttachment } from "@/lib/copilot-attachments";
import type { ReplyPrep } from "@/lib/reply-marks";
import type { SpokenLanguage } from "@/lib/voice/spoken-language";
import { useReplyWatch } from "@/hooks/useReplyWatch";
import { useLanguage } from "@/providers/LanguageProvider";

/**
 * Per-request extras the module workspace sends with EVERY turn (including
 * a "Régénérer") — the composer's answer mode, the extra checked sources,
 * and the structured-format opt-in. Read through a ref at send time, so the
 * value current when the student presses Send is the one used, never a
 * stale closure. Omitted entirely by the demo pages.
 */
export interface CourseChatRequestExtras {
  mode?: ChatMode;
  sourceCourseIds?: number[];
  structured?: boolean;
}

/** What the page knows of this conversation and the server doesn't need. */
export interface CourseChatAbout {
  /** The course the replies are looked for in, as « Comment c'est préparé » names it. */
  course?: string;
  /** This page's address, for the notice that a reply is ready. */
  path?: string;
  /** The page shows the replies from `chatMessages` alone, words as they arrive (the showcase course). */
  inMessages?: boolean;
}

interface UseCourseChatResult {
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  chatMessages: ChatMessage[];
  chatInput: string;
  setChatInput: (value: string) => void;
  isTyping: boolean;
  /** True for the WHOLE request — from send until the stream ends — unlike `isTyping`, which drops as soon as the first chunk arrives (it drives the "MedArt écrit…" indicator). Use this to block a second overlapping send. */
  isStreaming: boolean;
  /** Sends a user message to the MedArt Assistant and streams the reply in progressively. `concise` selects the "Ask MedArt" teaching prompt server-side (lib/chat-system-prompt.ts's ASK_MEDART_SYSTEM_PROMPT_*) — for the "Ask MedArt" text-selection quick action only, never for the free-form chat input. `translate` swaps the system prompt entirely for a strict medical-translator persona (arabe + français) — for the "Translate" quick action only, mutually exclusive with `concise`. `sourceText` lets a caller with no matching `courses` table row (e.g. the studio_courses-backed module workspace) supply the course context inline instead of relying on the server's slug lookup — ignored server-side when `selectedText` is set. `selectedText` is the exact highlighted passage: passing it (alongside `concise` or `translate`) puts the server in "highlight isolation" mode — no course text, no history, forced onto the cheap model (see app/api/courses/chat/route.ts's isHighlightMode). `excludeFromHistory` marks BOTH this message and its reply so neither resends in any LATER request's history (see ChatMessage.excludeFromHistory in lib/types.ts) — set for one-off quick actions (Ask MedArt/Translate on a text selection) so they inform only their own exchange. */
  sendChatMessage: (
    userContent: string,
    options?: {
      concise?: boolean;
      translate?: boolean;
      sourceText?: string;
      selectedText?: string;
      excludeFromHistory?: boolean;
      /** A file joined to this message (an image, a PDF or an audio note), which the Co-pilot reads itself; kept in memory so « Régénérer » sends it again. */
      attachment?: CopilotMessageAttachment;
      /** The language the message was dictated in (lib/voice/spoken-language.ts): the reply is locked to it. */
      spokenLanguage?: SpokenLanguage;
      /** « Réviser » under a reply: QCM, flashcards… (lib/ai/assistant-prompts.ts). */
      study?: AssistantMode;
      /** The reply as it arrives (voice mode reads it aloud). */
      onText?: (soFar: string) => void;
    }
  ) => Promise<string>;
  /** Stops the reply being written: what already arrived stays, on screen and in the saved conversation. */
  stop: () => void;
  /** The question sent last during this visit: the page shows it at the top, once. Null for a saved conversation. */
  risingId: string | null;
  /** Re-runs the user turn that produced `assistantId`, replacing that reply (and dropping anything after it) with a freshly generated one — the "Regenerate" action under each assistant message. Forces `bypassCache` so it's never the same stored answer, and preserves the original turn's excludeFromHistory flag so regenerating an "Ask MedArt" quick action stays out of history exactly as the first attempt did. No-op while a reply is already streaming. */
  regenerateFrom: (assistantId: string) => Promise<void>;
  /** A real reset, not just a local one: wipes this course's `course_chat_history` rows server-side (DELETE /api/courses/chat) and only clears the on-screen conversation once that succeeds — a failed delete leaves the transcript on screen with an error toast instead of silently keeping stale rows the student was told were gone. */
  clearMessages: () => Promise<void>;
  /** False while this course's saved conversation is being fetched — an empty `chatMessages` then means "not loaded yet", not "no conversation", so a welcome screen should wait instead of flashing. */
  historyReady: boolean;
  /** What is not on screen of the saved conversation: older messages (the latest ones open with the page), or all of it when it couldn't be read ("failed"). */
  earlier: EarlierMessages;
  /** Brings the older messages in above — all of them with `all`, for an export — or reads the conversation again after a failure. Resolves to the whole thread, or null when it couldn't be read. */
  loadEarlier: (all?: boolean) => Promise<ChatMessage[] | null>;
  /** Adds finished turns produced outside this hook — a Mode Tableau lesson's question and narration, which its own route already saved in course_chat_history. Ids already in the thread are skipped. Never sends anything. */
  appendMessages: (messages: ChatMessage[]) => void;
  /** The files a user message carried, while this tab still holds them. */
  sentAttachment: (messageId: string) => CopilotMessageAttachment | undefined;
}

export type EarlierMessages = "none" | "more" | "loading" | "failed";

interface SavedConversation {
  messages?: ChatMessage[];
  pending?: string;
  earlier?: boolean;
}

/** More than any conversation holds: an export never goes round and round. */
const MAX_EARLIER_PAGES = 60;

/**
 * Persisted rows have no excludeFromHistory column — heuristically re-flag a
 * citation exchange (the user message and the assistant reply immediately
 * after it) so reopening a saved conversation doesn't reintroduce the same
 * leak on its very next message.
 */
function restoreMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m, i, arr) => {
    const prev = arr[i - 1];
    const isCitation = m.role === "user" && isQuotedChatMessage(m.content);
    const isCitationReply = m.role === "assistant" && prev && prev.role === "user" && isQuotedChatMessage(prev.content);
    return isCitation || isCitationReply ? { ...m, excludeFromHistory: true } : m;
  });
}

async function readConversation(slug: string, before?: string): Promise<SavedConversation> {
  const url = `/api/courses/chat?slug=${encodeURIComponent(slug)}`;
  // Possibly already on its way (the module page requests the reopened course's conversation at mount, lib/early-fetch.ts).
  const res = before ? await fetch(`${url}&before=${encodeURIComponent(before)}`) : await fetchWithEarly(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as SavedConversation;
}

/**
 * The reply each course's conversation is waiting for, or has just received:
 * another course or page may be open meanwhile (this tab's memory).
 */
const awaited = new Map<string, { id: string; question: string }>();

/**
 * Drives the module workspace's Co-pilot, and the MedArt Assistant panel of
 * the showcase course (app/dashboard/demo/page.tsx). The replies run in
 * lib/copilot-reply-runner.ts, as the Dashboard Copilot's: they outlive the
 * page, a lost connection is picked up again, a tap stops them.
 */
export function useCourseChat(slug?: string, requestExtras?: CourseChatRequestExtras, about?: CourseChatAbout): UseCourseChatResult {
  const { toast } = useToast();
  const { language } = useLanguage();
  const aboutRef = useRef(about);
  aboutRef.current = about;
  const languageRef = useRef(language);
  languageRef.current = language;
  const requestExtrasRef = useRef<CourseChatRequestExtras | undefined>(requestExtras);
  requestExtrasRef.current = requestExtras;
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [historyReady, setHistoryReady] = useState(!slug);
  const [earlier, setEarlier] = useState<EarlierMessages>("none");
  /** Goes up when the student asks for a conversation that couldn't be read. */
  const [attempt, setAttempt] = useState(0);
  const openedRef = useRef<string | undefined>(undefined);
  const messagesRef = useRef(chatMessages);
  messagesRef.current = chatMessages;
  const [risingId, setRisingId] = useState<string | null>(null);
  const { writing: isStreaming, current: writingId, watch, leave } = useReplyWatch(setChatMessages, about?.inMessages);

  /** The server keeps this conversation itself: a reply that ends with no page watching it is already saved there. */
  const home = useCallback((): ReplyHome => ({ url: "/api/courses/chat", path: aboutRef.current?.path }), []);

  // Load the student's saved history for this course the moment the reader
  // mounts, so the chat opens with their past exchanges instead of blank —
  // no course identity (the plain /dashboard/demo overview) means nothing to
  // fetch or save, which fetch() below skips entirely.
  useEffect(() => {
    // Reset unconditionally, BEFORE the fetch even starts — switching to a
    // module/course with no saved history must never leave the PREVIOUS
    // course's transcript on screen (and in this hook's own `chatMessages`,
    // which is what gets resent as history on the next message) just
    // because the fetch below found nothing to overwrite it with. Its reply
    // still being written goes on without this page, and is found on the way back.
    leave();
    // Asked for again after a failure: what was written meanwhile stays on screen until the conversation is here.
    const again = attempt > 0 && slug !== undefined && openedRef.current === slug;
    openedRef.current = slug;
    if (!again) {
      setChatMessages([]);
      setRisingId(null);
    }
    setEarlier(again ? "loading" : "none");
    if (!slug) {
      setHistoryReady(true);
      return;
    }
    if (!again) setHistoryReady(false);
    let cancelled = false;

    readConversation(slug)
      .then((data) => {
        if (cancelled) return;
        setEarlier(data.earlier ? "more" : "none");
        if (!data.messages?.length) return;
        const restored = restoreMessages(data.messages);
        // Its last question has no answer yet, or is being answered again (« Régénérer »): the reply this tab is still receiving, or the one the server is still writing.
        const asked = restored.map((m) => m.role).lastIndexOf("user");
        const question = restored[asked];
        const own = awaited.get(slug);
        const live = own && question?.content === own.question ? getReplySnapshot(own.id) : null;
        const answered = asked < restored.length - 1;
        const waiting = own && live && (!answered || live.status === "streaming") ? own.id : (data.pending ?? null);
        if (waiting && question) restored.splice(asked + 1, restored.length, { id: waiting, role: "assistant", content: getReplySnapshot(waiting)?.text ?? "", excludeFromHistory: question.excludeFromHistory });
        setChatMessages(restored);
        if (!waiting || !question) return;
        resumeReply(waiting, home(), replyCopy(languageRef.current), "");
        void watch(waiting);
      })
      .catch(() => {
        // Not read (network hiccup, server down): the chat still works, and
        // the page says it — an empty conversation would look like a lost one.
        if (!cancelled) setEarlier("failed");
      })
      .finally(() => {
        if (!cancelled) setHistoryReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [slug, attempt, home, leave, watch]);

  const earlierRef = useRef(earlier);
  earlierRef.current = earlier;
  const streamingRef = useRef(isStreaming);
  streamingRef.current = isStreaming;
  const loadEarlier = useCallback(
    async (all = false): Promise<ChatMessage[] | null> => {
      const asked = earlierRef.current;
      if (asked === "none") return messagesRef.current;
      if (!slug || asked === "loading") return null;
      if (asked === "failed") {
        // The reply being written is finished first: the conversation read again takes the place of the page.
        if (!streamingRef.current) setAttempt((count) => count + 1);
        return null;
      }
      setEarlier("loading");
      let thread = messagesRef.current;
      try {
        for (let page = 0; page < MAX_EARLIER_PAGES; page++) {
          const data = await readConversation(slug, thread[0]?.id);
          if (openedRef.current !== slug) return null;
          const older = restoreMessages(data.messages ?? []);
          thread = [...older, ...thread];
          setChatMessages((prev) => {
            const known = new Set(prev.map((m) => m.id));
            return [...older.filter((m) => !known.has(m.id)), ...prev];
          });
          const more = data.earlier === true && older.length > 0;
          if (!more || !all) {
            setEarlier(more ? "more" : "none");
            return thread;
          }
        }
        setEarlier("more");
        return thread;
      } catch {
        if (openedRef.current === slug) {
          setEarlier("more");
          toast({
            variant: "error",
            title: languageRef.current === "en" ? "The older messages couldn't be loaded. Check your connection, then try again." : "Les anciens messages n'ont pas pu être chargés. Vérifie ta connexion, puis réessaie.",
          });
        }
        return null;
      }
    },
    [slug, toast]
  );

  interface SendOptions {
    concise?: boolean;
    translate?: boolean;
    sourceText?: string;
    selectedText?: string;
    excludeFromHistory?: boolean;
    /** « Régénérer »: the question just answered is asked again — its new reply takes the place of the old one in the saved conversation too (app/api/courses/chat/route.ts). */
    bypassCache?: boolean;
    attachment?: CopilotMessageAttachment;
    spokenLanguage?: SpokenLanguage;
    study?: AssistantMode;
    onText?: (soFar: string) => void;
  }

  /** The files joined to the latest messages, by user message id — this tab's memory only (an audio note is a few MB), for « Régénérer ». */
  const attachmentsRef = useRef(new Map<string, CopilotMessageAttachment>());

  /** What the reply is really prepared with: a quick action on a passage, or a bare greeting, reads neither the course nor the conversation. */
  function prepOf(userContent: string, history: number, options?: SendOptions): ReplyPrep {
    const alone = Boolean((options?.concise || options?.translate) && options.selectedText?.trim()) || isBareGreeting(userContent);
    const { attachment } = options ?? {};
    const photos = attachment ? copilotAttachmentImages(attachment).length : 0;
    const file = attachment?.document ? attachment.document.fileName : attachment?.audio ? "audio" : undefined;
    const course = slug && !alone ? aboutRef.current?.course : undefined;
    return { history: alone ? 0 : history, ...(photos > 0 ? { photos } : {}), ...(file ? { file } : {}), ...(course ? { course } : {}) };
  }

  /**
   * The one place a reply is asked for — shared by sendChatMessage (a
   * brand-new turn) and regenerateFrom (re-running an existing turn).
   * `assistantId` is the id of the already-inserted, empty reply this fills
   * in; `historyForRequest` is the context the caller decided to send (each
   * caller computes its own, since "the history before this turn" differs
   * between a fresh send and a regenerate). Resolves to the reply.
   */
  function askInto(assistantId: string, userContent: string, historyForRequest: { role: string; content: string }[], options?: SendOptions): Promise<string> {
    setChatOpen(true);
    startReply(
      assistantId,
      home(),
      {
        slug,
        message: userContent,
        history: historyForRequest,
        language,
        concise: options?.concise === true,
        translate: options?.translate === true,
        sourceText: options?.sourceText,
        selectedText: options?.selectedText,
        ...(options?.bypassCache ? { bypassCache: true } : {}),
        ...(options?.attachment?.image ? { image: options.attachment.image } : {}),
        ...(options?.attachment?.images?.length ? { images: options.attachment.images } : {}),
        ...(options?.attachment?.audio ? { audio: options.attachment.audio } : {}),
        ...(options?.attachment?.document ? { document: options.attachment.document } : {}),
        ...(options?.spokenLanguage ? { spokenLanguage: options.spokenLanguage } : {}),
        ...(options?.study ? { study: options.study } : {}),
        ...(requestExtrasRef.current ?? {}),
      },
      replyCopy(language)
    );
    if (slug) awaited.set(slug, { id: assistantId, question: userContent });
    return watch(assistantId, options?.onText);
  }

  async function sendChatMessage(userContent: string, options?: SendOptions) {
    const exclude = options?.excludeFromHistory === true;
    const userMessage: ChatMessage = { id: generateId(), role: "user", content: userContent, excludeFromHistory: exclude, ...(options?.study ? { mode: options.study } : {}) };
    const assistantId = generateId();
    // Past messages flagged excludeFromHistory (a prior quick action's quote
    // AND its reply) are dropped entirely here — not trimmed, not
    // paraphrased, just absent — so nothing about that exchange can anchor
    // this or any later message back onto its topic. The rest is the whole
    // conversation, bounded for the upload (lib/chat-history.ts).
    const historyForRequest = compactHistoryForUpload(chatMessages.filter((m) => !m.excludeFromHistory).map((m) => ({ role: m.role, content: m.content })));

    setRisingId(userMessage.id);
    setChatMessages((prev) => [
      ...prev,
      userMessage,
      { id: assistantId, role: "assistant", content: "", excludeFromHistory: exclude, prep: prepOf(userContent, historyForRequest.length, options) },
    ]);
    if (options?.attachment) {
      const kept = attachmentsRef.current;
      kept.set(userMessage.id, options.attachment);
      const excess = kept.size - 3;
      if (excess > 0) Array.from(kept.keys()).slice(0, excess).forEach((key) => kept.delete(key));
    }

    return askInto(assistantId, userContent, historyForRequest, options);
  }

  async function regenerateFrom(assistantId: string) {
    if (isStreaming) return;

    // Locate the assistant reply and the user turn that produced it. Computed
    // from the current render's chatMessages (fresh every render) — this is a
    // direct user action, so there's no stale-closure risk worth a ref.
    const idx = chatMessages.findIndex((m) => m.id === assistantId);
    if (idx < 1) return;
    const userMsg = chatMessages[idx - 1];
    if (userMsg.role !== "user") return;

    // History is everything strictly BEFORE that user turn (same
    // excludeFromHistory filtering sendChatMessage applies) — the turn being
    // regenerated is re-sent as `message`, never duplicated into its own
    // history.
    const historyForRequest = compactHistoryForUpload(
      chatMessages
        .slice(0, idx - 1)
        .filter((m) => !m.excludeFromHistory)
        .map((m) => ({ role: m.role, content: m.content }))
    );

    const newAssistantId = generateId();
    const attachment = attachmentsRef.current.get(userMsg.id);
    const options: SendOptions = {
      excludeFromHistory: userMsg.excludeFromHistory,
      bypassCache: true,
      // « Ask MedArt » or « Traduire » on a passage: asked again as it was.
      ...((userMsg.excludeFromHistory && passageRequest(userMsg.content)) || {}),
      ...(userMsg.mode ? { study: userMsg.mode } : {}),
      ...(attachment ? { attachment } : {}),
    };
    // Drop the old reply and anything after it (ChatGPT-style: regenerating a
    // turn invalidates everything downstream of it), keep the user message,
    // and append a fresh empty bubble to stream into.
    setChatMessages((prev) => {
      const cut = prev.findIndex((m) => m.id === assistantId);
      if (cut < 1) return prev;
      return [
        ...prev.slice(0, cut),
        {
          id: newAssistantId,
          role: "assistant",
          content: "",
          excludeFromHistory: userMsg.excludeFromHistory,
          prep: prepOf(userMsg.content, historyForRequest.length, options),
        },
      ];
    });

    await askInto(newAssistantId, userMsg.content, historyForRequest, options);
  }

  const stop = useCallback(() => {
    if (writingId.current) stopReply(writingId.current);
  }, [writingId]);

  /** The conversation on screen is over: so is what was being written for it (its question is gone from the server, which drops it too). */
  function reset() {
    const id = writingId.current;
    if (id) {
      forgetReply(id);
      stopReply(id);
    }
    leave();
    if (slug) awaited.delete(slug);
    setChatMessages([]);
    setRisingId(null);
    setEarlier("none");
  }

  async function clearMessages() {
    // No course identity (the plain /dashboard/demo overview) — nothing
    // persisted for this to wipe, same guard as the load effect above.
    if (!slug) {
      reset();
      return;
    }
    try {
      const res = await fetch(`/api/courses/chat?slug=${encodeURIComponent(slug)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data?.error ?? "La suppression a échoué.");
      reset();
    } catch (error) {
      // Deliberately does NOT clear local state on failure — the whole point
      // is that "Nouvelle conversation" must not look reset while the old
      // rows are still sitting in course_chat_history.
      toast({
        variant: "error",
        title: "Échec de la réinitialisation",
        description: error instanceof Error ? error.message : "Impossible de contacter le serveur.",
      });
    }
  }

  /** The files a user message carried, while this tab still holds them (its bubble shows them). */
  const sentAttachment = useCallback((messageId: string) => attachmentsRef.current.get(messageId), []);

  const appendMessages = useCallback((messages: ChatMessage[]) => {
    const question = messages.find((m) => m.role === "user");
    if (question) setRisingId(question.id);
    setChatMessages((prev) => {
      const known = new Set(prev.map((m) => m.id));
      const fresh = messages.filter((m) => !known.has(m.id));
      return fresh.length > 0 ? [...prev, ...fresh] : prev;
    });
  }, []);

  /** Until its first word (then the growing reply says it itself). */
  const last = chatMessages[chatMessages.length - 1];
  const isTyping = isStreaming && last?.role === "assistant" && !last.content;

  return { chatOpen, setChatOpen, chatMessages, chatInput, setChatInput, isTyping, isStreaming, risingId, sendChatMessage, stop, regenerateFrom, clearMessages, historyReady, earlier, loadEarlier, appendMessages, sentAttachment };
}
