"use client";

import { useCallback, useState } from "react";
import { tabMemory, useTabMemory } from "@/lib/tab-memory";
import type { StudyPlan, StudyPlanTask } from "@/types/study-planner";

/** What the To-Do page opens on: the running plan, else a draft to resume (written, or still being written), else the first step of a new one. */
export type OpenPlan =
  | { kind: "none" }
  | { kind: "draft"; plan: StudyPlan }
  /** `next`: a draft made since, which replaces this plan only once it is started. */
  | { kind: "active"; planId: number; moduleIds: number[]; tasks: StudyPlanTask[]; next?: StudyPlan };

/** The database gives the fields of a plan back in its own order: they are compared in alphabetical order. */
const inOrder = (_key: string, value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value;

/** The student's plan, held in memory between two visits of the To-Do page. */
export const openPlan = tabMemory<OpenPlan>({
  load: loadOpenPlan,
  empty: { kind: "none" },
  same: (a, b) => JSON.stringify(a, inOrder) === JSON.stringify(b, inOrder),
});

async function loadOpenPlan(): Promise<OpenPlan | null> {
  const res = await fetch("/api/study-planner/plans");
  const data = await res.json();
  if (!res.ok || !data.success) return null;

  const plans: StudyPlan[] = data.plans ?? [];
  // Newest first (the API orders by created_at desc) — never an older plan's modules.
  const active = plans.find((p) => p.status === "active");
  // A draft is worth nothing once its exam is over.
  const draft = plans.find((p) => p.status === "draft" && (p.generatedPlan || p.inProgress) && Date.parse(`${p.examDate}T23:59:59`) > Date.now());
  if (active) {
    const tasks = await fetchPlanTasks(active.id);
    const next = draft && plans.indexOf(draft) < plans.indexOf(active) ? { next: draft } : {};
    return tasks && { kind: "active", planId: active.id, moduleIds: active.moduleIds, tasks, ...next };
  }
  return draft ? { kind: "draft", plan: draft } : { kind: "none" };
}

/** A draft just written or adjusted: the next visit opens on it, or finds it beside the running plan. */
export function rememberDraft(account: string | null, plan: StudyPlan): void {
  openPlan.update(account, (current) => (current.kind === "active" ? { ...current, next: plan } : { kind: "draft", plan }));
}

/** How often a page that lost its answer looks whether the plan is there. */
const LOOK_EVERY_MS = 6_000;

/**
 * Follows a plan the server is writing (the connection dropped, or the page
 * was reloaded since) and resolves with it once nothing is being written any
 * more, whatever became of it. Null when the plan no longer exists, or when
 * the page has been left.
 */
export async function onceWritten(planId: number, left: () => boolean): Promise<StudyPlan | null> {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
    if (left()) return null;
    try {
      const res = await fetch(`/api/study-planner/plans/${planId}`);
      if (res.status === 404) return null;
      const plan = (await res.json()).plan as StudyPlan | undefined;
      if (plan && !plan.inProgress) return plan;
    } catch {
      // Still no connection: looked at again.
    }
  }
}

/** A plan's to-do rows, or null when the server could not give them. */
export async function fetchPlanTasks(planId: number): Promise<StudyPlanTask[] | null> {
  const res = await fetch(`/api/study-planner/plans/${planId}`);
  const data = await res.json();
  return res.ok && data.success ? ((data.tasks ?? []) as StudyPlanTask[]) : null;
}

type NextTasks = StudyPlanTask[] | ((current: StudyPlanTask[]) => StudyPlanTask[]);

/**
 * The tasks of the plan on screen. Used like useState, but they live in the
 * page's memory: a task ticked, moved or deleted just before leaving — or a
 * deletion undone after leaving — is what the next visit shows.
 */
export function usePlanTasks(planId: number, initialTasks: StudyPlanTask[]): [StudyPlanTask[], (next: NextTasks) => void] {
  const { account, value } = useTabMemory(openPlan);
  const [own, setOwn] = useState(initialTasks);
  const held = value?.kind === "active" && value.planId === planId ? value.tasks : null;

  const setTasks = useCallback(
    (next: NextTasks) => {
      const plan = openPlan.read(account);
      if (plan?.kind !== "active" || plan.planId !== planId) setOwn(next);
      else openPlan.update(account, { ...plan, tasks: typeof next === "function" ? next(plan.tasks) : next });
    },
    [account, planId]
  );

  return [held ?? own, setTasks];
}

const moduleTitles = new Map<number, string>();

/** The titles already known (the program is the same for every student). */
export const knownModuleTitles = (): Record<number, string> => Object.fromEntries(moduleTitles);

/** The titles of these modules, asked for once each. */
export async function loadModuleTitles(ids: number[]): Promise<Record<number, string>> {
  await Promise.all(
    ids
      .filter((id) => !moduleTitles.has(id))
      .map((id) =>
        fetch(`/api/curriculum/modules/${id}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((body: { module?: { title?: string } } | null) => {
            if (body?.module?.title) moduleTitles.set(id, body.module.title);
          })
          .catch(() => undefined)
      )
  );
  return knownModuleTitles();
}

/** The modules a plan's tasks belong to, in a stable order. */
export function planModules(tasks: StudyPlanTask[]): number[] {
  return Array.from(new Set(tasks.map((t) => t.moduleId).filter((id): id is number => id !== null))).sort((a, b) => a - b);
}
