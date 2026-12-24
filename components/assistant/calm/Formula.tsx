"use client";

import { createElement, useLayoutEffect, useState, type ReactNode } from "react";
import type { MathNode } from "@/lib/reply-formula";

/**
 * A formula, drawn. The browser does it by itself (MathML) where the device has
 * a mathematical font. Most Android phones have none: there, Chrome leaves the
 * root sign out and QT/√RR reads QT/RR (before 2023 it knew no fraction
 * either). So the page draws it, in its own font.
 */

let browserDraws: boolean | null = null;

/** The answer is kept with the browser's version: the trial has the device's fonts searched, a freeze as a reply's first formula comes in. */
const KEPT_KEY = "medart-draws-math";

function knownAnswer(): boolean | null {
  if (browserDraws === null) {
    try {
      const kept = window.localStorage.getItem(KEPT_KEY);
      if (kept && kept.slice(1) === navigator.userAgent) browserDraws = kept[0] === "1";
    } catch {
      // No storage: tried once per visit.
    }
  }
  return browserDraws;
}

/** Tried once, out of sight: a mathematical font is there, a root takes room for its sign, a fraction has one half above the other. */
function browserDrawsMath(): boolean {
  const known = knownAnswer();
  if (known !== null) return known;
  const trial = document.createElement("div");
  trial.className = "calm-formula";
  trial.style.cssText = "position:absolute;visibility:hidden";
  trial.innerHTML =
    '<b style="font:16px monospace,monospace">iiiMMM</b> <i style="font:16px var(--calm-math-fonts),monospace">iiiMMM</i>' +
    '<math display="block"><msqrt><mi>R</mi></msqrt><mfrac><mi>Q</mi><mi>R</mi></mfrac></math>';
  document.body.appendChild(trial);
  const box = (selector: string) => trial.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
  const mathFont = Math.abs(box("i").width - box("b").width) > 1;
  const rootSign = box("msqrt").width - box("msqrt > mi").width > 4;
  const fraction = box("mfrac > :last-child").top >= box("mfrac > :first-child").bottom - 4;
  const draws = mathFont && rootSign && fraction;
  browserDraws = draws;
  trial.remove();
  try {
    window.localStorage.setItem(KEPT_KEY, `${draws ? 1 : 0}${navigator.userAgent}`);
  } catch {
    // Full or refused: tried again at the next visit.
  }
  return draws;
}

function mathOf(node: MathNode, key: number | string = 0): ReactNode {
  if (node.tag === "mspace") return createElement("mspace", { key, width: node.width });
  return createElement(node.tag, { key }, node.text ?? (node.children ?? []).map((child, index) => mathOf(child, index)));
}

const RELATION = /^[=<>≤≥≠≈∼≃≡∝→←↔⇌⇒]$/;
const OPERATION = /^[+−×·÷±∓∗]$/;
const BRACKET = /^[()[\]{}|]$/;
const FUNCTION = /^(?:log|ln|exp|sin|cos|tan|max|min|lim)$/;
/** A line of the drawn formula, and the size of its powers and indices (.calm-math, .calm-m-small). */
const LINE = 1.2;
const SMALL = 0.68;

/** How many lines high: one, or both halves of a fraction. */
function linesOf(node: MathNode): number {
  const inside = (node.children ?? []).map(linesOf);
  return node.tag === "mfrac" ? inside[0] + inside[1] : Math.max(1, ...inside);
}

/** How many lines it goes above and below the middle: what a bracket around it has to cover, where a power on it goes. */
function reachOf(node: MathNode): number {
  return node.tag === "mfrac" ? Math.max(...(node.children ?? []).map(linesOf)) : Math.max(0.5, ...(node.children ?? []).map(reachOf));
}

/** What stands side by side: signs and functions get their room, brackets the height of what they hold. */
function drawRow(nodes: MathNode[]): ReactNode[] {
  const reach = Math.max(0.5, ...nodes.map(reachOf));
  return nodes.map((node, index) => {
    if (node.tag !== "mo") return draw(node, index);
    const sign = node.text ?? "";
    const before = nodes[index - 1];
    // « −5 », « (−5 », « Ca²⁺ »: the sign of a number or of an ion, not an operation.
    const alone = !before || index === nodes.length - 1 || (before.tag === "mo" && !/^[)\]%°!]$/.test(before.text ?? ""));
    const room = RELATION.test(sign) ? "calm-m-rel" : OPERATION.test(sign) && !alone ? "calm-m-op" : /^[,;:]$/.test(sign) ? "calm-m-stop" : BRACKET.test(sign) ? "calm-m-bracket" : undefined;
    return (
      <span key={index} className={room} style={room === "calm-m-bracket" && reach > 0.5 ? { transform: `scale(1.15, ${(reach * 2.15).toFixed(2)})` } : undefined}>
        {sign}
      </span>
    );
  });
}

function draw(node: MathNode, key: number | string = 0): ReactNode {
  const [first, second, third] = node.children ?? [];
  switch (node.tag) {
    case "mrow":
      return <span key={key}>{drawRow(node.children ?? [])}</span>;
    case "mspace":
      return <span key={key} style={{ display: "inline-block", width: node.width }} />;
    case "mfrac":
      return (
        <span key={key} className="calm-m-frac">
          <span>{draw(first)}</span>
          <span>{draw(second)}</span>
        </span>
      );
    case "msqrt":
    case "mroot":
      return (
        <span key={key}>
          {second && <span className="calm-m-index">{draw(second)}</span>}
          <span className="calm-m-root">
            <svg viewBox="0 0 68 100" preserveAspectRatio="none">
              <path d="M3 63 17 55 36 97 68 0" vectorEffect="non-scaling-stroke" />
            </svg>
            {draw(first)}
          </span>
        </span>
      );
    case "msup":
    case "msub":
    case "msubsup": {
      // Up and down from the line, in em of the small text. On a tall bracket, they go up and down with it.
      const tall = reachOf(first) * LINE;
      const up = tall > 0.6 ? (tall - 0.1) / SMALL : 0.62;
      const down = tall > 0.6 ? (tall - 0.4) / SMALL : 0.3;
      return (
        <span key={key}>
          {draw(first)}
          <span className="calm-m-small" style={{ verticalAlign: `${(node.tag === "msub" ? -down : up).toFixed(2)}em` }}>
            <span>{draw(third ?? second)}</span>
            {third && <span style={{ marginTop: `${(up + down - 1.1).toFixed(2)}em` }}>{draw(second)}</span>}
          </span>
        </span>
      );
    }
    case "mo":
      return <span key={key}>{node.text}</span>;
    default:
      // A letter alone is a quantity: in italics, as the browser sets it.
      return (
        <span key={key} className={node.tag !== "mi" ? undefined : node.text?.length === 1 ? "calm-m-var" : FUNCTION.test(node.text ?? "") ? "calm-m-fn" : undefined}>
          {node.text}
        </span>
      );
  }
}

/** `text` is the same formula on one line: read aloud, and written in a note or a PDF (MessageActions.tsx). */
export function Formula({ formula, text }: { formula: MathNode; text: string }) {
  const [byBrowser, setByBrowser] = useState(() => typeof window !== "undefined" && knownAnswer() === true);
  // Before anything is painted.
  useLayoutEffect(() => setByBrowser(browserDrawsMath()), []);
  if (byBrowser) return createElement("math", { display: "block", "aria-label": text, "data-text": text }, mathOf(formula));
  return (
    <span role="math" aria-label={text} data-text={text} className="calm-math">
      <span aria-hidden="true">{draw(formula)}</span>
    </span>
  );
}
