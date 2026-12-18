/**
 * MedArt curves — the classic graphs of physiology and pharmacology, drawn
 * from their equations, never from a model's hand: Hill for haemoglobin,
 * Frank–Starling, the pressure–volume loop, flow–volume and volume–time
 * spirometry, the cardiac and neuronal action potentials, dose–response and
 * therapeutic index, pharmacokinetics (IV, oral, repeated dosing),
 * Michaelis–Menten and Lineweaver–Burk, the oral glucose tolerance test,
 * cardiac markers, the renal titration of glucose — or the model's own points.
 *
 * The Copilot names the curve and what to compare ({"type":"graph",
 * "model":"oxyhemoglobin","variants":["right"]}); every value, shift, phase
 * and threshold drawn here is computed, so a P50, a CE50 or a VEMS read on
 * the figure is the true one.
 */

import { SCHEMA_FONT, clamp, clean, esc, frame, haloText, n, pathOf, simplify, smoothstep, wrap, type DrawOptions, type Drawing, type Lang, type Measure } from "./kit";

export type GraphModel =
  | "oxyhemoglobin"
  | "action-potential"
  | "frank-starling"
  | "pv-loop"
  | "flow-volume"
  | "spirometry"
  | "dose-response"
  | "therapeutic-index"
  | "pharmacokinetics"
  | "michaelis-menten"
  | "lineweaver-burk"
  | "glucose-tolerance"
  | "cardiac-markers"
  | "renal-glucose"
  | "custom";

type Tone = "blue" | "red" | "green" | "amber" | "violet" | "slate" | "teal" | "rose" | "orange";

interface CustomSeries {
  label: string;
  points: [number, number][];
}

export interface GraphSpec {
  type: "graph";
  model: GraphModel;
  title: string;
  note: string;
  lang: Lang;
  variants: string[];
  /** The curve's name and title, lowercased: what a variant may also be read from ("potentiel d'action neuronal"). */
  hint: string;
  custom: { x: string; y: string; series: CustomSeries[] };
}

// --- Parsing ----------------------------------------------------------------------------------

const MODEL_WORDS: [GraphModel, RegExp][] = [
  ["lineweaver-burk", /lineweaver|double.?r[eé]ciproque|double.?reciprocal/],
  ["michaelis-menten", /michaelis|enzym|cin[eé]tique enzym/],
  ["oxyhemoglobin", /oxyh|dissociation|barcroft|sao2|h[eé]moglobine|hemoglobin|bohr|o2/],
  ["frank-starling", /starling/],
  ["pv-loop", /pression.?volume|pressure.?volume|boucle|pv.?loop|^pv$/],
  ["flow-volume", /d[eé]bit.?volume|flow.?volume/],
  ["spirometry", /spirom|volume.?temps|volume.?time|vems|fev1/],
  ["therapeutic-index", /index|indice|th[eé]rapeutique|therapeutic|toxic/],
  ["dose-response", /dose|r[eé]ponse|response|agonist|antagon|ce50|ec50/],
  ["pharmacokinetics", /pharmacocin|pharmacokin|concentration|demi.?vie|half.?life|t½|plasma/],
  ["glucose-tolerance", /hgpo|ogtt|tol[eé]rance|tolerance|provoqu/],
  ["cardiac-markers", /marqueur|marker|troponin|ck.?mb|myoglobin/],
  ["renal-glucose", /titration|r[eé]nal|renal|seuil|glycosurie|tm\b/],
  ["action-potential", /potentiel|action|^pa\b|^ap\b|neuron|pacemaker|sinusal|ventricul/],
];

function words(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => (typeof item === "string" ? item.toLowerCase().trim() : "")).filter(Boolean);
  return typeof value === "string" ? value.toLowerCase().split(/[,;+|]/).map((word) => word.trim()).filter(Boolean) : [];
}

function finite(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" ? parseFloat(value.replace(",", ".")) : NaN;
  return Number.isFinite(number) ? number : null;
}

/** The curve a block asks for, normalized and bounded (the record is the block's JSON object, its type a graph). */
export function parseGraph(record: Record<string, unknown>): GraphSpec | null {
  const lang: Lang = /^en/i.test(String(record.lang ?? "")) ? "en" : "fr";
  const word = `${String(record.model ?? record.curve ?? record.courbe ?? record.name ?? "")} ${String(record.variant ?? "")}`.toLowerCase();
  const titleWord = String(record.title ?? "").toLowerCase();
  let model: GraphModel | null = null;
  for (const [name, pattern] of MODEL_WORDS) {
    if (pattern.test(word)) {
      model = name;
      break;
    }
  }
  const series: CustomSeries[] = [];
  const rawSeries = Array.isArray(record.series) ? record.series : Array.isArray(record.curves) ? record.curves : [];
  for (const raw of rawSeries.slice(0, 4)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const item = raw as Record<string, unknown>;
    const points: [number, number][] = [];
    for (const point of Array.isArray(item.points) ? item.points.slice(0, 60) : []) {
      const x = Array.isArray(point) ? finite(point[0]) : point && typeof point === "object" ? finite((point as Record<string, unknown>).x) : null;
      const y = Array.isArray(point) ? finite(point[1]) : point && typeof point === "object" ? finite((point as Record<string, unknown>).y) : null;
      if (x !== null && y !== null) points.push([x, y]);
    }
    points.sort((a, b) => a[0] - b[0]);
    if (points.length >= 2) series.push({ label: clean(item.label ?? item.name, 40), points });
  }
  if (!model) {
    if (series.length) model = "custom";
    else for (const [name, pattern] of MODEL_WORDS) if (pattern.test(titleWord)) {
      model = name;
      break;
    }
  }
  if (!model || (model === "custom" && !series.length)) return null;
  const axes = record.axes && typeof record.axes === "object" && !Array.isArray(record.axes) ? (record.axes as Record<string, unknown>) : {};
  const axisLabel = (value: unknown) => clean(value && typeof value === "object" ? (value as Record<string, unknown>).label : value, 60);
  return {
    type: "graph",
    model,
    title: clean(record.title, 110) || "Courbe",
    note: clean(record.note, 220),
    lang,
    variants: [...words(record.variants), ...words(record.compare), ...words(record.show), ...words(record.variant), ...words(record.curves && !Array.isArray(record.curves) ? record.curves : "")].slice(0, 8),
    hint: `${word} ${titleWord}`,
    custom: { x: axisLabel(record.xLabel ?? axes.x), y: axisLabel(record.yLabel ?? axes.y), series },
  };
}

const EYEBROWS: Record<GraphModel, [string, string]> = {
  oxyhemoglobin: ["Courbe physiologique", "Physiology curve"],
  "action-potential": ["Électrophysiologie", "Electrophysiology"],
  "frank-starling": ["Physiologie cardiaque", "Cardiac physiology"],
  "pv-loop": ["Physiologie cardiaque", "Cardiac physiology"],
  "flow-volume": ["Explorations respiratoires", "Lung function"],
  spirometry: ["Explorations respiratoires", "Lung function"],
  "dose-response": ["Pharmacologie", "Pharmacology"],
  "therapeutic-index": ["Pharmacologie", "Pharmacology"],
  pharmacokinetics: ["Pharmacocinétique", "Pharmacokinetics"],
  "michaelis-menten": ["Enzymologie", "Enzymology"],
  "lineweaver-burk": ["Enzymologie", "Enzymology"],
  "glucose-tolerance": ["Biologie clinique", "Clinical biochemistry"],
  "cardiac-markers": ["Biologie clinique", "Clinical biochemistry"],
  "renal-glucose": ["Physiologie rénale", "Renal physiology"],
  custom: ["Courbe", "Graph"],
};

export function graphEyebrow(spec: GraphSpec): string {
  return EYEBROWS[spec.model][spec.lang === "en" ? 1 : 0];
}

// --- The plot ---------------------------------------------------------------------------------

interface Axis {
  min: number;
  max: number;
  label: string;
  ticks: number[];
  log?: boolean;
  tick?: (value: number) => string;
}

interface Series {
  points: [number, number][];
  tone: Tone;
  label?: string;
  width?: number;
  dash?: boolean;
  fill?: number;
}

interface Plot {
  x: Axis;
  y: Axis;
  series: Series[];
  bands?: { y0: number; y1: number; label: string; tone: Tone }[];
  rules?: { x?: number; y?: number; from?: number; to?: number; label?: string; tone: Tone; start?: boolean }[];
  bars?: { x0: number; x1: number; y: number; label: string; tone: Tone }[];
  arrows?: { x0: number; y0: number; x1: number; y1: number; label?: string; place?: Place; tone: Tone }[];
  dots?: { x: number; y: number; label?: string; place?: Place; tone: Tone }[];
  badges?: { x: number; y: number; dx?: number; dy?: number; text: string; tone: Tone }[];
  notes?: { x: number; y: number; text: string; place?: Place; tone?: Tone }[];
  keys?: { mark: string; tone: Tone; text: string }[];
  readout?: string[];
  legend?: boolean;
}

type Place = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

interface Colors {
  bg: string;
  panel: string;
  ink: string;
  muted: string;
  faint: string;
  grid: string;
  axis: string;
  tones: Record<Tone, string>;
}

const LIGHT: Colors = {
  bg: "#ffffff",
  panel: "#f8fafc",
  ink: "#0f172a",
  muted: "#475569",
  faint: "#94a3b8",
  grid: "#e2e8f0",
  axis: "#64748b",
  tones: { blue: "#2563eb", red: "#dc2626", green: "#059669", amber: "#d97706", violet: "#7c3aed", slate: "#64748b", teal: "#0d9488", rose: "#e11d48", orange: "#ea580c" },
};

const DARK: Colors = {
  bg: "#14171c",
  panel: "#191d24",
  ink: "#f1f5f9",
  muted: "#a3acbb",
  faint: "#64748b",
  grid: "#262c36",
  axis: "#7b8698",
  tones: { blue: "#60a5fa", red: "#f87171", green: "#34d399", amber: "#fbbf24", violet: "#a78bfa", slate: "#94a3b8", teal: "#2dd4bf", rose: "#fb7185", orange: "#fb923c" },
};

const SUPERSCRIPT: Record<string, string> = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };

/** A number as the student reads it: a decimal comma in French, a true minus sign. */
export function num(value: number, en: boolean, digits = 2): string {
  const factor = Math.pow(10, digits);
  const text = String(Math.round(value * factor) / factor).replace("-", "−");
  return en ? text : text.replace(".", ",");
}

function power(value: number): string {
  const exponent = String(Math.round(Math.log10(value)));
  return `10${exponent
    .split("")
    .map((char) => SUPERSCRIPT[char] ?? char)
    .join("")}`;
}

const PLACES: Record<Place, [number, number, "start" | "middle" | "end"]> = {
  n: [0, -13, "middle"],
  s: [0, 14, "middle"],
  e: [9, 0, "start"],
  w: [-9, 0, "end"],
  ne: [7, -11, "start"],
  nw: [-7, -11, "end"],
  se: [7, 12, "start"],
  sw: [-7, 12, "end"],
};

function drawPlot(plot: Plot, width: number, colors: Colors, measure: Measure, en: boolean): { body: string; defs: string; height: number } {
  const W = width;
  const pad = W >= 480 ? 16 : 10;
  const tone = (name: Tone) => colors.tones[name];
  const tickText = (axis: Axis, value: number) => (axis.tick ? axis.tick(value) : axis.log ? power(value) : num(value, en));
  let body = "";
  let y = 12;

  // Legend: one swatch per named curve, wrapped in rows.
  const named = plot.legend === false ? [] : plot.series.filter((series) => series.label);
  if (named.length) {
    let x = pad;
    for (const series of named) {
      const label = series.label ?? "";
      const w = 22 + measure(label, 12, 600) * 1.04;
      if (x + w > W - pad && x > pad) {
        x = pad;
        y += 20;
      }
      body += `<path d="M${n(x)} ${n(y + 8)}H${n(x + 16)}" stroke="${tone(series.tone)}" stroke-width="3" stroke-linecap="round"${series.dash ? ' stroke-dasharray="5 4"' : ""}/>`;
      body += `<text x="${n(x + 22)}" y="${n(y + 8)}" dominant-baseline="central" font-size="12" font-weight="600" fill="${colors.muted}">${esc(label)}</text>`;
      x += w + 16;
    }
    y += 26;
  }

  // Frame of the plot: room for the y ticks and the y title on the left.
  const yTicks = plot.y.ticks.map((value) => tickText(plot.y, value));
  const tickWidth = Math.max(...yTicks.map((text) => measure(text, 11.5, 500) * 1.04), 10);
  const left = pad + 18 + tickWidth + 8;
  const right = W - pad - 6;
  const pw = right - left;
  const ph = clamp(pw * 0.6, 190, 330);
  const top = y + 6;
  const bottom = top + ph;
  const scale = (axis: Axis, value: number) =>
    axis.log ? (Math.log10(Math.max(value, 1e-300)) - Math.log10(axis.min)) / (Math.log10(axis.max) - Math.log10(axis.min)) : (value - axis.min) / (axis.max - axis.min);
  const X = (value: number) => left + scale(plot.x, value) * pw;
  const Y = (value: number) => bottom - scale(plot.y, value) * ph;
  const defs = `<clipPath id="gc"><rect x="${n(left)}" y="${n(top - 2)}" width="${n(pw)}" height="${n(ph + 4)}"/></clipPath>`;

  body += `<rect x="${n(left)}" y="${n(top)}" width="${n(pw)}" height="${n(ph)}" rx="6" fill="${colors.panel}"/>`;
  const xTicks = pw < 300 && plot.x.ticks.length > 7 ? plot.x.ticks.filter((_, i) => i % 2 === 0) : plot.x.ticks;
  for (const value of plot.y.ticks) body += `<path d="M${n(left)} ${n(Y(value))}H${n(right)}" stroke="${colors.grid}" stroke-width="1"/>`;
  for (const value of xTicks) body += `<path d="M${n(X(value))} ${n(top)}V${n(bottom)}" stroke="${colors.grid}" stroke-width="1"/>`;
  // Zero lines inside the frame (a flow, a potential, a reciprocal): stronger.
  if (!plot.y.log && plot.y.min < 0 && plot.y.max > 0) body += `<path d="M${n(left)} ${n(Y(0))}H${n(right)}" stroke="${colors.axis}" stroke-width="1.2"/>`;
  if (!plot.x.log && plot.x.min < 0 && plot.x.max > 0) body += `<path d="M${n(X(0))} ${n(top)}V${n(bottom)}" stroke="${colors.axis}" stroke-width="1.2"/>`;
  body += `<path d="M${n(left)} ${n(top)}V${n(bottom)}H${n(right)}" stroke="${colors.axis}" stroke-width="1.3" fill="none"/>`;
  plot.y.ticks.forEach((value, i) => {
    body += `<text x="${n(left - 7)}" y="${n(Y(value))}" text-anchor="end" dominant-baseline="central" font-size="11.5" fill="${colors.muted}">${esc(yTicks[i])}</text>`;
  });
  for (const value of xTicks) body += `<text x="${n(X(value))}" y="${n(bottom + 14)}" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="${colors.muted}">${esc(tickText(plot.x, value))}</text>`;
  const xTitle = wrap(plot.x.label, 12, 600, pw, measure, 1)[0] ?? "";
  body += `<text x="${n(left + pw / 2)}" y="${n(bottom + 33)}" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="${colors.ink}">${esc(xTitle)}</text>`;
  const yTitle = wrap(plot.y.label, 12, 600, ph, measure, 1)[0] ?? "";
  body += `<text transform="translate(${n(pad + 7)} ${n(top + ph / 2)}) rotate(-90)" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="${colors.ink}">${esc(yTitle)}</text>`;

  // Bands and rules behind the curves.
  let back = "";
  for (const band of plot.bands ?? []) {
    const y0 = Y(band.y1);
    const y1 = Y(band.y0);
    back += `<rect x="${n(left)}" y="${n(y0)}" width="${n(pw)}" height="${n(Math.max(2, y1 - y0))}" fill="${tone(band.tone)}" fill-opacity="0.11"/>`;
    back += haloText(left + 8, y0 + 11, band.label, { size: 11.5, weight: 700, fill: tone(band.tone), halo: colors.panel });
  }
  for (const rule of plot.rules ?? []) {
    const color = tone(rule.tone);
    if (rule.x !== undefined) {
      const x = X(rule.x);
      const y0 = rule.to !== undefined ? Y(rule.to) : top;
      const y1 = rule.from !== undefined ? Y(rule.from) : bottom;
      back += `<path d="M${n(x)} ${n(y0)}V${n(y1)}" stroke="${color}" stroke-width="1.3" stroke-dasharray="4 4"/>`;
      if (rule.label) {
        const w = measure(rule.label, 11, 700) * 1.04;
        const anchorEnd = x + 5 + w > right - 4;
        back += haloText(anchorEnd ? x - 5 : x + 5, y0 + 10, rule.label, { size: 11, weight: 700, fill: color, halo: colors.panel, anchor: anchorEnd ? "end" : "start" });
      }
    } else if (rule.y !== undefined) {
      const yy = Y(rule.y);
      const x0 = rule.from !== undefined ? X(rule.from) : left;
      const x1 = rule.to !== undefined ? X(rule.to) : right;
      back += `<path d="M${n(x0)} ${n(yy)}H${n(x1)}" stroke="${color}" stroke-width="1.3" stroke-dasharray="4 4"/>`;
      if (rule.label) back += rule.start ? haloText(x0 + 6, yy - 9, rule.label, { size: 11, weight: 700, fill: color, halo: colors.panel }) : haloText(x1 - 4, yy - 9, rule.label, { size: 11, weight: 700, fill: color, halo: colors.panel, anchor: "end" });
    }
  }
  for (const bar of plot.bars ?? []) {
    const x0 = X(bar.x0);
    const x1 = X(bar.x1);
    const yy = Y(bar.y);
    const color = tone(bar.tone);
    back += `<rect x="${n(x0)}" y="${n(yy - 7)}" width="${n(Math.max(2, x1 - x0))}" height="14" rx="4" fill="${color}" fill-opacity="0.2" stroke="${color}" stroke-opacity="0.6"/>`;
    const w = measure(bar.label, 10.5, 700) * 1.04;
    back += w + 8 <= x1 - x0
      ? `<text x="${n((x0 + x1) / 2)}" y="${n(yy)}" text-anchor="middle" dominant-baseline="central" font-size="10.5" font-weight="700" fill="${color}">${esc(bar.label)}</text>`
      : haloText(x1 + 4, yy, bar.label, { size: 10.5, weight: 700, fill: color, halo: colors.panel });
  }

  // The curves (clipped to the frame), filled where an area means something.
  let curves = "";
  for (const series of plot.series) {
    const points = simplify(
      series.points.map(([px, py]) => ({ x: X(px), y: Y(py) })),
      0.25
    );
    if (points.length < 2) continue;
    const d = pathOf(points);
    const color = tone(series.tone);
    if (series.fill) {
      const base = plot.y.log ? bottom : Y(Math.max(plot.y.min, 0));
      curves += `<path d="${d}L${n(points[points.length - 1].x)} ${n(base)}L${n(points[0].x)} ${n(base)}Z" fill="${color}" fill-opacity="${series.fill}"/>`;
    }
    curves += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${series.width ?? 2.6}" stroke-linejoin="round" stroke-linecap="round"${series.dash ? ' stroke-dasharray="7 5"' : ""}/>`;
  }

  // Arrows, points, phase numbers and notes on top.
  let front = "";
  for (const arrow of plot.arrows ?? []) {
    const color = tone(arrow.tone);
    const x0 = X(arrow.x0);
    const y0 = Y(arrow.y0);
    const x1 = X(arrow.x1);
    const y1 = Y(arrow.y1);
    const length = Math.hypot(x1 - x0, y1 - y0) || 1;
    const ux = (x1 - x0) / length;
    const uy = (y1 - y0) / length;
    const tipX = x1 - ux * 2;
    const tipY = y1 - uy * 2;
    front += `<path d="M${n(x0 + ux * 2)} ${n(y0 + uy * 2)}L${n(tipX - ux * 7)} ${n(tipY - uy * 7)}" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/>`;
    front += `<path d="M${n(tipX)} ${n(tipY)}L${n(tipX - ux * 9 - uy * 4.6)} ${n(tipY - uy * 9 + ux * 4.6)}L${n(tipX - ux * 9 + uy * 4.6)} ${n(tipY - uy * 9 - ux * 4.6)}Z" fill="${color}"/>`;
    if (arrow.label) front += label((x0 + x1) / 2, (y0 + y1) / 2, arrow.label, arrow.place ?? "n", color);
  }
  for (const dot of plot.dots ?? []) {
    const color = tone(dot.tone);
    front += `<circle cx="${n(X(dot.x))}" cy="${n(Y(dot.y))}" r="4.6" fill="${color}" stroke="${colors.panel}" stroke-width="2"/>`;
    if (dot.label) front += label(X(dot.x), Y(dot.y), dot.label, dot.place ?? "ne", color);
  }
  for (const badge of plot.badges ?? []) {
    const bx = X(badge.x) + (badge.dx ?? 0);
    const by = Y(badge.y) + (badge.dy ?? 0);
    front += `<circle cx="${n(bx)}" cy="${n(by)}" r="9.5" fill="${tone(badge.tone)}" stroke="${colors.panel}" stroke-width="2"/><text x="${n(bx)}" y="${n(by + 0.5)}" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="800" fill="${colors.bg}">${esc(badge.text)}</text>`;
  }
  for (const note of plot.notes ?? []) front += label(X(note.x), Y(note.y), note.text, note.place ?? "e", note.tone ? tone(note.tone) : colors.muted);

  function label(x: number, yy: number, text: string, place: Place, color: string): string {
    const [dx, dy, anchor] = PLACES[place];
    const w = measure(text, 11.5, 700) * 1.04;
    let ax = x + dx;
    let an = anchor;
    if (an === "start" && ax + w > right - 2) {
      an = "end";
      ax = x - Math.abs(dx || 7);
    } else if (an === "end" && ax - w < left + 2) {
      an = "start";
      ax = x + Math.abs(dx || 7);
    } else if (an === "middle") ax = clamp(ax, left + w / 2 + 2, right - w / 2 - 2);
    return haloText(ax, clamp(yy + dy, top + 8, bottom - 8), text, { size: 11.5, weight: 700, fill: color, halo: colors.panel, anchor: an });
  }

  body += `<g clip-path="url(#gc)">${back}${curves}</g>${front}`;

  // Under the plot: the key to its marks, then what it reads.
  y = bottom + 52;
  const keys = plot.keys ?? [];
  if (keys.length) {
    const columns = W >= 620 && keys.length >= 4 ? 2 : 1;
    const colWidth = (W - pad * 2 - (columns - 1) * 18) / columns;
    const rowsPerColumn = Math.ceil(keys.length / columns);
    let columnBottom = y;
    for (let c = 0; c < columns; c += 1) {
      let ky = y;
      for (const key of keys.slice(c * rowsPerColumn, (c + 1) * rowsPerColumn)) {
        const kx = pad + c * (colWidth + 18);
        const lines = wrap(key.text, 12, 400, colWidth - 30, measure, 3);
        const color = tone(key.tone);
        body +=
          key.mark === "line"
            ? `<path d="M${n(kx)} ${n(ky + 8)}H${n(kx + 18)}" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`
            : `<circle cx="${n(kx + 9)}" cy="${n(ky + 8)}" r="9" fill="${color}"/><text x="${n(kx + 9)}" y="${n(ky + 8.5)}" text-anchor="middle" dominant-baseline="central" font-size="10.5" font-weight="800" fill="${colors.bg}">${esc(key.mark)}</text>`;
        body += `<text font-size="12" fill="${colors.muted}" dominant-baseline="central">${lines.map((line, i) => `<tspan x="${n(kx + 28)}" y="${n(ky + 8 + i * 16)}">${esc(line)}</tspan>`).join("")}</text>`;
        ky += Math.max(22, lines.length * 16 + 7);
      }
      columnBottom = Math.max(columnBottom, ky);
    }
    y = columnBottom + 4;
  }
  for (const line of plot.readout ?? []) {
    const lines = wrap(line, 12.5, 700, W - pad * 2, measure, 2);
    body += `<text font-size="12.5" font-weight="700" fill="${colors.ink}" dominant-baseline="central">${lines.map((text, i) => `<tspan x="${n(pad)}" y="${n(y + 8 + i * 17)}">${esc(text)}</tspan>`).join("")}</text>`;
    y += lines.length * 17 + 5;
  }
  return { body, defs, height: Math.ceil(y + 8) };
}

/** `f` sampled `count` times over [a, b] (log-spaced on a log axis). */
function sample(f: (x: number) => number, a: number, b: number, count = 160, log = false): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i <= count; i += 1) {
    const x = log ? Math.pow(10, Math.log10(a) + ((Math.log10(b) - Math.log10(a)) * i) / count) : a + ((b - a) * i) / count;
    points.push([x, f(x)]);
  }
  return points;
}

/** A smooth curve through measured points (Catmull–Rom), sampled for drawing. */
function through(points: [number, number][], steps = 12): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const at = (k: 0 | 1) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push([at(0), at(1)]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Round tick values covering [min, max] (about `count` of them). */
function niceTicks(min: number, max: number, count = 6): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((value) => value >= raw) ?? magnitude * 10;
  const ticks: number[] = [];
  for (let value = Math.ceil(min / step) * step; value <= max + step * 1e-6; value += step) ticks.push(Math.round(value / step) * step);
  return ticks;
}

// --- Models -------------------------------------------------------------------------------------

type Arrows = NonNullable<Plot["arrows"]>;
type Keys = NonNullable<Plot["keys"]>;

function has(spec: GraphSpec, pattern: RegExp, hint = false): boolean {
  return spec.variants.some((variant) => pattern.test(variant)) || (hint && pattern.test(spec.hint));
}

const hill = (half: number, h: number, top = 100) => (x: number) => (top * Math.pow(x, h)) / (Math.pow(x, h) + Math.pow(half, h));

function oxyhemoglobin(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const explicit = has(spec, /right|droite|left|gauche|bohr|acid|alcal|f[oœ]e?tal|hbf|myo|normal/);
  const right = !explicit || has(spec, /right|droite|bohr|acid|hypercap|fi[eè]vre|fever|dpg/);
  const fetal = has(spec, /f[oœ]e?tal|hbf/);
  const left = (!explicit || has(spec, /left|gauche|alcal|hypotherm|monoxy/)) && !fetal;
  const series: Series[] = [{ points: sample(hill(26.8, 2.7), 0, 100), tone: "red", label: T("Normale", "Normal"), width: 3.2 }];
  const arrows: Arrows = [];
  const keys: Keys = [];
  if (right) {
    series.push({ points: sample(hill(33, 2.7), 0, 100), tone: "violet", label: T("Déviation à droite (P50 ≈ 33)", "Right shift (P50 ≈ 33)") });
    arrows.push({ x0: 27.6, y0: 50, x1: 32.6, y1: 50, tone: "violet" });
    keys.push({ mark: "→", tone: "violet", text: T("Droite — affinité ↓, O₂ mieux libéré aux tissus : ↑ PCO₂, ↑ H⁺ (acidose), ↑ température, ↑ 2,3-DPG (effet Bohr).", "Right — lower affinity, O₂ unloaded to tissues: ↑ PCO₂, ↑ H⁺ (acidosis), ↑ temperature, ↑ 2,3-BPG (Bohr effect).") });
  }
  if (left) {
    series.push({ points: sample(hill(20, 2.7), 0, 100), tone: "teal", label: T("Déviation à gauche (P50 ≈ 20)", "Left shift (P50 ≈ 20)") });
    arrows.push({ x0: 26, y0: 50, x1: 20.6, y1: 50, tone: "teal" });
    keys.push({ mark: "←", tone: "teal", text: T("Gauche — affinité ↑ : ↓ PCO₂, alcalose, ↓ température, ↓ 2,3-DPG, monoxyde de carbone.", "Left — higher affinity: ↓ PCO₂, alkalosis, ↓ temperature, ↓ 2,3-BPG, carbon monoxide.") });
  }
  if (fetal) {
    series.push({ points: sample(hill(19, 2.7), 0, 100), tone: "amber", label: T("Hb fœtale (P50 ≈ 19)", "Fetal Hb (P50 ≈ 19)") });
    keys.push({ mark: "F", tone: "amber", text: T("HbF : liaison faible au 2,3-DPG, affinité ↑ — capte l'O₂ du sang maternel.", "HbF binds 2,3-BPG poorly: higher affinity, takes O₂ from maternal blood.") });
  }
  if (has(spec, /myo/)) {
    series.push({ points: sample(hill(2.8, 1), 0, 100), tone: "green", label: T("Myoglobine (P50 ≈ 2,8)", "Myoglobin (P50 ≈ 2.8)") });
    keys.push({ mark: "M", tone: "green", text: T("Myoglobine : courbe hyperbolique (un seul hème), réserve d'O₂ du muscle.", "Myoglobin: hyperbolic (a single haem), the muscle's O₂ store.") });
  }
  return {
    x: { min: 0, max: 100, label: T("PO₂ (mmHg)", "PO₂ (mmHg)"), ticks: [0, 20, 40, 60, 80, 100] },
    y: { min: 0, max: 100, label: T("Saturation de l'Hb en O₂ (%)", "Hb O₂ saturation (%)"), ticks: [0, 25, 50, 75, 100] },
    series,
    rules: [
      { x: 26.8, from: 0, to: 50, tone: "slate" },
      { y: 50, from: 0, to: 26.8, tone: "slate" },
    ],
    arrows,
    dots: [
      { x: 26.8, y: 50, label: T("P50 = 26,8 mmHg", "P50 = 26.8 mmHg"), place: "se", tone: "red" },
      { x: 40, y: hill(26.8, 2.7)(40), label: T("Veineux 75 %", "Venous 75%"), place: "se", tone: "red" },
      { x: 100, y: hill(26.8, 2.7)(100), tone: "red" },
    ],
    keys,
    readout: [T("Artériel : PaO₂ 100 mmHg → SaO₂ ≈ 97 % · veineux mêlé : PvO₂ 40 mmHg → SvO₂ ≈ 75 %", "Arterial: PaO₂ 100 mmHg → SaO₂ ≈ 97% · mixed venous: PvO₂ 40 mmHg → SvO₂ ≈ 75%")],
  };
}

function actionPotential(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  if (has(spec, /neuro|nerf|nerve|axon/, true)) {
    const v = (t: number) =>
      t < 1 ? -70 : t < 1.25 ? -70 + 15 * smoothstep(1, 1.25, t) : t < 1.6 ? -55 + 90 * smoothstep(1.25, 1.6, t) : t < 2.6 ? 35 - 115 * smoothstep(1.6, 2.6, t) : t < 5 ? -80 + 10 * smoothstep(2.6, 5, t) : -70;
    return {
      x: { min: 0, max: 6, label: T("Temps (ms)", "Time (ms)"), ticks: [0, 1, 2, 3, 4, 5, 6] },
      y: { min: -92, max: 48, label: T("Potentiel de membrane (mV)", "Membrane potential (mV)"), ticks: [-80, -60, -40, -20, 0, 20, 40] },
      series: [{ points: sample(v, 0, 6, 600), tone: "blue", width: 3 }],
      rules: [{ y: -55, label: T("Seuil ≈ −55 mV", "Threshold ≈ −55 mV"), tone: "amber" }],
      badges: [
        { x: 1.43, y: -10, dx: -14, text: "1", tone: "blue" },
        { x: 2.1, y: -10, dx: 14, text: "2", tone: "violet" },
        { x: 2.9, y: -79, dy: 16, text: "3", tone: "teal" },
      ],
      notes: [{ x: 0.1, y: -70, text: T("Repos −70 mV", "Rest −70 mV"), place: "ne", tone: "slate" }],
      keys: [
        { mark: "1", tone: "blue", text: T("Dépolarisation : canaux Na⁺ voltage-dépendants ouverts, entrée massive de Na⁺.", "Depolarization: voltage-gated Na⁺ channels open, Na⁺ rushes in.") },
        { mark: "2", tone: "violet", text: T("Repolarisation : canaux Na⁺ inactivés, sortie de K⁺.", "Repolarization: Na⁺ channels inactivate, K⁺ leaves.") },
        { mark: "3", tone: "teal", text: T("Hyperpolarisation : canaux K⁺ lents à se refermer (période réfractaire relative).", "Hyperpolarization: slow K⁺ channels close late (relative refractory period).") },
        { mark: "!", tone: "amber", text: T("Tout ou rien : seuil franchi, l'amplitude ne dépend plus du stimulus.", "All or none: past threshold, the amplitude no longer depends on the stimulus.") },
      ],
    };
  }
  if (has(spec, /pace|sinus|sinusal|nodal|n[oœ]ud|automat|\bsa\b/, true)) {
    const v = (t: number) => {
      const u = ((t % 800) + 800) % 800;
      return u < 560 ? -60 + 20 * Math.pow(u / 560, 1.35) : u < 640 ? -40 + 50 * smoothstep(560, 640, u) : 10 - 70 * smoothstep(640, 795, u);
    };
    const badges: NonNullable<Plot["badges"]> = [];
    for (const start of [0, 800]) {
      badges.push({ x: start + 300, y: -53, dy: -16, text: "4", tone: "teal" }, { x: start + 598, y: -18, dx: -14, text: "0", tone: "blue" }, { x: start + 712, y: -18, dx: 14, text: "3", tone: "violet" });
    }
    return {
      x: { min: 0, max: 1600, label: T("Temps (ms)", "Time (ms)"), ticks: [0, 400, 800, 1200, 1600] },
      y: { min: -82, max: 25, label: T("Potentiel de membrane (mV)", "Membrane potential (mV)"), ticks: [-80, -60, -40, -20, 0, 20] },
      series: [{ points: sample(v, 0, 1600, 800), tone: "blue", width: 3 }],
      rules: [{ y: -40, label: T("Seuil ≈ −40 mV", "Threshold ≈ −40 mV"), tone: "amber", start: true }],
      badges,
      keys: [
        { mark: "4", tone: "teal", text: T("Dépolarisation diastolique lente : courant If (« funny », Na⁺) puis Ca²⁺ de type T — l'automatisme.", "Slow diastolic depolarization: funny current If (Na⁺) then T-type Ca²⁺ — automaticity.") },
        { mark: "0", tone: "blue", text: T("Dépolarisation lente : entrée de Ca²⁺ par les canaux de type L.", "Slow upstroke: Ca²⁺ enters through L-type channels.") },
        { mark: "3", tone: "violet", text: T("Repolarisation : sortie de K⁺. Pas de plateau, pas de repos stable.", "Repolarization: K⁺ leaves. No plateau, no stable resting potential.") },
      ],
    };
  }
  const v = (t: number) =>
    t < 50 ? -90 : t < 52 ? -90 + 115 * smoothstep(50, 52, t) : t < 60 ? 25 - 22 * smoothstep(52, 60, t) : t < 230 ? 3 - 9 * Math.pow((t - 60) / 170, 1.6) : t < 330 ? -6 - 84 * smoothstep(230, 330, t) : -90;
  return {
    x: { min: 0, max: 400, label: T("Temps (ms)", "Time (ms)"), ticks: [0, 100, 200, 300, 400] },
    y: { min: -112, max: 42, label: T("Potentiel de membrane (mV)", "Membrane potential (mV)"), ticks: [-100, -80, -60, -40, -20, 0, 20, 40] },
    series: [{ points: sample(v, 0, 400, 800), tone: "blue", width: 3 }],
    rules: [{ y: -70, label: T("Seuil ≈ −70 mV", "Threshold ≈ −70 mV"), tone: "amber", start: true }],
    bars: [
      { x0: 51, x1: 285, y: -104, label: T("PRA", "ARP"), tone: "red" },
      { x0: 285, x1: 326, y: -104, label: T("PRR", "RRP"), tone: "amber" },
    ],
    badges: [
      { x: 51, y: -42, dx: -13, text: "0", tone: "blue" },
      { x: 56, y: 18, dx: 13, dy: -8, text: "1", tone: "violet" },
      { x: 150, y: 3, dy: -17, text: "2", tone: "teal" },
      { x: 293, y: -48, dx: 15, text: "3", tone: "orange" },
      { x: 20, y: -90, dy: -16, text: "4", tone: "slate" },
      { x: 368, y: -90, dy: -16, text: "4", tone: "slate" },
    ],
    keys: [
      { mark: "0", tone: "blue", text: T("Dépolarisation rapide : entrée de Na⁺ (canaux Na⁺ rapides).", "Rapid depolarization: Na⁺ influx (fast Na⁺ channels).") },
      { mark: "1", tone: "violet", text: T("Repolarisation précoce : sortie de K⁺ (Ito).", "Early repolarization: K⁺ efflux (Ito).") },
      { mark: "2", tone: "teal", text: T("Plateau : entrée de Ca²⁺ (canaux L) équilibrée par la sortie de K⁺.", "Plateau: Ca²⁺ influx (L-type) balanced by K⁺ efflux.") },
      { mark: "3", tone: "orange", text: T("Repolarisation : sortie de K⁺ (IKr, IKs).", "Repolarization: K⁺ efflux (IKr, IKs).") },
      { mark: "4", tone: "slate", text: T("Repos ≈ −90 mV : IK1 et pompe Na⁺/K⁺-ATPase.", "Rest ≈ −90 mV: IK1 and the Na⁺/K⁺-ATPase.") },
      { mark: "R", tone: "red", text: T("PRA : aucune excitation possible · PRR : un stimulus fort peut exciter.", "ARP: no new excitation · RRP: a strong stimulus can excite.") },
    ],
  };
}

function frankStarling(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const curve = (top: number) => (edv: number) => top * (1 - Math.exp(-(edv - 40) / 55));
  const explicit = has(spec, /inotro|contract|sympath|failure|insuffis|ic\b|hf\b/);
  const series: Series[] = [];
  if (!explicit || has(spec, /inotro|contract|sympath|positi/)) series.push({ points: sample(curve(145), 40, 250), tone: "green", label: T("Inotropisme ↑ (sympathique, dobutamine)", "↑ Inotropy (sympathetic, dobutamine)") });
  series.push({ points: sample(curve(110), 40, 250), tone: "blue", label: T("Normal", "Normal"), width: 3.2 });
  if (!explicit || has(spec, /failure|insuffis|ic\b|hf\b|n[eé]gati/)) series.push({ points: sample(curve(62), 40, 250), tone: "red", label: T("Insuffisance cardiaque", "Heart failure") });
  return {
    x: { min: 40, max: 250, label: T("Volume télédiastolique — précharge (mL)", "End-diastolic volume — preload (mL)"), ticks: [50, 100, 150, 200, 250] },
    y: { min: 0, max: 160, label: T("Volume d'éjection systolique (mL)", "Stroke volume (mL)"), ticks: [0, 40, 80, 120, 160] },
    series,
    arrows: [
      { x0: 128, y0: curve(110)(128) + 1, x1: 188, y1: curve(110)(188) + 1, label: T("Précharge ↑", "↑ Preload"), place: "s", tone: "blue" },
      ...(series.some((item) => item.tone === "green") ? [{ x0: 120, y0: curve(110)(120) + 3, x1: 120, y1: curve(145)(120) - 3, label: T("Contractilité ↑", "↑ Contractility"), place: "w" as Place, tone: "green" as Tone }] : []),
    ],
    dots: [{ x: 120, y: curve(110)(120), tone: "blue" }],
    keys: [
      { mark: "1", tone: "blue", text: T("Plus le ventricule est rempli (fibres étirées), plus il éjecte — jusqu'à un plateau.", "The more the ventricle fills (fibres stretched), the more it ejects — up to a plateau.") },
      { mark: "2", tone: "green", text: T("L'inotropisme change de courbe : vers le haut s'il augmente, vers le bas dans l'insuffisance cardiaque.", "Inotropy moves to another curve: up when it rises, down in heart failure.") },
    ],
  };
}

function pvLoop(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const edp = (v: number) => 1.2 * Math.exp(0.024 * (v - 40));
  const loop = (edv: number, esv: number, open: number, esp: number): [number, number][] => {
    const points: [number, number][] = [];
    for (let v = esv; v <= edv; v += 1) points.push([v, edp(v)]);
    points.push([edv, edp(edv)], [edv, open]);
    for (let i = 0; i <= 48; i += 1) {
      const u = i / 48;
      points.push([edv - (edv - esv) * u, open + (esp - open) * u + 38 * Math.sin(Math.PI * u) * (1 - 0.3 * u)]);
    }
    points.push([esv, edp(esv)]);
    return points;
  };
  const series: Series[] = [{ points: loop(120, 50, 80, 100), tone: "blue", label: T("Normal", "Normal"), width: 3.2, fill: 0.07 }];
  let ees = 2.5;
  let variant = "";
  if (has(spec, /pr[eé]charge|preload|remplissage|volume/)) {
    series.push({ points: loop(150, 52, 82, 105), tone: "green", label: T("Précharge ↑", "↑ Preload") });
    variant = T("Précharge ↑ : VTD ↑, VES ↑ (Frank-Starling).", "↑ Preload: EDV ↑, SV ↑ (Frank–Starling).");
  } else if (has(spec, /post.?charge|afterload|hta|r[eé]sistance/)) {
    series.push({ points: loop(120, 60, 100, 125), tone: "red", label: T("Postcharge ↑", "↑ Afterload") });
    variant = T("Postcharge ↑ : pression d'éjection ↑, VTS ↑, VES ↓.", "↑ Afterload: higher ejection pressure, ESV ↑, SV ↓.");
  } else if (has(spec, /contract|inotro/)) {
    ees = 3.6;
    series.push({ points: loop(120, 39, 80, 105), tone: "green", label: T("Contractilité ↑", "↑ Contractility") });
    variant = T("Contractilité ↑ : pente de la RPTS ↑, VTS ↓, VES ↑.", "↑ Contractility: steeper ESPVR, ESV ↓, SV ↑.");
  }
  series.push({ points: sample((v) => 2.5 * (v - 10), 10, 70, 2), tone: "slate", label: T("RPTS (élastance télésystolique)", "ESPVR (end-systolic elastance)"), dash: true, width: 1.8 });
  if (ees !== 2.5) series.push({ points: sample((v) => ees * (v - 10), 10, 52, 2), tone: "green", dash: true, width: 1.8 });
  series.push({ points: sample(edp, 30, 175), tone: "slate", dash: true, width: 1.8 });
  return {
    x: { min: 0, max: 180, label: T("Volume du VG (mL)", "LV volume (mL)"), ticks: [0, 40, 80, 120, 160] },
    y: { min: 0, max: 160, label: T("Pression du VG (mmHg)", "LV pressure (mmHg)"), ticks: [0, 40, 80, 120, 160] },
    series,
    badges: [
      { x: 120, y: edp(120), dx: 14, dy: 2, text: "A", tone: "blue" },
      { x: 120, y: 80, dx: 14, text: "B", tone: "blue" },
      { x: 50, y: 100, dx: -14, dy: -4, text: "C", tone: "blue" },
      { x: 50, y: edp(50), dx: -14, dy: -6, text: "D", tone: "blue" },
    ],
    arrows: [{ x0: 50, y0: 24, x1: 120, y1: 24, label: T("VES = 70 mL", "SV = 70 mL"), place: "n", tone: "blue" }],
    notes: [{ x: 152, y: edp(152), text: T("RPTD", "EDPVR"), place: "nw", tone: "slate" }],
    keys: [
      { mark: "A", tone: "blue", text: T("Fermeture mitrale → contraction isovolumique (A → B).", "Mitral valve closes → isovolumic contraction (A → B).") },
      { mark: "B", tone: "blue", text: T("Ouverture aortique → éjection (B → C).", "Aortic valve opens → ejection (B → C).") },
      { mark: "C", tone: "blue", text: T("Fermeture aortique → relaxation isovolumique (C → D).", "Aortic valve closes → isovolumic relaxation (C → D).") },
      { mark: "D", tone: "blue", text: T("Ouverture mitrale → remplissage (D → A).", "Mitral valve opens → filling (D → A).") },
    ],
    readout: [T("VES = VTD − VTS = 120 − 50 = 70 mL · FE = 58 %", "SV = EDV − ESV = 120 − 50 = 70 mL · EF = 58%"), ...(variant ? [variant] : [])],
  };
}

const PATTERNS = {
  obstructive: /obstru|bpco|copd|asthm|emphys/,
  restrictive: /restri|fibros|pneumopathie interst/,
  fixed: /fix|trach[eé]|st[eé]nose|upper|haute/,
};

function flowVolume(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const fv = (fvc: number, pef: number, pif: number, bend: number, cap = 0): [number, number][] => {
    const peak = Math.min(0.5, fvc * 0.12);
    const points: [number, number][] = [];
    for (let i = 0; i <= 140; i += 1) {
      const v = (fvc * i) / 140;
      let flow = v < peak ? pef * Math.sin((Math.PI / 2) * (v / peak)) : pef * Math.pow(1 - (v - peak) / (fvc - peak), bend);
      if (cap) flow = Math.min(flow, cap);
      points.push([v, flow]);
    }
    for (let i = 140; i >= 0; i -= 1) {
      const v = (fvc * i) / 140;
      let flow = -pif * Math.sin(Math.PI * (v / fvc));
      if (cap) flow = Math.max(flow, -cap * 0.9);
      points.push([v, flow]);
    }
    return points;
  };
  const explicit = has(spec, /obstru|bpco|copd|asthm|emphys|restri|fibros|fix|trach|st[eé]nose|upper|haute/);
  const series: Series[] = [{ points: fv(4.8, 9.5, 6, 1.05), tone: "blue", label: T("Normal", "Normal"), width: 3.2 }];
  const keys: Keys = [];
  if (!explicit || has(spec, PATTERNS.obstructive)) {
    series.push({ points: fv(3.6, 4.6, 5, 2.6), tone: "red", label: T("Obstructif (BPCO, asthme)", "Obstructive (COPD, asthma)") });
    keys.push({ mark: "line", tone: "red", text: T("Obstructif : débits effondrés, partie descendante concave (« creusée »).", "Obstructive: low flows, a concave (scooped) descending limb.") });
  }
  if (!explicit || has(spec, PATTERNS.restrictive)) {
    series.push({ points: fv(2.6, 7, 4.6, 0.95), tone: "amber", label: T("Restrictif (fibrose)", "Restrictive (fibrosis)") });
    keys.push({ mark: "line", tone: "amber", text: T("Restrictif : boucle étroite (CVF ↓), forme et débits relatifs conservés.", "Restrictive: a narrow loop (FVC ↓), shape and relative flows preserved.") });
  }
  if (has(spec, PATTERNS.fixed)) {
    series.push({ points: fv(4.4, 9, 6, 1.05, 3.2), tone: "violet", label: T("Obstruction fixe (trachée)", "Fixed upper-airway obstruction") });
    keys.push({ mark: "line", tone: "violet", text: T("Obstruction fixe des voies aériennes hautes : plateaux expiratoire et inspiratoire.", "Fixed upper-airway obstruction: flattened expiratory and inspiratory limbs.") });
  }
  return {
    x: { min: 0, max: 6, label: T("Volume expiré (L)", "Exhaled volume (L)"), ticks: [0, 1, 2, 3, 4, 5, 6] },
    y: { min: -8, max: 11, label: T("Débit (L/s)", "Flow (L/s)"), ticks: [-8, -4, 0, 4, 8] },
    series,
    dots: [{ x: Math.min(0.5, 4.8 * 0.12), y: 9.5, label: T("DEP", "PEF"), place: "e", tone: "blue" }],
    notes: [
      { x: 5.95, y: 1.3, text: T("Expiration", "Expiration"), place: "w", tone: "slate" },
      { x: 5.95, y: -1.3, text: T("Inspiration", "Inspiration"), place: "w", tone: "slate" },
    ],
    keys,
  };
}

function spirometry(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const explicit = has(spec, /obstru|bpco|copd|asthm|emphys|restri|fibros/);
  const cases: [string, Tone, number, number][] = [[T("Normal", "Normal"), "blue", 4.8, 0.8]];
  if (!explicit || has(spec, PATTERNS.obstructive)) cases.push([T("Obstructif", "Obstructive"), "red", 3.6, 0.5]);
  if (!explicit || has(spec, PATTERNS.restrictive)) cases.push([T("Restrictif", "Restrictive"), "amber", 2.6, 0.9]);
  const series: Series[] = [];
  const dots: NonNullable<Plot["dots"]> = [];
  const readout: string[] = [];
  for (const [name, tone, fvc, ratio] of cases) {
    const tau = -1 / Math.log(1 - ratio);
    series.push({ points: sample((t) => fvc * (1 - Math.exp(-t / tau)), 0, 6), tone, label: name, width: tone === "blue" ? 3.2 : 2.6 });
    dots.push({ x: 1, y: fvc * ratio, tone });
    readout.push(`${name} : ${T("VEMS", "FEV1")} ${num(fvc * ratio, en, 1)} L · ${T("CVF", "FVC")} ${num(fvc, en, 1)} L · ${T("VEMS/CVF", "FEV1/FVC")} ${Math.round(ratio * 100)} %`);
  }
  return {
    x: { min: 0, max: 6, label: T("Temps (s)", "Time (s)"), ticks: [0, 1, 2, 3, 4, 5, 6] },
    y: { min: 0, max: 5.5, label: T("Volume expiré (L)", "Exhaled volume (L)"), ticks: [0, 1, 2, 3, 4, 5] },
    series,
    rules: [{ x: 1, label: T("1 s → VEMS", "1 s → FEV1"), tone: "slate" }],
    dots,
    keys: [{ mark: "!", tone: "red", text: T("Trouble ventilatoire obstructif : VEMS/CVF < 0,70 (après bronchodilatateur).", "Obstructive defect: FEV1/FVC < 0.70 (post-bronchodilator).") }],
    readout,
  };
}

function doseResponse(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const explicit = has(spec, /agonist|partial|partiel|compet|non.?comp|antagon|irr[eé]vers/);
  const nonCompetitive = has(spec, /non.?comp|irr[eé]vers|insurmont/);
  const competitive = !explicit || (has(spec, /compet|surmont|antagon/) && !has(spec, /^non|insurmont/));
  const partial = !explicit || has(spec, /partial|partiel/);
  const series: Series[] = [{ points: sample(hill(1e-7, 1), 1e-10, 1e-4, 160, true), tone: "blue", label: T("Agoniste entier", "Full agonist"), width: 3.2 }];
  const arrows: Arrows = [];
  const keys: Keys = [
    { mark: "1", tone: "blue", text: T("Puissance = CE50 : plus elle est basse, plus il faut peu de médicament.", "Potency = EC50: the lower it is, the less drug is needed.") },
    { mark: "2", tone: "blue", text: T("Efficacité = Emax : l'effet maximal atteignable.", "Efficacy = Emax: the largest effect achievable.") },
  ];
  if (partial) {
    series.push({ points: sample(hill(1e-7, 1, 55), 1e-10, 1e-4, 160, true), tone: "amber", label: T("Agoniste partiel", "Partial agonist") });
    keys.push({ mark: "P", tone: "amber", text: T("Agoniste partiel : Emax < 100 % même à dose maximale.", "Partial agonist: Emax < 100% even at full dose.") });
  }
  if (competitive) {
    series.push({ points: sample(hill(1e-6, 1), 1e-10, 1e-4, 160, true), tone: "violet", label: T("+ antagoniste compétitif", "+ competitive antagonist"), dash: true });
    arrows.push({ x0: 1.35e-7, y0: 50, x1: 7.4e-7, y1: 50, tone: "violet" });
    keys.push({ mark: "C", tone: "violet", text: T("Antagoniste compétitif : courbe déplacée à droite, Emax conservé (surmontable).", "Competitive antagonist: curve shifted right, Emax kept (surmountable).") });
  }
  if (nonCompetitive) {
    series.push({ points: sample(hill(1e-7, 1, 50), 1e-10, 1e-4, 160, true), tone: "red", label: T("+ antagoniste non compétitif", "+ non-competitive antagonist"), dash: true });
    arrows.push({ x0: 2e-5, y0: 96, x1: 2e-5, y1: 55, tone: "red", label: T("Emax ↓", "Emax ↓"), place: "e" });
    keys.push({ mark: "N", tone: "red", text: T("Antagoniste non compétitif : Emax diminué (insurmontable).", "Non-competitive antagonist: lower Emax (insurmountable).") });
  }
  return {
    x: { min: 1e-10, max: 1e-4, log: true, label: T("Concentration d'agoniste (mol/L, échelle log)", "Agonist concentration (mol/L, log scale)"), ticks: [1e-10, 1e-9, 1e-8, 1e-7, 1e-6, 1e-5, 1e-4] },
    y: { min: 0, max: 108, label: T("Effet (% de l'effet maximal)", "Effect (% of maximum)"), ticks: [0, 25, 50, 75, 100] },
    series,
    rules: [
      { y: 100, label: "Emax", tone: "slate" },
      { x: 1e-7, from: 0, to: 50, tone: "slate" },
    ],
    arrows,
    dots: [{ x: 1e-7, y: 50, label: T("CE50", "EC50"), place: "nw", tone: "blue" }],
    keys,
  };
}

function therapeuticIndex(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const narrow = has(spec, /narrow|[eé]troit|faible|digox|lithium|avk|warfar/, true);
  const td50 = narrow ? 4 : 30;
  const ld50 = narrow ? 14 : 300;
  return {
    x: { min: 0.1, max: 1000, log: true, label: T("Dose (mg/kg, échelle log)", "Dose (mg/kg, log scale)"), ticks: [0.1, 1, 10, 100, 1000], tick: (value) => num(value, en, 1) },
    y: { min: 0, max: 105, label: T("Sujets répondants (%)", "Subjects responding (%)"), ticks: [0, 25, 50, 75, 100] },
    series: [
      { points: sample(hill(1, 2.2), 0.1, 1000, 160, true), tone: "green", label: T("Effet thérapeutique", "Therapeutic effect"), width: 3 },
      { points: sample(hill(td50, 2.2), 0.1, 1000, 160, true), tone: "amber", label: T("Effet toxique", "Toxic effect"), width: 3 },
      { points: sample(hill(ld50, 2.2), 0.1, 1000, 160, true), tone: "red", label: T("Létalité", "Lethality"), dash: true },
    ],
    rules: [{ y: 50, tone: "slate" }],
    dots: [
      { x: 1, y: 50, label: T("DE50", "ED50"), place: "nw", tone: "green" },
      { x: td50, y: 50, label: T("DT50", "TD50"), place: "se", tone: "amber" },
      { x: ld50, y: 50, label: T("DL50", "LD50"), place: "se", tone: "red" },
    ],
    readout: [
      narrow
        ? T(`Index thérapeutique = DT50 / DE50 = ${td50} : marge étroite (digoxine, lithium, AVK…) — surveillance des taux.`, `Therapeutic index = TD50 / ED50 = ${td50}: narrow (digoxin, lithium, warfarin…) — monitor levels.`)
        : T(`Index thérapeutique = DT50 / DE50 = ${td50} : marge confortable.`, `Therapeutic index = TD50 / ED50 = ${td50}: a comfortable margin.`),
    ],
  };
}

function pharmacokinetics(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const conc = T("Concentration plasmatique (mg/L)", "Plasma concentration (mg/L)");
  if (has(spec, /repeat|r[eé]p[eé]t|multipl|accumul|[eé]quilibre|steady|charge|loading/, true)) {
    const k = Math.LN2 / 8;
    const doses = (first: number) => {
      const points: [number, number][] = [];
      let level = 0;
      for (let dose = 0; dose < 9; dose += 1) {
        const t0 = dose * 8;
        points.push([t0, level]);
        level += dose === 0 ? first : 5;
        for (let s = 0; s <= 32; s += 1) points.push([t0 + s * 0.25, level * Math.exp(-k * s * 0.25)]);
        level *= Math.exp(-k * 8);
      }
      return points;
    };
    const loading = has(spec, /charge|loading/, true);
    const series: Series[] = [{ points: doses(5), tone: loading ? "slate" : "blue", label: T("Dose toutes les 8 h (t½ = 8 h)", "Dose every 8 h (t½ = 8 h)"), width: loading ? 2 : 2.8, dash: loading }];
    if (loading) series.push({ points: doses(10), tone: "blue", label: T("Avec dose de charge", "With a loading dose"), width: 2.8 });
    return {
      x: { min: 0, max: 72, label: T("Temps (h)", "Time (h)"), ticks: [0, 12, 24, 36, 48, 60, 72] },
      y: { min: 0, max: 13.5, label: conc, ticks: [0, 4, 8, 12] },
      series,
      bands: [{ y0: 4, y1: 12, label: T("Fenêtre thérapeutique", "Therapeutic window"), tone: "green" }],
      rules: [{ x: 40, label: T("≈ 5 t½ : équilibre", "≈ 5 t½: steady state"), tone: "violet" }],
      readout: [
        loading
          ? T("La dose de charge atteint d'emblée la concentration d'équilibre ; l'entretien la maintient.", "The loading dose reaches the steady-state level at once; maintenance keeps it.")
          : T("Accumulation jusqu'à l'équilibre en 4 à 5 demi-vies, quel que soit le rythme des prises.", "Accumulation to steady state in 4 to 5 half-lives, whatever the dosing interval."),
      ],
    };
  }
  const k = Math.LN2 / 4;
  if (has(spec, /oral|per.?os|\bpo\b|absorp|bateman|biodispo/, true)) {
    const ka = 1.5;
    const c = (t: number) => 12 * (Math.exp(-k * t) - Math.exp(-ka * t));
    const tmax = Math.log(ka / k) / (ka - k);
    return {
      x: { min: 0, max: 24, label: T("Temps (h)", "Time (h)"), ticks: [0, 4, 8, 12, 16, 20, 24] },
      y: { min: 0, max: 10, label: conc, ticks: [0, 2, 4, 6, 8, 10] },
      series: [{ points: sample(c, 0, 24, 240), tone: "blue", width: 3, fill: 0.13 }],
      rules: [{ x: tmax, from: 0, to: c(tmax), tone: "slate" }],
      dots: [{ x: tmax, y: c(tmax), label: `Cmax ≈ ${num(c(tmax), en, 1)} mg/L · Tmax ≈ ${num(tmax, en, 1)} h`, place: "e", tone: "blue" }],
      notes: [
        { x: 4.5, y: 1.4, text: T("ASC = exposition", "AUC = exposure"), place: "e", tone: "blue" },
        { x: 14.5, y: c(14.5), text: T("élimination (t½ = 4 h)", "elimination (t½ = 4 h)"), place: "ne", tone: "slate" },
      ],
      readout: [T("Voie orale : absorption puis élimination ; biodisponibilité F = ASC orale / ASC IV.", "Oral route: absorption then elimination; bioavailability F = oral AUC / IV AUC.")],
    };
  }
  const c = (t: number) => 10 * Math.exp(-k * t);
  return {
    x: { min: 0, max: 24, label: T("Temps après injection IV (h)", "Time after IV bolus (h)"), ticks: [0, 4, 8, 12, 16, 20, 24] },
    y: { min: 0, max: 10.5, label: conc, ticks: [0, 2, 4, 6, 8, 10] },
    series: [{ points: sample(c, 0, 24), tone: "blue", width: 3, fill: 0.09 }],
    rules: [
      { x: 4, from: 0, to: 5, tone: "slate" },
      { y: 5, from: 0, to: 4, tone: "slate" },
    ],
    dots: [
      { x: 4, y: 5, label: T("t½ = 4 h → 50 %", "t½ = 4 h → 50%"), place: "ne", tone: "blue" },
      { x: 8, y: 2.5, label: "25 %", place: "ne", tone: "blue" },
      { x: 12, y: 1.25, label: "12,5 %".replace(",", en ? "." : ","), place: "ne", tone: "blue" },
    ],
    readout: [T("Élimination d'ordre 1 : la concentration est divisée par 2 à chaque demi-vie (≈ 97 % éliminé après 5 t½).", "First-order elimination: the level halves every half-life (≈ 97% gone after 5 t½).")],
  };
}

function michaelisMenten(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const mm = (km: number, vmax: number) => (s: number) => (vmax * s) / (km + s);
  const series: Series[] = [{ points: sample(mm(2, 100), 0, 20), tone: "blue", label: T("Sans inhibiteur", "No inhibitor"), width: 3.2 }];
  const keys: Keys = [{ mark: "K", tone: "blue", text: T("Km : [S] donnant Vmax/2 — plus il est bas, plus l'affinité est grande.", "Km: the [S] giving Vmax/2 — the lower it is, the higher the affinity.") }];
  if (has(spec, /compet/) && !has(spec, /non.?compet|incompet|uncompet/)) {
    series.push({ points: sample(mm(6, 100), 0, 20), tone: "amber", label: T("Inhibiteur compétitif", "Competitive inhibitor"), dash: true });
    keys.push({ mark: "C", tone: "amber", text: T("Compétitif : Km ↑, Vmax inchangée.", "Competitive: Km ↑, Vmax unchanged.") });
  }
  if (has(spec, /non.?compet/)) {
    series.push({ points: sample(mm(2, 50), 0, 20), tone: "red", label: T("Inhibiteur non compétitif", "Non-competitive inhibitor"), dash: true });
    keys.push({ mark: "N", tone: "red", text: T("Non compétitif : Vmax ↓, Km inchangé.", "Non-competitive: Vmax ↓, Km unchanged.") });
  }
  if (has(spec, /incompet|uncompet/)) {
    series.push({ points: sample(mm(1, 50), 0, 20), tone: "violet", label: T("Inhibiteur incompétitif", "Uncompetitive inhibitor"), dash: true });
    keys.push({ mark: "U", tone: "violet", text: T("Incompétitif : Km ↓ et Vmax ↓.", "Uncompetitive: Km ↓ and Vmax ↓.") });
  }
  return {
    x: { min: 0, max: 20, label: T("Concentration en substrat [S] (mM)", "Substrate concentration [S] (mM)"), ticks: [0, 5, 10, 15, 20] },
    y: { min: 0, max: 112, label: T("Vitesse v (% de Vmax)", "Velocity v (% of Vmax)"), ticks: [0, 25, 50, 75, 100] },
    series,
    rules: [
      { y: 100, label: "Vmax", tone: "slate" },
      { x: 2, from: 0, to: 50, tone: "slate" },
      { y: 50, from: 0, to: 2, tone: "slate" },
    ],
    dots: [{ x: 2, y: 50, label: T("Km = 2 mM (Vmax/2)", "Km = 2 mM (Vmax/2)"), place: "se", tone: "blue" }],
    keys,
  };
}

function lineweaverBurk(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const line = (km: number, vmax: number, tone: Tone, label: string, dash = false): Series => {
    const slope = km / vmax;
    const end = Math.min(2, (5 - 1 / vmax) / slope);
    return { points: [[-1 / km, 0], [end, slope * end + 1 / vmax]], tone, label, dash, width: dash ? 2.4 : 3 };
  };
  const explicit = has(spec, /compet|incompet|uncompet/);
  const series: Series[] = [line(2, 1, "blue", T("Sans inhibiteur", "No inhibitor"))];
  if (!explicit || (has(spec, /compet/) && !has(spec, /non.?compet|incompet|uncompet/))) series.push(line(6, 1, "amber", T("Compétitif (même 1/Vmax)", "Competitive (same 1/Vmax)"), true));
  if (!explicit || has(spec, /non.?compet/)) series.push(line(2, 0.5, "red", T("Non compétitif (même −1/Km)", "Non-competitive (same −1/Km)"), true));
  if (has(spec, /incompet|uncompet/)) series.push(line(1, 0.5, "violet", T("Incompétitif (droites parallèles)", "Uncompetitive (parallel lines)"), true));
  return {
    x: { min: -1, max: 2, label: T("1/[S] (mM⁻¹)", "1/[S] (mM⁻¹)"), ticks: [-1, -0.5, 0, 0.5, 1, 1.5, 2] },
    y: { min: -0.6, max: 5, label: T("1/v (inverse de la vitesse)", "1/v (reciprocal velocity)"), ticks: [0, 1, 2, 3, 4, 5] },
    series,
    dots: [
      { x: 0, y: 1, label: "1/Vmax", place: "nw", tone: "blue" },
      { x: -0.5, y: 0, label: "−1/Km", place: "s", tone: "blue" },
    ],
    readout: [T("Pente = Km/Vmax · ordonnée à l'origine = 1/Vmax · abscisse à l'origine = −1/Km", "Slope = Km/Vmax · y-intercept = 1/Vmax · x-intercept = −1/Km")],
  };
}

function glucoseTolerance(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const u = en ? 100 : 1;
  const scale = (points: [number, number][]) => through(points.map(([t, g]) => [t, g * u] as [number, number]));
  const series: Series[] = [
    { points: scale([[0, 0.85], [30, 1.35], [60, 1.3], [90, 1.1], [120, 0.98], [150, 0.88], [180, 0.84]]), tone: "green", label: T("Normal", "Normal"), width: 3 },
    { points: scale([[0, 1.02], [30, 1.62], [60, 1.88], [90, 1.8], [120, 1.66], [150, 1.42], [180, 1.2]]), tone: "amber", label: T("Intolérance au glucose", "Impaired glucose tolerance"), width: 3 },
    { points: scale([[0, 1.45], [30, 2.2], [60, 2.72], [90, 2.8], [120, 2.56], [150, 2.3], [180, 2.05]]), tone: "red", label: T("Diabète", "Diabetes"), width: 3 },
  ];
  const fmt = (g: number) => (en ? `${Math.round(g * 100)} mg/dL` : `${num(g, false)} g/L`);
  return {
    x: { min: 0, max: 180, label: T("Temps après 75 g de glucose per os (min)", "Time after a 75 g oral glucose load (min)"), ticks: [0, 30, 60, 90, 120, 150, 180] },
    y: { min: 0.5 * u, max: 3 * u, label: T("Glycémie (g/L)", "Plasma glucose (mg/dL)"), ticks: [0.5, 1, 1.4, 2, 2.5, 3].map((g) => g * u) },
    series,
    rules: [
      { y: 1.4 * u, tone: "amber" },
      { y: 2 * u, tone: "red" },
      { x: 120, label: "T120", tone: "slate" },
    ],
    dots: [
      { x: 120, y: 0.98 * u, tone: "green" },
      { x: 120, y: 1.66 * u, tone: "amber" },
      { x: 120, y: 2.56 * u, tone: "red" },
    ],
    readout: [
      T(`À T120 : < ${fmt(1.4)} normal · ${fmt(1.4)} à ${fmt(1.99)} intolérance · ≥ ${fmt(2)} diabète`, `At 2 h: < ${fmt(1.4)} normal · ${fmt(1.4)}–${fmt(1.99)} impaired tolerance · ≥ ${fmt(2)} diabetes`),
      T(`À jeun ≥ ${fmt(1.26)} (deux fois) : diabète.`, `Fasting ≥ ${fmt(1.26)} (twice): diabetes.`),
    ],
  };
}

function cardiacMarkers(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const marker = (peak: number, spread: number, height: number) => (days: number) => 1 + height * Math.exp(-Math.pow(Math.log(Math.max(0.01, days * 24) / peak), 2) / (2 * spread * spread));
  return {
    x: { min: 0, max: 10, label: T("Jours après le début de la douleur", "Days after chest pain onset"), ticks: [0, 2, 4, 6, 8, 10], tick: (value) => (en ? `D${value}` : `J${value}`) },
    y: { min: 0.8, max: 100, log: true, label: T("× limite supérieure normale", "× upper reference limit"), ticks: [1, 2, 5, 10, 20, 50, 100], tick: (value) => `×${value}` },
    series: [
      { points: sample(marker(8, 0.5, 9), 0.01, 10, 300), tone: "amber", label: T("Myoglobine", "Myoglobin") },
      { points: sample(marker(24, 0.55, 7), 0.01, 10, 300), tone: "violet", label: "CK-MB" },
      { points: sample(marker(30, 0.95, 50), 0.01, 10, 300), tone: "red", label: T("Troponine", "Troponin"), width: 3.4 },
    ],
    rules: [{ y: 1, label: T("Seuil (99e percentile)", "Cut-off (99th percentile)"), tone: "slate" }],
    keys: [
      { mark: "line", tone: "amber", text: T("Myoglobine : ↑ dès 1–3 h, pic 6–12 h, normale en 24 h — précoce mais peu spécifique.", "Myoglobin: ↑ from 1–3 h, peak 6–12 h, normal by 24 h — early but non-specific.") },
      { mark: "line", tone: "violet", text: T("CK-MB : ↑ 4–6 h, pic ≈ 24 h, normale en 48–72 h — repère une récidive précoce.", "CK-MB: ↑ 4–6 h, peak ≈ 24 h, normal by 48–72 h — spots early reinfarction.") },
      { mark: "line", tone: "red", text: T("Troponine : ↑ 3–6 h (ultrasensible : 1–3 h), pic 24–48 h, élevée 7–14 jours — le marqueur de référence.", "Troponin: ↑ 3–6 h (high-sensitivity: 1–3 h), peak 24–48 h, raised 7–14 days — the reference marker.") },
    ],
    legend: false,
  };
}

function renalGlucose(spec: GraphSpec, en: boolean): Plot {
  const T = (fr: string, english: string) => (en ? english : fr);
  const u = en ? 100 : 1;
  const tm = 375;
  const filtered = (pg: number) => 125 * (pg / u);
  const reabsorbed = (pg: number) => {
    const f = filtered(pg);
    return Math.max(0, (f + tm - Math.sqrt((f - tm) * (f - tm) + 60 * 60)) / 2 - (tm - Math.sqrt(tm * tm + 3600)) / 2);
  };
  return {
    x: { min: 0, max: 6 * u, label: T("Glycémie (g/L)", "Plasma glucose (mg/dL)"), ticks: [0, 1, 2, 3, 4, 5, 6].map((g) => g * u) },
    y: { min: 0, max: 800, label: T("Glucose (mg/min)", "Glucose (mg/min)"), ticks: [0, 200, 400, 600, 800] },
    series: [
      { points: sample(filtered, 0, 6 * u), tone: "blue", label: T("Filtré", "Filtered"), width: 3 },
      { points: sample(reabsorbed, 0, 6 * u), tone: "green", label: T("Réabsorbé", "Reabsorbed"), width: 3 },
      { points: sample((pg) => filtered(pg) - reabsorbed(pg), 0, 6 * u), tone: "amber", label: T("Excrété (glycosurie)", "Excreted (glycosuria)"), width: 3 },
    ],
    rules: [
      { x: 1.8 * u, label: T("Seuil ≈ 1,8 g/L", "Threshold ≈ 180 mg/dL"), tone: "red" },
      { y: tm, label: T("Tm ≈ 375 mg/min", "Tm ≈ 375 mg/min"), tone: "green" },
    ],
    keys: [{ mark: "!", tone: "amber", text: T("Au-delà du seuil, les transporteurs SGLT2 du tubule proximal saturent : le glucose passe dans l'urine.", "Beyond the threshold the proximal tubule's SGLT2 transporters saturate: glucose spills into the urine.") }],
  };
}

function customPlot(spec: GraphSpec): Plot {
  const all = spec.custom.series.flatMap((series) => series.points);
  let xMin = Math.min(...all.map((p) => p[0]));
  let xMax = Math.max(...all.map((p) => p[0]));
  let yMin = Math.min(0, ...all.map((p) => p[1]));
  let yMax = Math.max(...all.map((p) => p[1]));
  if (xMax === xMin) xMax = xMin + 1;
  if (yMax === yMin) yMax = yMin + 1;
  const yPad = (yMax - yMin) * 0.08;
  yMax += yPad;
  if (yMin < 0) yMin -= yPad;
  const xTicks = niceTicks(xMin, xMax);
  const yTicks = niceTicks(yMin, yMax, 5);
  xMin = Math.min(xMin, xTicks[0]);
  xMax = Math.max(xMax, xTicks[xTicks.length - 1]);
  const tones: Tone[] = ["blue", "red", "green", "amber"];
  return {
    x: { min: xMin, max: xMax, label: spec.custom.x, ticks: xTicks },
    y: { min: yMin, max: Math.max(yMax, yTicks[yTicks.length - 1]), label: spec.custom.y, ticks: yTicks },
    series: spec.custom.series.map((series, i) => ({ points: series.points.length >= 3 ? through(series.points) : series.points, tone: tones[i % 4], label: series.label || undefined, width: 3 })),
  };
}

function plotOf(spec: GraphSpec): Plot {
  const en = spec.lang === "en";
  switch (spec.model) {
    case "oxyhemoglobin":
      return oxyhemoglobin(spec, en);
    case "action-potential":
      return actionPotential(spec, en);
    case "frank-starling":
      return frankStarling(spec, en);
    case "pv-loop":
      return pvLoop(spec, en);
    case "flow-volume":
      return flowVolume(spec, en);
    case "spirometry":
      return spirometry(spec, en);
    case "dose-response":
      return doseResponse(spec, en);
    case "therapeutic-index":
      return therapeuticIndex(spec, en);
    case "pharmacokinetics":
      return pharmacokinetics(spec, en);
    case "michaelis-menten":
      return michaelisMenten(spec, en);
    case "lineweaver-burk":
      return lineweaverBurk(spec, en);
    case "glucose-tolerance":
      return glucoseTolerance(spec, en);
    case "cardiac-markers":
      return cardiacMarkers(spec, en);
    case "renal-glucose":
      return renalGlucose(spec, en);
    default:
      return customPlot(spec);
  }
}

export function graphAlt(spec: GraphSpec): string {
  const plot = plotOf(spec);
  const names = plot.series.map((series) => series.label).filter(Boolean);
  return `${spec.title}. ${graphEyebrow(spec)} : ${plot.y.label} en fonction de ${plot.x.label}${names.length ? ` — ${names.join(", ")}` : ""}.`;
}

/** The curve drawn for a box `width` px wide, in the light or dark palette. */
export function renderGraph(spec: GraphSpec, options: DrawOptions): Drawing {
  const colors = options.theme === "dark" ? DARK : LIGHT;
  const W = Math.max(300, Math.round(options.width));
  const { body, defs, height } = drawPlot(plotOf(spec), W, colors, options.measure, spec.lang === "en");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" width="${W}" height="${height}" font-family='${SCHEMA_FONT}' role="img"><title>${esc(spec.title)}</title><defs>${defs}</defs>` +
    `<rect width="${W}" height="${height}" fill="${colors.bg}"/>${body}</svg>`;
  const drawing = { svg, width: W, height };
  return options.framed ? frame(drawing, { title: spec.title, note: spec.note }, { bg: colors.bg, ink: colors.ink, muted: colors.muted, faint: colors.faint }, options.measure) : drawing;
}
