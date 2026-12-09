"use client";

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type * as Guides from "@/lib/observation/guides";
import {
  CLINICAL_TESTS,
  EXAM_STEPS,
  TEST_GROUPS,
  serviceReference,
  splitList,
  testsForService,
  type ClinicalTest,
  type TestGroupId,
} from "@/lib/observation/reference";
import type { ObservationTemplate } from "@/lib/observation/template";
import { cn } from "@/lib/utils";
import { AnamnesisSteps, Block, Bullets, GuideLines, type ReferenceTab } from "./guides";
import { ChevronRight, CircleAlert, Search, X } from "./icons";

/**
 * Observation médicale — the clinical reference of a terrain, full screen:
 * the interview in its strict order, the physical examination in its strict
 * order (constants and general examination, inspection, palpation, percussion,
 * auscultation, then the specific manoeuvres), every test with its practical
 * sheet, and the terrain's diagnoses, work-up and first management.
 *
 * Its own chunk (with lib/observation/reference), fetched when the student
 * opens it: the form's first load is unchanged. Static teaching data — nothing
 * here reaches the model.
 */

type GuidesModule = typeof Guides;

const TABS: { id: ReferenceTab; label: string }[] = [
  { id: "anamnese", label: "Anamnèse" },
  { id: "examen", label: "Examen physique" },
  { id: "tests", label: "Tests & manœuvres" },
  { id: "diagnostics", label: "Diagnostics & bilan" },
];

const GROUP_LABEL = new Map(TEST_GROUPS.map((group) => [group.id, group.label]));

/** Lower case, without accents: "Épaule" and "epaule" match. */
function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

const TestSheet = memo(function TestSheet({ test, highlight }: { test: ClinicalTest; highlight: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <li className={cn("rounded-2xl border bg-card/70 dark:bg-white/[0.03]", highlight ? "border-primary-500/30" : "border-black/5 dark:border-white/10")}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 sm:px-4"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-bold leading-snug text-foreground">{test.name}</span>
          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
            {GROUP_LABEL.get(test.group)} · {test.indication}
          </span>
        </span>
        <ChevronRight aria-hidden className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
      </button>
      {open ? (
        <div className="space-y-3 px-3 pb-4 text-[12.5px] leading-relaxed text-muted-foreground sm:px-4">
          <p>
            <strong className="font-semibold text-foreground">Indication : </strong>
            {test.indication}
          </p>
          <p>
            <strong className="font-semibold text-foreground">Position : </strong>
            {test.position}
          </p>
          <p>
            <strong className="font-semibold text-foreground">Repères anatomiques : </strong>
            {test.landmarks}
          </p>
          <div>
            <p className="font-semibold text-foreground">Exécution pas à pas</p>
            <ol className="mt-1 space-y-1.5">
              {test.steps.map((step, index) => (
                <li key={index} className="flex gap-2">
                  <span
                    aria-hidden
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-primary-500/10 text-[10.5px] font-black tabular-nums text-primary-600 dark:text-primary-400"
                  >
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <p className="rounded-xl border border-rose-500/20 bg-rose-500/[0.05] px-3 py-2">
              <strong className="block text-[10.5px] font-bold uppercase tracking-[0.12em] text-rose-600 dark:text-rose-400">Positif</strong>
              {test.positive}
            </p>
            <p className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] px-3 py-2">
              <strong className="block text-[10.5px] font-bold uppercase tracking-[0.12em] text-emerald-700 dark:text-emerald-400">Négatif / normal</strong>
              {test.negative}
            </p>
          </div>
          {test.note ? <p className="rounded-xl bg-primary-500/[0.06] px-3 py-2 text-[11.5px]">{test.note}</p> : null}
        </div>
      ) : null}
    </li>
  );
});

function TestsTab({ terrainId }: { terrainId: string }) {
  const own = useMemo(() => testsForService(terrainId), [terrainId]);
  const ownIds = useMemo(() => new Set(own.map((test) => test.id)), [own]);
  const [scope, setScope] = useState<"service" | "all" | TestGroupId>(own.length ? "service" : "all");
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);

  const list = useMemo(() => {
    const needle = fold(deferred.trim());
    const base = scope === "service" ? own : scope === "all" ? CLINICAL_TESTS : CLINICAL_TESTS.filter((test) => test.group === scope);
    if (!needle) return base;
    // A search looks through every test, whatever the scope.
    return CLINICAL_TESTS.filter((test) => fold(`${test.name} ${test.indication} ${test.positive} ${GROUP_LABEL.get(test.group) ?? ""}`).includes(needle));
  }, [deferred, scope, own]);

  const chip = (id: typeof scope, label: string) => (
    <button
      key={id}
      type="button"
      aria-pressed={scope === id}
      onClick={() => setScope(id)}
      className={cn(
        "shrink-0 rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors",
        scope === id ? "border-primary-500 bg-primary-500 text-white" : "border-black/10 text-muted-foreground hover:text-foreground dark:border-white/15"
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 rounded-2xl border border-black/10 bg-background px-3 py-2 focus-within:ring-2 focus-within:ring-primary-500/40 dark:border-white/15">
        <Search aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="sr-only">Rechercher un test</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Rechercher : Lasègue, Murphy, ménisque, méningé…"
          className="min-w-0 flex-1 bg-transparent text-[16px] text-foreground outline-none placeholder:text-muted-foreground sm:text-sm"
        />
      </label>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {own.length ? chip("service", "Ce service") : null}
        {chip("all", `Tous (${CLINICAL_TESTS.length})`)}
        {TEST_GROUPS.map((group) => chip(group.id, group.label))}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {list.length} fiche{list.length > 1 ? "s" : ""} — touche une fiche pour l'ouvrir : indication, position, repères, exécution, interprétation.
      </p>
      <ul className="space-y-2">
        {list.map((test) => (
          <TestSheet key={test.id} test={test} highlight={ownIds.has(test.id)} />
        ))}
      </ul>
    </div>
  );
}

function ExamTab({ guides, template, onShowTests }: { guides: GuidesModule; template: ObservationTemplate; onShowTests: () => void }) {
  const sections = template.sections.filter((section) => section.part === "examen");
  const own = testsForService(template.terrain.id).slice(0, 8);
  return (
    <div className="space-y-6">
      <Block title="L'ordre strict de tout examen physique">
        <ol className="space-y-2">
          {EXAM_STEPS.map((step, index) => (
            <li key={step.title} className="rounded-xl border border-black/5 bg-white/50 px-3 py-2 dark:border-white/10 dark:bg-white/[0.03]">
              <p className="text-[12.5px] font-bold text-foreground">
                {index + 1}. {step.title}
              </p>
              <p className="mt-0.5">
                <strong className="font-semibold text-foreground">Comment : </strong>
                {step.how}
              </p>
              <p className="mt-0.5">
                <strong className="font-semibold text-emerald-700 dark:text-emerald-400">Normal : </strong>
                {step.normal}
              </p>
              <p className="mt-0.5">
                <strong className="font-semibold text-rose-600 dark:text-rose-400">Pathologique : </strong>
                {step.abnormal}
              </p>
            </li>
          ))}
        </ol>
      </Block>
      {sections.map((section) => (
        <Block key={section.id} title={section.title}>
          {section.subtitle ? <p className="text-[11.5px]">{section.subtitle}</p> : null}
          <ul className="space-y-2">
            {section.fields.map((field) => {
              const guide = guides.fieldGuide(template.terrain.id, field.id);
              if (!guide && !field.normal) return null;
              return (
                <li key={field.id} className="rounded-xl border border-black/5 bg-white/50 px-3 py-2 dark:border-white/10 dark:bg-white/[0.03]">
                  <p className="text-[12.5px] font-bold text-foreground">{field.label}</p>
                  {guide ? (
                    <div className="mt-0.5 space-y-0.5">
                      <GuideLines lines={guide.split("\n")} />
                    </div>
                  ) : null}
                  {field.normal ? (
                    <p className="mt-1">
                      <strong className="font-semibold text-emerald-700 dark:text-emerald-400">Examen normal : </strong>
                      {field.normal}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Block>
      ))}
      {own.length ? (
        <Block title="Tests clés de ce service">
          <Bullets items={own.map((test) => `${test.name} — ${test.indication}`)} />
          <button type="button" onClick={onShowTests} className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-primary-600 hover:text-primary-500 dark:text-primary-400">
            Voir les fiches pas à pas <ChevronRight aria-hidden className="h-3.5 w-3.5" />
          </button>
        </Block>
      ) : null}
    </div>
  );
}

function DiagnosticsTab({ terrainId }: { terrainId: string }) {
  const reference = serviceReference(terrainId);
  if (!reference) return <p className="text-sm text-muted-foreground">Pas encore de fiche pour ce service.</p>;
  return (
    <div className="space-y-5">
      <Block title="Diagnostics, du plus fréquent au plus rare">
        <ol className="list-decimal space-y-1 pl-5">
          {splitList(reference.frequent).map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </Block>
      <div className="rounded-2xl border border-rose-500/25 bg-rose-500/[0.05] px-3 py-3">
        <Block title="Urgences vitales à ne jamais rater" alert>
          <Bullets items={splitList(reference.vital)} alert />
        </Block>
      </div>
      <Block title="Regroupements syndromiques">
        <Bullets items={splitList(reference.syndromes)} />
      </Block>
      <Block title="Bilan de première intention">
        <Bullets items={splitList(reference.bilan1)} />
      </Block>
      <Block title="Bilan de deuxième intention">
        <Bullets items={splitList(reference.bilan2)} />
      </Block>
      <Block title="Conduite à tenir initiale">
        <Bullets items={splitList(reference.cat)} />
      </Block>
      <p className="flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground">
        <CircleAlert aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Repères de révision : les protocoles et posologies du service et de ton enseignant priment.
      </p>
    </div>
  );
}

export default function ClinicalReference({
  guides,
  template,
  initialTab,
  onClose,
}: {
  guides: GuidesModule;
  template: ObservationTemplate;
  initialTab: ReferenceTab;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ReferenceTab>(initialTab);
  const closeRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const html = document.documentElement;
    const overflow = html.style.overflow;
    html.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      html.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [onClose]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Référentiel clinique — ${template.terrain.name}`} className="fixed inset-0 z-[90] flex flex-col bg-background">
      <header className="border-b border-black/5 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur dark:border-white/10">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Référentiel clinique</p>
            <h2 className="truncate text-base font-bold leading-tight text-foreground">{template.terrain.name}</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Fermer le référentiel"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-black/10 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 dark:border-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav aria-label="Rubriques" className="mx-auto flex w-full max-w-3xl gap-1 overflow-x-auto px-3 pb-2 [scrollbar-width:none]">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={tab === item.id ? "page" : undefined}
              onClick={() => setTab(item.id)}
              className={cn(
                "shrink-0 rounded-xl px-3 py-1.5 text-[12.5px] font-semibold transition-colors",
                tab === item.id ? "bg-foreground text-background" : "text-muted-foreground hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/[0.06]"
              )}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>
      <div ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-3xl px-4 pb-[calc(env(safe-area-inset-bottom)+2rem)] pt-5 text-[12.5px] leading-relaxed text-muted-foreground">
          {tab === "anamnese" ? <AnamnesisSteps guides={guides} terrainId={template.terrain.id} /> : null}
          {tab === "examen" ? <ExamTab guides={guides} template={template} onShowTests={() => setTab("tests")} /> : null}
          {tab === "tests" ? <TestsTab terrainId={template.terrain.id} /> : null}
          {tab === "diagnostics" ? <DiagnosticsTab terrainId={template.terrain.id} /> : null}
        </div>
      </div>
    </div>,
    document.body
  );
}
