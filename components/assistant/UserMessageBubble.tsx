"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, Copy, Pencil } from "@/components/assistant/CopilotIcons";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import type { QuotedParts } from "@/lib/quoted-message";
import { tAssistant } from "@/lib/translations/assistant";
import { useLanguage } from "@/providers/LanguageProvider";
import { useToast } from "@/components/ui/Toast";

/** How long "Copié" shows in the menu before it closes on its own. */
const COPIED_HOLD_MS = 900;

/** A longer message shows its first lines only, folded (product order 2026-12-16, as in Gemini). */
const FOLDED_LINES = 5;

/** A passage quoted above a question: its beginning says which one, and what the student asked stays in full view under it. */
const FOLDED_PASSAGE_LINES = 3;

/** A text shorter than this per line it may show, on fewer lines, can't pass them even in the narrowest bubble: never measured. */
const FOLD_MIN_CHARS_PER_LINE = 24;

/** One part of the message, folded on its own to `lines` lines. */
interface Part {
  text: string;
  lines: number;
  said: boolean;
}

function partsOf(text: string, quoted: QuotedParts | null | undefined): Part[] {
  if (!quoted) return [{ text, lines: FOLDED_LINES, said: false }];
  if (!quoted.words) return [{ text: quoted.passage, lines: FOLDED_LINES, said: true }];
  return [
    { text: quoted.passage, lines: FOLDED_PASSAGE_LINES, said: true },
    { text: quoted.words, lines: FOLDED_LINES, said: false },
  ];
}

function mightPass({ text, lines }: Part): boolean {
  return text.length > FOLD_MIN_CHARS_PER_LINE * lines || text.split("\n", lines + 1).length > lines;
}

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The element that scrolls the thread around this bubble (null: the page itself). */
function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}

/** One action of the floating pill: icon and label, a soft disc under the finger or the arrow keys. */
const MENU_ITEM =
  "flex h-10 cursor-pointer select-none items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-[14px] font-semibold tracking-[-0.005em] text-slate-800 outline-none transition-[background-color,transform] duration-150 active:scale-[0.96] data-[highlighted]:bg-black/[0.06] dark:text-white/95 dark:data-[highlighted]:bg-white/[0.1]";

/**
 * The student's own message in a Copilot thread (both Copilots). A tap or a
 * click on it — or Enter/Space — opens a small floating menu beside it
 * (product order 2026-11-10, Gemini-style): « Copier le texte », confirmed
 * inline (« Copié »), and « Modifier », which puts the text back in the
 * composer to be edited. Selecting part of the message stays possible: a
 * click that ends a selection doesn't open the menu.
 *
 * The menu is Radix's (focus, arrow keys, Escape, collisions), anchored to an
 * inert layer over the bubble rather than to the bubble itself: Radix's own
 * trigger opens on pointerdown, which would start a menu on every scroll
 * gesture beginning on a message and block text selection with the mouse.
 * Not modal: a tap elsewhere both closes it and does what it does, and the
 * composer can take the focus (and the phone's keyboard) right away for an
 * edit.
 *
 * A message longer than five lines is folded to them (Gemini-style), its last
 * line fading out, with a small ⌄ at the bottom of the bubble: a tap unfolds
 * the whole text smoothly (the thread then glides to its first line if that
 * went out of view), ⌃ folds it back. A passage quoted from the course gives
 * way sooner, so the question typed about it is never what gets folded away.
 * Only messages that could be that long are measured, again only when the
 * bubble's width changes.
 */
export function UserMessageBubble({
  text,
  quoted,
  dir,
  onEdit,
}: {
  /** The whole message: what it copies and edits. */
  text: string;
  /** A message about a passage of the course: the passage stands apart from what was asked about it. */
  quoted?: QuotedParts | null;
  dir?: string;
  onEdit?: (text: string) => void;
}) {
  const { language } = useLanguage();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  // The menu is mounted the first time the bubble is reached: each one listens to every key pressed on the page.
  const [reached, setReached] = useState(false);
  const [copied, setCopied] = useState(false);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const textId = useId();
  const parts = partsOf(text, quoted);
  // Folding: which parts pass their lines at the bubble's width (one bit each), and whether the student unfolded the message.
  const mightFold = parts.some(mightPass);
  const [tooLong, setTooLong] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const foldable = tooLong !== 0;
  /** The text's height just before a fold or an unfold: the change then plays from there. */
  const foldFromRef = useRef<number | null>(null);
  /** Opened from the keyboard: the focus comes back to the bubble when the menu closes. */
  const fromKeyboardRef = useRef(false);
  /** The menu was open when this tap began: the tap closes it, and doesn't reopen it. */
  const wasOpenRef = useRef(false);
  const holdRef = useRef(0);

  useEffect(() => () => window.clearTimeout(holdRef.current), []);

  // Does a part pass its lines? scrollHeight is its whole text's height, folded or not.
  useIsomorphicLayoutEffect(() => {
    const element = textRef.current;
    if (!element || !mightFold) {
      setTooLong(0);
      return;
    }
    const measure = () => {
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || 26;
      setTooLong(
        Array.from(element.children).reduce(
          (long, part, index) => (part.scrollHeight > lineHeight * Number((part as HTMLElement).dataset.lines) + 2 ? long | (1 << index) : long),
          0
        )
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      measure();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, mightFold]);

  // A fold or an unfold glides from the height it had to the one it has now (Web Animations: nothing stays on the element).
  useIsomorphicLayoutEffect(() => {
    const element = textRef.current;
    const from = foldFromRef.current;
    foldFromRef.current = null;
    if (!element || from === null || typeof element.animate !== "function" || prefersReducedMotion()) return;
    const to = element.getBoundingClientRect().height;
    if (Math.abs(to - from) < 1) return;
    const animation = element.animate([{ height: `${from}px`, overflow: "hidden" }, { height: `${to}px`, overflow: "hidden" }], {
      duration: Math.min(420, 220 + Math.abs(to - from) * 0.25),
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    });
    if (!expanded) return;
    // Unfolded while the thread followed the latest message: its first line may have gone up out of view — the thread glides back to it.
    animation.onfinish = () => {
      const bubble = bubbleRef.current;
      if (!bubble) return;
      const scroller = scrollParent(bubble);
      const top = scroller ? scroller.getBoundingClientRect().top : 0;
      const headerClearance = scroller ? Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0 : 0;
      if (bubble.getBoundingClientRect().top < top + headerClearance) bubble.scrollIntoView({ block: "start", behavior: "smooth" });
    };
  }, [expanded]);

  function toggleFold() {
    foldFromRef.current = textRef.current?.getBoundingClientRect().height ?? null;
    haptic();
    setExpanded((value) => !value);
  }

  function setMenuOpen(next: boolean) {
    window.clearTimeout(holdRef.current);
    if (next) {
      setCopied(false);
      setReached(true);
    }
    setOpen(next);
  }

  function handleClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (wasOpenRef.current || open) {
      wasOpenRef.current = false;
      setMenuOpen(false);
      return;
    }
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.anchorNode && event.currentTarget.contains(selection.anchorNode)) return;
    fromKeyboardRef.current = event.detail === 0;
    haptic();
    setMenuOpen(true);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    fromKeyboardRef.current = true;
    setMenuOpen(true);
  }

  async function handleCopy(event: Event) {
    // Stays open long enough to say it worked.
    event.preventDefault();
    if (copied) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      haptic();
      holdRef.current = window.setTimeout(() => setOpen(false), COPIED_HOLD_MS);
    } catch {
      setMenuOpen(false);
      toast({ variant: "error", title: tAssistant("copyFailed", language), description: tAssistant("copyFailedHint", language) });
    }
  }

  function handleEdit() {
    // The composer takes the focus now, inside this tap, so a phone opens its keyboard.
    fromKeyboardRef.current = false;
    onEdit?.(text);
  }

  return (
    <div className="relative max-w-full" onFocus={() => setReached(true)}>
      {reached && (
        <DropdownMenuPrimitive.Root open={open} onOpenChange={setMenuOpen} modal={false}>
          <DropdownMenuPrimitive.Trigger asChild>
            <span aria-hidden="true" tabIndex={-1} className="pointer-events-none absolute inset-0" />
          </DropdownMenuPrimitive.Trigger>
          <DropdownMenuPrimitive.Portal>
            <DropdownMenuPrimitive.Content
              side="top"
              align="end"
              sideOffset={8}
              // Clear of the floating header above and the composer below.
              collisionPadding={{ top: 76, bottom: 104, left: 12, right: 12 }}
              hideWhenDetached
              loop
              // Named by its own label: Radix's default aria-labelledby points at the inert anchor, which has no text.
              aria-labelledby={undefined}
              aria-label={tAssistant("messageOptions", language)}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (fromKeyboardRef.current) bubbleRef.current?.focus({ preventScroll: true });
              }}
              // A floating glass pill (Gemini-style): its actions side by side, one hairline between them.
              className="message-menu z-[9999] flex items-center gap-0.5 rounded-full bg-white/95 p-1 text-slate-800 shadow-[0_18px_44px_-14px_rgba(15,23,42,0.38),0_2px_6px_-2px_rgba(15,23,42,0.12)] ring-1 ring-black/[0.07] dark:bg-[#22262d]/95 dark:text-white dark:shadow-[0_22px_50px_-14px_rgba(0,0,0,0.85)] dark:ring-white/[0.1]"
            >
              <DropdownMenuPrimitive.Item onSelect={handleCopy} className={MENU_ITEM}>
                {copied ? (
                  <Check aria-hidden="true" className="h-[17px] w-[17px] shrink-0 text-emerald-500 dark:text-emerald-400" strokeWidth={2.6} />
                ) : (
                  <Copy aria-hidden="true" className="h-[17px] w-[17px] shrink-0 opacity-75" strokeWidth={2.2} />
                )}
                <span aria-live="polite">{copied ? tAssistant("messageCopied", language) : tAssistant("copyMessage", language)}</span>
              </DropdownMenuPrimitive.Item>
              {onEdit && (
                <>
                  <span aria-hidden="true" className="h-5 w-px shrink-0 bg-black/[0.09] dark:bg-white/[0.12]" />
                  <DropdownMenuPrimitive.Item onSelect={handleEdit} className={MENU_ITEM}>
                    <Pencil aria-hidden="true" className="h-[17px] w-[17px] shrink-0 opacity-75" strokeWidth={2.2} />
                    <span>{tAssistant("editMessage", language)}</span>
                  </DropdownMenuPrimitive.Item>
                </>
              )}
            </DropdownMenuPrimitive.Content>
          </DropdownMenuPrimitive.Portal>
        </DropdownMenuPrimitive.Root>
      )}
      <div
        ref={bubbleRef}
        role="button"
        tabIndex={0}
        aria-haspopup="menu"
        aria-expanded={open}
        dir={dir}
        onPointerDown={() => {
          wasOpenRef.current = open;
        }}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        // A press (or a right click) opens the same menu — never the native selection handles.
        onContextMenu={(event) => {
          event.preventDefault();
          setMenuOpen(true);
        }}
        className="calm-bubble copilot-type"
        data-foldable={foldable ? "" : undefined}
      >
        <span ref={textRef} id={textId} className="block">
          {parts.map((part, index) => (
            <span
              key={index}
              data-lines={part.lines}
              className={cn("block", part.said && "calm-said", index > 0 && "mt-2", !expanded && tooLong & (1 << index) && "calm-bubble-folded")}
            >
              {part.text}
            </span>
          ))}
        </span>
      </div>
      {foldable && (
        // Beside the bubble, not inside it (its tap opens the menu): drawn over its bottom edge.
        <button
          type="button"
          onClick={toggleFold}
          aria-expanded={expanded}
          aria-controls={textId}
          aria-label={expanded ? tAssistant("foldMessage", language) : tAssistant("showFullMessage", language)}
          title={expanded ? tAssistant("foldMessage", language) : tAssistant("showFullMessage", language)}
          className="touch-target absolute inset-x-0 bottom-1.5 mx-auto flex h-7 w-11 items-center justify-center rounded-full text-slate-500 outline-none transition-[background-color,color,transform] duration-150 hover:bg-sky-900/[0.06] hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-sky-500/50 active:scale-90 dark:text-white/55 dark:hover:bg-white/[0.08] dark:hover:text-white/80"
        >
          <ChevronDown
            aria-hidden="true"
            strokeWidth={2.4}
            className={cn("h-[18px] w-[18px] transition-transform duration-300 ease-out", expanded && "rotate-180")}
          />
        </button>
      )}
    </div>
  );
}
