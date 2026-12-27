import { ArrowUpRight, Lightbulb, Target } from "lucide-react";
import { DISCIPLINES, FILIERE_LABELS } from "@/lib/slides/constants";
import type { SlideOf } from "@/lib/slides/schema";
import { Bar, Figure, Fit, Header, Legend, Point, T, useSlideEnv } from "../parts";
import s from "../slides.module.css";

/** Opening & navigation. */

export function HeroCover({ slide }: { slide: SlideOf<"hero_cover"> }) {
  const { deck, language } = useSlideEnv();
  const { subtitle, chips, visuals } = slide.content;
  return (
    <div className={s.duo} data-media={slide.media_position}>
      <div className={s.duoText}>
        <Fit>
          <div className={s.mid}>
            <p className={s.tags}>
              <span data-main="">{FILIERE_LABELS[deck.filiere][language]}</span>
              <span>{DISCIPLINES[deck.module].label[language]}</span>
            </p>
            <h1 className={s.heroTitle}>
              <T>{slide.title}</T>
            </h1>
            <p className={s.lead}>
              <T>{subtitle}</T>
            </p>
            <ul className={s.chips}>
              {chips.map((chip, i) => (
                <li key={i}>
                  <T>{chip}</T>
                </li>
              ))}
            </ul>
          </div>
        </Fit>
      </div>
      <div className={s.duoFigure}>
        <Figure index={visuals[0].asset_index} />
        <Legend visual={visuals[0]} />
      </div>
    </div>
  );
}

export function SplitCover({ slide }: { slide: SlideOf<"split_cover"> }) {
  const { subtitle, points, visuals } = slide.content;
  return (
    <div className={s.duo} data-media={slide.media_position}>
      <div className={s.duoFigure}>
        <Figure index={visuals[0].asset_index} />
        <Legend visual={visuals[0]} />
      </div>
      <div className={s.duoText}>
        <Fit>
          <div className={s.mid}>
            <Header slide={slide}>
              <p className={s.lead}>
                <T>{subtitle}</T>
              </p>
            </Header>
            <ol className={s.numbered}>
              {points.map((point, i) => (
                <li key={i}>
                  <span aria-hidden="true">{i + 1}</span>
                  <div>
                    <p className={s.cardTitle}>
                      <T>{point.heading}</T>
                    </p>
                    <p className={s.cardText}>
                      <T>{point.text}</T>
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </Fit>
      </div>
    </div>
  );
}

export function SectionDivider({ slide }: { slide: SlideOf<"section_divider"> }) {
  const { labels } = useSlideEnv();
  const { number, subtitle, items } = slide.content;
  return (
    <Fit className={s.divider}>
      <div className={s.dividerNumber}>
        <span>{labels.part}</span>
        <strong>
          <T>{number}</T>
        </strong>
      </div>
      <div className={s.mid}>
        <h2 className={s.heroTitle}>
          <T>{slide.title}</T>
        </h2>
        <p className={s.lead}>
          <T>{subtitle}</T>
        </p>
        <ul className={s.dividerItems}>
          {items.map((item, i) => (
            <li key={i}>
              <ArrowUpRight aria-hidden="true" />
              <T>{item}</T>
            </li>
          ))}
        </ul>
      </div>
    </Fit>
  );
}

export function LearningObjectives({ slide }: { slide: SlideOf<"learning_objectives"> }) {
  const { labels } = useSlideEnv();
  const { items } = slide.content;
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.grid} data-columns={items.length === 3 ? 3 : 2}>
        {items.map((item, i) => (
          <Point key={i} heading={item.heading} text={item.text} className={s.objective}>
            <p className={s.objectiveMark}>
              <Target aria-hidden="true" />
              {labels.objective} {i + 1}
            </p>
          </Point>
        ))}
      </div>
      {slide.takeaway && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
    </Fit>
  );
}
