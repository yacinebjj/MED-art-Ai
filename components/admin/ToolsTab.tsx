"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, Mail, Megaphone, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TabProps } from "@/components/admin/AdminConsole";
import type { AnnouncementTone, AnnouncementView, RadarContact, RadarData } from "@/lib/admin/types";
import {
  EmptyState,
  ErrorBanner,
  MigrationNotice,
  Panel,
  Segmented,
  StatusBadge,
  TabSkeleton,
  buttonClass,
  copyText,
  fmtDate,
  fmtDateTime,
  fmtNumber,
  fmtPercent,
  inputClass,
  postAdmin,
  timeAgo,
  useAdminData,
  useFlash,
  useNow,
} from "@/components/admin/ui";

type Radar = RadarData & { success: true };
type Announcements = { success: true; available: boolean; items: AnnouncementView[] };
type View = "radar" | "renouvellement" | "entonnoir" | "annonce" | "audit";

const VIEWS: { id: View; label: string; short: string }[] = [
  { id: "radar", label: "Radar anti-partage", short: "Radar" },
  { id: "renouvellement", label: "Renouvellements", short: "Relances" },
  { id: "entonnoir", label: "Entonnoir", short: "Entonnoir" },
  { id: "annonce", label: "Bannière d'annonce", short: "Bannière" },
  { id: "audit", label: "Journal admin", short: "Journal" },
];

function SharingRadar({ data, onOpenStudent }: { data: Radar; onOpenStudent: (id: string) => void }) {
  if (data.sharing.length === 0) return <EmptyState>Aucun signal suspect en ce moment. Le radar croise appareils, remplacements, pics d&apos;usage IA et codes refusés.</EmptyState>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Comptes classés par score de risque : appareils multiples ou simultanés, remplacements fréquents, pics de lancements IA, codes refusés. Un score élevé
        n&apos;est pas une preuve — ouvre la fiche avant d&apos;agir.
      </p>
      <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {data.sharing.map((s) => (
          <li key={s.userId} className="min-w-0 rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold [overflow-wrap:anywhere] sm:truncate">{s.name}</p>
                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere] sm:truncate">{[s.context, s.email].filter(Boolean).join(" · ")}</p>
              </div>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums",
                  s.score >= 5 ? "bg-rose-500/15 text-rose-700 dark:text-rose-300" : s.score >= 3 ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300"
                )}
              >
                Score {s.score}
              </span>
            </div>
            <ul className="mt-3 space-y-1 text-sm">
              {s.reasons.map((reason) => (
                <li key={reason} className="flex gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden />
                  <span className="min-w-0">{reason}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex items-center justify-between gap-2">
              <StatusBadge status={s.status} />
              <button type="button" onClick={() => onOpenStudent(s.userId)} className={buttonClass.ghost}>
                Ouvrir la fiche
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ContactList({ title, hint, items, kind, onOpenStudent }: { title: string; hint: string; items: RadarContact[]; kind: "soon" | "lapsed" | "dormant"; onOpenStudent: (id: string) => void }) {
  const [flash, trigger] = useFlash();
  const now = useNow(60_000);
  const copy = async (key: string, text: string) => {
    if (await copyText(text)) trigger(key);
  };
  const subject = kind === "soon" ? "Ton abonnement MedArt AI arrive à échéance" : kind === "lapsed" ? "Ton accès MedArt AI t'attend" : "On ne t'a pas vu sur MedArt AI";
  return (
    <Panel title={`${title} (${items.length})`}>
      <p className="mb-3 text-xs text-muted-foreground">{hint}</p>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Personne pour l&apos;instant.</p>
      ) : (
        <ul className="divide-y divide-border/60">
          {items.map((c) => (
            <li key={c.userId} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <button type="button" onClick={() => onOpenStudent(c.userId)} className="min-w-0 text-left">
                  <p className="font-semibold [overflow-wrap:anywhere] sm:truncate">{c.name}</p>
                  <p className="text-xs text-muted-foreground [overflow-wrap:anywhere] sm:truncate">{[c.context, c.email].filter(Boolean).join(" · ")}</p>
                </button>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold",
                    kind === "soon" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : kind === "lapsed" ? "bg-rose-500/15 text-rose-700 dark:text-rose-300" : "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300"
                  )}
                >
                  {kind === "soon" ? (c.days <= 0 ? "aujourd'hui" : `J-${c.days}`) : kind === "lapsed" ? `expiré il y a ${c.days} j` : `inactif ${c.days} j`}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {c.planLabel}
                {c.periodEnd ? ` · échéance ${fmtDate(c.periodEnd)}` : ""} · vu {timeAgo(c.lastActiveAt, now)}
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <button type="button" onClick={() => copy(`m:${c.userId}`, c.message)} className={cn(buttonClass.primary, "px-2 text-xs sm:text-sm")}>
                  {flash === `m:${c.userId}` ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                  {flash === `m:${c.userId}` ? "Copié" : "Message"}
                </button>
                <button type="button" disabled={!c.email} onClick={() => copy(`e:${c.userId}`, c.email)} className={cn(buttonClass.ghost, "px-2 text-xs sm:text-sm")}>
                  {flash === `e:${c.userId}` ? <Check className="h-4 w-4 text-emerald-500" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                  Email
                </button>
                <a
                  href={c.email ? `mailto:${c.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(c.message)}` : undefined}
                  className={cn(buttonClass.ghost, "px-2 text-xs sm:text-sm", !c.email && "pointer-events-none opacity-50")}
                >
                  <Mail className="h-4 w-4" aria-hidden /> Écrire
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Funnel({ funnel }: { funnel: RadarData["funnel"] }) {
  const steps = [
    { label: "Inscrits", value: funnel.cohort, tone: "bg-sky-500" },
    { label: "Ont importé un cours", value: funnel.imported, tone: "bg-teal-500" },
    { label: "Ont utilisé l'IA", value: funnel.usedAi, tone: "bg-violet-500" },
    { label: "Sont passés payants", value: funnel.paid, tone: "bg-emerald-500" },
  ];
  const base = Math.max(1, funnel.cohort);
  return (
    <Panel title={`Entonnoir d'activation · ${funnel.windowDays} j`}>
      <ol className="space-y-4">
        {steps.map((step, i) => {
          const previous = i === 0 ? step.value : steps[i - 1].value;
          return (
            <li key={step.label}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium">{step.label}</span>
                <span className="tabular-nums">
                  <strong className="text-base">{fmtNumber(step.value)}</strong>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {fmtPercent(step.value / base)} du total{i > 0 && previous > 0 ? ` · ${fmtPercent(step.value / previous)} de l'étape précédente` : ""}
                  </span>
                </span>
              </div>
              <div className="mt-1.5 h-3 rounded-full bg-muted">
                <div className={cn("h-full rounded-full", step.tone)} style={{ width: `${Math.max(step.value > 0 ? 2 : 0, (step.value / base) * 100)}%` }} />
              </div>
            </li>
          );
        })}
      </ol>
      <p className="mt-4 text-xs text-muted-foreground">
        La plus grosse chute indique où agir : un étudiant qui n&apos;importe aucun cours ne voit jamais la valeur de l&apos;IA. Les abonnés inactifs sont listés dans
        l&apos;onglet Renouvellements.
      </p>
    </Panel>
  );
}

const TONE_STYLE: Record<AnnouncementTone, string> = {
  info: "border-sky-500/30 bg-sky-500/10 text-sky-900 dark:text-sky-100",
  success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-100",
  warning: "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-100",
  urgent: "border-rose-500/30 bg-rose-500/10 text-rose-900 dark:text-rose-100",
};
const TONE_LABEL: Record<AnnouncementTone, string> = { info: "Info", success: "Bonne nouvelle", warning: "Attention", urgent: "Urgent" };

function AnnouncementDesk() {
  const { data, error, reload, replace } = useAdminData<Announcements>("/api/admin/announcements");
  const [message, setMessage] = useState("");
  const [tone, setTone] = useState<AnnouncementTone>("info");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const send = async (body: Record<string, unknown>, success: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await postAdmin<Announcements>("/api/admin/announcements", body);
      replace({ ...result, success: true });
      setNotice({ ok: true, text: success });
      return true;
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : "Action impossible." });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const publish = async () => {
    const ok = await send({ action: "create", message, tone, linkUrl, linkLabel, endsOn }, "Annonce publiée : visible par les étudiants d'ici 1 minute.");
    if (ok) {
      setMessage("");
      setLinkUrl("");
      setLinkLabel("");
      setEndsOn("");
    }
  };

  if (!data) return error ? <ErrorBanner message={error} onRetry={reload} /> : <TabSkeleton />;
  if (!data.available) return <MigrationNotice what="la bannière d'annonce globale a besoin de la table platform_announcements." />;
  const active = data.items.find((a) => a.active && (!a.endsAt || Date.parse(a.endsAt) > Date.now()));

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Panel title="Nouvelle annonce">
        <div className="space-y-3">
          <label className="block text-xs font-medium text-muted-foreground">
            Message ({message.length}/400)
            <textarea
              value={message}
              maxLength={400}
              rows={3}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Ex. : Nouveau ! Les examens blancs de 3e année sont en ligne 🎉"
              className={cn(inputClass, "mt-1 h-auto min-h-[88px] py-2.5")}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
              Ton
              <select value={tone} onChange={(e) => setTone(e.target.value as AnnouncementTone)} className={inputClass}>
                {(Object.keys(TONE_LABEL) as AnnouncementTone[]).map((t) => (
                  <option key={t} value={t}>
                    {TONE_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
              Fin (optionnel)
              <input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} className={inputClass} />
            </label>
            <label className="col-span-2 flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground sm:col-span-1">
              Lien (optionnel)
              <input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="/dashboard/billing ou https://…" className={inputClass} inputMode="url" />
            </label>
            <label className="col-span-2 flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground sm:col-span-1">
              Texte du bouton
              <input value={linkLabel} maxLength={60} onChange={(e) => setLinkLabel(e.target.value)} placeholder="En savoir plus" className={inputClass} />
            </label>
          </div>
          {message.trim() ? (
            <div className={cn("rounded-2xl border p-3 text-sm", TONE_STYLE[tone])}>
              <p className="text-[11px] font-semibold uppercase tracking-wide opacity-70">Aperçu</p>
              <p className="mt-1 font-medium">{message}</p>
              {linkUrl ? <p className="mt-1 text-xs font-semibold underline">{linkLabel || "En savoir plus"} →</p> : null}
            </div>
          ) : null}
          {notice ? <p className={cn("text-sm font-medium", notice.ok ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-300")}>{notice.text}</p> : null}
          <button type="button" disabled={busy || !message.trim()} onClick={publish} className={cn(buttonClass.primary, "w-full")}>
            <Megaphone className="h-4 w-4" aria-hidden /> Publier pour tous les étudiants
          </button>
          <p className="text-xs text-muted-foreground">Une seule annonce active à la fois : publier remplace l&apos;actuelle. Chaque étudiant peut la masquer.</p>
        </div>
      </Panel>
      <Panel title="Historique">
        {data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune annonce publiée.</p>
        ) : (
          <ul className="space-y-3">
            {data.items.map((a) => {
              const live = active?.id === a.id;
              return (
                <li key={a.id} className={cn("rounded-2xl border p-3", TONE_STYLE[a.tone])}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 break-words text-sm font-medium">{a.message}</p>
                    {live ? <span className="shrink-0 rounded-full bg-emerald-500 px-2 py-0.5 text-[11px] font-bold text-white">En ligne</span> : null}
                  </div>
                  <p className="mt-1 text-xs opacity-75">
                    {TONE_LABEL[a.tone]} · publiée {fmtDateTime(a.createdAt)}
                    {a.endsAt ? ` · fin ${fmtDate(a.endsAt)}` : ""}
                    {a.linkUrl ? (
                      <>
                        {" · "}
                        <ExternalLink className="inline h-3 w-3" aria-hidden /> {a.linkUrl}
                      </>
                    ) : null}
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => send({ action: live ? "deactivate" : "activate", id: a.id }, live ? "Annonce retirée." : "Annonce republiée.")}
                    className={cn(buttonClass.ghost, "mt-2 min-h-[44px] w-full bg-background/60")}
                  >
                    {live ? "Retirer" : "Republier"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

export default function ToolsTab({ onOpenStudent, sub }: TabProps) {
  const initial = VIEWS.some((v) => v.id === sub) ? (sub as View) : "radar";
  const [view, setView] = useState<View>(initial);
  const { data, error, reload } = useAdminData<Radar>(view === "annonce" ? null : "/api/admin/radar");

  return (
    <div className="space-y-4">
      <Segmented<View> value={view} onChange={setView} options={VIEWS} />
      {view === "annonce" ? (
        <AnnouncementDesk />
      ) : !data ? (
        error ? (
          <ErrorBanner message={error} onRetry={reload} />
        ) : (
          <TabSkeleton />
        )
      ) : (
        <>
          {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
          {!data.activityLog && (view === "radar" || view === "audit") ? <MigrationNotice what="les pics d'usage IA et le journal des actions admin en dépendent." /> : null}
          {view === "radar" ? <SharingRadar data={data} onOpenStudent={onOpenStudent} /> : null}
          {view === "renouvellement" ? (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
              <ContactList title="Expirent sous 7 jours" hint="Relance-les avant l'échéance : le message est prêt, avec le lien de renouvellement." items={data.renewSoon} kind="soon" onOpenStudent={onOpenStudent} />
              <ContactList title="Expirés depuis moins de 14 jours" hint="Les meilleures chances de réactivation sont dans les 2 premières semaines." items={data.lapsed} kind="lapsed" onOpenStudent={onOpenStudent} />
              <ContactList title="Abonnés inactifs depuis plus de 7 jours" hint="Payants mais absents : risque de non-renouvellement." items={data.dormant} kind="dormant" onOpenStudent={onOpenStudent} />
            </div>
          ) : null}
          {view === "entonnoir" ? <Funnel funnel={data.funnel} /> : null}
          {view === "audit" ? (
            <Panel title="Dernières actions admin">
              {data.audit.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucune action enregistrée.</p>
              ) : (
                <ul className="divide-y divide-border/60">
                  {data.audit.map((a, i) => (
                    <li key={`${a.at}-${i}`} className="py-2.5 text-sm">
                      <p className="font-medium">
                        {a.label} — <span className="font-normal">{a.target}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {fmtDateTime(a.at)}
                        {a.detail ? ` · ${a.detail}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          ) : null}
        </>
      )}
    </div>
  );
}
