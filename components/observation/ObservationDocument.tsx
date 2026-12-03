"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Copy, FileText, Loader2, Printer } from "./icons";
import { cn } from "@/lib/utils";
import { countTodos, parseMarkdown, type Block, type Inline, type ListBlock } from "./markdown";
import { copyObservation, downloadWord, printObservation, type ExportMeta } from "./export";

/**
 * Observation médicale — the written observation as a sheet of paper, and
 * the ways to take it away (clipboard, PDF, Word).
 *
 * While it streams, nothing on the page moves: the sheet only grows
 * downward, the status lives in a fixed slot of the toolbar, and what sits
 * below the sheet appears once the writing is over (CLS stays 0).
 */

export type DocStatus = "streaming" | "done" | "stopped" | "error";

function Inlines({ inlines }: { inlines: Inline[] }) {
  return (
    <>
      {inlines.map((inline, index) => {
        let node: ReactNode = inline.text;
        if (inline.todo) {
          node = (
            <mark className="rounded-md bg-amber-200/80 px-1 py-0.5 font-sans text-[0.82em] font-bold not-italic text-amber-900 [box-decoration-break:clone] dark:bg-amber-400/20 dark:text-amber-200">
              {inline.text}
            </mark>
          );
        }
        if (inline.em) node = <em>{node}</em>;
        if (inline.strong) node = <strong className="font-semibold text-slate-950 dark:text-white">{node}</strong>;
        return <Fragment key={index}>{node}</Fragment>;
      })}
    </>
  );
}

function List({ list }: { list: ListBlock }) {
  const items = list.items.map((item, index) => (
    <li key={index} className="pl-1">
      <Inlines inlines={item.inlines} />
      {item.children ? <List list={item.children} /> : null}
    </li>
  ));
  return list.kind === "ol" ? (
    <ol start={list.start} className="my-2 list-decimal space-y-1 pl-6 marker:font-sans marker:text-[0.85em] marker:font-bold marker:text-sky-800 dark:marker:text-sky-300">
      {items}
    </ol>
  ) : (
    <ul className="my-2 list-disc space-y-1 pl-6 marker:text-sky-700/70 dark:marker:text-sky-300/70">{items}</ul>
  );
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "h1":
            return (
              <h1 key={index} className="text-balance text-center font-sans text-xl font-extrabold uppercase tracking-[0.08em] text-slate-950 dark:text-white sm:text-2xl">
                <Inlines inlines={block.inlines} />
              </h1>
            );
          case "h2":
            return (
              <h2
                key={index}
                className="mb-2.5 mt-8 flex items-center gap-2.5 border-b border-slate-200 pb-1.5 font-sans text-[12.5px] font-extrabold uppercase tracking-[0.14em] text-sky-900 dark:border-slate-700/80 dark:text-sky-300 sm:text-[13px]"
              >
                <span aria-hidden className="h-3.5 w-1 shrink-0 rounded-full bg-gradient-to-b from-sky-500 to-blue-700" />
                <span>
                  <Inlines inlines={block.inlines} />
                </span>
              </h2>
            );
          case "h3":
            return (
              <h3 key={index} className="mb-1 mt-5 font-sans text-[13.5px] font-bold text-slate-900 dark:text-slate-100">
                <Inlines inlines={block.inlines} />
              </h3>
            );
          case "p": {
            // The line under the title (service · établissement · date · rédacteur).
            const meta = index > 0 && blocks[index - 1].kind === "h1";
            return meta ? (
              <p key={index} className="mb-7 mt-2 border-b-2 border-sky-900/70 pb-4 text-center font-sans text-[12.5px] leading-relaxed text-slate-500 dark:border-sky-300/40 dark:text-slate-400">
                <Inlines inlines={block.inlines} />
              </p>
            ) : (
              <p key={index} className="my-2 sm:text-justify">
                <Inlines inlines={block.inlines} />
              </p>
            );
          }
          case "hr":
            return <hr key={index} className="my-6 border-slate-200 dark:border-slate-700" />;
          default:
            return <List key={index} list={block} />;
        }
      })}
    </>
  );
}

type ActionState = "idle" | "busy" | "done" | "failed";

function useAction(): [ActionState, (task: () => Promise<void> | void) => void] {
  const [state, setState] = useState<ActionState>("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const run = (task: () => Promise<void> | void) => {
    setState("busy");
    window.clearTimeout(timer.current);
    // Called right here, inside the tap: Safari only lets the clipboard and
    // downloads through from the event handler itself, not from a later tick.
    let result: Promise<void> | void;
    try {
      result = task();
    } catch (error) {
      result = Promise.reject(error);
    }
    Promise.resolve(result)
      .then(
        () => setState("done"),
        () => setState("failed")
      )
      .finally(() => {
        timer.current = window.setTimeout(() => setState("idle"), 2200);
      });
  };
  return [state, run];
}

const TOOL =
  "inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-bold transition-[background-color,color,transform,opacity] duration-150 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40";

export function ObservationDocument({ markdown, status, meta }: { markdown: string; status: DocStatus; meta: ExportMeta }) {
  const blocks = useMemo(() => parseMarkdown(markdown), [markdown]);
  const todos = useMemo(() => (status === "streaming" ? 0 : countTodos(blocks)), [blocks, status]);
  const paper = useRef<HTMLElement>(null);
  const [copyState, copy] = useAction();
  const [printState, print] = useAction();
  const [wordState, word] = useAction();
  const ready = status !== "streaming" && markdown.trim().length > 0;

  // The student's own observation: copying it by hand (Ctrl+C, right click)
  // keeps its real text. The app-wide clipboard deterrent (hooks/useSecurityGuard.ts,
  // listening on the document) stays in force everywhere else.
  useEffect(() => {
    const element = paper.current;
    if (!element) return;
    const keep = (event: Event) => event.stopPropagation();
    element.addEventListener("copy", keep);
    element.addEventListener("contextmenu", keep);
    return () => {
      element.removeEventListener("copy", keep);
      element.removeEventListener("contextmenu", keep);
    };
  }, []);

  let statusText: ReactNode;
  if (status === "streaming") {
    statusText = (
      <>
        <span aria-hidden className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75 motion-reduce:animate-none" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-sky-500" />
        </span>
        MedArt rédige…
      </>
    );
  } else if (status === "done") {
    statusText = todos ? (
      <>
        <span aria-hidden className="h-2 w-2 rounded-full bg-amber-500" />
        <span>
          Prête · <span className="text-amber-700 dark:text-amber-300">{todos === 1 ? "1 élément à compléter" : `${todos} éléments à compléter`}</span>
        </span>
      </>
    ) : (
      <>
        <Check aria-hidden className="h-4 w-4 text-emerald-500" />
        Prête
      </>
    );
  } else {
    statusText = (
      <>
        <span aria-hidden className="h-2 w-2 rounded-full bg-rose-500" />
        {status === "stopped" ? "Rédaction arrêtée" : "Rédaction incomplète"}
      </>
    );
  }

  return (
    <div className="mx-auto max-w-[54rem]">
      <div className="mb-3 flex min-h-[2.75rem] flex-wrap items-center gap-2">
        <p role="status" className="mr-auto flex min-w-0 items-center gap-2 text-[13px] font-semibold text-foreground">
          {statusText}
        </p>
        <div className="flex items-center gap-1 rounded-2xl bg-white/60 p-1 shadow-sm ring-1 ring-black/5 backdrop-blur dark:bg-white/[0.05] dark:ring-white/10">
          <button
            type="button"
            disabled={!ready || copyState === "busy"}
            onClick={() => copy(() => copyObservation(markdown))}
            className={cn(TOOL, copyState === "done" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "text-foreground hover:bg-black/5 dark:hover:bg-white/10")}
          >
            {copyState === "done" ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />}
            {copyState === "done" ? "Copiée" : copyState === "failed" ? "Échec" : "Copier"}
          </button>
          <button
            type="button"
            disabled={!ready || printState === "busy"}
            onClick={() => print(() => printObservation(markdown, meta))}
            className={cn(TOOL, "text-foreground hover:bg-black/5 dark:hover:bg-white/10")}
          >
            {printState === "busy" ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Printer aria-hidden className="h-4 w-4" />}
            {printState === "failed" ? "Échec" : "PDF"}
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => word(() => downloadWord(markdown, meta))}
            className={cn(TOOL, "text-foreground hover:bg-black/5 dark:hover:bg-white/10")}
          >
            {wordState === "done" ? <Check aria-hidden className="h-4 w-4 text-emerald-500" /> : <FileText aria-hidden className="h-4 w-4" />}
            Word
          </button>
        </div>
      </div>

      <article
        ref={paper}
        lang="fr"
        aria-busy={status === "streaming"}
        className="relative overflow-hidden rounded-[1.75rem] bg-white px-5 pb-10 pt-8 font-serif text-[15.5px] leading-[1.72] text-slate-800 shadow-[0_1px_0_rgba(15,23,42,0.04),0_30px_70px_-28px_rgba(15,23,42,0.35)] ring-1 ring-black/[0.06] [hyphens:auto] dark:bg-slate-900 dark:text-slate-200 dark:ring-white/10 sm:px-12 sm:pb-14 sm:pt-12 sm:text-[16px]"
      >
        <span aria-hidden className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600" />
        {status === "streaming" ? (
          <span aria-hidden className="absolute inset-x-0 top-1.5 h-0.5 overflow-hidden">
            <style>{"@keyframes obs-scan{from{transform:translateX(-100%)}to{transform:translateX(300%)}}"}</style>
            <span className="block h-full w-1/3 animate-[obs-scan_1.4s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-sky-400 to-transparent motion-reduce:animate-none" />
          </span>
        ) : null}
        {blocks.length ? (
          <Blocks blocks={blocks} />
        ) : status === "streaming" ? (
          <div aria-hidden className="space-y-3">
            <div className="mx-auto h-6 w-2/3 animate-pulse rounded-lg bg-slate-200/80 motion-reduce:animate-none dark:bg-slate-700/60" />
            <div className="mx-auto h-3 w-1/2 animate-pulse rounded bg-slate-200/70 motion-reduce:animate-none dark:bg-slate-700/50" />
            <div className="h-px" />
            {[92, 100, 84, 96, 70, 100, 88].map((width, index) => (
              <div key={index} className="h-3 animate-pulse rounded bg-slate-200/70 motion-reduce:animate-none dark:bg-slate-700/50" style={{ width: `${width}%` }} />
            ))}
          </div>
        ) : null}
      </article>
    </div>
  );
}
