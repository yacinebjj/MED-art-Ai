"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Clock, PlayCircle, RotateCcw, Save, Send, Sparkles } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { useLanguage } from "@/providers/LanguageProvider";
import { tTodo } from "@/lib/translations/todo";
import { shownError } from "@/lib/browser-error";
import { onceWritten } from "@/lib/study-planner/open-plan";
import { useTourBlocker } from "@/lib/onboarding/onboarding-context";
import type { GeneratedPlanDay, StudyPlan, StudyPlanChatMessage } from "@/types/study-planner";

interface PlanGenerationViewProps {
  initialPlan: StudyPlan;
  /** The server already has it in its draft: nothing is lost if the page closes. */
  initiallyKept: boolean;
  /** The plan as the server now has it, after an adjustment. */
  onKept: (plan: StudyPlan) => void;
  onSaved: (status: "draft" | "active") => void;
  onReset: () => void;
}

const WEEKDAY_FORMAT = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });

function groupByWeek(days: GeneratedPlanDay[]): GeneratedPlanDay[][] {
  const weeks: GeneratedPlanDay[][] = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push(days.slice(i, i + 7));
  }
  return weeks;
}

/** Étape 3 — Timeline du planning généré + chat d'affinement en dessous. */
export function PlanGenerationView({ initialPlan, initiallyKept, onKept, onSaved, onReset }: PlanGenerationViewProps) {
  const { toast } = useToast();
  const { language } = useLanguage();
  const [plan, setPlan] = useState(initialPlan);
  const [kept, setKept] = useState(initiallyKept);
  const [chatInput, setChatInput] = useState("");
  /** The adjustment being made: the message on its way, or « » when it is already in the conversation. */
  const [asked, setAsked] = useState<string | null>(initialPlan.inProgress ? "" : null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<"draft" | "active" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const left = useRef(false);
  const isRefining = asked !== null;
  useTourBlocker(isRefining || isSaving !== null);

  const weeks = useMemo(() => groupByWeek(plan.generatedPlan ?? []), [plan.generatedPlan]);
  const chatMessages = useMemo<StudyPlanChatMessage[]>(() => {
    const said = plan.refinementChat.length > 0 ? plan.refinementChat : [{ role: "assistant" as const, content: tTodo("resumedCoachMessage", language) }];
    return asked ? [...said, { role: "user", content: asked }] : said;
  }, [plan.refinementChat, asked, language]);

  // The last word of the conversation stays in view.
  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [chatMessages, chatError]);

  useEffect(() => {
    left.current = false;
    // Opened again while the server is still adjusting this plan: its answer will be in the draft.
    if (initialPlan.inProgress) {
      void onceWritten(initialPlan.id, () => left.current).then((found) => {
        if (left.current) return;
        if (found?.generatedPlan) show(found);
        setAsked(null);
      });
    }
    return () => {
      left.current = true;
    };
    // The plan this step was opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function show(next: StudyPlan) {
    setPlan(next);
    setKept(true);
    onKept(next);
  }

  async function save(status: "draft" | "active") {
    const res = await fetch(`/api/study-planner/plans/${plan.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ generatedPlan: plan.generatedPlan, refinementChat: plan.refinementChat, status }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error ?? "");
    setKept(true);
  }

  async function handleRefine(e: FormEvent) {
    e.preventDefault();
    const message = chatInput.trim();
    if (!message || isRefining) return;

    setChatInput("");
    setAsked(message);
    setChatError(null);
    try {
      // An adjustment starts from the draft the server has.
      if (!kept) await save("draft");
      const answer = await fetch("/api/study-planner/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: plan.id, message }),
      })
        .then((res) => res.json())
        .catch(() => null);
      if (answer?.success) {
        const next = { ...plan, generatedPlan: answer.days as GeneratedPlanDay[], refinementChat: answer.refinementChat as StudyPlanChatMessage[] };
        if (answer.saved) show(next);
        else {
          setPlan(next);
          setKept(false);
        }
        return;
      }
      if (answer) throw new Error(typeof answer.error === "string" ? answer.error : "");
      // The connection dropped on the way: the plan is adjusted all the same, in the draft.
      const found = await onceWritten(plan.id, () => left.current);
      if (left.current) return;
      if (!found?.generatedPlan || found.refinementChat.length <= plan.refinementChat.length) throw new Error("");
      show(found);
    } catch (err) {
      setChatInput(message);
      setChatError(shownError(err, tTodo("adjustFailed", language)));
    } finally {
      setAsked(null);
    }
  }

  async function persist(status: "draft" | "active") {
    setIsSaving(status);
    setError(null);
    try {
      await save(status);
      toast({ variant: "success", title: status === "active" ? tTodo("toastPlanLaunched", language) : tTodo("toastPlanSaved", language) });
      onSaved(status);
    } catch (err) {
      setError(shownError(err, tTodo("saveFailed", language)));
    } finally {
      setIsSaving(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold tracking-tight text-foreground">{tTodo("planTitle", language)}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{tTodo("planSubtitle", language)}</p>
      </div>

      {error && <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}

      <div className="max-h-[340px] space-y-5 overflow-y-auto rounded-2xl border border-border bg-card/60 p-3 backdrop-blur-sm sm:max-h-[420px] sm:p-4">
        {weeks.map((week, weekIndex) => (
          <div key={weekIndex}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-primary">{tTodo("weekLabel", language)} {weekIndex + 1}</p>
            <div className="space-y-2">
              {week.map((day) => (
                <div
                  key={day.date}
                  className="rounded-xl border border-border bg-card p-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-soft"
                >
                  <p className="mb-1.5 text-sm font-semibold capitalize text-foreground">{WEEKDAY_FORMAT.format(new Date(`${day.date}T12:00:00`))}</p>
                  <ul className="space-y-1">
                    {day.items.map((item, i) => (
                      <li key={i} className="flex items-start justify-between gap-3 text-sm">
                        <span className="text-foreground">{item.title}</span>
                        <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
                          <Clock className="h-3 w-3" />
                          {item.hours}h
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-border bg-card">
        <div ref={chatRef} className="max-h-56 space-y-3 overflow-y-auto p-4 sm:max-h-64">
          <AnimatePresence initial={false}>
            {chatMessages.map((m, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className={m.role === "user" ? "flex justify-end" : "flex justify-start"}
              >
                <div
                  className={
                    m.role === "user"
                      ? "max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-primary-foreground sm:max-w-[80%]"
                      : "flex max-w-[85%] items-start gap-2 rounded-2xl rounded-bl-sm bg-muted px-3.5 py-2 text-sm text-foreground sm:max-w-[80%]"
                  }
                >
                  {m.role === "assistant" && <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />}
                  <span className="whitespace-pre-wrap">{m.content}</span>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          {isRefining && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Sparkles className="h-3 w-3 animate-pulse text-primary" />
              {tTodo("coachAdjusting", language)}
            </p>
          )}
          {chatError && (
            <p role="alert" className="text-xs text-destructive">
              {chatError}
            </p>
          )}
        </div>
        <form onSubmit={handleRefine} className="flex items-center gap-2 border-t border-border p-3">
          <input
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            placeholder={tTodo("chatInputPlaceholder", language)}
            disabled={isRefining}
            className="flex-1 rounded-xl border border-input bg-transparent px-3.5 py-2 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
          />
          <Button type="submit" size="icon" aria-label={tTodo("sendAriaLabel", language)} className="h-11 w-11" isLoading={isRefining} disabled={!chatInput.trim()}>
            {!isRefining && <Send className="h-4 w-4" />}
          </Button>
        </form>
      </div>

      <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
        {/*
          Both CTAs read fine on their own (outline vs. glowing primary makes
          the primary action obvious), but nothing said what saving actually
          *does* — a student could easily read "Sauvegarder" as the safe
          default and miss that only START turns this into a live plan.
        */}
        <p className="text-xs text-muted-foreground sm:max-w-[15rem]">
          {kept ? (
            tTodo("draftKept", language)
          ) : (
            <>
              <span className="font-semibold text-foreground">{tTodo("saveLabel", language)}</span> {tTodo("ctaSaveExplain", language)}
            </>
          )}{" "}
          <span className="font-semibold text-foreground">{tTodo("startLabel", language)}</span> {tTodo("ctaStartExplain", language)}
        </p>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
          <Button type="button" variant="outline" size="lg" onClick={onReset} disabled={isSaving !== null} className="w-full sm:w-auto">
            <RotateCcw className="h-4 w-4" />
            {tTodo("backRestart", language)}
          </Button>
          <Button type="button" variant="outline" size="lg" onClick={() => persist("draft")} isLoading={isSaving === "draft"} disabled={isSaving !== null} className="w-full sm:w-auto">
            {isSaving !== "draft" && <Save className="h-4 w-4" />}
            {tTodo("saveLabel", language)}
          </Button>
          <Button type="button" size="lg" onClick={() => persist("active")} isLoading={isSaving === "active"} disabled={isSaving !== null} className="w-full shadow-glow sm:w-auto">
            {isSaving !== "active" && <PlayCircle className="h-4 w-4" />}
            {tTodo("startLabel", language)}
          </Button>
        </div>
      </div>
    </div>
  );
}
