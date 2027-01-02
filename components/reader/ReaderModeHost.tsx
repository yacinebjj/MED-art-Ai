"use client";

import { useCallback, useRef, useState, type ComponentType, type ReactNode } from "react";
import { BookOpen } from "lucide-react";
import { LessonOnScreen, ReportErrorButton } from "@/components/support/ReportErrorButton";
import { useBackCloses } from "@/hooks/useBackCloses";
import { lazyComponent } from "@/lib/lazy-component";
import { isChunkLoadError, recoverFromChunkError } from "@/lib/chunk-recovery";
import type { DocumentReaderProps } from "./DocumentReader";

// The document view (paper layout, annotation engine, protection) is its own
// chunk, fetched on hover/focus of the button: the Studio's first paint and
// its bundles stay exactly as they were.
const documentReader = lazyComponent<ComponentType<DocumentReaderProps>>(() => import("./DocumentReader").then((m) => m.default));

function preloadReader(): void {
  void documentReader.preload().catch(() => undefined);
}

/**
 * Wraps a Studio result with a « Mode lecture » button, and « Signaler une
 * erreur » next to it. The reader moves this
 * very DOM node onto an A4 sheet (one React instance, no refetch, state kept)
 * and puts it back on close. The slot div is the node's only React parent, so
 * React never has to insert anything next to it while it is away.
 */
export function ReaderModeHost({
  children,
  docKey,
  title,
  language = "fr",
  enabled = true,
}: {
  children: ReactNode;
  /** Stable id of the document: annotations are saved under it. */
  docKey: string;
  title: string;
  language?: string;
  enabled?: boolean;
}) {
  const slotRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [Reader, setReader] = useState<ComponentType<DocumentReaderProps> | null>(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  const en = language === "en";

  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus({ preventScroll: true });
  }, []);
  useBackCloses(open, close);

  const openReader = useCallback(() => {
    setStatus("loading");
    documentReader.preload().then(
      (component) => {
        setReader(() => component);
        setStatus("idle");
        setOpen(true);
      },
      (error: unknown) => {
        // A deploy replaced this build's chunks: load the new build, once.
        if (isChunkLoadError(error) && recoverFromChunkError()) return;
        setStatus("failed");
      }
    );
  }, []);

  return (
    <div>
      <div className="mb-2 flex flex-col items-end gap-1">
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
          <ReportErrorButton place={title} />
          {enabled ? (
            <button
              ref={buttonRef}
              type="button"
              onPointerEnter={preloadReader}
              onFocus={preloadReader}
              onClick={openReader}
              disabled={status === "loading"}
              aria-busy={status === "loading"}
              title={en ? "Protected A4 document view, with annotations" : "Vue document A4 protégée et annotable"}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden />
              {status === "loading" ? (en ? "Opening…" : "Ouverture…") : en ? "Reading mode" : "Mode lecture"}
            </button>
          ) : null}
        </div>
        {enabled && status === "failed" ? (
          <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">
            {en
              ? "Reading mode could not load: check your connection and try again."
              : "Le mode lecture n'a pas pu se charger : vérifie ta connexion et réessaie."}
          </p>
        ) : null}
      </div>
      <div ref={slotRef}>
        <div ref={contentRef}>
          <LessonOnScreen.Provider value={title}>{children}</LessonOnScreen.Provider>
        </div>
      </div>
      {open && enabled && Reader ? (
        <Reader content={contentRef} home={slotRef} docKey={docKey} title={title} language={language} onClose={close} />
      ) : null}
    </div>
  );
}
