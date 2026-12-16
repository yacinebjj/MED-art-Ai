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
import { prefersReducedMotion } from "@/lib/motion";

export interface CopilotComposerFieldHandle {
  /** What the field holds right now — the host's own copy can lag a frame behind while the student types. */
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
  /** Each keystroke, reported in a transition: the host's re-render never delays the next keystroke. */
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
}

/** One line of the composers' field is 44 px (10 px above and below a 24 px line): past this, it holds two. */
const ONE_LINE_MAX_PX = 56;

/** A touch screen without a mouse: its keyboard is (almost always) the on-screen one. */
const TOUCH_KEYBOARD_QUERY = "(hover: none) and (pointer: coarse)";

function touchKeyboardQuery(): MediaQueryList | null {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(TOUCH_KEYBOARD_QUERY) : null;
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
  const visible = window.visualViewport?.height ?? window.innerHeight;
  return Math.min(264, Math.max(120, Math.round(visible * 0.34)));
}

/** Reported values not yet seen coming back from the host (bounded: a host that never echoes can't grow it). */
const MAX_PENDING = 64;

/**
 * The Copilots' text field (both the MedArt Copilot and the module
 * workspace's Co-pilot). Typing used to re-render the whole page on every
 * keystroke, and the field's height animated, so each new line re-measured
 * and re-styled the whole conversation for several frames — the lag a long
 * thread made worse. Here the text lives in this small component: a
 * keystroke renders only the field, the host hears about it as an
 * interruptible transition, and the height follows the text instantly (no
 * transition, one measurement per change).
 */
export const CopilotComposerField = memo(
  forwardRef<CopilotComposerFieldHandle, CopilotComposerFieldProps>(function CopilotComposerField({ value, onValueChange, maxHeight, onSubmit, onMultilineChange, onKeyDown, ...rest }, ref) {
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
    // The length at which the text ran onto a second line: the host's wider row may hold it on one line
    // again, so it keeps that row until the text is shorter than that (no back and forth at each letter).
    const wrapAtRef = useRef<number | null>(null);
    const multilineRef = useRef<boolean | null>(null);

    const report = useCallback((next: string) => {
      const pending = pendingRef.current;
      pending.push(next);
      if (pending.length > MAX_PENDING) pending.splice(0, pending.length - MAX_PENDING);
      startTransition(() => onValueChangeRef.current(next));
    }, []);

    // The host's own changes (sent → "", an edit, a dictation, a prefill) arrive through `value`; reports come back as echoes.
    useLayoutEffect(() => {
      const pending = pendingRef.current;
      const echo = pending.lastIndexOf(value);
      if (echo >= 0) {
        pending.splice(0, echo + 1);
        return;
      }
      pending.length = 0;
      setDraft((current) => (current === value ? current : value));
    }, [value]);

    // The height follows the text at once: measured without the placeholder (an empty field's scrollHeight
    // counts its wrapped placeholder — two lines on a phone), then set in one step.
    const fitRef = useRef<() => void>(() => undefined);
    fitRef.current = () => {
      const el = fieldRef.current;
      if (!el) return;
      el.style.height = "auto";
      const empty = el.value.length === 0;
      const placeholder = el.placeholder;
      if (empty && placeholder) el.placeholder = "";
      const natural = el.scrollHeight;
      if (empty && placeholder) el.placeholder = placeholder;
      const ceiling = typeof maxHeight === "function" ? maxHeight() : maxHeight;
      el.style.height = `${Math.min(natural, ceiling)}px`;
      el.style.overflowY = natural > ceiling ? "auto" : "hidden";
      const length = el.value.length;
      const broken = length > 0 && el.value.includes("\n");
      if (!length || broken || (wrapAtRef.current !== null && length < wrapAtRef.current)) wrapAtRef.current = null;
      if (length && !broken && wrapAtRef.current === null && natural > ONE_LINE_MAX_PX) wrapAtRef.current = length;
      const multiline = broken || wrapAtRef.current !== null;
      if (multiline !== multilineRef.current) {
        multilineRef.current = multiline;
        onMultilineChangeRef.current?.(multiline);
      }
    };
    useLayoutEffect(() => {
      const el = fieldRef.current;
      if (!el) return;
      fitRef.current();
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
          setDraft("");
        },
        focus: (options) => fieldRef.current?.focus(options),
        element: () => fieldRef.current,
        fit: () => fitRef.current(),
      }),
      [report]
    );

    function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
      const next = event.target.value;
      setDraft(next);
      report(next);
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
        enterKeyHint={touchKeyboard ? "enter" : "send"}
        {...rest}
      />
    );
  })
);

/**
 * The composer's shape (both Copilots): the sleek one-row pill — "+", the
 * text, the mic and voice/send side by side — while the text holds on one
 * line; the text gets its own full-width row above the tools once it needs
 * more (a new line, a line that wraps, attached files). The hub glides
 * between the two (about 0.2 s) instead of jumping: from the height last
 * painted to the new one, its content held at the bottom (the hub is
 * justify-end) so the tools stay put, while what sits above them fades in at
 * its new place. `hubRef` goes on the hub, `expanded` on its data-expanded
 * (.copilot-bar in app/globals.css lays the row out).
 */
export function useComposerShape(multiline: boolean, hasAttachments: boolean, field: RefObject<CopilotComposerFieldHandle>) {
  const expanded = multiline || hasAttachments;
  const hubRef = useRef<HTMLElement | null>(null);
  const paintedRef = useRef(0);
  const observerRef = useRef<ResizeObserver | null>(null);
  const glideRef = useRef<Animation[]>([]);
  // The hub's height as painted, followed frame by frame (mid-glide too: a glide turned back starts where it is).
  const setHub = useCallback((node: HTMLElement | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    hubRef.current = node;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      paintedRef.current = node.offsetHeight;
    });
    observer.observe(node);
    observerRef.current = observer;
  }, []);
  const seenRef = useRef(expanded);
  useLayoutEffect(() => {
    if (seenRef.current === expanded) return;
    seenRef.current = expanded;
    const hub = hubRef.current;
    if (!hub) return;
    for (const running of glideRef.current) running.cancel();
    glideRef.current = [];
    field.current?.fit();
    const from = paintedRef.current;
    const to = hub.offsetHeight;
    if (!from || Math.abs(to - from) < 2 || typeof hub.animate !== "function" || prefersReducedMotion()) return;
    const timing: KeyframeAnimationOptions = { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
    const fade: KeyframeAnimationOptions = { duration: 220, easing: "cubic-bezier(0.55, 0, 1, 0.45)" };
    glideRef.current = [hub.animate([{ height: `${from}px` }, { height: `${to}px` }], timing)];
    hub.querySelectorAll<HTMLElement>(":scope > :not(.copilot-bar), .copilot-bar-field").forEach((part) => {
      glideRef.current.push(part.animate([{ opacity: 0 }, { opacity: 1 }], fade));
    });
  }, [expanded, field]);
  return { expanded, hubRef: setHub };
}
