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
  type KeyboardEvent,
  type TextareaHTMLAttributes,
} from "react";

export interface CopilotComposerFieldHandle {
  /** What the field holds right now — the host's own copy can lag a frame behind while the student types. */
  value(): string;
  /** Replaces the text (an edit, a dictation, a prefill); `focus` takes the focus inside the current tap (a phone opens its keyboard) and puts the caret at the end. */
  setValue(text: string, options?: { focus?: boolean }): void;
  /** Empties the field at once (a message just sent). */
  clear(): void;
  focus(options?: FocusOptions): void;
  element(): HTMLTextAreaElement | null;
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
}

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
  forwardRef<CopilotComposerFieldHandle, CopilotComposerFieldProps>(function CopilotComposerField({ value, onValueChange, maxHeight, onSubmit, onKeyDown, ...rest }, ref) {
    const [draft, setDraft] = useState(value);
    // The on-screen keyboard's Return key: a new line there (↵), Send on a computer's.
    const touchKeyboard = useSyncExternalStore(subscribeTouchKeyboard, isTouchKeyboard, notTouchKeyboard);
    const fieldRef = useRef<HTMLTextAreaElement>(null);
    const pendingRef = useRef<string[]>([]);
    const caretToEndRef = useRef(false);
    const onValueChangeRef = useRef(onValueChange);
    onValueChangeRef.current = onValueChange;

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
