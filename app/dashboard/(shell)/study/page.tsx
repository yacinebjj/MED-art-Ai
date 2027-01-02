"use client";

import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpenCheck, Brain, Pause, Play, RotateCcw, Sparkles, Timer } from "lucide-react";
import { PushOptInButton } from "@/components/push/PushOptInButton";
import { CyberHeader, CyberStage, SegmentedControl } from "@/components/cyber/primitives";
import { ActiveFlashcardsDeck, DueReview, StudyDashboard } from "@/components/study/panels";
import { playRouteSwap } from "@/lib/motion";
import { usePomodoro } from "@/providers/PomodoroProvider";
import { useLanguage } from "@/providers/LanguageProvider";
import { tStudy } from "@/lib/translations/study";
import { cn } from "@/lib/utils";
import { useCockpitStore } from "@/store/useCockpitStore";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type StudyTab = "flashcards" | "review" | "session";

// Moved here from the old app/study/page.tsx (outside the (shell) route
// group). The shell's own <main> provides the scroll region and padding.
function StudyPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const asked = searchParams.get("tab");
  const urlTab: StudyTab = asked === "session" || asked === "review" ? asked : "flashcards";
  const [followedTab, setFollowedTab] = useState(urlTab);
  const [activeTab, setActiveTab] = useState<StudyTab>(urlTab);
  // A tab is mounted the first time it is opened and then KEPT mounted
  // (just hidden): the panels hold real session state (current card,
  // ambience, breathing guide…) that must survive switching away and back.
  const [visited, setVisited] = useState<Record<StudyTab, boolean>>({ flashcards: urlTab === "flashcards", review: urlTab === "review", session: urlTab === "session" });
  // Counted by the dashboard until the tab is opened, by the tab itself from then on.
  const [remaining, setRemaining] = useState<number | null>(null);
  const counted = useCockpitStore((state) => state.overview?.qcm.dueForReview ?? 0);
  const due = remaining ?? counted;
  const { language } = useLanguage();

  // Global Pomodoro state (providers/PomodoroProvider.tsx) — the same one the Topbar widget reads.
  const { seconds, isActive, toggleActive, resetTimer } = usePomodoro();
  const formattedTime = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  function show(tab: StudyTab) {
    setActiveTab(tab);
    setVisited((prev) => (prev[tab] ? prev : { ...prev, [tab]: true }));
  }

  // The sidebar's Flashcards / Pomodoro links only change `?tab=` on this
  // same page — followed in the very render that brings the new address, so
  // the sidebar, the header and the panel change in the same frame.
  if (followedTab !== urlTab) {
    setFollowedTab(urlTab);
    show(urlTab);
  }

  function handleTabChange(value: StudyTab) {
    show(value);
    router.replace(`/dashboard/study?tab=${value}`, { scroll: false });
  }

  // From one tab to the other: the same move as between two pages (lib/motion.ts).
  const panelsRef = useRef<HTMLDivElement>(null);
  const shownTab = useRef(activeTab);
  useIsomorphicLayoutEffect(() => {
    if (shownTab.current === activeTab) return;
    shownTab.current = activeTab;
    if (panelsRef.current) playRouteSwap(panelsRef.current);
  }, [activeTab]);

  const isFlashcards = activeTab === "flashcards";

  return (
    // overflow-x-clip: FlipFlashcard's swipe flings the card past the page edge on grade.
    <CyberStage accent={isFlashcards ? "cyan" : "violet"} className="mx-auto max-w-5xl overflow-x-clip">
      <CyberHeader
        icon={Sparkles}
        kicker={isFlashcards ? "Neuro-mémoire" : activeTab === "review" ? tStudy("reviewKicker", language) : "Focus cockpit"}
        title={tStudy("pageTitle", language)}
        subtitle={tStudy("pageSubtitle", language)}
        actions={
          <>
            {/* Quick Pomodoro control — same global state as the Topbar widget. */}
            <div data-tour="study-pomodoro" className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] py-1.5 pl-3 pr-1.5">
              <span className={cn("relative flex h-2 w-2 shrink-0 rounded-full", isActive ? "bg-emerald-400" : "bg-slate-600")}>
                {isActive && <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400" />}
              </span>
              <Timer className="h-4 w-4 text-violet-300" />
              <span className="font-mono text-sm font-bold tabular-nums text-white">{formattedTime}</span>
              <button
                type="button"
                onClick={toggleActive}
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-xl text-slate-950 transition-transform active:scale-90",
                  isActive ? "bg-amber-400" : "bg-gradient-to-br from-cyan-300 to-sky-400"
                )}
                title={isActive ? tStudy("pause", language) : tStudy("start", language)}
                aria-label={isActive ? tStudy("pause", language) : tStudy("start", language)}
              >
                {isActive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={resetTimer}
                className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-white/10 hover:text-white active:scale-90"
                title={tStudy("reset", language)}
                aria-label={tStudy("reset", language)}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
            <PushOptInButton />
          </>
        }
      />

      <SegmentedControl<StudyTab>
        // On a phone the three tabs hold on one line, without their icons.
        className="mt-6 w-fit max-sm:[&_button]:px-2.5 max-sm:[&_svg]:hidden"
        ariaLabel={tStudy("pageTitle", language)}
        dataTour="study-tabs"
        value={activeTab}
        onChange={handleTabChange}
        options={[
          { value: "flashcards", label: tStudy("flashcards", language), icon: Brain },
          { value: "review", label: tStudy("review", language), icon: BookOpenCheck, count: due > 0 ? due : undefined },
          { value: "session", label: tStudy("pomodoro", language), icon: Timer },
        ]}
      />

      <div ref={panelsRef} className="mt-6">
        {visited.flashcards && (
          <div hidden={!isFlashcards} className="animate-in fade-in-0 slide-in-from-bottom-1 duration-300">
            <ActiveFlashcardsDeck />
          </div>
        )}
        {visited.review && (
          <div hidden={activeTab !== "review"} className="animate-in fade-in-0 slide-in-from-bottom-1 duration-300">
            <DueReview onRemaining={setRemaining} />
          </div>
        )}
        {visited.session && (
          <div hidden={activeTab !== "session"} className="animate-in fade-in-0 slide-in-from-bottom-1 duration-300">
            <StudyDashboard />
          </div>
        )}
      </div>
    </CyberStage>
  );
}

export default function StudyPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-40 max-w-5xl animate-pulse rounded-[1.75rem] bg-slate-950" />}>
      <StudyPageContent />
    </Suspense>
  );
}
