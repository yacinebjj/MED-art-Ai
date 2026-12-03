/**
 * Observation médicale — what stays on the student's device, and only
 * there: the draft of each terrain (autosaved while typing) and the
 * observations already written. Keyed by user id, so a shared phone never
 * shows one student's patients to another. Every access is guarded: blocked
 * or full storage only costs the convenience, never the page.
 */

import type { ObsValues } from "@/lib/observation/template";

export interface ObsDraft {
  values: ObsValues;
  updatedAt: number;
}

export interface SavedObservation {
  id: string;
  terrainId: string;
  /** "B. A. — Douleur thoracique constrictive…" */
  title: string;
  createdAt: number;
  markdown: string;
}

const PREFIX = "medart:observation:v1";
const MAX_SAVED = 30;
const MAX_SAVED_CHARS = 40_000;

const keyOf = (userId: string, part: string) => `${PREFIX}:${userId}:${part}`;

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing to remove.
  }
}

function isValues(value: unknown): value is ObsValues {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every(
    (item) => typeof item === "string" || (Array.isArray(item) && item.every((entry) => typeof entry === "string"))
  );
}

// ── Drafts ───────────────────────────────────────────────────────────────

/** terrainId → updatedAt, so the picker can mark terrains with a draft without reading them all. */
function readDraftIndex(userId: string): Record<string, number> {
  const index = read(keyOf(userId, "drafts"));
  if (!index || typeof index !== "object" || Array.isArray(index)) return {};
  const clean: Record<string, number> = {};
  for (const [terrainId, at] of Object.entries(index as Record<string, unknown>)) {
    if (typeof at === "number") clean[terrainId] = at;
  }
  return clean;
}

export function draftTerrains(userId: string): Record<string, number> {
  return readDraftIndex(userId);
}

export function readDraft(userId: string, terrainId: string): ObsDraft | null {
  const draft = read(keyOf(userId, `draft:${terrainId}`)) as Partial<ObsDraft> | null;
  if (!draft || !isValues(draft.values)) return null;
  return { values: draft.values, updatedAt: typeof draft.updatedAt === "number" ? draft.updatedAt : 0 };
}

export function writeDraft(userId: string, terrainId: string, values: ObsValues): boolean {
  const updatedAt = Date.now();
  if (!write(keyOf(userId, `draft:${terrainId}`), { values, updatedAt })) return false;
  write(keyOf(userId, "drafts"), { ...readDraftIndex(userId), [terrainId]: updatedAt });
  return true;
}

export function clearDraft(userId: string, terrainId: string): void {
  remove(keyOf(userId, `draft:${terrainId}`));
  const index = readDraftIndex(userId);
  delete index[terrainId];
  write(keyOf(userId, "drafts"), index);
}

// ── Written observations ─────────────────────────────────────────────────

export function readSaved(userId: string): SavedObservation[] {
  const list = read(keyOf(userId, "saved"));
  if (!Array.isArray(list)) return [];
  return list.filter(
    (item): item is SavedObservation =>
      !!item &&
      typeof item.id === "string" &&
      typeof item.terrainId === "string" &&
      typeof item.title === "string" &&
      typeof item.createdAt === "number" &&
      typeof item.markdown === "string"
  );
}

export function findSaved(userId: string, id: string): SavedObservation | null {
  return readSaved(userId).find((item) => item.id === id) ?? null;
}

function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** Newest first; the oldest drop off past MAX_SAVED, or when storage is full. */
export function saveObservation(userId: string, entry: Omit<SavedObservation, "id" | "createdAt">): SavedObservation | null {
  const saved: SavedObservation = { ...entry, markdown: entry.markdown.slice(0, MAX_SAVED_CHARS), id: newId(), createdAt: Date.now() };
  let list = [saved, ...readSaved(userId)].slice(0, MAX_SAVED);
  while (list.length > 0) {
    if (write(keyOf(userId, "saved"), list)) return saved;
    if (list.length === 1) break;
    list = list.slice(0, -1);
  }
  return null;
}

export function deleteSaved(userId: string, id: string): SavedObservation[] {
  const list = readSaved(userId).filter((item) => item.id !== id);
  write(keyOf(userId, "saved"), list);
  return list;
}
