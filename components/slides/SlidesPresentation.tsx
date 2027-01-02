"use client";

import { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, LayoutGrid, Maximize, Minimize, NotebookText, PenLine, RotateCcwSquare, RotateCwSquare, X, type LucideIcon } from "lucide-react";
import { useBackCloses } from "@/hooks/useBackCloses";
import { ACCENT_PALETTES, STAGE_HEIGHT, STAGE_WIDTH } from "@/lib/slides/constants";
import { InkBook } from "@/lib/slides/ink-book";
import { picturesOf, preload } from "@/lib/slides/preload";
import type { DeckView } from "@/lib/slides/types";
import { InkBar } from "./InkBar";
import { InkLayer, type InkSettings } from "./InkLayer";
import { Miniature } from "./Miniature";
import { Words } from "./parts";
import { PRESENTATION_TEXT } from "./presentation-text";
import { SlideView } from "./SlideView";
import p from "./presentation.module.css";

interface Size {
  w: number;
  h: number;
}

/** The size an element was laid out at: the quarter turn and the scale of the slide never enter it. */
function useSize(ref: RefObject<HTMLElement>): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  const measure = useCallback(() => {
    const element = ref.current;
    if (!element) return;
    const [w, h] = [element.clientWidth, element.clientHeight];
    setSize((current) => (current?.w === w && current.h === h ? current : { w, h }));
  }, [ref]);
  // Before the first paint, and whenever the layout around it changed.
  useLayoutEffect(() => {
    measure();
  });
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, measure]);
  return size;
}

type FullscreenDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type FullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => void };

const fullscreenElement = () => document.fullscreenElement ?? (document as FullscreenDocument).webkitFullscreenElement ?? null;
/** iPhones have none: the presentation already fills their screen. */
const canFullscreen = () => typeof document !== "undefined" && Boolean(document.documentElement.requestFullscreen ?? (document.documentElement as FullscreenElement).webkitRequestFullscreen);

function leaveFullscreen() {
  if (document.exitFullscreen) document.exitFullscreen().catch(() => undefined);
  else (document as FullscreenDocument).webkitExitFullscreen?.();
}

/** Full screen on or off, whoever asked: the button, F, or the browser's own Esc. */
function useFullscreen(ref: RefObject<HTMLElement>): [boolean, () => void] {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const element = ref.current;
    const read = () => setFull(element !== null && fullscreenElement() === element);
    document.addEventListener("fullscreenchange", read);
    document.addEventListener("webkitfullscreenchange", read);
    return () => {
      document.removeEventListener("fullscreenchange", read);
      document.removeEventListener("webkitfullscreenchange", read);
      if (element && fullscreenElement() === element) leaveFullscreen();
    };
  }, [ref]);
  const toggle = useCallback(() => {
    const element = ref.current as FullscreenElement | null;
    if (!element) return;
    if (fullscreenElement() === element) leaveFullscreen();
    else if (element.requestFullscreen) element.requestFullscreen().catch(() => undefined);
    else element.webkitRequestFullscreen?.();
  }, [ref]);
  return [full, toggle];
}

/** The page behind is still, silent to the keyboard, and gets its focus back. */
function useDialog(ref: RefObject<HTMLElement>) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    root.focus({ preventScroll: true });
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const all = Array.from(root.querySelectorAll<HTMLElement>("button:not(:disabled), [tabindex='0']")).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden");
      const [first, last] = [all[0], all[all.length - 1]];
      const active = document.activeElement;
      if (!first) return event.preventDefault();
      if (!root.contains(active) || active === root || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Node && !root.contains(event.target)) root.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", onTab);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onTab);
      document.removeEventListener("focusin", onFocus);
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [ref]);
}

/** Under this height, the controls stand on both sides of the slide: a phone held in landscape. */
const LOW = 520;
const IDLE_MS = 2600;
const FIRST_INK: InkSettings = { tool: "pen", color: 1, sizes: { pen: 1, marker: 1, eraser: 1 } };

function Tool({ icon: Icon, label, pressed, onClick, text }: { icon: LucideIcon; label: string; pressed?: boolean; onClick: () => void; text?: string }) {
  return (
    <button type="button" className={p.tool} aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>
      <Icon aria-hidden="true" />
      {text && <span>{text}</span>}
    </button>
  );
}

/**
 * A deck shown full window, one 16:9 slide at a time, with its notes and a
 * free pen. The neighbours of the slide on screen are already laid out
 * behind it, pictures loaded: changing slide only changes which is visible.
 */
export function SlidesPresentation({ view, userId, language, onClose, onImageError }: { view: DeckView; userId: string; language: "fr" | "en"; onClose: () => void; onImageError: () => void }) {
  const { deck, images } = view;
  const total = deck.slides.length;
  const rtl = deck.direction === "rtl";
  const text = PRESENTATION_TEXT[language];

  const screen = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [near, setNear] = useState(0);
  const [ink, setInk] = useState(FIRST_INK);
  const [writing, setWriting] = useState(false);
  const [notesWanted, setNotesWanted] = useState<boolean | null>(null);
  const [overview, setOverview] = useState(false);
  const [wide, setWide] = useState(false);
  const [idle, setIdle] = useState(false);
  const [full, toggleFull] = useFullscreen(screen);
  useDialog(screen);

  // ── the pen's book ──
  const book = useMemo(() => new InkBook(userId, deck.deck_id), [userId, deck.deck_id]);
  const marked = useSyncExternalStore(book.subscribe, book.marked, book.marked);
  useEffect(() => {
    const save = () => book.flush();
    document.addEventListener("visibilitychange", save);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("visibilitychange", save);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [book]);

  // ── the frame ──
  const room = useSize(screen);
  const upright = room !== null && room.h > room.w;
  const turned = wide && upright;
  const frame: Size | null = room && (turned ? { w: room.h, h: room.w } : room);
  const rails = frame !== null && frame.h < LOW && frame.w > frame.h;
  const phone = upright && room.w < 760;
  const notes = notesWanted ?? (phone && !turned);
  const place = useSize(area);
  const scale = place ? Math.min(place.w / STAGE_WIDTH, place.h / STAGE_HEIGHT) : 0;

  // ── moving ──
  const go = useCallback((step: number) => setIndex((i) => Math.min(total - 1, Math.max(0, i + step))), [total]);
  useEffect(() => {
    // Once the slide is on screen, its neighbours are prepared.
    const timer = setTimeout(() => startTransition(() => setNear(index)), 80);
    return () => clearTimeout(timer);
  }, [index]);
  const mounted = Array.from(new Set([near - 1, near, near + 1, index])).filter((i) => i >= 0 && i < total);
  useEffect(() => preload(picturesOf({ deck, images }, [near, near + 1, near + 2, near - 1]), "low"), [deck, images, near]);

  const close = useCallback(() => {
    book.flush();
    onClose();
  }, [book, onClose]);
  useBackCloses(true, close);

  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    keys.current = (event) => {
      if (event.altKey || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      const act = (action: () => void) => {
        event.preventDefault();
        event.stopPropagation();
        action();
      };
      if (event.ctrlKey || event.metaKey) {
        if (writing && !event.shiftKey && event.key.toLowerCase() === "z") act(() => book.undo(index));
        return;
      }
      switch (event.key) {
        case "ArrowRight":
          return act(() => go(rtl ? -1 : 1));
        case "ArrowLeft":
          return act(() => go(rtl ? 1 : -1));
        case "PageDown":
          return act(() => go(1));
        case "PageUp":
          return act(() => go(-1));
        case "Home":
          return act(() => setIndex(0));
        case "End":
          return act(() => setIndex(total - 1));
        case " ":
          return target?.closest("button") ? undefined : act(() => go(event.shiftKey ? -1 : 1));
        case "f":
        case "F":
          return canFullscreen() ? act(toggleFull) : undefined;
        case "Escape":
          return act(() => (overview ? setOverview(false) : notes && rails ? setNotesWanted(false) : full ? leaveFullscreen() : close()));
      }
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // ── swiping: only while the pen is away ──
  const touch = useRef<{ id: number; x: number; y: number; at: number } | null>(null);
  const swiped = useRef(false);
  const onTouch = (event: ReactPointerEvent) => {
    swiped.current = false;
    const zoomed = (window.visualViewport?.scale ?? 1) > 1.02;
    touch.current = writing || zoomed || !event.isPrimary || event.pointerType === "mouse" ? null : { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp };
  };
  const onLift = (event: ReactPointerEvent) => {
    const from = touch.current;
    touch.current = null;
    if (!from || from.id !== event.pointerId || event.timeStamp - from.at > 900) return;
    const [x, y] = [event.clientX - from.x, event.clientY - from.y];
    const [dx, dy] = turned ? [y, -x] : [x, y];
    if (Math.abs(dx) < 44 || Math.abs(dx) < 1.3 * Math.abs(dy)) return;
    swiped.current = true;
    go(dx < 0 !== rtl ? 1 : -1);
  };

  // ── full screen: the controls leave the slide alone ──
  const floating = full && !rails && !writing;
  const wake = useRef<ReturnType<typeof setTimeout>>();
  const stir = useCallback(() => {
    setIdle(false);
    clearTimeout(wake.current);
    wake.current = setTimeout(() => setIdle(true), IDLE_MS);
  }, []);
  useEffect(() => {
    if (!floating) {
      setIdle(false);
      return;
    }
    stir();
    return () => clearTimeout(wake.current);
  }, [floating, index, stir]);

  const slide = deck.slides[index];
  const { accent, rgb } = ACCENT_PALETTES[deck.accent_palette];
  const write = () => {
    setWriting((on) => !on);
    setOverview(false);
  };

  const Previous = rtl ? ChevronRight : ChevronLeft;
  const Next = rtl ? ChevronLeft : ChevronRight;

  return createPortal(
    <div ref={screen} className={p.screen} role="dialog" aria-modal="true" aria-label={deck.title} tabIndex={-1} style={{ "--accent": accent, "--rgb": rgb } as CSSProperties}>
      <div
        className={p.frame}
        style={frame ? { width: frame.w, height: frame.h, transform: turned && room ? `translateX(${room.w}px) rotate(90deg)` : undefined } : undefined}
        data-layout={rails ? "rails" : "bars"}
        data-turned={turned || undefined}
        data-phone={(phone && !turned) || undefined}
        data-floating={floating || undefined}
        data-idle={(floating && idle && !overview) || undefined}
        data-writing={writing || undefined}
        data-notes={notes || undefined}
        onPointerMove={floating ? stir : undefined}
        onPointerDown={floating ? stir : undefined}
      >
        <header className={p.top}>
          <Tool icon={X} label={text.close} onClick={close} />
          <p className={p.deckTitle} dir={deck.direction} lang={deck.language}>
            <Words rtl={rtl}>{deck.title}</Words>
          </p>
          <div className={p.tools}>
            <Tool icon={PenLine} label={text.pen} text={text.pen} pressed={writing} onClick={write} />
            <Tool icon={NotebookText} label={text.notes} pressed={notes} onClick={() => setNotesWanted(!notes)} />
            <Tool icon={LayoutGrid} label={text.slides} pressed={overview} onClick={() => setOverview((open) => !open)} />
            {phone && <Tool icon={turned ? RotateCcwSquare : RotateCwSquare} label={turned ? text.upright : text.landscape} onClick={() => setWide(!wide)} />}
            {canFullscreen() && <Tool icon={full ? Minimize : Maximize} label={full ? text.exitFullscreen : text.fullscreen} onClick={toggleFull} />}
          </div>
        </header>

        <div
          ref={area}
          className={p.area}
          onPointerDown={onTouch}
          onPointerUp={onLift}
          onPointerCancel={() => (touch.current = null)}
          onClickCapture={(event) => {
            // A swipe that ends on a button of the slide does not press it.
            if (swiped.current) event.stopPropagation();
            swiped.current = false;
          }}
        >
          {place && scale > 0 && (
            <div className={p.stage} style={{ transform: `translate(${Math.round((place.w - STAGE_WIDTH * scale) / 2)}px, ${Math.round((place.h - STAGE_HEIGHT * scale) / 2)}px) scale(${scale})` }}>
              {mounted.map((i) => (
                <div key={deck.slides[i].id} className={p.sheet} data-current={i === index || undefined} aria-hidden={i !== index}>
                  <StageSlide onScreen={i === index} deck={deck} index={i} images={images} onImageError={onImageError} />
                  <InkLayer book={book} slide={i} settings={writing && i === index ? ink : null} turned={turned} />
                </div>
              ))}
            </div>
          )}
        </div>

        {writing && <InkBar book={book} slide={index} settings={ink} onChange={setInk} onDone={write} text={text} />}

        {notes && (
          <section className={p.notes} aria-label={text.notes} dir={deck.direction} lang={deck.language} tabIndex={0}>
            <h2>
              <Words rtl={rtl}>{slide.title}</Words>
            </h2>
            <p>
              <Words rtl={rtl}>{slide.notes}</Words>
            </p>
          </section>
        )}

        <nav className={p.nav} dir={deck.direction} aria-label={text.slides}>
          <button type="button" className={p.step} aria-label={text.previous} title={text.previous} disabled={index === 0} onClick={() => go(-1)}>
            <Previous aria-hidden="true" />
          </button>
          <ol className={p.progress}>
            {deck.slides.map(({ id, title }, i) => (
              <li key={id} data-done={i <= index || undefined}>
                <button type="button" aria-label={`${text.position(i + 1, total)} : ${title}${marked.has(i) ? ` (${text.annotated})` : ""}`} title={title} aria-current={i === index ? "step" : undefined} onClick={() => setIndex(i)}>
                  {marked.has(i) && <span className={p.mark} />}
                </button>
              </li>
            ))}
          </ol>
          <p className={p.count} dir="ltr" aria-hidden="true">
            <strong>{index + 1}</strong> / {total}
          </p>
          <button type="button" className={p.step} data-next="" aria-label={text.next} title={text.next} disabled={index === total - 1} onClick={() => go(1)}>
            <Next aria-hidden="true" />
          </button>
        </nav>

        {overview && (
          <Overview
            view={view}
            index={index}
            marked={marked}
            label={text.slides}
            annotated={text.annotated}
            onPick={(i) => {
              setIndex(i);
              setOverview(false);
            }}
          />
        )}
        <p className={p.spoken} role="status">
          {`${text.position(index + 1, total)} : ${slide.title}`}
        </p>
      </div>
    </div>,
    document.body
  );
}

/** A slide of the stage. Whether its pictures are urgent is settled when it is laid out: moving on never draws a slide again. */
function StageSlide({ onScreen, ...slide }: { onScreen: boolean } & ComponentProps<typeof SlideView>) {
  const [urgent] = useState(onScreen);
  return <SlideView {...slide} urgent={urgent} />;
}

/** Every slide in small. Drawn a few at a time, from the one on screen outwards: the panel opens at once. */
function Overview({ view, index, marked, label, annotated, onPick }: { view: DeckView; index: number; marked: ReadonlySet<number>; label: string; annotated: string; onPick: (index: number) => void }) {
  const { deck, images } = view;
  const [drawn, setDrawn] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const rtl = deck.direction === "rtl";
  const order = useMemo(() => deck.slides.map((_, i) => i).sort((a, b) => Math.abs(a - index) - Math.abs(b - index)), [deck, index]);
  useEffect(() => {
    if (drawn >= order.length) return;
    const timer = setTimeout(() => startTransition(() => setDrawn(drawn + 2)), 16);
    return () => clearTimeout(timer);
  }, [drawn, order.length]);
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>("[aria-current]")?.focus();
  }, []);
  const ready = new Set(order.slice(0, drawn));
  return (
    <div ref={panel} className={p.overview} aria-label={label} role="group" dir={deck.direction}>
      {deck.slides.map((slide, i) => (
        <div key={slide.id} className={p.thumb} data-current={i === index || undefined}>
          <Miniature deck={deck} index={i} images={images} drawn={ready.has(i)} />
          <p>
            <strong>{i + 1}</strong>
            <span lang={deck.language}>
              <Words rtl={rtl}>{slide.title}</Words>
            </span>
            {marked.has(i) && <span className={p.mark} role="img" aria-label={annotated} title={annotated} />}
          </p>
          <button type="button" aria-label={`${i + 1}. ${slide.title}`} aria-current={i === index ? "step" : undefined} onClick={() => onPick(i)} />
        </div>
      ))}
    </div>
  );
}
