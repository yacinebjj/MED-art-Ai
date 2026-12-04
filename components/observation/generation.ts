"use client";

import { OBS_TRIAL_HEADER, parseObsStream } from "@/lib/observation/stream-protocol";
import type { ObsValues } from "@/lib/observation/template";
import { notifyUsageChanged } from "@/hooks/useUsage";
import { saveObservation } from "./storage";

/**
 * Observation médicale — one generation per student and terrain, kept at the
 * module level rather than in the workspace: the student can step back to
 * the notes, or to the terrain list, while the observation is being written;
 * it keeps streaming, is saved to "Mes observations" when complete, and is
 * on screen again when they come back.
 */

export type RunState = "streaming" | "done" | "error" | "stopped";

export interface RunSnapshot {
  text: string;
  state: RunState;
  error?: string;
  /** Its entry in "Mes observations", once saved. */
  savedId?: string;
}

interface Run {
  snapshot: RunSnapshot;
  controller: AbortController | null;
  frame: number | null;
}

const runs = new Map<string, Run>();
const listeners = new Map<string, Set<() => void>>();

export function runKey(userId: string, terrainId: string): string {
  return `${userId}:${terrainId}`;
}

export function getRun(key: string): RunSnapshot | null {
  return runs.get(key)?.snapshot ?? null;
}

export function subscribeRun(key: string, listener: () => void): () => void {
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

function emit(key: string): void {
  listeners.get(key)?.forEach((listener) => listener());
}

function update(key: string, run: Run, next: RunSnapshot, immediate: boolean): void {
  // A newer generation replaced this one, or this one already ended (a chunk
  // read just before "Arrêter" must not bring it back to life).
  if (runs.get(key) !== run || run.snapshot.state !== "streaming") return;
  run.snapshot = next;
  if (immediate || typeof requestAnimationFrame === "undefined") {
    if (run.frame !== null && typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(run.frame);
    run.frame = null;
    emit(key);
    return;
  }
  // Tokens arrive faster than the screen refreshes: one render per frame.
  if (run.frame === null) {
    run.frame = requestAnimationFrame(() => {
      run.frame = null;
      emit(key);
    });
  }
}

async function errorMessage(response: Response): Promise<string> {
  if (response.status === 401) return "Ta session a expiré : reconnecte-toi, tes notes sont conservées.";
  let message: string | undefined;
  try {
    const data = (await response.json()) as { error?: unknown };
    if (typeof data.error === "string") message = data.error;
  } catch {
    // Not JSON (a proxy's error page): the generic message below.
  }
  if (response.status === 429) {
    const wait = Number(response.headers.get("Retry-After"));
    if (Number.isFinite(wait) && wait > 0) return `Trop d'observations générées d'un coup — réessaie dans ${Math.ceil(wait)} s.`;
  }
  return message ?? "La rédaction a échoué. Réessaie dans un instant.";
}

export interface StartRunOptions {
  key: string;
  userId: string;
  terrainId: string;
  values: ObsValues;
  /** Its title in "Mes observations". */
  title: string;
}

/** Mirrors PAYWALL_HEADER (lib/quota-response.ts, server-only): the plan refused this generation and the paywall is opening. */
const PAYWALL_HEADER = "x-medart-paywall";

export function startRun({ key, userId, terrainId, values, title }: StartRunOptions): void {
  stopRun(key);
  // The observation on screen, if any: a generation the plan refuses must not wipe it.
  const previous = runs.get(key)?.snapshot ?? null;
  // AbortController is missing before Safari 12.1: the generation then simply can't be stopped.
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const run: Run = { snapshot: { text: "", state: "streaming" }, controller, frame: null };
  runs.set(key, run);
  emit(key);

  void (async () => {
    let raw = "";
    /** This generation used the account's free observation: its usage is refreshed now, and again if it fails (the unit may come back). */
    let trial = false;
    let answered = false;
    try {
      const response = await fetch("/api/observation/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ terrainId, values }),
        signal: controller?.signal,
        cache: "no-store",
      });
      answered = true;
      trial = response.headers.get(OBS_TRIAL_HEADER) === "1";
      if (trial) notifyUsageChanged();
      if (response.status === 403 && response.headers.has(PAYWALL_HEADER) && previous?.text.trim()) {
        // Refused by the plan (the paywall explains why): the observation already written stays on screen.
        update(key, run, previous, true);
        return;
      }
      if (!response.ok || !response.body) {
        update(key, run, { text: "", state: "error", error: await errorMessage(response) }, true);
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        raw += decoder.decode(value, { stream: true });
        const parsed = parseObsStream(raw, false);
        if (parsed.state !== "streaming") break;
        update(key, run, { text: parsed.text, state: "streaming" }, false);
      }
      raw += decoder.decode();
      const parsed = parseObsStream(raw, true);
      const text = parsed.text.trim();
      if (parsed.state === "done" && text) {
        const saved = saveObservation(userId, { terrainId, title, markdown: text });
        update(key, run, { text, state: "done", savedId: saved?.id }, true);
      } else {
        if (trial) notifyUsageChanged();
        update(
          key,
          run,
          { text: parsed.text, state: "error", error: parsed.error ?? (text ? "La rédaction a été interrompue. Régénère l'observation." : "La réponse est vide. Réessaie.") },
          true
        );
      }
    } catch (error) {
      const aborted = (error as { name?: string } | null)?.name === "AbortError";
      // Stopped before the answer arrived: whether it used the free observation is unknown here — ask.
      if (aborted && !answered) notifyUsageChanged();
      if (aborted) return; // stopRun already published the "stopped" state.
      if (trial) notifyUsageChanged();
      const text = parseObsStream(raw, false).text;
      update(key, run, { text, state: "error", error: "Connexion perdue pendant la rédaction. Vérifie ta connexion puis réessaie." }, true);
    }
  })();
}

/** Stops the generation in progress, keeping what was already written on screen. */
export function stopRun(key: string): void {
  const run = runs.get(key);
  if (!run || run.snapshot.state !== "streaming") return;
  run.controller?.abort();
  update(key, run, { text: run.snapshot.text, state: "stopped" }, true);
}

/** Forgets the observation shown for this terrain (a new patient). The saved copy stays in "Mes observations". */
export function clearRun(key: string): void {
  stopRun(key);
  if (runs.delete(key)) emit(key);
}
