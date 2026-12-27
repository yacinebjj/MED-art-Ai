import { useState } from "react";
import { Check, CheckCheck, Lightbulb, RotateCcw, X } from "lucide-react";
import type { SlideOf } from "@/lib/slides/schema";
import { Bar, Fit, Header, Point, T, useSlideEnv } from "../parts";
import s from "../slides.module.css";

/** Memory & self-assessment. */

export function KeyTakeawaysGrid({ slide }: { slide: SlideOf<"key_takeaways_grid"> }) {
  const { labels } = useSlideEnv();
  const { items } = slide.content;
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.grid} data-columns={items.length === 4 ? 2 : 3}>
        {items.map((item, i) => (
          <Point key={i} heading={item.heading} text={item.text} className={s.takeaway}>
            <span className={s.takeawayNumber} aria-hidden="true">
              {String(i + 1).padStart(2, "0")}
            </span>
          </Point>
        ))}
      </div>
      {slide.takeaway && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
    </Fit>
  );
}

const LETTERS = "ABCDE";

export function MiniQcmCheck({ slide }: { slide: SlideOf<"mini_qcm_check"> }) {
  const { labels, live } = useSlideEnv();
  const { question, options, correct, explanation } = slide.content;
  const [chosen, setChosen] = useState<number[]>([]);
  const [checked, setChecked] = useState(false);
  const right = chosen.length === correct.length && chosen.every((n) => correct.includes(n));
  const toggle = (n: number) => setChosen((current) => (current.includes(n) ? current.filter((k) => k !== n) : [...current, n]));
  return (
    <Fit>
      <Header slide={slide} />
      <p className={s.question}>
        <T>{question}</T>
      </p>
      <div className={s.options}>
        {options.map((option, i) => {
          const n = i + 1;
          const picked = chosen.includes(n);
          const state = checked ? (correct.includes(n) ? "right" : picked ? "wrong" : undefined) : undefined;
          return (
            <button key={i} type="button" role="checkbox" aria-checked={picked} disabled={checked} tabIndex={live ? undefined : -1} data-state={state} onClick={() => toggle(n)}>
              <span aria-hidden="true">{state === "right" ? <Check /> : state === "wrong" ? <X /> : LETTERS[i]}</span>
              <T>{option}</T>
            </button>
          );
        })}
      </div>
      <div className={s.verdict} data-state={checked ? (right ? "right" : "wrong") : undefined}>
        <p aria-hidden={!checked} aria-live="polite">
          <strong>{right ? labels.right : labels.wrong}</strong>
          <T>{explanation}</T>
        </p>
        <button
          type="button"
          className={s.press}
          tabIndex={live ? undefined : -1}
          disabled={!checked && chosen.length === 0}
          onClick={() => {
            if (checked) setChosen([]);
            setChecked((value) => !value);
          }}
        >
          {checked ? <RotateCcw aria-hidden="true" /> : <CheckCheck aria-hidden="true" />}
          {checked ? labels.retry : labels.check}
        </button>
      </div>
    </Fit>
  );
}

export function MnemonicAnchor({ slide }: { slide: SlideOf<"mnemonic_anchor"> }) {
  const { labels } = useSlideEnv();
  const { word, letters } = slide.content;
  return (
    <Fit>
      <Header slide={slide} />
      <div className={s.mnemonic}>
        <section>
          <p className={s.miniLabel}>{labels.mnemonic}</p>
          <p className={s.mnemonicWord}>
            <T>{word}</T>
          </p>
        </section>
        <ul data-wide={letters.length > 5 || undefined}>
          {letters.map(({ letter, meaning }, i) => (
            <li key={i}>
              <strong>
                <T>{letter}</T>
              </strong>
              <span>
                <T>{meaning}</T>
              </span>
            </li>
          ))}
        </ul>
      </div>
      {slide.takeaway && <Bar icon={Lightbulb} label={labels.keyPoint} text={slide.takeaway} />}
    </Fit>
  );
}
