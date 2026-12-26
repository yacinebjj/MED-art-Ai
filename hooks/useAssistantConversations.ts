"use client";

/**
 * MedArt Assistant conversation persistence — localStorage for the instant
 * first paint (and offline), mirrored to the cross-device sync store
 * (lib/user-sync.ts, namespace SYNC_NS, one document per conversation id) so
 * a conversation started on the PC is there on the phone. When the sync
 * store is unavailable (offline, migration not run) every helper degrades to
 * a no-op and this hook behaves exactly as the local-only version did.
 * The active conversation id stays per-device on purpose.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useBornInBrowser } from "@/hooks/useBornInBrowser";
import type { AssistantMode } from "@/lib/assistant-modes";
import { deleteSyncDoc, putSyncDoc, reconcileList } from "@/lib/user-sync";
import { generateId } from "@/lib/generate-id";
import type { ReplyPrep } from "@/lib/reply-marks";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** User messages only — the quick action (QCM, flashcards…) this message was sent with, kept so "Régénérer" re-runs it the same way. Absent on every message sent before quick actions existed. */
  mode?: AssistantMode;
  /** Assistant messages only — the reply is still being generated. Saved with the thread as soon as it starts (the reply can finish in the background after the student leaves, see lib/copilot-reply-runner.ts); dropped once it settles. */
  pending?: boolean;
  /** Mode Tableau (components/tableau): on a question, it asked for a board lesson; on a reply, `content` is that lesson's plain-text narration, and `replayKey` replays it from this tab's memory (« Revoir au tableau »). Absent on every other message. */
  tableau?: { title?: string; replayKey?: string };
  /** Assistant messages only — see ReplyPrep. Absent on replies written before it existed: nothing is shown for them. */
  prep?: ReplyPrep;
}

export interface StoredConversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

const MAX_STORED_CONVERSATIONS = 100; // bounds localStorage growth — oldest conversations past this are dropped, not silently kept forever
const TITLE_MAX_CHARS = 60;
const SYNC_NS = "assistant-conversations";

/**
 * Storage keys are namespaced by userId — WAS a fixed global string before
 * this fix ("medart-assistant-conversations", no user id anywhere in it),
 * meaning any second account logging in on the SAME browser/machine saw the
 * first account's ENTIRE conversation history and could open/continue those
 * threads. Found while preparing a clean-state demo recording. `userId:
 * null` (auth not resolved yet, or genuinely signed out) deliberately maps
 * to keys no real conversation is ever stored under — this hook simply
 * behaves as empty/no-op until a real user id is known, rather than falling
 * back to the old shared key.
 */
function storageKeyFor(userId: string | null): string | null {
  return userId ? `medart-assistant-conversations:${userId}` : null;
}
function activeIdKeyFor(userId: string | null): string | null {
  return userId ? `medart-assistant-active-id:${userId}` : null;
}

function isStoredConversation(item: unknown): item is StoredConversation {
  if (!item || typeof item !== "object") return false;
  const c = item as Partial<StoredConversation>;
  return typeof c.id === "string" && typeof c.title === "string" && Array.isArray(c.messages) && typeof c.updatedAt === "number";
}

interface SavedHistory {
  storageKey: string;
  raw: string | null;
  conversations: StoredConversation[];
}

/** `known`: what was just read there. Months of conversations are not parsed twice for the same text. */
function readHistory(storageKey: string, known: SavedHistory | null = null): SavedHistory {
  writePending();
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (known && known.storageKey === storageKey && known.raw === raw) return known;
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return { storageKey, raw, conversations: Array.isArray(parsed) ? parsed.filter(isStoredConversation) : [] };
  } catch (error) {
    console.warn("[assistant] Historique local illisible (corrompu ou format inattendu) — repart de zéro:", error);
    return { storageKey, raw: null, conversations: [] };
  }
}

/** The conversation that was open on this device, while it still exists. */
function readActiveId(activeIdKey: string, conversations: StoredConversation[]): string | null {
  const saved = window.localStorage.getItem(activeIdKey);
  return saved && conversations.some((c) => c.id === saved) ? saved : null;
}

/**
 * The history waiting to be written. Months of conversations take a while to
 * write, and it used to happen as a question left and as its answer ended:
 * the page froze there. It is prepared in the page's idle moments, a few
 * conversations at a time — and written at once when the page is hidden or
 * left, or before the history is read again.
 */
let pending: { storageKey: string; conversations: StoredConversation[]; ready: string[]; cancel: () => void } | null = null;
/** What one idle moment may take. */
const IDLE_SLICE_MS = 4;
const IDLE_TIMEOUT_MS = 1000;

function whenIdle(work: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(work, { timeout: IDLE_TIMEOUT_MS });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(work, 60);
  return () => window.clearTimeout(id);
}

function prepare() {
  if (!pending) return;
  const { conversations, ready } = pending;
  const until = performance.now() + IDLE_SLICE_MS;
  while (ready.length < conversations.length && performance.now() < until) ready.push(JSON.stringify(conversations[ready.length]));
  if (ready.length < conversations.length) pending.cancel = whenIdle(prepare);
  else writePending();
}

function writePending() {
  if (!pending) return;
  const { storageKey, conversations, ready, cancel } = pending;
  pending = null;
  cancel();
  for (let index = ready.length; index < conversations.length; index++) ready.push(JSON.stringify(conversations[index]));
  try {
    window.localStorage.setItem(storageKey, `[${ready.join(",")}]`);
  } catch (error) {
    // Quota exceeded, private-browsing restrictions, or storage disabled —
    // the current session keeps working entirely in memory either way,
    // this just means it won't survive a refresh this time.
    console.warn("[assistant] Échec sauvegarde de l'historique (quota localStorage ?):", error);
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", writePending);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") writePending();
  });
}

function writeConversationsToStorage(storageKey: string, conversations: StoredConversation[]) {
  if (pending && pending.storageKey !== storageKey) writePending();
  pending?.cancel();
  pending = { storageKey, conversations, ready: [], cancel: whenIdle(prepare) };
}

/**
 * Settles a reply that finished in the background while the Copilot page —
 * and this hook with it — was not mounted (lib/copilot-reply-runner.ts):
 * the saved conversation holding that message gets the final content, here
 * and on the server. `content: null` removes the message (a reply stopped
 * before its first word). False when no saved conversation holds it.
 */
export function patchStoredAssistantMessage(userId: string, messageId: string, content: string | null): boolean {
  const storageKey = storageKeyFor(userId);
  if (!storageKey) return false;
  const stored = readHistory(storageKey).conversations;
  const index = stored.findIndex((c) => c.messages.some((m) => m?.id === messageId));
  if (index < 0) return false;
  const conversation = stored[index];
  const messages =
    content === null
      ? conversation.messages.filter((m) => m?.id !== messageId)
      : conversation.messages.map((m) => (m?.id === messageId ? { id: m.id, role: m.role, content } : m));
  const changed: StoredConversation = { ...conversation, messages, updatedAt: Date.now() };
  const next = stored.map((c, i) => (i === index ? changed : c)).sort((a, b) => b.updatedAt - a.updatedAt);
  writeConversationsToStorage(storageKey, next);
  putSyncDoc(SYNC_NS, changed.id, changed, true);
  return true;
}

function deriveTitle(messages: ChatMessage[]): string {
  const firstUserMessage = messages.find((m) => m.role === "user");
  if (!firstUserMessage) return "Nouvelle conversation";
  const trimmed = firstUserMessage.content.trim();
  return trimmed.length > TITLE_MAX_CHARS ? `${trimmed.slice(0, TITLE_MAX_CHARS).trimEnd()}…` : trimmed;
}

/** `userId`: the signed-in student's id (or `null` while auth hasn't resolved yet / genuinely signed out) — see storageKeyFor's own comment for why this parameter exists at all. */
export function useAssistantConversations(userId: string | null) {
  // A page opened by a tab change is born in the browser: it reads the history
  // in its very first render, and the open conversation is there from the
  // first frame (the greeting used to show first, then give way to it).
  const bornInBrowser = useBornInBrowser();
  const [opening] = useState(() => {
    const storageKey = storageKeyFor(userId);
    const activeIdKey = activeIdKeyFor(userId);
    if (!bornInBrowser || !storageKey || !activeIdKey) return null;
    const history = readHistory(storageKey);
    return { history, activeId: readActiveId(activeIdKey, history.conversations) };
  });
  const openingHistory = useRef(opening?.history ?? null);
  const [conversations, setConversations] = useState<StoredConversation[]>(opening?.history.conversations ?? []);
  const [activeId, setActiveId] = useState<string | null>(opening?.activeId ?? null);
  // Otherwise false until the initial localStorage read completes —
  // localStorage doesn't exist during server rendering, so this MUST happen
  // in an effect, never during the first render, or React flags a hydration
  // mismatch between server and client markup.
  const [hydrated, setHydrated] = useState(opening !== null);

  // Re-hydrates whenever the user id changes — covers auth resolving
  // asynchronously after mount, AND a genuine account switch on the same
  // browser tab without a full reload: this student's own state (or none,
  // while userId is still null) always replaces whatever the PREVIOUS
  // userId's effect run had loaded, rather than leaving stale data.
  useEffect(() => {
    const storageKey = storageKeyFor(userId);
    const activeIdKey = activeIdKeyFor(userId);
    if (!storageKey || !activeIdKey) {
      setConversations([]);
      setActiveId(null);
      setHydrated(false);
      return;
    }

    const stored = readHistory(storageKey, openingHistory.current).conversations;
    openingHistory.current = null;
    setConversations(stored);
    setActiveId(readActiveId(activeIdKey, stored));
    setHydrated(true);

    // Then merge with the server copy (other devices' conversations come in,
    // local-only ones are uploaded, ones deleted elsewhere drop out). null =
    // sync unavailable → the local list above simply stays.
    let cancelled = false;
    const storedIds = new Set(stored.map((c) => c.id));
    void reconcileList(SYNC_NS, stored, { sortKey: (c) => c.updatedAt, max: MAX_STORED_CONVERSATIONS, isValid: isStoredConversation }).then((merged) => {
      if (cancelled || !merged) return;
      setConversations((prev) => {
        // Keep what changed locally while the request was in flight: new
        // conversations (not in the initial read), newer local edits, and
        // deletions (in the initial read, gone from the live list).
        const prevIds = new Set(prev.map((c) => c.id));
        const byId = new Map(merged.filter((c) => !storedIds.has(c.id) || prevIds.has(c.id)).map((c) => [c.id, c]));
        for (const c of prev) {
          const remote = byId.get(c.id);
          if (remote ? c.updatedAt > remote.updatedAt : !storedIds.has(c.id)) byId.set(c.id, c);
        }
        const next = Array.from(byId.values())
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, MAX_STORED_CONVERSATIONS);
        writeConversationsToStorage(storageKey, next);
        return next;
      });
    });
    return () => {
      cancelled = true;
      writePending();
    };
  }, [userId]);

  /**
   * Upserts the given messages under the active conversation, creating and
   * activating a brand-new one on the very first call of a fresh session
   * (activeId is still null then). Called by the page after the user sends
   * a message AND after the AI's reply completes — not on every streamed
   * chunk, which would mean writing to localStorage up to 60 times/second
   * during a response for no benefit (a mid-stream refresh loses that
   * in-flight reply regardless of how often it was persisted, since the
   * fetch itself can't survive a reload either).
   */
  const saveMessages = useCallback(
    (messages: ChatMessage[]) => {
      const activeIdKey = activeIdKeyFor(userId);
      const storageKey = storageKeyFor(userId);
      if (messages.length === 0 || !storageKey || !activeIdKey) return;
      const title = deriveTitle(messages);
      const now = Date.now();

      setConversations((prev) => {
        const existingIndex = activeId ? prev.findIndex((c) => c.id === activeId) : -1;
        let next: StoredConversation[];
        let changed: StoredConversation;

        if (existingIndex >= 0) {
          changed = { ...prev[existingIndex], messages, title, updatedAt: now };
          next = prev.map((c, i) => (i === existingIndex ? changed : c));
        } else {
          const newId = generateId();
          changed = { id: newId, title, messages, updatedAt: now };
          next = [changed, ...prev];
          setActiveId(newId);
          try {
            window.localStorage.setItem(activeIdKey, newId);
          } catch {
            // Same fail-open as writeConversationsToStorage below — the
            // active id just won't survive a refresh this time.
          }
        }

        next.sort((a, b) => b.updatedAt - a.updatedAt);
        const bounded = next.slice(0, MAX_STORED_CONVERSATIONS);
        writeConversationsToStorage(storageKey, bounded);
        // Debounced per conversation id — the user-message save and the
        // reply save that follows it collapse into one request.
        putSyncDoc(SYNC_NS, changed.id, changed);
        return bounded;
      });
    },
    [activeId, userId]
  );

  /** "+ Nouvelle conversation" — clears which conversation is active so the NEXT saveMessages call creates a fresh entry instead of overwriting the one that was just open. Does not touch the page's own `messages` state; the page clears that itself. */
  const startNewConversation = useCallback(() => {
    setActiveId(null);
    const activeIdKey = activeIdKeyFor(userId);
    if (!activeIdKey) return;
    try {
      window.localStorage.removeItem(activeIdKey);
    } catch {
      // Non-fatal — worst case, the next reload re-opens the previously active conversation instead of a blank one.
    }
  }, [userId]);

  /** Returns the stored record so the page can load its messages into its own live state — this hook only owns the persisted list + which id is active, not the page's render state. */
  const selectConversation = useCallback(
    (id: string): StoredConversation | null => {
      const found = conversations.find((c) => c.id === id) ?? null;
      const activeIdKey = activeIdKeyFor(userId);
      if (found && activeIdKey) {
        setActiveId(id);
        try {
          window.localStorage.setItem(activeIdKey, id);
        } catch {
          // Non-fatal, same reasoning as above.
        }
      }
      return found;
    },
    [conversations, userId]
  );

  const deleteConversation = useCallback(
    (id: string) => {
      const storageKey = storageKeyFor(userId);
      const activeIdKey = activeIdKeyFor(userId);
      if (!storageKey || !activeIdKey) return;

      setConversations((prev) => {
        const next = prev.filter((c) => c.id !== id);
        writeConversationsToStorage(storageKey, next);
        return next;
      });
      deleteSyncDoc(SYNC_NS, id);
      if (activeId === id) {
        setActiveId(null);
        try {
          window.localStorage.removeItem(activeIdKey);
        } catch {
          // Non-fatal.
        }
      }
    },
    [activeId, userId]
  );

  /**
   * "Annuler" right after a delete: puts the conversation back exactly as it
   * was, on every device (the upload replaces the deletion tombstone), and
   * makes it the open one again when it was open.
   */
  const restoreConversation = useCallback(
    (conversation: StoredConversation, activate: boolean) => {
      const storageKey = storageKeyFor(userId);
      const activeIdKey = activeIdKeyFor(userId);
      if (!storageKey || !activeIdKey) return;

      setConversations((prev) => {
        if (prev.some((c) => c.id === conversation.id)) return prev;
        const next = [conversation, ...prev].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_STORED_CONVERSATIONS);
        writeConversationsToStorage(storageKey, next);
        return next;
      });
      putSyncDoc(SYNC_NS, conversation.id, conversation, true);
      if (activate) {
        setActiveId(conversation.id);
        try {
          window.localStorage.setItem(activeIdKey, conversation.id);
        } catch {
          // Non-fatal.
        }
      }
    },
    [userId]
  );

  return { conversations, activeId, hydrated, saveMessages, startNewConversation, selectConversation, deleteConversation, restoreConversation };
}
