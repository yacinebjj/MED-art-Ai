"use client";

import { Suspense, useEffect, useLayoutEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Brain,
  ChevronsLeft,
  ChevronsRight,
  Cloud,
  CloudOff,
  FileQuestion,
  Infinity as InfinityIcon,
  LayoutDashboard,
  ListTodo,
  LoaderCircle,
  Mic,
  Microscope,
  NotebookPen,
  ShieldCheck,
  Sparkles,
  Timer,
  Users,
  type LucideIcon,
} from "lucide-react";
import { motion } from "framer-motion";
import { Logo } from "./Logo";
import { AnimatedBrandMark } from "./AnimatedBrandMark";
import { InstallAppSidebarEntry } from "@/components/pwa/InstallAppEntry";
import { cn } from "@/lib/utils";
import { dateText } from "@/lib/date-text";
import { EASE_GLIDE, useRouteIntent } from "@/lib/motion";
import { useSidebarState } from "@/providers/SidebarProvider";
import { useAuth } from "@/providers/AuthProvider";
import { useLanguage, type Language } from "@/providers/LanguageProvider";
import { useCockpitStore } from "@/store/useCockpitStore";
import { useCockpitUi, type LauncherTarget } from "@/store/useCockpitUi";
import { LAB_TOOLS } from "@/lib/workspace-lab";
import { AUDIO_SMART_NOTES_ENABLED, AUDIO_SMART_NOTES_PAGE } from "@/lib/feature-flags";
import { tCockpit, type CockpitKey } from "@/lib/translations/cockpit";
import { STUDY_GROUPS_ENABLED } from "@/lib/features";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip";

/**
 * One vibrant identity per feature. Every class is a literal so the Tailwind
 * JIT sees it: icon = glyph color, tile = the 3D icon chip, glow = hover/active
 * aura, active = the row tint + rail + label color when the route is current.
 */
interface NavHue {
  icon: string;
  tile: string;
  glow: string;
  activeGlow: string;
  activeRow: string;
  rail: string;
  activeText: string;
}

const HUES = {
  teal: {
    icon: "text-teal-600 dark:text-teal-400",
    tile: "from-teal-400/25 to-teal-600/10 ring-teal-500/25",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(20,184,166,0.65)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(20,184,166,0.65)]",
    activeRow: "bg-teal-500/[0.12] dark:bg-teal-400/[0.12]",
    rail: "bg-teal-400",
    activeText: "text-teal-700 dark:text-teal-300",
  },
  fuchsia: {
    icon: "text-fuchsia-600 dark:text-fuchsia-400",
    tile: "from-fuchsia-400/25 to-fuchsia-600/10 ring-fuchsia-500/25",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(217,70,239,0.65)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(217,70,239,0.65)]",
    activeRow: "bg-fuchsia-500/[0.12] dark:bg-fuchsia-400/[0.12]",
    rail: "bg-fuchsia-400",
    activeText: "text-fuchsia-700 dark:text-fuchsia-300",
  },
  orange: {
    icon: "text-orange-600 dark:text-orange-400",
    tile: "from-orange-400/25 to-orange-600/10 ring-orange-500/25",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(249,115,22,0.65)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(249,115,22,0.65)]",
    activeRow: "bg-orange-500/[0.12] dark:bg-orange-400/[0.12]",
    rail: "bg-orange-400",
    activeText: "text-orange-700 dark:text-orange-300",
  },
  lime: {
    icon: "text-lime-600 dark:text-lime-400",
    tile: "from-lime-400/25 to-lime-600/10 ring-lime-500/25",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(132,204,22,0.65)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(132,204,22,0.65)]",
    activeRow: "bg-lime-500/[0.12] dark:bg-lime-400/[0.12]",
    rail: "bg-lime-400",
    activeText: "text-lime-700 dark:text-lime-300",
  },
  emerald: {
    icon: "text-emerald-600 dark:text-emerald-400",
    tile: "from-emerald-400/25 to-emerald-600/10 ring-emerald-500/25",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(16,185,129,0.65)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(16,185,129,0.65)]",
    activeRow: "bg-emerald-500/[0.12] dark:bg-emerald-400/[0.12]",
    rail: "bg-emerald-400",
    activeText: "text-emerald-700 dark:text-emerald-300",
  },
  purple: {
    icon: "text-purple-600 dark:text-purple-400",
    tile: "from-purple-400/25 to-purple-600/10 ring-purple-500/25",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(139,92,246,0.65)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(139,92,246,0.65)]",
    activeRow: "bg-purple-500/[0.12] dark:bg-purple-400/[0.12]",
    rail: "bg-purple-400",
    activeText: "text-purple-700 dark:text-purple-300",
  },
  rose: {
    icon: "text-rose-600 dark:text-rose-400",
    tile: "from-rose-400/25 to-rose-600/10 ring-rose-500/25",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(244,63,94,0.65)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(244,63,94,0.65)]",
    activeRow: "bg-rose-500/[0.12] dark:bg-rose-400/[0.12]",
    rail: "bg-rose-400",
    activeText: "text-rose-700 dark:text-rose-300",
  },
  amber: {
    icon: "text-amber-600 dark:text-amber-400",
    tile: "from-amber-400/25 to-amber-600/10 ring-amber-500/25",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(245,158,11,0.65)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(245,158,11,0.65)]",
    activeRow: "bg-amber-500/[0.12] dark:bg-amber-400/[0.12]",
    rail: "bg-amber-400",
    activeText: "text-amber-700 dark:text-amber-300",
  },
  red: {
    icon: "text-red-600 dark:text-red-400",
    tile: "from-red-400/25 to-red-600/10 ring-red-500/25",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(239,68,68,0.65)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(239,68,68,0.65)]",
    activeRow: "bg-red-500/[0.12] dark:bg-red-400/[0.12]",
    rail: "bg-red-400",
    activeText: "text-red-700 dark:text-red-300",
  },
  cyan: {
    icon: "text-cyan-600 dark:text-cyan-400",
    tile: "from-cyan-400/25 to-cyan-600/10 ring-cyan-500/25",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(6,182,212,0.65)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(6,182,212,0.65)]",
    activeRow: "bg-cyan-500/[0.12] dark:bg-cyan-400/[0.12]",
    rail: "bg-cyan-400",
    activeText: "text-cyan-700 dark:text-cyan-300",
  },
  indigo: {
    icon: "text-indigo-600 dark:text-indigo-400",
    tile: "from-indigo-400/25 to-indigo-600/10 ring-indigo-500/25",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(99,102,241,0.65)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(99,102,241,0.65)]",
    activeRow: "bg-indigo-500/[0.12] dark:bg-indigo-400/[0.12]",
    rail: "bg-indigo-400",
    activeText: "text-indigo-700 dark:text-indigo-300",
  },
  blue: {
    icon: "text-blue-600 dark:text-blue-400",
    tile: "from-blue-400/25 to-blue-600/10 ring-blue-500/25",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(59,130,246,0.65)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(59,130,246,0.65)]",
    activeRow: "bg-blue-500/[0.12] dark:bg-blue-400/[0.12]",
    rail: "bg-blue-400",
    activeText: "text-blue-700 dark:text-blue-300",
  },
  slate: {
    icon: "text-slate-500 dark:text-slate-400",
    tile: "from-slate-300/30 to-slate-500/10 ring-slate-400/30",
    glow: "group-hover:drop-shadow-[0_0_12px_rgba(148,163,184,0.7)]",
    activeGlow: "drop-shadow-[0_0_12px_rgba(148,163,184,0.7)]",
    activeRow: "bg-slate-500/[0.12] dark:bg-slate-400/[0.12]",
    rail: "bg-slate-400",
    activeText: "text-slate-700 dark:text-slate-200",
  },
} satisfies Record<string, NavHue>;

type HueName = keyof typeof HUES;

/** Onboarding tour anchors (components/onboarding/OnboardingTour.tsx) on desktop. */
const TOUR_TARGETS: Record<string, string | undefined> = { evaluation: "exam", assistant: "chat" };

/** Lab tools get their sidebar identity here (LAB_TOOLS' own tints serve the Studio cards). */
const LAB_HUES: Record<string, HueName> = { "case-simulator": "lime", matrix: "emerald", mindmap: "purple" };

type NavEntry = {
  id: string;
  icon: LucideIcon;
  hue: HueName;
  /** Small glowing "NEW" pill after the label (a dot on the icon chip in rail mode). */
  badge?: "new";
} & ({ labelKey: CockpitKey } | { label: Record<Language, string> }) &
  ({ href: string; isActive?: (pathname: string, tab: string | null) => boolean } | { launch: LauncherTarget });

interface NavSection {
  titleKey: CockpitKey;
  items: NavEntry[];
}

const SECTIONS: NavSection[] = [
  {
    titleKey: "sectionCockpit",
    items: [
      {
        id: "dashboard",
        labelKey: "navDashboard",
        icon: LayoutDashboard,
        href: "/dashboard",
        hue: "teal",
        // Also lit inside the course workspaces reached FROM the dashboard (module, audio).
        isActive: (p) => p === "/dashboard" || p.startsWith("/dashboard/module/") || p.startsWith("/dashboard/workspace/"),
      },
      { id: "assistant", labelKey: "navAssistant", icon: Sparkles, href: "/dashboard/assistant", hue: "fuchsia" },
      { id: "evaluation", labelKey: "navEvaluation", icon: FileQuestion, launch: { kind: "exam" }, hue: "orange" },
      {
        id: "atlas",
        label: { fr: "Atlas Zoom", en: "Atlas Zoom" },
        icon: Microscope,
        href: "/dashboard/atlas",
        hue: "rose",
        badge: "new",
        isActive: (p) => p.startsWith("/dashboard/atlas"),
      },
    ],
  },
  {
    titleKey: "sectionLab",
    items: [
      ...LAB_TOOLS.map<NavEntry>((tool) => ({
        id: `lab-${tool.id}`,
        labelKey: `lab_${tool.id}` as CockpitKey,
        icon: tool.icon,
        hue: LAB_HUES[tool.id] ?? "slate",
        launch: { kind: "lab", tool: tool.id },
      })),
      // Held back for V2 (lib/feature-flags.ts).
      ...(AUDIO_SMART_NOTES_ENABLED ? [{ id: "audio", labelKey: "navAudio", icon: Mic, href: AUDIO_SMART_NOTES_PAGE, hue: "rose" } satisfies NavEntry] : []),
    ],
  },
  {
    titleKey: "sectionRevision",
    items: [
      {
        id: "flashcards",
        labelKey: "navFlashcards",
        icon: Brain,
        href: "/dashboard/study?tab=flashcards",
        hue: "amber",
        isActive: (p, tab) => p === "/dashboard/study" && tab !== "session",
      },
      {
        id: "pomodoro",
        labelKey: "navPomodoro",
        icon: Timer,
        href: "/dashboard/study?tab=session",
        hue: "red",
        isActive: (p, tab) => p === "/dashboard/study" && tab === "session",
      },
      { id: "todo", labelKey: "navTodo", icon: ListTodo, href: "/dashboard/todo", hue: "cyan" },
      { id: "notes", labelKey: "navNotes", icon: NotebookPen, href: "/dashboard/notes", hue: "indigo" },
    ],
  },
  ...(STUDY_GROUPS_ENABLED
    ? [
        {
          titleKey: "sectionCommunity",
          items: [{ id: "groups", labelKey: "navGroups", icon: Users, href: "/dashboard/groups", hue: "blue", isActive: (p) => p.startsWith("/dashboard/groups") }],
        } satisfies NavSection,
      ]
    : []),
];

/** The founder's entry to /admin — rendered only when the server said this account is an admin (useAuth().isAdmin). */
const ADMIN_ENTRY: NavEntry = { id: "admin", label: { fr: "Admin", en: "Admin" }, icon: ShieldCheck, hue: "amber", href: "/admin", isActive: (p) => p.startsWith("/admin") };

function NavSections({ collapsed, pathname, tab, language }: { collapsed: boolean; pathname: string; tab: string | null; language: Language }) {
  return (
    <>
      {SECTIONS.map((section) => (
        <div key={section.titleKey}>
          {collapsed ? (
            <div aria-hidden className="mx-auto mb-1.5 h-px w-6 bg-border/70" />
          ) : (
            <p className="mb-1 px-3 text-[10px] font-bold uppercase leading-4 tracking-[0.14em] text-muted-foreground/80">{tCockpit(section.titleKey, language)}</p>
          )}
          <div className="space-y-0.5">
            {section.items.map((entry) => (
              <NavRow key={entry.id} entry={entry} collapsed={collapsed} pathname={pathname} tab={tab} language={language} />
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

/** Reads ?tab= (Flashcards vs Pomodoro highlight). Behind Suspense: useSearchParams in a shared layout would otherwise opt every page out of static rendering. */
function NavSectionsWithTab(props: { collapsed: boolean; pathname: string; language: Language }) {
  const currentTab = useSearchParams().get("tab");
  const intent = useRouteIntent();
  const tab = intent ? new URLSearchParams(intent.href.split("?")[1] ?? "").get("tab") : currentTab;
  return <NavSections {...props} tab={tab} />;
}

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Where the active mark stood when its row went out (viewport y), and when: the row that lights up in the same update takes it over. */
let leftMark: { top: number; at: number } | null = null;

/**
 * The active row's mark: its tint and the accent rail in the feature's own
 * color (the "border-l-4" of the active route). When another row lights up,
 * the mark glides over to it from where it was — on the compositor (Web
 * Animations API), so it keeps its frame rate while the new page mounts.
 */
function ActiveMark({ hue }: { hue: NavHue }) {
  const ref = useRef<HTMLSpanElement>(null);
  useIsomorphicLayoutEffect(() => {
    const mark = ref.current;
    // Phones and tablets never show the sidebar: nothing to measure there.
    if (!mark || !window.matchMedia("(min-width: 1024px)").matches) return;
    const from = leftMark;
    leftMark = null;
    if (from && performance.now() - from.at < 100 && typeof mark.animate === "function") {
      const distance = from.top - mark.getBoundingClientRect().top;
      if (distance) mark.animate([{ translate: `0 ${distance}px` }, { translate: "0 0" }], { duration: 340, easing: EASE_GLIDE });
    }
    return () => {
      leftMark = { top: mark.getBoundingClientRect().top, at: performance.now() };
    };
  }, []);
  return (
    <span ref={ref} aria-hidden className="absolute inset-0">
      <span className={cn("absolute inset-0 rounded-xl", hue.activeRow)} />
      <span className={cn("absolute inset-y-0 left-0 my-auto h-6 w-1 rounded-full shadow-[0_0_10px_currentColor]", hue.rail, hue.activeText)} />
    </span>
  );
}

function NavRow({ entry, collapsed, pathname, tab, language }: { entry: NavEntry; collapsed: boolean; pathname: string; tab: string | null; language: Language }) {
  const openLauncher = useCockpitUi((state) => state.openLauncher);
  const label = "labelKey" in entry ? tCockpit(entry.labelKey, language) : entry.label[language];
  const Icon = entry.icon;
  const isActive = "href" in entry ? (entry.isActive ? entry.isActive(pathname, tab) : pathname === entry.href) : false;
  const hue = HUES[entry.hue];

  const className = cn(
    // Vertical padding follows the window height (2-6px): every row fits on a laptop screen without a scrollbar.
    "group relative flex w-full items-center gap-3 rounded-xl py-[clamp(0.125rem,0.55vh,0.375rem)] text-[13px] transition-all duration-200 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    collapsed ? "justify-center px-0" : "px-2.5",
    isActive
      ? cn("font-semibold", hue.activeText)
      : "font-medium text-muted-foreground hover:bg-white/50 hover:text-foreground dark:hover:bg-white/5"
  );

  const inner = (
    <>
      {isActive && <ActiveMark hue={hue} />}
      {/* 3D icon chip: gradient body + inner top highlight + ring; on hover a gentle swell and a colored aura (no lift or tilt chasing the cursor).
          24-32px, following the window height like the row padding. */}
      <span
        className={cn(
          "relative z-10 flex h-[clamp(1.5rem,3.6vh,2rem)] w-[clamp(1.5rem,3.6vh,2rem)] shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br ring-1 ring-inset",
          "shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_10px_-4px_rgba(0,0,0,0.35)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_6px_14px_-6px_rgba(0,0,0,0.8)]",
          "transition-[transform,filter] duration-200 ease-out group-hover:scale-[1.06] motion-reduce:transform-none",
          hue.tile,
          hue.glow,
          isActive && cn("scale-105", hue.activeGlow)
        )}
      >
        <Icon className={cn("h-[17px] w-[17px]", hue.icon)} strokeWidth={2.2} />
        {entry.badge === "new" && collapsed && (
          <span aria-hidden className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.9)] ring-2 ring-white dark:ring-slate-900" />
        )}
      </span>
      {!collapsed && <span className="relative z-10 truncate">{label}</span>}
      {entry.badge === "new" && !collapsed && (
        <span className="nav-new-pill relative z-10 ml-auto shrink-0 rounded-full bg-gradient-to-r from-rose-500 to-fuchsia-500 px-1.5 text-[9px] font-black uppercase leading-4 tracking-[0.12em] text-white shadow-[0_0_10px_rgba(244,63,94,0.55)] motion-safe:animate-[pulse_3s_ease-in-out_3]">
          New
        </span>
      )}
    </>
  );

  const control =
    "href" in entry ? (
      <Link href={entry.href} prefetch aria-current={isActive ? "page" : undefined} aria-label={collapsed ? label : undefined} data-tour={TOUR_TARGETS[entry.id]} className={className}>
        {inner}
      </Link>
    ) : (
      <button type="button" onClick={() => openLauncher(entry.launch)} aria-label={collapsed ? label : undefined} data-tour={TOUR_TARGETS[entry.id]} className={className}>
        {inner}
      </button>
    );

  if (!collapsed) return control;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{control}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Monthly AI-generation quota (subscriptions.generations_used vs the effective plan's cap). */
function QuotaGauge({ collapsed, language }: { collapsed: boolean; language: Language }) {
  const plan = useCockpitStore((state) => state.overview?.plan ?? null);
  if (!plan) {
    return collapsed ? null : <div className="h-[54px] animate-pulse rounded-xl bg-white/30 dark:bg-white/5" />;
  }
  const unlimited = plan.unlimitedThisPeriod;
  const pct = unlimited || plan.generationsCap <= 0 ? 0 : Math.min(100, Math.round((plan.generationsUsed / plan.generationsCap) * 100));
  const remaining = Math.max(0, plan.generationsCap - plan.generationsUsed);
  const tone = pct >= 90 ? "from-rose-500 to-orange-500" : pct >= 70 ? "from-amber-500 to-orange-400" : "from-primary-500 to-violet-500";

  if (collapsed) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Link href="/dashboard/billing" className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl hover:bg-white/50 dark:hover:bg-white/5" aria-label={tCockpit("quotaTitle", language)}>
            <svg viewBox="0 0 36 36" className="h-8 w-8 -rotate-90">
              <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" className="stroke-muted" />
              <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" strokeLinecap="round" className={pct >= 90 ? "stroke-rose-500" : "stroke-primary-500"} strokeDasharray={`${unlimited ? 94 : (pct / 100) * 94} 94`} />
            </svg>
          </Link>
        </TooltipTrigger>
        <TooltipContent side="right">
          {unlimited ? tCockpit("quotaUnlimited", language) : tCockpit("quotaRemaining", language).replace("{n}", String(remaining)).replace("{cap}", String(plan.generationsCap))}
        </TooltipContent>
      </Tooltip>
    );
  }

  return (
    <Link href="/dashboard/billing" className="block rounded-xl border border-white/30 bg-white/30 px-2.5 py-2 transition-colors hover:bg-white/50 dark:border-white/5 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]">
      <div className="mb-1 flex items-center justify-between text-[11px]">
        <span className="font-semibold text-foreground">{tCockpit("quotaTitle", language)}</span>
        <span className="font-medium text-muted-foreground">{plan.label}</span>
      </div>
      {unlimited ? (
        <p className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
          <InfinityIcon className="h-3.5 w-3.5" />
          {tCockpit("quotaUnlimited", language)}
        </p>
      ) : (
        <>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <motion.div className={cn("h-full rounded-full bg-gradient-to-r", tone)} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.6, ease: "easeOut" }} />
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {tCockpit("quotaUsed", language).replace("{used}", String(plan.generationsUsed)).replace("{cap}", String(plan.generationsCap))}
          </p>
        </>
      )}
    </Link>
  );
}

/** Real sync state of the dashboard data (last successful /api/dashboard/overview, online/offline). Click = sync now. */
function SyncStatus({ collapsed, language }: { collapsed: boolean; language: Language }) {
  const status = useCockpitStore((state) => state.status);
  const lastSyncedAt = useCockpitStore((state) => state.lastSyncedAt);
  const refresh = useCockpitStore((state) => state.refresh);

  const Icon = status === "offline" ? CloudOff : status === "syncing" ? LoaderCircle : Cloud;
  const tone = status === "offline" ? "text-slate-400" : status === "error" ? "text-amber-500" : "text-emerald-500";
  const label =
    status === "offline"
      ? tCockpit("syncOffline", language)
      : status === "syncing"
        ? tCockpit("syncing", language)
        : status === "error"
          ? tCockpit("syncError", language)
          : lastSyncedAt
            ? tCockpit("syncedAt", language).replace("{time}", dateText(new Date(lastSyncedAt), language === "fr" ? "fr-FR" : "en-GB", { hour: "2-digit", minute: "2-digit" }))
            : tCockpit("syncIdle", language);

  const button = (
    <button
      type="button"
      onClick={() => void refresh({ force: true })}
      aria-label={label}
      className={cn(
        "flex items-center gap-2 rounded-lg py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground",
        // Shares its row with the rail toggle (Sidebar below).
        collapsed ? "mx-auto justify-center px-2" : "min-w-0 flex-1 px-2"
      )}
    >
      <Icon className={cn("h-3.5 w-3.5 shrink-0", tone, status === "syncing" && "animate-spin")} />
      {!collapsed && <span className="truncate">{label}</span>}
    </button>
  );
  if (!collapsed) return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * "Medical Cockpit 3.0" — desktop-only floating glass sidebar (lg+); mobile
 * uses MobileBottomNav. Thematic sections (Cockpit / Lab / Révision /
 * Communauté — Abonnement & Paramètres live in the top bar's account menu,
 * never as nav rows), an icon-only rail mode remembered per device, and
 * live widgets at the bottom (AI quota, data sync). Sized to the window
 * height, so it never needs a scrollbar on a laptop screen. Lab tools and the
 * evaluation entry open the course/module picker (LabLauncher), since they
 * work on a specific course.
 */
export function Sidebar() {
  // The row the student just clicked lights up on the click itself (route intent, lib/motion.ts), not once its page has loaded.
  const intent = useRouteIntent();
  const currentPathname = usePathname();
  const pathname = intent?.pathname ?? currentPathname;
  const { isDesktopSidebarOpen, isRailCollapsed, toggleRail } = useSidebarState();
  const { language } = useLanguage();
  const { isAdmin } = useAuth();
  const collapsed = isRailCollapsed;

  const width = collapsed ? "w-[4.5rem]" : "w-64";

  return (
    <aside className={cn("hidden h-full shrink-0 transition-[width] duration-300 ease-out lg:block", isDesktopSidebarOpen ? width : "w-0")}>
      <div className={cn("h-full overflow-hidden transition-[width,opacity] duration-300 ease-out", width, !isDesktopSidebarOpen && "opacity-0")}>
        <div className={cn("glass-panel shadow-glass dark:shadow-glass-dark flex h-full flex-col rounded-3xl transition-[width] duration-300 ease-out", width)}>
          {/* Fits the window instead of scrolling: the header, the logo, the
              rows (NavRow) and the gaps all follow the window height between a
              compact size (short laptop screens) and the full one (1080p and up). */}
          <div className={cn("flex shrink-0 items-center", collapsed ? "h-[clamp(3.25rem,9vh,5rem)] justify-center" : "h-[clamp(3.25rem,9vh,6rem)] px-5")}>
            {collapsed ? <AnimatedBrandMark size="sm" /> : <Logo size="lg" markClassName="h-[clamp(2.5rem,7vh,5rem)] w-[clamp(2.5rem,7vh,5rem)]" />}
          </div>

          {/* On a window too short for everything the list still scrolls (wheel, touch, keyboard), with no scrollbar track drawn. */}
          <nav className="min-h-0 flex-1 space-y-[clamp(0.375rem,1.6vh,1rem)] overflow-y-auto overflow-x-hidden px-3 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Navigation principale">
            <Suspense fallback={<NavSections collapsed={collapsed} pathname={pathname} tab={null} language={language} />}>
              <NavSectionsWithTab collapsed={collapsed} pathname={pathname} language={language} />
            </Suspense>
            {isAdmin ? (
              <div>
                {collapsed ? (
                  <div aria-hidden className="mx-auto mb-1.5 h-px w-6 bg-border/70" />
                ) : (
                  <p className="mb-1 px-3 text-[10px] font-bold uppercase leading-4 tracking-[0.14em] text-muted-foreground/80">Administration</p>
                )}
                <NavRow entry={ADMIN_ENTRY} collapsed={collapsed} pathname={pathname} tab={null} language={language} />
              </div>
            ) : null}
          </nav>

          <div className="shrink-0 space-y-1.5 border-t border-white/20 p-[clamp(0.5rem,1.4vh,0.75rem)] dark:border-white/5">
            {/* « Installer l'application » (components/pwa/InstallAppEntry.tsx); gone once MedArt runs as the app. */}
            <InstallAppSidebarEntry collapsed={collapsed} />
            <QuotaGauge collapsed={collapsed} language={language} />

            {/* The sync state and the rail toggle share one row — no near-empty row left at
                the bottom. The account (photo, Abonnement, Paramètres, Déconnexion) lives in the top bar's menu. */}
            <div className={cn("flex items-center gap-1", collapsed && "flex-col")}>
              <SyncStatus collapsed={collapsed} language={language} />
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={toggleRail}
                    aria-label={collapsed ? tCockpit("expandSidebar", language) : tCockpit("collapseSidebar", language)}
                    aria-expanded={!collapsed}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-all duration-200 hover:bg-white/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/5"
                  >
                    {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">{collapsed ? tCockpit("expandSidebar", language) : tCockpit("collapseSidebar", language)}</TooltipContent>
              </Tooltip>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
