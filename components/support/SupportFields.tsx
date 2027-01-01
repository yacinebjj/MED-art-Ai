"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { AudioLines, Bug, Check, ChevronDown, CircleHelp, CreditCard, HeartPulse, KeyRound, Lightbulb, Plus, ShieldCheck, Sparkles, Star, X, type LucideIcon } from "lucide-react";
import { haptic } from "@/lib/haptics";
import {
  SUPPORT_CATEGORIES,
  SUPPORT_MAX_TOPICS,
  SUPPORT_MESSAGE_MAX,
  SUPPORT_MESSAGE_MIN,
  SUPPORT_TOPICS,
  cleanText,
  countChars,
  type SupportAbout,
  type SupportCategory,
  type SupportContext,
  type SupportTopic,
  type SupportType,
} from "@/lib/support";
import { aboutName, categoryName, tSupport, topicName, type SupportKey } from "@/lib/translations/support";
import { cn } from "@/lib/utils";
import type { Language } from "@/providers/LanguageProvider";
import styles from "./support.module.css";

/** The fields of « Support & Avis » (components/support/SupportDialog.tsx). They hold nothing: the window does. */

const STARS = [1, 2, 3, 4, 5] as const;
type Rating = (typeof STARS)[number];
export const ratingName = (rating: number, language: Language): string => tSupport(`rating_${rating as Rating}`, language);

export const CATEGORY_LOOK: Record<SupportCategory, { icon: LucideIcon; tint: string }> = {
  medical: { icon: HeartPulse, tint: "bg-orange-500/10 text-orange-600 dark:text-orange-400" },
  bug: { icon: Bug, tint: "bg-rose-500/10 text-rose-600 dark:text-rose-400" },
  generation: { icon: Sparkles, tint: "bg-violet-500/10 text-violet-600 dark:text-violet-400" },
  audio: { icon: AudioLines, tint: "bg-sky-500/10 text-sky-600 dark:text-sky-400" },
  account: { icon: KeyRound, tint: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  billing: { icon: CreditCard, tint: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  other: { icon: CircleHelp, tint: "bg-slate-500/10 text-slate-600 dark:text-slate-300" },
};

export function Question({ children, optional, language, id }: { children: ReactNode; optional?: boolean; language: Language; id?: string }) {
  return (
    <p id={id} className="mb-2 text-sm font-semibold text-foreground">
      {children}
      {optional && <span className="ml-1.5 text-xs font-normal text-muted-foreground">({tSupport("optional", language)})</span>}
    </p>
  );
}

/** Left / right and up / down move the choice of a radio group, as the keyboard expects. */
function stepOf(event: KeyboardEvent, index: number, count: number): number | null {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (!step) return null;
  event.preventDefault();
  const next = (index + step + count) % count;
  (event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]')[next])?.focus();
  return next;
}

export function RatingField({ value, onChange, missing, language }: { value: number | null; onChange: (rating: number) => void; missing: boolean; language: Language }) {
  const [hovered, setHovered] = useState(0);
  const shown = hovered || value || 0;

  return (
    <div className={cn(styles.rating, missing && styles.missing)} style={{ "--warmth": shown / 5 } as CSSProperties}>
      <p id="support-rating" className="text-[15px] font-semibold text-foreground">
        {tSupport("ratingQuestion", language)}
      </p>
      <div role="radiogroup" aria-labelledby="support-rating" className={styles.stars} onPointerLeave={() => setHovered(0)}>
        {STARS.map((star, index) => {
          const picked = value !== null && star <= value;
          return (
            <button
              key={star}
              type="button"
              role="radio"
              aria-checked={value === star}
              aria-label={`${tSupport("ratingOf", language).replace("{n}", String(star))} — ${ratingName(star, language)}`}
              tabIndex={star === (value ?? 1) ? 0 : -1}
              data-lit={star <= shown || undefined}
              className={styles.star}
              onPointerEnter={(event) => event.pointerType === "mouse" && setHovered(star)}
              onClick={() => {
                haptic();
                onChange(star);
              }}
              onKeyDown={(event) => {
                const next = stepOf(event, index, STARS.length);
                if (next !== null) onChange(STARS[next]);
              }}
            >
              {/* A new key per choice: the stars answer it one after the other. */}
              <Star key={picked ? `on-${value}` : "off"} className={picked ? styles.pop : undefined} style={{ "--i": index } as CSSProperties} strokeWidth={1.6} aria-hidden />
            </button>
          );
        })}
        {value === 5 && (
          <span aria-hidden className={styles.burst}>
            {Array.from({ length: 10 }, (_, index) => (
              <i key={index} style={{ "--turn": `${index * 36}deg` } as CSSProperties} />
            ))}
          </span>
        )}
      </div>
      <p key={shown} aria-hidden={hovered > 0 || undefined} className={cn(styles.mood, shown ? "font-semibold text-foreground" : "text-muted-foreground")}>
        {shown ? ratingName(shown, language) : tSupport("ratingHint", language)}
      </p>
    </div>
  );
}

export function TopicsField({ value, onChange, language }: { value: SupportTopic[]; onChange: (topics: SupportTopic[]) => void; language: Language }) {
  return (
    <div>
      <Question id="support-topics" optional language={language}>
        {tSupport("topicsQuestion", language)}
      </Question>
      <div role="group" aria-labelledby="support-topics" className="flex flex-wrap gap-2 sm:gap-1.5">
        {SUPPORT_TOPICS.map((topic) => {
          const picked = value.includes(topic);
          return (
            <button
              key={topic}
              type="button"
              aria-pressed={picked}
              disabled={!picked && value.length >= SUPPORT_MAX_TOPICS}
              onClick={() => {
                haptic();
                onChange(picked ? value.filter((other) => other !== topic) : [...value, topic]);
              }}
              className={cn(styles.chip, picked && styles.chipOn)}
            >
              {topicName(topic, language)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CategoryField({ value, onChange, missing, language }: { value: SupportCategory | null; onChange: (category: SupportCategory) => void; missing: boolean; language: Language }) {
  return (
    <div>
      <Question id="support-category" language={language}>
        {tSupport("categoryQuestion", language)}
      </Question>
      <div role="radiogroup" aria-labelledby="support-category" className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3", missing && styles.missing)}>
        {SUPPORT_CATEGORIES.map((category, index) => {
          const { icon: Icon, tint } = CATEGORY_LOOK[category];
          const picked = value === category;
          return (
            <button
              key={category}
              type="button"
              role="radio"
              aria-checked={picked}
              tabIndex={category === (value ?? SUPPORT_CATEGORIES[0]) ? 0 : -1}
              onClick={() => {
                haptic();
                onChange(category);
              }}
              onKeyDown={(event) => {
                const next = stepOf(event, index, SUPPORT_CATEGORIES.length);
                if (next !== null) onChange(SUPPORT_CATEGORIES[next]);
              }}
              // A lesson to correct comes before the rest, on a line of its own.
              className={cn(styles.tile, picked && styles.tileOn, category === "medical" && "col-span-2 sm:col-span-3")}
            >
              <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", tint)}>
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1 text-[13px] font-semibold leading-tight text-foreground">{categoryName(category, language)}</span>
              {picked && (
                <span aria-hidden className={styles.tick}>
                  <Check className="h-3 w-3" strokeWidth={3.5} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The category a report was opened with, and the way to the others. */
export function CategoryLine({ category, onChange, language }: { category: SupportCategory; onChange: () => void; language: Language }) {
  const { icon: Icon, tint } = CATEGORY_LOOK[category];
  return (
    <div className={cn(styles.tile, styles.tileOn, "pr-2")}>
      <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", tint)}>
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 text-[13px] font-semibold leading-tight text-foreground">{categoryName(category, language)}</span>
      <button
        type="button"
        onClick={onChange}
        className="touch-target press-feedback relative rounded-lg px-2 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {tSupport("categoryChange", language)}
      </button>
    </div>
  );
}

/** What the report points at, exactly as it leaves; one tap takes it out. The course's words, not the student's: shown, not to be copied. */
export function AboutNote({ about, place, onRemove, language }: { about: SupportAbout | null; place: string | null; onRemove: () => void; language: Language }) {
  const long = about !== null && (about.text.length > 240 || about.text.split("\n").length > 4);
  const [open, setOpen] = useState(false);
  return (
    <div className="relative select-none rounded-2xl border border-orange-500/25 bg-orange-500/[0.06] py-2.5 pl-3.5 pr-11">
      <p className="text-xs font-semibold text-orange-700 dark:text-orange-300">{about ? aboutName(about.kind, language) : tSupport("aboutPlace", language)}</p>
      {place && (
        <p dir="auto" className="mt-0.5 line-clamp-2 text-[13px] font-semibold leading-snug text-foreground [overflow-wrap:anywhere]">
          {place}
        </p>
      )}
      {about && (
        <p dir="auto" className={cn("mt-1 whitespace-pre-line text-[13px] leading-relaxed text-foreground/80 [overflow-wrap:anywhere]", long && !open && "line-clamp-4")}>
          {about.text}
        </p>
      )}
      {long && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="touch-target relative mt-1 text-xs font-semibold text-orange-700 hover:underline dark:text-orange-300">
          {tSupport(open ? "less" : "more", language)}
        </button>
      )}
      <button
        type="button"
        aria-label={tSupport("aboutRemove", language)}
        onClick={onRemove}
        className="touch-target press-feedback absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-orange-500/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

const STARTERS = { feedback: ["like", "dislike", "wish"], medical: ["wrong", "dose", "outdated", "contradicts"], none: [] } as const;
type Starter = (typeof STARTERS)["feedback" | "medical"][number];
/** « Ce qui me plaît : », "What I like: ". */
const starterOf = (starter: Starter, language: Language): string => `${tSupport(`starter_${starter}`, language)}${language === "fr" ? " :" : ":"}`;

interface MessageFieldProps {
  type: SupportType;
  category: SupportCategory | null;
  value: string;
  onChange: (message: string) => void;
  placeholder: string;
  /** One useful line under the question: the backup voice, the secret code… */
  tip?: string;
  missing: boolean;
  fieldRef: RefObject<HTMLTextAreaElement>;
  onSubmit: () => void;
  /** How much of the screen a phone's keyboard covers: the place left has changed with it. */
  keyboard: number;
  language: Language;
}

/** What is being typed stays in sight: a phone's keyboard leaves little room above the button. `written`: the height of the text itself. */
function keepInSight(field: HTMLTextAreaElement, scroller: HTMLElement, written: number) {
  if (document.activeElement !== field || field.selectionEnd !== field.value.length) return;
  const [box, room] = [field.getBoundingClientRect(), scroller.getBoundingClientRect()];
  const end = box.top + written;
  // The whole field when there is room for it, its last line in any case.
  const down = Math.max(end + 12 - room.bottom, Math.min(box.bottom + 12 - room.bottom, box.top - 12 - room.top));
  if (down > 0) scroller.scrollTop += down;
  else if (end - 48 < room.top) scroller.scrollTop += end - 48 - room.top;
}

export function MessageField({ type, category, value, onChange, placeholder, tip, missing, fieldRef, onSubmit, keyboard, language }: MessageFieldProps) {
  const length = countChars(cleanText(value));
  const caret = useRef<number | null>(null);
  const medical = type === "issue" && category === "medical";
  const starters: readonly Starter[] = STARTERS[type === "feedback" ? "feedback" : medical ? "medical" : "none"];

  // As tall as what is written: only the window scrolls, and it keeps its place while the field is measured.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    const scroller = field.closest<HTMLElement>("[data-scroller]");
    const top = scroller?.scrollTop ?? 0;
    Object.assign(field.style, { minHeight: "0", height: "0" });
    const written = field.scrollHeight + 2;
    Object.assign(field.style, { minHeight: "", height: `${written}px` });
    if (scroller) scroller.scrollTop = top;
    if (caret.current !== null) {
      field.focus();
      field.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
    if (scroller) keepInSight(field, scroller, written);
  }, [value, fieldRef, keyboard]);

  /** On its own line, the cursor after it. */
  function start(words: string) {
    const before = value.trimEnd();
    const next = `${before}${before ? "\n" : ""}${words} `;
    haptic();
    caret.current = next.length;
    onChange(next);
  }

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <label htmlFor="support-message" className="text-sm font-semibold text-foreground">
          {tSupport(type === "feedback" ? "feedbackLabel" : medical ? "issueLabel_medical" : "issueLabel", language)}
        </label>
        <span aria-live="polite" className={cn("shrink-0 text-xs tabular-nums", length > SUPPORT_MESSAGE_MAX ? "font-semibold text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>
          {length > 0 && length < SUPPORT_MESSAGE_MIN && tSupport("missingChars", language).replace("{n}", String(SUPPORT_MESSAGE_MIN - length))}
          {length > SUPPORT_MESSAGE_MAX * 0.8 && `${length} / ${SUPPORT_MESSAGE_MAX}`}
        </span>
      </div>
      {starters.length > 0 && (
        <div className={styles.starters}>
          {starters.map((starter) => {
            const words = starterOf(starter, language);
            return (
              <button key={starter} type="button" disabled={value.includes(words)} onClick={() => start(words)} className={styles.starter}>
                <Plus className="h-3 w-3" strokeWidth={3} aria-hidden />
                {tSupport(`starter_${starter}`, language)}
              </button>
            );
          })}
        </div>
      )}
      <textarea
        id="support-message"
        ref={fieldRef}
        dir="auto"
        rows={5}
        value={value}
        placeholder={placeholder}
        aria-invalid={missing || undefined}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            onSubmit();
          }
        }}
        className={cn(styles.message, missing && styles.missing)}
      />
      {tip && (
        <p className="mt-2 flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
          <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {tip}
        </p>
      )}
    </div>
  );
}

/** What leaves with the message, said before it leaves: one line, the detail on demand. `pointed`: a passage is attached (AboutNote shows it). */
export function ContextNote({ read, pointed, language }: { read: () => SupportContext; pointed: boolean; language: Language }) {
  const [context, setContext] = useState<SupportContext | null>(null);
  const rows: [SupportKey, string | undefined][] = context
    ? [
        ["context_page", context.page],
        ["context_place", context.place],
        ["context_trail", context.trail?.join("\n")],
        ["context_device", tSupport(context.opened === "installed" ? "deviceApp" : "deviceBrowser", language)],
        ["context_screen", [context.viewport, context.theme && tSupport(context.theme === "dark" ? "screenDark" : "screenLight", language)].filter(Boolean).join(" · ")],
        ["context_time", [context.localTime, context.timeZone].filter(Boolean).join(" · ")],
        ["context_error", context.error],
        ["context_failures", context.failures?.map(({ path, status }) => `${path} → ${status}`).join("\n")],
        ["context_reference", context.reference],
      ]
    : [];

  return (
    <div className="rounded-2xl border border-border/60 bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
      <button type="button" aria-expanded={context !== null} onClick={() => setContext(context ? null : read())} className="press-feedback relative flex w-full items-center gap-2 text-left touch-target">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">{tSupport("contextLine", language)}</span>
        <span className="shrink-0 font-semibold text-foreground/80">{tSupport(context ? "contextHide" : "contextShow", language)}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform duration-200", context && "rotate-180")} aria-hidden />
      </button>
      {context && (
        <div className={styles.unfold}>
          <dl className="mt-2.5 space-y-1.5 border-t border-border/60 pt-2.5">
            {rows.map(([label, text]) =>
              text ? (
                <div key={label} className="flex gap-3">
                  <dt className="w-24 shrink-0">{tSupport(label, language)}</dt>
                  <dd className="min-w-0 flex-1 whitespace-pre-line text-foreground/80 [overflow-wrap:anywhere]">{text}</dd>
                </div>
              ) : null
            )}
          </dl>
          <p className="mt-2.5">{tSupport(pointed ? "contextPromiseAbout" : "contextPromise", language)}</p>
        </div>
      )}
    </div>
  );
}
