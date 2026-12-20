"use client";

/**
 * Gemini-style conversation history rail for MedArt Assistant — deliberately
 * a SEPARATE component from components/layout/Sidebar.tsx (the shared
 * dashboard nav), not an addition to it: that component renders on
 * Settings/Billing/the dashboard list too, none of which have any notion
 * of "conversations." Bolting chat-history state onto a component every
 * other page also renders would leak assistant-only concerns into pages
 * that have nothing to do with it.
 *
 * Collapsible independently from the main dashboard sidebar (see
 * providers/SidebarProvider.tsx for that one) — the two toggle separately
 * on purpose, matching how Gemini's own left rail collapses independently
 * of any OS/browser chrome around it.
 */

import { memo, useEffect, useMemo, useState, type MouseEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { MessageSquare, MessagesSquare, PanelLeftClose, PanelLeftOpen, Plus, Search, Trash2, X } from "@/components/assistant/CopilotIcons";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/Tooltip";
import type { StoredConversation } from "@/hooks/useAssistantConversations";

const GROUP_ORDER = ["Aujourd'hui", "Hier", "7 derniers jours", "Plus ancien"] as const;

function getDateGroup(timestamp: number): (typeof GROUP_ORDER)[number] {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDayMs = 24 * 60 * 60 * 1000;

  if (timestamp >= startOfToday) return "Aujourd'hui";
  if (timestamp >= startOfToday - oneDayMs) return "Hier";
  if (timestamp >= startOfToday - 7 * oneDayMs) return "7 derniers jours";
  return "Plus ancien";
}

/** Short, glanceable "il y a…" label so a long list stays scannable without opening each conversation. Deliberately coarse (minutes/hours/days) — this is a scan aid, not a precise clock. */
function formatRelativeTime(timestamp: number, now: number): string {
  const diffMin = Math.round((now - timestamp) / 60000);
  if (diffMin < 1) return "à l'instant";
  if (diffMin < 60) return `${diffMin} min`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `${diffH} h`;
  const diffD = Math.round(diffH / 24);
  return `${diffD} j`;
}

/** The clock the rows' « il y a… » labels read: re-read once a minute, so the labels stay true while the rail sits open (and the rows skip every other render of the page). */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Memoized: a keystroke in the composer or a streamed reply re-renders the page, never the history's rows. */
const ConversationRow = memo(function ConversationRow({
  conversation,
  isActive,
  now,
  onSelect,
  onDelete,
}: {
  conversation: StoredConversation;
  isActive: boolean;
  now: number;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  // One click deletes: the parent shows a toast with "Annuler" that brings
  // the conversation back (app/dashboard/(shell)/assistant/page.tsx), so
  // there is no arm-then-confirm second click any more.
  function handleDeleteClick(e: MouseEvent) {
    e.stopPropagation();
    onDelete(conversation.id);
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -12, transition: { duration: 0.15 } }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className={cn(
        "group relative flex items-center gap-2 rounded-lg px-2 py-2 text-sm transition-colors duration-200",
        isActive
          ? "bg-sky-50 text-sky-800 shadow-[inset_2px_0_0_0_theme(colors.sky.500)] dark:bg-sky-500/10 dark:text-sky-300"
          : "text-slate-700 hover:bg-accent hover:text-foreground dark:text-white/80"
      )}
    >
      <button
        type="button"
        onClick={() => onSelect(conversation.id)}
        aria-current={isActive ? "true" : undefined}
        className="flex flex-1 items-center gap-2 overflow-hidden text-left"
      >
        <MessageSquare className={cn("h-3.5 w-3.5 shrink-0", isActive ? "opacity-90" : "opacity-50")} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate" title={conversation.title}>
            {conversation.title}
          </span>
          <span className="text-[10.5px] leading-tight text-muted-foreground">{formatRelativeTime(conversation.updatedAt, now)}</span>
        </span>
      </button>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={handleDeleteClick}
            aria-label="Supprimer la conversation"
            className={cn(
              // Hover-reveal only where a real hover exists — on touch tablets `sm:opacity-0` hid it for good.
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 opacity-100 transition-[opacity,background-color,color] duration-150 [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within:opacity-100",
              // A quiet hairline glyph that only warms to rose under the pointer — no red block, no second click.
              "hover:bg-rose-500/[0.08] hover:text-rose-600 focus-visible:bg-rose-500/[0.08] focus-visible:text-rose-600 focus-visible:outline-none active:bg-rose-500/[0.14] dark:text-white/40 dark:hover:bg-rose-400/[0.12] dark:hover:text-rose-300 dark:focus-visible:bg-rose-400/[0.12] dark:focus-visible:text-rose-300"
            )}
          >
            <Trash2 className="h-[15px] w-[15px]" strokeWidth={1.75} />
          </button>
        </TooltipTrigger>
        <TooltipContent>Supprimer</TooltipContent>
      </Tooltip>
    </motion.div>
  );
});

/**
 * Memoized, with stable props from the Assistant page: the rail (a row and a
 * tooltip per conversation) used to re-render on every keystroke in the
 * composer and every frame of a streamed reply.
 */
export const ConversationSidebar = memo(function ConversationSidebar({
  isOpen,
  openOnDesktop = false,
  onToggle,
  conversations,
  activeId,
  onSelect,
  onNewConversation,
  onDelete,
}: {
  isOpen: boolean;
  /** Holds the desktop column open (lg+ only, CSS — phones keep the closed drawer) until the host has read the breakpoint after mount, so the server-rendered column already has its final width and the chat never slides right on load. */
  openOnDesktop?: boolean;
  onToggle: () => void;
  conversations: StoredConversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewConversation: () => void;
  onDelete: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const now = useMinuteClock();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, query]);

  const grouped = useMemo(() => {
    const groups = new Map<string, StoredConversation[]>();
    for (const conversation of filtered) {
      const group = getDateGroup(conversation.updatedAt);
      const bucket = groups.get(group);
      if (bucket) bucket.push(conversation);
      else groups.set(group, [conversation]);
    }
    return groups;
  }, [filtered]);

  const hasAnyConversations = conversations.length > 0;
  const hasNoResults = hasAnyConversations && filtered.length === 0;

  return (
    <>
      {/* Mobile-only backdrop: below lg the sidebar is a fixed overlay drawer, not an
          in-flow column, so a tap outside it needs an explicit dismiss surface. Hidden
          entirely at lg+ (lg:hidden) where the sidebar goes back to being a static
          column and never overlays the chat. */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="conversation-sidebar-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.32, ease: "easeOut" }}
            onClick={onToggle}
            aria-hidden="true"
            // A plain dim, no blur: a blurred backdrop over a long conversation recomputed every frame of the slide.
            className="fixed inset-0 z-40 bg-black/40 dark:bg-black/60 lg:hidden"
          />
        )}
      </AnimatePresence>

      <div
        data-tour="asst-history"
        className={cn(
          // The drawer glides on the app's sheet curve (app/globals.css MOTION SYSTEM). Opaque on phones —
          // no glass: a blur over the conversation behind it was recomputed on every frame of the slide.
          "fixed inset-y-0 left-0 z-50 flex h-full w-72 max-w-[85vw] shrink-0 flex-col overflow-hidden border-r border-l-0 border-y-0 border-black/[0.06] bg-white shadow-[24px_0_60px_-30px_rgba(15,23,42,0.45)] transition-transform [transition-duration:420ms] [transition-timing-function:cubic-bezier(0.32,0.72,0,1)] dark:border-white/[0.07] dark:bg-[#14171c] lg:static lg:z-auto lg:max-w-none lg:translate-x-0 lg:border-black/[0.06] lg:bg-transparent lg:shadow-none lg:transition-[width] lg:dark:border-white/[0.06] lg:dark:bg-transparent lg:dark:shadow-none",
          "max-lg:pb-[env(safe-area-inset-bottom)] max-lg:pl-[env(safe-area-inset-left)] max-lg:pt-[env(safe-area-inset-top)]",
          isOpen ? "translate-x-0" : "-translate-x-full",
          isOpen || openOnDesktop ? "lg:w-72" : "lg:w-0 lg:border-r-0"
        )}
      >
      {/* Fixed-width inner content so the outer container's width transition clips it smoothly instead of the content reflowing/wrapping mid-animation. */}
      <div className="flex h-full w-72 flex-col">
        <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-3">
          <button
            type="button"
            onClick={onNewConversation}
            className="flex min-h-11 flex-1 items-center gap-2 rounded-full border border-black/[0.06] bg-white/60 px-4 text-sm font-medium text-foreground transition-colors duration-200 hover:bg-white active:scale-[0.98] dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.08]"
          >
            <Plus strokeWidth={2} className="h-4 w-4 text-sky-600 dark:text-sky-300" />
            Nouvelle conversation
          </button>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onToggle}
                aria-label="Réduire l'historique"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <PanelLeftClose className="h-[18px] w-[18px]" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Réduire l&apos;historique</TooltipContent>
          </Tooltip>
        </div>

        {hasAnyConversations && (
          <div className="relative mt-3 shrink-0 px-3">
            <Search className="pointer-events-none absolute left-6 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher…"
              className="w-full rounded-full border border-black/[0.06] bg-white/50 py-2 pl-8 pr-7 text-base text-foreground outline-none transition-colors placeholder:text-slate-400 focus:border-sky-500/40 focus:ring-2 focus:ring-sky-500/20 dark:border-white/10 dark:bg-white/[0.04] dark:placeholder:text-white/40 sm:text-xs"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Effacer la recherche"
                className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        <div className="mt-3 flex-1 overflow-y-auto px-2 pb-3 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {/* Empty, no results and each date group settle in when they appear
              (motion-swap, app/globals.css) — a group's AnimatePresence mounts
              with it, so it doesn't animate its first rows itself. */}
          {!hasAnyConversations ? (
            <div className="motion-swap flex flex-col items-center gap-2.5 px-3 py-10 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-400">
                <MessagesSquare className="h-5 w-5" />
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Aucune conversation pour l&apos;instant.
                <br />
                Posez votre première question !
              </p>
            </div>
          ) : hasNoResults ? (
            <div className="motion-swap flex flex-col items-center gap-2.5 px-3 py-10 text-center">
              <Search className="h-5 w-5 text-slate-400 dark:text-white/40" />
              <p className="text-xs leading-relaxed text-muted-foreground">
                Aucun résultat pour «&nbsp;{query}&nbsp;»
              </p>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="text-xs font-medium text-sky-600 underline-offset-2 hover:underline dark:text-sky-400"
              >
                Réinitialiser la recherche
              </button>
            </div>
          ) : (
            GROUP_ORDER.map((group) => {
              const items = grouped.get(group);
              if (!items || items.length === 0) return null;
              return (
                <div key={group} className="motion-swap mb-3">
                  <p className="sticky top-0 z-10 bg-white px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground dark:bg-[#14171c] lg:bg-inherit lg:backdrop-blur-sm lg:dark:bg-inherit">
                    {group}
                  </p>
                  <AnimatePresence initial={false}>
                    {items.map((conversation) => (
                      <ConversationRow
                        key={conversation.id}
                        conversation={conversation}
                        isActive={conversation.id === activeId}
                        now={now}
                        onSelect={onSelect}
                        onDelete={onDelete}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              );
            })
          )}
        </div>
      </div>
      </div>
    </>
  );
});

/** Rendered instead of the panel itself when collapsed — a slim, always-visible reopen affordance so closing the history rail is never a dead end. */
export function ConversationSidebarCollapsedToggle({ onToggle }: { onToggle: () => void }) {
  return (
    <AnimatePresence>
      <Tooltip>
        <TooltipTrigger asChild>
          <motion.button
            type="button"
            onClick={onToggle}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            aria-label="Afficher l'historique des conversations"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <PanelLeftOpen className="h-[18px] w-[18px]" />
          </motion.button>
        </TooltipTrigger>
        <TooltipContent side="bottom">Afficher l&apos;historique</TooltipContent>
      </Tooltip>
    </AnimatePresence>
  );
}
