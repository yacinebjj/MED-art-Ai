"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Database, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ActivityGroup } from "@/lib/activity-kinds";
import { STATUS_LABEL, type PayStatus } from "@/lib/admin/types";

/* ─── data ──────────────────────────────────────────────────────────────── */

const memory = new Map<string, { at: number; data: unknown }>();

const INVALIDATE_EVENT = "medart-admin:invalidate";

/**
 * Drops cached admin responses (all of them, or those whose URL starts with
 * `prefix`), except `keep`; mounted panels whose data was dropped refetch.
 */
export function invalidateAdminData(prefix?: string, keep?: string): void {
  for (const key of Array.from(memory.keys())) if ((!prefix || key.startsWith(prefix)) && key !== keep) memory.delete(key);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(INVALIDATE_EVENT));
}

/** A refusal from an admin route, with its HTTP status and, when the route gives one, its code. */
export class AdminRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null
  ) {
    super(message);
    this.name = "AdminRequestError";
  }
}

async function readJson<T>(response: Response): Promise<T> {
  const json = (await response.json().catch(() => null)) as ({ success?: boolean; error?: string; code?: unknown } & T) | null;
  if (!response.ok || !json || json.success === false) {
    const message = json?.error || (response.status === 401 || response.status === 403 ? "Session admin expirée — reconnecte-toi." : `Erreur ${response.status}`);
    throw new AdminRequestError(message, response.status, typeof json?.code === "string" ? json.code : null);
  }
  return json;
}

export async function getAdmin<T>(url: string): Promise<T> {
  return readJson<T>(await fetch(url, { cache: "no-store", credentials: "same-origin" }));
}

export async function postAdmin<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    credentials: "same-origin",
  });
  return readJson<T>(response);
}

interface AdminDataState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

/** GET with a short in-memory cache (tab switches are instant) and optional polling while the page is visible. */
export function useAdminData<T>(url: string | null, options: { maxAgeMs?: number; pollMs?: number } = {}) {
  const { maxAgeMs = 30_000, pollMs } = options;
  const [state, setState] = useState<AdminDataState<T>>(() => {
    const hit = url ? memory.get(url) : undefined;
    return { data: (hit?.data as T | undefined) ?? null, error: null, loading: !hit };
  });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!url) return;
    const hit = memory.get(url);
    if (tick === 0 && hit && Date.now() - hit.at < maxAgeMs) {
      setState({ data: hit.data as T, error: null, loading: false });
      return;
    }
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    fetch(url, { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then((response) => readJson<T>(response))
      .then((data) => {
        memory.set(url, { at: Date.now(), data });
        setState({ data, error: null, loading: false });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState((s) => ({ data: s.data, error: error instanceof Error ? error.message : "Erreur réseau.", loading: false }));
      });
    return () => controller.abort();
  }, [url, tick, maxAgeMs]);

  useEffect(() => {
    if (!url) return;
    const onInvalidate = () => {
      if (!memory.has(url)) reload();
    };
    window.addEventListener(INVALIDATE_EVENT, onInvalidate);
    return () => window.removeEventListener(INVALIDATE_EVENT, onInvalidate);
  }, [url, reload]);

  useEffect(() => {
    if (!url || !pollMs) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, pollMs);
    return () => window.clearInterval(id);
  }, [url, pollMs, reload]);

  const replace = useCallback(
    (data: T) => {
      if (url) memory.set(url, { at: Date.now(), data });
      setState({ data, error: null, loading: false });
    },
    [url]
  );

  return { ...state, reload, replace };
}

/** Re-renders every `ms` so relative times (« il y a 2 min ») stay true. */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

/* ─── formatting ────────────────────────────────────────────────────────── */

const NUMBER = new Intl.NumberFormat("fr-FR");
const DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Algiers" });
const DATE_SHORT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "Africa/Algiers" });
const DATE_TIME = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Algiers" });

export const fmtNumber = (n: number | null | undefined): string => (n == null ? "—" : NUMBER.format(Math.round(n)));
export const fmtDZD = (n: number | null | undefined): string => (n == null ? "—" : `${NUMBER.format(Math.round(n))} DZD`);
export const fmtPercent = (ratio: number): string => `${(ratio * 100).toFixed(ratio > 0 && ratio < 0.1 ? 1 : 0)} %`;

function parse(iso: string | null | undefined): number {
  if (!iso) return NaN;
  return Date.parse(iso);
}

export function fmtDate(iso: string | null | undefined): string {
  const t = parse(iso);
  return Number.isFinite(t) ? DATE.format(t) : "—";
}
export function fmtDateShort(iso: string | null | undefined): string {
  const t = parse(iso);
  return Number.isFinite(t) ? DATE_SHORT.format(t) : "—";
}
export function fmtDateTime(iso: string | null | undefined): string {
  const t = parse(iso);
  return Number.isFinite(t) ? DATE_TIME.format(t) : "—";
}

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  const t = parse(iso);
  if (!Number.isFinite(t)) return "jamais";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "à l'instant";
  const m = Math.round(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `il y a ${d} j`;
  return DATE.format(t);
}

export function daysUntil(iso: string | null | undefined, now = Date.now()): number | null {
  const t = parse(iso);
  return Number.isFinite(t) ? Math.ceil((t - now) / 86_400_000) : null;
}

export function normalizeSearch(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/* ─── export / clipboard ────────────────────────────────────────────────── */

type Cell = string | number | null | undefined;

/** CSV for Excel FR / Google Sheets: « ; » separator, UTF-8 BOM, formula injection neutralised. */
export function downloadCsv(filename: string, header: string[], rows: Cell[][]): void {
  const escape = (value: Cell): string => {
    let text = value == null ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const body = [header, ...rows].map((row) => row.map(escape).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([`﻿${body}`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** « Copié ✓ » feedback on a button for 1.6 s. */
export function useFlash(): [string | null, (key: string) => void] {
  const [flash, setFlash] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);
  const trigger = useCallback((key: string) => {
    setFlash(key);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setFlash(null), 1600);
  }, []);
  return [flash, trigger];
}

/* ─── primitives ────────────────────────────────────────────────────────── */

export function Panel({ title, action, children, className, padded = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={cn("min-w-0 rounded-2xl border border-border/70 bg-card text-card-foreground shadow-sm", className)}>
      {(title || action) && (
        <header className="flex min-h-[3rem] items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5">
          {title ? <h2 className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere] sm:truncate">{title}</h2> : <span />}
          {action}
        </header>
      )}
      <div className={cn(padded && "p-4")}>{children}</div>
    </section>
  );
}

const TONES = {
  sky: "bg-sky-500/10 text-sky-600 dark:text-sky-300",
  emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
  violet: "bg-violet-500/10 text-violet-600 dark:text-violet-300",
  amber: "bg-amber-500/10 text-amber-600 dark:text-amber-300",
  rose: "bg-rose-500/10 text-rose-600 dark:text-rose-300",
  zinc: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300",
} as const;
export type Tone = keyof typeof TONES;

export function Kpi({ icon, label, value, unit, sub, tone = "sky", onClick }: { icon: ReactNode; label: string; value: ReactNode; unit?: string; sub?: ReactNode; tone?: Tone; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick } : {})}
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-2xl border border-border/70 bg-card p-3.5 text-left shadow-sm sm:p-4",
        onClick && "transition-colors hover:border-primary-400/60 active:scale-[0.99]"
      )}
    >
      <div className="flex items-center gap-2">
        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", TONES[tone])}>{icon}</span>
        <span className="min-w-0 text-xs font-medium leading-tight text-muted-foreground">{label}</span>
      </div>
      {/* The unit drops to its own line before the number is ever cut. */}
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-[1.7rem]">
        <span className="min-w-0 truncate">{value}</span>
        {unit ? <span className="text-sm font-medium text-muted-foreground">{unit}</span> : null}
      </div>
      {sub ? <div className="min-w-0 text-xs leading-snug text-muted-foreground">{sub}</div> : null}
    </Tag>
  );
}

const STATUS_TONE: Record<PayStatus, string> = {
  chargily: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300",
  code: "bg-violet-500/10 text-violet-700 ring-violet-500/25 dark:text-violet-300",
  baridimob: "bg-amber-400/15 text-amber-800 ring-amber-500/30 dark:text-amber-200",
  admin: "bg-sky-500/10 text-sky-700 ring-sky-500/25 dark:text-sky-300",
  expired: "bg-amber-500/10 text-amber-700 ring-amber-500/25 dark:text-amber-300",
  free: "bg-zinc-500/10 text-zinc-600 ring-zinc-500/20 dark:text-zinc-300",
};

export function StatusBadge({ status, className }: { status: PayStatus; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset", STATUS_TONE[status], className)}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export const GROUP_TONE: Record<ActivityGroup, string> = {
  ia: "bg-sky-500",
  copilot: "bg-violet-500",
  exam: "bg-amber-500",
  course: "bg-teal-500",
  billing: "bg-emerald-500",
  account: "bg-zinc-400",
  admin: "bg-rose-500",
};

export function Chip({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex max-w-full items-center gap-1 truncate rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground", className)}>{children}</span>;
}

export function Avatar({ name, online }: { name: string; online?: boolean }) {
  const initials =
    name
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "?";
  return (
    <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-500/20 to-violet-500/20 text-sm font-semibold text-primary-700 dark:text-primary-200">
      {initials}
      {online ? <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-card" aria-label="En ligne" /> : null}
    </span>
  );
}

/** Horizontally scrollable segmented control: never widens the page on a phone. */
/** Phone grid of six columns: rows of three (span 2) or two (span 3); a short last row stretches so every row stays even. */
function segmentSpan(index: number, count: number): string {
  const perRow = count % 3 === 0 ? 3 : count % 2 === 0 ? 2 : 3;
  const lastRowStart = count - (count % perRow || perRow);
  const inRow = index >= lastRowStart ? count - lastRowStart : perRow;
  return inRow === 1 ? "col-span-6" : inRow === 2 ? "col-span-3" : "col-span-2";
}

/**
 * Pill tabs. Phones: an even full-width grid (`short` labels when given) that never scrolls sideways nor clips a
 * label; from sm up: the usual pill row, wrapping onto a second row when the labels need more room.
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
}: {
  value: T;
  options: { id: T; label: string; short?: string; count?: number }[];
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={cn("grid w-full grid-cols-6 gap-1 rounded-2xl bg-muted/70 p-1 sm:inline-flex sm:w-auto sm:max-w-full sm:flex-wrap", className)}>
      {options.map((option, index) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={value === option.id}
          aria-label={option.short ? `${option.label}${option.count != null ? ` (${option.count})` : ""}` : undefined}
          onClick={() => onChange(option.id)}
          className={cn(
            segmentSpan(index, options.length),
            "flex min-h-[44px] min-w-0 items-center justify-center rounded-xl px-1.5 text-center text-[13px] font-medium leading-tight transition-colors [overflow-wrap:anywhere] sm:whitespace-nowrap sm:px-3.5 sm:text-sm",
            value === option.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {option.short ? (
            <>
              <span className="sm:hidden">{option.short}</span>
              <span className="hidden sm:inline">{option.label}</span>
            </>
          ) : (
            option.label
          )}
          {option.count != null ? <span className="ml-1 text-xs tabular-nums opacity-70 sm:ml-1.5">{option.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export const inputClass =
  "h-11 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 sm:text-sm";

export const buttonClass = {
  primary:
    "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-700 active:scale-[0.98] disabled:opacity-50",
  ghost:
    "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted active:scale-[0.98] disabled:opacity-50",
  danger:
    "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-500/15 active:scale-[0.98] disabled:opacity-50 dark:text-rose-300",
} as const;

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-4 w-4 animate-spin", className)} aria-hidden />;
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{message}</span>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="min-h-[44px] rounded-lg px-3 font-semibold underline-offset-2 hover:underline">
          Réessayer
        </button>
      ) : null}
    </div>
  );
}

export function MigrationNotice({ what }: { what: string }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
      <Database className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p className="min-w-0">
        <strong className="font-semibold">Migration SQL à appliquer</strong> — {what} Exécute <code className="rounded bg-amber-500/15 px-1">supabase/migrations/20261210_admin_command_center.sql</code> dans
        l&apos;éditeur SQL Supabase : tout le reste fonctionne déjà.
      </p>
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">{children}</p>;
}

export function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-2xl bg-muted/70", className)} />;
}

export function TabSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Chargement">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <SkeletonBlock key={i} className="h-28" />
        ))}
      </div>
      <SkeletonBlock className="h-64" />
    </div>
  );
}
