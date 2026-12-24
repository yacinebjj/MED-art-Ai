"use client";

/**
 * The Copilot's conversations — a SEPARATE component from
 * components/layout/Sidebar.tsx (the shared dashboard nav) on purpose: that
 * one renders on every page, none of which knows what a conversation is.
 *
 * Phones: a drawer over the page, one line per conversation, its actions
 * under a long press, closed by a tap beside it, a swipe or Escape. Closed,
 * it isn't painted at all (its shadow used to leave a grey band on the page's
 * edge). From lg: a column beside the thread.
 */

import { forwardRef, memo, useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { MoreHorizontal, Search, SquarePen, Trash2, X } from "@/components/assistant/CopilotIcons";
import { useStableCallback } from "@/hooks/useStableCallback";
import { foldText } from "@/lib/fold-text";
import { haptic } from "@/lib/haptics";
import { useLanguage } from "@/providers/LanguageProvider";
import type { StoredConversation } from "@/hooks/useAssistantConversations";

const GROUPS = ["today", "yesterday", "week", "older"] as const;
type Group = (typeof GROUPS)[number];

const COPY = {
  fr: {
    today: "Aujourd’hui",
    yesterday: "Hier",
    week: "7 derniers jours",
    older: "Plus ancien",
    title: "Conversations",
    search: "Rechercher",
    clear: "Effacer la recherche",
    fresh: "Nouvelle conversation",
    none: "Pose ta première question : elle restera ici.",
    noResult: (query: string) => `Rien pour «\u202f${query}\u202f».`,
    options: "Options de la conversation",
    remove: "Supprimer",
  },
  en: {
    today: "Today",
    yesterday: "Yesterday",
    week: "Last 7 days",
    older: "Older",
    title: "Conversations",
    search: "Search",
    clear: "Clear the search",
    fresh: "New conversation",
    none: "Ask your first question: it will stay here.",
    noResult: (query: string) => `Nothing for “${query}”.`,
    options: "Conversation options",
    remove: "Delete",
  },
};

const DAY = 24 * 60 * 60 * 1000;
function groupOf(timestamp: number): Group {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (timestamp >= today) return "today";
  if (timestamp >= today - DAY) return "yesterday";
  return timestamp >= today - 7 * DAY ? "week" : "older";
}

const HOLD_MS = 420;
const isColumn = () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;

/** Stands for a button already on the page as a menu's trigger: the menu opens beside it and gives it the focus back. */
const TriggerOf = forwardRef<HTMLElement, { button: RefObject<HTMLElement> }>(function TriggerOf({ button }, ref) {
  useImperativeHandle(ref, () => button.current as HTMLElement);
  return null;
});

/**
 * Memoized: a keystroke in the composer or a streamed reply re-renders the
 * page, never the history's rows. A row's menu is mounted the first time the
 * row is reached: each one listens to every key pressed on the page, and a
 * long history slowed the typing down.
 */
const Row = memo(function Row({ conversation, active, onSelect, onDelete }: { conversation: StoredConversation; active: boolean; onSelect: (id: string) => void; onDelete: (id: string) => void }) {
  const { language } = useLanguage();
  const copy = COPY[language];
  const [menu, setMenu] = useState(false);
  const [reached, setReached] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const openMenu = () => {
    setReached(true);
    setMenu(true);
  };
  const hold = useRef<{ timer: number; x: number; y: number; done: boolean } | null>(null);
  const drop = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
  };
  useEffect(() => drop, []);
  return (
    <>
      <div className="calm-list-item" onFocus={() => setReached(true)}>
        <button
          type="button"
          className="calm-row"
          aria-current={active ? "true" : undefined}
          data-held={menu ? "" : undefined}
          onPointerDown={(event) => {
            if (event.pointerType === "mouse") return;
            const { clientX: x, clientY: y } = event;
            hold.current = {
              x,
              y,
              done: false,
              timer: window.setTimeout(() => {
                if (hold.current) hold.current.done = true;
                haptic(12);
                openMenu();
              }, HOLD_MS),
            };
          }}
          onPointerMove={(event) => {
            if (hold.current && Math.hypot(event.clientX - hold.current.x, event.clientY - hold.current.y) > 9) drop();
          }}
          onPointerUp={drop}
          onPointerCancel={drop}
          onTouchEnd={(event) => {
            // The finger that opened the menu lets go: not a tap, which would close it at once.
            if (!hold.current?.done) return;
            event.preventDefault();
            hold.current = null;
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            openMenu();
          }}
          onClick={() => {
            const held = hold.current?.done;
            hold.current = null;
            if (!held) onSelect(conversation.id);
          }}
        >
          <span dir="auto">{conversation.title}</span>
        </button>
        {/* As the menu's own trigger would: the pointer opens it as it lands, the keyboard by Enter, Space or ↓. */}
        <button
          ref={more}
          type="button"
          aria-label={copy.options}
          aria-haspopup="menu"
          aria-expanded={menu}
          data-state={menu ? "open" : "closed"}
          className="calm-ib calm-row-more"
          tabIndex={-1}
          onPointerDown={(event) => {
            if (event.button !== 0 || event.ctrlKey) return;
            if (menu) return setMenu(false);
            event.preventDefault();
            openMenu();
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " " && event.key !== "ArrowDown") return;
            event.preventDefault();
            if (menu && event.key !== "ArrowDown") setMenu(false);
            else openMenu();
          }}
        >
          <MoreHorizontal />
        </button>
      </div>
      {reached && (
        <DropdownMenuPrimitive.Root open={menu} onOpenChange={setMenu} modal={false}>
          <DropdownMenuPrimitive.Trigger asChild>
            <TriggerOf button={more} />
          </DropdownMenuPrimitive.Trigger>
          <DropdownMenuPrimitive.Portal>
            <DropdownMenuPrimitive.Content align="end" sideOffset={2} collisionPadding={12} aria-labelledby={undefined} aria-label={copy.options} className="calm-pop z-[9999] w-56 rounded-[20px] p-1.5 animate-in fade-in duration-100">
              <DropdownMenuPrimitive.Item className="calm-pop-row" data-danger="" onSelect={() => onDelete(conversation.id)}>
                <Trash2 />
                {copy.remove}
              </DropdownMenuPrimitive.Item>
            </DropdownMenuPrimitive.Content>
          </DropdownMenuPrimitive.Portal>
        </DropdownMenuPrimitive.Root>
      )}
    </>
  );
});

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
  const { language } = useLanguage();
  const copy = COPY[language];
  const [query, setQuery] = useState("");
  const drawer = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; dx: number; at: number; on: boolean } | null>(null);

  const groups = useMemo(() => {
    const wanted = foldText(query.trim());
    const found = new Map<Group, StoredConversation[]>();
    for (const conversation of conversations) {
      if (wanted && !foldText(conversation.title).includes(wanted)) continue;
      const group = groupOf(conversation.updatedAt);
      const bucket = found.get(group);
      if (bucket) bucket.push(conversation);
      else found.set(group, [conversation]);
    }
    return found;
  }, [conversations, query]);

  useEffect(() => {
    if (!isOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !isColumn()) onToggle();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [isOpen, onToggle]);

  /** On a phone the drawer has done its job once something is chosen in it. */
  const leave = () => {
    if (!isColumn()) onToggle();
  };
  const pick = useStableCallback((id: string) => {
    onSelect(id);
    leave();
  });

  // The drawer follows the finger that pushes it back.
  function startDrag(event: ReactPointerEvent) {
    if (event.pointerType === "mouse" || isColumn()) return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, at: performance.now(), on: false };
  }
  function moveDrag(event: ReactPointerEvent) {
    const current = drag.current;
    const element = drawer.current;
    if (!current || !element || current.id !== event.pointerId) return;
    const dx = event.clientX - current.x;
    if (!current.on) {
      if (Math.abs(event.clientY - current.y) > 10) drag.current = null;
      else if (dx < -10) {
        current.on = true;
        element.setAttribute("data-drag", "");
      }
      return;
    }
    current.dx = Math.min(0, dx);
    element.style.transform = `translateX(${current.dx}px)`;
  }
  function endDrag() {
    const current = drag.current;
    const element = drawer.current;
    drag.current = null;
    if (!current?.on || !element) return;
    element.removeAttribute("data-drag");
    element.style.transform = "";
    const speed = current.dx / Math.max(1, performance.now() - current.at);
    if (current.dx < -90 || speed < -0.4) onToggle();
  }

  return (
    <>
      <div className="calm-dim" data-open={isOpen ? "" : undefined} aria-hidden="true" onClick={onToggle} />
      <div
        ref={drawer}
        data-tour="asst-history"
        role="navigation"
        aria-label={copy.title}
        className="calm-drawer"
        data-open={isOpen ? "" : undefined}
        data-desktop={openOnDesktop ? "" : undefined}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div className="calm-drawer-head">
          {conversations.length > 0 && (
            <div className="calm-search">
              <Search />
              <input type="text" enterKeyHint="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={copy.search} aria-label={copy.search} />
              {query && (
                <button type="button" className="calm-ib" onClick={() => setQuery("")} aria-label={copy.clear}>
                  <X />
                </button>
              )}
            </div>
          )}
          <button
            type="button"
            className="calm-row"
            style={{ marginTop: 10 }}
            onClick={() => {
              onNewConversation();
              leave();
            }}
          >
            <SquarePen />
            <span>{copy.fresh}</span>
          </button>
        </div>
        <div className="calm-list">
          {conversations.length === 0 && <p className="calm-list-empty">{copy.none}</p>}
          {conversations.length > 0 && groups.size === 0 && <p className="calm-list-empty">{copy.noResult(query.trim())}</p>}
          {GROUPS.map((group) => {
            const items = groups.get(group);
            if (!items) return null;
            return (
              <section key={group}>
                <h2>{copy[group]}</h2>
                {items.map((conversation) => (
                  <Row
                    key={conversation.id}
                    conversation={conversation}
                    active={conversation.id === activeId}
                    onSelect={pick}
                    onDelete={onDelete}
                  />
                ))}
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
});
