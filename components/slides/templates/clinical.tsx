import { useState } from "react";
import { Eye, EyeOff, FlaskConical, Lightbulb, Pill, Search, ShieldAlert, Siren, TriangleAlert, UserRound } from "lucide-react";
import type { SlideOf } from "@/lib/slides/schema";
import { Bar, Fit, Header, Point, T, useSlideEnv } from "../parts";
import { SlideTable } from "./comparison";
import s from "../slides.module.css";

/** Clinical, therapeutic, dental, pharmacy. Doses, scores and algorithms are always text, never a picture. */

export function RedFlagAlert({ slide }: { slide: SlideOf<"red_flag_alert"> }) {
  const { labels } = useSlideEnv();
  const { flags, action } = slide.content;
  return (
    <Fit className={s.danger}>
      <div className={s.dangerHead}>
        <span aria-hidden="true">
          <TriangleAlert />
        </span>
        <Header slide={slide} />
      </div>
      <div className={s.grid} data-columns={flags.length === 4 ? 2 : 3}>
        {flags.map((flag, i) => (
          <Point key={i} heading={flag.heading} text={flag.text} className={s.flag} />
        ))}
      </div>
      <Bar icon={Siren} label={labels.actNow} text={action} strong />
    </Fit>
  );
}

export function ProtocolDosageTable({ slide }: { slide: SlideOf<"protocol_dosage_table"> }) {
  const { labels } = useSlideEnv();
  const { columns, rows, caution } = slide.content;
  return (
    <Fit>
      <Header slide={slide} />
      <SlideTable columns={columns} rows={rows} />
      <Bar icon={ShieldAlert} label={labels.caution} text={caution} strong />
    </Fit>
  );
}

export function ScoringCriteriaGrid({ slide }: { slide: SlideOf<"scoring_criteria_grid"> }) {
  const { labels } = useSlideEnv();
  const { score_name, criteria, interpretation } = slide.content;
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.score}>
        <section>
          <p className={s.scoreName}>
            <T>{score_name}</T>
          </p>
          <ul className={s.criteria} data-wide={criteria.length > 6 || undefined}>
            {criteria.map(({ label, points }, i) => (
              <li key={i}>
                <span>
                  <T>{label}</T>
                </span>
                <strong>
                  <T>{points}</T>
                </strong>
              </li>
            ))}
          </ul>
        </section>
        <section className={s.scoreScale}>
          <p className={s.miniLabel}>{labels.interpretation}</p>
          <ol>
            {interpretation.map(({ range, meaning }, i) => (
              <li key={i} style={{ borderColor: `rgb(var(--rgb) / ${(0.25 + (0.65 * (i + 1)) / interpretation.length).toFixed(2)})` }}>
                <strong>
                  <T>{range}</T>
                </strong>
                <span>
                  <T>{meaning}</T>
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
      {slide.takeaway && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
    </Fit>
  );
}

export function ClinicalCaseVignette({ slide }: { slide: SlideOf<"clinical_case_vignette"> }) {
  const { labels, live } = useSlideEnv();
  const { patient, clues, question, answer } = slide.content;
  const [open, setOpen] = useState(false);
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.case}>
        <section className={s.card}>
          <p className={s.miniLabel}>
            <UserRound aria-hidden="true" />
            {labels.patient}
          </p>
          <p className={s.casePatient}>
            <T>{patient}</T>
          </p>
          <p className={s.miniLabel}>
            <Search aria-hidden="true" />
            {labels.clues}
          </p>
          <ul className={s.chips}>
            {clues.map((clue, i) => (
              <li key={i}>
                <T>{clue}</T>
              </li>
            ))}
          </ul>
        </section>
        <section className={s.caseSide}>
          <div className={s.caseQuestion}>
            <p className={s.miniLabel}>{labels.question}</p>
            <p>
              <T>{question}</T>
            </p>
          </div>
          <div className={s.caseAnswer} data-open={open || undefined}>
            <p className={s.miniLabel}>{labels.answer}</p>
            <p aria-hidden={!open}>
              <T>{answer}</T>
            </p>
            <button type="button" className={s.press} tabIndex={live ? undefined : -1} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
              {open ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              {open ? labels.hideAnswer : labels.showAnswer}
            </button>
          </div>
        </section>
      </div>
    </Fit>
  );
}

export function DrugInteractionCard({ slide }: { slide: SlideOf<"drug_interaction_card"> }) {
  const { labels } = useSlideEnv();
  const { drug, drug_class, interactions } = slide.content;
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.drug}>
        <section className={s.drugCard}>
          <span aria-hidden="true">
            <Pill />
          </span>
          <p className={s.drugName}>
            <T>{drug}</T>
          </p>
          <p className={s.cardText}>
            <T>{drug_class}</T>
          </p>
        </section>
        <ul className={s.stack}>
          {interactions.map((interaction, i) => (
            <li key={i} className={s.interaction}>
              <p className={s.cardTitle}>
                <span aria-hidden="true">+</span>
                <T>{interaction.with}</T>
              </p>
              <p>
                <em>{labels.effect}</em>
                <T>{interaction.effect}</T>
              </p>
              <p>
                <em>{labels.toDo}</em>
                <T>{interaction.action}</T>
              </p>
            </li>
          ))}
        </ul>
      </div>
      {slide.takeaway && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
    </Fit>
  );
}

export function GalenicFormulationFlow({ slide }: { slide: SlideOf<"galenic_formulation_flow"> }) {
  const { labels } = useSlideEnv();
  const { form, steps } = slide.content;
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.drug}>
        <section className={s.drugCard}>
          <span aria-hidden="true">
            <FlaskConical />
          </span>
          <p className={s.miniLabel}>{labels.form}</p>
          <p className={s.drugName}>
            <T>{form}</T>
          </p>
        </section>
        <StepRail steps={steps} />
      </div>
      {slide.takeaway && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
    </Fit>
  );
}

function StepRail({ steps }: { steps: { heading: string; text: string }[] }) {
  return (
    <ol className={s.rail}>
      {steps.map((step, i) => (
        <li key={i}>
          <span aria-hidden="true">{i + 1}</span>
          <div>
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
  );
}

/** Eight teeth of each side, from the midline to the third molar: width and depth of each crown. */
const TEETH = [[26, 20], [21, 19], [24, 23], [24, 25], [24, 26], [34, 34], [33, 33], [29, 30]];

export function DentalArchStepProtocol({ slide }: { slide: SlideOf<"dental_arch_step_protocol"> }) {
  const { labels } = useSlideEnv();
  const { site, steps } = slide.content;
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.dental}>
        <section className={s.arch}>
          <Arch />
          <div>
            <p className={s.miniLabel}>{labels.site}</p>
            <p>
              <T>{site}</T>
            </p>
          </div>
        </section>
        <StepRail steps={steps} />
      </div>
      {slide.takeaway && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
    </Fit>
  );
}

/** A dental arch seen from its occlusal side, drawn tooth by tooth along an ellipse. */
function Arch() {
  const [rx, ry] = [94, 168];
  const crowns: Crown[] = [];
  let travelled = 0;
  for (const [width, depth] of TEETH) {
    const angle = angleAt(travelled + width / 2, rx, ry);
    crowns.push({ x: Math.sin(angle) * rx, y: -Math.cos(angle) * ry, turn: (Math.atan2(Math.sin(angle) * ry, Math.cos(angle) * rx) * 180) / Math.PI, width, depth });
    travelled += width + 1.5;
  }
  return (
    <svg viewBox="-116 -182 232 204" aria-hidden="true">
      {crowns.flatMap((crown, i) =>
        [1, -1].map((side) => (
          <rect
            key={`${i}${side}`}
            x={-crown.width / 2}
            y={-crown.depth / 2}
            width={crown.width}
            height={crown.depth}
            rx={i < 3 ? 7 : 10}
            transform={`translate(${(side * crown.x).toFixed(1)} ${crown.y.toFixed(1)}) rotate(${(side * crown.turn).toFixed(1)})`}
          />
        ))
      )}
    </svg>
  );
}

interface Crown {
  x: number;
  y: number;
  turn: number;
  width: number;
  depth: number;
}

/** The angle, from the midline, reached after `length` units along the ellipse. */
function angleAt(length: number, rx: number, ry: number): number {
  let [angle, done] = [0, 0];
  while (done < length && angle < Math.PI / 2 + 0.4) {
    angle += 0.004;
    done += 0.004 * Math.hypot(Math.cos(angle) * rx, Math.sin(angle) * ry);
  }
  return angle;
}
