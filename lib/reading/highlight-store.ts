"use client";

import { deleteSyncDoc, putSyncDoc, reconcileList } from "@/lib/user-sync";
import { MAX_HIGHLIGHTS_PER_SURFACE, highlightNamespace, isReadingHighlight, type ReadingHighlight } from "@/lib/reading/highlight";
import { highlightChanges } from "@/lib/reading/highlight-changes";

/**
 * Where a student's highlights live: one server document per highlight in
 * their sync store (user_sync_documents through app/api/user-sync, namespace
 * "hl:<surface key>"), mirrored in this browser's localStorage (per account)
 * for an instant repaint. What is added or removed here is written down until
 * the account has it (lib/reading/highlight-changes.ts); one removed on
 * another device is dropped here (tombstone).
 *
 * Everything is keyed by (account, surface): two accounts on one browser never
 * see each other's highlights.
 */

function storageKey(userId: string, surfaceKey: string): string {
  return `medart:hl:${userId}:${surfaceKey}`;
}

interface Entry {
  items: ReadingHighlight[];
  /** Ids added / removed on this page since the server copy was last read — re-applied over it. */
  addedSinceLoad: Map<string, ReadingHighlight>;
  removedSinceLoad: Set<string>;
  loading: boolean;
  loaded: boolean;
}

const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();

function entryId(userId: string, surfaceKey: string): string {
  return `${userId}|${surfaceKey}`;
}

function readLocal(userId: string, surfaceKey: string): ReadingHighlight[] {
  try {
    const raw = window.localStorage.getItem(storageKey(userId, surfaceKey));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isReadingHighlight) : [];
  } catch {
    return [];
  }
}

function writeLocal(userId: string, surfaceKey: string, items: ReadingHighlight[]): void {
  try {
    if (items.length === 0) window.localStorage.removeItem(storageKey(userId, surfaceKey));
    else window.localStorage.setItem(storageKey(userId, surfaceKey), JSON.stringify(items));
  } catch {
    // Storage full or blocked: the server copy still has them.
  }
}

function sorted(items: ReadingHighlight[]): ReadingHighlight[] {
  return items.slice().sort((a, b) => a.createdAt - b.createdAt);
}

/** Tells the account about one highlight; `null` takes it off. */
function tell(surfaceKey: string, key: string, highlight: ReadingHighlight | null): void {
  const ns = highlightNamespace(surfaceKey);
  // Only the last word on a highlight counts: what was still to be said of it before is crossed out.
  highlightChanges.forget((change) => change.ns === ns && change.key === key);
  if (highlightChanges.add({ ns, key, highlight })) void highlightChanges.send();
  // No memory in this browser: sent once, as it can be.
  else if (highlight) putSyncDoc(ns, key, highlight, true);
  else deleteSyncDoc(ns, key);
}

/** The highlights taken off here that the account still has: it has not been told yet. */
function takenOffHere(surfaceKey: string): string[] {
  const ns = highlightNamespace(surfaceKey);
  return highlightChanges.waiting().flatMap((change) => (change.ns === ns && change.highlight === null ? [change.key] : []));
}

function notify(id: string): void {
  listeners.get(id)?.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.error("[reading] Rafraîchissement des surlignages impossible:", error);
    }
  });
}

function entryFor(userId: string, surfaceKey: string): Entry {
  const id = entryId(userId, surfaceKey);
  let entry = entries.get(id);
  if (!entry) {
    entry = { items: sorted(readLocal(userId, surfaceKey)), addedSinceLoad: new Map(), removedSinceLoad: new Set(), loading: false, loaded: false };
    entries.set(id, entry);
  }
  return entry;
}

/** The highlights known right now (this browser's copy until the server answers). */
export function getHighlights(userId: string, surfaceKey: string): ReadingHighlight[] {
  return entryFor(userId, surfaceKey).items;
}

export function subscribeHighlights(userId: string, surfaceKey: string, listener: () => void): () => void {
  const id = entryId(userId, surfaceKey);
  let set = listeners.get(id);
  if (!set) {
    set = new Set();
    listeners.set(id, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) listeners.delete(id);
  };
}

/** Reads the account-wide copy once per page visit (merged with this browser's), then notifies subscribers. */
export function ensureHighlightsLoaded(userId: string, surfaceKey: string): void {
  const id = entryId(userId, surfaceKey);
  const entry = entryFor(userId, surfaceKey);
  if (entry.loaded || entry.loading) return;
  entry.loading = true;
  entry.addedSinceLoad.clear();
  entry.removedSinceLoad.clear();
  const snapshot = entry.items.slice();
  // Read now and again with the answer: the account may be told in between.
  const gone = takenOffHere(surfaceKey);
  void reconcileList<ReadingHighlight>(highlightNamespace(surfaceKey), snapshot, { sortKey: (h) => h.createdAt, isValid: isReadingHighlight })
    .then((merged) => {
      entry.loading = false;
      // Offline / unavailable: keep this browser's copy, try again on the next visit.
      if (!merged) return;
      entry.loaded = true;
      const byId = new Map(merged.map((h) => [h.id, h]));
      gone.concat(takenOffHere(surfaceKey)).forEach((hid) => byId.delete(hid));
      entry.addedSinceLoad.forEach((h, hid) => byId.set(hid, h));
      entry.removedSinceLoad.forEach((hid) => byId.delete(hid));
      entry.items = sorted(Array.from(byId.values()));
      writeLocal(userId, surfaceKey, entry.items);
      notify(id);
    })
    .catch(() => {
      entry.loading = false;
    });
}

/**
 * Saves a new highlight; `replaces` are the ids it covers (re-coloured or
 * merged), removed in the same step. False, and nothing changes, when this
 * lesson holds as many as it can.
 */
export function addHighlight(userId: string, surfaceKey: string, highlight: ReadingHighlight, replaces: string[] = []): boolean {
  if (!isReadingHighlight(highlight)) return true;
  const id = entryId(userId, surfaceKey);
  const entry = entryFor(userId, surfaceKey);
  const drop = new Set(replaces);
  const others = entry.items.filter((h) => !drop.has(h.id) && h.id !== highlight.id);
  if (others.length >= MAX_HIGHLIGHTS_PER_SURFACE) return false;
  entry.items = sorted([...others, highlight]);
  if (entry.loading) {
    entry.addedSinceLoad.set(highlight.id, highlight);
    entry.removedSinceLoad.delete(highlight.id);
    drop.forEach((hid) => {
      entry.removedSinceLoad.add(hid);
      entry.addedSinceLoad.delete(hid);
    });
  }
  writeLocal(userId, surfaceKey, entry.items);
  drop.forEach((hid) => tell(surfaceKey, hid, null));
  tell(surfaceKey, highlight.id, highlight);
  notify(id);
  return true;
}

export function removeHighlights(userId: string, surfaceKey: string, ids: string[]): void {
  if (ids.length === 0) return;
  const id = entryId(userId, surfaceKey);
  const entry = entryFor(userId, surfaceKey);
  const drop = new Set(ids);
  entry.items = entry.items.filter((h) => !drop.has(h.id));
  if (entry.loading) {
    drop.forEach((hid) => {
      entry.removedSinceLoad.add(hid);
      entry.addedSinceLoad.delete(hid);
    });
  }
  writeLocal(userId, surfaceKey, entry.items);
  drop.forEach((hid) => tell(surfaceKey, hid, null));
  notify(id);
}

/** A fresh id (uuid when the browser has one). */
export function newHighlightId(): string {
  const cryptoApi = typeof crypto !== "undefined" ? (crypto as Crypto & { randomUUID?: () => string }) : null;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
