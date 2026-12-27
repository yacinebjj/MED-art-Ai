import { Lightbulb, Scale } from "lucide-react";
import type { SlideOf, SlideVisual } from "@/lib/slides/schema";
import { Bar, Figure, Fit, Header, Legend, Point, T, cx, useAsset, useCallouts, useSlideEnv } from "../parts";
import s from "../slides.module.css";

/** Comparisons & differentials. */

/** One of two illustrations face to face, crowned by its own explanation sheet. */
function Side({ visual, tag, tone }: { visual: SlideVisual; tag?: string; tone?: "good" | "bad" }) {
  const item = useAsset(visual.asset_index);
  const callouts = useCallouts(visual);
  return (
    <section className={s.side} data-tone={tone}>
      <Figure index={visual.asset_index} small />
      <div className={cx(s.card, s.sideCard)}>
        <p className={s.sideTitle}>
          {tag && <span className={s.sideTag}>{tag}</span>}
          <T>{item.title_anchor}</T>
        </p>
        <p className={s.cardText}>
          <T>{visual.caption}</T>
        </p>
        <ul className={s.traits}>
          {callouts.map(({ name, text }, i) => (
            <li key={i}>
              <strong>
                <T>{name}</T>
              </strong>
              {text && <T>{text}</T>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function DualCompareVisual({ slide }: { slide: SlideOf<"dual_compare_visual"> }) {
  const { labels } = useSlideEnv();
  const { visuals, verdict } = slide.content;
  return (
    <Fit className={s.tight}>
      <Header slide={slide} />
      <div className={s.dual} data-media={slide.media_position}>
        <Side visual={visuals[0]} />
        <span className={s.versus}>{labels.versus}</span>
        <Side visual={visuals[1]} />
      </div>
      <Bar icon={Scale} label={labels.difference} text={verdict} strong />
    </Fit>
  );
}

export function NormalVsPathologic({ slide }: { slide: SlideOf<"normal_vs_pathologic"> }) {
  const { labels } = useSlideEnv();
  const { visuals, verdict } = slide.content;
  return (
    <Fit className={s.tight}>
      <Header slide={slide} />
      <div className={s.dual} data-media={slide.media_position}>
        <Side visual={visuals[0]} tag={labels.normal} tone="good" />
        <span className={s.versus} data-arrow="" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M4 12h15M13 6l6 6-6 6" />
          </svg>
        </span>
        <Side visual={visuals[1]} tag={labels.pathologic} tone="bad" />
      </div>
      <Bar icon={Scale} label={labels.difference} text={verdict} strong />
    </Fit>
  );
}

export function TrioCardsVisual({ slide }: { slide: SlideOf<"trio_cards_visual"> }) {
  const { labels } = useSlideEnv();
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.gallery} data-columns={3} data-media={slide.media_position}>
        {slide.content.visuals.map((visual) => (
          <div key={visual.asset_index} className={s.plate}>
            <Figure index={visual.asset_index} small />
            <Legend visual={visual} className={s.plateLegend} />
          </div>
        ))}
      </div>
      {slide.takeaway && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
    </Fit>
  );
}

export function QuadMatrix2x2({ slide }: { slide: SlideOf<"quad_matrix_2x2"> }) {
  const { axis_x, axis_y, cells } = slide.content;
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.matrix}>
        <span />
        {axis_x.map((label, i) => (
          <p key={i} className={s.axis}>
            <T>{label}</T>
          </p>
        ))}
        {axis_y.map((label, row) => [
          <p key={`axis${row}`} className={s.axis} data-row="">
            <T>{label}</T>
          </p>,
          ...cells.slice(row * 2, row * 2 + 2).map((cell, column) => <Point key={`${row}${column}`} heading={cell.heading} text={cell.text} className={s.matrixCell} />),
        ])}
      </div>
    </Fit>
  );
}

/** Shared by the two table templates. */
export function SlideTable({ columns, rows }: { columns: string[]; rows: string[][] }) {
  return (
    <div className={s.tableBox}>
      <table className={s.table}>
        <thead>
          <tr>
            {columns.map((column, i) => (
              <th key={i} scope="col">
                <T>{column}</T>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row">
                    <T>{cell}</T>
                  </th>
                ) : (
                  <td key={i}>
                    <T>{cell}</T>
                  </td>
                )
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DifferentialTable({ slide }: { slide: SlideOf<"differential_table"> }) {
  const { labels } = useSlideEnv();
  return (
    <Fit>
      <Header slide={slide} />
      <SlideTable {...slide.content} />
      {slide.takeaway && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
    </Fit>
  );
}
