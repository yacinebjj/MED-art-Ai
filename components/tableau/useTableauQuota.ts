"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { MODE_TABLEAU_ENABLED } from "@/lib/feature-flags";
import { USAGE_CHANGED_EVENT } from "@/hooks/useUsage";
import { tTableau } from "@/lib/translations/tableau";
import type { Language } from "@/providers/LanguageProvider";
import type { TableauQuotaSnapshot } from "@/lib/subscription";

/**
 * What the student can start in Mode Tableau, for the Copilot entries
 * (GET /api/tableau/quota, read-only). One module-level store shared by both
 * Copilots, like hooks/useUsage.ts: read when a "+" menu first opens (and
 * again when it is older than a minute), then after every lesson
 * (« medart:usage-changed »). The server enforces the quota on its own; this
 * only drives the labels and the client-side paywall shortcut.
 */

export type TableauQuotaState =
  /** Flag off, or the route answers 404 (or the student is signed out). */
  | { status: "off" }
  /** Not read yet, or being read for the first time. */
  | { status: "loading" }
  /** The quota could not be read (503, network): the lesson route decides on send. */
  | { status: "unknown" }
  | { status: "ready"; quota: TableauQuotaSnapshot };

const STALE_MS = 60_000;

let state: TableauQuotaState = MODE_TABLEAU_ENABLED ? { status: "loading" } : { status: "off" };
let fetchedAt = 0;
let inFlight: Promise<void> | null = null;
let windowListenerInstalled = false;
const listeners = new Set<() => void>();

const SERVER_STATE: TableauQuotaState = MODE_TABLEAU_ENABLED ? { status: "loading" } : { status: "off" };

function setState(next: TableauQuotaState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function isQuotaSnapshot(value: unknown): value is TableauQuotaSnapshot {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<TableauQuotaSnapshot>;
  return (
    typeof v.unavailable === "boolean" &&
    (v.plan === "free" || v.plan === "pro") &&
    typeof v.remaining === "number" &&
    typeof v.locked === "boolean" &&
    Boolean(v.trial && typeof v.trial.cap === "number") &&
    Boolean(v.daily && typeof v.daily.cap === "number")
  );
}

export function refreshTableauQuota(): Promise<void> {
  if (!MODE_TABLEAU_ENABLED) return Promise.resolve();
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const res = await fetch("/api/tableau/quota", { cache: "no-store" });
      if (res.status === 404 || res.status === 401) {
        setState({ status: "off" });
        return;
      }
      const body: unknown = res.ok ? await res.json().catch(() => null) : null;
      if (isQuotaSnapshot(body)) setState({ status: "ready", quota: body });
      // Any other failure keeps the last known snapshot.
      else if (state.status !== "ready") setState({ status: "unknown" });
    } catch {
      if (state.status !== "ready") setState({ status: "unknown" });
    } finally {
      fetchedAt = Date.now();
      inFlight = null;
    }
  })();
  return inFlight;
}

function ensureWindowListener() {
  if (windowListenerInstalled || typeof window === "undefined") return;
  windowListenerInstalled = true;
  window.addEventListener(USAGE_CHANGED_EVENT, () => {
    // Only once something showed the quota: an unrelated page's generation must not trigger a read.
    if (fetchedAt > 0) void refreshTableauQuota();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTableauQuota(): { state: TableauQuotaState; ensureFresh: () => void } {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => state,
    () => SERVER_STATE
  );
  useEffect(() => {
    if (MODE_TABLEAU_ENABLED) ensureWindowListener();
  }, []);
  /** A "+" menu opened: read the quota unless a fresh read is already there. */
  const ensureFresh = useCallback(() => {
    if (!MODE_TABLEAU_ENABLED || inFlight) return;
    if (fetchedAt === 0 || Date.now() - fetchedAt > STALE_MS) void refreshTableauQuota();
  }, []);
  return { state: snapshot, ensureFresh };
}

/** What a Copilot entry shows and does for a given quota state. */
export interface TableauEntryView {
  /** The count or status next to « Mode Tableau » (null: the entry's usual hint). */
  badge: string | null;
  /** Greyed out: « Bientôt disponible ». */
  disabled: boolean;
  /** A tap: arm the composer, open the pro_tableau paywall (no request), or explain the daily cap. */
  action: "arm" | "paywall" | "limit" | "none";
  /** The daily cap's message (action "limit"). */
  limitMessage: string | null;
}

function formatResetTime(iso: string | null, language: Language): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return date.toLocaleTimeString(language === "en" ? "en-GB" : "fr-FR", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
}

export function tableauEntryView(state: TableauQuotaState, language: Language): TableauEntryView {
  if (state.status === "off") return { badge: tTableau("soon", language), disabled: true, action: "none", limitMessage: null };
  if (state.status !== "ready") return { badge: null, disabled: false, action: "arm", limitMessage: null };
  const { quota } = state;
  if (quota.unavailable) return { badge: tTableau("soon", language), disabled: true, action: "none", limitMessage: null };
  if (quota.plan === "free") {
    if (quota.locked || quota.remaining <= 0) return { badge: tTableau("proLocked", language), disabled: false, action: "paywall", limitMessage: null };
    return { badge: tTableau("trial", language), disabled: false, action: "arm", limitMessage: null };
  }
  const cap = quota.daily.cap;
  if (quota.remaining > 0) return { badge: tTableau("countToday", language, { n: quota.remaining, cap }), disabled: false, action: "arm", limitMessage: null };
  const time = formatResetTime(quota.daily.resetsAt, language);
  return {
    badge: time ? tTableau("backAt", language, { cap, time }) : tTableau("countToday", language, { n: 0, cap }),
    disabled: false,
    action: "limit",
    limitMessage: time ? tTableau("dailyLimit", language, { cap, time }) : tTableau("dailyLimitNoTime", language, { cap }),
  };
}
