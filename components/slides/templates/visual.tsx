import { Lightbulb, ScanSearch } from "lucide-react";
import type { SlideOf } from "@/lib/slides/schema";
import { Bar, Callout, Figure, Fit, Header, LeaderLines, Legend, T, useAsset, useCallouts, useSlideEnv } from "../parts";
import s from "../slides.module.css";

/** Dominant illustrations: about half of the slide is the picture, the rest explains it. */

export function SplitBigVisual({ slide }: { slide: SlideOf<"split_big_visual"> }) {
  const { labels } = useSlideEnv();
  const visual = slide.content.visuals[0];
  const callouts = useCallouts(visual);
  return (
    <div className={s.duo} data-media={slide.media_position}>
      <div className={s.duoFigure}>
        <Figure index={visual.asset_index} />
        <Legend visual={visual} />
      </div>
      <div className={s.duoText}>
        <Fit>
          <div className={s.mid}>
            <Header slide={slide} />
            <div className={s.stack}>
              {callouts.map((callout, i) => (
                <Callout key={i} {...callout} />
              ))}
            </div>
            {slide.takeaway && callouts.length < 4 && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
          </div>
        </Fit>
      </div>
      <LeaderLines />
    </div>
  );
}

export function AnnotatedSpotlight({ slide }: { slide: SlideOf<"annotated_spotlight"> }) {
  const visual = slide.content.visuals[0];
  const callouts = useCallouts(visual);
  const item = useAsset(visual.asset_index);
  const half = Math.ceil(callouts.length / 2);
  return (
    <Fit className={s.spotlight}>
      <header className={s.spotlightHead}>
        <h2 className={s.title}>
          <T>{slide.title}</T>
        </h2>
        <p>
          <strong>
            <T>{item.title_anchor}</T>
          </strong>
          <T>{visual.caption}</T>
        </p>
      </header>
      <div className={s.spotlightBody}>
        <div className={s.spotlightSide}>
          {callouts.slice(0, half).map((callout, i) => (
            <Callout key={i} {...callout} />
          ))}
        </div>
        <Figure index={visual.asset_index} />
        <div className={s.spotlightSide}>
          {callouts.slice(half).map((callout, i) => (
            <Callout key={i} {...callout} />
          ))}
        </div>
        <LeaderLines />
      </div>
    </Fit>
  );
}

export function VisualZoomStack({ slide }: { slide: SlideOf<"visual_zoom_stack"> }) {
  const { labels } = useSlideEnv();
  const visual = slide.content.visuals[0];
  const callouts = useCallouts(visual);
  return (
    <div className={s.duo} data-media={slide.media_position}>
      <div className={s.duoFigure}>
        <Figure index={visual.asset_index} />
        <Legend visual={visual} />
      </div>
      <div className={s.duoText}>
        <Fit>
          <div className={s.mid}>
            <Header slide={slide} />
            <ol className={s.zoom}>
              {callouts.map((callout, i) => (
                <li key={i} style={{ marginInlineStart: `calc(${i * 22} * var(--u))` }}>
                  <span className={s.zoomMark} aria-hidden="true">
                    <ScanSearch />
                  </span>
                  <Callout {...callout} />
                </li>
              ))}
            </ol>
            {slide.takeaway && callouts.length < 4 && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
          </div>
        </Fit>
      </div>
      <LeaderLines />
    </div>
  );
}

export function AtlasGallery4({ slide }: { slide: SlideOf<"atlas_gallery_4"> }) {
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.gallery} data-columns={4} data-media={slide.media_position}>
        {slide.content.visuals.map((visual) => (
          <div key={visual.asset_index} className={s.plate}>
            <Figure index={visual.asset_index} small />
            <Legend visual={visual} className={s.plateLegend} />
          </div>
        ))}
      </div>
    </Fit>
  );
}
