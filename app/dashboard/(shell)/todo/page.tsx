"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Check, ClipboardCheck, ListChecks, ListTodo, Sparkles, SlidersHorizontal, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/providers/LanguageProvider";
import { tTodo } from "@/lib/translations/todo";
import { useTabMemory } from "@/lib/tab-memory";
import { fetchPlanTasks, openPlan, rememberDraft, type OpenPlan } from "@/lib/study-planner/open-plan";
import { CyberHeader, CyberPanel, CyberStage } from "@/components/cyber/primitives";
import { LocalErrorBoundary } from "@/components/ui/LocalErrorBoundary";
import { ModuleChipSelector, PlanConfigForm, PlanExecutionView, PlanGenerationView, StepSkeleton } from "@/components/todo/steps";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { useTourBlocker } from "@/lib/onboarding/onboarding-context";
import type { StudyPlan, StudyPlanTask } from "@/types/study-planner";

type WizardStep =
  | { name: "loading" }
  | { name: "modules" }
  /** `writing`: a plan the server was writing when the page was opened. */
  | { name: "config"; writing?: StudyPlan }
  /** `kept`: the server has it in its draft. */
  | { name: "generate"; plan: StudyPlan; kept: boolean }
  | { name: "execute"; planId: number; tasks: StudyPlanTask[] };

const STEPS = [
  { key: "modules", labelKey: "stepModules", icon: ListChecks },
  { key: "config", labelKey: "stepConfig", icon: SlidersHorizontal },
  { key: "generate", labelKey: "stepGenerate", icon: Sparkles },
  { key: "execute", labelKey: "stepExecute", icon: ClipboardCheck },
] as const;

/** The step a draft resumes at: its plan, or the one before while it is still being written. */
const draftStep = (plan: StudyPlan): WizardStep => (plan.generatedPlan ? { name: "generate", plan, kept: true } : { name: "config", writing: plan });

/** The step a saved plan resumes at. */
function stepFor(plan: OpenPlan): WizardStep {
  if (plan.kind === "active") return { name: "execute", planId: plan.planId, tasks: plan.tasks };
  return plan.kind === "draft" ? draftStep(plan.plan) : { name: "modules" };
}

function modulesOf(plan: OpenPlan | null): Set<number> {
  if (plan?.kind === "active") return new Set(plan.moduleIds);
  return new Set(plan?.kind === "draft" ? plan.plan.moduleIds : []);
}

/**
 * "To-Do List & AI Study Planner" — a 4-step tunnel: modules (chips) ->
 * configuration + upload -> AI generation + refinement chat -> execution.
 * Resumes on revisit: an `active` plan jumps straight to execution, a
 * `draft` that already reached generation jumps back there. A draft is kept
 * by the server as soon as it is written; made while another plan runs, it
 * waits above it (NextPlan). The plan is held in memory
 * (lib/study-planner/open-plan.ts): the tab opens on it at once, then checks
 * it with the server.
 */
export default function TodoPage() {
  const { language } = useLanguage();
  const { toast } = useToast();
  const { account, signedOut, value: held } = useTabMemory(openPlan);
  const [step, setStep] = useState<WizardStep>(() => (held ? stepFor(held) : { name: "loading" }));
  const [selectedModuleIds, setSelectedModuleIds] = useState<Set<number>>(() => modulesOf(held));
  // A resumed draft is edited in place: a newer version of it replaces the whole step.
  const [draftVersion, setDraftVersion] = useState(0);
  const shownPlan = useRef(held);
  // The student has started using the page: an answer still on its way no longer moves it.
  const inUse = useRef(false);
  // The saved plan decides which step shows first: no tour before it is known.
  useTourBlocker(step.name === "loading");

  useEffect(() => {
    if (account === null && !signedOut) return;
    let cancelled = false;
    void (account === null ? Promise.resolve(false) : openPlan.refresh(account)).then((answered) => {
      if (cancelled || inUse.current) return;
      const plan = answered ? openPlan.read(account) : null;
      if (plan === null) {
        setStep((current) => (current.name === "loading" ? { name: "modules" } : current));
        return;
      }
      if (plan === shownPlan.current) return;
      shownPlan.current = plan;
      setDraftVersion((version) => version + 1);
      setSelectedModuleIds(modulesOf(plan));
      setStep(stepFor(plan));
    });
    return () => {
      cancelled = true;
    };
    // Runs once per visit to resume an in-progress plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, signedOut]);

  function goTo(next: WizardStep) {
    inUse.current = true;
    setStep(next);
  }

  function pickModules(ids: Set<number>) {
    inUse.current = true;
    setSelectedModuleIds(ids);
  }

  /** The draft opens on the plan just written, here or at the next visit if the student has left meanwhile. */
  function showDraft(plan: StudyPlan, kept: boolean) {
    if (kept) rememberDraft(account, plan);
    goTo({ name: "generate", plan, kept });
  }

  function openNext(plan: StudyPlan) {
    pickModules(new Set(plan.moduleIds));
    goTo(draftStep(plan));
  }

  async function deleteNext(plan: StudyPlan) {
    const gone = await fetch(`/api/study-planner/plans/${plan.id}`, { method: "DELETE" }).then(
      (res) => res.ok || res.status === 404,
      () => false
    );
    if (gone) openPlan.update(account, (current) => (current.kind === "active" ? { ...current, next: undefined } : current));
    else toast({ variant: "error", title: tTodo("nextPlanDeleteFailed", language) });
  }

  async function handlePlanSaved(plan: StudyPlan, status: "draft" | "active") {
    inUse.current = true;
    if (status !== "active") {
      if (account !== null) void openPlan.refresh(account);
      return;
    }
    const tasks = await fetchPlanTasks(plan.id);
    if (!tasks) return;
    openPlan.update(account, { kind: "active", planId: plan.id, moduleIds: plan.moduleIds, tasks });
    setStep({ name: "execute", planId: plan.id, tasks });
  }

  const currentIndex = step.name === "loading" ? -1 : STEPS.findIndex((s) => s.key === step.name);

  // Warm every step's chunk once the page is idle, so "Recommencer" (or any
  // step change) renders instantly instead of waiting on a network fetch.
  useEffect(() => {
    const warm = () => {
      for (const part of [ModuleChipSelector, PlanConfigForm, PlanGenerationView, PlanExecutionView]) part.preload().catch(() => undefined);
    };
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(warm, { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(warm, 1500);
    return () => clearTimeout(id);
  }, []);

  // The step the page came from: one slides into the next, but the one it opens on is simply there.
  const cameFrom = useRef<WizardStep["name"]>("loading");
  // A step change (e.g. "Recommencer" at the bottom of a long plan) brings the
  // new step into view — otherwise the short step sits above the viewport and
  // the student only sees an empty area.
  useEffect(() => {
    const from = cameFrom.current;
    cameFrom.current = step.name;
    if (from === "loading" || from === step.name) return;
    document.getElementById("main-content")?.scrollTo({ top: 0, behavior: "smooth" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step.name]);

  function handleReset() {
    // A new plan starts from an empty selection — keeping the previous plan's
    // modules ticked silently mixed them into the next plan.
    pickModules(new Set());
    goTo({ name: "modules" });
  }

  return (
    <CyberStage accent="emerald" className="mx-auto max-w-5xl">
      <CyberHeader
        icon={ListTodo}
        kicker={language === "fr" ? "Planificateur IA" : "AI planner"}
        title="To-Do List & AI Study Planner"
        subtitle={tTodo("pageSubtitle", language)}
      />

      <div className="mt-5 sm:mt-6">
        <TodoStepper currentIndex={currentIndex} />
      </div>

      {step.name === "execute" && held?.kind === "active" && held.next && <NextPlan plan={held.next} onOpen={openNext} onDelete={deleteNext} />}

      <CyberPanel data-tour="todo-wizard" className="mt-4 overflow-hidden p-4 sm:mt-5 sm:p-6 lg:p-8">
        {/* No exit-then-enter wait: the next step replaces the current one immediately. */}
        <LocalErrorBoundary resetKey={step.name} onReset={handleReset} title="Ce planning n'a pas pu s'afficher." description="Tes tâches sont intactes. Réessaie : le planificateur repart de l'étape des modules.">
          <motion.div
            key={step.name}
            initial={cameFrom.current === "loading" ? false : { opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          >
            {step.name === "loading" && <StepSkeleton />}

            {step.name === "modules" && (
              <ModuleChipSelector selectedModuleIds={selectedModuleIds} onChange={pickModules} onNext={() => goTo({ name: "config" })} />
            )}

            {step.name === "config" && (
              <PlanConfigForm
                selectedModuleIds={selectedModuleIds}
                writing={step.writing}
                onBack={() => goTo({ name: "modules" })}
                onGenerated={showDraft}
              />
            )}

            {step.name === "generate" && (
              <PlanGenerationView
                key={draftVersion}
                initialPlan={step.plan}
                initiallyKept={step.kept}
                onKept={(plan) => rememberDraft(account, plan)}
                onSaved={(status) => handlePlanSaved(step.plan, status)}
                onReset={handleReset}
              />
            )}

            {step.name === "execute" && <PlanExecutionView planId={step.planId} initialTasks={step.tasks} onReset={handleReset} />}
          </motion.div>
        </LocalErrorBoundary>
      </CyberPanel>
    </CyberStage>
  );
}

/** A plan made while another one runs: within reach, it takes its place only once it is started. */
function NextPlan({ plan, onOpen, onDelete }: { plan: StudyPlan; onOpen: (plan: StudyPlan) => void; onDelete: (plan: StudyPlan) => void }) {
  const { language } = useLanguage();
  const [asking, setAsking] = useState(false);
  return (
    <CyberPanel className="mt-4 p-4 sm:mt-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-200 ring-1 ring-inset ring-violet-400/30">
          <Sparkles className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1 basis-44">
          <p className="text-sm font-black text-white">{tTodo(plan.generatedPlan ? "nextPlanReady" : "nextPlanWriting", language)}</p>
          <p className="text-xs text-slate-400">{tTodo("nextPlanHint", language)}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" onClick={() => setAsking(true)} aria-label={tTodo("nextPlanDelete", language)} title={tTodo("nextPlanDelete", language)} className="h-11 w-11">
          <Trash2 className="h-4 w-4" />
        </Button>
        <Button type="button" onClick={() => onOpen(plan)}>
          {tTodo("nextPlanOpen", language)}
        </Button>
      </div>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{tTodo("nextPlanDeleteAsk", language)}</DialogTitle>
            <DialogDescription>{tTodo("nextPlanDeleteHint", language)}</DialogDescription>
          </DialogHeader>
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              {tTodo("cancel", language)}
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                setAsking(false);
                onDelete(plan);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {tTodo("deleteAriaLabel", language)}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </CyberPanel>
  );
}

/**
 * The tunnel's step indicator: neon nodes linked by a filling laser line;
 * the active node breathes. Labels hide below `sm` (a caption names the
 * current / next step there instead).
 */
function TodoStepper({ currentIndex }: { currentIndex: number }) {
  const { language } = useLanguage();
  const current = currentIndex >= 0 ? STEPS[currentIndex] : null;
  const next = currentIndex >= 0 && currentIndex < STEPS.length - 1 ? STEPS[currentIndex + 1] : null;

  return (
    <CyberPanel data-tour="todo-steps" className="px-3 py-3 sm:px-6 sm:py-4">
      <div className="flex items-center">
        {STEPS.map((s, i) => {
          const isDone = currentIndex > i;
          const isActive = i === currentIndex;
          const Icon = s.icon;
          return (
            <div key={s.key} className={cn("flex items-center", i < STEPS.length - 1 ? "flex-1" : "flex-none")}>
              <div className="flex flex-col items-center gap-1.5">
                <motion.span
                  animate={isActive ? { transform: ["scale(1)", "scale(1.08)", "scale(1)"] } : { transform: "scale(1)" }}
                  transition={{ duration: 1.8, repeat: isActive ? Infinity : 0, ease: "easeInOut" }}
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-xs font-bold transition-colors duration-300 sm:h-11 sm:w-11",
                    isDone
                      ? "border-emerald-300 bg-gradient-to-br from-emerald-300 to-cyan-400 text-slate-950 shadow-[0_0_18px_rgba(52,211,153,0.55)]"
                      : isActive
                        ? "border-cyan-300 bg-cyan-400/15 text-cyan-100 shadow-[0_0_22px_rgba(34,211,238,0.55)]"
                        : "border-white/10 bg-white/[0.03] text-slate-500"
                  )}
                >
                  {isDone ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                </motion.span>
                <span className={cn("hidden text-[11px] font-bold sm:block", isActive ? "text-cyan-200" : isDone ? "text-white" : "text-slate-500")}>
                  {tTodo(s.labelKey, language)}
                </span>
              </div>
              {i < STEPS.length - 1 && (
                <div className="mx-2 h-0.5 flex-1 overflow-hidden rounded-full bg-white/[0.08] sm:mx-3">
                  <motion.div
                    className="h-full w-full origin-left rounded-full bg-gradient-to-r from-emerald-300 to-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.8)]"
                    initial={false}
                    animate={{ scaleX: isDone ? 1 : 0 }}
                    transition={{ duration: 0.28, ease: "easeOut" }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Its line is kept while the plan is being fetched: nothing below moves when it is known. */}
      <p className="mt-2.5 flex flex-wrap items-center justify-center gap-x-1.5 text-center text-[11px] leading-relaxed sm:hidden">
        <span className="font-bold text-cyan-200">
          {current ? `${tTodo("stepWord", language)} ${currentIndex + 1}/${STEPS.length} · ${tTodo(current.labelKey, language)}` : "\u00a0"}
        </span>
        {next && (
          <span className="text-slate-500">
            {tTodo("nextWord", language)} {tTodo(next.labelKey, language)}
          </span>
        )}
      </p>
    </CyberPanel>
  );
}
