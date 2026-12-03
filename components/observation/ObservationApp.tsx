"use client";

import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { FolderClock, Trash2, X } from "./icons";
import { useAuth } from "@/providers/AuthProvider";
import { findTerrain, type Terrain } from "@/lib/observation/terrains";
import { cn } from "@/lib/utils";
import { FAMILY_STYLE } from "./families";
import { TerrainPicker } from "./TerrainPicker";
import { deleteSaved, draftTerrains, readSaved, type SavedObservation } from "./storage";

/**
 * Observation médicale — the page's one client component. The terrain
 * picker is part of the route's own chunk; the workspace (templates, form,
 * generation, exports) and the saved-observation reader are one separate
 * chunk (views.ts), fetched when the picker goes idle or a tile is touched —
 * never by the dashboard.
 *
 * Each step is a real history entry (?terrain=…, &vue=observation,
 * ?archive=…): the phone's back button walks back through them. Next's
 * router keeps the URL in sync and restores (without refetching) on
 * popstate; this component only follows the location.
 */

export type ObsView =
  | { kind: "picker" }
  | { kind: "notes"; terrainId: string }
  | { kind: "result"; terrainId: string }
  | { kind: "saved"; savedId: string };

const loadViews = () => import("./views");
const Workspace = lazy(() => loadViews().then((views) => ({ default: views.Workspace })));
const SavedView = lazy(() => loadViews().then((views) => ({ default: views.SavedView })));

function urlFor(view: ObsView): string {
  const base = window.location.pathname;
  switch (view.kind) {
    case "picker":
      return base;
    case "notes":
      return `${base}?terrain=${encodeURIComponent(view.terrainId)}`;
    case "result":
      return `${base}?terrain=${encodeURIComponent(view.terrainId)}&vue=observation`;
    case "saved":
      return `${base}?archive=${encodeURIComponent(view.savedId)}`;
  }
}

function viewFromLocation(): ObsView {
  const params = new URLSearchParams(window.location.search);
  const archive = params.get("archive");
  if (archive) return { kind: "saved", savedId: archive };
  const terrain = findTerrain(params.get("terrain"));
  if (!terrain) return { kind: "picker" };
  return params.get("vue") === "observation" ? { kind: "result", terrainId: terrain.id } : { kind: "notes", terrainId: terrain.id };
}

function scrollShellToTop() {
  const main = document.getElementById("main-content");
  if (main) main.scrollTop = 0;
}

/** How many of our own steps lie behind this history entry (0: the page as the student arrived on it). */
function historyDepth(): number {
  const state = window.history.state as { obsDepth?: unknown } | null;
  return typeof state?.obsDepth === "number" ? state.obsDepth : 0;
}

/** The workspace's frame while its chunk arrives: same header, same place — nothing jumps when it lands. */
export function WorkspaceSkeleton({ terrain }: { terrain: Terrain | null }) {
  const style = terrain ? FAMILY_STYLE[terrain.family] : null;
  return (
    <div aria-busy="true" className="mx-auto max-w-6xl">
      <div className="sticky top-[var(--topbar-clearance)] z-30 -mx-3 border-b border-black/5 bg-background/85 px-3 backdrop-blur-xl dark:border-white/5 sm:mx-0 sm:rounded-2xl sm:border">
        <div className="flex h-16 items-center gap-3">
          <span className="h-10 w-10 shrink-0 rounded-xl bg-black/5 dark:bg-white/10" />
          <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-sm font-black text-white", style?.gradient ?? "from-slate-400 to-slate-500")}>
            {terrain?.symbol ?? ""}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-foreground">{terrain?.name ?? "Observation"}</p>
            <p className="text-[11px] text-muted-foreground">Préparation du formulaire…</p>
          </div>
          <span className="h-10 w-24 rounded-xl bg-black/5 dark:bg-white/10 sm:w-40" />
        </div>
        <div className="flex h-11 items-center gap-2 overflow-hidden lg:hidden">
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className="h-8 w-24 shrink-0 rounded-full bg-black/5 dark:bg-white/10" />
          ))}
        </div>
      </div>
      <div className="mt-4 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-6">
        <div className="glass-card hidden h-[28rem] animate-pulse rounded-3xl motion-reduce:animate-none lg:block" />
        <div className="space-y-4">
          {[0, 1, 2].map((index) => (
            <div key={index} className="glass-card h-56 animate-pulse rounded-3xl motion-reduce:animate-none" />
          ))}
        </div>
      </div>
    </div>
  );
}

function HistorySheet({
  open,
  saved,
  onClose,
  onOpen,
  onDelete,
}: {
  open: boolean;
  saved: SavedObservation[];
  onClose: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="obs-history-title">
      <button type="button" aria-label="Fermer" className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative flex max-h-[85vh] w-full max-w-lg supports-[height:100dvh]:max-h-[85dvh] flex-col rounded-t-3xl bg-background shadow-2xl sm:rounded-3xl">
        <div className="flex items-center gap-3 border-b border-black/5 p-4 dark:border-white/10">
          <FolderClock className="h-5 w-5 text-primary-500" />
          <h2 id="obs-history-title" className="flex-1 text-base font-bold text-foreground">
            Mes observations
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Fermer" className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto overscroll-contain p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {saved.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">Les observations que tu génères s&apos;enregistrent ici, sur cet appareil.</p>
          ) : (
            <ul className="space-y-2">
              {saved.map((item) => {
                const terrain = findTerrain(item.terrainId);
                const style = terrain ? FAMILY_STYLE[terrain.family] : null;
                return (
                  <li key={item.id} className="flex items-center gap-2 rounded-2xl border border-black/5 p-2 dark:border-white/10">
                    <button type="button" onClick={() => onOpen(item.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1 text-left hover:bg-black/[0.03] dark:hover:bg-white/5">
                      <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-sm font-black text-white", style?.gradient ?? "from-slate-400 to-slate-500")}>
                        {terrain?.symbol ?? "?"}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-foreground">{item.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {terrain?.name ?? "Terrain"} · {new Date(item.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      aria-label={`Supprimer l'observation ${item.title}`}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-red-500/10 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

export function ObservationApp({ initialTerrainId, initialArchiveId = null }: { initialTerrainId: string | null; initialArchiveId?: string | null }) {
  const { user } = useAuth() ?? {};
  const userId = user?.id ?? null;
  // The same precedence as viewFromLocation(): the server renders the frame the client will keep.
  const [view, setView] = useState<ObsView>(() =>
    initialArchiveId ? { kind: "saved", savedId: initialArchiveId } : initialTerrainId ? { kind: "notes", terrainId: initialTerrainId } : { kind: "picker" }
  );
  // The lazy chunks render on the client only: the server's HTML (and the
  // hydrating render) show the skeleton, then the real workspace takes its place.
  const [mounted, setMounted] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, number>>({});
  const [saved, setSaved] = useState<SavedObservation[] | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  // A back step is in flight until the browser's popstate: a double tap must not walk back two entries.
  const backPending = useRef(false);

  useEffect(() => {
    setMounted(true);
    setView(viewFromLocation());
    const onPop = () => {
      backPending.current = false;
      setView(viewFromLocation());
      scrollShellToTop();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Drafts and saved observations live on this device, per student.
  const refreshLocal = useCallback(() => {
    if (!userId) return;
    setDrafts(draftTerrains(userId));
    setSaved(readSaved(userId));
  }, [userId]);
  useEffect(() => {
    if (view.kind === "picker") refreshLocal();
  }, [view.kind, refreshLocal]);

  // Once the picker has painted and the main thread is free, fetch the views chunk: a tap then opens it at once.
  const warmed = useRef(false);
  const warm = useCallback(() => {
    if (warmed.current) return;
    warmed.current = true;
    // A failed prefetch (offline) is retried by React.lazy when the view is actually needed.
    loadViews().catch(() => {
      warmed.current = false;
    });
  }, []);
  useEffect(() => {
    if (!mounted || view.kind !== "picker") return;
    // Safari has no requestIdleCallback: a plain timer there.
    const idle = typeof window.requestIdleCallback === "function";
    const handle = idle ? window.requestIdleCallback(warm, { timeout: 4000 }) : window.setTimeout(warm, 2500);
    return () => {
      if (idle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, [mounted, view.kind, warm]);

  // Next's router copies its own bookkeeping into these entries (Next 14
  // patches pushState/replaceState) and restores them on popstate without
  // refetching the page; obsDepth lets the in-page back buttons walk back
  // the same history the phone's back button does.
  const navigate = useCallback((next: ObsView, mode: "push" | "replace" = "push") => {
    const url = urlFor(next);
    const depth = historyDepth();
    if (mode === "push") window.history.pushState({ obsDepth: depth + 1 }, "", url);
    else window.history.replaceState({ obsDepth: depth }, "", url);
    setView(next);
    scrollShellToTop();
  }, []);

  const goBack = useCallback(
    (fallback: ObsView) => {
      if (historyDepth() > 0) {
        if (backPending.current) return;
        backPending.current = true;
        // Never stuck: should the step not happen (no popstate), the button works again.
        window.setTimeout(() => {
          backPending.current = false;
        }, 1000);
        window.history.back();
      } else navigate(fallback, "replace");
    },
    [navigate]
  );

  const openSaved = useCallback(
    (savedId: string) => {
      setHistoryOpen(false);
      navigate({ kind: "saved", savedId });
    },
    [navigate]
  );

  const removeSaved = useCallback(
    (id: string) => {
      if (!userId) return;
      setSaved(deleteSaved(userId, id));
    },
    [userId]
  );

  const closeHistory = useCallback(() => setHistoryOpen(false), []);

  if (view.kind === "picker") {
    return (
      <>
        <TerrainPicker
          drafts={drafts}
          savedCount={saved ? saved.length : null}
          onPick={(terrainId) => navigate({ kind: "notes", terrainId })}
          onWarm={warm}
          onOpenHistory={() => {
            refreshLocal();
            setHistoryOpen(true);
          }}
        />
        <HistorySheet open={historyOpen} saved={saved ?? []} onClose={closeHistory} onOpen={openSaved} onDelete={removeSaved} />
      </>
    );
  }

  if (view.kind === "saved") {
    return mounted && userId ? (
      <Suspense fallback={<div className="glass-card mx-auto h-[70vh] max-w-4xl animate-pulse rounded-3xl motion-reduce:animate-none" />}>
        <SavedView key={view.savedId} userId={userId} savedId={view.savedId} onBack={() => goBack({ kind: "picker" })} />
      </Suspense>
    ) : (
      <div className="glass-card mx-auto h-[70vh] max-w-4xl animate-pulse rounded-3xl motion-reduce:animate-none" />
    );
  }

  const terrain = findTerrain(view.terrainId) ?? null;
  const skeleton = <WorkspaceSkeleton terrain={terrain} />;
  if (!mounted || !userId || !terrain) return skeleton;
  return (
    <Suspense fallback={skeleton}>
      <Workspace key={terrain.id} terrainId={terrain.id} userId={userId} showResult={view.kind === "result"} navigate={navigate} goBack={goBack} />
    </Suspense>
  );
}
