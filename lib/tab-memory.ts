"use client";

import { useRef, useSyncExternalStore } from "react";
import { onAccountLeft, presentAccount } from "@/lib/account-memory";
import { useAuth } from "@/providers/AuthProvider";

/**
 * What a tab last showed, held in memory — never on disk — so that opening it
 * again draws it whole in its very first frame. The server is asked in the
 * background and whatever is new takes its place.
 *
 * - One account's data is never read for another (shared phones and PCs), and
 *   none of it is left once that account has signed out (lib/account-memory.ts).
 * - It is the page's state itself, not a copy of it: a change that ends after
 *   the page was left (a save, an undo) is there on the next visit.
 * - An answer never undoes what was done here: it is dropped when something
 *   changed since it was asked for, or while a change is on its way (`hold`).
 */
export interface TabMemory<T> {
  /** What is held for this account; null when nothing is. */
  read: (account: string | null) => T | null;
  /** A change made here: on screen at once. */
  update: (account: string | null, next: T | ((current: T) => T)) => void;
  /** Around a change sent to the server: call it first, and what it returns once the answer is in. */
  hold: () => () => void;
  /**
   * Asks the server. `merge` lets the page keep what is being edited. False
   * when it could not answer: what is held stays.
   */
  refresh: (account: string, merge?: (current: T, answer: T) => T) => Promise<boolean>;
  subscribe: (listener: () => void) => () => void;
}

export function tabMemory<T>({ load, empty, same }: { load: () => Promise<T | null>; empty: T; same: (a: T, b: T) => boolean }): TabMemory<T> {
  let owner: string | null = null;
  // `whole`: false while it only holds changes made before the server ever answered.
  let held: { value: T; whole: boolean } | null = null;
  let changes = 0;
  let sending = 0;
  let asked: { changes: number; sending: number; answer: Promise<T | null> } | null = null;
  const listeners = new Set<() => void>();

  const show = (value: T, whole: boolean) => {
    held = { value, whole };
    listeners.forEach((listener) => listener());
  };

  onAccountLeft(() => {
    owner = null;
    held = null;
    asked = null;
  });

  const refresh: TabMemory<T>["refresh"] = async (account, merge) => {
    if (account !== presentAccount()) return false;
    if (owner !== account) {
      owner = account;
      held = null;
      asked = null;
    }
    // One request at a time: a page opened again while it is being asked waits for the same answer.
    const request = asked ?? { changes, sending, answer: load().catch(() => null) };
    if (asked === null) {
      asked = request;
      void request.answer.then(() => {
        if (asked === request) asked = null;
      });
    }
    const answer = await request.answer;
    if (answer === null) return false;
    // Another account signed in meanwhile: not its answer.
    if (owner !== account) return true;
    const current = held;
    if (current === null) {
      show(answer, true);
      return true;
    }
    // Something was done here since: what is held is the newer of the two.
    if (request.changes !== changes || request.sending > 0 || sending > 0) return current.whole || refresh(account, merge);
    const next = merge ? merge(current.value, answer) : answer;
    if (!current.whole || !same(current.value, next)) show(next, true);
    return true;
  };

  return {
    refresh,
    read: (account) => (account !== null && account === owner && held !== null ? held.value : null),
    update: (account, next) => {
      // A change that ends once its account has left: nothing is kept of it here.
      if (account === null || account !== presentAccount()) return;
      owner = account;
      changes += 1;
      if (typeof next === "function") show((next as (current: T) => T)(held?.value ?? empty), held?.whole ?? false);
      else show(next, true);
    },
    hold: () => {
      let settled = false;
      sending += 1;
      return () => {
        if (!settled) sending -= 1;
        settled = true;
      };
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** What a tab's memory holds for the signed-in account, followed as it changes. Null on the server and while its HTML hydrates. */
export function useTabMemory<T>(memory: TabMemory<T>): { account: string | null; signedOut: boolean; value: T | null } {
  const { user, loading } = useAuth();
  // Signing out empties `user`, and this memory, a moment before the page is left: it stays drawn until then.
  const last = useRef<{ account: string | null; value: T | null }>({ account: null, value: null });
  const account = user?.id ?? last.current.account;
  const held = useSyncExternalStore(
    memory.subscribe,
    () => memory.read(account),
    () => null
  );
  if (user) last.current = { account, value: held };
  return { account, signedOut: !loading && account === null, value: last.current.value };
}
