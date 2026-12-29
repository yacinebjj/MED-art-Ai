"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Activity, ArrowLeft, Banknote, CreditCard, LayoutDashboard, LifeBuoy, Radar, RefreshCw, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { TabSkeleton, invalidateAdminData, useAdminData } from "@/components/admin/ui";
import type { SupportSummary } from "@/lib/support";

// Each tab is its own chunk, fetched only when opened: the console's first load stays light.
const OverviewTab = dynamic(() => import("@/components/admin/OverviewTab"), { loading: () => <TabSkeleton /> });
const StudentsTab = dynamic(() => import("@/components/admin/StudentsTab"), { loading: () => <TabSkeleton /> });
const PaymentsTab = dynamic(() => import("@/components/admin/PaymentsTab"), { loading: () => <TabSkeleton /> });
const BaridiMobTab = dynamic(() => import("@/components/admin/BaridiMobTab"), { loading: () => <TabSkeleton /> });
const SupportTab = dynamic(() => import("@/components/admin/SupportTab"), { loading: () => <TabSkeleton /> });
const LiveTab = dynamic(() => import("@/components/admin/LiveTab"), { loading: () => <TabSkeleton /> });
const MilitaryTab = dynamic(() => import("@/components/admin/MilitaryTab"), { loading: () => <TabSkeleton /> });
const ToolsTab = dynamic(() => import("@/components/admin/ToolsTab"), { loading: () => <TabSkeleton /> });
const StudentDrawer = dynamic(() => import("@/components/admin/StudentDrawer"));

const TABS = [
  { id: "vue", label: "Vue", title: "Vue d'ensemble", icon: LayoutDashboard },
  { id: "etudiants", label: "Étudiants", title: "Étudiants", icon: Users },
  { id: "paiements", label: "Paiements", title: "Paiements & abonnements", icon: CreditCard },
  { id: "baridimob", label: "BaridiMob", title: "Reçus BaridiMob", icon: Banknote },
  { id: "support", label: "Support", title: "Support & Avis", icon: LifeBuoy },
  { id: "live", label: "Live", title: "Fil en direct", icon: Activity },
  { id: "military", label: "AI military chat", title: "AI military chat", icon: ShieldAlert },
  { id: "outils", label: "Outils", title: "Outils fondateur", icon: Radar },
] as const;

export type AdminTab = (typeof TABS)[number]["id"];

interface BaridiSummary {
  success: boolean;
  available: boolean;
  pending: number;
  suspicious: number;
}

/** Small counter on the BaridiMob nav entry: red when a receipt to process looks suspicious. */
function NavCount({ summary, compact }: { summary: BaridiSummary | null; compact?: boolean }) {
  if (!summary?.available || summary.pending <= 0) return null;
  const alert = summary.suspicious > 0;
  const label = `${summary.pending} reçu${summary.pending > 1 ? "s" : ""} à traiter${alert ? `, dont ${summary.suspicious} suspect${summary.suspicious > 1 ? "s" : ""}` : ""}`;
  return <NavBadge count={summary.pending} label={label} alert={alert} compact={compact} />;
}

function NavBadge({ count, label, alert, compact, most = 99 }: { count: number; label: string; alert: boolean; compact?: boolean; most?: number }) {
  return (
    <span
      title={label}
      aria-label={label}
      className={cn(
        "inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold leading-5 tabular-nums text-white",
        alert ? "bg-red-600" : "bg-amber-500",
        compact ? "absolute -top-1.5 left-1/2 ml-1.5 min-w-[18px] px-1 text-[10px] leading-[18px] ring-2 ring-background" : "ml-auto"
      )}
    >
      {count > most ? `${most}+` : count}
    </span>
  );
}

export interface TabProps {
  onOpenStudent: (id: string) => void;
  onGo: (tab: AdminTab, sub?: string) => void;
  sub: string | null;
}

export function AdminConsole() {
  const [tab, setTab] = useState<AdminTab>("vue");
  const [sub, setSub] = useState<string | null>(null);
  const [studentId, setStudentId] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initial = params.get("tab");
    if (TABS.some((t) => t.id === initial)) setTab(initial as AdminTab);
    setSub(params.get("sub"));
  }, []);

  const go = useCallback((next: AdminTab, nextSub?: string) => {
    setTab(next);
    setSub(nextSub ?? null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", next);
      if (nextSub) url.searchParams.set("sub", nextSub);
      else url.searchParams.delete("sub");
      window.history.replaceState(window.history.state, "", url);
    } catch {
      // URL sync is a convenience only
    }
    window.scrollTo({ top: 0 });
  }, []);

  const refresh = useCallback(() => {
    invalidateAdminData();
    setGeneration((g) => g + 1);
  }, []);

  // Two head-count queries, refreshed every minute while the console is visible.
  const { data: baridi } = useAdminData<BaridiSummary>("/api/admin/baridimob?summary=1", { maxAgeMs: 30_000, pollMs: 60_000 });
  // Open critical alerts of « AI military chat »: seen from every tab.
  const { data: military } = useAdminData<{ critical: number }>("/api/admin/military?summary=1", { maxAgeMs: 30_000, pollMs: 60_000 });
  const critical = military?.critical ?? 0;
  // Messages of « Support & Avis » nobody has taken yet.
  const { data: support } = useAdminData<SupportSummary>("/api/admin/support?summary=1", { maxAgeMs: 30_000, pollMs: 60_000 });
  const fresh = support?.fresh ?? 0;
  const freshLabel = `${fresh} ${fresh > 1 ? "nouveaux messages" : "nouveau message"}`;

  const current = TABS.find((t) => t.id === tab) ?? TABS[0];
  const props: TabProps = { onOpenStudent: setStudentId, onGo: go, sub };

  return (
    <div className="min-h-dvh overflow-x-clip lg:flex">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-border/70 bg-card/60 px-3 py-5 lg:flex">
        <div className="flex items-center gap-2.5 px-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-600 text-white">
            <ShieldCheck className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-tight">MedArt AI</p>
            <p className="text-xs text-muted-foreground">Centre de commandement</p>
          </div>
        </div>
        <nav className="mt-6 flex flex-col gap-1" aria-label="Sections admin">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => go(t.id)}
              aria-current={tab === t.id ? "page" : undefined}
              className={cn(
                "flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors",
                tab === t.id ? "bg-primary-600/10 text-primary-700 dark:text-primary-200" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <t.icon className="h-[18px] w-[18px]" aria-hidden />
              {t.title}
              {t.id === "baridimob" ? <NavCount summary={baridi} /> : null}
              {t.id === "support" && fresh > 0 ? <NavBadge count={fresh} label={freshLabel} alert={false} /> : null}
              {t.id === "military" && critical > 0 ? <NavBadge count={critical} label={`${critical} open critical`} alert /> : null}
            </button>
          ))}
        </nav>
        <Link
          href="/dashboard"
          className="mt-auto flex min-h-[44px] items-center gap-2 rounded-xl px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Retour à l&apos;app
        </Link>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 border-b border-border/60 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:px-6 lg:px-8">
            <Link
              href="/dashboard"
              aria-label="Retour à l'app"
              className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted lg:hidden"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden />
            </Link>
            <div className="min-w-0 flex-1">
              <p className="hidden text-[11px] font-medium uppercase tracking-wider text-muted-foreground sm:block">Administration</p>
              <h1 className="truncate text-base font-semibold sm:text-lg">{current.title}</h1>
            </div>
            <button
              type="button"
              onClick={refresh}
              className="flex h-11 min-w-[44px] items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted active:scale-[0.98]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl px-4 pb-[calc(env(safe-area-inset-bottom)+6.5rem)] pt-4 sm:px-6 lg:px-8 lg:pb-12 lg:pt-6">
          <div key={`${tab}:${generation}`} className="min-w-0">
            {tab === "vue" && <OverviewTab {...props} />}
            {tab === "etudiants" && <StudentsTab {...props} />}
            {tab === "paiements" && <PaymentsTab {...props} />}
            {tab === "baridimob" && <BaridiMobTab {...props} />}
            {tab === "support" && <SupportTab {...props} />}
            {tab === "live" && <LiveTab {...props} />}
            {tab === "military" && <MilitaryTab />}
            {tab === "outils" && <ToolsTab {...props} />}
          </div>
        </main>
      </div>

      <nav
        aria-label="Sections admin"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto flex max-w-xl justify-between">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => go(t.id)}
              aria-current={tab === t.id ? "page" : undefined}
              className={cn(
                // Eight labels side by side: sizes in rem, which the phone type scale (app/globals.css) leaves alone.
                "flex min-h-[58px] min-w-0 flex-auto flex-col items-center justify-center gap-1 text-center text-[0.65rem] font-medium leading-none tracking-tight transition-colors active:scale-95 min-[390px]:text-[0.6875rem] min-[412px]:text-[0.75rem] md:text-[0.6875rem] max-[359px]:tracking-[-0.06em]",
                tab === t.id ? "text-primary-600 dark:text-primary-300" : "text-muted-foreground"
              )}
            >
              <span className="relative">
                <t.icon className="h-[22px] w-[22px]" aria-hidden />
                {t.id === "baridimob" ? <NavCount summary={baridi} compact /> : null}
                {t.id === "support" && fresh > 0 ? <NavBadge count={fresh} label={freshLabel} alert={false} compact most={9} /> : null}
                {t.id === "military" && critical > 0 ? <NavBadge count={critical} label={`${critical} open critical`} alert compact /> : null}
              </span>
              {t.id === "military" ? <span className="w-min whitespace-nowrap">AI military<br />chat</span> : t.label}
            </button>
          ))}
        </div>
      </nav>

      {studentId ? <StudentDrawer id={studentId} onClose={() => setStudentId(null)} /> : null}
    </div>
  );
}
