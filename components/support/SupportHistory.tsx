"use client";

import { useState } from "react";
import { Inbox, RotateCcw, Star, Stethoscope } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { SUPPORT_STATUSES, ticketReference, type SupportHistoryResponse, type SupportStatus, type SupportTicketView } from "@/lib/support";
import { categoryName, statusName, tSupport } from "@/lib/translations/support";
import { cn } from "@/lib/utils";
import type { Language } from "@/providers/LanguageProvider";
import { CATEGORY_LOOK } from "./SupportFields";
import styles from "./support.module.css";

/** « Mes messages »: what the student sent, where it stands, what the team answered. */

export const STATUS_LOOK: Record<SupportStatus, { pill: string; bar: string }> = {
  new: { pill: "bg-sky-500/10 text-sky-700 dark:text-sky-300", bar: "bg-sky-500" },
  in_progress: { pill: "bg-amber-500/10 text-amber-700 dark:text-amber-300", bar: "bg-amber-500" },
  resolved: { pill: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300", bar: "bg-emerald-500" },
};

export async function fetchHistory(): Promise<SupportHistoryResponse> {
  const response = await fetch("/api/support", { cache: "no-store" });
  const body = (await response.json()) as SupportHistoryResponse;
  if (!response.ok || !body.success) throw new Error(String(response.status));
  return body;
}

// ─── what was already read, on this device ───────────────────────────────────

const seenKey = (userId: string) => `medart:support-seen:${userId}`;

/** The most recent thing the team did that was shown to the student, in the server's own time. */
export function readSeen(userId: string): number {
  try {
    return Date.parse(localStorage.getItem(seenKey(userId)) ?? "") || 0;
  } catch {
    return 0;
  }
}

const lastWord = ({ repliedAt, resolvedAt }: SupportTicketView): number => Math.max(Date.parse(repliedAt ?? "") || 0, Date.parse(resolvedAt ?? "") || 0);

export function markSeen(userId: string, tickets: SupportTicketView[]): void {
  const last = Math.max(0, ...tickets.map(lastWord));
  if (last <= readSeen(userId)) return;
  try {
    localStorage.setItem(seenKey(userId), new Date(last).toISOString());
  } catch {
    // Storage unavailable: it will be shown as new once more.
  }
}

export const newsIn = (tickets: SupportTicketView[], seen: number): Set<string> => new Set(tickets.filter((ticket) => lastWord(ticket) > seen).map((ticket) => ticket.id));

// ─── view ────────────────────────────────────────────────────────────────────

const DAY = 86_400;

function when(iso: string, language: Language): string {
  const seconds = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (seconds < 60) return tSupport("justNow", language);
  if (seconds > 6 * DAY) return new Date(iso).toLocaleDateString(language === "fr" ? "fr-FR" : "en-GB", { day: "numeric", month: "long" });
  const [unit, size] = seconds >= DAY ? (["day", DAY] as const) : seconds >= 3600 ? (["hour", 3600] as const) : (["minute", 60] as const);
  return new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(-Math.floor(seconds / size), unit);
}

/** Three steps, lit up to the current one. The pill next to it says the word. */
function Steps({ status }: { status: SupportStatus }) {
  const reached = SUPPORT_STATUSES.indexOf(status);
  return (
    <span aria-hidden className="mt-3 flex gap-1">
      {SUPPORT_STATUSES.map((step, index) => (
        <span key={step} className={cn("h-1 flex-1 rounded-full", index <= reached ? STATUS_LOOK[status].bar : "bg-muted")} />
      ))}
    </span>
  );
}

function Ticket({ ticket, fresh, index, language }: { ticket: SupportTicketView; fresh: boolean; index: number; language: Language }) {
  const long = ticket.message.length > 240 || ticket.message.split("\n").length > 4;
  const [open, setOpen] = useState(false);
  const look = ticket.category ? CATEGORY_LOOK[ticket.category] : { icon: Star, tint: "bg-amber-500/10 text-amber-600 dark:text-amber-400" };
  const Icon = look.icon;

  return (
    <li className={cn(styles.ticket, fresh && styles.ticketFresh)} style={{ animationDelay: `${Math.min(index, 6) * 40}ms` }}>
      <div className="flex items-start gap-3">
        <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", look.tint)}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-foreground">
            {ticket.category ? categoryName(ticket.category, language) : tSupport("kindFeedback", language)}
            {ticket.rating !== null && (
              <span role="img" aria-label={tSupport("ratingOf", language).replace("{n}", String(ticket.rating))} className="flex gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star key={star} aria-hidden className={cn("h-3 w-3", star <= ticket.rating! ? "fill-amber-400 text-amber-400" : "fill-current text-muted-foreground/40")} />
                ))}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {when(ticket.createdAt, language)} · <span className="tabular-nums">{ticketReference(ticket.id)}</span>
          </p>
        </div>
        <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold", STATUS_LOOK[ticket.status].pill)}>{statusName(ticket.status, language)}</span>
      </div>

      <Steps status={ticket.status} />

      <p dir="auto" className={cn("mt-3 whitespace-pre-wrap text-sm leading-relaxed text-foreground/80 [overflow-wrap:anywhere]", long && !open && "line-clamp-4")}>
        {ticket.message}
      </p>
      {long && (
        <button type="button" onClick={() => setOpen(!open)} className="touch-target relative mt-1 text-xs font-semibold text-primary-600 hover:underline dark:text-primary-400">
          {tSupport(open ? "less" : "more", language)}
        </button>
      )}

      {ticket.reply && (
        <div className="mt-3 rounded-2xl rounded-tl-md bg-primary-500/10 px-3.5 py-3">
          <p className="flex flex-wrap items-center gap-x-1.5 text-xs font-semibold text-primary-700 dark:text-primary-300">
            <Stethoscope className="h-3.5 w-3.5" aria-hidden />
            {tSupport("replyTitle", language)}
            {ticket.repliedAt && <span className="font-normal opacity-80">· {when(ticket.repliedAt, language)}</span>}
            {fresh && (
              <span className="ml-0.5 h-2 w-2 rounded-full bg-rose-500">
                <span className="sr-only">{tSupport("mineNew", language)}</span>
              </span>
            )}
          </p>
          <p dir="auto" className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]">
            {ticket.reply}
          </p>
        </div>
      )}
    </li>
  );
}

interface SupportHistoryProps {
  /** null while they load. */
  tickets: SupportTicketView[] | null;
  fresh: Set<string>;
  failed: boolean;
  onRetry: () => void;
  onWrite: () => void;
  language: Language;
}

export function SupportHistory({ tickets, fresh, failed, onRetry, onWrite, language }: SupportHistoryProps) {
  if (tickets === null && failed) {
    return (
      <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-12 text-center">
        <p className="text-sm text-muted-foreground">{tSupport("mineFailed", language)}</p>
        <Button type="button" variant="outline" onClick={onRetry}>
          <RotateCcw className="h-4 w-4" aria-hidden />
          {tSupport("retry", language)}
        </Button>
      </div>
    );
  }

  if (tickets === null) {
    return (
      <div aria-busy="true" className="space-y-3 px-4 py-4 sm:px-6">
        {[0, 1, 2].map((index) => (
          <div key={index} className="h-32 animate-pulse rounded-2xl bg-muted/60" />
        ))}
      </div>
    );
  }

  if (tickets.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
          <Inbox className="h-6 w-6" aria-hidden />
        </span>
        <p className="mt-4 text-base font-semibold text-foreground">{tSupport("mineEmpty", language)}</p>
        <p className="mt-1 max-w-xs text-sm text-muted-foreground">{tSupport("mineEmptyBody", language)}</p>
        <Button type="button" className="mt-5" onClick={onWrite}>
          {tSupport("write", language)}
        </Button>
      </div>
    );
  }

  return (
    <ul className="space-y-3 px-4 py-4 sm:px-6">
      {tickets.map((ticket, index) => (
        <Ticket key={ticket.id} ticket={ticket} fresh={fresh.has(ticket.id)} index={index} language={language} />
      ))}
    </ul>
  );
}
