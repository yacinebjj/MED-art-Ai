"use client";

import { useMemo, useState } from "react";
import { FolderClock, Search, ShieldCheck, X } from "./icons";
import { TERRAINS, TERRAIN_FAMILIES, type Terrain } from "@/lib/observation/terrains";
import { cn } from "@/lib/utils";
import { FAMILY_STYLE } from "./families";

/** Accents, case and punctuation never stop a match: "pedia" finds "Pédiatrie". */
function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/œ/g, "oe")
    .toLowerCase();
}

const INDEX = new Map(TERRAINS.map((terrain, index) => [terrain.id, index + 1]));
const HAYSTACK = new Map(
  TERRAINS.map((terrain) => {
    const family = TERRAIN_FAMILIES.find((item) => item.id === terrain.family)?.label ?? "";
    return [terrain.id, normalize(`${terrain.name} ${terrain.symbol} ${terrain.focus} ${terrain.aliases ?? ""} ${family}`)];
  })
);

interface TerrainPickerProps {
  /** terrainId → last edit, for the terrains with a draft on this device ({} until read). */
  drafts: Record<string, number>;
  /** Observations already written on this device (null until read). */
  savedCount: number | null;
  onPick: (terrainId: string) => void;
  /** Starts downloading the workspace as soon as a pick looks likely. */
  onWarm: () => void;
  onOpenHistory: () => void;
}

function TerrainTile({ terrain, hasDraft, onPick, onWarm }: { terrain: Terrain; hasDraft: boolean; onPick: (id: string) => void; onWarm: () => void }) {
  const style = FAMILY_STYLE[terrain.family];
  return (
    <button
      type="button"
      onClick={() => onPick(terrain.id)}
      onPointerEnter={onWarm}
      onPointerDown={onWarm}
      onFocus={onWarm}
      className="glass-card group relative flex min-h-[8.75rem] flex-col overflow-hidden rounded-2xl p-3 text-left shadow-glass transition-[transform,box-shadow] duration-200 active:scale-[0.97] dark:shadow-glass-dark sm:min-h-[10.25rem] sm:p-3.5 [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow-xl"
    >
      <span aria-hidden className={cn("absolute inset-x-0 top-0 h-1", style.bar)} />
      <span className="flex items-center justify-between text-[10px] font-semibold tabular-nums text-muted-foreground">
        <span aria-hidden>{String(INDEX.get(terrain.id) ?? 0).padStart(2, "0")}</span>
        {hasDraft ? (
          <span className={cn("rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide", style.soft)}>Brouillon</span>
        ) : null}
      </span>
      <span aria-hidden className={cn("mt-1 bg-gradient-to-br bg-clip-text text-[2.1rem] font-black leading-none tracking-tight text-transparent sm:text-[2.4rem]", style.text)}>
        {terrain.symbol}
      </span>
      <span className="mt-auto line-clamp-2 pt-2 text-[13px] font-bold leading-tight text-foreground">{terrain.name}</span>
      <span className="mt-1 hidden text-[11px] leading-snug text-muted-foreground sm:line-clamp-2">{terrain.focus}</span>
    </button>
  );
}

/**
 * The terrains de stage as a periodic table: one block per family, one tile
 * per service, a symbol to find it at a glance. Rendered on the server; the
 * draft badges and the history count arrive after mount inside fixed slots,
 * so nothing moves.
 */
export function TerrainPicker({ drafts, savedCount, onPick, onWarm, onOpenHistory }: TerrainPickerProps) {
  const [query, setQuery] = useState("");
  const needle = normalize(query.trim());

  const families = useMemo(
    () =>
      TERRAIN_FAMILIES.map((family) => ({
        ...family,
        terrains: TERRAINS.filter((terrain) => terrain.family === family.id && (!needle || HAYSTACK.get(terrain.id)!.includes(needle))),
      })).filter((family) => family.terrains.length > 0),
    [needle]
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-6 sm:space-y-6">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950 p-5 text-white shadow-xl shadow-sky-950/20 sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -right-6 -top-4 grid select-none grid-cols-4 gap-2 opacity-[0.09] sm:right-6 sm:top-6 sm:gap-3 sm:opacity-[0.14]">
          {["Ca", "Pn", "Hg", "Ne", "Cg", "Ot", "Pd", "Ob", "Or", "Ps", "Um", "Ra"].map((symbol) => (
            <span key={symbol} className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/40 text-lg font-black sm:h-14 sm:w-14 sm:text-xl">
              {symbol}
            </span>
          ))}
        </div>
        <div className="relative max-w-2xl">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-sky-300/90">Externat · Terrains de stage</p>
          <h1 className="mt-2 text-[1.75rem] font-extrabold leading-tight tracking-tight sm:text-4xl">Observation médicale</h1>
          <p className="mt-2 text-sm leading-relaxed text-white/75 sm:text-[15px]">
            Note au lit du malade, même en style télégraphique. MedArt rédige l&apos;observation complète, structurée comme l&apos;attendent tes professeurs.
          </p>
          <ol className="mt-4 flex flex-wrap gap-2 text-[11px] font-semibold text-white/85 sm:text-xs">
            <li className="rounded-full bg-white/10 px-3 py-1.5 ring-1 ring-white/10">1 · Choisis ton terrain</li>
            <li className="rounded-full bg-white/10 px-3 py-1.5 ring-1 ring-white/10">2 · Anamnèse & examen guidés</li>
            <li className="rounded-full bg-white/10 px-3 py-1.5 ring-1 ring-white/10">3 · Observation prête pour le staff</li>
          </ol>
          <button
            type="button"
            onClick={onOpenHistory}
            className="relative mt-5 inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-slate-900 shadow-lg transition-transform active:scale-[0.97]"
          >
            <FolderClock className="h-4 w-4" />
            Mes observations
            <span className="min-w-[1.5rem] rounded-full bg-slate-900 px-1.5 py-0.5 text-center text-[11px] tabular-nums text-white">{savedCount ?? "·"}</span>
          </button>
        </div>
      </section>

      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          enterKeyHint="search"
          autoComplete="off"
          placeholder="Rechercher un terrain : cardio, pédiatrie, urgences…"
          aria-label="Rechercher un terrain de stage"
          className="glass-card h-12 w-full rounded-2xl pl-11 pr-11 text-base text-foreground shadow-glass outline-none transition-shadow placeholder:text-muted-foreground focus:ring-2 focus:ring-primary-500/40 dark:shadow-glass-dark [&::-webkit-search-cancel-button]:hidden"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Effacer la recherche"
            className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {families.length === 0 ? (
        <p className="glass-card rounded-2xl p-6 text-center text-sm text-muted-foreground">Aucun terrain ne correspond. Essaie « chir », « pédia » ou « urgences ».</p>
      ) : (
        families.map((family) => (
          <section key={family.id} aria-labelledby={`famille-${family.id}`}>
            <h2 id={`famille-${family.id}`} className="mb-2.5 flex items-center gap-2 text-sm font-bold text-foreground">
              <span aria-hidden className={cn("h-2.5 w-2.5 rounded-full", FAMILY_STYLE[family.id].bar)} />
              {family.label}
              <span className="text-xs font-semibold text-muted-foreground">{family.terrains.length}</span>
            </h2>
            <div className="grid grid-cols-2 gap-2.5 min-[430px]:grid-cols-3 sm:grid-cols-4 sm:gap-3 lg:grid-cols-6">
              {family.terrains.map((terrain) => (
                <TerrainTile key={terrain.id} terrain={terrain} hasDraft={terrain.id in drafts} onPick={onPick} onWarm={onWarm} />
              ))}
            </div>
          </section>
        ))
      )}

      <p className="flex items-start gap-2 rounded-2xl border border-dashed border-black/10 p-4 text-xs leading-relaxed text-muted-foreground dark:border-white/10">
        <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary-500" />
        <span>
          Secret médical : n&apos;écris que les initiales du patient. Tes notes et tes observations restent sur cet appareil ; à la génération, seules les
          données saisies sont envoyées pour la rédaction, et MedArt ne les conserve pas.
        </span>
      </p>
    </div>
  );
}
