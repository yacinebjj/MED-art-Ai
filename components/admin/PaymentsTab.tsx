"use client";

import dynamic from "next/dynamic";
import { useDeferredValue, useMemo, useState } from "react";
import { BadgeCheck, Clock3, Coins, Download, KeyRound, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TabProps } from "@/components/admin/AdminConsole";
import type { PaymentEntry, PaymentsData } from "@/lib/admin/types";
import {
  EmptyState,
  ErrorBanner,
  Kpi,
  Segmented,
  TabSkeleton,
  buttonClass,
  downloadCsv,
  fmtDZD,
  fmtDate,
  fmtDateTime,
  fmtNumber,
  inputClass,
  normalizeSearch,
  useAdminData,
} from "@/components/admin/ui";

// The existing desks, reused as they are (same APIs, same guards), loaded only when opened.
const CodesDesk = dynamic(() => import("@/app/dashboard/(shell)/admin/codes/page"), { ssr: false, loading: () => <TabSkeleton /> });
const RefundsDesk = dynamic(() => import("@/app/dashboard/(shell)/admin/refunds/page"), { ssr: false, loading: () => <TabSkeleton /> });

type Payments = PaymentsData & { success: true };
type View = "registre" | "codes" | "remboursements";
type Kind = "all" | "chargily" | "baridimob" | "code";
type Status = "all" | "paid" | "pending" | "failed";

const STATUS_TEXT: Record<string, string> = { paid: "Payé", pending: "En attente", failed: "Échoué", canceled: "Annulé", rejected: "Refusé", redeemed: "Activé", refunded: "Remboursé" };
const KIND_TEXT: Record<PaymentEntry["kind"], string> = { chargily: "Chargily Pay", baridimob: "BaridiMob", code: "Code d'activation" };
const STATUS_CLASS: Record<string, string> = {
  paid: "text-emerald-600 dark:text-emerald-400",
  redeemed: "text-violet-600 dark:text-violet-300",
  pending: "text-amber-600 dark:text-amber-300",
  failed: "text-rose-600 dark:text-rose-300",
  rejected: "text-rose-600 dark:text-rose-300",
  canceled: "text-muted-foreground",
};
const PAGE = 80;

function Registry({ onOpenStudent }: Pick<TabProps, "onOpenStudent">) {
  const { data, error, reload } = useAdminData<Payments>("/api/admin/payments");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [status, setStatus] = useState<Status>("all");
  const [limit, setLimit] = useState(PAGE);
  const deferredQuery = useDeferredValue(query);

  const rows = useMemo(() => {
    const q = normalizeSearch(deferredQuery.trim());
    return (data?.rows ?? []).filter((r) => {
      if (kind !== "all" && r.kind !== kind) return false;
      if (status === "paid" && !(r.status === "paid" || r.status === "redeemed")) return false;
      if (status === "pending" && r.status !== "pending") return false;
      if (status === "failed" && !(r.status === "failed" || r.status === "canceled" || r.status === "rejected")) return false;
      if (q && !normalizeSearch(`${r.name} ${r.email} ${r.ref} ${r.method} ${r.planLabel}`).includes(q)) return false;
      return true;
    });
  }, [data, deferredQuery, kind, status]);

  if (!data) return error ? <ErrorBanner message={error} onRetry={reload} /> : <TabSkeleton />;
  const t = data.totals;

  const exportCsv = () =>
    downloadCsv(
      `medart-paiements-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Date", "Étudiant", "Email", "Cursus", "Type", "Montant (DZD)", "Moyen", "Statut", "Formule", "Échéance", "Référence"],
      rows.map((r) => [
        fmtDateTime(r.at),
        r.name,
        r.email,
        r.context,
        KIND_TEXT[r.kind],
        r.amount ?? "",
        r.method,
        STATUS_TEXT[r.status] ?? r.status,
        r.planLabel,
        r.expiresAt ? fmtDate(r.expiresAt) : "",
        r.ref,
      ])
    );

  return (
    <div className="space-y-4">
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={<Coins className="h-4 w-4" />} tone="amber" label="Revenus encaissés" value={fmtNumber(t.revenue)} unit="DZD" sub={`${fmtDZD(t.revenueMonth)} ce mois · carte, BaridiMob et codes`} />
        <Kpi icon={<BadgeCheck className="h-4 w-4" />} tone="emerald" label="Paiements réussis" value={fmtNumber(t.paid)} sub={`Edahabia ${fmtNumber(t.edahabia)} · CIB ${fmtNumber(t.cib)} · BaridiMob ${fmtNumber(t.baridimob)}`} />
        <Kpi icon={<KeyRound className="h-4 w-4" />} tone="violet" label="Codes activés" value={fmtNumber(t.codes)} sub={`${fmtNumber(t.codesMonth)} ce mois · ${fmtDZD(t.revenueBy.code)} au prix de vente`} />
        <Kpi icon={<Clock3 className="h-4 w-4" />} tone="rose" label="En attente / échoués" value={`${fmtNumber(t.pending)} / ${fmtNumber(t.failed)}`} sub="Paiements non aboutis" />
      </div>

      <div className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(PAGE);
            }}
            placeholder="Étudiant, email, référence, code…"
            className={cn(inputClass, "pl-9")}
            aria-label="Rechercher un paiement"
          />
        </label>
        <button type="button" onClick={exportCsv} className={cn(buttonClass.ghost, "px-3")}>
          <Download className="h-4 w-4" aria-hidden />
          <span className="hidden sm:inline">Export CSV</span>
          <span className="sm:hidden">CSV</span>
        </button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Segmented<Kind>
          value={kind}
          onChange={(v) => {
            setKind(v);
            setLimit(PAGE);
          }}
          options={[
            { id: "all", label: "Tout" },
            { id: "chargily", label: "Chargily Pay", short: "Carte" },
            { id: "baridimob", label: "BaridiMob" },
            { id: "code", label: "Codes" },
          ]}
        />
        <Segmented<Status>
          value={status}
          onChange={(v) => {
            setStatus(v);
            setLimit(PAGE);
          }}
          options={[
            { id: "all", label: "Tous statuts" },
            { id: "paid", label: "Réussis" },
            { id: "pending", label: "En attente" },
            { id: "failed", label: "Échoués" },
          ]}
        />
      </div>

      <p className="text-sm text-muted-foreground">
        <strong className="font-semibold text-foreground">{fmtNumber(rows.length)}</strong> opération{rows.length > 1 ? "s" : ""} ·{" "}
        {fmtDZD(rows.reduce((sum, r) => sum + (r.status === "paid" || r.status === "redeemed" ? r.amount ?? 0 : 0), 0))} encaissés dans cette sélection
      </p>

      {rows.length === 0 ? (
        <EmptyState>Aucune opération pour ces filtres.</EmptyState>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
          <div className="hidden grid-cols-[7.5rem_minmax(0,2fr)_minmax(0,1.3fr)_6.5rem_6rem_6rem_minmax(0,1fr)] gap-3 border-b border-border/60 bg-muted/40 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground xl:grid">
            <span>Date</span>
            <span>Étudiant</span>
            <span>Formule</span>
            <span className="text-right">Montant</span>
            <span>Moyen</span>
            <span>Statut</span>
            <span>Échéance</span>
          </div>
          <ul className="divide-y divide-border/60">
            {rows.slice(0, limit).map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  disabled={!r.userId}
                  onClick={() => r.userId && onOpenStudent(r.userId)}
                  className="block w-full px-4 py-3 text-left transition-colors hover:bg-muted/50 active:bg-muted disabled:cursor-default"
                >
                  <div className="xl:hidden">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold [overflow-wrap:anywhere]">{r.name}</p>
                        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.context || r.email}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-semibold tabular-nums">{r.amount == null ? r.method : fmtDZD(r.amount)}</p>
                        <p className={cn("text-xs font-medium", STATUS_CLASS[r.status] ?? "text-muted-foreground")}>{STATUS_TEXT[r.status] ?? r.status}</p>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {fmtDateTime(r.at)} · {r.kind === "code" ? "Code" : r.method} · {r.planLabel}
                      {r.expiresAt ? ` · jusqu'au ${fmtDate(r.expiresAt)}` : ""}
                    </p>
                  </div>
                  <div className="hidden grid-cols-[7.5rem_minmax(0,2fr)_minmax(0,1.3fr)_6.5rem_6rem_6rem_minmax(0,1fr)] items-center gap-3 text-sm xl:grid">
                    <span className="text-muted-foreground">{fmtDateTime(r.at)}</span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{r.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{r.email}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate">{r.planLabel}</p>
                      <p className="truncate text-xs text-muted-foreground" title={r.ref}>
                        {r.ref || "—"}
                      </p>
                    </div>
                    <span className="text-right font-semibold tabular-nums">{r.amount == null ? "—" : fmtDZD(r.amount)}</span>
                    <span>{r.method}</span>
                    <span className={cn("font-medium", STATUS_CLASS[r.status] ?? "text-muted-foreground")}>{STATUS_TEXT[r.status] ?? r.status}</span>
                    <span className="text-muted-foreground">{r.expiresAt ? fmtDate(r.expiresAt) : "—"}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {rows.length > limit ? (
        <button type="button" onClick={() => setLimit((l) => l + PAGE)} className={cn(buttonClass.ghost, "w-full")}>
          Afficher plus ({fmtNumber(rows.length - limit)} restants)
        </button>
      ) : null}
    </div>
  );
}

export default function PaymentsTab({ onOpenStudent, sub }: TabProps) {
  const [view, setView] = useState<View>(sub === "codes" || sub === "remboursements" ? sub : "registre");
  return (
    <div className="space-y-4">
      <Segmented<View>
        value={view}
        onChange={setView}
        options={[
          { id: "registre", label: "Paiements & Revenus", short: "Revenus" },
          { id: "codes", label: "Codes d'activation", short: "Codes" },
          { id: "remboursements", label: "Remboursements", short: "Rembours." },
        ]}
      />
      {view === "registre" ? <Registry onOpenStudent={onOpenStudent} /> : null}
      {view === "codes" ? (
        <div className="min-w-0 overflow-x-clip">
          <CodesDesk />
        </div>
      ) : null}
      {view === "remboursements" ? (
        <div className="min-w-0 overflow-x-clip">
          <RefundsDesk />
        </div>
      ) : null}
    </div>
  );
}
