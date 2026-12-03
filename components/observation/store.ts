"use client";

import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import type { ObsValue, ObsValues } from "@/lib/observation/template";

/**
 * Observation médicale — the notes of the open terrain. One store per
 * workspace. A keystroke renders its own field and nothing else: a field
 * listens to its own value only, and the counters ("3/12", "5 éléments
 * notés"…) catch up once that keystroke is on screen, a frame later, reading
 * figures derived once per change (Workspace.tsx, tallyOf).
 *
 * A few lines on React's own useSyncExternalStore rather than a store
 * library: the feature shares no module with the rest of the app beyond
 * React itself (see icons.tsx for why that matters).
 */

export interface ObsState {
  values: ObsValues;
  setValue: (id: string, value: ObsValue) => void;
  /** Fills several fields at once ("Examen normal"). */
  patch: (values: ObsValues) => void;
  replace: (values: ObsValues) => void;
}

type Listener = (state: ObsState, previous: ObsState) => void;

export interface ObsStore {
  getState: () => ObsState;
  /** Every change, as it happens (the autosave). */
  subscribe: (listener: Listener) => () => void;
  /** Changes of one field, as they happen (its input). */
  subscribeField: (id: string, listener: () => void) => () => void;
  /** Every change, once it is on screen (the counters); a burst of keystrokes wakes them once. */
  subscribeAfterPaint: (listener: () => void) => () => void;
}

/** Runs `callback` once the next frame is painted (a task queued from requestAnimationFrame); soon, when no frame is coming. */
export function afterPaint(callback: () => void): void {
  if (typeof requestAnimationFrame !== "function" || document.visibilityState === "hidden") window.setTimeout(callback, 0);
  else requestAnimationFrame(() => window.setTimeout(callback, 0));
}

export function createObsStore(initial: ObsValues): ObsStore {
  const listeners = new Set<Listener>();
  const fieldListeners = new Map<string, Set<() => void>>();
  const lateListeners = new Set<() => void>();
  let lateScheduled = false;
  const wakeLate = () => {
    lateScheduled = false;
    lateListeners.forEach((listener) => listener());
  };
  let state: ObsState;
  const commit = (values: ObsValues, changed: string[]) => {
    const previous = state;
    state = { ...state, values };
    for (const id of changed) fieldListeners.get(id)?.forEach((listener) => listener());
    listeners.forEach((listener) => listener(state, previous));
    if (!lateScheduled && lateListeners.size) {
      lateScheduled = true;
      afterPaint(wakeLate);
    }
  };
  state = {
    values: initial,
    setValue: (id, value) => {
      if (state.values[id] !== value) commit({ ...state.values, [id]: value }, [id]);
    },
    patch: (values) => {
      const changed = Object.keys(values).filter((id) => state.values[id] !== values[id]);
      if (changed.length) commit({ ...state.values, ...values }, changed);
    },
    // Always a change, even to identical notes: the autosave counts on it ("Nouveau patient").
    replace: (values) => {
      const changed = Object.keys(state.values).filter((id) => state.values[id] !== values[id]);
      for (const id of Object.keys(values)) if (!(id in state.values)) changed.push(id);
      commit(values, changed);
    },
  };
  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeField: (id, listener) => {
      const set = fieldListeners.get(id) ?? new Set<() => void>();
      fieldListeners.set(id, set);
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
    subscribeAfterPaint: (listener) => {
      lateListeners.add(listener);
      return () => {
        lateListeners.delete(listener);
      };
    },
  };
}

export const ObsStoreContext = createContext<ObsStore | null>(null);

export function useObsStore(): ObsStore {
  const store = useContext(ObsStoreContext);
  if (!store) throw new Error("ObsStoreContext manquant.");
  return store;
}

/** One field's value: re-renders when that field changes, and only then. */
export function useObsValue(id: string): ObsValue | undefined {
  const store = useObsStore();
  const subscribe = useCallback((listener: () => void) => store.subscribeField(id, listener), [store, id]);
  const read = useCallback(() => store.getState().values[id], [store, id]);
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * A figure derived from all the notes, refreshed once the change is on
 * screen. `select` must be stable (module level or useCallback), cheap, and
 * return a primitive.
 */
export function useObsSelect<T>(select: (state: ObsState) => T): T {
  const store = useObsStore();
  const read = useCallback(() => select(store.getState()), [store, select]);
  return useSyncExternalStore(store.subscribeAfterPaint, read, read);
}
