"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { AlertTriangle, Banknote, CheckCircle2, Clock3, Copy, Database, ExternalLink, Mail, RefreshCw, Search, ShieldAlert, ShieldCheck, X, XCircle, ZoomIn, ZoomOut } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TabProps } from "@/components/admin/AdminConsole";
import { PaymentAlertsCard } from "@/components/admin/PaymentAlertsCard";
import {
  BARIDIMOB_PLAN_IDS,
  BARIDIMOB_RIP,
  baridiPlanAmount,
  baridiPlanLabel,
  formatRip,
  ripVerdict,
  type BaridiAdminData,
  type BaridiAdminFilter,
  type BaridiAdminRow,
  type BaridiPlanId,
  type BaridiStatus,
  type FraudLevel,
  type ReceiptFlag,
} from "@/lib/baridimob";
import { formatDZD } from "@/lib/pricing";
import {
  EmptyState,
  ErrorBanner,
  Kpi,
  Segmented,
  SkeletonBlock,
  Spinner,
  buttonClass,
  copyText,
  fmtDZD,
  fmtDate,
  fmtDateTime,
  inputClass,
  invalidateAdminData,
  normalizeSearch,
  postAdmin,
  timeAgo,
  useAdminData,
  useFlash,
  useNow,
} from "@/components/admin/ui";

/**
 * BaridiMob receipts (admin): who paid what and when, the receipt itself
 * (thumbnail + full-screen zoom), what the automatic check found (red ✕ when
 * suspicious), and one click to activate 800 / 1 600 / 2 900 DA — the student
 * is e-mailed at once — or to refuse with a reason the student sees.
 */

const API = "/api/admin/baridimob";
const FILTERS: { id: BaridiAdminFilter; label: string }[] = [
  { id: "pending", label: "À traiter" },
  { id: "activated", label: "Activés" },
  { id: "rejected", label: "Refusés" },
  { id: "all", label: "Tous" },
];
const SHORT: Record<BaridiPlanId, string> = { individual_monthly: "1 mois", individual_quad: "4 mois", individual_annual: "1 an" };
const REJECT_REASONS = ["Montant incorrect", "RIP destinataire incorrect", "Virement non abouti", "Reçu illisible ou incomplet", "Reçu déjà utilisé", "Reçu falsifié ou généré"];
const STATUS: Record<BaridiStatus, { label: string; className: string }> = {
  pending: { label: "En attente", className: "bg-amber-500/10 text-amber-800 ring-amber-500/25 dark:text-amber-300" },
  processing: { label: "Activation…", className: "bg-sky-500/10 text-sky-700 ring-sky-500/25 dark:text-sky-300" },
  activated: { label: "Activé", className: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300" },
  rejected: { label: "Refusé", className: "bg-rose-500/10 text-rose-700 ring-rose-500/25 dark:text-rose-300" },
  replaced: { label: "Remplacé", className: "bg-zinc-500/10 text-zinc-600 ring-zinc-500/20 dark:text-zinc-300" },
};
/** Signed links live 10 minutes: one is kept 8 minutes so a refresh never reloads every picture. */
const URL_KEEP_MS = 8 * 60_000;
/** The automatic reading lands a few seconds after the upload. */
const READ_GRACE_MS = 3 * 60_000;

interface ActionReply {
  success: true;
  row: BaridiAdminRow;
  email?: { ok: boolean; status: string };
  plan?: BaridiPlanId;
}

interface Feedback {
  tone: "ok" | "error";
  text: string;
}

const planChip = (plan: BaridiPlanId) => `${formatDZD(baridiPlanAmount(plan))} · ${SHORT[plan]}`;
const fullName = (row: BaridiAdminRow) => `${row.firstName} ${row.lastName}`.trim();

function emailLabel(status: string | null): { text: string; ok: boolean } {
  if (!status) return { text: "E-mail : —", ok: false };
  if (status === "sent") return { text: "E-mail de confirmation envoyé", ok: true };
  if (status === "no_email") return { text: "Aucune adresse e-mail sur ce compte", ok: false };
  if (status === "not_configured") return { text: "E-mail non envoyé : Resend non configuré", ok: false };
  return { text: `E-mail en échec (${status.replace(/^failed:/, "")})`, ok: false };
}

function readError(code: string | null | undefined): string {
  if (code === "quota") return "quota Gemini atteint";
  if (code === "timeout") return "délai dépassé";
  if (code === "unreadable") return "réponse illisible";
  return "service injoignable";
}

/** The refusal reason the findings point to, pre-selected for the admin. */
function suggestedReason(flags: ReceiptFlag[]): string {
  const codes = flags.map((flag) => flag.code).join(" ");
  if (/rip_mismatch/.test(codes)) return "RIP destinataire incorrect";
  if (/failed_transfer/.test(codes)) return "Virement non abouti";
  if (/amount_low/.test(codes)) return "Montant incorrect";
  if (/dup_|reused/.test(codes)) return "Reçu déjà utilisé";
  if (/ai_|editor/.test(codes)) return "Reçu falsifié ou généré";
  if (/not_receipt/.test(codes)) return "Reçu illisible ou incomplet";
  return "";
}

function sortFlags(flags: ReceiptFlag[]): ReceiptFlag[] {
  return flags.slice().sort((a, b) => (a.level === b.level ? 0 : a.level === "danger" ? -1 : 1));
}

function FraudBadge({ level }: { level: FraudLevel }) {
  if (level === "suspicious") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white shadow-[0_0_12px_rgba(225,29,72,0.4)]">
        <X className="h-3 w-3" strokeWidth={3} aria-hidden />
        Suspect
      </span>
    );
  }
  if (level === "warning") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
        <AlertTriangle className="h-3 w-3" aria-hidden />À vérifier
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
      <ShieldCheck className="h-3 w-3" aria-hidden />
      Aucune anomalie
    </span>
  );
}

function ReadItem({ label, value, tone, mono, wide }: { label: string; value: string; tone?: "ok" | "bad" | "warn"; mono?: boolean; wide?: boolean }) {
  return (
    <div className={cn("min-w-0", wide && "col-span-2 xl:col-span-1")}>
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "mt-0.5 flex items-center gap-1 font-semibold [overflow-wrap:anywhere]",
          mono && "font-mono",
          tone === "ok" && "text-emerald-700 dark:text-emerald-300",
          tone === "bad" && "text-rose-700 dark:text-rose-300",
          tone === "warn" && "text-amber-800 dark:text-amber-300"
        )}
      >
        {tone === "ok" ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden /> : tone === "bad" ? <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
        {value}
      </dd>
    </div>
  );
}

function ReadBox({ row, autoRead, now, busy, onReread }: { row: BaridiAdminRow; autoRead: boolean; now: number; busy: boolean; onReread: () => void }) {
  const read = row.read;
  const reread = autoRead ? (
    <button type="button" onClick={onReread} disabled={busy} className="inline-flex items-center gap-1 font-semibold text-primary-700 underline-offset-2 hover:underline disabled:opacity-50 dark:text-primary-300">
      {busy ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
      Relire
    </button>
  ) : null;
  if (!read || read.status !== "done") {
    const reading = !read && autoRead && now - Date.parse(row.createdAt) < READ_GRACE_MS;
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-border/60 bg-muted/40 px-2.5 py-2 text-xs text-muted-foreground">
        {reading ? (
          <>
            <Spinner className="h-3.5 w-3.5" /> Lecture du reçu en cours (RIP, montant, date)…
          </>
        ) : (
          <>
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden />
            <span className="min-w-0 flex-1">
              {read?.status === "failed"
                ? `Lecture automatique indisponible (${readError(read.error)})`
                : autoRead
                  ? "Reçu pas encore lu automatiquement"
                  : "Lecture automatique désactivée"}{" "}
              — vérifie le RIP et le montant sur l&apos;image.
            </span>
            {reread}
          </>
        )}
      </div>
    );
  }
  const verdict = ripVerdict(read.rip);
  const expected = baridiPlanAmount(row.plan);
  const amountTone = read.amount == null ? "warn" : read.amount < expected ? "bad" : read.amount === expected ? "ok" : "warn";
  return (
    <div className="rounded-xl border border-border/60 bg-muted/40 p-2.5 text-xs">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-muted-foreground">Lu sur le reçu</span>
        {reread}
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 xl:grid-cols-4">
        <ReadItem label="RIP destinataire" value={read.rip ? formatRip(read.rip) : "non lisible"} tone={verdict === "match" ? "ok" : verdict === "mismatch" ? "bad" : "warn"} mono wide />
        <ReadItem label="Montant" value={read.amount != null ? formatDZD(read.amount) : "non lisible"} tone={amountTone} />
        <ReadItem label="Date" value={read.date ? fmtDate(`${read.date}T12:00:00+01:00`) : "—"} />
        <ReadItem label="Référence" value={read.reference ?? "—"} mono />
      </dl>
    </div>
  );
}

function ReceiptViewer({ row, url, onClose }: { row: BaridiAdminRow; url: string; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "+" || event.key === "=") setZoom((z) => Math.min(4, z + 0.5));
      else if (event.key === "-") setZoom((z) => Math.max(1, z - 0.5));
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);
  const closeOnBackdrop = (event: ReactMouseEvent) => {
    if (event.target === event.currentTarget) onClose();
  };
  return (
    <div role="dialog" aria-modal="true" aria-label={`Reçu de ${fullName(row)}`} className="fixed inset-0 z-[70] flex flex-col bg-black/90 backdrop-blur-sm">
      <div className="flex items-center gap-2 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-white">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">
            {fullName(row)} · {planChip(row.plan)}
          </p>
          <p className="truncate text-[11px] text-white/60">RIP attendu : {formatRip(BARIDIMOB_RIP)}</p>
        </div>
        <button type="button" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} disabled={zoom <= 1} aria-label="Dézoomer" className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 disabled:opacity-40">
          <ZoomOut className="h-5 w-5" />
        </button>
        <span className="w-12 text-center text-xs tabular-nums text-white/70">{Math.round(zoom * 100)} %</span>
        <button type="button" onClick={() => setZoom((z) => Math.min(4, z + 0.5))} disabled={zoom >= 4} aria-label="Zoomer" className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 disabled:opacity-40">
          <ZoomIn className="h-5 w-5" />
        </button>
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Ouvrir l'original" className="hidden h-10 w-10 items-center justify-center rounded-xl bg-white/10 sm:flex">
          <ExternalLink className="h-5 w-5" />
        </a>
        <button type="button" onClick={onClose} aria-label="Fermer" className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain" onClick={closeOnBackdrop}>
        <div className="flex min-h-full min-w-full items-start justify-center p-3" onClick={closeOnBackdrop}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a private receipt behind a 10-minute signed link: next/image would copy it through the optimiser */}
          <img
            src={url}
            alt={`Reçu de ${fullName(row)}`}
            onDoubleClick={() => setZoom((z) => (z === 1 ? 2 : 1))}
            style={zoom === 1 ? undefined : { height: `calc((100vh - 5rem) * ${zoom})`, maxWidth: "none" }}
            className={cn("rounded-lg bg-white", zoom === 1 && "max-h-[calc(100vh-5rem)] max-w-full object-contain")}
          />
        </div>
      </div>
    </div>
  );
}

function ReceiptCard({
  row,
  url,
  autoRead,
  now,
  busy,
  feedback,
  onZoom,
  onImageError,
  onActivate,
  onReject,
  onReread,
  onResend,
  onOpenStudent,
}: {
  row: BaridiAdminRow;
  url: string | null;
  autoRead: boolean;
  now: number;
  busy: string | null;
  feedback: Feedback | null;
  onZoom: () => void;
  onImageError: () => void;
  onActivate: (plan: BaridiPlanId) => void;
  onReject: (reason: string) => void;
  onReread: () => void;
  onResend: () => void;
  onOpenStudent: () => void;
}) {
  const [confirmPlan, setConfirmPlan] = useState<BaridiPlanId | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [flash, trigger] = useFlash();
  const open = row.status === "pending" || row.status === "processing";
  const suspicious = row.fraudLevel === "suspicious";
  const name = fullName(row);

  function askActivate(plan: BaridiPlanId) {
    if (suspicious || plan !== row.plan) setConfirmPlan(plan);
    else onActivate(plan);
  }

  return (
    <article
      className={cn(
        "rounded-2xl border bg-card p-3 shadow-sm sm:p-4",
        suspicious ? "border-rose-500/60 bg-rose-500/[0.03] ring-1 ring-rose-500/25" : row.fraudLevel === "warning" ? "border-amber-500/40" : "border-border/70"
      )}
    >
      <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-3 sm:grid-cols-[104px_minmax(0,1fr)] sm:grid-rows-[auto_1fr] sm:gap-x-4 sm:gap-y-2">
        <button
          type="button"
          onClick={onZoom}
          disabled={!url}
          aria-label={`Agrandir le reçu de ${name}`}
          className="group relative h-[132px] w-[88px] overflow-hidden rounded-xl border border-border bg-muted sm:row-span-2 sm:h-[156px] sm:w-[104px]"
        >
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element -- a private receipt behind a 10-minute signed link
            <img src={url} alt="" loading="lazy" decoding="async" onError={onImageError} className="h-full w-full object-cover object-top transition duration-200 group-hover:scale-[1.04]" />
          ) : (
            <span className="flex h-full items-center justify-center p-2 text-center text-[10px] text-muted-foreground">Aperçu indisponible</span>
          )}
          <span dir="rtl" lang="ar" className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-center text-[10px] font-semibold text-white">
            صورة الوصل
          </span>
          {suspicious && (
            <span className="absolute left-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg ring-2 ring-white dark:ring-zinc-900" title="Reçu suspect">
              <X className="h-4 w-4" strokeWidth={3.5} aria-hidden />
            </span>
          )}
          {url && (
            <span className="absolute right-1 top-1 rounded-md bg-black/55 p-1 text-white opacity-80 transition group-hover:opacity-100">
              <ZoomIn className="h-3.5 w-3.5" aria-hidden />
            </span>
          )}
        </button>

        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={onOpenStudent} className="min-w-0 text-left text-sm font-semibold underline-offset-2 [overflow-wrap:anywhere] hover:underline sm:text-base">
              <span className="text-muted-foreground">Prénom</span> {row.firstName} <span className="text-muted-foreground">· Nom</span> {row.lastName}
            </button>
            <FraudBadge level={row.fraudLevel} />
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1", STATUS[row.status].className)}>{STATUS[row.status].label}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {row.email ? (
              <button
                type="button"
                onClick={() => void copyText(row.email ?? "").then((ok) => ok && trigger("email"))}
                className="inline-flex min-w-0 items-center gap-1 hover:text-foreground"
                title="Copier l'e-mail"
              >
                <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">{row.email}</span>
                {flash === "email" ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-label="Copié" /> : null}
              </button>
            ) : (
              <span>Sans e-mail</span>
            )}
            <span className="inline-flex items-center gap-1">
              <Clock3 className="h-3.5 w-3.5" aria-hidden />
              {fmtDateTime(row.createdAt)} · {timeAgo(row.createdAt, now)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-lg bg-amber-400/15 px-2 py-0.5 text-xs font-bold text-amber-800 ring-1 ring-amber-500/30 dark:text-amber-200">{planChip(row.plan)}</span>
            <span className="rounded-lg bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              Réf. saisie : <span className="font-mono font-semibold text-foreground">{row.reference ?? "—"}</span>
            </span>
          </div>
        </div>
        <div className="col-span-2 min-w-0 space-y-2 sm:col-span-1 sm:col-start-2">
          <ReadBox row={row} autoRead={autoRead} now={now} busy={busy === "reread"} onReread={onReread} />
          {row.flags.length ? (
            <ul className="space-y-1">
              {sortFlags(row.flags).map((flag, index) => (
                <li key={`${flag.code}-${index}`} className={cn("flex items-start gap-1.5 text-xs leading-snug", flag.level === "danger" ? "text-rose-700 dark:text-rose-300" : "text-amber-800 dark:text-amber-300")}>
                  {flag.level === "danger" ? <XCircle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /> : <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />}
                  <span className="min-w-0">{flag.label}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-start gap-1.5 text-xs leading-snug text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                Aucune anomalie détectée{" "}
                <span className="text-muted-foreground">— doublons, métadonnées{row.read?.status === "done" ? " et lecture du reçu" : ""} contrôlés ; confirme toujours le montant et le RIP sur l&apos;image.</span>
              </span>
            </p>
          )}
        </div>
      </div>

      {open && (
        <div className="mt-3 border-t border-border/60 pt-3">
          {row.status === "processing" && (
            <p className="mb-2 text-xs text-sky-700 dark:text-sky-300">Activation commencée — si rien ne bouge d&apos;ici 2 minutes, clique à nouveau sur la formule pour la terminer (jamais de double activation).</p>
          )}
          {confirmPlan ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/5 p-2.5">
              <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-300" aria-hidden />
              <p className="min-w-0 flex-1 text-xs">
                {suspicious ? "Reçu signalé suspect. " : ""}
                {confirmPlan !== row.plan ? `L'étudiant a déclaré « ${planChip(row.plan)} ». ` : ""}
                Activer <strong>« {planChip(confirmPlan)} »</strong> ?
              </p>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  const plan = confirmPlan;
                  setConfirmPlan(null);
                  onActivate(plan);
                }}
                className={cn(buttonClass.primary, "min-h-[40px] px-3 text-xs")}
              >
                Oui, activer
              </button>
              <button type="button" onClick={() => setConfirmPlan(null)} className={cn(buttonClass.ghost, "min-h-[40px] px-3 text-xs")}>
                Annuler
              </button>
            </div>
          ) : rejecting ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3">
              <p className="text-xs font-semibold">Motif du refus — l&apos;étudiant le verra sur sa page Abonnement</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {REJECT_REASONS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setReason(preset)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs transition-colors",
                      reason === preset ? "border-rose-500/60 bg-rose-500/15 font-semibold text-rose-700 dark:text-rose-200" : "border-border text-muted-foreground hover:bg-muted"
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input value={reason} onChange={(event) => setReason(event.target.value.slice(0, 300))} placeholder="Ou écris le motif…" className={cn(inputClass, "mt-2")} />
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    setRejecting(false);
                    onReject(reason.trim());
                  }}
                  className={cn(buttonClass.danger, "min-h-[40px] px-3 text-xs")}
                >
                  {busy === "reject" ? <Spinner /> : <XCircle className="h-4 w-4" aria-hidden />}
                  Confirmer le refus
                </button>
                <button type="button" onClick={() => setRejecting(false)} className={cn(buttonClass.ghost, "min-h-[40px] px-3 text-xs")}>
                  Annuler
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-full text-[11px] font-semibold uppercase tracking-wide text-muted-foreground sm:w-auto">Activer en 1 clic</span>
              {BARIDIMOB_PLAN_IDS.map((plan) => (
                <button
                  key={plan}
                  type="button"
                  disabled={busy !== null}
                  onClick={() => askActivate(plan)}
                  title={baridiPlanLabel(plan)}
                  className={cn(plan === row.plan ? buttonClass.primary : buttonClass.ghost, "min-h-[40px] flex-1 px-3 text-xs sm:flex-none sm:text-sm")}
                >
                  {busy === `activate:${plan}` ? <Spinner /> : <CheckCircle2 className="hidden h-4 w-4 sm:block" aria-hidden />}
                  <span className="flex flex-col items-center leading-tight sm:flex-row sm:gap-1">
                    <span className="whitespace-nowrap font-semibold">{formatDZD(baridiPlanAmount(plan))}</span>
                    <span className="text-[11px] sm:text-sm">
                      <span className="hidden sm:inline">· </span>
                      {SHORT[plan]}
                    </span>
                  </span>
                </button>
              ))}
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  setReason(suggestedReason(row.flags));
                  setRejecting(true);
                }}
                className={cn(buttonClass.danger, "min-h-[40px] basis-full px-3 text-xs sm:basis-auto sm:text-sm")}
              >
                <XCircle className="h-4 w-4" aria-hidden />
                Refuser
              </button>
            </div>
          )}
        </div>
      )}

      {row.status === "activated" && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border/60 pt-3 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4" aria-hidden />« {baridiPlanLabel(row.activatedPlan ?? row.plan)} » activé {row.reviewedAt ? `le ${fmtDateTime(row.reviewedAt)}` : ""}
          </span>
          {row.periodEnd && <span className="text-muted-foreground">Accès jusqu&apos;au {fmtDate(row.periodEnd)}</span>}
          <span className={cn("inline-flex items-center gap-1", emailLabel(row.emailStatus).ok ? "text-emerald-700 dark:text-emerald-300" : "text-amber-800 dark:text-amber-300")}>
            <Mail className="h-3.5 w-3.5" aria-hidden />
            {emailLabel(row.emailStatus).text}
          </span>
          <button type="button" disabled={busy !== null} onClick={onResend} className={cn(buttonClass.ghost, "min-h-[36px] px-3 text-xs")}>
            {busy === "resend" ? <Spinner /> : <Mail className="h-3.5 w-3.5" aria-hidden />}
            Renvoyer l&apos;e-mail
          </button>
        </div>
      )}
      {row.status === "rejected" && (
        <p className="mt-3 border-t border-border/60 pt-3 text-xs text-rose-700 dark:text-rose-300">
          Refusé {row.reviewedAt ? `le ${fmtDateTime(row.reviewedAt)}` : ""}
          {row.rejectReason ? ` — motif : ${row.rejectReason}` : ""}
          {row.emailStatus ? ` · ${row.emailStatus === "sent" ? "E-mail envoyé" : emailLabel(row.emailStatus).text}` : ""}
        </p>
      )}

      {feedback && (
        <p
          role="status"
          className={cn(
            "mt-3 rounded-xl px-3 py-2 text-xs font-medium",
            feedback.tone === "ok" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-rose-500/10 text-rose-700 dark:text-rose-300"
          )}
        >
          {feedback.text}
        </p>
      )}
    </article>
  );
}

export default function BaridiMobTab({ onOpenStudent, sub }: TabProps) {
  const [filter, setFilter] = useState<BaridiAdminFilter>(() => (FILTERS.some((f) => f.id === sub) ? (sub as BaridiAdminFilter) : "pending"));
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const url = `${API}?filter=${filter}`;
  const { data, error, loading, reload, replace } = useAdminData<BaridiAdminData>(url, { maxAgeMs: 15_000, pollMs: 60_000 });
  const now = useNow(30_000);
  const [busy, setBusy] = useState<{ id: string; action: string } | null>(null);
  const [feedback, setFeedback] = useState<Record<string, Feedback>>({});
  const [zoomed, setZoomed] = useState<string | null>(null);
  const [ripFlash, triggerRip] = useFlash();
  const urls = useRef(new Map<string, { url: string; at: number }>());
  const lastImageReload = useRef(0);

  /** The first signed link of each receipt is kept while it is valid: a refresh never reloads the pictures. */
  const stableUrl = useCallback((row: BaridiAdminRow): string | null => {
    const kept = urls.current.get(row.id);
    if (kept && (Date.now() - kept.at < URL_KEEP_MS || !row.receiptUrl)) return kept.url;
    if (!row.receiptUrl) return null;
    urls.current.set(row.id, { url: row.receiptUrl, at: Date.now() });
    return row.receiptUrl;
  }, []);

  const onImageError = useCallback(
    (id: string) => {
      urls.current.delete(id);
      if (Date.now() - lastImageReload.current < 30_000) return;
      lastImageReload.current = Date.now();
      reload();
    },
    [reload]
  );

  const rows = useMemo(() => {
    const all = data?.rows ?? [];
    const needle = normalizeSearch(deferredQuery);
    if (!needle) return all;
    return all.filter((row) => normalizeSearch(`${row.firstName} ${row.lastName} ${row.email ?? ""} ${row.reference ?? ""} ${row.read?.reference ?? ""}`).includes(needle));
  }, [data, deferredQuery]);

  function merge(next: BaridiAdminRow, previous: BaridiAdminRow) {
    if (!data) return;
    const counts = { ...data.counts };
    const wasOpen = previous.status === "pending" || previous.status === "processing";
    const isOpen = next.status === "pending" || next.status === "processing";
    if (wasOpen && !isOpen) {
      counts.pending = Math.max(0, counts.pending - 1);
      if (previous.fraudLevel === "suspicious") counts.suspicious = Math.max(0, counts.suspicious - 1);
    } else if (isOpen && previous.fraudLevel !== next.fraudLevel) {
      if (previous.fraudLevel === "suspicious") counts.suspicious = Math.max(0, counts.suspicious - 1);
      if (next.fraudLevel === "suspicious") counts.suspicious += 1;
    }
    if (previous.status !== "activated" && next.status === "activated") {
      counts.activatedMonth += 1;
      counts.revenueMonth += baridiPlanAmount(next.activatedPlan ?? next.plan);
    }
    replace({ ...data, counts, rows: data.rows.map((row) => (row.id === next.id ? { ...next, receiptUrl: row.receiptUrl } : row)) });
  }

  async function act(row: BaridiAdminRow, action: string, body: Record<string, unknown>, success: (reply: ActionReply) => string) {
    if (busy) return;
    setBusy({ id: row.id, action });
    setFeedback((all) => {
      const next = { ...all };
      delete next[row.id];
      return next;
    });
    try {
      const reply = await postAdmin<ActionReply>(API, { id: row.id, ...body });
      merge(reply.row, row);
      setFeedback((all) => ({ ...all, [row.id]: { tone: "ok", text: success(reply) } }));
      if (action.startsWith("activate") || action === "reject") invalidateAdminData("/api/admin/", url);
    } catch (cause) {
      setFeedback((all) => ({ ...all, [row.id]: { tone: "error", text: cause instanceof Error ? cause.message : "Action impossible — réessaie." } }));
      if (cause instanceof Error && /actualise/.test(cause.message)) reload();
    } finally {
      setBusy(null);
    }
  }

  const activate = (row: BaridiAdminRow, plan: BaridiPlanId) =>
    act(row, `activate:${plan}`, { action: "activate", plan }, (reply) => {
      const email = reply.email ? emailLabel(reply.email.status) : null;
      const activated = reply.plan ?? plan;
      return `Abonnement « ${baridiPlanLabel(activated)} » activé pour ${fullName(row)}.${email ? ` ${email.text}.` : ""}`;
    });

  const zoomRow = zoomed ? (data?.rows ?? []).find((row) => row.id === zoomed) ?? null : null;
  const zoomUrl = zoomRow ? stableUrl(zoomRow) : null;
  const counts = data?.counts;

  return (
    <div className="space-y-4">
      {data?.missing === "migration" && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
          <Database className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p className="min-w-0">
            <strong className="font-semibold">Migration SQL à appliquer</strong> — exécute <code className="rounded bg-amber-500/15 px-1">supabase/migrations/20261216_baridimob_payments.sql</code> dans l&apos;éditeur SQL
            Supabase. Tant qu&apos;elle n&apos;est pas appliquée, « Payer par BaridiMob » reste invisible pour les étudiants : rien d&apos;autre n&apos;est touché.
          </p>
        </div>
      )}
      <PaymentAlertsCard />
      {data && data.available && data.autoRead === false && (
        <p className="rounded-2xl border border-border/70 bg-muted/50 p-3 text-xs text-muted-foreground">
          Lecture automatique des reçus désactivée (clé Gemini absente ou BARIDIMOB_AUTO_READ=off) : les doublons et les métadonnées restent contrôlés, vérifie le RIP et le montant sur chaque image.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={<Clock3 className="h-4 w-4" />} label="À traiter" value={counts ? counts.pending : "—"} tone="amber" onClick={() => setFilter("pending")} />
        <Kpi
          icon={<ShieldAlert className="h-4 w-4" />}
          label="Signalés (✕)"
          value={counts ? counts.suspicious : "—"}
          tone="rose"
          sub="reçus suspects en attente"
          onClick={() => setFilter("pending")}
        />
        <Kpi icon={<CheckCircle2 className="h-4 w-4" />} label="Activés ce mois" value={counts ? counts.activatedMonth : "—"} tone="emerald" onClick={() => setFilter("activated")} />
        <Kpi icon={<Banknote className="h-4 w-4" />} label="Encaissé ce mois" value={counts ? fmtDZD(counts.revenueMonth) : "—"} tone="violet" />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Segmented
          value={filter}
          options={FILTERS.map((f) => ({ ...f, count: f.id === "pending" && counts ? counts.pending : undefined }))}
          onChange={(id) => {
            setFilter(id);
            setFeedback({});
          }}
        />
        <label className="relative block sm:w-72">
          <span className="sr-only">Rechercher</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nom, e-mail, référence…" className={cn(inputClass, "pl-9")} />
        </label>
      </div>

      <button
        type="button"
        onClick={() => void copyText(BARIDIMOB_RIP).then((ok) => ok && triggerRip("rip"))}
        className="inline-flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100"
      >
        <span className="font-semibold">RIP officiel attendu sur chaque reçu :</span>
        <span className="font-mono font-bold">{formatRip(BARIDIMOB_RIP)}</span>
        {ripFlash === "rip" ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-label="Copié" /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
      </button>

      {error && !data ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {loading && !data ? (
        <div className="space-y-3">
          <SkeletonBlock className="h-44" />
          <SkeletonBlock className="h-44" />
        </div>
      ) : null}

      {data && data.available && (
        <div className="space-y-3">
          {rows.length === 0 ? (
            <EmptyState>
              {deferredQuery
                ? "Aucun reçu ne correspond à cette recherche."
                : filter === "pending"
                  ? "Aucun reçu en attente — les nouveaux reçus apparaissent ici automatiquement."
                  : filter === "activated"
                    ? "Aucun reçu activé pour l'instant."
                    : filter === "rejected"
                      ? "Aucun reçu refusé."
                      : "Aucun reçu BaridiMob pour l'instant."}
            </EmptyState>
          ) : (
            rows.map((row) => (
              <ReceiptCard
                key={row.id}
                row={row}
                url={stableUrl(row)}
                autoRead={data.autoRead !== false}
                now={now}
                busy={busy?.id === row.id ? busy.action : busy ? "other" : null}
                feedback={feedback[row.id] ?? null}
                onZoom={() => setZoomed(row.id)}
                onImageError={() => onImageError(row.id)}
                onActivate={(plan) => void activate(row, plan)}
                onReject={(reason) =>
                  void act(row, "reject", { action: "reject", reason }, (reply) => {
                    const told = `Reçu refusé — ${fullName(row)} voit le motif dans ses notifications et sur sa page Abonnement.`;
                    return reply.email ? `${told} ${reply.email.ok ? "E-mail envoyé" : emailLabel(reply.email.status).text}.` : told;
                  })
                }
                onReread={() => void act(row, "reread", { action: "reread" }, (reply) => (reply.row.read?.status === "done" ? "Reçu relu." : "Lecture toujours indisponible — vérifie à l'œil."))}
                onResend={() => void act(row, "resend", { action: "resend_email" }, (reply) => (reply.email ? emailLabel(reply.email.status).text : "E-mail renvoyé."))}
                onOpenStudent={() => onOpenStudent(row.userId)}
              />
            ))
          )}
        </div>
      )}

      {zoomRow && zoomUrl ? <ReceiptViewer row={zoomRow} url={zoomUrl} onClose={() => setZoomed(null)} /> : null}
    </div>
  );
}
