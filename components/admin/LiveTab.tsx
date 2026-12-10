"use client";

import { useMemo, useState } from "react";
import type { TabProps } from "@/components/admin/AdminConsole";
import type { ActivityGroup } from "@/lib/activity-kinds";
import type { LiveData } from "@/lib/admin/types";
import { cn } from "@/lib/utils";
import { EmptyState, ErrorBanner, GROUP_TONE, MigrationNotice, Segmented, TabSkeleton, timeAgo, useAdminData, useNow } from "@/components/admin/ui";

type Live = LiveData & { success: true };
type Filter = "all" | "ia" | "billing" | "account" | "course";

const FILTERS: { id: Filter; label: string; groups: ActivityGroup[] }[] = [
  { id: "all", label: "Tout", groups: [] },
  { id: "ia", label: "IA & Copilot", groups: ["ia", "copilot", "exam"] },
  { id: "billing", label: "Paiements", groups: ["billing"] },
  { id: "account", label: "Inscriptions", groups: ["account"] },
  { id: "course", label: "Cours importés", groups: ["course"] },
];

export default function LiveTab({ onOpenStudent }: TabProps) {
  const { data, error, reload } = useAdminData<Live>("/api/admin/live", { maxAgeMs: 10_000, pollMs: 15_000 });
  const now = useNow(20_000);
  const [filter, setFilter] = useState<Filter>("all");

  const items = useMemo(() => {
    const groups = FILTERS.find((f) => f.id === filter)?.groups ?? [];
    return (data?.items ?? []).filter((item) => groups.length === 0 || groups.includes(item.group));
  }, [data, filter]);

  if (!data) return error ? <ErrorBanner message={error} onRetry={reload} /> : <TabSkeleton />;

  return (
    <div className="space-y-4">
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {!data.activityLog ? <MigrationNotice what="les générations IA et les questions Copilot apparaîtront ici en temps réel." /> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<Filter> value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ id: f.id, label: f.label }))} />
        <p className="inline-flex items-center gap-2 text-xs text-muted-foreground">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </span>
          En direct · actualisé toutes les 15 s
        </p>
      </div>

      {items.length === 0 ? (
        <EmptyState>Rien pour l&apos;instant dans ce filtre.</EmptyState>
      ) : (
        <ol className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
          {items.map((item) => (
            <li key={item.id} className="border-b border-border/60 last:border-b-0">
              <button
                type="button"
                disabled={!item.userId}
                onClick={() => item.userId && onOpenStudent(item.userId)}
                className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 active:bg-muted disabled:cursor-default"
              >
                <span className={cn("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full", GROUP_TONE[item.group])} aria-hidden />
                <p className="min-w-0 flex-1 text-sm leading-snug">
                  <span className="font-semibold">{item.who}</span>
                  {item.context ? <span className="text-muted-foreground"> ({item.context})</span> : null} {item.text}
                </p>
                <time dateTime={item.at} className="shrink-0 whitespace-nowrap pt-0.5 text-xs tabular-nums text-muted-foreground">
                  {timeAgo(item.at, now)}
                </time>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
