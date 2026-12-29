"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Camera, CheckCircle2, ChevronDown, Database, Lock, Search, Star, Stethoscope, TrendingUp, X } from "lucide-react";
import type { TabProps } from "@/components/admin/AdminConsole";
import { SUPPORT_API, Stars, SupportMessage } from "@/components/admin/SupportMessage";
import { SupportTrends, averageRating, opinionsIn } from "@/components/admin/SupportTrends";
import { ErrorBanner, Panel, Segmented, SkeletonBlock, Spinner, buttonClass, fmtNumber, getAdmin, inputClass, invalidateAdminData, timeAgo, useAdminData, useNow } from "@/components/admin/ui";
import { CATEGORY_LOOK, ratingName } from "@/components/support/SupportFields";
import { STATUS_LOOK } from "@/components/support/SupportHistory";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { SUPPORT_CATEGORIES, SUPPORT_STATUSES, type SupportAdminData, type SupportAdminRow, type SupportCategory, type SupportChanged, type SupportStatus, type SupportType } from "@/lib/support";
import { categoryName, statusName } from "@/lib/translations/support";
import { cn } from "@/lib/utils";

/**
 * « Support & Avis »: what the students write, for the team. New messages
 * first; each one opens beside the list on a wide screen, over it elsewhere
 * (components/admin/SupportMessage.tsx). Every figure is counted by the
 * database (lib/support-server.ts).
 */

type TypeFilter = "all" | SupportType;
type StatusFilter = "all" | SupportStatus;
/** One category of problem, or one rating of an opinion. */
type Detail = "" | `category:${SupportCategory}` | `rating:${number}`;

const MIGRATION = "supabase/migrations/20261229_support_tickets.sql";

const plural = (n: number, one: string, many: string) => `${fmtNumber(n)} ${n > 1 ? many : one}`;
const later = (a: SupportAdminRow, b: SupportAdminRow) => (Date.parse(a.updatedAt) >= Date.parse(b.updatedAt) ? a : b);

function MigrationNotice() {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
      <Database className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p className="min-w-0 leading-relaxed [overflow-wrap:anywhere]">
        <strong className="font-semibold">Migration SQL à appliquer.</strong> Exécute <code className="rounded bg-amber-500/15 px-1">{MIGRATION}</code> dans l&apos;éditeur SQL de Supabase. D&apos;ici là, les étudiants voient «&nbsp;Le
        support ouvre dans un instant&nbsp;» et leur texte est gardé : rien d&apos;autre n&apos;est touché.
      </p>
    </div>
  );
}

/** The four states of the queue, each with its count: the filter and the figures in one. */
function StatusTiles({ value, counts, onChange }: { value: StatusFilter; counts: Record<StatusFilter, number> | null; onChange: (status: StatusFilter) => void }) {
  return (
    <div role="tablist" aria-label="Statut" className="grid grid-cols-4 gap-2 sm:gap-3">
      {(["new", "in_progress", "resolved", "all"] as const).map((status) => {
        const on = value === status;
        return (
          <button
            key={status}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(status)}
            className={cn(
              "min-w-0 rounded-2xl border bg-card px-2 py-2.5 text-left shadow-sm transition-colors min-[390px]:px-3 sm:px-4 sm:py-3.5",
              on ? "border-primary-500 ring-1 ring-primary-500" : "border-border/70 hover:border-primary-400/60"
            )}
          >
            <span className="flex items-center justify-between gap-1">
              <span className="truncate text-xl font-semibold tabular-nums leading-none sm:text-[1.7rem]">{counts ? fmtNumber(counts[status]) : "–"}</span>
              {status === "all" ? null : <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full max-[359px]:hidden sm:h-2.5 sm:w-2.5", STATUS_LOOK[status].bar)} />}
            </span>
            <span className={cn("mt-1.5 block truncate text-[0.65rem] font-medium min-[360px]:text-[0.72rem] min-[390px]:text-[0.8125rem] md:text-xs", on ? "text-foreground" : "text-muted-foreground")}>{status === "all" ? "Tous" : statusName(status, "fr")}</span>
          </button>
        );
      })}
    </div>
  );
}

function MessageRow({ row, now, open, listed, onOpen }: { row: SupportAdminRow; now: number; open: boolean; listed: StatusFilter; onOpen: () => void }) {
  const look = row.category ? CATEGORY_LOOK[row.category] : null;
  const Icon = look?.icon ?? Star;
  return (
    <li>
      <button
        type="button"
        data-ticket={row.id}
        aria-current={open || undefined}
        onClick={onOpen}
        className={cn(
          "relative flex w-full gap-3 px-4 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500",
          open ? "bg-primary-500/10 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary-500" : "hover:bg-accent/40"
        )}
      >
        <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", look?.tint ?? "bg-amber-500/10 text-amber-600 dark:text-amber-400")}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className={cn("min-w-0 truncate text-sm", row.status === "new" ? "font-semibold" : "font-medium text-foreground/80")}>{row.name}</span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{timeAgo(row.createdAt, now)}</span>
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">{row.category ? categoryName(row.category, "fr") : <Stars rating={row.rating ?? 0} />}</span>
          <span dir="auto" className="mt-1.5 line-clamp-2 text-[13px] leading-snug text-foreground/90 [overflow-wrap:anywhere]">
            {row.message}
          </span>
          <span className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground empty:hidden">
            {/* In a list of one status, only what differs from it is worth saying. */}
            {listed === row.status ? null : <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", STATUS_LOOK[row.status].pill)}>{statusName(row.status, "fr")}</span>}
            {row.screenshotUrl ? (
              <span className="flex items-center gap-1">
                <Camera className="h-3.5 w-3.5" aria-hidden /> Capture
              </span>
            ) : null}
            {row.reply ? (
              <span className="flex items-center gap-1">
                <Stethoscope className="h-3.5 w-3.5" aria-hidden /> Répondu
              </span>
            ) : null}
            {row.note ? (
              <span className="flex items-center gap-1">
                <Lock className="h-3 w-3" aria-hidden /> Note
              </span>
            ) : null}
          </span>
        </span>
      </button>
    </li>
  );
}

function Nothing({ children, action, onAction }: { children: ReactNode; action?: string; onAction?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <CheckCircle2 className="h-8 w-8 text-emerald-500" aria-hidden />
      <p className="max-w-xs text-sm text-muted-foreground">{children}</p>
      {action ? (
        <button type="button" onClick={onAction} className={buttonClass.ghost}>
          {action}
        </button>
      ) : null}
    </div>
  );
}

export default function SupportTab({ onOpenStudent }: TabProps) {
  const [type, setType] = useState<TypeFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("new");
  const [detail, setDetail] = useState<Detail>("");
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [trends, setTrends] = useState(false);
  const [older, setOlder] = useState<{ url: string; rows: SupportAdminRow[]; next: string | null } | null>(null);
  const [fetching, setFetching] = useState<"busy" | "failed" | null>(null);
  const [opened, setOpened] = useState<{ row: SupportAdminRow; index: number } | null>(null);
  const beside = useMediaQuery("(min-width: 1280px)");
  const now = useNow(30_000);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const id = window.setTimeout(() => setQuery(typed.trim()), 300);
    return () => window.clearTimeout(id);
  }, [typed]);

  const [kind, value] = detail.split(":");
  const search = new URLSearchParams();
  if (type !== "all") search.set("type", type);
  if (status !== "all") search.set("status", status);
  if (detail) search.set(kind, value);
  if (query) search.set("q", query);
  const url = `${SUPPORT_API}?${search}`;

  const { data, error, loading, reload } = useAdminData<SupportAdminData>(url, { maxAgeMs: 15_000, pollMs: 60_000 });
  const overview = data?.available ? data.overview : null;

  const rows = useMemo(() => {
    const first = data?.rows ?? [];
    const seen = new Set(first.map((row) => row.id));
    const all = older?.url === url ? [...first, ...older.rows.filter((row) => !seen.has(row.id))] : first;
    // At once, before the list has been read again: what was just changed, and only what the filters ask for.
    return all
      .map((row) => (row.id === opened?.row.id ? later(row, opened.row) : row))
      .filter((row) => (type === "all" || row.type === type) && (status === "all" || row.status === status) && (!detail || detail === `category:${row.category}` || detail === `rating:${row.rating}`));
  }, [data, older, url, opened, type, status, detail]);
  const next = older?.url === url ? older.next : (data?.next ?? null);

  const counts = useMemo(() => {
    if (!overview) return null;
    const { feedback, issue } = overview.counts;
    const of = (kindOf: TypeFilter, state: SupportStatus) => (kindOf === "issue" ? 0 : feedback[state]) + (kindOf === "feedback" ? 0 : issue[state]);
    const total = (kindOf: TypeFilter, state: StatusFilter) => SUPPORT_STATUSES.reduce((sum, one) => (state === "all" || state === one ? sum + of(kindOf, one) : sum), 0);
    return {
      byStatus: { all: total(type, "all"), new: total(type, "new"), in_progress: total(type, "in_progress"), resolved: total(type, "resolved") },
      byType: { all: total("all", status), feedback: total("feedback", status), issue: total("issue", status) },
    };
  }, [overview, type, status]);

  const narrowed = Boolean(detail || query);
  const total = narrowed || !counts ? null : counts.byStatus[status];
  const everything = overview ? SUPPORT_STATUSES.reduce((sum, one) => sum + overview.counts.feedback[one] + overview.counts.issue[one], 0) : 0;

  const position = opened ? rows.findIndex((row) => row.id === opened.row.id) : -1;
  const current = position >= 0 ? rows[position] : (opened?.row ?? null);
  // Once handled, a message leaves the list of the new ones: the next one has taken its place.
  const before = opened ? (position >= 0 ? position : opened.index) - 1 : -1;
  const after = opened ? (position >= 0 ? position + 1 : opened.index) : -1;

  const open = (index: number) => {
    const row = rows[index];
    if (!row) return;
    setOpened({ row, index });
    if (beside) list.current?.querySelector(`[data-ticket="${row.id}"]`)?.scrollIntoView({ block: "nearest" });
  };

  const close = () => {
    const id = opened?.row.id;
    setOpened(null);
    if (id) window.requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-ticket="${id}"]`)?.focus({ preventScroll: true }));
  };

  const onChanged = (ticket: SupportChanged) => {
    const patch = (row: SupportAdminRow): SupportAdminRow => (row.id === ticket.id ? { ...row, ...ticket } : row);
    setOpened((known) => (known ? { ...known, row: patch(known.row) } : known));
    setOlder((known) => (known ? { ...known, rows: known.rows.map(patch) } : known));
    // The list, its figures and the badge of the menu are read again.
    invalidateAdminData(SUPPORT_API);
  };

  const loadOlder = async () => {
    if (!next || fetching === "busy") return;
    setFetching("busy");
    try {
      const page = await getAdmin<SupportAdminData>(`${url}&cursor=${encodeURIComponent(next)}`);
      setOlder({ url, rows: [...rows, ...page.rows], next: page.next });
      setFetching(null);
    } catch {
      setFetching("failed");
    }
  };

  const pickType = (picked: TypeFilter) => {
    setType(picked);
    if ((picked === "feedback" && kind === "category") || (picked === "issue" && kind === "rating")) setDetail("");
  };
  const pickDetail = (picked: Detail) => {
    setDetail(picked);
    if (picked) setType(picked.startsWith("category") ? "issue" : "feedback");
  };
  const showAll = () => {
    setType("all");
    setStatus("all");
    setDetail("");
    setTyped("");
    setQuery("");
  };

  const onListKey = (event: KeyboardEvent) => {
    const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!move) return;
    const buttons = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-ticket]") ?? []);
    const index = buttons.indexOf(document.activeElement as HTMLElement) + move;
    if (!buttons[index]) return;
    event.preventDefault();
    buttons[index].focus();
    if (beside) open(index);
  };

  if (data && !data.available) return <MigrationNotice />;

  const average = overview ? averageRating(overview) : null;
  const trendsPanel = overview ? (
    <SupportTrends
      overview={overview}
      onPick={(pick) => {
        setStatus("all");
        pickDetail("rating" in pick ? `rating:${pick.rating}` : `category:${pick.category}`);
        setTrends(false);
      }}
    />
  ) : (
    <SkeletonBlock className="h-64" />
  );

  return (
    // The students' words, copied on purpose by the team (hooks/useSecurityGuard.ts).
    <div data-own-text>
      <div className="space-y-3 sm:space-y-4">
        <StatusTiles value={status} counts={counts?.byStatus ?? null} onChange={setStatus} />

        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <Segmented
            value={type}
            onChange={pickType}
            // On a small phone the tiles above already count: the three names keep their line.
            className="max-[389px]:[&_.tabular-nums]:hidden [&>button]:whitespace-nowrap"
            options={[
              { id: "all", label: "Tous", count: counts?.byType.all },
              { id: "feedback", label: "Avis & Suggestions", short: "Avis", count: counts?.byType.feedback },
              { id: "issue", label: "Problèmes", count: counts?.byType.issue },
            ]}
          />
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-2.5 lg:flex">
            <label className="relative block lg:w-64">
              <span className="sr-only">Rechercher un nom, un mot ou un numéro</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input type="search" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Nom, mot…" className={cn(inputClass, "pl-9 text-[1rem] [&::-webkit-search-cancel-button]:appearance-none")} />
            </label>
            <label className="relative block lg:w-52">
              <span className="sr-only">Catégorie ou note</span>
              <select value={detail} onChange={(event) => pickDetail(event.target.value as Detail)} className={cn(inputClass, "cursor-pointer appearance-none truncate pr-8 text-[1rem]", detail && "border-primary-500")}>
                <option value="">Tous les sujets</option>
                {type === "feedback" ? null : (
                  <optgroup label="Problèmes">
                    {SUPPORT_CATEGORIES.map((category) => (
                      <option key={category} value={`category:${category}`}>
                        {categoryName(category, "fr")}
                      </option>
                    ))}
                  </optgroup>
                )}
                {type === "issue" ? null : (
                  <optgroup label="Avis">
                    {[5, 4, 3, 2, 1].map((rating) => (
                      <option key={rating} value={`rating:${rating}`}>
                        {`${rating} ★ · ${ratingName(rating, "fr")}`}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            </label>
          </div>
        </div>

        {beside ? null : (
          <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
            <button type="button" aria-expanded={trends} onClick={() => setTrends(!trends)} className="flex min-h-[44px] w-full items-center gap-2 px-4 text-left text-sm">
              <TrendingUp className="h-4 w-4 text-muted-foreground" aria-hidden />
              <span className="font-semibold">Tendances</span>
              <span className="min-w-0 flex-1 truncate text-right text-[13px] text-muted-foreground">
                {average && overview ? (
                  <>
                    <span className="font-semibold text-foreground">{average}</span> / 5 · {plural(opinionsIn(overview), "avis", "avis")}
                  </>
                ) : null}
              </span>
              <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", trends && "rotate-180")} aria-hidden />
            </button>
            {trends ? <div className="border-t border-border/60 p-4">{trendsPanel}</div> : null}
          </section>
        )}

        {error ? <ErrorBanner message={error} onRetry={reload} /> : null}

        <div className={cn("grid items-start gap-4 xl:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]", error && !data && "hidden")}>
          <Panel
            padded={false}
            title={
              data ? (
                <span className="flex items-center gap-2">
                  {total === null ? `${fmtNumber(rows.length)}${next ? "+" : ""} ${rows.length > 1 ? "messages" : "message"}` : plural(total, "message", "messages")}
                  {loading ? <Spinner className="h-3.5 w-3.5 text-muted-foreground" /> : null}
                </span>
              ) : (
                "Messages"
              )
            }
            action={
              narrowed ? (
                <button
                  type="button"
                  onClick={() => {
                    setDetail("");
                    setTyped("");
                    setQuery("");
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-primary-700 hover:underline dark:text-primary-300"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                  Effacer la recherche
                </button>
              ) : null
            }
            className="overflow-hidden"
          >
            {!data || (rows.length === 0 && loading) ? (
              <div className="space-y-3 p-4" aria-busy="true" aria-label="Chargement">
                {[0, 1, 2].map((index) => (
                  <SkeletonBlock key={index} className="h-20" />
                ))}
              </div>
            ) : rows.length === 0 ? (
              everything === 0 ? (
                <Nothing>Aucun message pour l&apos;instant. Dès qu&apos;un étudiant écrit depuis «&nbsp;Support & Avis&nbsp;», il apparaît ici.</Nothing>
              ) : narrowed ? (
                <Nothing action="Tout afficher" onAction={showAll}>
                  Aucun message ne correspond à cette recherche.
                </Nothing>
              ) : (
                <Nothing action="Voir tous les messages" onAction={showAll}>
                  {status === "new" ? "Tout est traité : aucun nouveau message." : "Aucun message ici."}
                </Nothing>
              )
            ) : (
              <>
                <ul ref={list} onKeyDown={onListKey} className="divide-y divide-border">
                  {rows.map((row, index) => (
                    <MessageRow key={row.id} row={row} now={now} listed={status} open={row.id === opened?.row.id} onOpen={() => open(index)} />
                  ))}
                </ul>
                {next ? (
                  <div className="border-t border-border/60 p-3">
                    <button type="button" onClick={() => void loadOlder()} disabled={fetching === "busy"} className={cn(buttonClass.ghost, "w-full")}>
                      {fetching === "busy" ? <Spinner /> : null}
                      {fetching === "failed" ? "Échec du chargement : réessayer" : "Messages plus anciens"}
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </Panel>

          {beside ? (
            <div className="sticky top-[4.75rem] min-w-0">
              {current ? null : (
                <Panel title="Tendances" action={<span className="text-xs text-muted-foreground">Ouvre un message pour le traiter</span>}>
                  {trendsPanel}
                </Panel>
              )}
              {current ? message(current) : null}
            </div>
          ) : null}
        </div>
      </div>
      {!beside && current ? message(current) : null}
    </div>
  );

  function message(row: SupportAdminRow) {
    return (
      <SupportMessage
        key={row.id}
        row={row}
        beside={beside}
        now={now}
        onPrevious={rows[before] ? () => open(before) : undefined}
        onNext={rows[after] ? () => open(after) : undefined}
        onClose={close}
        onOpenStudent={onOpenStudent}
        onChanged={onChanged}
      />
    );
  }
}
