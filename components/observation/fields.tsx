"use client";

import { memo } from "react";
import { Check, Plus } from "./icons";
import { FieldGuide } from "./guides";
import { MAX_AREA_CHARS, MAX_CHIPS, MAX_TEXT_CHARS, isFilled, type ObsField, type ObsValue } from "@/lib/observation/template";
import { cn } from "@/lib/utils";
import { useObsStore, useObsValue } from "./store";

/**
 * Observation médicale — one form control per field kind. Each field
 * listens to its own value only: a keystroke re-renders one input.
 * Inputs are 16 px (iOS Safari zooms into anything smaller) and every
 * target is at least 40 px tall, for a thumb at the bedside.
 */

const CONTROL =
  "w-full rounded-xl border border-black/10 bg-white/80 text-base text-foreground shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground/60 focus:border-primary-400 focus:ring-4 focus:ring-primary-500/15 dark:border-white/10 dark:bg-white/[0.04] dark:focus:border-primary-400/70";

const PILL =
  "inline-flex min-h-[2.5rem] items-center rounded-xl border px-3 py-1.5 text-left text-[13px] font-medium leading-snug transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97]";
const PILL_OFF =
  "border-black/10 bg-white/70 text-foreground dark:border-white/10 dark:bg-white/[0.04] [@media(hover:hover)]:hover:border-primary-300 [@media(hover:hover)]:hover:bg-white dark:[@media(hover:hover)]:hover:border-primary-400/40 dark:[@media(hover:hover)]:hover:bg-white/[0.07]";
const PILL_ON = "border-primary-600 bg-primary-600 text-white shadow-sm shadow-primary-600/25 dark:border-primary-500 dark:bg-primary-500";

const NUMBER_CHARS = /[^\d.,\s/<>~–-]/g;

export function fieldDomId(id: string): string {
  return `obs-field-${id}`;
}

function controlDomId(id: string): string {
  return `obs-input-${id}`;
}

/** In a grid section, these take the whole row. */
function isWide(field: ObsField): boolean {
  if (field.kind === "area" || field.kind === "chips") return true;
  if (field.kind === "choice") return (field.options?.length ?? 0) > 3 || (field.options ?? []).some((option) => option.length > 14);
  return false;
}

function asText(value: ObsValue | undefined): string {
  return typeof value === "string" ? value : "";
}

function asList(value: ObsValue | undefined): string[] {
  return Array.isArray(value) ? value : [];
}

type SetValue = (id: string, value: ObsValue) => void;

/** Inserts the field's normal finding; once inserted, takes it back out. Hidden as soon as the student writes their own. */
function NormalToggle({ field, value, setValue }: { field: ObsField; value: ObsValue | undefined; setValue: SetValue }) {
  const normal = field.normal ?? "";
  const isNormal = value === normal;
  if (!normal || (isFilled(value) && !isNormal)) return null;
  return (
    <button
      type="button"
      onClick={() => setValue(field.id, isNormal ? "" : normal)}
      aria-pressed={isNormal}
      title={isNormal ? "Retirer la description normale" : normal}
      className={cn(
        "ml-auto inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold transition-[background-color,color,transform] duration-150 active:scale-95",
        isNormal
          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
          : "bg-black/[0.04] text-muted-foreground dark:bg-white/[0.06] [@media(hover:hover)]:hover:bg-emerald-500/10 [@media(hover:hover)]:hover:text-emerald-700 dark:[@media(hover:hover)]:hover:text-emerald-300"
      )}
    >
      {isNormal ? <Check aria-hidden className="h-3.5 w-3.5" /> : <Plus aria-hidden className="h-3.5 w-3.5" />}
      Normal
    </button>
  );
}

function TextControl({ field, value, setValue, numeric }: { field: ObsField; value: string; setValue: SetValue; numeric: boolean }) {
  return (
    <div className="relative">
      <input
        id={controlDomId(field.id)}
        type="text"
        inputMode={numeric ? "decimal" : undefined}
        value={value}
        onChange={(event) => {
          const next = numeric ? event.target.value.replace(NUMBER_CHARS, "").slice(0, 16) : event.target.value.slice(0, MAX_TEXT_CHARS);
          setValue(field.id, next);
        }}
        placeholder={field.placeholder}
        maxLength={numeric ? 16 : MAX_TEXT_CHARS}
        autoComplete="off"
        autoCorrect={numeric ? "off" : undefined}
        spellCheck={!numeric}
        enterKeyHint="next"
        className={cn(CONTROL, "h-11 px-3.5", field.unit && "pr-16")}
      />
      {field.unit ? (
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-xs font-semibold text-muted-foreground">
          {field.unit}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Grows with its text without measuring anything (no layout read per
 * keystroke, so typing stays instant on a slow phone):
 * - where the browser sizes text boxes itself (field-sizing, Chrome 123+),
 *   it does, once there is text: empty, the box keeps its three rows rather
 *   than fitting a long placeholder, and three rows is also its minimum, so
 *   the first character never changes its height;
 * - elsewhere (Safari, Firefox), an invisible copy of the text sits in the
 *   same grid cell and sizes the row. Chrome skips laying that copy out
 *   again on every keystroke.
 */
function AreaControl({ field, value, setValue }: { field: ObsField; value: string; setValue: SetValue }) {
  return (
    <div
      data-replica={`${value} `}
      className="grid text-base leading-relaxed after:invisible after:whitespace-pre-wrap after:break-words after:border after:border-transparent after:px-3.5 after:py-2.5 after:content-[attr(data-replica)] after:[grid-area:1/1/2/2] supports-[field-sizing:content]:after:hidden"
    >
      <textarea
        id={controlDomId(field.id)}
        value={value}
        onChange={(event) => setValue(field.id, event.target.value.slice(0, MAX_AREA_CHARS))}
        placeholder={field.placeholder}
        maxLength={MAX_AREA_CHARS}
        rows={3}
        autoComplete="off"
        className={cn(
          CONTROL,
          "min-h-[5.75rem] resize-none overflow-hidden px-3.5 py-2.5 leading-relaxed [grid-area:1/1/2/2] supports-[field-sizing:content]:min-h-[calc(3lh+1.25rem+2px)] supports-[field-sizing:content]:[&:not(:placeholder-shown)]:[field-sizing:content]"
        )}
      />
    </div>
  );
}

function DateControl({ field, value, setValue }: { field: ObsField; value: string; setValue: SetValue }) {
  return (
    <input
      id={controlDomId(field.id)}
      type="date"
      value={value}
      onChange={(event) => setValue(field.id, event.target.value)}
      className={cn(
        CONTROL,
        "block h-11 min-h-[2.75rem] px-3.5 [-webkit-appearance:none] [&::-webkit-date-and-time-value]:min-h-[1.5em] [&::-webkit-date-and-time-value]:text-left"
      )}
    />
  );
}

function ChoiceControl({ field, value, setValue, labelId }: { field: ObsField; value: string; setValue: SetValue; labelId: string }) {
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-2">
      {(field.options ?? []).map((option) => {
        const selected = value === option;
        return (
          <button key={option} type="button" aria-pressed={selected} onClick={() => setValue(field.id, selected ? "" : option)} className={cn(PILL, selected ? PILL_ON : PILL_OFF)}>
            {option}
          </button>
        );
      })}
    </div>
  );
}

function ChipsControl({ field, value, setValue, labelId }: { field: ObsField; value: string[]; setValue: SetValue; labelId: string }) {
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-2">
      {(field.options ?? []).map((option) => {
        const selected = value.includes(option);
        return (
          <button
            key={option}
            type="button"
            aria-pressed={selected}
            onClick={() => setValue(field.id, selected ? value.filter((item) => item !== option) : [...value, option].slice(0, MAX_CHIPS))}
            className={cn(PILL, selected ? PILL_ON : PILL_OFF)}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}

export const FieldControl = memo(function FieldControl({ field, guide, guideLabel }: { field: ObsField; guide?: string; guideLabel?: string }) {
  const value = useObsValue(field.id);
  // Stable for the store's lifetime: read once, no subscription.
  const setValue = useObsStore().getState().setValue;
  const labelId = `${controlDomId(field.id)}-label`;
  const grouped = field.kind === "choice" || field.kind === "chips";

  const label = (
    <>
      {field.label}
      {field.unit ? <span className="sr-only"> ({field.unit})</span> : null}
      {field.key ? (
        <>
          <span aria-hidden className="ml-1 text-primary-500">
            •
          </span>
          <span className="sr-only"> (élément clé)</span>
        </>
      ) : null}
    </>
  );

  let control;
  switch (field.kind) {
    case "area":
      control = <AreaControl field={field} value={asText(value)} setValue={setValue} />;
      break;
    case "date":
      control = <DateControl field={field} value={asText(value)} setValue={setValue} />;
      break;
    case "choice":
      control = <ChoiceControl field={field} value={asText(value)} setValue={setValue} labelId={labelId} />;
      break;
    case "chips":
      control = <ChipsControl field={field} value={asList(value)} setValue={setValue} labelId={labelId} />;
      break;
    default:
      control = <TextControl field={field} value={asText(value)} setValue={setValue} numeric={field.kind === "num"} />;
  }

  return (
    <div id={fieldDomId(field.id)} className={cn("min-w-0 scroll-mt-[7.75rem] lg:scroll-mt-[5.25rem]", isWide(field) && "col-span-full")}>
      <div className="mb-1.5 flex min-h-[1.75rem] items-end gap-2">
        {grouped ? (
          <span id={labelId} className="text-[13px] font-semibold leading-snug text-foreground">
            {label}
          </span>
        ) : (
          <label id={labelId} htmlFor={controlDomId(field.id)} className="text-[13px] font-semibold leading-snug text-foreground">
            {label}
          </label>
        )}
        <NormalToggle field={field} value={value} setValue={setValue} />
      </div>
      {control}
      {field.hint ? <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">{field.hint}</p> : null}
      {guide ? <FieldGuide text={guide} label={guideLabel ?? "Comment le réaliser"} /> : null}
    </div>
  );
});
