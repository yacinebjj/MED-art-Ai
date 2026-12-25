"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, CheckCheck, ChevronDown, ChevronsUp, ClipboardCopy, Database, RotateCcw, Send, ShieldCheck, SlidersHorizontal, Star } from "lucide-react";
import { ErrorBanner, Segmented, Spinner, TabSkeleton, copyText, invalidateAdminData, postAdmin, useAdminData, useFlash } from "@/components/admin/ui";
import {
  COMMAND_COOLDOWN_MS,
  PRESIDENT,
  PRESIDENT_CODE,
  UNITS,
  alertLevel,
  plural,
  type AlertLevel,
  type Dispatch,
  type DispatchStatus,
  type MessageType,
  type MilitaryExchange,
  type MilitaryOverview,
  type MilitaryResponse,
  type PostState,
  type Severity,
  type UnitRole,
} from "@/lib/military/units";
import { cn } from "@/lib/utils";

/**
 * « AI military chat » — the President's command room.
 *
 * Everything shown comes from the registry (public.ai_military_dispatches) and
 * from counts made by the database when asked: no figure, no dispatch and no
 * salute is ever made up here. A command (Salute, Status…) is answered at once
 * by the server with those same figures; any other message is an order: it is
 * recorded, dated, and waits for the President to hand it over (Copy Briefing).
 * No AI takes part.
 */
const API = "/api/admin/military";
const MIGRATION = "supabase/migrations/20261224_ai_military_chat.sql";
const ZONE = "Africa/Algiers";

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: ZONE });
const TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: ZONE });
const STAMP = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: ZONE });
const SOON = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: ZONE });
const COUNT = new Intl.NumberFormat("en-GB");
const stamp = (iso: string | null | undefined) => (iso ? STAMP.format(new Date(iso)) : "not recorded");
/** A computer rather than a phone: a mouse, and a keyboard that hides nothing. */
const hasMouse = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;
const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

const olive = "text-[#4d5a2b] dark:text-[#b9c78c]";
const oliveFill = "bg-[#4d5a2b] text-white dark:bg-[#66763b]";

const LEVEL_TONE: Record<AlertLevel, string> = {
  "RED — CRITICAL": "bg-red-600 text-white",
  "AMBER — CAUTION": "bg-amber-400 text-amber-950",
  "GREY — INCOMPLETE": "bg-zinc-500 text-white",
  "GREEN — NOMINAL": "bg-emerald-700 text-white",
};
const SEVERITY: Record<Severity, { label: string; badge: string; edge: string }> = {
  critical: { label: "CRITICAL", badge: "bg-red-600 text-white", edge: "border-l-red-600" },
  warning: { label: "WARNING", badge: "bg-amber-400 text-amber-950", edge: "border-l-amber-500" },
  info: { label: "INFO", badge: "bg-muted text-muted-foreground", edge: "border-l-[#4d5a2b] dark:border-l-[#8b9a5b]" },
};
const STATUS_LABEL: Record<DispatchStatus, string> = { new: "NEW", acknowledged: "ACKNOWLEDGED", resolved: "RESOLVED" };
const TYPE_LABEL: Record<MessageType, string> = { incident: "Incidents", daily_salute: "Daily Salute", commander_note: "Orders" };
const STATE: Record<PostState | "AWAITING", { label: string; dot: string }> = {
  ALERT: { label: "ALERT", dot: "bg-red-600" },
  CAUTION: { label: "CAUTION", dot: "bg-amber-500" },
  UNVERIFIED: { label: "UNVERIFIED", dot: "bg-zinc-400" },
  QUIET: { label: "QUIET", dot: "bg-sky-500" },
  NOMINAL: { label: "NOMINAL", dot: "bg-emerald-600" },
  AWAITING: { label: "AWAITING REGISTRY", dot: "bg-zinc-400" },
};

/** One tap, one answer. The words are read by the server, like any typed command (lib/military/commands.ts). */
const QUICK_COMMANDS = ["Salute", "Status", "Quota", "Payments", "Alerts", "Help"];

const isPresident = (d: Dispatch) => d.unit_code === PRESIDENT_CODE;
const isReply = (d: Dispatch) => d.message_type === "commander_note" && !isPresident(d);
const isCommand = (d: Dispatch) => isPresident(d) && "command" in d.sanitized_context;
const isOrder = (d: Dispatch) => isPresident(d) && !isCommand(d);
function statusOf(d: Dispatch): string {
  if (isReply(d)) return "REPLY";
  if (isPresident(d)) return d.status === "resolved" ? "EXECUTED" : "ORDER";
  return d.message_type === "daily_salute" && d.status === "new" ? "SALUTE" : STATUS_LABEL[d.status];
}

type TypeFilter = "all" | MessageType;
interface Filters {
  type: TypeFilter;
  corps: string;
  role: string;
  severity: string;
  status: string;
}
const NO_FILTER: Filters = { type: "all", corps: "all", role: "all", severity: "all", status: "all" };

/** « Orders » lists the President's decisions only; commands and answers stay in the whole thread. */
const ofType = (d: Dispatch, type: TypeFilter) => type === "all" || (type === "commander_note" ? isOrder(d) : d.message_type === type);

function matches(d: Dispatch, f: Filters): boolean {
  return (
    ofType(d, f.type) &&
    (f.corps === "all" || d.corps === f.corps) &&
    (f.role === "all" || d.unit_role === f.role) &&
    (f.severity === "all" || d.severity === f.severity) &&
    (f.status === "all" || (f.status === "open" ? d.status !== "resolved" : d.status === f.status))
  );
}

function situation(overview: MilitaryOverview): { level: AlertLevel; sentence: string } {
  const { open_critical: critical, open_warning: warning } = overview.counts;
  const blind = overview.posts.filter((p) => p.state === "UNVERIFIED").length;
  const level = alertLevel(overview);
  if (critical + warning > 0) {
    const parts = [critical > 0 ? plural(critical, "critical anomaly", "critical anomalies") : "", warning > 0 ? plural(warning, "warning", "warnings") : ""].filter(Boolean);
    return { level, sentence: `${parts.join(" and ")} open. Respectfully awaiting command, Sir.` };
  }
  if (blind > 0) return { level, sentence: `No anomaly is open, but ${plural(blind, "post", "posts")} could not be verified. Standing by for orders.` };
  return { level, sentence: "All monitored posts report nominal operational status. Standing by for orders." };
}

/** What the President pastes to Gemini, then to Claude: the recorded coordinates, nothing added. */
function briefing(list: Dispatch[], data: MilitaryResponse, scope: string): string {
  const overview = data.overview;
  const lines = [
    "AI MILITARY CHAT — BRIEFING FOR GEMINI / CLAUDE",
    `Issued by: ${PRESIDENT}`,
    `Prepared: ${stamp(new Date().toISOString())} ${ZONE}`,
    `Production commit: ${data.commit ?? overview?.production.commit_sha ?? "not exposed by the host"}`,
    overview ? `Open alerts: ${overview.counts.open_critical} critical, ${overview.counts.open_warning} warning` : "Open alerts: registry not deployed",
    overview?.usage ? `AI consumption today (UTC): ${overview.usage.today} of ${data.ceiling}` : "AI consumption today: not verified",
    `Scope: ${scope}`,
    "",
  ];
  list.forEach((d, index) => {
    const facts = Object.entries(d.sanitized_context).map(([key, value]) => `${key}=${value}`);
    lines.push(`[${index + 1}] ${d.severity.toUpperCase()} — ${d.unit_code} (${d.unit_role.toUpperCase()} / ${d.corps}) — dispatch #${d.id}`);
    if (d.message_type === "incident") {
      lines.push(
        `Route: ${d.route ?? "not recorded"}`,
        `Error code: ${d.error_code ?? "none"}`,
        `Finding: ${d.title}`,
        ...(facts.length ? [`Facts: ${facts.join(", ")}`] : []),
        `Occurrences: ${d.occurrence_count}${d.affected_users_count == null ? "" : ` | Students affected: ${d.affected_users_count}`}${d.recurrence_count ? ` | Returned after resolution: ${d.recurrence_count}` : ""}`
      );
    } else lines.push(d.body_en);
    lines.push(`First seen: ${stamp(d.first_seen_at)} | Last seen: ${stamp(d.last_seen_at)} (${ZONE})`, `Commit: ${d.commit_sha ?? "not exposed"} | Status: ${statusOf(d)}`, "");
  });
  if (list.length === 0) lines.push("No open anomaly on record.", "");
  lines.push(
    "RULES",
    "Gemini: analyse these coordinates and prepare one precise order. Invent nothing.",
    `Claude: act only on an explicit order of ${PRESIDENT}.`,
    "This briefing contains no student data."
  );
  return lines.join("\n");
}

function Insignia({ role, president }: { role: UnitRole; president?: boolean }) {
  const Icon = president || role === "officer" ? Star : role === "command" ? ShieldCheck : ChevronsUp;
  return (
    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-md", president || role === "command" ? oliveFill : cn("border border-current bg-card", olive))} aria-hidden>
      <Icon className={cn("h-[18px] w-[18px]", president && "fill-current")} />
    </span>
  );
}

function Figure({ label, value, detail, tone, onClick, children }: { label: string; value: ReactNode; detail?: ReactNode; tone?: string; onClick?: () => void; children?: ReactNode }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag {...(onClick ? { type: "button" as const, onClick } : {})} className={cn("flex min-w-0 flex-col justify-start bg-card px-3.5 py-3 text-left sm:px-4", onClick && "transition-colors hover:bg-muted/60")}>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn("mt-1 max-w-full truncate text-lg font-semibold tabular-nums leading-tight sm:text-xl", tone)}>{value}</p>
      {children}
      {detail ? <p className="mt-1 text-xs leading-snug text-muted-foreground">{detail}</p> : null}
    </Tag>
  );
}

function CommandBanner({ data, onOpenCritical, onCopyCommit, copied }: { data: MilitaryResponse; onOpenCritical: () => void; onCopyCommit: (sha: string) => void; copied: boolean }) {
  const { overview, ceiling } = data;
  const state = overview ? situation(overview) : null;
  const commit = data.commit ?? overview?.production.commit_sha ?? null;
  const today = overview?.usage?.today ?? null;
  const share = today == null ? 0 : Math.min(1, today / ceiling);
  const salute = overview?.salute;
  const saluteState = !salute
    ? { value: "NOT DEPLOYED", detail: "Registry required", tone: "text-muted-foreground" }
    : salute.today
      ? { value: "DELIVERED", detail: `Today at ${TIME.format(new Date(salute.today.at))}`, tone: "text-emerald-700 dark:text-emerald-400" }
      : !salute.schedule.active
        ? { value: "NOT SCHEDULED", detail: `${salute.schedule.reason ?? "The schedule is paused"}. Enable Cron in Supabase, then run the migration again.`, tone: "text-amber-700 dark:text-amber-400" }
        : salute.missed_today
          ? { value: "MISSED TODAY", detail: `Next: ${SOON.format(new Date(salute.next_at))}`, tone: "text-red-600 dark:text-red-400" }
          : { value: "SCHEDULED", detail: `Next: ${SOON.format(new Date(salute.next_at))}`, tone: "" };

  return (
    <section aria-label="Command banner" className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3">
        <Insignia role="command" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-tight">High Command</p>
          <p className="text-xs text-muted-foreground">{PRESIDENT}</p>
        </div>
        <p className={cn("w-full rounded-md px-3 py-1.5 text-center text-sm font-bold tracking-wide sm:w-auto", state ? LEVEL_TONE[state.level] : "bg-zinc-500 text-white")}>
          <span className="sr-only">Global alert level: </span>
          {state?.level ?? "OFFLINE — NOT DEPLOYED"}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-px border-t border-border bg-border lg:grid-cols-4">
        <Figure
          label="Open critical"
          value={overview ? COUNT.format(overview.counts.open_critical) : "—"}
          tone={overview && overview.counts.open_critical > 0 ? "text-red-600 dark:text-red-400" : undefined}
          detail={overview ? `${plural(overview.counts.open_warning, "warning", "warnings")} open` : "Registry required"}
          onClick={overview ? onOpenCritical : undefined}
        />
        <Figure
          label="AI consumption today"
          value={
            <>
              {today == null ? "—" : COUNT.format(today)} <span className="text-sm font-medium text-muted-foreground">/ {COUNT.format(ceiling)}</span>
            </>
          }
          detail={overview?.usage ? `Yesterday: ${COUNT.format(overview.usage.yesterday)}` : "Not verified"}
        >
          <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span className={cn("block h-full rounded-full", share >= 1 ? "bg-red-600" : share >= 0.8 ? "bg-amber-500" : "bg-[#4d5a2b] dark:bg-[#8b9a5b]")} style={{ width: `${share * 100}%` }} />
          </span>
        </Figure>
        <Figure
          label="Production commit"
          value={<span className="font-mono text-base sm:text-lg">{commit ? commit.slice(0, 7) : "NOT EXPOSED"}</span>}
          detail={copied ? "Copied" : commit ? "Tap to copy the full SHA" : "The host does not give its version"}
          onClick={commit ? () => onCopyCommit(commit) : undefined}
        />
        <Figure label="Daily salute 08:00 DZ" value={<span className="text-base sm:text-lg">{saluteState.value}</span>} detail={saluteState.detail} tone={saluteState.tone} />
      </div>
      {overview ? (
        <p className="border-t border-border px-4 py-3 font-mono text-[13px] leading-relaxed">
          <span className={cn("font-semibold", olive)}>[MILITARY SALUTE]</span> {PRESIDENT}, Sir. {state?.sentence}
          <span className="block pt-1 font-sans text-xs text-muted-foreground">Verified {stamp(overview.generated_at)}, Algiers time</span>
        </p>
      ) : null}
    </section>
  );
}

function Posts({ overview }: { overview: MilitaryOverview | null }) {
  const [open, setOpen] = useState(false);
  const posts = overview
    ? overview.posts.map((p) => ({ code: p.unit_code, role: p.unit_role, post: p.post, state: p.state as PostState | "AWAITING", activity: p.activity == null ? null : `${p.activity_label}: ${COUNT.format(p.activity)}` }))
    : Object.entries(UNITS).map(([code, u]) => ({ code, role: u.role as UnitRole, post: u.post as string, state: "AWAITING" as const, activity: null }));
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm lg:self-start">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 text-left lg:pointer-events-none" tabIndex={0}>
        <span className="text-sm font-semibold">Posts on duty</span>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          {posts.length} units
          <ChevronDown className={cn("h-4 w-4 transition-transform lg:hidden", open && "rotate-180")} aria-hidden />
        </span>
      </button>
      <ul className={cn("divide-y divide-border border-t border-border lg:block", open ? "block" : "hidden")}>
        {posts.map((p) => (
          <li key={p.code} className="px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-mono text-[13px] font-semibold">{p.code}</span>
              <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold">
                <span className={cn("h-2 w-2 rounded-full", STATE[p.state].dot)} aria-hidden />
                {STATE[p.state].label}
              </span>
            </div>
            <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{p.post}</p>
            {p.activity ? <p className="mt-0.5 text-xs tabular-nums leading-snug">{p.activity}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Action({ icon, label, busy, onClick, strong }: { icon: ReactNode; label: string; busy?: boolean; onClick: () => void; strong?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={cn(
        "inline-flex min-h-[40px] items-center gap-1.5 rounded-md border px-3 text-[13px] font-semibold transition-colors disabled:opacity-50",
        strong ? cn("border-transparent hover:opacity-90", oliveFill) : "border-border bg-card hover:bg-muted"
      )}
    >
      {icon}
      {label}
    </button>
  );
}

const PRESIDENT_CARD = "border-l border-r-4 border-r-[#4d5a2b] bg-[#4d5a2b]/[0.07] dark:border-r-[#8b9a5b] dark:bg-[#8b9a5b]/10";

/** A command, or a message on its way: a short card, so that the answer under it stays in view. */
function CommandCard({ id, text, note }: { id?: number; text: string; note: ReactNode }) {
  return (
    <li data-dispatch={id} className="flex flex-row-reverse gap-2.5">
      <span className="hidden sm:block">
        <Insignia role="command" president />
      </span>
      <article className={cn("min-w-0 flex-1 rounded-xl border border-border bg-card px-3.5 py-2.5 font-mono text-[13px] sm:max-w-[46rem]", PRESIDENT_CARD)}>
        <header className="flex items-center justify-between gap-2">
          <span className="font-sans font-semibold">{PRESIDENT}</span>
          <span className="flex shrink-0 items-center gap-1.5 font-sans text-xs tabular-nums text-muted-foreground">{note}</span>
        </header>
        <p className="mt-1 whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]" dir="auto">
          {text}
        </p>
      </article>
    </li>
  );
}

function DispatchCard({ dispatch: d, busy, selected, onSelect, onAct }: { dispatch: Dispatch; busy: boolean; selected: boolean; onSelect: () => void; onAct: (action: "acknowledge" | "resolve" | "reopen") => void }) {
  const order = isPresident(d);
  /** An answer carries its own time and leaves nothing to decide: no status, no action. */
  const reply = isReply(d);
  const lines = d.body_en.split("\n");
  const salute = !order && lines[0]?.startsWith("[") ? lines[0] : null;
  return (
    <li data-dispatch={d.id} className={cn("flex gap-2.5", order && "flex-row-reverse")}>
      <span className="hidden sm:block">
        <Insignia role={d.unit_role} president={order} />
      </span>
      <article
        className={cn(
          "min-w-0 flex-1 rounded-xl border border-l-4 border-border bg-card px-3.5 py-3 sm:max-w-[46rem]",
          SEVERITY[d.severity].edge,
          order && PRESIDENT_CARD,
          d.status === "resolved" && !reply && "opacity-75",
          selected && "ring-2 ring-[#4d5a2b] dark:ring-[#8b9a5b]"
        )}
      >
        <header className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="font-mono text-[13px] font-bold">{order ? PRESIDENT : d.unit_code}</span>
          <span className="text-xs text-muted-foreground">
            {order ? "Commander in chief" : `${d.unit_role.charAt(0).toUpperCase()}${d.unit_role.slice(1)}, ${d.corps}`}
          </span>
          <span className="ml-auto flex items-center gap-1.5">
            {d.message_type === "incident" ? <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-bold", SEVERITY[d.severity].badge)}>{SEVERITY[d.severity].label}</span> : null}
            <span className={cn("rounded border border-border px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground", reply && "hidden sm:inline")}>{statusOf(d)}</span>
          </span>
        </header>

        <div className="mt-2 font-mono text-[13px] leading-relaxed tracking-[-0.05em] [overflow-wrap:anywhere] sm:tracking-normal">
          {salute ? <p className={cn("font-semibold", olive)}>{salute}</p> : null}
          <p className="whitespace-pre-wrap" dir="auto">{(salute ? lines.slice(1) : lines).join("\n")}</p>
        </div>

        {reply ? null : (
          <p className="mt-2 text-xs tabular-nums leading-relaxed text-muted-foreground">
            {d.message_type === "incident" ? (
              <>
                First seen {stamp(d.first_seen_at)}. Last seen {stamp(d.last_seen_at)}. {plural(d.occurrence_count, "occurrence", "occurrences")}
                {d.affected_users_count == null ? "" : `, ${plural(d.affected_users_count, "student", "students")} affected`}.
              </>
            ) : (
              <>Recorded {stamp(d.first_seen_at)}.</>
            )}
            {d.status === "resolved" && d.resolved_at ? ` ${order ? "Executed" : "Resolved"} ${stamp(d.resolved_at)}.` : d.acknowledged_at ? ` Acknowledged ${stamp(d.acknowledged_at)}.` : ""}
          </p>
        )}

        <footer className={cn("flex flex-wrap items-center gap-2", reply ? "mt-1" : "mt-2.5")}>
          {d.status === "new" && !order ? <Action icon={<Check className="h-4 w-4" aria-hidden />} label="Acknowledge" busy={busy} onClick={() => onAct("acknowledge")} strong={d.message_type === "incident"} /> : null}
          {d.status !== "resolved" && d.message_type !== "daily_salute" ? <Action icon={<CheckCheck className="h-4 w-4" aria-hidden />} label="Resolve" busy={busy} onClick={() => onAct("resolve")} /> : null}
          {d.status !== "new" && d.message_type !== "daily_salute" && !reply ? <Action icon={<RotateCcw className="h-4 w-4" aria-hidden />} label="Reopen" busy={busy} onClick={() => onAct("reopen")} /> : null}
          <label className="ml-auto flex min-h-[40px] cursor-pointer items-center gap-2 text-[13px] text-muted-foreground">
            <input type="checkbox" checked={selected} onChange={onSelect} className="h-4 w-4 accent-[#4d5a2b]" />
            Add to briefing
          </label>
        </footer>
      </article>
    </li>
  );
}

function Pick({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn("h-11 w-full min-w-0 rounded-lg border bg-background px-2 text-base sm:h-10 sm:text-[13px]", value === "all" ? "border-border text-muted-foreground" : "border-[#4d5a2b] font-semibold dark:border-[#8b9a5b]")}
    >
      <option value="all">{label}: all</option>
      {options.map(([id, text]) => (
        <option key={id} value={id}>
          {text}
        </option>
      ))}
    </select>
  );
}

export default function MilitaryTab() {
  const { data, error, reload, replace } = useAdminData<MilitaryResponse>(API, { maxAgeMs: 10_000, pollMs: 30_000 });
  const [filters, setFilters] = useState<Filters>(NO_FILTER);
  const [showFilters, setShowFilters] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState<number | "order" | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [order, setOrder] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const [resting, setResting] = useState(false);
  const [flash, setFlash] = useFlash();
  const nonce = useRef<string | null>(null);
  const room = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLTextAreaElement>(null);
  const seen = useRef("");

  // Oldest first, like any conversation: the latest dispatch sits right above the order bar.
  const all = useMemo(() => [...(data?.dispatches ?? [])].sort((a, b) => a.last_seen_at.localeCompare(b.last_seen_at) || a.id - b.id), [data]);
  const shown = useMemo(() => all.filter((d) => matches(d, filters)), [all, filters]);
  const corps = useMemo(() => Array.from(new Set([...Object.values(UNITS).map((u) => u.corps as string), "HIGH COMMAND"])), []);
  const active = Number(filters.corps !== "all") + Number(filters.role !== "all") + Number(filters.severity !== "all") + Number(filters.status !== "all");

  // Opening the tab, a new dispatch or another filter shows the end of the thread; a status change moves nothing.
  // A long last dispatch is shown from its first line, and an answer under the message it answers.
  const last = shown[shown.length - 1];
  const top = last && isReply(last) ? (shown[shown.length - 2] ?? last) : last;
  const tail = `${JSON.stringify(filters)}:${shown.length}:${last?.id ?? 0}:${sending ?? ""}`;
  useEffect(() => {
    if (seen.current === tail || !feed.current) return;
    seen.current = tail;
    const first = sending ? null : feed.current.querySelector<HTMLElement>(`[data-dispatch="${top?.id}"]`);
    feed.current.scrollTop = first ? first.offsetTop - 12 : feed.current.scrollHeight;
  }, [tail, sending, top]);

  useEffect(() => {
    if (!resting) return;
    const timer = window.setTimeout(() => setResting(false), COMMAND_COOLDOWN_MS);
    return () => window.clearTimeout(timer);
  }, [resting]);

  if (!data) return error ? <ErrorBanner message={error} onRetry={reload} /> : <TabSkeleton />;

  const refresh = () => {
    invalidateAdminData(`${API}?summary`);
    reload();
  };
  const act = async (id: number, action: "acknowledge" | "resolve" | "reopen") => {
    setBusy(id);
    setFailure(null);
    try {
      await postAdmin(API, { action, ids: [id] });
      refresh();
    } catch (reason) {
      setFailure(reason instanceof Error ? reason.message : "The action failed.");
    } finally {
      setBusy(null);
    }
  };
  /** A quick command, or what is typed in the bar. */
  const send = async (quick?: string) => {
    const text = quick ?? order.trim();
    if (!text || busy !== null) return;
    // Kept until the server has answered: pressing again after a lost connection never records a message twice.
    const key = quick ? newKey() : (nonce.current ??= newKey());
    setBusy("order");
    setSending(text);
    setFailure(null);
    setFilters(NO_FILTER);
    try {
      const { dispatches } = await postAdmin<MilitaryExchange>(API, { action: "note", text, nonce: key });
      if (!quick) {
        nonce.current = null;
        setOrder((current) => (current.trim() === text ? "" : current));
      }
      if (dispatches.some(isCommand)) setResting(true);
      replace({ ...data, dispatches: [...data.dispatches.filter((d) => dispatches.every((n) => n.id !== d.id)), ...dispatches] });
      refresh();
      // Now comes the reading: the keyboard of a phone closes, and the whole thread is brought into view.
      if (!hasMouse()) bar.current?.blur();
      room.current?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    } catch (reason) {
      setFailure(reason instanceof Error ? reason.message : "The message was not recorded.");
    } finally {
      setSending(null);
      setBusy(null);
    }
  };
  // With a keyboard and a mouse, Enter sends and Shift + Enter adds a line; on a phone, Return adds a line.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || !hasMouse()) return;
    event.preventDefault();
    void send();
  };
  const open = all.filter((d) => d.message_type === "incident" && d.status !== "resolved");
  const critical = open.filter((d) => d.severity === "critical");
  const chosen = all.filter((d) => selected.has(d.id));
  const [scope, list] = chosen.length ? ["dispatches selected by the President", chosen] : critical.length ? ["all open critical alerts", critical] : ["all open alerts", open];
  const copyBriefing = async () => {
    if (await copyText(briefing(list, data, scope))) setFlash("briefing");
    else setFailure("The browser refused the copy.");
  };

  return (
    <div className="space-y-4" lang="en">
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {!data.deployed ? (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200" role="status">
          <Database className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <p className="min-w-0">
            <strong className="font-semibold">Registry not deployed.</strong> The units are in place but cannot write a dispatch yet. Run{" "}
            <code className="rounded bg-amber-500/20 px-1 [overflow-wrap:anywhere]">{MIGRATION}</code> in the Supabase SQL editor. Nothing is simulated in the meantime.
          </p>
        </div>
      ) : null}

      <CommandBanner
        data={data}
        copied={flash === "commit"}
        onCopyCommit={(sha) => void copyText(sha).then((ok) => ok && setFlash("commit"))}
        onOpenCritical={() => setFilters({ ...NO_FILTER, type: "incident", severity: "critical", status: "open" })}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <section aria-label="AI military chat" className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-sm lg:flex lg:h-[max(34rem,calc(100dvh-7.5rem))] lg:flex-col">
          <div className="space-y-2 border-b border-border p-2.5 sm:p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Segmented<TypeFilter>
                value={filters.type}
                onChange={(type) => setFilters((f) => ({ ...f, type }))}
                options={(["all", "incident", "daily_salute", "commander_note"] as const).map((id) => ({ id, label: id === "all" ? "All" : TYPE_LABEL[id], count: all.filter((d) => ofType(d, id)).length }))}
              />
              <button type="button" onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters} className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg border border-border px-3 text-[13px] font-semibold sm:hidden">
                <SlidersHorizontal className="h-4 w-4" aria-hidden />
                Filters{active ? ` (${active})` : ""}
              </button>
              <button
                type="button"
                onClick={() => void copyBriefing()}
                className={cn("inline-flex min-h-[44px] flex-[2_1_13rem] items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-semibold leading-tight transition-opacity hover:opacity-90 sm:ml-auto sm:flex-none", oliveFill)}
              >
                <ClipboardCopy className="h-4 w-4 shrink-0" aria-hidden />
                {flash === "briefing" ? "Briefing copied" : `Copy Briefing for Gemini / Claude${chosen.length ? ` (${chosen.length})` : ""}`}
              </button>
            </div>
            <div className={cn("grid-cols-2 gap-2 sm:grid sm:grid-cols-4", showFilters ? "grid" : "hidden")}>
              <Pick label="Corps" value={filters.corps} options={corps.map((c) => [c, c])} onChange={(value) => setFilters((f) => ({ ...f, corps: value }))} />
              <Pick label="Rank" value={filters.role} options={[["soldier", "Soldier"], ["officer", "Officer"], ["command", "Command"]]} onChange={(role) => setFilters((f) => ({ ...f, role }))} />
              <Pick label="Severity" value={filters.severity} options={[["critical", "Critical"], ["warning", "Warning"], ["info", "Info"]]} onChange={(severity) => setFilters((f) => ({ ...f, severity }))} />
              <Pick label="Status" value={filters.status} options={[["open", "Open"], ["new", "New"], ["acknowledged", "Acknowledged"], ["resolved", "Resolved"]]} onChange={(status) => setFilters((f) => ({ ...f, status }))} />
            </div>
          </div>

          {/* On a phone the thread and its bar fill the screen between the title and the menu, the filters being just above. */}
          <div
            ref={room}
            className="flex h-[max(25rem,calc(100dvh-9.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] scroll-mb-[calc(env(safe-area-inset-bottom)+4.5rem)] scroll-mt-[calc(env(safe-area-inset-top)+4rem)] flex-col lg:h-auto lg:min-h-0 lg:flex-1 lg:scroll-mb-4 lg:scroll-mt-48"
          >
            <div ref={feed} role="log" aria-label="Dispatches" tabIndex={0} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain bg-muted/30 p-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#4d5a2b]/50 sm:p-4">
              {shown.length === 0 && !sending ? (
                <p className="flex h-full min-h-[10rem] items-center justify-center px-6 text-center text-sm leading-relaxed text-muted-foreground">
                  {all.length > 0
                    ? "No dispatch matches these filters."
                    : data.deployed
                      ? "No dispatch on record. A unit writes here only when it verifies an anomaly at its post."
                      : "No dispatch can be recorded before the registry is deployed."}
                </p>
              ) : (
                <ol className="space-y-3">
                  {shown.map((d, index) => {
                    const day = DAY.format(new Date(d.last_seen_at));
                    const newDay = index === 0 || DAY.format(new Date(shown[index - 1].last_seen_at)) !== day;
                    return [
                      newDay ? (
                        <li key={`day-${d.id}`} className="py-1 text-center text-xs font-semibold text-muted-foreground">
                          {day}
                        </li>
                      ) : null,
                      isCommand(d) ? (
                        <CommandCard key={d.id} id={d.id} text={d.body_en} note={TIME.format(new Date(d.first_seen_at))} />
                      ) : (
                        <DispatchCard
                          key={d.id}
                          dispatch={d}
                          busy={busy === d.id}
                          selected={selected.has(d.id)}
                          onSelect={() =>
                            setSelected((current) => {
                              const next = new Set(current);
                              if (!next.delete(d.id)) next.add(d.id);
                              return next;
                            })
                          }
                          onAct={(action) => void act(d.id, action)}
                        />
                      ),
                    ];
                  })}
                  {sending ? <CommandCard text={sending} note={<><Spinner className="h-3.5 w-3.5" /> Sending</>} /> : null}
                </ol>
              )}
            </div>

            <form
              className="border-t border-border p-2.5 sm:p-3"
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
            >
              {failure ? (
                <p role="alert" className="mb-2 rounded-lg bg-red-600/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
                  {failure}
                </p>
              ) : null}
              <div role="group" aria-label="Quick commands" className="-mx-2.5 mb-2 flex gap-1.5 overflow-x-auto px-2.5 [scrollbar-width:none] sm:-mx-3 sm:px-3 [&::-webkit-scrollbar]:hidden">
                {QUICK_COMMANDS.map((command) => (
                  <button
                    key={command}
                    type="button"
                    onClick={() => void send(command)}
                    disabled={!data.deployed || busy !== null || resting}
                    className={cn("h-9 shrink-0 rounded-md border border-[#4d5a2b]/40 bg-[#4d5a2b]/[0.07] px-3 text-[13px] font-semibold transition hover:bg-[#4d5a2b]/15 active:scale-95 disabled:opacity-45 dark:border-[#8b9a5b]/45 dark:bg-[#8b9a5b]/10 dark:hover:bg-[#8b9a5b]/20", olive)}
                  >
                    {command}
                  </button>
                ))}
              </div>
              <div className="flex items-end gap-2">
                <textarea
                  ref={bar}
                  value={order}
                  onChange={(event) => {
                    setOrder(event.target.value);
                    nonce.current = null;
                  }}
                  onKeyDown={onKeyDown}
                  dir="auto"
                  rows={2}
                  maxLength={2000}
                  disabled={!data.deployed}
                  aria-label="Order of the President"
                  placeholder={data.deployed ? "Record an order, Mr. President" : "Orders open once the registry is deployed"}
                  className="min-h-[52px] w-full min-w-0 flex-1 resize-none rounded-lg border border-border bg-background px-3 py-2 text-base placeholder:text-muted-foreground focus:border-[#4d5a2b] focus:outline-none focus:ring-2 focus:ring-[#4d5a2b]/25 disabled:opacity-60 dark:focus:border-[#8b9a5b] sm:text-sm"
                />
                <button type="submit" disabled={!data.deployed || !order.trim() || busy !== null} className={cn("inline-flex h-[52px] shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-45", oliveFill)}>
                  {busy === "order" ? <Spinner /> : <Send className="h-4 w-4" aria-hidden />}
                  <span className="sr-only sm:not-sr-only">Send</span>
                </button>
              </div>
              <p className="mt-1.5 min-h-8 text-xs text-muted-foreground sm:min-h-0">
                {resting ? `Stand by, Sir: one command every ${COMMAND_COOLDOWN_MS / 1000} seconds.` : `Dated and signed ${PRESIDENT}. Units report facts and never act.`}
              </p>
            </form>
          </div>
        </section>

        <Posts overview={data.overview} />
      </div>
    </div>
  );
}
