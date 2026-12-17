"use client";

import type { CSSProperties } from "react";
import { motion } from "framer-motion";
import { BrainCircuit } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/providers/LanguageProvider";

/**
 * The Copilot's look, shared by the MedArt Copilot
 * (app/dashboard/(shell)/assistant/page.tsx) and the module workspace's
 * Co-pilot (components/course/workspace/ChatDocumentPanel.tsx), so the two
 * read as one assistant: same welcome, same living light, same orb, same
 * avatar, same "thinking" line, same composer hub, suggestions and bubbles.
 */

/**
 * The floating composer hub: a frosted capsule traced by a luminous halo —
 * translucent slate with a luminous ice-blue outline in dark (Gemini-style),
 * clean white in light; brighter while focused. Its look lives in
 * app/globals.css (`.copilot-hub`; a frosted blur). `copilot-hub` is also the marker CopilotAmbience listens to: while
 * the hub holds the focus, the light behind the column wakes (pure CSS).
 */
export const COPILOT_HUB_CLASSES = "copilot-hub pointer-events-auto relative flex w-full flex-col justify-end";

/**
 * The student's own message (product order 2026-12-15: "flat and boxy"): a
 * soft ice-blue pill on the right with real depth — a faint vertical light,
 * an inner highlight on its top edge, a hairline and a long, low shadow — the
 * top-right corner tucked in toward the composer, Gemini-style. Deep slate
 * blue in dark. 17 px on every screen, a calm 1.55 line; rem, so
 * app/globals.css's phone type scale leaves it alone.
 */
export const COPILOT_USER_BUBBLE_CLASSES =
  "copilot-type max-w-full whitespace-pre-wrap break-words rounded-[1.375rem] rounded-tr-md bg-gradient-to-b from-[#f1f6ff] to-[#e5eefd] px-[1.05rem] py-[0.7rem] text-[1.0625rem] font-[450] leading-[1.55] text-slate-900 ring-1 ring-inset ring-sky-900/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(15,23,42,0.05),0_12px_28px_-18px_rgba(37,99,235,0.5)] dark:from-[#2a3550] dark:to-[#222c43] dark:text-white/[0.94] dark:ring-white/[0.08] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_12px_28px_-18px_rgba(0,0,0,0.7)]";

/**
 * How much of the length limit (lib/chat-constants.ts COPILOT_MESSAGE_MAX_CHARS)
 * the composer's text uses — shown only once it nears it, right above the
 * pill's top-right corner; red once past it (Send then waits).
 */
export function CopilotLengthCounter({ length, max }: { length: number; max: number }) {
  if (length <= max * 0.85) return null;
  const over = length > max;
  return (
    <span
      aria-live="polite"
      className={cn(
        "pointer-events-none absolute right-7 top-0 text-[11px] tabular-nums sm:right-8",
        over ? "font-semibold text-red-600 dark:text-red-400" : "text-slate-500 dark:text-white/55"
      )}
    >
      {length.toLocaleString("fr-FR")} / {max.toLocaleString("fr-FR")}
    </span>
  );
}

/**
 * Publishes the floating header's and composer's heights to the elements
 * that clear them — only those marked data-copilot-inset (the thread, its
 * content, the welcome) — and only when a value changed. The variables are
 * registered non-inheriting (app/globals.css): a composer growing by a line
 * restyles those few boxes, never every message inside them. floorPx is the
 * gap between the pill's bottom edge and the column's (the dock's bottom
 * padding plus any tab bar below it). The thread no longer fades there: it
 * stays visible below the pill, down to the column's bottom edge.
 */
export function publishCopilotInsets(column: HTMLElement, headerPx: number, composerPx: number, floorPx = 0): void {
  const values: [string, string][] = [
    ["--copilot-header-h", `${Math.round(headerPx)}px`],
    ["--copilot-composer-h", `${Math.round(composerPx)}px`],
    ["--copilot-floor-h", `${Math.round(floorPx)}px`],
  ];
  column.querySelectorAll<HTMLElement>("[data-copilot-inset]").forEach((element) => {
    for (const [name, value] of values) {
      if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
    }
  });
}

/** A dock's bottom padding in px (its pill's bottom edge sits that high). */
export function dockFloor(dock: HTMLElement | null): number {
  return dock ? Number.parseFloat(getComputedStyle(dock).paddingBottom) || 0 : 0;
}

/**
 * The Copilots' ≡ (their conversations): a soft disc in a 44 px tap target, as
 * in Gemini. The glyph inside takes the topbar's colour.
 */
export const COPILOT_MENU_DISC_CLASSES =
  "flex h-10 w-10 items-center justify-center rounded-full bg-black/[0.05] ring-1 ring-inset ring-black/[0.05] transition-colors duration-150 dark:bg-white/[0.08] dark:ring-white/[0.07]";

/**
 * A reply's action button: clear at a glance, 40 px discs with 20 px glyphs on
 * every screen, solid white in dark mode (near-black in light), a soft disc on
 * hover. Their row's negative margin (-ml-2.5) lines the first glyph up with
 * the reply's text.
 */
export const COPILOT_ACTION_BUTTON_CLASSES =
  "relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-800 outline-none transition-[background-color,color,transform] duration-150 ease-out hover:bg-black/[0.06] hover:text-slate-950 focus-visible:ring-2 focus-visible:ring-sky-500/40 active:scale-[0.92] active:bg-black/[0.08] disabled:pointer-events-none disabled:opacity-40 dark:text-white dark:hover:bg-white/[0.1] dark:active:bg-white/[0.14]";

/**
 * The welcome's emblem: the brain in the logo's gradient on a glow that
 * breathes, with two thin rings pulsing softly out of it (app/globals.css,
 * "Copilot ambience"). The glyph itself stays still — a slow float shimmers
 * on 1x screens — and every light is a gradient, never a blur filter.
 */
export function NovaOrb() {
  return (
    <div className="relative flex h-20 w-20 shrink-0 items-center justify-center sm:h-24 sm:w-24" aria-hidden="true">
      <svg width="0" height="0" className="absolute">
        <defs>
          <linearGradient id="copilot-orb-stroke" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#22d3ee" />
            <stop offset="50%" stopColor="#0ea5e9" />
            <stop offset="100%" stopColor="#2563eb" />
          </linearGradient>
        </defs>
      </svg>
      <span className="copilot-emblem-glow" />
      <span className="copilot-emblem-ring" />
      <span className="copilot-emblem-ring" />
      <BrainCircuit color="url(#copilot-orb-stroke)" strokeWidth={1.5} className="relative h-12 w-12 sm:h-14 sm:w-14" />
    </div>
  );
}

/**
 * The living light behind a Copilot, mounted once per chat column (behind
 * its thread, welcome and composer) so it carries across the welcome ⇄
 * conversation swap instead of remounting.
 *
 * MedArt's own "neural aurora" (app/globals.css, "Copilot ambience"), low
 * and tight around the composer so black holds the top and middle of the
 * screen, and pure gradient (no texture):
 * - "welcome": a MedArt sky-blue heart that breathes, two currents melting
 *   into it — bioluminescent cyan; deep ocean with a whisper of violet —
 *   that drift and cross-fade in counter-phase, so the tint itself morphs;
 * - "thread": a reading screen — the currents fade out, the heart rests
 *   lower and dimmer, and breathes only while `active` (a reply is on its
 *   way);
 * - awake: while the composer hub (`copilot-hub`) holds the focus, the stage
 *   rises and swells and a brighter heart beats softly; it exhales back on
 *   blur. Pure CSS (`:has(.copilot-hub:focus-within)`), so a keystroke never
 *   re-renders this tree. On desktop the loops hold still while the pointer
 *   is elsewhere.
 *
 * Cheap by construction (Code Red 2026-11-12): every moving layer is a plain
 * gradient the compositor only moves or fades; nothing that moves is masked
 * or sits under a group opacity.
 */
export function CopilotAmbience({ variant, active = false }: { variant: "welcome" | "thread"; active?: boolean }) {
  return (
    <div aria-hidden className="copilot-ambience" data-variant={variant} data-active={active ? "" : undefined}>
      <span className="copilot-aurora-stage">
        <span className="copilot-aurora-core" />
        <span className="copilot-aurora-cyan" />
        <span className="copilot-aurora-ocean" />
        <span className="copilot-aurora-awake" />
      </span>
    </div>
  );
}

/** Staggered entrance step (app/globals.css `.copilot-rise`, 75 ms apart). */
function riseStep(step: number): CSSProperties {
  return { "--rise": step } as CSSProperties;
}

/**
 * The welcome screen both Copilots open on: the emblem and the greeting,
 * nothing else (product order 2026-12-09: no subtitle, no suggestion pills —
 * a calm screen that leaves the stage to the composer), rising in one after
 * another. It clears the floating header and composer (their measured
 * heights) and scrolls on under them (.copilot-thread-fade).
 *
 * `size`: "page" (the full Copilot page, 44 px headline from lg) or "pane" (the
 * workspace's narrower chat pane, 44 px only from 2xl).
 */
export function CopilotWelcome({ firstName, size = "page" }: { firstName: string; size?: "page" | "pane" }) {
  const { language } = useLanguage();
  return (
    <div data-copilot-inset className="copilot-thread-fade relative isolate flex w-full min-w-0 max-w-full flex-1 flex-col items-center justify-center overflow-y-auto overflow-x-hidden overscroll-none px-4 pb-[calc(var(--copilot-composer-h,0px)+1rem)] pt-[calc(var(--copilot-header-h,0px)+3rem)] text-center sm:pb-[calc(var(--copilot-composer-h,0px)+2rem)] sm:pt-[calc(var(--copilot-header-h,0px)+3.5rem)]">
      <div className="copilot-rise" style={riseStep(0)}>
        <NovaOrb />
      </div>
      <div className="mt-5 w-full max-w-2xl sm:mt-6">
        {/* Two deliberate lines at one size, two tones: the greeting (the name in the logo's blues) over the question. */}
        <h1
          className={cn(
            "text-balance text-[30px] font-medium leading-[1.15] tracking-[-0.022em] sm:text-[38px]",
            size === "page" ? "lg:text-[44px] lg:tracking-[-0.026em]" : "2xl:text-[44px] 2xl:tracking-[-0.026em]"
          )}
        >
          <span className="copilot-rise block text-slate-900 dark:text-white" style={riseStep(1)}>
            {language === "fr" ? "Bonjour" : "Hi"}{" "}
            <span className="bg-gradient-to-r from-sky-600 via-blue-600 to-blue-700 bg-clip-text text-transparent dark:from-cyan-300 dark:via-sky-300 dark:to-blue-400">{firstName}</span>
          </span>{" "}
          <span className="copilot-rise block text-slate-500 dark:text-white/55" style={riseStep(2)}>
            {language === "fr" ? "On révise quoi aujourd'hui ?" : "What's on your mind?"}
          </span>
        </h1>
      </div>
    </div>
  );
}

/** `isPending`: true only while THIS message is actively streaming — the animated ping is a "generating now" signal, not a permanent decoration, so it stops once the reply is complete (a static dot per finished message would just be visual noise on a long scrollback). */
export function AssistantAvatar({ isPending = false }: { isPending?: boolean }) {
  return (
    <div className="relative mb-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-300">
      {isPending && (
        <span
          aria-hidden
          className="absolute -inset-[3px] animate-[spin_2.2s_linear_infinite] rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,rgba(56,189,248,0.95)_100deg,rgba(37,99,235,0.6)_160deg,transparent_220deg)] [mask:radial-gradient(farthest-side,transparent_calc(100%-2px),#000_calc(100%-2px))] motion-reduce:animate-[spin_4.4s_linear_infinite]"
        />
      )}
      <BrainCircuit className="h-5 w-5" strokeWidth={1.75} />
      <span className="absolute -right-0.5 -top-0.5 flex h-2.5 w-2.5">
        {isPending && (
          <motion.span
            className="absolute inline-flex h-full w-full rounded-full bg-sky-400"
            initial={{ scale: 1, opacity: 0.55 }}
            animate={{ scale: 2.4, opacity: 0 }}
            transition={{ duration: 1.5, repeat: Infinity, ease: "easeOut" }}
          />
        )}
        <span
          className={cn(
            "relative inline-flex h-2.5 w-2.5 rounded-full bg-sky-400 transition-shadow duration-300",
            isPending && "shadow-[0_0_6px_2px_rgba(56,189,248,0.6)]"
          )}
        />
      </span>
    </div>
  );
}

/** Streaming placeholder shown before the first token arrives — paired with a short reassurance label rather than a bare spinner, so a student watching a blank bubble knows the assistant is working, not stuck. */
export function TypingIndicator({ label = "MedArt réfléchit…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2.5 py-1" role="status">
      <div className="flex items-center gap-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            className="h-1.5 w-1.5 rounded-full bg-sky-500 dark:bg-sky-400"
            animate={{ opacity: [0.25, 1, 0.25], scale: [0.8, 1.15, 0.8] }}
            transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.18, ease: "easeInOut" }}
          />
        ))}
      </div>
      <span className="copilot-shimmer bg-[linear-gradient(90deg,rgb(100_116_139)_0%,rgb(14_165_233)_45%,rgb(100_116_139)_90%)] bg-[length:220%_100%] bg-clip-text text-xs font-medium text-transparent dark:bg-[linear-gradient(90deg,rgb(148_163_184)_0%,rgb(125_211_252)_45%,rgb(148_163_184)_90%)]">
        {label}
      </span>
    </div>
  );
}
