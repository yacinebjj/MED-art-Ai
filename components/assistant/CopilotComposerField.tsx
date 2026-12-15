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
  type ChangeEvent,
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

type NativeTextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "defaultValue" | "onChange" | "rows">;

export interface CopilotComposerFieldProps extends NativeTextareaProps {
  /** The host's text. The field follows it whenever the host changes it itself; a value the field reported is only its echo. */
  value: string;
  /** Each keystroke, reported in a transition: the host's re-render never delays the next keystroke. */
  onValueChange: (value: string) => void;
  /** Tallest the field grows (px) before it scrolls inside. */
  maxHeight: number;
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
  forwardRef<CopilotComposerFieldHandle, CopilotComposerFieldProps>(function CopilotComposerField({ value, onValueChange, maxHeight, ...rest }, ref) {
    const [draft, setDraft] = useState(value);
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
    useLayoutEffect(() => {
      const el = fieldRef.current;
      if (!el) return;
      el.style.height = "auto";
      const empty = el.value.length === 0;
      const placeholder = el.placeholder;
      if (empty && placeholder) el.placeholder = "";
      const natural = el.scrollHeight;
      if (empty && placeholder) el.placeholder = placeholder;
      el.style.height = `${Math.min(natural, maxHeight)}px`;
      el.style.overflowY = natural > maxHeight ? "auto" : "hidden";
      if (caretToEndRef.current) {
        caretToEndRef.current = false;
        el.setSelectionRange(el.value.length, el.value.length);
        el.scrollTop = el.scrollHeight;
      }
    }, [draft, maxHeight, rest.placeholder]);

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

    return <textarea ref={fieldRef} rows={1} value={draft} onChange={handleChange} {...rest} />;
  })
);
