"use client";

import {
  forwardRef,
  memo,
  startTransition,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type RefObject,
  type KeyboardEvent,
  type TextareaHTMLAttributes,
} from "react";
import { COPILOT_MESSAGE_MAX_CHARS } from "@/lib/chat-constants";
import { prefersReducedMotion } from "@/lib/motion";

export interface CopilotComposerFieldHandle {
  /** What the field holds right now — the host's own copy lags behind while the student types. */
  value(): string;
  /** Replaces the text (an edit, a dictation, a prefill); `focus` takes the focus inside the current tap (a phone opens its keyboard) and puts the caret at the end. */
  setValue(text: string, options?: { focus?: boolean }): void;
  /** Empties the field at once (a message just sent). */
  clear(): void;
  focus(options?: FocusOptions): void;
  element(): HTMLTextAreaElement | null;
  /** Measures the text again at the field's current width (the host just moved it to another row). */
  fit(): void;
}

type NativeTextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "defaultValue" | "onChange" | "onSubmit" | "rows" | "enterKeyHint">;

export interface CopilotComposerFieldProps extends NativeTextareaProps {
  /** The host's text. The field follows it whenever the host changes it itself; a value the field reported is only its echo. */
  value: string;
  /** What is typed, once the typing pauses — at once when the field fills or empties (ECHO_MS) — and in a transition: the host's re-render never delays a keystroke. */
  onValueChange: (value: string) => void;
  /** Tallest the field grows (px) before it scrolls inside — or how to work it out each time it is measured (visibleComposerMaxHeight). */
  maxHeight: number | (() => number);
  /**
   * Sends the message from the keyboard: Enter on a computer (Shift+Enter is
   * a new line), Ctrl/⌘+Enter anywhere. On a phone or a tablet's on-screen
   * keyboard, Return writes a new line (product order 2026-12-16, as in
   * Gemini): a long, multi-line question is written comfortably, and the
   * Send button sends it.
   */
  onSubmit?: () => void;
  /**
   * The text no longer holds on one line (a new line, or a line that wraps
   * where it stands) — or holds on one again. The host gives it its own
   * full-width row (useComposerShape). Reported while the page is laid out,
   * so the new shape is the one painted.
   */
  onMultilineChange?: (multiline: boolean) => void;
  /** The field took a line more, or gave one back, in the same row (useComposerShape glides the bar there). Reported while the page is laid out too. */
  onLinesChange?: () => void;
}

/** One line of the composers' field is 44 px (10 px above and below a 24 px line): past the second number, it holds two. */
const ONE_LINE_PX = 44;
const ONE_LINE_MAX_PX = 56;

/** A touch screen without a mouse: its keyboard is (almost always) the on-screen one. */
const TOUCH_KEYBOARD_QUERY = "(hover: none) and (pointer: coarse)";

let touchKeyboardList: MediaQueryList | null = null;
/** Made once: it is read at each letter. */
function touchKeyboardQuery(): MediaQueryList | null {
  if (!touchKeyboardList && typeof window !== "undefined" && typeof window.matchMedia === "function") touchKeyboardList = window.matchMedia(TOUCH_KEYBOARD_QUERY);
  return touchKeyboardList;
}

function subscribeTouchKeyboard(onChange: () => void): () => void {
  const query = touchKeyboardQuery();
  if (!query) return () => undefined;
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }
  query.addListener(onChange);
  return () => query.removeListener(onChange);
}

const isTouchKeyboard = () => touchKeyboardQuery()?.matches ?? false;
const notTouchKeyboard = () => false;

/**
 * The composers' ceiling: about a third of what is on screen — with a phone's
 * keyboard open, of what is left above it — between 120 and 264 px (5 to 11
 * lines), then the text scrolls inside. Read each time the field is measured.
 */
export function visibleComposerMaxHeight(): number {
  if (typeof window === "undefined") return 200;
  // Enlarged with two fingers, less of the page is on screen: its own height is what counts.
  const seen = window.visualViewport;
  const visible = seen ? seen.height * seen.scale : window.innerHeight;
  return Math.min(264, Math.max(120, Math.round(visible * 0.34)));
}

/** Reported values not yet seen coming back from the host (bounded: a host that never echoes can't grow it). */
const MAX_PENDING = 64;

/**
 * The host hears what is typed this long after the last letter: it renders its
 * whole page for it (the module's, in the Workspace), and all it shows of the
 * text is whether there is any — told at once — and its length near the limit.
 */
const ECHO_MS = 180;
const COUNTED_FROM = COPILOT_MESSAGE_MAX_CHARS * 0.8;

/** Latin letters, digits, punctuation, new lines: added at the end, they never make a text shorter (Arabic letters join, emojis merge). */
const ONLY_LENGTHENS = /^[\u0000-\u024f\u2000-\u206f]*$/;

/**
 * The Copilots' text field (both the MedArt Copilot and the module
 * workspace's Co-pilot). Typing used to re-render the whole page on every
 * keystroke, and the field's height animated, so each new line re-measured
 * and re-styled the whole conversation for several frames — the lag a long
 * thread made worse. Here the text lives in this small component: a
 * keystroke renders only the field, the host hears about it once the typing
 * pauses, and the height is set once per change, for good (what glides there
 * is only what is painted: useComposerShape).
 */
export const CopilotComposerField = memo(
  forwardRef<CopilotComposerFieldHandle, CopilotComposerFieldProps>(function CopilotComposerField({ value, onValueChange, maxHeight, onSubmit, onMultilineChange, onLinesChange, onKeyDown, onBlur, ...rest }, ref) {
    const [draft, setDraft] = useState(value);
    // The on-screen keyboard's Return key: a new line there (↵), Send on a computer's.
    const touchKeyboard = useSyncExternalStore(subscribeTouchKeyboard, isTouchKeyboard, notTouchKeyboard);
    const fieldRef = useRef<HTMLTextAreaElement>(null);
    const pendingRef = useRef<string[]>([]);
    const caretToEndRef = useRef(false);
    const onValueChangeRef = useRef(onValueChange);
    onValueChangeRef.current = onValueChange;
    const onMultilineChangeRef = useRef(onMultilineChange);
    onMultilineChangeRef.current = onMultilineChange;
    const onLinesChangeRef = useRef(onLinesChange);
    onLinesChangeRef.current = onLinesChange;
    // The length at which the text ran onto a second line: the host's wider row may hold it on one line
    // again, so it keeps that row until the text is shorter than that (no back and forth at each letter).
    const wrapAtRef = useRef<number | null>(null);
    const multilineRef = useRef<boolean | null>(null);
    const heightRef = useRef(0);
    /** The text the height was last measured for, and what one line of this field measures (an empty one's height). */
    const measuredRef = useRef("");
    const oneLineRef = useRef(0);
    /** What the host knows of the text, and what it has yet to hear. */
    const toldRef = useRef(value);
    const untoldRef = useRef<{ text: string; timer: number } | null>(null);

    /** The host now has `text`: nothing older is told to it afterwards. */
    const settle = useCallback((text: string) => {
      if (untoldRef.current) window.clearTimeout(untoldRef.current.timer);
      untoldRef.current = null;
      toldRef.current = text;
    }, []);
    const report = useCallback(
      (next: string) => {
        settle(next);
        const pending = pendingRef.current;
        pending.push(next);
        if (pending.length > MAX_PENDING) pending.splice(0, pending.length - MAX_PENDING);
        startTransition(() => onValueChangeRef.current(next));
      },
      [settle]
    );
    const reportTyping = useCallback(
      (next: string) => {
        const told = toldRef.current;
        if (!next !== !told || !next.trim() !== !told.trim() || next.length > COUNTED_FROM) return report(next);
        if (untoldRef.current) window.clearTimeout(untoldRef.current.timer);
        untoldRef.current = { text: next, timer: window.setTimeout(() => report(next), ECHO_MS) };
      },
      [report]
    );
    const reportNow = useCallback(() => {
      if (untoldRef.current) report(untoldRef.current.text);
    }, [report]);
    // The field gives way to something else (the level meter, another layout): what it held is the host's.
    useLayoutEffect(() => reportNow, [reportNow]);

    // The host's own changes (sent → "", an edit, a dictation, a prefill) arrive through `value`; reports come back as echoes.
    useLayoutEffect(() => {
      const pending = pendingRef.current;
      const echo = pending.lastIndexOf(value);
      if (echo >= 0) {
        pending.splice(0, echo + 1);
        return;
      }
      pending.length = 0;
      settle(value);
      setDraft((current) => (current === value ? current : value));
    }, [value, settle]);

    // The height follows the text at once: measured without the placeholder (an empty field's scrollHeight
    // counts its wrapped placeholder — two lines on a phone), then set in one step. While the student types, the
    // field can only grow — on one line, or at the end of the text: it is read as it stands, the page laid out
    // once. Emptied (a message just sent), it is back to the one line already measured.
    const fitRef = useRef<(typed?: boolean) => void>(() => undefined);
    fitRef.current = (typed = false) => {
      const el = fieldRef.current;
      if (!el) return;
      const text = el.value;
      const length = text.length;
      const before = measuredRef.current;
      measuredRef.current = text;
      const emptied = typed && length === 0 && oneLineRef.current > 0;
      const grows = typed && length > 0 && (heightRef.current === oneLineRef.current || (before !== "" && text.startsWith(before) && ONLY_LENGTHENS.test(text.slice(before.length))));
      const asItStands = emptied || grows;
      if (!asItStands) el.style.height = "auto";
      const placeholder = length === 0 && !emptied ? el.placeholder : "";
      if (placeholder) el.placeholder = "";
      const natural = emptied ? oneLineRef.current : el.scrollHeight;
      if (placeholder) el.placeholder = placeholder;
      if (length === 0) oneLineRef.current = natural;
      const ceiling = emptied ? natural : typeof maxHeight === "function" ? maxHeight() : maxHeight;
      const height = Math.min(natural, ceiling);
      const resized = height !== heightRef.current;
      heightRef.current = height;
      if (resized || !asItStands) el.style.height = `${height}px`;
      const overflow = natural > ceiling ? "auto" : "hidden";
      if (el.style.overflowY !== overflow) el.style.overflowY = overflow;
      const broken = length > 0 && text.includes("\n");
      if (!length || broken || (wrapAtRef.current !== null && length < wrapAtRef.current)) wrapAtRef.current = null;
      if (length && !broken && wrapAtRef.current === null && natural > ONE_LINE_MAX_PX) wrapAtRef.current = length;
      const multiline = broken || wrapAtRef.current !== null;
      if (multiline !== multilineRef.current) {
        multilineRef.current = multiline;
        onMultilineChangeRef.current?.(multiline);
      } else if (resized) {
        onLinesChangeRef.current?.();
      }
    };
    useLayoutEffect(() => {
      const el = fieldRef.current;
      if (!el) return;
      fitRef.current(true);
      if (caretToEndRef.current) {
        caretToEndRef.current = false;
        el.setSelectionRange(el.value.length, el.value.length);
        el.scrollTop = el.scrollHeight;
      }
    }, [draft, maxHeight, rest.placeholder]);

    // A new width (the phone turned, the window resized, the side panel opened) re-wraps the text: the height follows.
    useLayoutEffect(() => {
      const el = fieldRef.current;
      if (!el || typeof ResizeObserver === "undefined") return;
      let width = el.clientWidth;
      const observer = new ResizeObserver(() => {
        if (el.clientWidth === width) return;
        width = el.clientWidth;
        oneLineRef.current = 0; // another width may come with other letters: the empty field is measured again
        fitRef.current();
      });
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        value: () => fieldRef.current?.value ?? "",
        setValue: (text, options) => {
          pendingRef.current.length = 0;
          setDraft(text);
          report(text);
          if (options?.focus) {
            caretToEndRef.current = true;
            fieldRef.current?.focus({ preventScroll: true });
          }
        },
        clear: () => {
          pendingRef.current.length = 0;
          settle("");
          setDraft("");
        },
        focus: (options) => fieldRef.current?.focus(options),
        element: () => fieldRef.current,
        fit: () => fitRef.current(),
      }),
      [report, settle]
    );

    function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
      const next = event.target.value;
      setDraft(next);
      reportTyping(next);
    }

    function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
      onKeyDown?.(event);
      if (event.defaultPrevented || !onSubmit || event.key !== "Enter") return;
      // A word still being composed (an input method, a phone's suggestion strip) is only being confirmed.
      if (event.shiftKey || event.altKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
      // On-screen keyboard: Return is a new line — unless Ctrl/⌘ is held (a tablet's hardware keyboard).
      if (isTouchKeyboard() && !event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      onSubmit();
    }

    return (
      <textarea
        ref={fieldRef}
        rows={1}
        value={draft}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={(event) => {
          reportNow();
          onBlur?.(event);
        }}
        enterKeyHint={touchKeyboard ? "enter" : "send"}
        {...rest}
      />
    );
  })
);

/** Where things stood when the bar was last painted: from its bottom edge, which never moves, and from its sides. */
interface ComposerPlace {
  bar: number;
  /** The top edge of the text, and of each row above it (`data-rides`: an armed mode, the joined files). */
  tops: Map<HTMLElement, number>;
  left: number;
  right: number;
}

/** While the bar glides to a new height: the height it is going to, for what is laid out around it (useCopilotInsets). */
const SETTLES_AT = "data-settles";

/** A dock's height once its bar has finished gliding: the page makes room once, not at every frame. */
export function settledDockHeight(dock: HTMLElement): number {
  const bar = dock.querySelector<HTMLElement>(`[${SETTLES_AT}]`);
  return dock.offsetHeight + (bar ? Number(bar.getAttribute(SETTLES_AT)) - bar.offsetHeight : 0);
}

let appleMobile: boolean | null = null;
/** iPhones and iPads draw the caret outside the page: a field that moves under it leaves it behind until the next letter. */
function drawsItsOwnCaret(): boolean {
  if (appleMobile === null) appleMobile = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("-webkit-touch-callout", "none");
  return appleMobile;
}

/**
 * The composer's shape (both Copilots): the sleek one-row pill — "+", the
 * text, the mic and voice/send side by side — while the text holds on one
 * line; the text gets its own full-width row above the tools once it needs
 * more (a new line, a line that wraps, attached files), and the bar grows and
 * shrinks with each line.
 *
 * Every one of these changes glides (a fifth of a second) from what was last
 * painted: the bar's bottom edge and its tools stay put, its top edge rises or
 * falls, and the words stay glued to it — carried from one row to the other
 * when the shape changes, never blinking. On an iPhone the words stand at
 * their place from the start and the edge uncovers them. `rows` names what
 * stands above the text besides the files (an armed mode): it glides in and out
 * too. `hubRef` goes on the bar, `expanded` on its data-expanded (.copilot-bar
 * in app/copilot-calm.css lays the row out), `onLinesChange` on the field.
 */
export function useComposerShape(multiline: boolean, hasAttachments: boolean, field: RefObject<CopilotComposerFieldHandle>, rows = "") {
  const expanded = multiline || hasAttachments;
  const hubRef = useRef<HTMLElement | null>(null);
  const paintedRef = useRef<ComposerPlace | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const glideRef = useRef<Animation[]>([]);
  const reshapingRef = useRef(false);

  const place = useCallback((): ComposerPlace | null => {
    const hub = hubRef.current;
    const text = field.current?.element();
    if (!hub || !text) return null;
    const bar = hub.offsetHeight;
    const tops = new Map<HTMLElement, number>();
    hub.querySelectorAll<HTMLElement>(":scope > [data-rides]").forEach((row) => tops.set(row, bar - row.offsetTop));
    let left = 0;
    let top = 0;
    for (let node: HTMLElement | null = text; node && node !== hub; node = node.offsetParent as HTMLElement | null) {
      left += node.offsetLeft;
      top += node.offsetTop;
    }
    tops.set(text, bar - top);
    return { bar, tops, left, right: hub.offsetWidth - left - text.offsetWidth };
  }, [field]);

  // The bar as painted, followed frame by frame (mid-glide too: a glide turned back starts where it is).
  const setHub = useCallback(
    (node: HTMLElement | null) => {
      observerRef.current?.disconnect();
      observerRef.current = null;
      hubRef.current = node;
      paintedRef.current = null;
      if (!node || typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(() => {
        paintedRef.current = place();
      });
      observer.observe(node);
      observerRef.current = observer;
    },
    [place]
  );

  const glide = useCallback(
    (reshaped: boolean) => {
      const hub = hubRef.current;
      const text = field.current?.element();
      const was = paintedRef.current;
      if (!hub || !text || !was || typeof hub.animate !== "function") return;
      // Caught in the middle of a glide: everything goes on from where it is.
      const moving = new Map<HTMLElement, { x: number; y: number }>();
      if (glideRef.current.length > 0 && typeof DOMMatrixReadOnly !== "undefined") {
        was.tops.forEach((_, part) => {
          const { m41, m42 } = new DOMMatrixReadOnly(getComputedStyle(part).transform);
          moving.set(part, { x: m41, y: m42 });
        });
      }
      for (const running of glideRef.current) running.cancel();
      glideRef.current = [];
      hub.removeAttribute(SETTLES_AT);
      const now = place();
      if (!now || (Math.abs(now.bar - was.bar) < 2 && Math.abs((now.tops.get(text) ?? 0) - (was.tops.get(text) ?? 0)) < 2)) return;

      const timing: KeyframeAnimationOptions = { duration: prefersReducedMotion() ? 140 : 210, easing: "cubic-bezier(0.25, 0.8, 0.3, 1)" };
      const bar = hub.animate([{ height: `${was.bar}px` }, { height: `${now.bar}px` }], timing);
      const settled = () => {
        if (glideRef.current[0] !== bar) return;
        glideRef.current = [];
        hub.removeAttribute(SETTLES_AT);
      };
      bar.onfinish = settled;
      bar.oncancel = settled;
      glideRef.current = [bar];
      hub.setAttribute(SETTLES_AT, String(now.bar));

      now.tops.forEach((top, part) => {
        const before = was.tops.get(part);
        const held = moving.get(part);
        const dy = before === undefined ? 0 : top - before + (held?.y ?? 0);
        if (part !== text) {
          // A row that was there rides with the words; one that just came appears.
          glideRef.current.push(part.animate(before === undefined ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateY(${dy}px)` }, { transform: "translateY(0px)" }], timing));
          return;
        }
        if (!text.value) {
          // Emptied (a message just sent): the hint simply comes back in its place.
          if (reshaped) glideRef.current.push(text.animate([{ opacity: 0 }, { opacity: 1 }], timing));
          return;
        }
        if (drawsItsOwnCaret()) {
          const row = text.closest<HTMLElement>(".copilot-bar");
          const covered = now.bar - was.bar;
          if (row && covered > 0) glideRef.current.push(row.animate([{ clipPath: `inset(${covered}px 0px 0px 0px)` }, { clipPath: "inset(0px 0px 0px 0px)" }], timing));
          return;
        }
        const dx = (getComputedStyle(text).direction === "rtl" ? now.right - was.right : was.left - now.left) + (held?.x ?? 0);
        // The lines the text gains stay hidden until there is room for them: never over the tools.
        const hidden = Math.max(0, dy - (reshaped ? ONE_LINE_PX : 0));
        glideRef.current.push(
          text.animate(
            [
              { transform: `translate(${dx}px, ${dy}px)`, clipPath: `inset(0px 0px ${hidden}px 0px)` },
              { transform: "translate(0px, 0px)", clipPath: "inset(0px 0px 0px 0px)" },
            ],
            timing
          )
        );
      });
    },
    [field, place]
  );

  const seenRef = useRef({ expanded, hasAttachments, rows });
  useLayoutEffect(() => {
    const seen = seenRef.current;
    if (seen.expanded === expanded && seen.hasAttachments === hasAttachments && seen.rows === rows) return;
    seenRef.current = { expanded, hasAttachments, rows };
    reshapingRef.current = true;
    field.current?.fit();
    reshapingRef.current = false;
    glide(seen.expanded !== expanded);
  }, [expanded, hasAttachments, rows, field, glide]);

  const onLinesChange = useCallback(() => {
    if (!reshapingRef.current) glide(false);
  }, [glide]);

  return { expanded, hubRef: setHub, onLinesChange };
}
