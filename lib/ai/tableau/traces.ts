/**
 * Tableau Live 2.0 — the physiological traces the board computes itself (the `trace` op): ECG, action
 * potentials, arterial pressure, plasma concentration, spirogram. On the sketch's 200 × 100 canvas
 * (./sketch): the curve (a polyline sampled from the physiology below), its axes, and its named points
 * (what a `pin` labels, with the side its label goes to).
 *
 * Shared by the server (kinds and points are checked) and the client (drawing). No dependency: safe in a
 * client chunk.
 */
import { TABLEAU_TRACES, type TableauTraceKind } from "./types";
import { plainWords } from "./plates";

export type TraceSide = "up" | "down" | "left" | "right";
export interface TracePoint {
  x: number;
  y: number;
  side: TraceSide;
  words: string[];
}
/**
 * `ticks`: values written on the vertical axis at their height; `at`: the height of the time axis when it is
 * the curve's zero (a concentration, a volume), else it runs under the curve; `baseline`: the dashed
 * isoelectric line of an ECG.
 */
export interface TraceDef {
  words: string[];
  axes: { y: string; x: string; ticks: { y: number; text: string }[]; at?: number } | null;
  baseline: number | null;
  /** Reference lines (dashed), e.g. the threshold of an action potential. */
  refs: number[];
  points: Record<string, TracePoint>;
  sample: () => [number, number][];
}

const X0 = 12;
const X1 = 190;
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bump = (x: number, mu: number, sigma: number, amp: number): number => amp * Math.exp(-((x - mu) ** 2) / (2 * sigma * sigma));
const sampled = (f: (x: number) => number, step = 1): [number, number][] => {
  const out: [number, number][] = [];
  for (let x = X0; x <= X1 + 1e-9; x += step) out.push([x, f(x)]);
  return out;
};
const pt = (x: number, y: number, side: TraceSide, ...words: string[]): TracePoint => ({ x, y, side, words });

/** One normal PQRST complex (canvas units above the baseline), `t` from the start of the cycle. */
function pqrst(t: number, st = 0): number {
  let v = bump(t, 9, 2.6, 5) + bump(t, 18.2, 0.55, -2.5) + bump(t, 19.8, 0.75, 33) + bump(t, 21.6, 0.75, -8) + bump(t, 33, 3.6, 9);
  if (st) v += st * smooth(21.8, 23, t) * (1 - smooth(33, 41, t));
  return v;
}
const ECG_BASE = 64;
const ECG_CYCLE = 58;
const ecgAt = (x: number, st = 0): number => {
  const t = x - 14;
  if (t < 0) return ECG_BASE;
  return ECG_BASE - pqrst(t % ECG_CYCLE, st);
};
/** Fibrillation: no P wave, an irregular baseline and irregularly spaced QRS. */
const AF_QRS = [8, 38, 50, 84, 106, 144, 162];
const afAt = (x: number): number => {
  let v = 1 * Math.sin(x * 1.6) + 0.6 * Math.sin(x * 2.7 + 1) + 0.35 * Math.sin(x * 4.1 + 2);
  for (const q of AF_QRS) v += pqrst(x - X0 - q + 18) - bump(x - X0 - q + 18, 9, 2.6, 5);
  return ECG_BASE - v;
};

/** mV → canvas y for the action potentials. */
const neuronY = (v: number): number => 88 - (v + 90) * 0.6;
const neuronV = (x: number): number => {
  if (x < 52) return -70;
  if (x < 62) return -70 + 15 * ((x - 52) / 10) ** 1.6;
  if (x < 68) return -55 + 85 * smooth(62, 68, x);
  if (x < 84) return 30 - 110 * smooth(68, 84, x);
  return -80 + 10 * smooth(84, 124, x);
};
const cardiacY = (v: number): number => 88 - (v + 100) * 0.55;
const cardiacV = (x: number): number => {
  if (x < 40) return -90;
  if (x < 43) return -90 + 110 * smooth(40, 43, x);
  if (x < 48) return 20 - 15 * smooth(43, 48, x);
  if (x < 110) return 5 - 15 * smooth(48, 110, x) ** 1.5;
  return -10 - 80 * smooth(110, 135, x);
};
const nodalY = (v: number): number => 88 - (v + 80) * 0.75;
const nodalV = (x: number): number => {
  const cycle = (t: number): number => {
    if (t < 48) return -60 + 20 * (t / 48) ** 1.3;
    if (t < 58) return -40 + 50 * smooth(48, 58, t);
    return 10 - 70 * smooth(58, 80, t);
  };
  const t = x - X0;
  return t < 80 ? cycle(t) : cycle(t - 80);
};
const pressureY = (p: number): number => 92 - (p - 50) * 0.95;
const pressureP = (x: number): number => {
  const t = (x - 14 + ECG_CYCLE * 4) % ECG_CYCLE;
  if (t < 9) return 80 + 40 * smooth(0, 9, t);
  if (t < 22) return 120 - 24 * smooth(9, 22, t);
  if (t < 24) return 96 - 3 * smooth(22, 24, t);
  if (t < 28) return 93 + 5 * smooth(24, 28, t);
  return 98 - 18 * smooth(28, 58, t) ** 0.8;
};
const PK = { ka: 1.2, ke: 0.17, hours: 24 };
const pkC = (h: number): number => Math.max(0, Math.exp(-PK.ke * h) - Math.exp(-PK.ka * h));
const PK_TMAX = Math.log(PK.ka / PK.ke) / (PK.ka - PK.ke);
const PK_CMAX = pkC(PK_TMAX);
const pkX = (h: number): number => 14 + (h / PK.hours) * 176;
const pkY = (h: number): number => 90 - (70 * pkC(h)) / PK_CMAX;
const spiroY = (litres: number): number => 90 - litres * 12;
const spiroV = (x: number): number => {
  const tidal = (t: number) => 2.4 + 0.25 * (1 - Math.cos((2 * Math.PI * t) / 19));
  if (x < 69) return tidal(x - X0);
  if (x < 84) return 2.4 + 3.2 * smooth(69, 84, x);
  if (x < 100) return 5.6 - 4.4 * smooth(84, 100, x);
  if (x < 114) return 1.2 + 1.2 * smooth(100, 114, x);
  return tidal(x - 114);
};

export const TRACES: Record<TableauTraceKind, TraceDef> = {
  ecg: {
    words: ["ecg", "electrocardiogramme", "electrocardiogram", "ekg", "rythme sinusal", "sinus rhythm"],
    axes: null,
    baseline: ECG_BASE,
    refs: [],
    // The waves on the middle complex, the intervals on its neighbours: their callouts never pile up on one beat.
    points: {
      p: pt(81, 59, "up", "onde p", "p wave", "p"),
      qrs: pt(91.8, 31, "up", "complexe qrs", "qrs complex", "qrs", "onde r", "r"),
      q: pt(90.2, 65, "left", "onde q", "q wave", "q"),
      s: pt(93.6, 70, "down", "onde s", "s wave", "s"),
      t: pt(105, 55, "up", "onde t", "t wave", "t", "repolarisation ventriculaire"),
      st: pt(98.5, 64, "down", "segment st", "st segment", "st"),
      pr: pt(84 - ECG_CYCLE, 64, "down", "intervalle pr", "pr interval", "espace pr", "pr"),
      qt: pt(100 + ECG_CYCLE, 76, "down", "intervalle qt", "qt interval", "qt"),
    },
    sample: () => sampled((x) => ecgAt(x), 0.5),
  },
  ecg_st: {
    words: ["sus decalage st", "st elevation", "stemi", "infarctus", "lesion sous epicardique", "onde de pardee"],
    axes: null,
    baseline: ECG_BASE,
    refs: [],
    points: {
      st: pt(99, 55, "up", "sus decalage st", "st elevation", "segment st", "st", "onde de pardee"),
      qrs: pt(91.8, 31, "up", "complexe qrs", "qrs", "r"),
      t: pt(106, 48.5, "right", "onde t", "t wave", "t"),
      p: pt(81 - ECG_CYCLE, 59, "up", "onde p", "p wave", "p"),
      ligne: pt(130, 64, "down", "ligne isoelectrique", "isoelectric line", "isoelectrique"),
    },
    sample: () => sampled((x) => ecgAt(x, 7), 0.5),
  },
  ecg_af: {
    words: ["fibrillation atriale", "fibrillation auriculaire", "atrial fibrillation", "af", "fa", "acfa"],
    axes: null,
    baseline: ECG_BASE,
    refs: [],
    points: {
      qrs: pt(63.8, 31.5, "up", "qrs irreguliers", "complexes qrs", "qrs", "irregular qrs"),
      f: pt(36, 66, "down", "ondes f", "tremulation", "fibrillation", "f waves", "f"),
      rr: pt(81, 76, "down", "rr irreguliers", "intervalles rr", "rr", "irregular rr"),
      p: pt(146, 62, "up", "absence d onde p", "pas d onde p", "no p wave", "p"),
    },
    sample: () => sampled(afAt, 0.5),
  },
  ap_neuron: {
    words: ["potentiel d action", "potentiel d action neuronal", "action potential", "neuronal action potential", "pa"],
    axes: { y: "mV", x: "t", ticks: [{ y: neuronY(30), text: "+30" }, { y: neuronY(0), text: "0" }, { y: neuronY(-70), text: "−70" }] },
    baseline: null,
    refs: [neuronY(-55)],
    points: {
      repos: pt(30, neuronY(-70), "up", "potentiel de repos", "repos", "resting potential", "rest"),
      seuil: pt(61.5, neuronY(-55), "left", "seuil", "seuil d excitation", "threshold"),
      depolarisation: pt(65.3, neuronY(-5), "left", "depolarisation", "depolarization", "entree de na"),
      pic: pt(68, neuronY(30), "up", "pic", "overshoot", "inversion de polarite", "peak"),
      repolarisation: pt(76, neuronY(-25), "right", "repolarisation", "repolarization", "sortie de k"),
      hyperpolarisation: pt(84, neuronY(-80), "down", "hyperpolarisation", "hyperpolarization", "post hyperpolarisation", "undershoot"),
    },
    sample: () => sampled((x) => neuronY(neuronV(x)), 0.5),
  },
  ap_cardiac: {
    words: ["potentiel d action cardiaque", "potentiel d action ventriculaire", "cardiac action potential", "ventricular action potential", "myocyte"],
    axes: { y: "mV", x: "t", ticks: [{ y: cardiacY(20), text: "+20" }, { y: cardiacY(0), text: "0" }, { y: cardiacY(-90), text: "−90" }] },
    baseline: null,
    refs: [],
    points: {
      phase0: pt(41.5, cardiacY(-35), "left", "phase 0", "depolarisation rapide", "rapid depolarization", "0"),
      phase1: pt(45.5, cardiacY(12), "up", "phase 1", "repolarisation precoce", "early repolarization", "1"),
      phase2: pt(80, cardiacY(-1), "up", "phase 2", "plateau", "2"),
      phase3: pt(124, cardiacY(-57), "right", "phase 3", "repolarisation", "repolarization", "3"),
      phase4: pt(165, cardiacY(-90), "up", "phase 4", "potentiel de repos", "resting potential", "repos", "4"),
    },
    sample: () => sampled((x) => cardiacY(cardiacV(x)), 0.5),
  },
  ap_nodal: {
    words: ["potentiel d action nodal", "potentiel pacemaker", "noeud sinusal", "pacemaker potential", "sinus node", "automatisme"],
    axes: { y: "mV", x: "t", ticks: [{ y: nodalY(0), text: "0" }, { y: nodalY(-60), text: "−60" }] },
    baseline: null,
    refs: [nodalY(-40)],
    points: {
      phase4: pt(36, nodalY(-52), "down", "phase 4", "depolarisation diastolique lente", "prepotentiel", "pacemaker potential", "slow diastolic depolarization", "4"),
      seuil: pt(60, nodalY(-40), "left", "seuil", "threshold"),
      phase0: pt(65.5, nodalY(-11), "left", "phase 0", "depolarisation", "entree de calcium", "0"),
      phase3: pt(81, nodalY(-25), "right", "phase 3", "repolarisation", "3"),
    },
    sample: () => sampled((x) => nodalY(nodalV(x)), 0.5),
  },
  pressure: {
    words: ["pression arterielle", "onde de pression", "courbe de pression", "arterial pressure", "blood pressure", "pa"],
    axes: { y: "mmHg", x: "t", ticks: [{ y: pressureY(120), text: "120" }, { y: pressureY(80), text: "80" }] },
    baseline: null,
    refs: [],
    points: {
      systolique: pt(81, pressureY(120), "up", "pression systolique", "pas", "systolic pressure", "systole", "systolique"),
      diastolique: pt(72, pressureY(80), "down", "pression diastolique", "pad", "diastolic pressure", "diastole", "diastolique"),
      incisure: pt(95.8, pressureY(93), "up", "incisure dicrote", "incisure", "dicrotic notch", "fermeture aortique"),
      differentielle: pt(134.5, pressureY(100), "right", "pression differentielle", "pression pulsee", "pulse pressure"),
    },
    sample: () => sampled((x) => pressureY(pressureP(x)), 0.5),
  },
  pk: {
    words: ["pharmacocinetique", "concentration plasmatique", "courbe de concentration", "pharmacokinetics", "plasma concentration"],
    axes: { y: "C", x: "t", ticks: [], at: 90 },
    baseline: null,
    refs: [],
    points: {
      cmax: pt(pkX(PK_TMAX), pkY(PK_TMAX), "up", "cmax", "concentration maximale", "pic plasmatique", "peak concentration"),
      tmax: pt(pkX(PK_TMAX), 90, "down", "tmax", "temps du pic", "time to peak"),
      absorption: pt(pkX(0.7), pkY(0.7), "right", "absorption", "phase d absorption", "absorption phase"),
      elimination: pt(pkX(11.5), pkY(11.5), "up", "elimination", "phase d elimination", "elimination phase", "demi vie", "half life"),
    },
    sample: () => {
      const out: [number, number][] = [];
      for (let h = 0; h <= PK.hours + 1e-9; h += 0.125) out.push([pkX(h), pkY(h)]);
      return out;
    },
  },
  spiro: {
    words: ["spirometrie", "spirogramme", "volumes pulmonaires", "spirometry", "lung volumes"],
    axes: { y: "V", x: "t", ticks: [], at: 90 },
    baseline: null,
    refs: [],
    points: {
      vt: pt(21.5, spiroY(2.9), "up", "volume courant", "vt", "tidal volume"),
      vri: pt(77, spiroY(4.2), "left", "volume de reserve inspiratoire", "vri", "inspiratory reserve volume", "irv"),
      cv: pt(92, spiroY(3.4), "right", "capacite vitale", "cv", "vital capacity", "vc"),
      vre: pt(100, spiroY(1.2), "down", "volume de reserve expiratoire", "vre", "expiratory reserve volume", "erv"),
      crf: pt(152, spiroY(2.4), "down", "capacite residuelle fonctionnelle", "crf", "functional residual capacity", "frc"),
    },
    sample: () => sampled((x) => spiroY(spiroV(x)), 0.5),
  },
};

function lookup(raw: unknown, entries: [string, string[]][]): string | null {
  if (typeof raw !== "string") return null;
  const q = plainWords(raw);
  if (!q) return null;
  const underscored = q.replace(/ /g, "_");
  for (const [key, words] of entries) if (key === underscored || words.some((w) => plainWords(w) === q)) return key;
  if (q.length < 3) return null;
  let best: { key: string; len: number } | null = null;
  for (const [key, words] of entries) {
    for (const w of words.map(plainWords)) {
      if (w.length < 3) continue;
      const hit = ` ${q} `.includes(` ${w} `) || ` ${w} `.includes(` ${q} `);
      if (hit && (!best || w.length > best.len)) best = { key, len: w.length };
    }
  }
  return best?.key ?? null;
}

export function traceKind(raw: unknown): TableauTraceKind | null {
  return lookup(
    raw,
    TABLEAU_TRACES.map((kind) => [kind, TRACES[kind].words])
  ) as TableauTraceKind | null;
}

export function tracePoint(kind: TableauTraceKind, raw: unknown): string | null {
  return lookup(raw, Object.entries(TRACES[kind].points).map(([key, point]) => [key, point.words]));
}

/** The curve as a path on the canvas (one decimal). */
export function tracePath(kind: TableauTraceKind): string {
  return TRACES[kind]
    .sample()
    .map(([x, y], i) => `${i ? "L" : "M"}${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`)
    .join("");
}
