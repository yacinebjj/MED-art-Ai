"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Ref, type RefObject } from "react";
import { ArrowLeft, Check, ChevronRight, CircleAlert, FileText, Lock, PenLine, RotateCcw, ShieldCheck, Sparkles, Square, UserPlus, Wand2 } from "./icons";
import { AccessHint, GenerateBadge, useObservationAccess, type ObservationAccess } from "./access";
import { usePaywall } from "@/components/billing/PaywallProvider";
import {
  PART_LABELS,
  initialValues,
  isFieldShown,
  isFilled,
  patientSex,
  templateFor,
  type ObsField,
  type ObsSection,
  type ObsValue,
  type ObsValues,
  type ObservationTemplate,
} from "@/lib/observation/template";
import { cn } from "@/lib/utils";
import type { ObsView } from "./ObservationApp";
import { fileStemFor } from "./export";
import { FAMILY_STYLE } from "./families";
import { FieldControl, fieldDomId } from "./fields";
import { InterviewGuideCard, ReferenceLauncher, guideLabel, useObservationGuides } from "./guides";
import { clearRun, getRun, runKey, startRun, stopRun, subscribeRun, type RunSnapshot } from "./generation";
import { ObservationDocument } from "./ObservationDocument";
import { clearDraft, readDraft, writeDraft } from "./storage";
import { ObsStoreContext, afterPaint, createObsStore, useObsSelect, useObsStore, type ObsState, type ObsStore } from "./store";

/**
 * Observation médicale — the workspace of one terrain: the guided notes
 * (one card per part of the observation, in the CHU order), then the
 * written observation. Loaded on demand (ObservationApp), never by the
 * dashboard.
 *
 * Performance: a keystroke renders its own field only (store.ts); the
 * counters catch up a frame later, read a tally figured once per change
 * (tallyOf), and each lives in a small component of its own, so filling a
 * field never re-renders a whole card; the notes are saved to this device a
 * moment after the last keystroke, off the input path.
 */

type Style = (typeof FAMILY_STYLE)[keyof typeof FAMILY_STYLE];
type Navigate = (next: ObsView, mode?: "push" | "replace") => void;

/** The server writes nothing below this many notes (app/api/observation/generate). */
const MIN_CLINICAL_FIELDS = 3;
const SAVE_DELAY_MS = 600;

// ── Small helpers ────────────────────────────────────────────────────────

const SHORT_TITLES: Record<string, string> = {
  "Cadre de l'observation": "Cadre",
  "Antécédents personnels": "ATCD personnels",
  "Antécédents familiaux": "ATCD familiaux",
  "Antécédents de l'enfant": "Antécédents",
  "Antécédents gynéco-obstétricaux": "ATCD gynéco-obst.",
  "Histoire de la maladie": "Histoire",
  "Examen général": "Examen général",
  "Examens complémentaires disponibles": "Paraclinique",
  "Votre synthèse (facultatif)": "Synthèse",
  "Organes hématopoïétiques et syndrome hémorragique": "Hématologie",
  "Anamnèse maternelle et obstétricale": "Anamnèse maternelle",
  "Évaluation initiale (ABCDE)": "ABCDE",
  "Évaluation des voies aériennes": "Voies aériennes",
  "Site tumoral et signes d'extension": "Site tumoral",
  "Contexte opératoire (si concerné)": "Contexte opératoire",
  "Examen cutanéo-muqueux et des phanères": "Cutanéo-muqueux",
};

function shortTitle(title: string): string {
  if (SHORT_TITLES[title]) return SHORT_TITLES[title];
  if (title.startsWith("Identité")) return "Identité";
  if (title.startsWith("Motif")) return "Motif";
  const stripped = title.replace(/\s*\(.*\)$/, "").replace(/^Examen (des |du |de la |de l'|d')?/, "");
  return stripped ? stripped.charAt(0).toUpperCase() + stripped.slice(1) : title;
}

function sectionDomId(id: string): string {
  return `obs-section-${id}`;
}

function asText(value: ObsValue | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

type Sex = "F" | "M" | null;

/** What the counters show, figured once per change of the notes and read by all of them. */
interface Tally {
  template: ObservationTemplate;
  sex: Sex;
  /** Per section, among the fields shown for this patient: */
  shown: Record<string, number>;
  filled: Record<string, number>;
  /** Empty fields that have a normal description ("Examen normal"). */
  normalEmpty: Record<string, number>;
  /** Filled fields outside the "cadre" (identity…): what the server counts. */
  clinical: number;
  /** Empty key fields. */
  missingKeys: number;
}

const tallies = new WeakMap<ObsValues, Tally>();

function tallyOf(template: ObservationTemplate, values: ObsValues): Tally {
  const cached = tallies.get(values);
  if (cached && cached.template === template) return cached;
  const sex = patientSex(template, values);
  const tally: Tally = { template, sex, shown: {}, filled: {}, normalEmpty: {}, clinical: 0, missingKeys: 0 };
  for (const section of template.sections) {
    let shown = 0;
    let filled = 0;
    let normalEmpty = 0;
    for (const field of section.fields) {
      if (!isFieldShown(field, sex)) continue;
      shown += 1;
      if (isFilled(values[field.id])) filled += 1;
      else {
        if (field.normal) normalEmpty += 1;
        if (field.key) tally.missingKeys += 1;
      }
    }
    tally.shown[section.id] = shown;
    tally.filled[section.id] = filled;
    tally.normalEmpty[section.id] = normalEmpty;
    if (section.part !== "cadre") tally.clinical += filled;
  }
  tallies.set(values, tally);
  return tally;
}

/** One figure of the tally; `pick` must be stable (module level or useCallback). */
function useTally<T>(template: ObservationTemplate, pick: (tally: Tally) => T): T {
  const select = useCallback((state: ObsState) => pick(tallyOf(template, state.values)), [template, pick]);
  return useObsSelect(select);
}

const pickSex = (tally: Tally) => tally.sex;
const pickClinical = (tally: Tally) => tally.clinical;
const pickMissingKeys = (tally: Tally) => tally.missingKeys;

function useSectionTally(template: ObservationTemplate, sectionId: string, figure: "shown" | "filled" | "normalEmpty"): number {
  const pick = useCallback((tally: Tally) => tally[figure][sectionId] ?? 0, [figure, sectionId]);
  return useTally(template, pick);
}

interface MissingField {
  id: string;
  label: string;
  section: string;
}

function missingKeyFields(template: ObservationTemplate, values: ObsValues, sex: Sex): MissingField[] {
  const missing: MissingField[] = [];
  for (const section of template.sections) {
    for (const field of section.fields) {
      if (field.key && isFieldShown(field, sex) && !isFilled(values[field.id])) missing.push({ id: field.id, label: field.label, section: shortTitle(section.title) });
    }
  }
  return missing;
}

/** Only what is filled and shown for this patient leaves the device. */
function payloadOf(template: ObservationTemplate, values: ObsValues): ObsValues {
  const sex = patientSex(template, values);
  const payload: ObsValues = {};
  for (const section of template.sections) {
    for (const field of section.fields) {
      const value = values[field.id];
      if (isFieldShown(field, sex) && isFilled(value)) payload[field.id] = value;
    }
  }
  return payload;
}

/** "B. A., 58 ans — Douleur thoracique constrictive…", its name in "Mes observations". */
function titleFor(template: ObservationTemplate, values: ObsValues): string {
  let ageField: ObsField | undefined;
  for (const section of template.sections) ageField = ageField ?? section.fields.find((field) => field.id === "age");
  const age = asText(values.age);
  const who = [asText(values.initiales), age ? `${age}${ageField?.unit ? ` ${ageField.unit}` : ""}` : ""].filter(Boolean).join(", ");
  const motif = asText(values.motif).replace(/\s+/g, " ");
  const what = motif.length > 64 ? `${motif.slice(0, 63).trimEnd()}…` : motif;
  return [who, what].filter(Boolean).join(" — ") || template.docTitle;
}

function scrollShellTop(): void {
  const main = document.getElementById("main-content");
  if (main) main.scrollTop = 0;
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** A tiny observable value, for what only one small component displays (the save badge); its reader hears of a change once the keystroke is on screen. */
function createSignal<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  let scheduled = false;
  const wake = () => {
    scheduled = false;
    listeners.forEach((listener) => listener());
  };
  return {
    get: () => value,
    set: (next: T) => {
      if (next === value) return;
      value = next;
      if (!scheduled && listeners.size) {
        scheduled = true;
        afterPaint(wake);
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

type SaveState = "idle" | "pending" | "saved" | "error";
type SaveSignal = ReturnType<typeof createSignal<SaveState>>;

// ── Draft autosave ───────────────────────────────────────────────────────

/** Saves the notes to this device shortly after the last change, and right away when the page is hidden. Returns a reset that skips saving the blank form. */
function useAutosave(store: ObsStore, userId: string, terrainId: string, signal: SaveSignal): () => void {
  const suppress = useRef(false);
  useEffect(() => {
    // One timer per burst of typing, not one per keystroke: it re-arms itself until the notes have been still for SAVE_DELAY_MS.
    let timer: number | undefined;
    let dirty = false;
    let lastChange = 0;
    const stop = () => {
      window.clearTimeout(timer);
      timer = undefined;
    };
    const flush = () => {
      stop();
      if (!dirty) return;
      dirty = false;
      signal.set(writeDraft(userId, terrainId, store.getState().values) ? "saved" : "error");
    };
    const tick = () => {
      const wait = lastChange + SAVE_DELAY_MS - performance.now();
      if (wait > 0) timer = window.setTimeout(tick, wait);
      else flush();
    };
    const unsubscribe = store.subscribe((state, previous) => {
      if (state.values === previous.values) return;
      if (suppress.current) {
        suppress.current = false;
        dirty = false;
        stop();
        signal.set("idle");
        return;
      }
      dirty = true;
      lastChange = performance.now();
      signal.set("pending");
      if (timer === undefined) timer = window.setTimeout(tick, SAVE_DELAY_MS);
    });
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      unsubscribe();
      flush();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, [store, userId, terrainId, signal]);

  return useCallback(() => {
    suppress.current = true;
  }, []);
}

// ── Scroll spy ───────────────────────────────────────────────────────────

/** The section under the sticky header, and a jump that keeps the highlight where the student tapped. */
function useScrollSpy(ids: string[], enabled: boolean, header: RefObject<HTMLElement>): [string | null, (id: string) => void] {
  const [active, setActive] = useState<string | null>(ids[0] ?? null);
  const lockUntil = useRef(0);
  const [resized, setResized] = useState(0);
  const idsKey = ids.join("|");

  useEffect(() => {
    let timer: number | undefined;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setResized((count) => count + 1), 200);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === "undefined") return;
    const root = document.getElementById("main-content");
    const elements = idsKey
      .split("|")
      .map((id) => document.getElementById(sectionDomId(id)))
      .filter((element): element is HTMLElement => element !== null);
    if (!elements.length) return;
    const rootTop = root ? root.getBoundingClientRect().top : 0;
    const headerBottom = header.current ? header.current.getBoundingClientRect().bottom : 140;
    const top = Math.max(0, Math.round(headerBottom - rootTop + 8));
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        if (Date.now() < lockUntil.current) return;
        const first = elements.find((element) => visible.has(element.id));
        if (first) setActive(first.id.slice(sectionDomId("").length));
      },
      { root, rootMargin: `-${top}px 0px -55% 0px` }
    );
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [idsKey, enabled, header, resized]);

  const jump = useCallback((id: string) => {
    const element = document.getElementById(sectionDomId(id));
    if (!element) return;
    lockUntil.current = Date.now() + 900;
    setActive(id);
    element.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  }, []);

  return [active, jump];
}

// ── Header ───────────────────────────────────────────────────────────────

function HeaderShell({
  headerRef,
  terrainSymbol,
  style,
  title,
  subtitle,
  onBack,
  backLabel,
  action,
  children,
}: {
  headerRef?: Ref<HTMLDivElement>;
  terrainSymbol: string;
  style: Style;
  title: string;
  subtitle: ReactNode;
  onBack: () => void;
  backLabel: string;
  action: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      ref={headerRef}
      className="sticky top-[var(--topbar-clearance)] z-30 -mx-3 border-b border-black/5 bg-background/85 px-3 backdrop-blur-xl dark:border-white/5 sm:mx-0 sm:rounded-2xl sm:border"
    >
      <div className="flex h-16 items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={backLabel}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black/5 text-foreground transition-[background-color,transform] active:scale-95 dark:bg-white/10 [@media(hover:hover)]:hover:bg-black/10 dark:[@media(hover:hover)]:hover:bg-white/15"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <span aria-hidden className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-sm font-black text-white shadow-sm", style.gradient)}>
          {terrainSymbol}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-foreground">{title}</p>
          <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

const PRIMARY_ACTION =
  "inline-flex h-10 min-w-[6rem] shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-bold transition-[transform,background-color,box-shadow] duration-150 active:scale-[0.96] sm:min-w-[10rem] sm:px-4";

function FilledCount({ template }: { template: ObservationTemplate }) {
  const filled = useTally(template, pickClinical);
  return (
    <span className="tabular-nums">
      {filled === 0 ? "Aucune note" : filled === 1 ? "1 élément noté" : `${filled} éléments notés`}
    </span>
  );
}

function SaveBadge({ signal }: { signal: SaveSignal }) {
  const state = useSyncExternalStore(signal.subscribe, signal.get, signal.get);
  if (state === "error") return <span className="font-semibold text-rose-600 dark:text-rose-400">· Mémoire de l&apos;appareil pleine</span>;
  if (state === "pending") return <span>· Enregistrement…</span>;
  if (state === "saved") return <span className="text-emerald-700 dark:text-emerald-400">· Brouillon enregistré</span>;
  return <span>· Brouillon sur cet appareil</span>;
}

// ── Section navigation ───────────────────────────────────────────────────

const SectionChip = memo(function SectionChip({
  section,
  template,
  active,
  onJump,
}: {
  section: ObsSection;
  template: ObservationTemplate;
  active: boolean;
  onJump: (id: string) => void;
}) {
  const filled = useSectionTally(template, section.id, "filled");
  return (
    <button
      type="button"
      data-section={section.id}
      onClick={() => onJump(section.id)}
      aria-current={active ? "true" : undefined}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors duration-150",
        active ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "bg-black/[0.05] text-foreground dark:bg-white/10"
      )}
    >
      {shortTitle(section.title)}
      {filled > 0 ? (
        <span className={cn("min-w-[1.1rem] rounded-full px-1 text-center text-[10px] tabular-nums", active ? "bg-white/20" : "bg-primary-500/15 text-primary-700 dark:text-primary-300")}>
          {filled}
        </span>
      ) : null}
    </button>
  );
});

function ChipNav({ template, active, onJump }: { template: ObservationTemplate; active: string | null; onJump: (id: string) => void }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = row.current;
    const chip = container?.querySelector<HTMLElement>(`[data-section="${active ?? ""}"]`);
    if (!container || !chip) return;
    const left = Math.max(0, chip.offsetLeft - (container.clientWidth - chip.offsetWidth) / 2);
    if (typeof container.scrollTo === "function") container.scrollTo({ left, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    else container.scrollLeft = left;
  }, [active]);
  return (
    <nav aria-label="Parties de l'observation" className="lg:hidden">
      <div ref={row} className="relative -mx-3 flex h-11 items-center gap-1.5 overflow-x-auto overscroll-x-contain px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {template.sections.map((section) => (
          <SectionChip key={section.id} section={section} template={template} active={active === section.id} onJump={onJump} />
        ))}
      </div>
    </nav>
  );
}

const RailItem = memo(function RailItem({
  section,
  template,
  active,
  onJump,
}: {
  section: ObsSection;
  template: ObservationTemplate;
  active: boolean;
  onJump: (id: string) => void;
}) {
  const filled = useSectionTally(template, section.id, "filled");
  const total = useSectionTally(template, section.id, "shown");
  return (
    <li>
      <button
        type="button"
        onClick={() => onJump(section.id)}
        aria-current={active ? "true" : undefined}
        className={cn(
          "group flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[13px] transition-colors duration-150",
          active ? "bg-primary-500/10 font-semibold text-primary-800 dark:text-primary-200" : "text-muted-foreground hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/5"
        )}
      >
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", filled === 0 ? "bg-black/15 dark:bg-white/20" : filled >= total ? "bg-emerald-500" : "bg-primary-500")} />
        <span className="min-w-0 flex-1 truncate">{shortTitle(section.title)}</span>
        <span className="text-[11px] tabular-nums opacity-70">
          {filled}/{total}
        </span>
      </button>
    </li>
  );
});

function Rail({
  template,
  active,
  onJump,
  onGenerate,
  access,
}: {
  template: ObservationTemplate;
  active: string | null;
  onJump: (id: string) => void;
  onGenerate: () => void;
  access: ObservationAccess;
}) {
  const parts: { part: ObsSection["part"]; sections: ObsSection[] }[] = [];
  for (const section of template.sections) {
    const last = parts[parts.length - 1];
    if (last && last.part === section.part) last.sections.push(section);
    else parts.push({ part: section.part, sections: [section] });
  }
  return (
    <aside className="sticky top-[calc(var(--topbar-clearance)+5.5rem)] hidden max-h-[calc(100vh-var(--topbar-clearance)-7rem)] overflow-y-auto overscroll-contain rounded-3xl supports-[height:100dvh]:max-h-[calc(100dvh-var(--topbar-clearance)-7rem)] lg:block">
      <nav aria-label="Parties de l'observation" className="glass-card rounded-3xl p-3 shadow-glass dark:shadow-glass-dark">
        {parts.map((group) => (
          <div key={`${group.part}-${group.sections[0].id}`} className="mb-2 last:mb-0">
            <p className="px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{PART_LABELS[group.part]}</p>
            <ul className="space-y-0.5">
              {group.sections.map((section) => (
                <RailItem key={section.id} section={section} template={template} active={active === section.id} onJump={onJump} />
              ))}
            </ul>
          </div>
        ))}
        <button
          type="button"
          onClick={onGenerate}
          className="relative mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-sky-600 to-blue-700 text-sm font-bold text-white shadow-lg shadow-sky-700/25 transition-transform active:scale-[0.97]"
        >
          {access === "locked" ? <Lock className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
          Générer
          <AccessHint access={access} />
          <GenerateBadge access={access} />
        </button>
      </nav>
    </aside>
  );
}

// ── Section card ─────────────────────────────────────────────────────────

/** "Examen normal": fills the empty fields of a system with their normal description; undoable for a few seconds. */
function AllNormal({ section, template, sex }: { section: ObsSection; template: ObservationTemplate; sex: Sex }) {
  const store = useObsStore();
  const fillable = useMemo(() => section.fields.filter((field) => field.normal && isFieldShown(field, sex)), [section, sex]);
  const empty = useSectionTally(template, section.id, "normalEmpty");
  const [undo, setUndo] = useState<string[] | null>(null);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 8000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  if (fillable.length < 2) return null;

  const fill = () => {
    const values = store.getState().values;
    const patch: ObsValues = {};
    const ids: string[] = [];
    for (const field of fillable) {
      if (!isFilled(values[field.id]) && field.normal) {
        patch[field.id] = field.normal;
        ids.push(field.id);
      }
    }
    if (!ids.length) return;
    store.getState().patch(patch);
    setUndo(ids);
  };

  const revert = () => {
    const values = store.getState().values;
    const patch: ObsValues = {};
    for (const id of undo ?? []) {
      const field = fillable.find((item) => item.id === id);
      if (field && values[id] === field.normal) patch[id] = "";
    }
    store.getState().patch(patch);
    setUndo(null);
  };

  return (
    <div className="mb-4 flex min-h-[2.5rem] flex-wrap items-center gap-2">
      {undo ? (
        <>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <Check aria-hidden className="h-4 w-4" />
            {undo.length === 1 ? "1 description normale insérée" : `${undo.length} descriptions normales insérées`} — modifie ce qui est anormal
          </span>
          <button type="button" onClick={revert} className="h-9 rounded-xl px-3 text-xs font-bold text-foreground underline-offset-2 hover:underline">
            Annuler
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={fill}
          disabled={empty === 0}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.07] px-3.5 text-[13px] font-bold text-emerald-800 transition-[background-color,transform,opacity] duration-150 active:scale-[0.97] disabled:opacity-45 dark:text-emerald-300 [@media(hover:hover)]:hover:bg-emerald-500/[0.12]"
        >
          <Wand2 aria-hidden className="h-4 w-4" />
          {empty === 0 ? "Tout est renseigné" : empty === fillable.length ? "Examen normal" : `Compléter en normal (${empty})`}
        </button>
      )}
    </div>
  );
}

/** "3/12": a component of its own, so a field turning filled re-renders this badge and not the card. */
function SectionCount({ template, sectionId, style }: { template: ObservationTemplate; sectionId: string; style: Style }) {
  const filled = useSectionTally(template, sectionId, "filled");
  const total = useSectionTally(template, sectionId, "shown");
  return (
    <span
      className={cn(
        "mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
        filled === 0 ? "bg-black/[0.05] text-muted-foreground dark:bg-white/10" : filled >= total ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : style.soft
      )}
    >
      {filled}/{total}
    </span>
  );
}

const SectionCard = memo(function SectionCard({ section, template, index, style }: { section: ObsSection; template: ObservationTemplate; index: number; style: Style }) {
  // The card itself re-renders only when the patient's sex changes (sex-specific fields).
  const sex = useTally(template, pickSex);
  const titleId = `${sectionDomId(section.id)}-title`;
  // The "how to" guides arrive once the form has painted; the interview guide heads the history.
  const guides = useObservationGuides();
  const opensHistory = template.sections.find((item) => item.part === "anamnese")?.id === section.id;
  // The clinical reference opens the examination (exam order and tests) and the work-up (diagnoses, bilans, management).
  const opensExam = template.sections.find((item) => item.part === "examen")?.id === section.id;
  const opensWorkup = (template.sections.find((item) => item.part === "paraclinique") ?? template.sections.find((item) => item.part === "synthese"))?.id === section.id;
  // contain: what is typed in a card is laid out and painted within that card, not across the whole form
  // (halves the rendering of a keystroke on a slow phone). Nothing in a card overflows it or is fixed-positioned.
  return (
    <section
      id={sectionDomId(section.id)}
      aria-labelledby={titleId}
      className="glass-card scroll-mt-[7.5rem] rounded-3xl p-4 shadow-glass [contain:layout_paint_style] dark:shadow-glass-dark sm:p-6 lg:scroll-mt-[5.25rem]"
    >
      <header className="mb-4 flex items-start gap-3">
        <span aria-hidden className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-xs font-black tabular-nums text-white shadow-sm", style.gradient)}>
          {String(index + 1).padStart(2, "0")}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
            {PART_LABELS[section.part]}
            {section.optional ? " · facultatif" : ""}
          </p>
          <h2 id={titleId} className="text-base font-bold leading-tight text-foreground sm:text-lg">
            {section.title}
          </h2>
          {section.subtitle ? <p className="mt-0.5 text-xs text-muted-foreground">{section.subtitle}</p> : null}
        </div>
        <SectionCount template={template} sectionId={section.id} style={style} />
      </header>
      {section.part === "examen" ? <AllNormal section={section} template={template} sex={sex} /> : null}
      {opensHistory && guides ? <InterviewGuideCard guides={guides} template={template} /> : null}
      {opensExam && guides ? <ReferenceLauncher guides={guides} template={template} tab="examen" /> : null}
      {opensWorkup && guides ? <ReferenceLauncher guides={guides} template={template} tab="diagnostics" /> : null}
      <div className={section.grid ? "grid grid-cols-1 gap-x-4 gap-y-4 min-[480px]:grid-cols-2 lg:grid-cols-3" : "space-y-5"}>
        {section.fields.map((field) =>
          isFieldShown(field, sex) ? (
            <FieldControl key={field.id} field={field} guide={guides?.fieldGuide(template.terrain.id, field.id)} guideLabel={guideLabel(section.part)} />
          ) : null
        )}
      </div>
    </section>
  );
});

// ── Generation sheet ─────────────────────────────────────────────────────

function GenerateSheet({
  missing,
  tooThin,
  onClose,
  onFocusField,
  onGenerate,
}: {
  missing: MissingField[];
  tooThin: boolean;
  onClose: () => void;
  onFocusField: (id: string) => void;
  onGenerate: () => void;
}) {
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    primary.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="obs-generate-title">
      <button type="button" aria-label="Fermer" className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative flex max-h-[85vh] w-full max-w-lg supports-[height:100dvh]:max-h-[85dvh] flex-col rounded-t-3xl bg-background shadow-2xl sm:rounded-3xl">
        <div className="flex items-start gap-3 p-5 pb-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
            <CircleAlert className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 id="obs-generate-title" className="text-base font-bold text-foreground">
              {tooThin ? "Encore quelques notes" : missing.length === 1 ? "Un élément clé manque" : `${missing.length} éléments clés manquent`}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {tooThin
                ? "Pour rédiger une observation, note au moins le motif, l'histoire de la maladie et quelques éléments d'examen."
                : "Ils apparaîtront « [À compléter] » dans l'observation, surlignés : tu pourras les compléter avant de la rendre."}
            </p>
          </div>
        </div>
        {missing.length ? (
          <ul className="mx-5 overflow-y-auto overscroll-contain rounded-2xl border border-black/5 p-1.5 dark:border-white/10">
            {missing.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onFocusField(item.id)}
                  className="flex min-h-[2.75rem] w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-black/[0.04] dark:hover:bg-white/5"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-foreground">{item.label}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">{item.section}</span>
                  </span>
                  <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-col-reverse gap-2 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
          {tooThin ? (
            <button
              ref={primary}
              type="button"
              onClick={() => (missing[0] ? onFocusField(missing[0].id) : onClose())}
              className="h-11 rounded-xl bg-slate-900 px-5 text-sm font-bold text-white dark:bg-white dark:text-slate-900"
            >
              Compléter mes notes
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => (missing[0] ? onFocusField(missing[0].id) : onClose())}
                className="h-11 rounded-xl bg-black/5 px-5 text-sm font-bold text-foreground dark:bg-white/10"
              >
                Compléter d&apos;abord
              </button>
              <button
                ref={primary}
                type="button"
                onClick={onGenerate}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 px-5 text-sm font-bold text-white shadow-lg shadow-sky-700/25"
              >
                <Sparkles className="h-4 w-4" />
                Générer quand même
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Notes view: the bottom card ──────────────────────────────────────────

/** The two live figures of the last card, apart from it (the card itself never re-renders while typing). */
function GenerateStats({ template }: { template: ObservationTemplate }) {
  const filled = useTally(template, pickClinical);
  const missing = useTally(template, pickMissingKeys);
  return (
    <div className="mt-4 flex flex-wrap gap-2 text-[12px] font-semibold">
      <span className="rounded-full bg-white/10 px-3 py-1.5 tabular-nums ring-1 ring-white/10">{filled <= 1 ? `${filled} élément noté` : `${filled} éléments notés`}</span>
      <span className={cn("rounded-full px-3 py-1.5 tabular-nums ring-1", missing ? "bg-amber-400/15 text-amber-200 ring-amber-300/20" : "bg-emerald-400/15 text-emerald-200 ring-emerald-300/20")}>
        {missing === 0 ? "Éléments clés complets" : missing === 1 ? "1 élément clé manquant" : `${missing} éléments clés manquants`}
      </span>
    </div>
  );
}

function GenerateCard({ template, onGenerate, onReset, access }: { template: ObservationTemplate; onGenerate: () => void; onReset: () => void; access: ObservationAccess }) {
  const [confirmReset, setConfirmReset] = useState(false);
  useEffect(() => {
    if (!confirmReset) return;
    const timer = window.setTimeout(() => setConfirmReset(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmReset]);

  return (
    <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950 p-5 text-white shadow-xl shadow-sky-950/20 sm:p-7">
      <span aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_90%_0%,rgba(56,189,248,0.28),transparent_55%)]" />
      <div className="relative">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-sky-300/90">Dernière étape</p>
        <h2 className="mt-1.5 text-xl font-extrabold tracking-tight sm:text-2xl">Rédiger l&apos;observation</h2>
        <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-white/75">
          MedArt met tes notes en forme selon le plan du CHU, sans rien inventer : ce que tu n&apos;as pas noté reste « à compléter ». Une IA lit tes notes : jamais le nom du patient.
        </p>
        <GenerateStats template={template} />
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={onGenerate}
            className="relative inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-white px-6 text-[15px] font-extrabold text-slate-900 shadow-lg transition-transform active:scale-[0.97]"
          >
            {access === "locked" ? <Lock className="h-5 w-5 text-amber-500" /> : <Sparkles className="h-5 w-5 text-sky-600" />}
            Générer l&apos;observation
            <AccessHint access={access} />
            <GenerateBadge access={access} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (confirmReset) {
                setConfirmReset(false);
                onReset();
              } else setConfirmReset(true);
            }}
            className={cn(
              "inline-flex h-12 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-semibold transition-colors",
              confirmReset ? "bg-rose-500/20 text-rose-100 ring-1 ring-rose-300/30" : "text-white/70 hover:bg-white/10 hover:text-white"
            )}
          >
            <UserPlus className="h-4 w-4" />
            {confirmReset ? "Effacer toutes les notes ?" : "Nouveau patient"}
          </button>
        </div>
        {access === "trial" ? (
          <p className="mt-3 text-xs leading-relaxed text-emerald-200/90">
            1 essai gratuit disponible : ta première observation est offerte. Ensuite, l&apos;Observation médicale illimitée est réservée aux abonnés Pro.
          </p>
        ) : access === "locked" ? (
          <p className="mt-3 text-xs leading-relaxed text-amber-200/90">
            Ton essai gratuit est utilisé : l&apos;Observation médicale illimitée est réservée aux abonnés Pro. Ton observation reste dans « Mes observations ».
          </p>
        ) : null}
      </div>
    </section>
  );
}

// ── Result view ──────────────────────────────────────────────────────────

function ResultBody({
  template,
  run,
  onNotes,
  onRegenerate,
  onNewPatient,
  access,
}: {
  template: ObservationTemplate;
  run: RunSnapshot;
  onNotes: () => void;
  onRegenerate: () => void;
  onNewPatient: () => void;
  access: ObservationAccess;
}) {
  const RegenerateIcon = access === "locked" ? Lock : RotateCcw;
  const meta = useMemo(
    () => ({ title: `${template.docTitle} — ${template.terrain.name}`, fileStem: fileStemFor(template.terrain.name) }),
    [template]
  );
  const failedEmpty = run.state === "error" && !run.text.trim();

  return (
    <div className="mt-4">
      {failedEmpty ? (
        <div className="mx-auto max-w-[54rem] rounded-3xl border border-rose-200 bg-rose-50 p-6 text-center dark:border-rose-900/40 dark:bg-rose-950/20">
          <CircleAlert aria-hidden className="mx-auto h-8 w-8 text-rose-500" />
          <p className="mt-3 text-base font-bold text-rose-800 dark:text-rose-200">La rédaction n&apos;a pas abouti</p>
          <p className="mt-1 text-sm text-rose-700 dark:text-rose-300">{run.error}</p>
          <button type="button" onClick={onRegenerate} className="relative mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-rose-600 px-5 text-sm font-bold text-white">
            <RegenerateIcon className="h-4 w-4" />
            Réessayer
            <AccessHint access={access} />
            <GenerateBadge access={access} />
          </button>
          <p className="mt-3 text-xs text-rose-700/80 dark:text-rose-300/80">Tes notes sont conservées sur cet appareil.</p>
        </div>
      ) : (
        <ObservationDocument markdown={run.text} status={run.state} meta={meta} />
      )}

      {run.state !== "streaming" ? (
        <div className="mx-auto mt-4 max-w-[54rem] space-y-3">
          {run.state === "error" && !failedEmpty ? (
            <p className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-300">{run.error}</p>
          ) : null}
          {run.state === "done" ? (
            <p className="flex items-start gap-2 rounded-2xl border border-dashed border-black/10 p-4 text-xs leading-relaxed text-muted-foreground dark:border-white/10">
              <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary-500" />
              <span>
                Rédigée à partir de tes seules notes. Relis-la, complète ce qui est surligné et fais-la valider par ton encadrant : c&apos;est toi qui as examiné le patient.
                {run.savedId ? " Enregistrée dans « Mes observations », sur cet appareil." : ""}
              </span>
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button type="button" onClick={onNotes} className="glass-card inline-flex h-12 items-center justify-center gap-2 rounded-2xl text-sm font-bold text-foreground shadow-glass active:scale-[0.98] dark:shadow-glass-dark">
              <PenLine className="h-4 w-4" />
              Modifier les notes
            </button>
            <button type="button" onClick={onRegenerate} className="glass-card relative inline-flex h-12 items-center justify-center gap-2 rounded-2xl text-sm font-bold text-foreground shadow-glass active:scale-[0.98] dark:shadow-glass-dark">
              <RegenerateIcon className="h-4 w-4" />
              Régénérer
              <AccessHint access={access} />
              <GenerateBadge access={access} />
            </button>
            <button type="button" onClick={onNewPatient} className="glass-card inline-flex h-12 items-center justify-center gap-2 rounded-2xl text-sm font-bold text-foreground shadow-glass active:scale-[0.98] dark:shadow-glass-dark">
              <UserPlus className="h-4 w-4" />
              Nouveau patient
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ── Workspace ────────────────────────────────────────────────────────────

interface WorkspaceProps {
  terrainId: string;
  userId: string;
  showResult: boolean;
  navigate: Navigate;
  /** Back one step in the history when it's ours, otherwise to `fallback`. */
  goBack: (fallback: ObsView) => void;
}

function WorkspaceBody({ template, userId, showResult, navigate, goBack }: Omit<WorkspaceProps, "terrainId"> & { template: ObservationTemplate }) {
  const terrain = template.terrain;
  const style = FAMILY_STYLE[terrain.family];
  const key = runKey(userId, terrain.id);
  const [store] = useState<ObsStore>(() => {
    const draft = readDraft(userId, terrain.id);
    return createObsStore(draft ? { ...initialValues(template), ...draft.values } : initialValues(template));
  });
  const [saveSignal] = useState<SaveSignal>(() => createSignal<SaveState>("idle"));
  const skipNextSave = useAutosave(store, userId, terrain.id, saveSignal);

  const subscribe = useCallback((listener: () => void) => subscribeRun(key, listener), [key]);
  const read = useCallback(() => getRun(key), [key]);
  const run = useSyncExternalStore(subscribe, read, () => null);

  const header = useRef<HTMLDivElement>(null);
  const sectionIds = useMemo(() => template.sections.map((section) => section.id), [template]);
  const [active, jump] = useScrollSpy(sectionIds, !showResult, header);
  const [sheet, setSheet] = useState<{ missing: MissingField[]; tooThin: boolean } | null>(null);

  // Leaving the observation for the notes is one step back in the history (the notes are the entry
  // before it), never a replace: that would leave the notes in the history twice, and the next back
  // would land on the same page. Once only — the view switches when the browser has stepped back.
  const leaving = useRef(false);
  useEffect(() => {
    if (!showResult) leaving.current = false;
  }, [showResult]);
  const toNotes = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    goBack({ kind: "notes", terrainId: terrain.id });
  }, [goBack, terrain.id]);

  // "&vue=observation" (reload, shared link) with nothing written in this tab: back to the notes.
  useEffect(() => {
    if (showResult && !run) toNotes();
  }, [showResult, run, toNotes]);

  // A free account has one observation; once used, generating opens the paywall (the server refuses it anyway).
  const access = useObservationAccess();
  const locked = access === "locked";
  const { openPaywall } = usePaywall();

  const launch = useCallback(() => {
    setSheet(null);
    if (locked) {
      openPaywall("pro_observation");
      return;
    }
    const values = store.getState().values;
    startRun({ key, userId, terrainId: terrain.id, values: payloadOf(template, values), title: titleFor(template, values) });
    if (!showResult) navigate({ kind: "result", terrainId: terrain.id }, "push");
    else scrollShellTop();
  }, [locked, openPaywall, store, key, userId, terrain.id, template, showResult, navigate]);

  const requestGenerate = useCallback(() => {
    if (locked) {
      openPaywall("pro_observation");
      return;
    }
    const values = store.getState().values;
    const tally = tallyOf(template, values);
    const tooThin = tally.clinical < MIN_CLINICAL_FIELDS;
    const missing = missingKeyFields(template, values, tally.sex);
    if (tooThin || missing.length) setSheet({ missing, tooThin });
    else launch();
  }, [locked, openPaywall, store, template, launch]);

  const closeSheet = useCallback(() => setSheet(null), []);

  const focusField = useCallback((id: string) => {
    setSheet(null);
    const element = document.getElementById(fieldDomId(id));
    if (!element) return;
    element.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
    // Synchronously, inside the tap: iOS opens the keyboard only for a focus the user caused.
    element.querySelector<HTMLElement>("input, textarea, button")?.focus({ preventScroll: true });
  }, []);

  const newPatient = useCallback(() => {
    clearRun(key);
    clearDraft(userId, terrain.id);
    skipNextSave();
    store.getState().replace(initialValues(template));
    if (showResult) toNotes();
    else scrollShellTop();
  }, [key, userId, terrain.id, skipNextSave, store, template, showResult, toNotes]);

  if (showResult && run) {
    const streaming = run.state === "streaming";
    return (
      <div className="mx-auto max-w-6xl">
        <HeaderShell
          terrainSymbol={terrain.symbol}
          style={style}
          title={template.docTitle}
          subtitle={
            streaming ? (
              "Rédaction en cours…"
            ) : run.state === "done" ? (
              <>
                <Check aria-hidden className="mr-1 inline-block h-3.5 w-3.5 align-[-3px] text-emerald-500" />
                {terrain.name}
              </>
            ) : run.state === "stopped" ? (
              "Rédaction arrêtée"
            ) : (
              "La rédaction n'a pas abouti"
            )
          }
          onBack={toNotes}
          backLabel="Revenir aux notes"
          action={
            streaming ? (
              <button type="button" onClick={() => stopRun(key)} className={cn(PRIMARY_ACTION, "bg-rose-600 text-white shadow-lg shadow-rose-600/25")}>
                <Square className="h-3.5 w-3.5 fill-current" />
                Arrêter
              </button>
            ) : (
              <button type="button" onClick={launch} className={cn(PRIMARY_ACTION, "relative bg-slate-900 text-white dark:bg-white dark:text-slate-900")}>
                {locked ? <Lock className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
                Régénérer
                <AccessHint access={access} />
                <GenerateBadge access={access} />
              </button>
            )
          }
        />
        <ResultBody template={template} run={run} onNotes={toNotes} onRegenerate={launch} onNewPatient={newPatient} access={access} />
      </div>
    );
  }

  return (
    <ObsStoreContext.Provider value={store}>
      <div className="mx-auto max-w-6xl">
        <HeaderShell
          headerRef={header}
          terrainSymbol={terrain.symbol}
          style={style}
          title={terrain.name}
          subtitle={
            <>
              <FilledCount template={template} />{" "}
              <SaveBadge signal={saveSignal} />
            </>
          }
          onBack={() => goBack({ kind: "picker" })}
          backLabel="Changer de terrain"
          action={
            <button
              type="button"
              onClick={requestGenerate}
              className={cn(PRIMARY_ACTION, "relative bg-gradient-to-r from-sky-600 to-blue-700 text-white shadow-lg shadow-sky-700/25")}
            >
              {locked ? <Lock className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
              <span className="sm:hidden">Générer</span>
              <span className="hidden sm:inline">Générer l&apos;observation</span>
              <AccessHint access={access} />
              <GenerateBadge access={access} />
            </button>
          }
        >
          <ChipNav template={template} active={active} onJump={jump} />
        </HeaderShell>

        <div className="mt-4 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-6">
          <Rail template={template} active={active} onJump={jump} onGenerate={requestGenerate} access={access} />
          <div className="min-w-0 space-y-4">
            {run ? (
              <button
                type="button"
                onClick={() => navigate({ kind: "result", terrainId: terrain.id }, "push")}
                className="flex h-16 w-full items-center gap-3 rounded-3xl bg-gradient-to-r from-sky-600 to-blue-700 px-4 text-left text-white shadow-lg shadow-sky-700/25 transition-transform active:scale-[0.99]"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/15">
                  <FileText className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">
                    {run.state === "streaming" ? "Observation en cours de rédaction…" : run.state === "done" ? "Ton observation est prête" : "Dernière rédaction interrompue"}
                  </span>
                  <span className="block truncate text-xs text-white/80">Touche pour l&apos;afficher</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0" />
              </button>
            ) : null}

            <div className="flex items-start gap-2.5 rounded-2xl bg-primary-500/[0.07] px-4 py-3 text-[12.5px] leading-relaxed text-foreground/80 ring-1 ring-primary-500/10">
              <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary-600 dark:text-primary-400" />
              <span>
                <span className="font-semibold text-foreground">Ce service insiste sur :</span> {template.focus} Note en style télégraphique : seules tes notes seront rédigées,
                rien n&apos;est inventé.
              </span>
            </div>

            {template.sections.map((section, index) => (
              <SectionCard key={section.id} section={section} template={template} index={index} style={style} />
            ))}

            <GenerateCard template={template} onGenerate={requestGenerate} onReset={newPatient} access={access} />
          </div>
        </div>

        {sheet ? <GenerateSheet missing={sheet.missing} tooThin={sheet.tooThin} onClose={closeSheet} onFocusField={focusField} onGenerate={launch} /> : null}
      </div>
    </ObsStoreContext.Provider>
  );
}

export default function Workspace({ terrainId, ...props }: WorkspaceProps) {
  const template = useMemo(() => templateFor(terrainId), [terrainId]);
  if (!template) {
    return <p className="glass-card mx-auto max-w-xl rounded-3xl p-6 text-center text-sm text-muted-foreground">Ce terrain de stage n&apos;est pas disponible.</p>;
  }
  return <WorkspaceBody template={template} {...props} />;
}
