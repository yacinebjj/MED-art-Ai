"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { latinRuns, tidy } from "@/lib/slides/bidi";
import { SLIDE_BG, channelGap, type SlidesLanguage } from "@/lib/slides/constants";
import type { SLIDE_LABELS } from "@/lib/slides/labels";
import type { AssetItem, Slide, SlideVisual, SlidesDeck } from "@/lib/slides/schema";
import type { SlideAsset } from "@/lib/slides/types";
import s from "./slides.module.css";

/** What every slide template is built from. All of it is drawn in the slide's own 1280 × 720 frame. */

export interface SlideEnv {
  deck: SlidesDeck;
  language: SlidesLanguage;
  rtl: boolean;
  labels: (typeof SLIDE_LABELS)[SlidesLanguage];
  /** By asset_index - 1; null: the picture is not there, its HTML/SVG version is shown. */
  images: readonly (SlideAsset | null)[];
  /** False in a miniature: nothing to press. */
  live: boolean;
  urgent: boolean;
  onImageError?: () => void;
}

const EnvContext = createContext<SlideEnv | null>(null);
export const SlideEnvProvider = EnvContext.Provider;

export function useSlideEnv(): SlideEnv {
  const env = useContext(EnvContext);
  if (!env) throw new Error("A slide template is drawn inside SlideView.");
  return env;
}

export const cx = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(" ");

/** A text of a deck, never cut where it would be misread. In Arabic, Latin words and figures keep their own direction. */
export function Words({ rtl, children }: { rtl: boolean; children: string }) {
  const text = tidy(children);
  if (!rtl) return <>{text}</>;
  return (
    <bdi dir="rtl">
      {latinRuns(text).map((run, i) =>
        run.latin ? (
          <bdi key={i} dir="ltr">
            {run.text}
          </bdi>
        ) : (
          run.text
        )
      )}
    </bdi>
  );
}

export const T = ({ children }: { children: string }) => <Words rtl={useSlideEnv().rtl}>{children}</Words>;

// ─── fitting ───────────────────────────────────────────────────────────────

/** Short texts grow a little: a slide is also read on a phone. */
const STEPS = [1.24, 1.18, 1.12, 1.06, 1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.56, 0.52];

/**
 * A box whose texts take, together, the largest size at which they all fit:
 * nothing is ever cut.
 * Measured again at every render (a revealed answer) and when a font arrives.
 */
export function Fit({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const fits = (step: number) => {
      box.style.setProperty("--fit", String(STEPS[step]));
      return box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth + 1;
    };
    if (fits(0)) return;
    let low = 1;
    let high = STEPS.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (fits(middle)) high = middle;
      else low = middle + 1;
    }
    fits(low);
  });
  return (
    <div ref={ref} className={cx(s.fit, className)} data-fit="">
      {children}
    </div>
  );
}

// ─── words ─────────────────────────────────────────────────────────────────

export function Header({ slide, className, children }: { slide: Pick<Slide, "title" | "kicker">; className?: string; children?: ReactNode }) {
  return (
    <header className={cx(s.head, className)}>
      {slide.kicker && (
        <p className={s.kicker}>
          <T>{slide.kicker}</T>
        </p>
      )}
      <h2 className={s.title}>
        <T>{slide.title}</T>
      </h2>
      {children}
    </header>
  );
}

/** The sentence that closes a slide: key point, verdict, action, precaution. */
export function Bar({ icon: Icon, label, text, strong }: { icon: LucideIcon; label: string; text: string; strong?: boolean }) {
  return (
    <p className={cx(s.bar, strong && s.barStrong)}>
      <span className={s.barIcon} aria-hidden="true">
        <Icon />
      </span>
      <span>
        <strong>{label}</strong>
        <T>{text}</T>
      </span>
    </p>
  );
}

export function Point({ heading, text, className, children }: { heading: string; text?: string; className?: string; children?: ReactNode }) {
  return (
    <div className={cx(s.card, className)}>
      {children}
      <p className={s.cardTitle}>
        <T>{heading}</T>
      </p>
      {text && (
        <p className={s.cardText}>
          <T>{text}</T>
        </p>
      )}
    </div>
  );
}

// ─── pictures ──────────────────────────────────────────────────────────────

/** Further than this from the slide's blue, the picture's own background is dissolved around it. */
const VISIBLE_GAP = 3;

export function useAsset(index: number): AssetItem {
  return useSlideEnv().deck.asset_sheet.items[index - 1];
}

/** Shows a picture that is there. `at` "once": it was already loaded when the slide was laid out, it does not fade in. */
const reveal = (image: HTMLImageElement | null, at: "once" | "loaded") => {
  if (image && image.complete && image.naturalWidth > 0 && !image.dataset.shown) image.dataset.shown = at;
};
const revealAtOnce = (image: HTMLImageElement | null) => reveal(image, "once");

/** One illustration of the sheet, as large as its box allows, dissolved in the slide. Its box never moves: until it is loaded, a soft shape breathes in its place. */
export function Figure({ index, small, className }: { index: number; small?: boolean; className?: string }) {
  const { images, urgent, onImageError } = useSlideEnv();
  const item = useAsset(index);
  const [broken, setBroken] = useState<string | null>(null);
  const found = images[index - 1];
  const image = found && found.src !== broken ? found : null;
  const ownBackground = image && item.render !== "imaging" && channelGap(image.bg, SLIDE_BG) > VISIBLE_GAP;
  return (
    <div className={cx(s.figure, className)} data-figure={index} data-ratio={image ? image.w / image.h : undefined}>
      <span aria-hidden="true" className={s.halo} />
      {ownBackground && <span aria-hidden="true" className={s.ownBackground} style={{ background: `radial-gradient(closest-side, ${image.bg} 45%, transparent)` }} />}
      {image ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={image.src}
            ref={revealAtOnce}
            fetchPriority={urgent ? "high" : "low"}
            src={image.src}
            width={image.w}
            height={image.h}
            alt={`${item.title_anchor} : ${item.visible_landmarks.join(", ")}`}
            decoding="async"
            draggable={false}
            data-film={item.render === "imaging" || undefined}
            data-fade={(image.fade && item.render !== "imaging") || undefined}
            onLoad={(event) => reveal(event.currentTarget, "loaded")}
            onError={() => {
              setBroken(image.src);
              onImageError?.();
            }}
          />
          <span aria-hidden="true" className={s.skeleton} />
        </>
      ) : (
        <ConceptMap item={item} small={small} />
      )}
    </div>
  );
}

/** Where the landmarks stand around the concept, in % of the box, by their number. */
const ORBITS: Record<number, [number, number][]> = {
  2: [[50, 15], [50, 85]],
  3: [[50, 13], [19, 80], [81, 80]],
  4: [[21, 18], [79, 18], [21, 82], [79, 82]],
  5: [[50, 11], [17, 36], [83, 36], [24, 86], [76, 86]],
};

/** What stands in for a picture that could not be drawn: its concept and its landmarks, in HTML and SVG. */
function ConceptMap({ item, small }: { item: AssetItem; small?: boolean }) {
  if (small)
    return (
      <div className={s.conceptList}>
        <Rings />
        <ul>
          {item.visible_landmarks.map((landmark, i) => (
            <li key={i}>
              <T>{landmark}</T>
            </li>
          ))}
        </ul>
      </div>
    );
  const orbit = ORBITS[item.visible_landmarks.length] ?? ORBITS[5];
  return (
    <div className={s.concept}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {orbit.map(([x, y]) => (
          <line key={`${x}-${y}`} x1="50" y1="50" x2={x} y2={y} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <p className={s.conceptCore}>
        <T>{item.title_anchor}</T>
      </p>
      {item.visible_landmarks.map((landmark, i) => (
        <p key={i} className={s.conceptNode} style={{ left: `${orbit[i][0]}%`, top: `${orbit[i][1]}%` }}>
          <T>{landmark}</T>
        </p>
      ))}
    </div>
  );
}

function Rings() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      {[48, 38, 28].map((r) => (
        <circle key={r} cx="50" cy="50" r={r} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

/** The exact name of what is drawn, and what to see in it. */
export function Legend({ visual, className }: { visual: SlideVisual; className?: string }) {
  const item = useAsset(visual.asset_index);
  return (
    <p className={cx(s.legend, className)}>
      <strong>
        <T>{item.title_anchor}</T>
      </strong>
      <span>
        <T>{visual.caption}</T>
      </span>
    </p>
  );
}

/** The explanations of a picture: each one carries the name of a landmark that is drawn in it. */
export function useCallouts(visual: SlideVisual): { name: string; text: string }[] {
  const { visible_landmarks } = useAsset(visual.asset_index);
  return visual.callouts.map(({ landmark, text }) => ({ name: visible_landmarks[landmark - 1], text }));
}

const capital = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

export function Callout({ name, text, className }: { name: string; text: string; className?: string }) {
  return (
    <div className={cx(s.card, s.callout, className)} data-callout="">
      <p className={s.cardTitle}>
        <T>{capital(name)}</T>
      </p>
      {text && (
        <p className={s.cardText}>
          <T>{text}</T>
        </p>
      )}
    </div>
  );
}

// ─── leader lines ──────────────────────────────────────────────────────────

interface Line {
  d: string;
  x: number;
  y: number;
}

/** Position in `root`, in the slide's units: the scale of the screen never enters it. */
function boxIn(root: HTMLElement, element: HTMLElement) {
  let [x, y] = [0, 0];
  for (let node: HTMLElement | null = element; node && node !== root; node = node.offsetParent as HTMLElement | null) {
    x += node.offsetLeft;
    y += node.offsetTop;
  }
  return { x, y, w: element.offsetWidth, h: element.offsetHeight };
}

/**
 * From each callout of its parent to the outline of the picture. They stop
 * there: nobody knows where the image model put a structure, and a line that
 * ended on the wrong one would teach a mistake.
 */
export function LeaderLines() {
  const ref = useRef<SVGSVGElement>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const measure = useCallback(() => {
    const root = ref.current?.parentElement;
    const figure = root?.querySelector<HTMLElement>("[data-figure]");
    if (!root || !figure) return;
    const box = boxIn(root, figure);
    // No picture: its HTML version already names its landmarks.
    const ratio = Number(figure.dataset.ratio);
    const width = Math.min(box.w, box.h * ratio);
    const [cxx, cy, rx, ry] = [box.x + box.w / 2, box.y + box.h / 2, width / 2, width / ratio / 2];
    const callouts = ratio ? Array.from(root.querySelectorAll<HTMLElement>("[data-callout]")) : [];
    const next = callouts.flatMap((element): Line[] => {
      const card = boxIn(root, element);
      const before = card.x + card.w / 2 < cxx;
      const [px, py] = [before ? card.x + card.w : card.x, card.y + card.h / 2];
      const reach = Math.hypot((px - cxx) / rx, (py - cy) / ry);
      if (reach <= 1.04) return [];
      const [qx, qy] = [cxx + (px - cxx) / reach, cy + (py - cy) / reach];
      const bend = (qx - px) * 0.5;
      const round = (n: number) => Math.round(n * 10) / 10;
      return [{ d: `M${round(px)} ${round(py)}C${round(px + bend)} ${round(py)} ${round(qx - bend * 0.6)} ${round(qy)} ${round(qx)} ${round(qy)}`, x: round(qx), y: round(qy) }];
    });
    setLines((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
  }, []);
  // After the texts were fitted (Fit, drawn before it), at every render.
  useLayoutEffect(() => {
    measure();
  });
  return (
    <svg ref={ref} className={s.lines} aria-hidden="true">
      {lines.map(({ d, x, y }, i) => (
        <g key={i}>
          <path d={d} />
          <circle cx={x} cy={y} r="9" className={s.lineRing} />
          <circle cx={x} cy={y} r="4" />
        </g>
      ))}
    </svg>
  );
}
