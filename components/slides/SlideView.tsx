"use client";

import { Component, memo, useEffect, useMemo, useReducer, type ComponentType, type CSSProperties, type ReactNode } from "react";
import { WATERMARK_LOGO_SRC } from "@/lib/infographic-watermark";
import { ACCENT_PALETTES } from "@/lib/slides/constants";
import { SLIDE_LABELS } from "@/lib/slides/labels";
import type { Slide, SlidesDeck } from "@/lib/slides/schema";
import type { SlideAsset } from "@/lib/slides/types";
import { Fit, SlideEnvProvider, T, type SlideEnv } from "./parts";
import { TEMPLATE_COMPONENTS } from "./registry";
import s from "./slides.module.css";

/** Texts are measured to fit their slide: measured again when the font they are written in arrives. */
function useFonts(): void {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    let present = true;
    if (fonts.status === "loading") fonts.ready.then(() => present && again()).catch(() => undefined);
    fonts.addEventListener?.("loadingdone", again);
    return () => {
      present = false;
      fonts.removeEventListener?.("loadingdone", again);
    };
  }, []);
}

/** One slide of a deck, 1280 × 720, under the MedArt AI mark. Everything is HTML, CSS and SVG but the illustrations. */
export const SlideView = memo(function SlideView({
  deck,
  index,
  images,
  live = true,
  urgent = false,
  onImageError,
}: {
  deck: SlidesDeck;
  index: number;
  images: readonly (SlideAsset | null)[];
  live?: boolean;
  /** On screen, not waiting behind it: its pictures are loaded first. */
  urgent?: boolean;
  onImageError?: () => void;
}) {
  useFonts();
  const slide = deck.slides[index];
  const Template = TEMPLATE_COMPONENTS[slide.template] as ComponentType<{ slide: Slide }>;
  const rtl = deck.direction === "rtl";
  const env = useMemo<SlideEnv>(
    () => ({ deck, language: deck.language, rtl, labels: SLIDE_LABELS[deck.language], images, live, urgent, onImageError }),
    [deck, rtl, images, live, urgent, onImageError]
  );
  const { accent, soft, rgb } = ACCENT_PALETTES[deck.accent_palette];
  return (
    <SlideEnvProvider value={env}>
      <article
        className={s.slide}
        dir={deck.direction}
        lang={deck.language}
        aria-label={slide.title}
        data-template={slide.template}
        data-surface={slide.surface_style}
        style={{ "--accent": accent, "--soft": soft, "--rgb": rgb } as CSSProperties}
      >
        <span aria-hidden="true" className={s.glow} />
        <svg aria-hidden="true" className={s.diagonal} viewBox="0 0 1280 720">
          <text x="640" y="400" textAnchor="middle" transform="rotate(-24 640 360)">
            MedArt AI
          </text>
        </svg>
        <div className={s.content}>
          <SlideBoundary key={slide.id} fallback={<PlainSlide slide={slide} />}>
            <Template slide={slide} />
          </SlideBoundary>
        </div>
        <footer className={s.footer}>
          <p className={s.folio}>
            <strong>{index + 1}</strong>
            <span>
              <T>{deck.title}</T>
            </span>
          </p>
          <Watermark />
        </footer>
      </article>
    </SlideEnvProvider>
  );
});

/** The official mark: the app's own logo and the site, never baked into a generated picture. It lies under the pen. */
function Watermark() {
  return (
    <p className={s.watermark} dir="ltr" data-watermark="">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={WATERMARK_LOGO_SRC} alt="" width={26} height={26} draggable={false} />
      <span>MedArt AI • medartai.com</span>
    </p>
  );
}

/** A slide that could not be drawn never takes the deck with it: its words stay readable. */
function PlainSlide({ slide }: { slide: Slide }) {
  return (
    <Fit>
      <div className={s.mid}>
        <h2 className={s.heroTitle}>
          <T>{slide.title}</T>
        </h2>
        <p className={s.lead}>
          <T>{slide.takeaway || slide.notes}</T>
        </p>
      </div>
    </Fit>
  );
}

class SlideBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("[slides]", error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
