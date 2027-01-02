"use client";

import { useMemo, useState } from "react";
import { Activity, BadgeCheck, Bot, CalendarClock, Coins, Sparkles, UserPlus, Users, Wifi } from "lucide-react";
import type { TabProps } from "@/components/admin/AdminConsole";
import type { OverviewData } from "@/lib/admin/types";
import { ErrorBanner, Kpi, MigrationNotice, Panel, TabSkeleton, fmtDZD, fmtNumber, fmtPercent, useAdminData } from "@/components/admin/ui";

type Overview = OverviewData & { success: true };

const DAY_LABEL = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const dayLabel = (day: string) => DAY_LABEL.format(new Date(`${day}T12:00:00Z`));

function ThirtyDayChart({ series }: { series: OverviewData["series"] }) {
  const [selected, setSelected] = useState(series.length - 1);
  const max = Math.max(1, ...series.map((d) => Math.max(d.signups, d.payments + d.codes)));
  const W = 300;
  const H = 120;
  const slot = W / series.length;
  const bar = Math.max(1.5, slot / 2 - 1);
  const day = series[selected] ?? series[series.length - 1];
  const totals = series.reduce((acc, d) => ({ signups: acc.signups + d.signups, conversions: acc.conversions + d.payments + d.codes, revenue: acc.revenue + d.revenue }), { signups: 0, conversions: 0, revenue: 0 });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" /> Inscriptions ({fmtNumber(totals.signups)})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Paiements (carte, BaridiMob)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-violet-500" /> Codes activés
        </span>
        <span className="ml-auto font-medium text-foreground">{fmtDZD(totals.revenue)} sur 30 j</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-40 w-full sm:h-48" role="img" aria-label="Inscriptions et paiements sur 30 jours">
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1={0} x2={W} y1={H - f * H} y2={H - f * H} stroke="currentColor" strokeOpacity={0.08} strokeWidth={0.5} vectorEffect="non-scaling-stroke" />
        ))}
        {series.map((d, i) => {
          const x = i * slot;
          const hs = (d.signups / max) * (H - 4);
          const hp = (d.payments / max) * (H - 4);
          const hc = (d.codes / max) * (H - 4);
          return (
            <g key={d.day} opacity={i === selected ? 1 : 0.72}>
              <rect x={x + 0.5} y={H - hs} width={bar} height={hs} rx={0.8} className="fill-sky-500" />
              <rect x={x + 0.5 + bar + 0.6} y={H - hp} width={bar} height={hp} rx={0.8} className="fill-emerald-500" />
              <rect x={x + 0.5 + bar + 0.6} y={H - hp - hc} width={bar} height={hc} rx={0.8} className="fill-violet-500" />
              <rect x={x} y={0} width={slot} height={H} fill="transparent" onClick={() => setSelected(i)} onMouseEnter={() => setSelected(i)} className="cursor-pointer" />
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
        <span>{dayLabel(series[0].day)}</span>
        <span>{dayLabel(series[Math.floor(series.length / 2)].day)}</span>
        <span>Aujourd&apos;hui</span>
      </div>
      {day ? (
        <p className="mt-3 rounded-xl bg-muted/60 px-3 py-2 text-sm">
          <span className="font-semibold capitalize">{dayLabel(day.day)}</span> · {fmtNumber(day.signups)} inscription{day.signups > 1 ? "s" : ""} · {fmtNumber(day.payments)} paiement
          {day.payments > 1 ? "s" : ""} ({fmtDZD(day.revenue)}) · {fmtNumber(day.codes)} code{day.codes > 1 ? "s" : ""}
        </p>
      ) : null}
    </div>
  );
}

const FILIERE_BARS = [
  { key: "medecine", label: "Médecine", className: "bg-sky-500" },
  { key: "pharmacie", label: "Pharmacie", className: "bg-emerald-500" },
  { key: "dentaire", label: "Dentaire", className: "bg-violet-500" },
  { key: "autre", label: "Non renseignée", className: "bg-zinc-400" },
] as const;

function YearDistribution({ years }: { years: OverviewData["years"] }) {
  const max = Math.max(1, ...years.map((y) => y.total));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {FILIERE_BARS.map((f) => (
          <span key={f.key} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-sm ${f.className}`} /> {f.label}
          </span>
        ))}
      </div>
      {years.map((y) => (
        <div key={y.key} className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 text-sm">
          <span className="truncate text-muted-foreground">{y.label}</span>
          <div className="flex h-3 overflow-hidden rounded-full bg-muted" style={{ width: `${Math.max(4, (y.total / max) * 100)}%` }}>
            {FILIERE_BARS.map((f) =>
              y[f.key] > 0 ? <span key={f.key} className={f.className} style={{ width: `${(y[f.key] / y.total) * 100}%` }} title={`${f.label} : ${y[f.key]}`} /> : null
            )}
          </div>
          <span className="whitespace-nowrap text-right font-semibold tabular-nums">{fmtNumber(y.total)}</span>
        </div>
      ))}
      {years.length === 0 ? <p className="text-sm text-muted-foreground">Aucun étudiant pour l&apos;instant.</p> : null}
    </div>
  );
}

function TopTools({ top }: { top: OverviewData["ai"]["top"] }) {
  const max = Math.max(1, ...top.map((t) => t.count));
  if (top.length === 0) return <p className="text-sm text-muted-foreground">Le classement se remplit au fil des générations.</p>;
  return (
    <ol className="space-y-2.5">
      {top.map((t, i) => (
        <li key={t.kind} className="grid grid-cols-[1.25rem_minmax(0,1fr)_4rem] items-center gap-2 text-sm">
          <span className="text-xs font-semibold text-muted-foreground">{i + 1}</span>
          <div className="min-w-0">
            <p className="truncate font-medium">{t.label}</p>
            <div className="mt-1 h-1.5 rounded-full bg-muted">
              <div className="h-full rounded-full bg-gradient-to-r from-sky-500 to-violet-500" style={{ width: `${(t.count / max) * 100}%` }} />
            </div>
          </div>
          <span className="whitespace-nowrap text-right font-semibold tabular-nums">{fmtNumber(t.count)}</span>
        </li>
      ))}
    </ol>
  );
}

export default function OverviewTab({ onGo }: TabProps) {
  const { data, error, loading, reload } = useAdminData<Overview>("/api/admin/overview");
  const split = useMemo(() => {
    if (!data) return null;
    const baridimob = data.paid.baridimob ?? 0;
    const total = Math.max(1, data.paid.chargily + data.paid.code + baridimob + data.paid.admin);
    return { chargily: data.paid.chargily / total, code: data.paid.code / total, baridimob: baridimob / total, admin: data.paid.admin / total };
  }, [data]);

  if (!data) return error ? <ErrorBanner message={error} onRetry={reload} /> : <TabSkeleton />;

  return (
    <div className="space-y-4">
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {!data.activityLog ? <MigrationNotice what="le classement des outils IA et le journal d'activité démarreront dès qu'elle sera appliquée." /> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={<Users className="h-4 w-4" />} label="Étudiants inscrits" value={fmtNumber(data.students.total)} sub={`+${fmtNumber(data.students.today)} aujourd'hui · +${fmtNumber(data.students.week)} en 7 j`} onClick={() => onGo("etudiants")} />
        <Kpi
          icon={<Wifi className="h-4 w-4" />}
          tone="emerald"
          label="En ligne (15 min)"
          value={
            <span className="inline-flex items-center gap-2">
              {fmtNumber(data.presence.online)}
              {data.presence.online > 0 ? <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-500" aria-hidden /> : null}
            </span>
          }
          sub={`${fmtNumber(data.presence.today)} actifs aujourd'hui · ${fmtNumber(data.presence.week)} en 7 j`}
          onClick={() => onGo("live")}
        />
        <Kpi icon={<BadgeCheck className="h-4 w-4" />} tone="violet" label="Abonnés actifs" value={fmtNumber(data.paid.active)} sub={`Conversion ${fmtPercent(data.paid.conversion)}`} onClick={() => onGo("paiements")} />
        <Kpi icon={<Coins className="h-4 w-4" />} tone="amber" label="Revenus du mois" value={fmtNumber(data.revenue.month)} unit="DZD" sub={`Carte ${fmtDZD(data.revenue.monthBy.card)} · BaridiMob ${fmtDZD(data.revenue.monthBy.baridimob)} · Codes ${fmtDZD(data.revenue.monthBy.code)} · ${fmtDZD(data.revenue.total)} au total`} onClick={() => onGo("paiements")} />
        <Kpi icon={<UserPlus className="h-4 w-4" />} label="Nouveaux ce mois" value={fmtNumber(data.students.month)} sub={`${fmtNumber(data.revenue.paymentsMonth)} paiements et ${fmtNumber(data.revenue.codesMonth)} codes activés ce mois`} />
        <Kpi
          icon={<CalendarClock className="h-4 w-4" />}
          tone="rose"
          label="Expirent sous 5 j"
          value={fmtNumber(data.paid.expiringSoon)}
          sub="Ouvrir le radar de renouvellement"
          onClick={() => onGo("outils", "renouvellement")}
        />
        <Kpi
          icon={<Sparkles className="h-4 w-4" />}
          tone={(data.ai.generationsToday ?? 0) >= data.ai.dailyCeiling * 0.8 ? "rose" : "sky"}
          label="Générations IA"
          value={data.ai.generationsToday == null ? "—" : fmtNumber(data.ai.generationsToday)}
          unit={`/ ${fmtNumber(data.ai.dailyCeiling)}`}
          sub={`aujourd'hui · ${data.ai.generationsPeak ? `record des 30 jours : ${fmtNumber(data.ai.generationsPeak.count)} (${dayLabel(data.ai.generationsPeak.day)}) · ` : ""}${fmtNumber(data.ai.generationsMonth)} ce mois`}
        />
        <Kpi
          icon={<Bot className="h-4 w-4" />}
          tone="violet"
          label="Lancements d'outils"
          value={data.ai.eventsToday == null ? "—" : fmtNumber(data.ai.eventsToday)}
          sub={data.ai.eventsMonth == null ? "Journal en attente de migration" : `aujourd'hui · ${fmtNumber(data.ai.eventsMonth)} ce mois · Copilot ${fmtNumber(data.ai.assistantToday)} auj.`}
        />
      </div>

      {split ? (
        <Panel title="Abonnés actifs par source">
          <div className="flex h-3 overflow-hidden rounded-full bg-muted">
            <span className="bg-emerald-500" style={{ width: `${split.chargily * 100}%` }} />
            <span className="bg-violet-500" style={{ width: `${split.code * 100}%` }} />
            <span className="bg-amber-400" style={{ width: `${split.baridimob * 100}%` }} />
            <span className="bg-sky-500" style={{ width: `${split.admin * 100}%` }} />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Chargily Pay</p>
              <p className="font-semibold tabular-nums">{fmtNumber(data.paid.chargily)}</p>
              <p className="text-[11px] text-muted-foreground">
                Edahabia {fmtNumber(data.revenue.edahabia)} · CIB {fmtNumber(data.revenue.cib)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Codes d&apos;activation</p>
              <p className="font-semibold tabular-nums">{fmtNumber(data.paid.code)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">BaridiMob</p>
              <p className="font-semibold tabular-nums">{fmtNumber(data.paid.baridimob ?? 0)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Offerts (admin)</p>
              <p className="font-semibold tabular-nums">{fmtNumber(data.paid.admin)}</p>
            </div>
          </div>
        </Panel>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <Panel title="Inscriptions & paiements — 30 jours" className="lg:col-span-3">
          <ThirtyDayChart series={data.series} />
        </Panel>
        <Panel title="Répartition par année d'étude" className="lg:col-span-2">
          <YearDistribution years={data.years} />
        </Panel>
      </div>

      <Panel
        title={
          <span className="inline-flex items-center gap-2">
            <Activity className="h-4 w-4 text-sky-500" aria-hidden /> Outils IA les plus utilisés — ce mois
          </span>
        }
      >
        <TopTools top={data.ai.top} />
      </Panel>
      <p className="text-center text-[11px] text-muted-foreground">{loading ? "Actualisation…" : `Mis à jour ${new Date(data.generatedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`}</p>
    </div>
  );
}
