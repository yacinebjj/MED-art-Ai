"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, FolderClock, Trash2 } from "./icons";
import { findTerrain } from "@/lib/observation/terrains";
import { cn } from "@/lib/utils";
import { fileStemFor } from "./export";
import { FAMILY_STYLE } from "./families";
import { ObservationDocument } from "./ObservationDocument";
import { deleteSaved, findSaved } from "./storage";

/** Observation médicale — an observation from "Mes observations", read back from this device. Its own chunk. */
export default function SavedView({ userId, savedId, onBack }: { userId: string; savedId: string; onBack: () => void }) {
  const [item] = useState(() => findSaved(userId, savedId));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const terrain = item ? findTerrain(item.terrainId) : undefined;
  const style = terrain ? FAMILY_STYLE[terrain.family] : null;

  const meta = useMemo(
    () => ({
      title: item?.title ?? "Observation médicale",
      fileStem: fileStemFor(terrain?.name ?? "Observation", item ? new Date(item.createdAt) : new Date()),
    }),
    [item, terrain]
  );

  useEffect(() => {
    if (!confirmDelete) return;
    const timer = window.setTimeout(() => setConfirmDelete(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmDelete]);

  const header = (
    <div className="sticky top-[var(--topbar-clearance)] z-30 -mx-3 border-b border-black/5 bg-background/85 px-3 backdrop-blur-xl dark:border-white/5 sm:mx-0 sm:rounded-2xl sm:border">
      <div className="flex h-16 items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Revenir aux terrains"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black/5 text-foreground transition-[background-color,transform] active:scale-95 dark:bg-white/10"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <span aria-hidden className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-sm font-black text-white shadow-sm", style?.gradient ?? "from-slate-400 to-slate-500")}>
          {terrain?.symbol ?? <FolderClock className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-foreground">{item?.title ?? "Mes observations"}</p>
          <p className="truncate text-[11px] text-muted-foreground">
            {item
              ? `${terrain?.name ?? "Terrain"} · ${new Date(item.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}`
              : "Sur cet appareil"}
          </p>
        </div>
        {item ? (
          <button
            type="button"
            onClick={() => {
              if (!confirmDelete) {
                setConfirmDelete(true);
                return;
              }
              deleteSaved(userId, item.id);
              onBack();
            }}
            className={cn(
              "inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-bold transition-colors",
              confirmDelete ? "bg-rose-600 text-white" : "text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600"
            )}
          >
            <Trash2 className="h-4 w-4" />
            <span className={confirmDelete ? undefined : "max-sm:sr-only"}>{confirmDelete ? "Confirmer" : "Supprimer"}</span>
          </button>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl">
      {header}
      <div className="mt-4">
        {item ? (
          <ObservationDocument markdown={item.markdown} status="done" meta={meta} />
        ) : (
          <div className="glass-card mx-auto max-w-xl rounded-3xl p-8 text-center shadow-glass dark:shadow-glass-dark">
            <FolderClock aria-hidden className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-3 text-base font-bold text-foreground">Cette observation n&apos;est plus sur cet appareil</p>
            <p className="mt-1 text-sm text-muted-foreground">Les observations restent sur l&apos;appareil où elles ont été rédigées, dans la limite des 30 dernières.</p>
            <button type="button" onClick={onBack} className="mt-5 h-11 rounded-xl bg-slate-900 px-5 text-sm font-bold text-white dark:bg-white dark:text-slate-900">
              Revenir aux terrains
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
