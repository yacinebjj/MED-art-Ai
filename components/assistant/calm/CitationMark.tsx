"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, BookOpenText, Check } from "@/components/assistant/CopilotIcons";
import { useCalmReply } from "@/components/assistant/calm/reply-context";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip";
import { locateCitationAsync, peekCitationLocation, type ChatCitation, type CitationLocation, type CitationSourceText } from "@/lib/chat-citations";

/** The course texts a reply's citations are checked against, and how to open one. */
export interface CitationReading {
  sources: CitationSourceText[];
  onOpen?: (sourceId: number) => void;
}

export const CitationsContext = createContext<{ citations: readonly ChatCitation[]; reading: CitationReading | null }>({ citations: [], reading: null });

/**
 * « ¹ » after a statement taken from the student's course (Workspace): the
 * quoted passage is looked for in the course itself, once the reply is whole,
 * and the mark says what was found — word for word, in part, or not at all.
 * Never « verified » on the assistant's word alone (lib/chat-citations.ts).
 */
export function CitationMark({ index, children }: { index: number; children: ReactNode }) {
  const { citations, reading } = useContext(CitationsContext);
  const citation = citations.find((item) => item.index === index);
  return citation && reading ? <Mark citation={citation} reading={reading}>{children}</Mark> : null;
}

function Mark({ citation, reading, children }: { citation: ChatCitation; reading: CitationReading; children: ReactNode }) {
  const { words, settled } = useCalmReply();
  const { sources, onOpen } = reading;
  const { sourceTitle, quote } = citation;
  const [open, setOpen] = useState(false);
  const [touch, setTouch] = useState(false);
  // Checked off the render path: a long course takes a while to read, and is read once for all its citations.
  const [location, setLocation] = useState<CitationLocation | null | undefined>(() => (settled ? peekCitationLocation({ index: 0, sourceTitle, quote }, sources) : undefined));
  useEffect(() => {
    if (!settled) {
      setLocation(undefined);
      return;
    }
    const known = peekCitationLocation({ index: 0, sourceTitle, quote }, sources);
    setLocation(known);
    if (known !== undefined) return;
    let live = true;
    locateCitationAsync({ index: 0, sourceTitle, quote }, sources).then(
      (found) => live && setLocation(found),
      () => live && setLocation(null)
    );
    return () => {
      live = false;
    };
  }, [settled, sourceTitle, quote, sources]);

  const state = !settled ? "pending" : location === undefined ? "checking" : location === null ? "missing" : location.partial ? "partial" : "exact";
  const verdict =
    state === "pending"
      ? words.citePending
      : state === "checking"
        ? words.citeChecking
        : state === "missing"
          ? words.citeMissing
          : state === "partial"
            ? words.citePartial
            : location?.origin === "explication"
              ? words.citeExplication
              : words.citeExact;

  function tap() {
    // No hover under a finger: the first tap shows the passage, the second opens the course.
    if (touch && !open) setOpen(true);
    else if (location && onOpen) onOpen(location.sourceId);
    else setOpen((value) => !value);
  }

  return (
    <Tooltip open={open} onOpenChange={setOpen} delayDuration={120}>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-cite={quote}
          data-state={state}
          className="calm-cite"
          aria-label={words.citation(citation.index, sourceTitle)}
          onPointerDown={(event) => setTouch(event.pointerType === "touch")}
          onClick={tap}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" align="start" collisionPadding={12} className="calm-pop calm-passage">
        <p className="calm-passage-t" data-state={state}>
          {state === "missing" ? <AlertTriangle /> : state === "exact" || state === "partial" ? <Check /> : <BookOpenText />}
          <span>
            <b dir="auto">{location?.sourceTitle ?? sourceTitle}</b>
            {verdict}
          </span>
        </p>
        <p className="calm-passage-text" dir="auto">
          {location ? (
            <>
              {location.before}
              <mark>{location.match}</mark>
              {location.after}
            </>
          ) : (
            <>«{"\u202f"}{quote}{"\u202f"}»</>
          )}
        </p>
        {location && onOpen && <p className="calm-passage-open">{words.citeOpen}</p>}
      </TooltipContent>
    </Tooltip>
  );
}
