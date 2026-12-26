"use client";

import { warmComponent } from "@/lib/warm-component";
import { useLanguage } from "@/providers/LanguageProvider";
import { tTodo } from "@/lib/translations/todo";

function Block({ className }: { className: string }) {
  return <div className={`animate-pulse border border-white/[0.06] bg-white/[0.03] ${className}`} />;
}

/** The plan's own frame while it is being fetched: its ring and title, its views, today's card. */
export function StepSkeleton() {
  const { language } = useLanguage();
  return (
    <div role="status" className="space-y-6">
      <span className="sr-only">{tTodo("loading", language)}</span>
      <div className="flex items-center gap-4">
        <Block className="h-[76px] w-[76px] shrink-0 rounded-full" />
        <div className="space-y-2">
          <Block className="h-3 w-28 rounded-full" />
          <Block className="h-5 w-44 rounded-full" />
          <Block className="h-3 w-32 rounded-full" />
        </div>
      </div>
      <Block className="h-[54px] w-full max-w-md rounded-2xl" />
      <Block className="h-64 rounded-3xl" />
    </div>
  );
}

// Each step of the planner is its own chunk — only the one on screen is
// needed; the page fetches the others once it is idle.
export const ModuleChipSelector = warmComponent(() => import("./ModuleChipSelector").then((m) => m.ModuleChipSelector), StepSkeleton);
export const PlanConfigForm = warmComponent(() => import("./PlanConfigForm").then((m) => m.PlanConfigForm), StepSkeleton);
export const PlanGenerationView = warmComponent(() => import("./PlanGenerationView").then((m) => m.PlanGenerationView), StepSkeleton);
export const PlanExecutionView = warmComponent(() => import("./PlanExecutionView").then((m) => m.PlanExecutionView), StepSkeleton);
