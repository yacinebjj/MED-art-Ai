"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronDown,
  ClipboardCopy,
  Copy,
  Download,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Lock,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Ticket,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { CyberHeader, CyberPanel, CyberStage, CyberStat, SegmentedControl } from "@/components/cyber/primitives";
import { formatDZD } from "@/lib/pricing";
import {
  ACTIVATION_PLAN_IDS,
  ACTIVATION_PLAN_LABELS,
  DEFAULT_BATCH_COUNTS,
  MAX_CODES_PER_BATCH,
  MAX_CODES_PER_PLAN,
  PACK_PLAN_IDS,
  SINGLE_PLAN_IDS,
  activationPlanPrice,
  emptyCounts,
  packPlace,
  packSize,
  type ActivationBatchView,
  type ActivationCodeStatus,
  type ActivationCodeView,
  type ActivationDashboard,
  type ActivationPlanId,
  type PackPlanId,
} from "@/lib/activation-codes";
import { cn } from "@/lib/utils";

/**
 * Admin desk of the activation codes sold in cash by partners: generate a
 * batch (30 × 1 month, 30 × 4 months, 30 × 1 year by default, and packs at
 * the group prices), download or print its A4 sheet, its tickets to cut out
 * with a QR, export it as CSV, follow every code live (search by code, name
 * or e-mail, proof of each activation) and revoke a code or a whole batch at
 * once. Data: app/api/admin/activation-codes.
 */

type StatusFilter = ActivationCodeStatus | "all";
type ExportKind = "pdf" | "print" | "csv" | "tickets";
type LoadState = { kind: "loading" } | { kind: "forbidden" } | { kind: "error"; message: string } | { kind: "ready"; data: ActivationDashboard };
type RevokeTarget = { kind: "code"; code: ActivationCodeView } | { kind: "batch"; batch: ActivationBatchView };
type DashboardResponse = ActivationDashboard & { success?: boolean; error?: string };

const REFRESH_MS = 15_000;
const LIST_LIMIT = 300;
const BATCHES_SHOWN = 4;

const STATUS_STYLE: Record<ActivationCodeStatus, { label: string; className: string }> = {
  available: { label: "Disponible", className: "border-cyan-400/30 bg-cyan-500/10 text-cyan-200" },
  redeemed: { label: "Activé", className: "border-emerald-400/30 bg-emerald-500/10 text-emerald-200" },
  revoked: { label: "Révoqué", className: "border-rose-400/30 bg-rose-500/10 text-rose-200" },
};

const PLAN_DOT: Record<ActivationPlanId, string> = {
  individual_monthly: "bg-gradient-to-r from-cyan-400 to-sky-500",
  individual_quad: "bg-gradient-to-r from-violet-400 to-fuchsia-500",
  individual_annual: "bg-gradient-to-r from-amber-400 to-orange-500",
  group_monthly: "bg-gradient-to-r from-sky-400 to-blue-500",
  group_quad: "bg-gradient-to-r from-blue-400 to-indigo-500",
  group_annual: "bg-gradient-to-r from-blue-500 to-blue-700",
  promo_monthly: "bg-gradient-to-r from-teal-300 to-teal-500",
  promo_quad: "bg-gradient-to-r from-emerald-400 to-emerald-600",
  promo_annual: "bg-gradient-to-r from-green-400 to-green-700",
};

/** « n° 12 », or for a pack « pack 3, ticket 2/5 ». */
function codeNumber(code: ActivationCodeView): string {
  const size = packSize(code.plan);
  if (size === 1) return `n° ${code.seq}`;
  const { pack, place } = packPlace(code.plan, code.seq);
  return `pack ${pack}, ticket ${place}/${size}`;
}

const chip =
  "inline-flex items-center gap-1.5 rounded-xl border max-md:min-h-11 border-white/15 px-3 py-2 text-xs font-bold text-slate-300 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50";
const field =
  "h-11 w-full rounded-xl border border-white/15 bg-slate-950/60 px-3 text-sm text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none focus:ring-2 focus:ring-violet-500/30";

/** Date and time to the second (proof of activation). */
function when(iso: string | null): string {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function proofText(code: ActivationCodeView, batch: ActivationBatchView | undefined): string {
  return [
    "Preuve d'activation MedArt AI",
    `Code : ${code.code} (${ACTIVATION_PLAN_LABELS[code.plan].fr}, ${codeNumber(code)})`,
    `Lot : ${batch?.name ?? code.batchId} — Partenaire : ${batch?.partner ?? "?"}`,
    `Étudiant : ${code.redeemedName ?? "?"} <${code.redeemedEmail ?? "?"}> — ID ${code.redeemedBy ?? "?"}`,
    `Activé le : ${when(code.redeemedAt)} — Adresse IP : ${code.redeemedIp ?? "?"}`,
    `Navigateur : ${code.redeemedUserAgent ?? "?"}`,
    `Abonnement : ${code.previousPeriodEnd ? `prolongé du ${when(code.previousPeriodEnd)}` : "nouvelle période"} au ${when(code.newPeriodEnd)}`,
  ].join("\n");
}

function clampCount(raw: string): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) ? Math.min(MAX_CODES_PER_PLAN, Math.max(0, n)) : 0;
}

export default function ActivationCodesAdminPage() {
  const { toast } = useToast();
  const [load, setLoad] = useState<LoadState>({ kind: "loading" });
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [batchFilter, setBatchFilter] = useState("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [exporting, setExporting] = useState<{ batchId: string; kind: ExportKind } | null>(null);
  const [createdBatchId, setCreatedBatchId] = useState<string | null>(null);
  const [showAllBatches, setShowAllBatches] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<RevokeTarget | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [revoking, setRevoking] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(queryInput.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    setRefreshing(true);
    const params = new URLSearchParams({ status, limit: String(LIST_LIMIT) });
    if (query) params.set("q", query);
    if (batchFilter !== "all") params.set("batch", batchFilter);
    try {
      const res = await fetch(`/api/admin/activation-codes?${params.toString()}`, { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as DashboardResponse | null;
      if (id !== requestId.current) return;
      if (res.status === 401 || res.status === 403) {
        setLoad({ kind: "forbidden" });
        return;
      }
      if (!res.ok || !json?.success) {
        const message = json?.error ?? "Chargement impossible — réessaie.";
        setLoad((current) => (current.kind === "ready" ? current : { kind: "error", message }));
        setStale(true);
        return;
      }
      setLoad({ kind: "ready", data: json });
      setStale(false);
      setUpdatedAt(new Date());
    } catch {
      if (id !== requestId.current) return;
      setLoad((current) => (current.kind === "ready" ? current : { kind: "error", message: "Connexion impossible — vérifie ta connexion." }));
      setStale(true);
    } finally {
      if (id === requestId.current) setRefreshing(false);
    }
  }, [query, status, batchFilter]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Live: every 15 s while the tab is visible, and as soon as it is back in front.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(tick, REFRESH_MS);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [refresh]);

  const copy = useCallback(
    async (text: string, title: string) => {
      try {
        await navigator.clipboard.writeText(text);
        toast({ variant: "success", title, description: text.length > 90 ? `${text.slice(0, 90)}…` : text });
      } catch {
        toast({ variant: "error", title: "Copie impossible", description: text.slice(0, 90) });
      }
    },
    [toast]
  );

  const exportBatch = useCallback(
    async (batch: ActivationBatchView, kind: ExportKind) => {
      const printWindow = kind === "print" ? window.open("", "_blank") : null;
      try {
        printWindow?.document.write("<p style=\"font:16px system-ui,sans-serif;padding:24px\">Préparation de la fiche…</p>");
      } catch {
        // The sheet still opens in this tab once ready.
      }
      setExporting({ batchId: batch.id, kind });
      try {
        const res = await fetch(`/api/admin/activation-codes?batch=${encodeURIComponent(batch.id)}&limit=1000`, { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as DashboardResponse | null;
        if (!res.ok || !json?.success) throw new Error(json?.error ?? "Chargement des codes impossible.");
        const codes = json.codes.filter((code) => code.batchId === batch.id);
        const sheet = await import("@/lib/activation-codes-pdf");
        if (kind === "csv") sheet.downloadBatchCsv(batch, codes);
        else if (kind === "pdf") await sheet.downloadBatchPdf(batch, codes, window.location.host);
        else if (kind === "print") await sheet.printBatchPdf(batch, codes, window.location.host, printWindow);
        else if (!(await sheet.downloadTicketsPdf(batch, codes))) throw new Error("Tous les codes de ce lot sont déjà activés ou révoqués : il n'y a plus de ticket à imprimer.");
        const count = kind === "tickets" ? codes.filter((code) => code.status === "available").length : codes.length;
        toast({
          variant: "success",
          title: { csv: "Export CSV téléchargé", pdf: "Fiche PDF téléchargée", print: "Fiche prête à imprimer", tickets: "Tickets téléchargés" }[kind],
          description: kind === "tickets" ? `${batch.name} · ${count} ticket${count > 1 ? "s" : ""} à découper, 10 par page` : `${batch.name} · ${count} codes`,
        });
      } catch (error) {
        printWindow?.close();
        toast({ variant: "error", title: "Export impossible", description: error instanceof Error ? error.message : "Réessaie." });
      } finally {
        setExporting(null);
      }
    },
    [toast]
  );

  async function confirmRevoke() {
    if (!revokeTarget || revoking) return;
    setRevoking(true);
    try {
      const payload =
        revokeTarget.kind === "code"
          ? { action: "revoke_code", codeId: revokeTarget.code.id, reason: revokeReason }
          : { action: "revoke_batch", batchId: revokeTarget.batch.id, reason: revokeReason };
      const res = await fetch("/api/admin/activation-codes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const json = (await res.json().catch(() => null)) as { success?: boolean; error?: string; revoked?: number } | null;
      if (!res.ok || !json?.success) throw new Error(json?.error ?? "Révocation impossible.");
      toast({
        variant: "success",
        title: revokeTarget.kind === "code" ? "Code révoqué" : "Lot révoqué",
        description: revokeTarget.kind === "code" ? `${revokeTarget.code.code} est désormais inutilisable.` : `${json.revoked ?? 0} code(s) encore disponible(s) désactivé(s).`,
      });
      setRevokeTarget(null);
      setRevokeReason("");
      void refresh();
    } catch (error) {
      toast({ variant: "error", title: "Révocation impossible", description: error instanceof Error ? error.message : "Réessaie." });
    } finally {
      setRevoking(false);
    }
  }

  const data = load.kind === "ready" ? load.data : null;
  const batchById = useMemo(() => new Map((data?.batches ?? []).map((batch) => [batch.id, batch] as const)), [data]);

  if (load.kind === "loading") {
    return (
      <CyberStage accent="violet" className="mx-auto max-w-6xl">
        <CyberPanel className="flex items-center justify-center gap-3 p-10 text-sm text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin" />
          Chargement des codes d'activation…
        </CyberPanel>
      </CyberStage>
    );
  }

  if (load.kind === "forbidden") {
    return (
      <CyberStage accent="rose" className="mx-auto max-w-2xl">
        <CyberPanel className="p-6 text-center sm:p-8">
          <Lock className="mx-auto h-8 w-8 text-rose-300" />
          <h1 className="mt-3 text-lg font-black text-white">Accès réservé</h1>
          <p className="mt-1 text-sm text-slate-400">Cette page est réservée à l'administration de MedArt AI.</p>
          <Link href="/dashboard/billing" className={cn(chip, "mt-5")}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Retour à l'abonnement
          </Link>
        </CyberPanel>
      </CyberStage>
    );
  }

  if (load.kind === "error" || !data) {
    return (
      <CyberStage accent="amber" className="mx-auto max-w-2xl">
        <CyberPanel className="p-6 text-center sm:p-8">
          <AlertCircle className="mx-auto h-8 w-8 text-amber-300" />
          <h1 className="mt-3 text-lg font-black text-white">Codes d'activation indisponibles</h1>
          <p className="mt-2 text-sm text-slate-300">{load.kind === "error" ? load.message : ""}</p>
          <button
            type="button"
            onClick={() => {
              setLoad({ kind: "loading" });
              void refresh();
            }}
            className={cn(chip, "mt-5")}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Réessayer
          </button>
        </CyberPanel>
      </CyberStage>
    );
  }

  const stats = data.stats;
  const share = (n: number) => (stats.total ? n / stats.total : 0);
  const filteredBatch = batchFilter === "all" ? null : batchById.get(batchFilter) ?? null;
  const counts = filteredBatch?.totals ?? (batchFilter === "all" ? stats : emptyCounts());
  const shownBatches = showAllBatches ? data.batches : data.batches.slice(0, BATCHES_SHOWN);

  return (
    <CyberStage accent="violet" className="mx-auto max-w-6xl overflow-x-clip">
      <CyberHeader
        icon={KeyRound}
        kicker="Administration"
        title="Codes d'activation"
        subtitle="Vente en espèces chez les partenaires : génère un lot, imprime sa fiche, suis chaque activation en direct."
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs font-bold text-slate-300">
              <span className={cn("h-2 w-2 rounded-full", stale ? "bg-amber-400" : "animate-pulse bg-emerald-400")} />
              {stale ? "Connexion perdue" : updatedAt ? `En direct · ${updatedAt.toLocaleTimeString("fr-FR")}` : "En direct"}
            </span>
            <button type="button" onClick={() => void refresh()} className={chip} disabled={refreshing}>
              <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
              Actualiser
            </button>
            <Link href="/dashboard/billing" className={chip}>
              <ArrowLeft className="h-3.5 w-3.5" />
              Abonnement
            </Link>
          </div>
        }
      />

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <CyberStat label="Disponibles" value={stats.available} hint={`${stats.total} codes au total`} icon={Ticket} tone="cyan" ratio={share(stats.available)} />
        <CyberStat label="Activés" value={stats.redeemed} hint={`${Math.round(share(stats.redeemed) * 100)} % du stock`} icon={CheckCircle2} tone="emerald" ratio={share(stats.redeemed)} />
        <CyberStat label="Révoqués" value={stats.revoked} hint="désactivés à distance" icon={Ban} tone="rose" ratio={share(stats.revoked)} />
        <CyberStat label="Essais refusés · 24 h" value={stats.failedAttempts24h} hint="anti force brute actif" icon={ShieldCheck} tone="amber" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <GeneratePanel
          onCreated={(batchId) => {
            setCreatedBatchId(batchId);
            setBatchFilter("all");
            void refresh();
          }}
        />
        <CyberPanel className="p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-black text-white">Lots</h2>
            <span className="text-xs font-bold text-slate-500">
              {data.batches.length} lot{data.batches.length > 1 ? "s" : ""}
            </span>
          </div>
          {data.batches.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-white/10 p-8 text-center text-sm text-slate-400">
              Aucun lot pour l'instant : génère le premier avec le formulaire.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {shownBatches.map((batch) => (
                <BatchCard
                  key={batch.id}
                  batch={batch}
                  fresh={batch.id === createdBatchId}
                  busy={exporting?.batchId === batch.id ? exporting.kind : null}
                  onExport={(kind) => void exportBatch(batch, kind)}
                  onRevoke={() => setRevokeTarget({ kind: "batch", batch })}
                  onShowCodes={() => {
                    setBatchFilter(batch.id);
                    setStatus("all");
                    document.getElementById("historique")?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                />
              ))}
            </div>
          )}
          {data.batches.length > BATCHES_SHOWN && (
            <button type="button" onClick={() => setShowAllBatches((all) => !all)} className="mt-3 w-full text-center text-xs font-bold text-violet-300 hover:text-violet-200 max-md:min-h-11">
              {showAllBatches ? "Afficher moins de lots" : `Afficher les ${data.batches.length} lots`}
            </button>
          )}
        </CyberPanel>
      </div>

      <CyberPanel id="historique" className="mt-6 scroll-mt-24 p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-base font-black text-white">Historique et recherche</h2>
            <p className="mt-0.5 text-xs text-slate-400">Chaque activation garde sa preuve : étudiant, e-mail, date à la seconde, adresse IP, navigateur.</p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row lg:w-auto">
            <label className="relative block sm:w-72">
              <span className="sr-only">Rechercher un code, un nom ou un e-mail</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input type="search" value={queryInput} onChange={(event) => setQueryInput(event.target.value)} placeholder="Code, nom ou e-mail…" className={cn(field, "pl-9")} />
            </label>
            <select value={batchFilter} onChange={(event) => setBatchFilter(event.target.value)} aria-label="Lot" className={cn(field, "sm:w-56 [&>option]:bg-slate-900")}>
              <option value="all">Tous les lots</option>
              {data.batches.map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {batch.name} · {batch.partner}
                </option>
              ))}
            </select>
          </div>
        </div>
        <SegmentedControl<StatusFilter>
          className="mt-4 max-md:grid max-md:grid-cols-2 max-md:[&>button]:min-h-11"
          size="sm"
          ariaLabel="Statut des codes"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "Tous", count: counts.total },
            { value: "available", label: "Disponibles", count: counts.available },
            { value: "redeemed", label: "Activés", count: counts.redeemed },
            { value: "revoked", label: "Révoqués", count: counts.revoked },
          ]}
        />
        {data.codes.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-white/10 p-8 text-center text-sm text-slate-400">
            {query || status !== "all" || filteredBatch ? "Aucun code ne correspond à ces filtres." : "Aucun code pour l'instant : génère ton premier lot."}
          </div>
        ) : (
          <>
            <ul className="mt-4 space-y-2.5 md:hidden">
              {data.codes.map((code) => (
                <CodeCard
                  key={code.id}
                  code={code}
                  batch={batchById.get(code.batchId)}
                  open={expanded === code.id}
                  onToggle={() => setExpanded((current) => (current === code.id ? null : code.id))}
                  onCopy={(text, title) => void copy(text, title)}
                  onRevoke={() => setRevokeTarget({ kind: "code", code })}
                />
              ))}
            </ul>
            <div className="mt-4 hidden overflow-x-auto md:block">
              <table className="w-full min-w-[840px] text-left text-sm">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="pb-2 pr-3 font-bold">Code</th>
                    <th className="pb-2 pr-3 font-bold">Formule</th>
                    <th className="pb-2 pr-3 font-bold">Lot</th>
                    <th className="pb-2 pr-3 font-bold">Statut</th>
                    <th className="pb-2 pr-3 font-bold">Activation</th>
                    <th className="pb-2 text-right font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.codes.map((code) => {
                    const batch = batchById.get(code.batchId);
                    const open = expanded === code.id;
                    return (
                      <Fragment key={code.id}>
                        <tr className="border-t border-white/5 align-top transition hover:bg-white/[0.03]">
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-1.5">
                              <span className={cn("whitespace-nowrap font-mono text-[13px] font-bold tracking-wider", code.status === "revoked" ? "text-slate-500 line-through" : "text-white")}>{code.code}</span>
                              <button type="button" onClick={() => void copy(code.code, "Code copié")} className="rounded-md p-1 text-slate-500 hover:bg-white/10 hover:text-white" aria-label={`Copier ${code.code}`}>
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-300">
                              <span className={cn("h-2 w-2 rounded-full", PLAN_DOT[code.plan])} />
                              {ACTIVATION_PLAN_LABELS[code.plan].short}
                              <span className="text-slate-500">· {codeNumber(code)}</span>
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 text-xs">
                            <p className="max-w-[12rem] truncate text-slate-300">{batch?.partner ?? "—"}</p>
                            <p className="max-w-[12rem] truncate text-slate-500">{batch?.name ?? ""}</p>
                          </td>
                          <td className="py-2.5 pr-3">
                            <span className={cn("inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold", STATUS_STYLE[code.status].className)}>{STATUS_STYLE[code.status].label}</span>
                          </td>
                          <td className="py-2.5 pr-3 text-xs">
                            {code.status === "redeemed" ? (
                              <>
                                <p className="max-w-[15rem] truncate font-bold text-white">{code.redeemedName ?? code.redeemedEmail ?? code.redeemedBy}</p>
                                {code.redeemedName && <p className="max-w-[15rem] truncate text-slate-400">{code.redeemedEmail}</p>}
                                <p className="text-slate-500">{when(code.redeemedAt)}</p>
                              </>
                            ) : code.status === "revoked" ? (
                              <p className="max-w-[15rem] text-slate-400">
                                {when(code.revokedAt)}
                                {code.revokeReason ? ` · ${code.revokeReason}` : ""}
                              </p>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </td>
                          <td className="py-2.5 text-right">
                            <div className="flex justify-end gap-1.5">
                              <button type="button" onClick={() => setExpanded(open ? null : code.id)} className={cn(chip, "px-2.5 py-1.5")} aria-expanded={open}>
                                Preuve
                                <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
                              </button>
                              {code.status === "available" && (
                                <button
                                  type="button"
                                  onClick={() => setRevokeTarget({ kind: "code", code })}
                                  className={cn(chip, "border-rose-400/30 px-2.5 py-1.5 text-rose-300 hover:bg-rose-500/10 hover:text-rose-200")}
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                  Révoquer
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {open && (
                          <tr>
                            <td colSpan={6} className="pb-4 pt-1">
                              <ProofDetails code={code} batch={batch} onCopy={(text) => void copy(text, "Preuve copiée")} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        {data.truncated && <p className="mt-3 text-xs text-amber-300">Seuls les {LIST_LIMIT} premiers codes sont affichés : affine la recherche ou choisis un lot.</p>}
      </CyberPanel>

      <Dialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (open || revoking) return;
          setRevokeTarget(null);
          setRevokeReason("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{revokeTarget?.kind === "batch" ? "Révoquer tout le lot ?" : "Révoquer ce code ?"}</DialogTitle>
            <DialogDescription>
              {revokeTarget?.kind === "batch"
                ? `Les ${revokeTarget.batch.totals.available} codes encore disponibles du lot « ${revokeTarget.batch.name} » (${revokeTarget.batch.partner}) deviendront inutilisables immédiatement.`
                : revokeTarget?.kind === "code"
                  ? `Le code ${revokeTarget.code.code} deviendra inutilisable immédiatement.`
                  : ""}{" "}
              Les codes déjà activés gardent leur preuve et les abonnements en cours ne sont pas touchés.
            </DialogDescription>
          </DialogHeader>
          <label className="block text-xs font-bold text-muted-foreground">
            Motif (facultatif)
            <input
              value={revokeReason}
              onChange={(event) => setRevokeReason(event.target.value)}
              maxLength={300}
              placeholder="Fiche perdue, vol, erreur d'impression…"
              className="mt-1.5 h-11 w-full rounded-xl border border-border bg-transparent px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-rose-500/30"
            />
          </label>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={revoking}
              onClick={() => {
                setRevokeTarget(null);
                setRevokeReason("");
              }}
              className="rounded-xl border border-border px-4 py-2 text-sm font-bold text-foreground hover:bg-muted disabled:opacity-50 max-md:min-h-11"
            >
              Annuler
            </button>
            <Button type="button" onClick={() => void confirmRevoke()} isLoading={revoking} className="bg-rose-600 text-white hover:bg-rose-500 max-md:h-11">
              {!revoking && <Ban className="h-4 w-4" />}
              Révoquer
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </CyberStage>
  );
}

function GeneratePanel({ onCreated }: { onCreated: (batchId: string) => void }) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [partner, setPartner] = useState("");
  const [counts, setCounts] = useState<Record<ActivationPlanId, number>>({ ...DEFAULT_BATCH_COUNTS });
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    setName((current) => current || `Lot ${new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}`);
  }, []);

  const total = ACTIVATION_PLAN_IDS.reduce((sum, plan) => sum + counts[plan], 0);
  const value = ACTIVATION_PLAN_IDS.reduce((sum, plan) => sum + counts[plan] * activationPlanPrice(plan), 0);
  const standard = ACTIVATION_PLAN_IDS.every((plan) => counts[plan] === DEFAULT_BATCH_COUNTS[plan]);
  const packTickets = PACK_PLAN_IDS.reduce((sum, plan) => sum + counts[plan], 0);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    if (!name.trim() || !partner.trim()) {
      toast({ variant: "error", title: "Informations manquantes", description: "Indique le nom du lot et le partenaire." });
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/admin/activation-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", name: name.trim(), partner: partner.trim(), counts }),
      });
      const json = (await res.json().catch(() => null)) as { success?: boolean; error?: string; batchId?: string; total?: number } | null;
      if (!res.ok || !json?.success || !json.batchId) throw new Error(json?.error ?? "Génération impossible.");
      toast({ variant: "success", title: "Lot généré", description: `${json.total ?? total} codes uniques pour ${partner.trim()} : télécharge la fiche PDF.` });
      onCreated(json.batchId);
    } catch (error) {
      toast({ variant: "error", title: "Génération impossible", description: error instanceof Error ? error.message : "Réessaie." });
    } finally {
      setCreating(false);
    }
  }

  return (
    <CyberPanel accent="violet" className="p-4 sm:p-5">
      <form onSubmit={(event) => void create(event)} className="space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-black text-white">
            <Sparkles className="h-4 w-4 text-violet-300" />
            Nouveau lot
          </h2>
          <p className="mt-1 text-xs text-slate-400">Codes uniques tirés au hasard par le serveur et enregistrés en base uniquement.</p>
        </div>
        <label className="block text-xs font-bold text-slate-300">
          Nom du lot
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required className={cn(field, "mt-1.5")} />
        </label>
        <label className="block text-xs font-bold text-slate-300">
          Partenaire
          <input value={partner} onChange={(event) => setPartner(event.target.value)} maxLength={120} required placeholder="Librairie de la faculté…" className={cn(field, "mt-1.5")} />
        </label>
        <div className="grid grid-cols-3 gap-1.5 sm:gap-3">
          {SINGLE_PLAN_IDS.map((plan) => (
            <label key={plan} className="min-w-0 rounded-xl border border-white/10 bg-white/[0.03] px-1.5 py-2.5 text-center sm:p-2.5">
              <span className="flex flex-wrap items-center justify-center gap-1 text-[11px] font-black text-white sm:gap-1.5">
                <span className={cn("h-2 w-2 shrink-0 rounded-full", PLAN_DOT[plan])} />
                {ACTIVATION_PLAN_LABELS[plan].short}
              </span>
              <span className="mt-0.5 block text-[10px] text-slate-500">{formatDZD(activationPlanPrice(plan))}</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_CODES_PER_PLAN}
                value={counts[plan]}
                onChange={(event) => {
                  const next = clampCount(event.target.value);
                  setCounts((current) => ({ ...current, [plan]: next }));
                }}
                aria-label={`Nombre de codes ${ACTIVATION_PLAN_LABELS[plan].fr}`}
                className="mt-2 h-11 w-full min-w-0 rounded-lg sm:h-10 border border-white/15 bg-slate-950/60 text-center text-base font-black text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
              />
            </label>
          ))}
        </div>
        <details className="group rounded-xl border border-white/10 bg-white/[0.03]">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-xs font-bold text-slate-200 [&::-webkit-details-marker]:hidden">
            <Users className="h-4 w-4 text-sky-300" />
            <span className="flex-1">Packs de groupe{packTickets > 0 ? ` · ${packTickets} tickets` : ""}</span>
            <ChevronDown className="h-4 w-4 text-slate-500 transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-3 border-t border-white/10 p-3">
            <p className="text-[11px] leading-relaxed text-slate-400">Un pack se vend entier, en une fois, au prix du groupe. Chaque ami active son ticket sur son propre compte, aussitôt : pas de groupe à remplir.</p>
            {[PACK_PLAN_IDS.slice(0, 3), PACK_PLAN_IDS.slice(3)].map((plans) => (
              <div key={plans[0]} className="grid grid-cols-3 gap-1.5">
                {plans.map((plan) => (
                  <PackField key={plan} plan={plan} tickets={counts[plan]} onChange={(tickets) => setCounts((current) => ({ ...current, [plan]: tickets }))} />
                ))}
              </div>
            ))}
          </div>
        </details>
        <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/40 px-3 py-2 text-xs">
          <span className="text-slate-400">Total</span>
          <span className="font-black text-white">
            {total} codes · {formatDZD(value)}
          </span>
        </div>
        {total > MAX_CODES_PER_BATCH && <p className="text-xs font-bold text-amber-300">Un lot contient {MAX_CODES_PER_BATCH} codes au maximum : fais-en deux.</p>}
        <Button type="submit" isLoading={creating} disabled={total < 1 || total > MAX_CODES_PER_BATCH} className="w-full max-md:h-11">
          {!creating && <Sparkles className="h-4 w-4" />}
          Générer le lot ({total} codes)
        </Button>
        {!standard && (
          <button type="button" onClick={() => setCounts({ ...DEFAULT_BATCH_COUNTS })} className="w-full text-center text-xs font-bold text-violet-300 hover:text-violet-200 max-md:min-h-11">
            Revenir au lot standard 30 / 30 / 30
          </button>
        )}
      </form>
    </CyberPanel>
  );
}

/** How many whole packs of a group price: the batch holds 5 or 10 tickets for each. */
function PackField({ plan, tickets, onChange }: { plan: PackPlanId; tickets: number; onChange: (tickets: number) => void }) {
  const size = packSize(plan);
  return (
    <label className="min-w-0 rounded-xl border border-white/10 bg-white/[0.03] px-1 py-2 text-center">
      <span className="flex flex-wrap items-center justify-center gap-1 text-[11px] font-black text-white">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", PLAN_DOT[plan])} />
        {ACTIVATION_PLAN_LABELS[plan].short}
      </span>
      <span className="mt-0.5 block text-[10px] text-slate-500">{formatDZD(activationPlanPrice(plan) * size)} le pack</span>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={Math.floor(MAX_CODES_PER_PLAN / size)}
        value={tickets / size}
        onChange={(event) => onChange(Math.min(clampCount(event.target.value), Math.floor(MAX_CODES_PER_PLAN / size)) * size)}
        aria-label={`Nombre de packs ${ACTIVATION_PLAN_LABELS[plan].fr}`}
        className="mt-2 h-11 w-full min-w-0 rounded-lg border border-white/15 bg-slate-950/60 text-center text-base font-black text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30 sm:h-10"
      />
    </label>
  );
}

function BatchCard({
  batch,
  fresh,
  busy,
  onExport,
  onRevoke,
  onShowCodes,
}: {
  batch: ActivationBatchView;
  fresh: boolean;
  busy: ExportKind | null;
  onExport: (kind: ExportKind) => void;
  onRevoke: () => void;
  onShowCodes: () => void;
}) {
  const revoked = batch.revokedAt !== null;
  const totals = batch.totals;
  return (
    <div className={cn("rounded-2xl border bg-slate-950/40 p-4 transition", fresh ? "border-emerald-400/50 shadow-[0_0_30px_rgba(16,185,129,0.15)]" : "border-white/10")}>
      {fresh && (
        <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Lot créé : télécharge la fiche et remets-la au partenaire.
        </p>
      )}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-white [overflow-wrap:anywhere]">{batch.name}</p>
          <p className="mt-0.5 flex items-start gap-1.5 text-xs text-slate-400">
            <Store className="mt-px h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {batch.partner}
              <span className="text-slate-600"> · </span>
              <span className="whitespace-nowrap">{new Date(batch.createdAt).toLocaleDateString("fr-FR")}</span>
            </span>
          </p>
        </div>
        <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold", revoked ? STATUS_STYLE.revoked.className : STATUS_STYLE.available.className)}>
          {revoked ? "Lot révoqué" : `${totals.available} disponible${totals.available > 1 ? "s" : ""}`}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-1.5 sm:gap-2">
        {[...SINGLE_PLAN_IDS, ...PACK_PLAN_IDS.filter((plan) => batch.byPlan[plan].total > 0)].map((plan) => {
          const c = batch.byPlan[plan];
          return (
            <div key={plan} className={cn("min-w-0 rounded-xl border border-white/10 bg-white/[0.03] p-1.5 sm:p-2", c.total === 0 && "opacity-40")}>
              <p className="flex flex-wrap items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-400 sm:gap-1.5 sm:tracking-wider">
                <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", PLAN_DOT[plan])} />
                {ACTIVATION_PLAN_LABELS[plan].short}
              </p>
              <p className="mt-0.5 text-sm font-black text-white">
                {c.redeemed}
                <span className="text-xs font-bold text-slate-500"> / {c.total}</span>
              </p>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                <div className={cn("h-full rounded-full", PLAN_DOT[plan])} style={{ width: `${c.total ? Math.round((c.redeemed / c.total) * 100) : 0}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-slate-500">
        {totals.redeemed} activé{totals.redeemed > 1 ? "s" : ""} sur {totals.total}
        {totals.revoked ? ` · ${totals.revoked} révoqué${totals.revoked > 1 ? "s" : ""}` : ""}
        {batch.revokeReason ? ` · motif : ${batch.revokeReason}` : ""}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" onClick={() => onExport("pdf")} isLoading={busy === "pdf"} disabled={busy !== null} className="max-sm:w-full max-md:h-11">
          {busy !== "pdf" && <Download className="h-4 w-4" />}
          <span className="xl:hidden">Fiche PDF ({totals.total} codes)</span>
          <span className="hidden xl:inline">Télécharger la fiche PDF ({totals.total} codes)</span>
        </Button>
        <button type="button" className={chip} onClick={() => onExport("print")} disabled={busy !== null}>
          {busy === "print" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
          Imprimer
        </button>
        {totals.available > 0 && !revoked && (
          <button type="button" className={chip} onClick={() => onExport("tickets")} disabled={busy !== null}>
            {busy === "tickets" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <QrCode className="h-3.5 w-3.5" />}
            Tickets QR à découper
          </button>
        )}
        <button type="button" className={chip} onClick={() => onExport("csv")} disabled={busy !== null}>
          {busy === "csv" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />}
          CSV
        </button>
        <button type="button" className={chip} onClick={onShowCodes}>
          <Search className="h-3.5 w-3.5" />
          Voir les codes
        </button>
        {!revoked && totals.available > 0 && (
          <button type="button" className={cn(chip, "border-rose-400/30 text-rose-300 hover:bg-rose-500/10 hover:text-rose-200")} onClick={onRevoke}>
            <Ban className="h-3.5 w-3.5" />
            Révoquer le lot
          </button>
        )}
      </div>
    </div>
  );
}

/** One code on phones: the whole code, its formula, status, lot, student and proof, with no sideways scrolling. */
function CodeCard({
  code,
  batch,
  open,
  onToggle,
  onCopy,
  onRevoke,
}: {
  code: ActivationCodeView;
  batch: ActivationBatchView | undefined;
  open: boolean;
  onToggle: () => void;
  onCopy: (text: string, title: string) => void;
  onRevoke: () => void;
}) {
  return (
    <li className="rounded-2xl border border-white/10 bg-slate-950/40 p-3">
      <div className="flex items-center gap-1">
        <span className={cn("min-w-0 font-mono text-sm font-bold tracking-wider [overflow-wrap:anywhere]", code.status === "revoked" ? "text-slate-500 line-through" : "text-white")}>{code.code}</span>
        <button
          type="button"
          onClick={() => onCopy(code.code, "Code copié")}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-white/10 hover:text-white"
          aria-label={`Copier ${code.code}`}
        >
          <Copy className="h-4 w-4" />
        </button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-slate-300">
          <span className={cn("h-2 w-2 shrink-0 rounded-full", PLAN_DOT[code.plan])} />
          <span className="font-bold">{ACTIVATION_PLAN_LABELS[code.plan].short}</span>
          <span className="text-slate-500">· {codeNumber(code)}</span>
        </span>
        <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold", STATUS_STYLE[code.status].className)}>{STATUS_STYLE[code.status].label}</span>
      </div>
      <p className="mt-1.5 flex items-start gap-1.5 text-xs text-slate-400">
        <Store className="mt-px h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{batch ? `${batch.partner} · ${batch.name}` : "—"}</span>
      </p>
      {code.status === "redeemed" ? (
        <div className="mt-2 rounded-xl border border-white/5 bg-white/[0.03] px-2.5 py-2 text-xs">
          <p className="font-bold text-white [overflow-wrap:anywhere]">{code.redeemedName ?? code.redeemedEmail ?? code.redeemedBy}</p>
          {code.redeemedName && <p className="text-slate-400 [overflow-wrap:anywhere]">{code.redeemedEmail}</p>}
          <p className="mt-0.5 text-slate-500">Activé le {when(code.redeemedAt)}</p>
        </div>
      ) : code.status === "revoked" ? (
        <p className="mt-2 text-xs text-slate-400 [overflow-wrap:anywhere]">
          Révoqué le {when(code.revokedAt)}
          {code.revokeReason ? ` · ${code.revokeReason}` : ""}
        </p>
      ) : null}
      <div className={cn("mt-3 grid gap-2", code.status === "available" ? "grid-cols-2" : "grid-cols-1")}>
        <button type="button" onClick={onToggle} className={cn(chip, "min-h-11 justify-center")} aria-expanded={open}>
          Preuve
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
        </button>
        {code.status === "available" && (
          <button type="button" onClick={onRevoke} className={cn(chip, "min-h-11 justify-center border-rose-400/30 text-rose-300 hover:bg-rose-500/10 hover:text-rose-200")}>
            <Ban className="h-3.5 w-3.5" />
            Révoquer
          </button>
        )}
      </div>
      {open && (
        <div className="mt-3">
          <ProofDetails code={code} batch={batch} onCopy={(text) => onCopy(text, "Preuve copiée")} />
        </div>
      )}
    </li>
  );
}

function ProofDetails({ code, batch, onCopy }: { code: ActivationCodeView; batch: ActivationBatchView | undefined; onCopy: (text: string) => void }) {
  const items: [string, string][] = [];
  if (code.status === "redeemed") {
    items.push(
      ["Étudiant", code.redeemedName ?? "—"],
      ["E-mail", code.redeemedEmail ?? "—"],
      ["ID utilisateur", code.redeemedBy ?? "—"],
      ["Activé le", when(code.redeemedAt)],
      ["Adresse IP", code.redeemedIp ?? "—"],
      ["Navigateur", code.redeemedUserAgent ?? "—"],
      ["Abonnement avant", code.previousPeriodEnd ? `actif jusqu'au ${when(code.previousPeriodEnd)}` : "aucun abonnement en cours"],
      ["Abonnement après", `actif jusqu'au ${when(code.newPeriodEnd)}`]
    );
  } else if (code.status === "revoked") {
    items.push(["Révoqué le", when(code.revokedAt)], ["Révoqué par", code.revokedBy ?? "—"], ["Motif", code.revokeReason ?? "—"]);
  } else {
    items.push(["Statut", "Pas encore activé"]);
  }
  items.push(["Lot", batch ? `${batch.name} · ${batch.partner}` : code.batchId], ["Section", `${ACTIVATION_PLAN_LABELS[code.plan].fr} · ${codeNumber(code)}`], ["Créé le", when(code.createdAt)]);
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-950/50 p-4">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2">
        {items.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</dt>
            <dd className="mt-0.5 text-xs text-slate-200 [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      {code.status === "redeemed" && (
        <button type="button" className={cn(chip, "mt-4")} onClick={() => onCopy(proofText(code, batch))}>
          <ClipboardCopy className="h-3.5 w-3.5" />
          Copier la preuve
        </button>
      )}
    </div>
  );
}
