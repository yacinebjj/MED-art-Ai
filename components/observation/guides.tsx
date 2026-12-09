"use client";

import { Suspense, lazy, useCallback, useEffect, useId, useState, type ReactNode } from "react";
import type * as Guides from "@/lib/observation/guides";
import type { ObsPart, ObservationTemplate } from "@/lib/observation/template";
import { cn } from "@/lib/utils";
import { ChevronRight, CircleAlert, Sparkles } from "./icons";

/**
 * Observation médicale — the "how to" layer over the form: under each field it
 * covers, how to perform the gesture or phrase the question; at the head of the
 * history, the interview in its strict order (identity, reason, history, review
 * of systems and red flags, past history and way of life) in French and Algerian
 * Darija; and the clinical reference (every test and manoeuvre, the diagnoses,
 * the work-up), in a chunk of its own opened on demand.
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
export function GuideLines({ lines }: { lines: readonly string[] }) {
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

export function Block({ title, alert = false, children }: { title: string; alert?: boolean; children: ReactNode }) {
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

export function Bullets({ items, alert = false }: { items: readonly string[]; alert?: boolean }) {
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

/**
 * The interview in its strict order. The terrain's own guide slots in: its key
 * questions open step 4 (the review of the system concerned) with its associated
 * signs and red flags, its PQRST closes step 3, its terrain notes close step 5.
 */
export function AnamnesisSteps({ guides, terrainId }: { guides: GuidesModule; terrainId: string }) {
  const guide = guides.interviewGuide(terrainId);
  return (
    <ol className="space-y-5">
      {guides.ANAMNESIS_STEPS.map((step, index) => (
        <li key={step.title} className="space-y-2.5">
          <div className="flex items-start gap-2.5">
            <span
              aria-hidden
              className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary-500/10 text-[11px] font-black tabular-nums text-primary-600 dark:text-primary-400"
            >
              {index + 1}
            </span>
            <div className="min-w-0">
              <h3 className="text-[13px] font-bold leading-tight text-foreground">{step.title}</h3>
              <p className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">{step.aim}</p>
            </div>
          </div>
          {index === 3 && guide ? (
            <>
              <Block title="Questions clés de l'appareil">
                <Questions items={guide.questions} />
              </Block>
              <Block title="Signes généraux et autres appareils">
                <Questions items={step.questions} />
              </Block>
              <Block title="Signes associés à rechercher">
                <p>{guide.associated}</p>
              </Block>
              <Block title="Red flags — signes d'urgence" alert>
                <Bullets items={guide.redFlags.split(" · ")} alert />
              </Block>
            </>
          ) : (
            <Questions items={step.questions} />
          )}
          {index === 2 && guide ? (
            <Block title="Caractériser le signe principal (PQRST)">
              <GuideLines lines={guide.pqrst.split(" · ")} />
            </Block>
          ) : null}
          {index === 4 && guide ? (
            <Block title="Terrain et mode de vie à préciser dans ce service">
              <p>{guide.terrain}</p>
            </Block>
          ) : null}
          {step.tip ? <p className="rounded-xl bg-primary-500/[0.06] px-3 py-2 text-[11.5px] leading-relaxed text-muted-foreground">{step.tip}</p> : null}
        </li>
      ))}
    </ol>
  );
}

/** The terrain's interview guide: what to ask, in which order, and how to say it in Darija. Closed by default. */
export function InterviewGuideCard({ guides, template }: { guides: GuidesModule; template: ObservationTemplate }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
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
          <span className="block text-[13px] font-bold leading-tight text-foreground">{"Guide d'interrogatoire en 5 étapes"}</span>
          <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{"L'ordre exact, quoi demander et comment le dire — en français et en darija"}</span>
        </span>
        <ChevronRight aria-hidden className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
      </button>
      {open ? (
        <div id={panelId} className="space-y-4 px-3 pb-4 sm:px-4">
          <AnamnesisSteps guides={guides} terrainId={template.terrain.id} />
          <ReferenceLauncher guides={guides} template={template} tab="tests" compact />
        </div>
      ) : null}
    </div>
  );
}

// ── Clinical reference (its own chunk) ───────────────────────────────────

export type ReferenceTab = "anamnese" | "examen" | "tests" | "diagnostics";

const ClinicalReference = lazy(() => import("./ClinicalReference"));

function preloadReference(): void {
  void import("./ClinicalReference").catch(() => undefined);
}

const LAUNCHER_TEXT: Record<ReferenceTab, { title: string; subtitle: string }> = {
  anamnese: { title: "Référentiel clinique", subtitle: "Anamnèse, examen, tests et bilans du service" },
  examen: { title: "Examen physique et tests du service", subtitle: "Ordre strict, gestes pas à pas, normal et pathologique" },
  tests: { title: "Tous les tests et manœuvres cliniques", subtitle: "Indication, position, repères, exécution, interprétation" },
  diagnostics: { title: "Diagnostics, bilans et conduite à tenir", subtitle: "Du plus fréquent à l'urgence vitale, 1re et 2e intention" },
};

/** Opens the clinical reference on one of its tabs. The panel's chunk is fetched on hover or focus, before the click. */
export function ReferenceLauncher({
  guides,
  template,
  tab,
  compact = false,
}: {
  guides: GuidesModule;
  template: ObservationTemplate;
  tab: ReferenceTab;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const text = LAUNCHER_TEXT[tab];
  return (
    <>
      <button
        type="button"
        onPointerEnter={preloadReference}
        onFocus={preloadReference}
        onClick={() => setOpen(true)}
        className={cn(
          "flex w-full items-center gap-3 rounded-2xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 print:hidden",
          compact
            ? "border-primary-500/25 bg-white/60 px-3 py-2 hover:bg-white dark:bg-white/[0.04] dark:hover:bg-white/[0.07]"
            : "mb-5 border-emerald-500/25 bg-emerald-500/[0.05] px-3 py-2.5 hover:bg-emerald-500/[0.09] sm:px-4 sm:py-3"
        )}
      >
        <span
          aria-hidden
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl",
            compact ? "bg-primary-500/10 text-primary-600 dark:text-primary-400" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
          )}
        >
          <Sparkles className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-bold leading-tight text-foreground">{text.title}</span>
          <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{text.subtitle}</span>
        </span>
        <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>
      {open ? (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[90] flex items-center justify-center bg-background/70 backdrop-blur-sm" role="status" aria-live="polite">
              <span className="rounded-full bg-background px-4 py-2 text-sm font-semibold text-foreground shadow-lg">Chargement du référentiel…</span>
            </div>
          }
        >
          <ClinicalReference guides={guides} template={template} initialTab={tab} onClose={close} />
        </Suspense>
      ) : null}
    </>
  );
}
