import type { CSSProperties } from "react";
import { ArrowDown, ArrowRight, CircleCheckBig, Lightbulb, RefreshCw } from "lucide-react";
import type { SlideOf } from "@/lib/slides/schema";
import { Bar, Fit, Header, T, useSlideEnv } from "../parts";
import s from "../slides.module.css";

/** Mechanisms, pathophysiology, pharmacology: pure HTML and SVG. */

export function TimelineFlow({ slide }: { slide: SlideOf<"timeline_flow"> }) {
  const { labels } = useSlideEnv();
  const { steps } = slide.content;
  return (
    <Fit>
      <Header slide={slide} />
      <ol className={s.timeline} style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`, "--step": `${Math.round(1168 / steps.length) - 40}px` } as CSSProperties}>
        {steps.map((step, i) => (
          <li key={i}>
            <p className={s.timeLabel}>
              <T>{step.label}</T>
            </p>
            <span className={s.timeNode} aria-hidden="true" />
            <div className={s.card}>
              <p className={s.cardTitle}>
                <T>{step.heading}</T>
              </p>
              <p className={s.cardText}>
                <T>{step.text}</T>
              </p>
            </div>
          </li>
        ))}
      </ol>
      {slide.takeaway && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
    </Fit>
  );
}

export function DecisionTree({ slide }: { slide: SlideOf<"decision_tree"> }) {
  const { root, branches } = slide.content;
  const n = branches.length;
  const middle = (i: number) => ((i + 0.5) / n) * 100;
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.tree}>
        <p className={s.treeRoot}>
          <T>{root}</T>
        </p>
        <svg className={s.treeLines} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M50 0V46" vectorEffect="non-scaling-stroke" />
          <path d={`M${middle(0)} 46H${middle(n - 1)}`} vectorEffect="non-scaling-stroke" />
          {branches.map((_, i) => (
            <path key={i} d={`M${middle(i)} 46V100`} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        <ul className={s.treeBranches} style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {branches.map((branch, i) => (
            <li key={i}>
              <p className={s.treeCondition}>
                <T>{branch.condition}</T>
              </p>
              <div className={s.card}>
                <p className={s.treeResult}>
                  <T>{branch.result}</T>
                </p>
                <ul className={s.ticks}>
                  {branch.actions.map((action, a) => (
                    <li key={a}>
                      <CircleCheckBig aria-hidden="true" />
                      <span>
                        <T>{action}</T>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Fit>
  );
}

export function CycleDiagram({ slide }: { slide: SlideOf<"cycle_diagram"> }) {
  const { center, steps } = slide.content;
  const n = steps.length;
  // Clockwise (its mirror in Arabic): down one side, then up the other.
  const first = Math.ceil(n / 2);
  const after = steps.slice(0, first).map((step, i) => ({ ...step, n: i + 1 }));
  const before = steps.slice(first).map((step, i) => ({ ...step, n: first + i + 1 })).reverse();
  const card = (step: (typeof after)[number]) => (
    <div key={step.n} className={s.card} data-step={step.n}>
      <p className={s.cardTitle}>
        <span className={s.cycleNumber}>{step.n}</span>
        <T>{step.heading}</T>
      </p>
      <p className={s.cardText}>
        <T>{step.text}</T>
      </p>
    </div>
  );
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.cycle}>
        <div className={s.cycleSide}>{before.map(card)}</div>
        <div className={s.cycleRing}>
          <svg viewBox="-110 -110 220 220" aria-hidden="true">
            {steps.map((_, i) => {
              const at = (turn: number) => [Math.sin(turn * 2 * Math.PI) * 88, -Math.cos(turn * 2 * Math.PI) * 88].map((v) => v.toFixed(2));
              const [from, to] = [(i + 0.14) / n, (i + 0.86) / n];
              const [x, y] = at(to);
              return (
                <g key={i}>
                  <path d={`M${at(from).join(" ")}A88 88 0 0 1 ${at(to).join(" ")}`} />
                  <path className={s.cycleHead} d="M-9 -8L3 0L-9 8" transform={`translate(${x} ${y}) rotate(${(to * 360).toFixed(1)})`} />
                </g>
              );
            })}
          </svg>
          <p>
            <RefreshCw aria-hidden="true" />
            <T>{center}</T>
          </p>
          {steps.map((step, i) => (
            <span
              key={i}
              className={s.cycleNode}
              style={{ insetInlineStart: `${50 + Math.sin((i / n) * 2 * Math.PI) * 40}%`, top: `${50 - Math.cos((i / n) * 2 * Math.PI) * 40}%` }}
            >
              {i + 1}
            </span>
          ))}
        </div>
        <div className={s.cycleSide}>{after.map(card)}</div>
      </div>
    </Fit>
  );
}

export function MechanismCascade({ slide }: { slide: SlideOf<"mechanism_cascade"> }) {
  const { labels, rtl } = useSlideEnv();
  const { steps, outcome } = slide.content;
  const perRow = steps.length > 4 ? 3 : steps.length;
  return (
    <Fit>
      <Header slide={slide} />
      <ol className={s.cascade} style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))` }}>
        {steps.map((step, i) => (
          <li key={i} style={{ marginTop: `calc(${(i % perRow) * 16} * var(--u))` }}>
            <div className={s.card}>
              <span className={s.cascadeNumber}>{i + 1}</span>
              <p className={s.cardTitle}>
                <T>{step.heading}</T>
              </p>
              <p className={s.cardText}>
                <T>{step.text}</T>
              </p>
            </div>
            {(i + 1) % perRow !== 0 && i < steps.length - 1 && <ArrowRight className={s.cascadeArrow} data-mirror={rtl || undefined} aria-hidden="true" />}
          </li>
        ))}
      </ol>
      <Bar icon={ArrowDown} label={labels.outcome} text={outcome} strong />
    </Fit>
  );
}

export function PyramidTiers({ slide }: { slide: SlideOf<"pyramid_tiers"> }) {
  const { labels } = useSlideEnv();
  const { tiers } = slide.content;
  const n = tiers.length;
  return (
    <Fit>
      <Header slide={slide} />
      <ol className={s.pyramid}>
        {tiers.map((tier, i) => {
          const half = (level: number) => 6 + (level / n) * 44;
          return (
            <li key={i}>
              <div aria-hidden="true">
                <svg viewBox="0 0 100 100" preserveAspectRatio="none">
                  <path d={`M${50 - half(i)} 0H${50 + half(i)}L${50 + half(i + 1)} 94H${50 - half(i + 1)}Z`} fillOpacity={(0.92 - (i / n) * 0.76).toFixed(2)} />
                </svg>
                <span className={s.tierNumber}>{i + 1}</span>
              </div>
              <div>
                <p className={s.cardTitle}>
                  <T>{tier.heading}</T>
                </p>
                <p className={s.cardText}>
                  <T>{tier.text}</T>
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      {slide.takeaway && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
    </Fit>
  );
}
