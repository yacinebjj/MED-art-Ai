"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { onAccountLeft } from "@/lib/account-memory";
import type { UsageSnapshot } from "@/lib/subscription";

/** Window event any page dispatches after a quota-consuming action (generation, upload…). */
export const USAGE_CHANGED_EVENT = "medart:usage-changed";

/** Tells every mounted useUsage() to re-read /api/subscription. */
export function notifyUsageChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(USAGE_CHANGED_EVENT));
}

interface UsageState {
  usage: UsageSnapshot | null;
  loading: boolean;
  /** True once at least one fetch has completed (success or failure). */
  loaded: boolean;
}

/*
 * One module-level store shared by every useUsage() caller: the paywall
 * provider and the pages' pre-generation warnings all read the same
 * snapshot, and concurrent refreshes are coalesced into a single request.
 */
let state: UsageState = { usage: null, loading: false, loaded: false };
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;
let windowListenerInstalled = false;

const SERVER_STATE: UsageState = { usage: null, loading: false, loaded: false };

function setState(next: UsageState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function isUsageSnapshot(value: unknown): value is UsageSnapshot {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<UsageSnapshot>;
  return typeof v.planId === "string" && typeof v.isTrial === "boolean" && typeof v.courses === "object" && v.courses !== null;
}

/** Body of the in-flight / last /api/subscription call, shared with AuthProvider so app start makes ONE request, not two. */
let lastBody: Promise<unknown> | null = null;
let lastBodyStartedAt = 0;
const BODY_REUSE_MS = 5_000;

// One account's plan is never shown to the next: emptied as it leaves, and an answer still on its way for it is ignored.
let departures = 0;
onAccountLeft(() => {
  departures += 1;
  inFlight = null;
  lastBody = null;
  setState(SERVER_STATE);
});

/** Full /api/subscription payload (trial, subscription, usage), coalesced with useUsage's own refresh. null on failure. */
export function fetchSubscriptionPayload(): Promise<unknown> {
  const fresh = lastBody !== null && (inFlight !== null || Date.now() - lastBodyStartedAt < BODY_REUSE_MS);
  if (!fresh) void refreshUsage();
  return lastBody ?? Promise.resolve(null);
}

function refreshUsage(): Promise<void> {
  if (inFlight) return inFlight;
  const askedAfter = departures;
  const settle = (next: UsageState) => {
    if (askedAfter === departures) setState(next);
  };
  setState({ ...state, loading: true });
  let resolveBody: (body: unknown) => void = () => undefined;
  lastBodyStartedAt = Date.now();
  lastBody = new Promise((resolve) => {
    resolveBody = resolve;
  });
  inFlight = (async () => {
    try {
      const res = await fetch("/api/subscription", { cache: "no-store" });
      if (!res.ok) {
        resolveBody(null);
        // 401 (signed out) → no usage; any other failure keeps the last known snapshot.
        settle({ usage: res.status === 401 ? null : state.usage, loading: false, loaded: true });
        return;
      }
      const body: unknown = await res.json();
      resolveBody(body);
      const usage = body && typeof body === "object" && "usage" in body ? (body as { usage: unknown }).usage : null;
      settle({ usage: isUsageSnapshot(usage) ? usage : null, loading: false, loaded: true });
    } catch {
      resolveBody(null);
      settle({ ...state, loading: false, loaded: true });
    } finally {
      if (askedAfter === departures) inFlight = null;
    }
  })();
  return inFlight;
}

function ensureWindowListener() {
  if (windowListenerInstalled || typeof window === "undefined") return;
  windowListenerInstalled = true;
  window.addEventListener(USAGE_CHANGED_EVENT, () => {
    void refreshUsage();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Current plan usage (GET /api/subscription → usage). Refreshes on mount
 * (once per page load, shared) and whenever "medart:usage-changed" fires.
 */
export function useUsage(): UsageState & { refresh: () => Promise<void> } {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => state,
    () => SERVER_STATE
  );

  useEffect(() => {
    ensureWindowListener();
    if (!state.loaded && !inFlight) void refreshUsage();
  }, []);

  const refresh = useCallback(() => refreshUsage(), []);

  return { ...snapshot, refresh };
}

/** Units left in a counter, never negative. */
export function remaining(counter: { used: number; cap: number }): number {
  return Math.max(0, counter.cap - counter.used);
}
