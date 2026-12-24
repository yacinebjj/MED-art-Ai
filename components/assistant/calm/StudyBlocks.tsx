"use client";

import { Children, createContext, createElement, memo, useContext, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AlertTriangle, Check, Layers, Lightbulb, ListChecks, Pill, Scale, X } from "@/components/assistant/CopilotIcons";
import { latexToText } from "@/lib/assistant-markdown";
import { haptic } from "@/lib/haptics";
import { calculatorFor, readFormula } from "@/lib/reply-formula";
import type { QuizQuestion } from "@/lib/reply-quiz";
import { keepThresholds, plainStart } from "@/lib/thresholds";
import { Fold } from "@/components/assistant/calm/Fold";
import { Formula } from "@/components/assistant/calm/Formula";
import { CanAskContext, useCalmReply } from "@/components/assistant/calm/reply-context";
import type { CalloutTone } from "@/components/assistant/calm/reply-plugins";

/**
 * The pieces a reply becomes a study page with: section titles that can be
 * revised, traps and red flags, tables whose values can be hidden, formulas a
 * student can try, questions they can answer. Everything here that is a
 * control, not content, carries data-ui: it is left out of what is copied
 * into a note or a PDF (MessageActions).
 */

// --- Section titles -----------------------------------------------------------

const NUMBERING = /^\s*(?:(?:étape|etape|step|الخطوة)\s*)?\d{1,2}\s*[.):—–-]\s*/i;

/** A quiz's correction, a conclusion: titles that name no subject to be questioned on. */
const NO_SUBJECT = /^(?:corrections?|corrigés?|réponses?|conclusion|answers?(?: key)?|corrected answers|التصحيح|تصحيح|الإجابات|الأجوبة|الخلاصة)$/i;

export function SectionTitle({ level, dir, style, title, children }: { level: 1 | 2 | 3; dir?: string; style?: CSSProperties; title: string; children: ReactNode }) {
  const { words, onAsk, settled } = useCalmReply();
  const [open, setOpen] = useState(false);
  const subject = title.replace(NUMBERING, "").replace(/\s+/g, " ").replace(/[\s:]+$/, "").trim();
  const ask = (kind: "mcq" | "flashcards") => {
    haptic();
    setOpen(false);
    onAsk(kind === "mcq" ? words.askQcm(subject) : words.askCards(subject), kind);
  };
  return (
    <>
      {createElement(`h${level}`, { dir, style }, [
        NO_SUBJECT.test(subject) ? null : (
          <button
            key="review"
            type="button"
            data-ui=""
            className="calm-review"
            aria-expanded={open}
            aria-label={`${words.review} : ${subject}`}
            tabIndex={settled ? undefined : -1}
            onClick={() => setOpen((value) => !value)}
          >
            {words.review}
          </button>
        ),
        // One list with the button, keyed: a title of one word (« 4. ») must not be built again when its second one arrives.
        ...Children.toArray(children),
      ])}
      <Fold control open={open} dir={dir}>
        <ReviewChips onAsk={ask} />
      </Fold>
    </>
  );
}

function ReviewChips({ onAsk }: { onAsk: (kind: "mcq" | "flashcards") => void }) {
  const { words } = useCalmReply();
  const canAsk = useContext(CanAskContext);
  return (
    <div className="calm-chips">
      <button type="button" className="calm-chip" disabled={!canAsk} onClick={() => onAsk("mcq")}>
        <ListChecks />
        {words.reviewQcm}
      </button>
      <button type="button" className="calm-chip" disabled={!canAsk} onClick={() => onAsk("flashcards")}>
        <Layers />
        {words.reviewCards}
      </button>
    </div>
  );
}

// --- Traps and red flags --------------------------------------------------------

const CalloutContext = createContext<{ tone: CalloutTone; text: string }>({ tone: "note", text: "" });

/** « > ✅ **Réponse** — … »: only what is named an answer waits. « ✅ À retenir » is there to be read. */
const WAITING_ANSWER = /^\W*(?:r[ée]ponses?|corrections?|corrigés?|solutions?|answers?|الجواب|جواب|الإجابة|التصحيح|الحل)/i;

export function Callout({ tone, dir, style, text, children }: { tone: CalloutTone; dir?: string; style?: CSSProperties; text: string; children: ReactNode }) {
  const value = useMemo(() => ({ tone, text }), [tone, text]);
  const { words } = useCalmReply();
  const [shown, setShown] = useState(false);
  const callout = (
    <CalloutContext.Provider value={value}>
      <blockquote dir={dir} style={style} className="calm-call" data-tone={tone}>
        {children}
      </blockquote>
    </CalloutContext.Provider>
  );
  // An answer waits for the student's own: one tap shows it. Unseen, it is still there for a note or a PDF (replyHtml, MessageActions.tsx).
  if (tone === "answer" && !shown && WAITING_ANSWER.test(text)) {
    return (
      <>
        <p data-ui="" dir={dir} style={style}>
          <button type="button" className="calm-chip" onClick={() => setShown(true)}>
            {words.showAnswer}
          </button>
        </p>
        <div hidden data-note="">
          {callout}
        </div>
      </>
    );
  }
  return callout;
}

const CALLOUT_ICONS = { urgent: AlertTriangle, trap: Lightbulb, answer: Check, drug: Pill, compare: Scale, note: Lightbulb } as const;

export function CalloutTitle({ children }: { children: ReactNode }) {
  const { tone, text } = useContext(CalloutContext);
  const Icon = CALLOUT_ICONS[tone];
  return (
    <div className="calm-call-t">
      <Icon />
      <span>{children}</span>
      {tone === "trap" && <KeepTrap text={text} />}
    </div>
  );
}

function KeepTrap({ text }: { text: string }) {
  const { words, onKeep, settled } = useCalmReply();
  const [state, setState] = useState<"idle" | "saving" | "kept">("idle");
  return (
    <button
      type="button"
      data-ui=""
      className="calm-keep"
      disabled={state !== "idle"}
      aria-label={state === "kept" ? words.kept : `${words.keep} (${words.trapsTitle})`}
      tabIndex={settled ? undefined : -1}
      onClick={() => {
        haptic();
        setState("saving");
        void onKeep(text).then((saved) => setState(saved ? "kept" : "idle"));
      }}
    >
      {state === "kept" && <Check />}
      {state === "kept" ? words.kept : words.keep}
    </button>
  );
}

// --- Tables -----------------------------------------------------------------------

const CoverContext = createContext<{ covered: boolean; round: number }>({ covered: false, round: 0 });

/**
 * A table read on a phone: the first column stays, the rest slides under it,
 * and what continues past the edge fades out. Its values can be hidden, to be
 * recalled before they are seen again; flashcards start hidden.
 */
export function StudyTable({ widths, cards, plan, dir, children }: { widths: number[]; cards: boolean; plan: boolean; dir?: string; children: ReactNode }) {
  const { words, settled } = useCalmReply();
  const frame = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [cover, setCover] = useState({ covered: cards, round: 0 });
  const columns = widths.length;
  const total = widths.reduce((sum, width) => sum + width, 0);
  // Two columns always share the screen; three may be squeezed a little; from four, the table slides.
  const least = columns <= 2 ? undefined : `${(total * (columns === 3 ? 0.9 : 1)).toFixed(2)}rem`;

  useEffect(() => {
    const box = scroller.current;
    const outer = frame.current;
    if (!box || !outer) return;
    // Written on the element, not in React's state: it changes while a finger is moving the table.
    const measure = () => {
      const hidden = box.scrollWidth - box.clientWidth;
      const moved = Math.abs(box.scrollLeft);
      outer.toggleAttribute("data-moved", moved > 1);
      outer.toggleAttribute("data-more", hidden - moved > 1);
      if (hidden > 1) box.tabIndex = 0;
      else box.removeAttribute("tabindex");
    };
    box.addEventListener("scroll", measure, { passive: true });
    // It reports once as it starts, when the page has been laid out: measuring here too would lay it out twice.
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => {
      box.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, []);

  return (
    <CoverContext.Provider value={cover}>
      <div ref={frame} dir={dir} className="calm-table">
        <div ref={scroller} className="calm-table-x">
          <table data-cards={cards ? "" : undefined} style={{ minWidth: least }}>
            <colgroup>
              {widths.map((width, column) => (
                <col key={column} style={{ width: `${cards ? 50 : Math.round((width / total) * 1000) / 10}%` }} />
              ))}
            </colgroup>
            {children}
          </table>
        </div>
        {columns > 1 && !plan && (
          <button
            type="button"
            data-ui=""
            className="calm-table-tool"
            tabIndex={settled ? undefined : -1}
            onClick={() => {
              haptic();
              setCover((previous) => ({ covered: !previous.covered, round: previous.round + 1 }));
            }}
          >
            {cover.covered ? words.showValues : cards ? words.hideCards : words.hideValues}
          </button>
        )}
      </div>
    </CoverContext.Provider>
  );
}

export function StudyCell({ column, dir, children }: { column: number; dir?: string; children: ReactNode }) {
  const { covered, round } = useContext(CoverContext);
  if (!covered || column === 0) return <td dir={dir}>{children}</td>;
  return (
    <td dir={dir} className="calm-covered-cell">
      <CoveredValue key={round}>{children}</CoveredValue>
    </td>
  );
}

function CoveredValue({ children }: { children: ReactNode }) {
  const { words } = useCalmReply();
  const [open, setOpen] = useState(false);
  if (open) return <span className="calm-uncovered">{children}</span>;
  return (
    <button
      type="button"
      data-cover=""
      className="calm-cover"
      aria-label={words.showOne}
      onClick={() => {
        haptic();
        setOpen(true);
      }}
    >
      {children}
    </button>
  );
}

// --- Formulas ----------------------------------------------------------------------

export const FormulaCard = memo(function FormulaCard({ latex, style }: { latex: string; style?: CSSProperties }) {
  const { words, settled } = useCalmReply();
  const formula = useMemo(() => readFormula(latex), [latex]);
  const [open, setOpen] = useState(false);
  const calculator = calculatorFor(latex);
  const text = useMemo(() => latexToText(latex), [latex]);
  return (
    <div className="calm-formula" style={style}>
      <div dir="ltr" className="calm-formula-x">
        {formula ? <Formula formula={formula} text={text} /> : <div className="calm-formula-text">{text}</div>}
      </div>
      {calculator && (
        <div data-ui="">
          <button type="button" className="calm-formula-tool" aria-expanded={open} disabled={!settled} onClick={() => setOpen((value) => !value)}>
            {open ? words.closeCalc : words.tryValues}
          </button>
          <Fold open={open}>{calculator === "bazett" && <Bazett />}</Fold>
        </div>
      )}
    </div>
  );
});

function Slider({ label, unit, value, min, max, step, onChange }: { label: string; unit: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>
        {label}
        <output htmlFor={id}>
          <bdi dir="ltr">
            {value}
            {"\u00a0"}
            {unit}
          </bdi>
        </output>
      </label>
      <input
        id={id}
        dir="ltr"
        type="range"
        className="calm-range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={`${value} ${unit}`}
        style={{ "--p": `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

/** QTc = QT / √RR, with RR = 60 / heart rate. Same thresholds as the reply's own table. */
function Bazett() {
  const { words } = useCalmReply();
  const [qt, setQt] = useState(380);
  const [rate, setRate] = useState(100);
  const corrected = Math.round(qt / Math.sqrt(60 / rate));
  const verdict =
    corrected > 500 ? words.bazettHigh : corrected > 460 ? words.bazettLong : corrected > 450 ? words.bazettBetween : corrected < 340 ? words.bazettShort : words.bazettNormal;
  return (
    <div className="calm-calc">
      <div className="calm-calc-in">
        <Slider label={words.qtMeasured} unit="ms" value={qt} min={280} max={600} step={5} onChange={setQt} />
        <Slider label={words.heartRate} unit="/min" value={rate} min={40} max={160} step={1} onChange={setRate} />
      </div>
      <p className="calm-calc-out">
        <bdi dir="ltr" className="calm-num">
          QTc&nbsp;=&nbsp;<output style={{ fontWeight: 600 }}>{corrected}&nbsp;ms</output>
        </bdi>
      </p>
      <p>{verdict}</p>
    </div>
  );
}

// --- Questions with choices ------------------------------------------------------------

export interface QuizState {
  chosen: Record<number, string>;
  choose: (question: number, letter: string) => void;
}

export function QuizChoices({ question, state, render }: { question: QuizQuestion; state: QuizState; render: (markdown: string) => ReactNode }) {
  const { words } = useCalmReply();
  const chosen = state.chosen[question.index];
  const known = question.answer !== null;
  const done = chosen !== undefined && known;
  return (
    <>
      <div className="calm-options">
        {question.options.map((option) => {
          const mark = done ? (option.letter === question.answer ? "right" : option.letter === chosen ? "wrong" : "rest") : chosen === option.letter ? "chosen" : undefined;
          return (
            <button
              key={option.letter}
              type="button"
              className="calm-option"
              data-mark={mark}
              aria-pressed={chosen === option.letter}
              disabled={done}
              onClick={() => {
                haptic();
                state.choose(question.index, option.letter);
              }}
            >
              <b>{option.letter}</b>
              <span dir="auto">{render(plainStart(option.text))}</span>
              {mark === "right" ? <Check /> : mark === "wrong" ? <X /> : <span />}
            </button>
          );
        })}
      </div>
      {done && (
        <div data-ui="" className="calm-call calm-uncovered" data-tone={chosen === question.answer ? "answer" : "note"} role="status">
          <div className="calm-call-t">{words.rightAnswer(question.answer ?? "")}</div>
          {question.why && <div className="calm-why">{render(keepThresholds(question.why))}</div>}
        </div>
      )}
    </>
  );
}
