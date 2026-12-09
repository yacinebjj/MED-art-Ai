"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import type * as Guides from "@/lib/observation/guides";
import type { ObsPart } from "@/lib/observation/template";
import { cn } from "@/lib/utils";
import { ChevronRight, CircleAlert, Sparkles } from "./icons";

/**
 * Observation médicale — the "how to" layer over the form: under each field it
 * covers, how to perform the gesture or phrase the question; at the head of the
 * history, the terrain's interview guide in French and Algerian Darija.
 *
 * The guides are teaching data (lib/observation/guides.ts) fetched in a chunk of
 * their own once the form has painted: the form never waits for them, its first
 * load is unchanged, and nothing here reaches the model.
 */

type GuidesModule = typeof Guides;

let loaded: GuidesModule | null = null;
let loading: Promise<GuidesModule> | null = null;

function loadGuides(): Promise<GuidesModule> {
  if (!loading) {
    loading = import("@/lib/observation/guides").then(
      (mod) => {
        loaded = mod;
        return mod;
      },
      (error: unknown) => {
        // A chunk that failed to download is asked for again on the next mount.
        loading = null;
        throw error;
      }
    );
  }
  return loading;
}

/** The guides — null until their chunk has arrived (or if it cannot be fetched: the form works without them). */
export function useObservationGuides(): GuidesModule | null {
  const [guides, setGuides] = useState<GuidesModule | null>(loaded);
  useEffect(() => {
    if (guides) return undefined;
    let alive = true;
    loadGuides().then(
      (mod) => {
        if (alive) setGuides(mod);
      },
      () => undefined
    );
    return () => {
      alive = false;
    };
  }, [guides]);
  return guides;
}

/** What the guide under a field is called, by part of the observation. */
export function guideLabel(part: ObsPart): string {
  if (part === "anamnese") return "Comment poser la question";
  if (part === "examen") return "Comment le réaliser";
  return "Repères";
}

/** "Label : text" lines, the label set in bold. */
function GuideLines({ lines }: { lines: readonly string[] }) {
  return (
    <>
      {lines.map((line, index) => {
        const cut = line.indexOf(" : ");
        const labelled = cut > 0 && cut <= 64 && !line.slice(0, cut).includes("«");
        return (
          <p key={index}>
            {labelled ? <strong className="font-semibold text-foreground">{line.slice(0, cut)}</strong> : null}
            {labelled ? line.slice(cut) : line}
          </p>
        );
      })}
    </>
  );
}

/** The guide under one field: closed by default, and only rendered once opened. */
export function FieldGuide({ text, label }: { text: string; label: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="mt-1.5 print:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex items-center gap-1 rounded-md text-[11px] font-semibold text-primary-600 transition-colors hover:text-primary-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 dark:text-primary-400"
      >
        <ChevronRight aria-hidden className={cn("h-3 w-3 shrink-0 transition-transform", open && "rotate-90")} />
        {label}
      </button>
      {open ? (
        <div
          id={panelId}
          className="mt-1.5 space-y-1 rounded-xl border border-black/5 bg-black/[0.03] px-3 py-2.5 text-[12px] leading-relaxed text-muted-foreground dark:border-white/10 dark:bg-white/[0.04]"
        >
          <GuideLines lines={text.split("\n")} />
        </div>
      ) : null}
    </div>
  );
}

function Block({ title, alert = false, children }: { title: string; alert?: boolean; children: ReactNode }) {
  return (
    <div>
      <h3
        className={cn(
          "mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em]",
          alert ? "text-rose-600 dark:text-rose-400" : "text-primary-600 dark:text-primary-400"
        )}
      >
        {alert ? <CircleAlert aria-hidden className="h-3.5 w-3.5 shrink-0" /> : null}
        {title}
      </h3>
      <div className="space-y-1 text-[12px] leading-relaxed text-muted-foreground">{children}</div>
    </div>
  );
}

function Questions({ items }: { items: readonly Guides.InterviewQuestion[] }) {
  return (
    <ol className="space-y-2">
      {items.map(([ask, aim, darija], index) => (
        <li key={index} className="rounded-xl border border-black/5 bg-white/50 px-3 py-2 dark:border-white/10 dark:bg-white/[0.03]">
          <p className="text-[12.5px] font-semibold leading-snug text-foreground">{ask}</p>
          <p className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">{`→ ${aim}`}</p>
          <p dir="rtl" lang="ar-DZ" className="mt-1 text-[13.5px] leading-relaxed text-primary-600 dark:text-primary-400">
            {darija}
          </p>
        </li>
      ))}
    </ol>
  );
}

function Bullets({ items, alert = false }: { items: readonly string[]; alert?: boolean }) {
  return (
    <ul className="space-y-1">
      {items.map((item, index) => (
        <li key={index} className="flex gap-2">
          <span aria-hidden className={cn("mt-[0.55em] h-1 w-1 shrink-0 rounded-full", alert ? "bg-rose-500" : "bg-primary-500")} />
          <span className={alert ? "text-foreground" : undefined}>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** The terrain's interview guide: what to ask, why, and how to say it in Darija. Closed by default. */
export function InterviewGuideCard({ guides, terrainId }: { guides: GuidesModule; terrainId: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const guide = guides.interviewGuide(terrainId);
  return (
    <div className="mb-5 rounded-2xl border border-primary-500/20 bg-primary-500/[0.04] print:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 sm:px-4 sm:py-3"
      >
        <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary-500/10 text-primary-600 dark:text-primary-400">
          <Sparkles className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-bold leading-tight text-foreground">{"Guide d'interrogatoire"}</span>
          <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">Quoi demander et comment le dire — en français et en darija</span>
        </span>
        <ChevronRight aria-hidden className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
      </button>
      {open ? (
        <div id={panelId} className="space-y-4 px-3 pb-4 sm:px-4">
          <Block title="Pour ouvrir l'entretien">
            <Questions items={guides.OPENING_QUESTIONS} />
          </Block>
          {guide ? (
            <>
              <Block title="Questions clés du service">
                <Questions items={guide.questions} />
              </Block>
              <Block title="Caractériser le signe principal (PQRST)">
                <GuideLines lines={guide.pqrst.split(" · ")} />
              </Block>
              <Block title="Signes associés à rechercher">
                <p>{guide.associated}</p>
              </Block>
              <Block title="Red flags — signes d'urgence" alert>
                <Bullets items={guide.redFlags.split(" · ")} alert />
              </Block>
              <Block title="Terrain et mode de vie">
                <p>{guide.terrain}</p>
              </Block>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
