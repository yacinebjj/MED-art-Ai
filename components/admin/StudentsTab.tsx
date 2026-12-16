"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { Download, Laptop, MonitorSmartphone, Search, SlidersHorizontal, Smartphone, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TabProps } from "@/components/admin/AdminConsole";
import { FILIERE_LABEL, STATUS_LABEL, type DeviceKind, type Filiere, type PayStatus, type StudentRow, type StudentsData } from "@/lib/admin/types";
import {
  Avatar,
  Chip,
  EmptyState,
  ErrorBanner,
  MigrationNotice,
  StatusBadge,
  TabSkeleton,
  buttonClass,
  downloadCsv,
  fmtDate,
  fmtDateShort,
  fmtNumber,
  inputClass,
  normalizeSearch,
  timeAgo,
  useAdminData,
  useNow,
} from "@/components/admin/ui";

type Students = StudentsData & { success: true };
type StatusFilter = "all" | "paid" | PayStatus | "suspended";
type ActivityFilter = "all" | "online" | "today" | "week" | "inactive";
type SortKey = "activity" | "signup" | "ai" | "name";

const PAGE = 60;

function DeviceIcon({ kind }: { kind: DeviceKind | null }) {
  if (kind === "mobile") return <Smartphone className="h-3.5 w-3.5" aria-label="Mobile" />;
  if (kind === "desktop") return <Laptop className="h-3.5 w-3.5" aria-label="Ordinateur" />;
  if (kind === "both") return <MonitorSmartphone className="h-3.5 w-3.5" aria-label="Mobile et ordinateur" />;
  return null;
}

const DEVICE_LABEL: Record<DeviceKind, string> = { mobile: "Mobile", desktop: "Ordinateur", both: "Mobile + PC" };

function Select<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)} className={cn(inputClass, "pr-8")}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function StudentsTab({ onOpenStudent }: TabProps) {
  const { data, error, reload } = useAdminData<Students>("/api/admin/students");
  const now = useNow(60_000);
  const [query, setQuery] = useState("");
  const [year, setYear] = useState("all");
  const [filiere, setFiliere] = useState<"all" | Filiere>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [activity, setActivity] = useState<ActivityFilter>("all");
  const [sort, setSort] = useState<SortKey>("activity");
  const [limit, setLimit] = useState(PAGE);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const deferredQuery = useDeferredValue(query);

  const yearOptions = useMemo(() => {
    const seen = new Map<string, number>();
    for (const row of data?.rows ?? []) {
      const key = row.yearShort || "Année ?";
      if (!seen.has(key)) seen.set(key, row.yearLevel ?? 99);
    }
    return Array.from(seen.entries())
      .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
      .map(([key]) => ({ value: key, label: key }));
  }, [data]);

  const filtered = useMemo(() => {
    const rows = data?.rows ?? [];
    const q = normalizeSearch(deferredQuery.trim());
    const dayStart = now - ((now + 3_600_000) % 86_400_000);
    const out = rows.filter((r) => {
      if (q && !normalizeSearch(`${r.name} ${r.email} ${r.university} ${r.wilaya} ${r.phone ?? ""}`).includes(q)) return false;
      if (year !== "all" && (r.yearShort || "Année ?") !== year) return false;
      if (filiere !== "all" && r.filiere !== filiere) return false;
      if (status === "paid" && !(r.status === "chargily" || r.status === "code" || r.status === "baridimob" || r.status === "admin")) return false;
      if (status === "suspended" && !r.suspended) return false;
      if (status !== "all" && status !== "paid" && status !== "suspended" && r.status !== status) return false;
      const last = r.lastActiveAt ? Date.parse(r.lastActiveAt) : 0;
      if (activity === "online" && !r.online) return false;
      if (activity === "today" && last < dayStart) return false;
      if (activity === "week" && last < now - 7 * 86_400_000) return false;
      if (activity === "inactive" && last >= now - 7 * 86_400_000) return false;
      return true;
    });
    const by: Record<SortKey, (a: StudentRow, b: StudentRow) => number> = {
      activity: (a, b) => (Date.parse(b.lastActiveAt ?? "") || 0) - (Date.parse(a.lastActiveAt ?? "") || 0),
      signup: (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0),
      ai: (a, b) => (b.ai30 ?? b.generationsUsed) - (a.ai30 ?? a.generationsUsed),
      name: (a, b) => a.name.localeCompare(b.name, "fr"),
    };
    return out.sort(by[sort]);
  }, [data, deferredQuery, year, filiere, status, activity, sort, now]);

  const activeFilters = [year !== "all", filiere !== "all", status !== "all", activity !== "all"].filter(Boolean).length;
  const paidCount = useMemo(() => filtered.filter((r) => r.status === "chargily" || r.status === "code" || r.status === "baridimob" || r.status === "admin").length, [filtered]);

  const exportCsv = () =>
    downloadCsv(
      `medart-etudiants-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Nom", "Email", "Téléphone", "Filière", "Année", "Faculté", "Wilaya", "Statut", "Formule", "Échéance", "IA 30 j", "Générations (période)", "Inscription", "Dernière activité", "Appareil", "Suspendu"],
      filtered.map((r) => [
        r.name,
        r.email,
        r.phone ?? "",
        FILIERE_LABEL[r.filiere],
        r.yearLabel || r.yearShort,
        r.university,
        r.wilaya,
        STATUS_LABEL[r.status],
        r.planLabel,
        r.periodEnd ? fmtDate(r.periodEnd) : "",
        r.ai30 ?? "",
        r.generationsUsed,
        fmtDate(r.createdAt),
        r.lastActiveAt ? fmtDate(r.lastActiveAt) : "",
        r.device ? DEVICE_LABEL[r.device] : "",
        r.suspended ? "oui" : "",
      ])
    );

  const reset = () => {
    setYear("all");
    setFiliere("all");
    setStatus("all");
    setActivity("all");
    setLimit(PAGE);
  };

  if (!data) return error ? <ErrorBanner message={error} onRetry={reload} /> : <TabSkeleton />;

  const filters = (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Select label="Année" value={year} onChange={(v) => { setYear(v); setLimit(PAGE); }} options={[{ value: "all", label: "Toutes" }, ...yearOptions]} />
      <Select
        label="Filière"
        value={filiere}
        onChange={(v) => { setFiliere(v); setLimit(PAGE); }}
        options={[
          { value: "all", label: "Toutes" },
          { value: "medecine", label: "Médecine" },
          { value: "pharmacie", label: "Pharmacie" },
          { value: "dentaire", label: "Dentaire" },
          { value: "autre", label: "Non renseignée" },
        ]}
      />
      <Select
        label="Paiement"
        value={status}
        onChange={(v) => { setStatus(v); setLimit(PAGE); }}
        options={[
          { value: "all", label: "Tous" },
          { value: "paid", label: "Tous les payants" },
          { value: "chargily", label: "Payant Chargily" },
          { value: "code", label: "Payant Code" },
          { value: "baridimob", label: "Payant BaridiMob" },
          { value: "admin", label: "Offert (admin)" },
          { value: "expired", label: "Expiré" },
          { value: "free", label: "Gratuit" },
          { value: "suspended", label: "Suspendus" },
        ]}
      />
      <Select
        label="Activité"
        value={activity}
        onChange={(v) => { setActivity(v); setLimit(PAGE); }}
        options={[
          { value: "all", label: "Toutes" },
          { value: "online", label: "En ligne (15 min)" },
          { value: "today", label: "Actifs aujourd'hui" },
          { value: "week", label: "Actifs 7 j" },
          { value: "inactive", label: "Inactifs > 7 j" },
        ]}
      />
      <Select
        label="Trier par"
        value={sort}
        onChange={setSort}
        options={[
          { value: "activity", label: "Activité récente" },
          { value: "signup", label: "Inscription récente" },
          { value: "ai", label: "Usage IA" },
          { value: "name", label: "Nom" },
        ]}
      />
    </div>
  );

  return (
    <div className="space-y-4">
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {!data.activityLog ? <MigrationNotice what="la colonne « IA 30 j » affichera les lancements d'outils par étudiant." /> : null}

      <div className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            inputMode="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(PAGE);
            }}
            placeholder="Nom, email, faculté, wilaya…"
            className={cn(inputClass, "pl-9")}
            aria-label="Rechercher un étudiant"
          />
        </label>
        <button type="button" onClick={() => setFiltersOpen((o) => !o)} className={cn(buttonClass.ghost, "relative min-w-[44px] px-3 lg:hidden")} aria-expanded={filtersOpen} aria-label="Filtres">
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
          {activeFilters > 0 ? <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary-600 text-[11px] font-bold text-white">{activeFilters}</span> : null}
        </button>
        <button type="button" onClick={exportCsv} className={cn(buttonClass.ghost, "min-w-[44px] px-3")} aria-label="Exporter en CSV">
          <Download className="h-4 w-4" aria-hidden />
          <span className="hidden sm:inline">CSV</span>
        </button>
      </div>

      <div className={cn("lg:block", filtersOpen ? "block" : "hidden")}>{filters}</div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted-foreground">
          <strong className="font-semibold text-foreground">{fmtNumber(filtered.length)}</strong> étudiant{filtered.length > 1 ? "s" : ""} · {fmtNumber(paidCount)} payant{paidCount > 1 ? "s" : ""}
        </p>
        {activeFilters > 0 ? (
          <button type="button" onClick={reset} className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-sm font-medium text-primary-600 dark:text-primary-300">
            <X className="h-3.5 w-3.5" aria-hidden /> Effacer les filtres
          </button>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <EmptyState>Aucun étudiant ne correspond à ces filtres.</EmptyState>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
          <div className="hidden grid-cols-[minmax(0,2.3fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_4rem_minmax(0,1fr)_minmax(0,1.2fr)] gap-3 border-b border-border/60 bg-muted/40 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground xl:grid">
            <span>Étudiant</span>
            <span>Cursus</span>
            <span>Faculté</span>
            <span>Abonnement</span>
            <span className="text-right">IA 30 j</span>
            <span>Inscription</span>
            <span>Activité</span>
          </div>
          <ul className="divide-y divide-border/60">
            {filtered.slice(0, limit).map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => onOpenStudent(r.id)} className="block w-full px-4 py-3 text-left transition-colors hover:bg-muted/50 active:bg-muted">
                  {/* Phone & tablet: a readable card */}
                  <div className="flex gap-3 xl:hidden">
                    <Avatar name={r.name} online={r.online} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 font-semibold [overflow-wrap:anywhere] sm:truncate">{r.name}</p>
                        <StatusBadge status={r.status} />
                      </div>
                      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere] sm:truncate">{r.email}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <Chip>{r.filiere === "autre" ? r.yearShort : `${r.yearShort} · ${FILIERE_LABEL[r.filiere]}`}</Chip>
                        {r.wilaya ? <Chip>{r.wilaya}</Chip> : null}
                        {r.suspended ? <Chip className="bg-rose-500/10 text-rose-600 dark:text-rose-300">Suspendu</Chip> : null}
                      </div>
                      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        <span>IA 30 j : {r.ai30 == null ? "—" : fmtNumber(r.ai30)}</span>
                        <span aria-hidden>·</span>
                        <span>Inscrit {fmtDateShort(r.createdAt)}</span>
                        <span aria-hidden>·</span>
                        <span className={cn("inline-flex items-center gap-1", r.online && "font-medium text-emerald-600 dark:text-emerald-400")}>
                          <DeviceIcon kind={r.device} />
                          {r.online ? "en ligne" : timeAgo(r.lastActiveAt, now)}
                        </span>
                      </p>
                    </div>
                  </div>
                  {/* Desktop: table row */}
                  <div className="hidden grid-cols-[minmax(0,2.3fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_4rem_minmax(0,1fr)_minmax(0,1.2fr)] items-center gap-3 text-sm xl:grid">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={r.name} online={r.online} />
                      <div className="min-w-0">
                        <p className="truncate font-semibold">
                          {r.name}
                          {r.suspended ? <span className="ml-2 text-xs font-medium text-rose-600 dark:text-rose-300">suspendu</span> : null}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{r.email}</p>
                      </div>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate">{r.yearShort}</p>
                      <p className="truncate text-xs text-muted-foreground">{FILIERE_LABEL[r.filiere]}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate">{r.wilaya || "—"}</p>
                      <p className="truncate text-xs text-muted-foreground" title={r.university}>
                        {r.university || "—"}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <StatusBadge status={r.status} />
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{r.periodEnd && r.status !== "free" ? `→ ${fmtDateShort(r.periodEnd)}` : r.planLabel}</p>
                    </div>
                    <p className="text-right font-semibold tabular-nums">{r.ai30 == null ? "—" : fmtNumber(r.ai30)}</p>
                    <p className="text-muted-foreground">{fmtDateShort(r.createdAt)}</p>
                    <p className={cn("flex min-w-0 items-center gap-1.5 text-muted-foreground", r.online && "font-medium text-emerald-600 dark:text-emerald-400")}>
                      <DeviceIcon kind={r.device} />
                      <span className="truncate">{r.online ? "En ligne" : timeAgo(r.lastActiveAt, now)}</span>
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {filtered.length > limit ? (
        <button type="button" onClick={() => setLimit((l) => l + PAGE)} className={cn(buttonClass.ghost, "w-full")}>
          Afficher {fmtNumber(Math.min(PAGE, filtered.length - limit))} de plus ({fmtNumber(filtered.length - limit)} restants)
        </button>
      ) : null}
    </div>
  );
}
