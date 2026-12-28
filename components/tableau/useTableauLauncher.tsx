"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { TableauSession, type TableauFixture, type TableauLessonRequest } from "./session";
import { allowSound } from "@/lib/voice/backup/player";
import { tTableau } from "@/lib/translations/tableau";

/** The board's own chunk (engine, board CSS, Caveat): fetched as soon as Mode Tableau is armed. */
export function loadTableauOverlay() {
  return import("./TableauOverlay");
}

// Until the chunk is there (a tap right after arming), the board's paper already covers the page.
const TableauOverlay = dynamic(() => import("./TableauOverlay"), {
  ssr: false,
  loading: () => <div aria-hidden="true" className="fixed inset-0 z-[9998] bg-[#F8FAFC] dark:bg-[#060910]" />,
});

/**
 * `?tableau=ic` or `?tableau=ph` replays a prototype lesson (no model, no
 * quota, no history) outside production, for QA. The lesson route refuses
 * it in production on its own.
 */
export function tableauFixtureFromUrl(): TableauFixture | undefined {
  if (process.env.NEXT_PUBLIC_VERCEL_ENV === "production") return undefined;
  try {
    const value = new URLSearchParams(window.location.search).get("tableau");
    return value === "ic" || value === "ph" ? value : undefined;
  } catch {
    return undefined;
  }
}

type ActiveLesson<C> =
  | { session: TableauSession; context: C; request: TableauLessonRequest }
  /** A replay: nothing to send again, nothing to record. */
  | { session: TableauSession; context: null; request: null };

export interface TableauLauncher<C> {
  /** The board, to render anywhere in the page (it portals itself into <body>). */
  overlay: ReactNode;
  isOpen: boolean;
  /** Starts the request now (inside the send tap) and opens the board. */
  launch: (request: TableauLessonRequest, context: C) => void;
  /** « Revoir au tableau »: a finished lesson from this tab's memory, no request. False when it is gone. */
  replay: (key: string) => boolean;
  prefetch: () => void;
}

/**
 * Opens the board for one lesson at a time. `onRecord` hands the page what
 * to keep in its chat once the lesson has at least one beat: when the
 * stream settles, and again when the board closes (with the questions
 * asked meanwhile). The page makes it idempotent. A replay records nothing.
 */
export function useTableauLauncher<C>(handlers: { onRecord?: (session: TableauSession, context: C) => void }): TableauLauncher<C> {
  const [active, setActive] = useState<ActiveLesson<C> | null>(null);
  const activeRef = useRef<ActiveLesson<C> | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const open = useCallback((next: ActiveLesson<C> | null) => {
    activeRef.current = next;
    setActive(next);
  }, []);

  const launch = useCallback(
    (request: TableauLessonRequest, context: C) => {
      // Inside the tap, before the request: the board's player may then start whenever its voice needs it.
      allowSound();
      const session = TableauSession.start(request, {
        connectionLost: tTableau("connectionLost", request.language),
        lessonFailed: tTableau("lessonFailed", request.language),
      });
      session.onSettled((settled) => {
        if (settled.beats.length > 0) handlersRef.current.onRecord?.(settled, context);
      });
      open({ session, context, request });
    },
    [open]
  );

  const replay = useCallback(
    (key: string) => {
      allowSound();
      const session = TableauSession.replay(key);
      if (!session) return false;
      open({ session, context: null, request: null });
      return true;
    },
    [open]
  );

  const retry = useCallback(() => {
    const current = activeRef.current;
    if (!current || current.request === null) return;
    current.session.abort();
    launch(current.request, current.context);
  }, [launch]);

  const close = useCallback(() => {
    const current = activeRef.current;
    if (!current) return;
    open(null);
    // Closing stops the request (the server stops the model); what arrived stays.
    current.session.abort();
    if (current.request !== null && current.session.beats.length > 0) handlersRef.current.onRecord?.(current.session, current.context);
  }, [open]);

  const prefetch = useCallback(() => {
    loadTableauOverlay().catch(() => undefined);
  }, []);

  const overlay = active ? <TableauOverlay key={active.session.key} session={active.session} onClose={close} onRetry={active.request ? retry : undefined} /> : null;
  return { overlay, isOpen: active !== null, launch, replay, prefetch };
}
