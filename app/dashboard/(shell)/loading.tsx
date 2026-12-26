"use client";

import { usePathname } from "next/navigation";
import { DashboardSkeleton } from "@/components/dashboard/os/DashboardSkeleton";

/**
 * Loading boundary for every page INSIDE the dashboard shell (dashboard,
 * assistant, study, to-do, groups, notes, billing, settings).
 *
 * app/dashboard/loading.tsx sits ABOVE app/dashboard/(shell)/layout.tsx, so
 * it only covers jumps between top-level segments (shell → module workspace,
 * audio workspace…). A navigation between two shell pages changes a segment
 * BELOW the shell layout, where there was no boundary at all: React kept the
 * old page on screen until the new route's code and payload had fully
 * arrived — the "click, nothing happens" stall. With this file the Sidebar
 * and Topbar stay put and the content area switches to a skeleton on the
 * very next frame.
 *
 * `route-pending` (app/globals.css): the skeleton only fades in after a
 * beat, so a page that lands quickly goes straight from the old page to its
 * own entrance, without a skeleton flashing in between.
 *
 * The home's skeleton is the home's only: shown for every page, it read as
 * « Tableau de bord » still being there under another page's title.
 */
export default function ShellLoading() {
  const pathname = usePathname();
  // The Copilot opens on its own empty canvas, already painted by the shell.
  if (pathname === "/dashboard/assistant") {
    return (
      <span className="sr-only" role="status">
        Chargement…
      </span>
    );
  }
  return (
    <div className="route-pending">
      <DashboardSkeleton variant={pathname === "/dashboard" ? "page" : "compact"} />
    </div>
  );
}
