"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Ban, CalendarPlus, Check, Copy, GraduationCap, Laptop, RotateCcw, ShieldCheck, ShieldOff, Smartphone, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { PLANS } from "@/lib/pricing";
import type { ActivityGroup } from "@/lib/activity-kinds";
import { FILIERE_LABEL, type StudentDetail } from "@/lib/admin/types";
import {
  Avatar,
  Chip,
  ErrorBanner,
  GROUP_TONE,
  SkeletonBlock,
  StatusBadge,
  buttonClass,
  copyText,
  daysUntil,
  fmtDZD,
  fmtDate,
  fmtDateTime,
  fmtNumber,
  inputClass,
  invalidateAdminData,
  postAdmin,
  timeAgo,
  useAdminData,
  useFlash,
  useNow,
} from "@/components/admin/ui";

type Detail = StudentDetail & { success: true };

const GROUPS: { id: "all" | ActivityGroup; label: string }[] = [
  { id: "all", label: "Tout" },
  { id: "ia", label: "IA" },
  { id: "copilot", label: "Copilot" },
  { id: "exam", label: "Examens" },
  { id: "course", label: "Cours" },
  { id: "billing", label: "Paiements" },
  { id: "account", label: "Compte" },
  { id: "admin", label: "Admin" },
];

const BILLING_STATUS: Record<string, string> = {
  paid: "Payé",
  pending: "En attente",
  failed: "Échoué",
  canceled: "Annulé",
  redeemed: "Activé",
  refunded: "Remboursé",
  approved: "Approuvé",
  rejected: "Refusé",
};

const GRANT_PLANS = (["individual_monthly", "individual_quad", "individual_annual"] as const).map((id) => ({ id, label: PLANS[id]?.label ?? id }));

const DAY_HEADER = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Algiers" });
const DAY_KEY = new Intl.DateTimeFormat("fr-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Africa/Algiers" });
const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm">{children}</dd>
    </div>
  );
}

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border/70 bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function StudentDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const url = `/api/admin/students/${id}`;
  const { data, error, reload, replace } = useAdminData<Detail>(url, { maxAgeMs: 10_000 });
  const now = useNow(60_000);
  const [flash, triggerFlash] = useFlash();
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [until, setUntil] = useState("");
  const [plan, setPlan] = useState("");
  const [yearId, setYearId] = useState("");
  const [group, setGroup] = useState<"all" | ActivityGroup>("all");
  const [journalLimit, setJournalLimit] = useState(80);
  const closeButton = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const { body, documentElement } = document;
    const previous = [body.style.overflow, documentElement.style.overflow];
    body.style.overflow = "hidden";
    documentElement.style.overflow = "hidden";
    closeButton.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      body.style.overflow = previous[0];
      documentElement.style.overflow = previous[1];
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const currentYear = data?.student.yearId ?? null;
  useEffect(() => {
    setYearId(currentYear == null ? "" : String(currentYear));
  }, [currentYear]);

  const journal = useMemo(() => (data?.journal ?? []).filter((e) => group === "all" || e.group === group), [data, group]);
  const groupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of data?.journal ?? []) counts.set(e.group, (counts.get(e.group) ?? 0) + 1);
    return counts;
  }, [data]);
  const yearGroups = useMemo(() => {
    const groups = new Map<string, Detail["years"]>();
    for (const y of data?.years ?? []) {
      const key = FILIERE_LABEL[y.filiere];
      groups.set(key, [...(groups.get(key) ?? []), y]);
    }
    return Array.from(groups.entries());
  }, [data]);

  const act = async (key: string, body: Record<string, unknown>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(key);
    setNotice(null);
    try {
      const result = await postAdmin<{ message: string; detail: StudentDetail }>(url, body);
      replace({ ...result.detail, success: true });
      invalidateAdminData(undefined, url);
      setNotice({ ok: true, text: result.message });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : "Action impossible." });
    } finally {
      setBusy(null);
    }
  };

  const copy = async (key: string, text: string) => {
    if (await copyText(text)) triggerFlash(key);
  };

  const s = data?.student;
  const sub = data?.subscription;
  const paidActive = s ? s.status === "chargily" || s.status === "code" || s.status === "baridimob" || s.status === "admin" : false;
  const left = daysUntil(s?.periodEnd, now);

  let lastDay = "";

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={s ? `Fiche de ${s.name}` : "Fiche étudiant"}>
      <button type="button" aria-label="Fermer" onClick={onClose} className="absolute inset-0 hidden bg-black/40 md:block" tabIndex={-1} />
      <div className="relative flex h-full w-full flex-col bg-background shadow-2xl md:max-w-[760px] md:border-l md:border-border/70">
        <header className="flex items-center gap-3 border-b border-border/70 bg-background/95 px-3 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] sm:px-5">
          <button ref={closeButton} type="button" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-muted" aria-label="Fermer la fiche">
            <X className="h-5 w-5" aria-hidden />
          </button>
          {s ? (
            <>
              <Avatar name={s.name} online={s.online} />
              <div className="min-w-0 flex-1">
                <p className="font-semibold [overflow-wrap:anywhere] sm:truncate">{s.name}</p>
                <p className="text-xs text-muted-foreground sm:truncate">{s.online ? "En ligne maintenant" : `Actif ${timeAgo(s.lastActiveAt, now)}`}</p>
              </div>
              <StatusBadge status={s.status} />
            </>
          ) : (
            <p className="flex-1 font-semibold">Fiche étudiant</p>
          )}
        </header>

        <div className="flex-1 overflow-y-auto overscroll-contain px-3 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-4 sm:px-5">
          {!data ? (
            error ? (
              <ErrorBanner message={error} onRetry={reload} />
            ) : (
              <div className="space-y-3">
                <SkeletonBlock className="h-40" />
                <SkeletonBlock className="h-56" />
                <SkeletonBlock className="h-72" />
              </div>
            )
          ) : (
            <div className="space-y-4">
              {notice ? (
                <div
                  role="status"
                  className={cn(
                    "rounded-2xl border p-3 text-sm font-medium",
                    notice.ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                  )}
                >
                  {notice.text}
                </div>
              ) : null}

              <Section title="Profil">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                  <div className="col-span-2 min-w-0 sm:col-span-3">
                    <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Email</dt>
                    <dd className="mt-0.5 flex items-center gap-2 text-sm">
                      <span className="min-w-0 [overflow-wrap:anywhere] sm:truncate">{s!.email || "—"}</span>
                      {s!.email ? (
                        <button type="button" onClick={() => copy("email", s!.email)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-muted" aria-label="Copier l'email">
                          {flash === "email" ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4 text-muted-foreground" />}
                        </button>
                      ) : null}
                      {!s!.confirmed ? <Chip className="shrink-0 bg-amber-500/10 text-amber-700 dark:text-amber-300">non confirmé</Chip> : null}
                    </dd>
                  </div>
                  <Field label="Téléphone">{s!.phone || <span className="text-muted-foreground">Non collecté</span>}</Field>
                  <Field label="Filière">{FILIERE_LABEL[s!.filiere]}</Field>
                  <Field label="Année">{s!.yearLabel || s!.yearShort}</Field>
                  <Field label="Faculté">{s!.university || "—"}</Field>
                  <Field label="Wilaya">{s!.wilaya || "—"}</Field>
                  <Field label="Inscription">{fmtDate(data.auth.createdAt)}</Field>
                  <Field label="Dernière connexion">{data.auth.lastSignInAt ? fmtDateTime(data.auth.lastSignInAt) : "—"}</Field>
                  <Field label="Connexion via">{data.auth.providers.length ? data.auth.providers.join(", ") : "email"}</Field>
                  <Field label="Compte">{s!.suspended ? <span className="font-semibold text-rose-600 dark:text-rose-300">Suspendu</span> : "Actif"}</Field>
                </dl>
              </Section>

              <Section title="Abonnement & actions">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <StatusBadge status={s!.status} />
                  <span className="font-medium">{sub?.planLabel ?? "Gratuit"}</span>
                  {s!.periodEnd && s!.status !== "free" ? (
                    <span className="text-muted-foreground">
                      {paidActive ? "jusqu'au" : "terminé le"} {fmtDate(s!.periodEnd)}
                      {paidActive && left != null ? ` (${left} j)` : ""}
                    </span>
                  ) : null}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field label="Générations (période)">{fmtNumber(sub?.generationsUsed ?? 0)}</Field>
                  <Field label="Messages Copilot">{sub?.chatUsed == null ? "—" : fmtNumber(sub.chatUsed)}</Field>
                  <Field label="IA 30 j (journal)">{s!.ai30 == null ? "—" : fmtNumber(s!.ai30)}</Field>
                  <Field label="Référence">
                    <span className="break-all text-xs text-muted-foreground">{sub?.reference || "—"}</span>
                  </Field>
                </dl>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button type="button" disabled={busy !== null} onClick={() => act("d30", { action: "extend", days: 30, plan: plan || undefined })} className={buttonClass.primary}>
                    <CalendarPlus className="h-4 w-4" aria-hidden /> +30 jours
                  </button>
                  <button type="button" disabled={busy !== null} onClick={() => act("d90", { action: "extend", days: 90, plan: plan || undefined })} className={buttonClass.primary}>
                    <CalendarPlus className="h-4 w-4" aria-hidden /> +90 jours
                  </button>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                    Jusqu&apos;au (date précise)
                    <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className={inputClass} />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                    Formule
                    <select value={plan} onChange={(e) => setPlan(e.target.value)} className={inputClass}>
                      <option value="">{paidActive ? "Conserver l'actuelle" : `Par défaut (${GRANT_PLANS[0].label})`}</option>
                      {GRANT_PLANS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={busy !== null || !until}
                    onClick={() => act("until", { action: "extend", until, plan: plan || undefined }, `Activer l'abonnement de ${s!.name} jusqu'au ${until.split("-").reverse().join("/")} ?`)}
                    className={cn(buttonClass.ghost, "self-end")}
                  >
                    Appliquer
                  </button>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Les jours s&apos;ajoutent à l&apos;échéance en cours si l&apos;abonnement est actif, sinon à partir d&apos;aujourd&apos;hui (quotas remis à zéro).
                </p>
                {paidActive ? (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => act("revoke", { action: "revoke" }, `Révoquer immédiatement l'abonnement de ${s!.name} ? L'accès payant s'arrête maintenant.`)}
                    className={cn(buttonClass.danger, "mt-3 w-full")}
                  >
                    <Ban className="h-4 w-4" aria-hidden /> Révoquer l&apos;abonnement
                  </button>
                ) : null}
              </Section>

              <Section title="Année d'étude & compte">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
                    Changer l&apos;année d&apos;étude
                    <select value={yearId} onChange={(e) => setYearId(e.target.value)} className={inputClass}>
                      <option value="">— Choisir —</option>
                      {yearGroups.map(([label, years]) => (
                        <optgroup key={label} label={label}>
                          {years.map((y) => (
                            <option key={y.id} value={y.id}>
                              {y.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={busy !== null || !yearId || yearId === String(s!.yearId ?? "")}
                    onClick={() => act("year", { action: "set_year", yearId: Number(yearId) })}
                    className={cn(buttonClass.ghost, "self-end")}
                  >
                    <GraduationCap className="h-4 w-4" aria-hidden /> Enregistrer
                  </button>
                </div>
                <div className="mt-3 border-t border-border/60 pt-3">
                  {s!.suspended ? (
                    <button type="button" disabled={busy !== null} onClick={() => act("unsuspend", { action: "unsuspend" })} className={cn(buttonClass.ghost, "w-full")}>
                      <ShieldCheck className="h-4 w-4 text-emerald-500" aria-hidden /> Réactiver le compte
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy !== null || s!.isAdmin}
                      onClick={() => act("suspend", { action: "suspend" }, `Suspendre le compte de ${s!.name} ? Il ne pourra plus se connecter (session en cours coupée sous 1 h max).`)}
                      className={cn(buttonClass.danger, "w-full")}
                    >
                      <ShieldOff className="h-4 w-4" aria-hidden /> Suspendre le compte
                    </button>
                  )}
                </div>
              </Section>

              <Section title="Paiements & codes">
                {data.billing.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Aucun paiement ni code.</p>
                ) : (
                  <ul className="divide-y divide-border/60">
                    {data.billing.map((b) => (
                      <li key={b.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium">
                            {b.kind === "code" ? "Code d'activation" : b.kind === "refund" ? "Remboursement" : b.kind === "baridimob" ? "BaridiMob" : `Chargily · ${b.method}`}
                            <span className="ml-2 text-xs font-normal text-muted-foreground">{fmtDateTime(b.at)}</span>
                          </p>
                          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere] sm:truncate">{[b.planLabel, b.ref].filter(Boolean).join(" · ")}</p>
                          {b.expiresAt ? <p className="text-xs text-muted-foreground">Échéance : {fmtDate(b.expiresAt)}</p> : null}
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-semibold tabular-nums">{b.amount == null ? "—" : fmtDZD(b.amount)}</p>
                          <p className={cn("text-xs", b.status === "paid" || b.status === "redeemed" ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
                            {BILLING_STATUS[b.status] ?? b.status}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>

              <Section title="Appareils & signaux">
                <ul className="space-y-2">
                  {data.devices.map((d) => (
                    <li key={d.id} className="flex items-center gap-3 rounded-xl bg-muted/50 px-3 py-2 text-sm">
                      {d.kind === "mobile" ? <Smartphone className="h-4 w-4 shrink-0 text-muted-foreground" /> : <Laptop className="h-4 w-4 shrink-0 text-muted-foreground" />}
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere] sm:truncate">{d.label}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(d.lastSeenAt, now)}</span>
                    </li>
                  ))}
                  {data.devices.length === 0 ? <li className="text-sm text-muted-foreground">Aucun appareil enregistré.</li> : null}
                </ul>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Chip className={data.replacements30 >= 2 ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : undefined}>{data.replacements30} remplacement(s) d&apos;appareil en 30 j</Chip>
                  <Chip className={data.failedCodes30 >= 3 ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : undefined}>{data.failedCodes30} code(s) refusé(s) en 30 j</Chip>
                </div>
              </Section>

              <Section title="En chiffres">
                <dl className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                  <Field label="Cours">{fmtNumber(data.counters.courses)}</Field>
                  <Field label="Examens">{fmtNumber(data.counters.exams)}</Field>
                  <Field label="Outils ouverts">{fmtNumber(data.counters.lab)}</Field>
                  <Field label="Questions">{fmtNumber(data.counters.chat)}</Field>
                  <Field label="QCM répondus">{data.counters.qcm == null ? "—" : fmtNumber(data.counters.qcm)}</Field>
                  <Field label="Événements">{data.counters.events == null ? "—" : fmtNumber(data.counters.events)}</Field>
                </dl>
              </Section>

              <Section
                title="Journal chronologique"
                action={
                  <button type="button" onClick={reload} className="flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted" aria-label="Actualiser le journal">
                    <RotateCcw className="h-4 w-4" aria-hidden />
                  </button>
                }
              >
                <div className="mb-3">
                  <div className="flex flex-wrap gap-1.5">
                    {GROUPS.filter((g) => g.id === "all" || groupCounts.has(g.id)).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setGroup(g.id);
                          setJournalLimit(80);
                        }}
                        className={cn(
                          "min-h-[44px] rounded-full px-3.5 text-xs font-semibold transition-colors",
                          group === g.id ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {g.label}
                        <span className="ml-1 opacity-70">{g.id === "all" ? data.journal.length : groupCounts.get(g.id)}</span>
                      </button>
                    ))}
                  </div>
                </div>
                {journal.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Rien dans cette catégorie.</p>
                ) : (
                  <ol className="space-y-1">
                    {journal.slice(0, journalLimit).map((entry, index) => {
                      const t = Date.parse(entry.at);
                      const key = DAY_KEY.format(t);
                      const header = key !== lastDay ? DAY_HEADER.format(t) : null;
                      lastDay = key;
                      return (
                        <li key={`${entry.at}-${index}`}>
                          {header ? <p className="pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground first:pt-0">{header}</p> : null}
                          <div className="flex gap-3 rounded-xl px-1 py-1.5">
                            <span className="w-11 shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">{TIME.format(t)}</span>
                            <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", GROUP_TONE[entry.group])} aria-hidden />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium">{entry.title}</p>
                              {entry.detail ? <p className="break-words text-xs text-muted-foreground">{entry.detail}</p> : null}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
                {journal.length > journalLimit ? (
                  <button type="button" onClick={() => setJournalLimit((n) => n + 120)} className={cn(buttonClass.ghost, "mt-3 w-full")}>
                    Afficher plus ({fmtNumber(journal.length - journalLimit)})
                  </button>
                ) : null}
              </Section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
