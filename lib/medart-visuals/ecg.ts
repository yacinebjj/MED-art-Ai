/**
 * MedArt ECG — a tracing a student would meet on the ward, not a sketch of
 * one. The Copilot names the rhythm and the findings (```medart-schema
 * {"type":"ecg",…}); this engine simulates the heart's electrical vector beat
 * by beat — P, QRS and T as waves of a 3-D dipole, projected on the twelve
 * leads' real axes — so every lead is consistent with every other: an
 * inferior STEMI raises ST in DII, DIII, aVF and mirrors it in DI and aVL
 * because the physics says so, not because a model drew it.
 *
 * Drawn on true ECG paper (1 mm and 5 mm squares, 25 mm/s, 10 mm/mV, the
 * calibration pulse) or, in the dark theme, on a monitor. Intervals are
 * measured on the simulated signal itself: the zoomed complex, its calipers
 * and the table of values always tell the truth about the tracing shown.
 */

import { SCHEMA_FONT, clamp, clean, esc, frame, hashText, haloText, n, normal, pathOf, randomFrom, simplify, smoothstep, wrap, type DrawOptions, type Drawing, type Lang, type Measure, type Point } from "./kit";

export type EcgRhythm = "sinus" | "af" | "flutter" | "svt" | "vt" | "vf" | "torsades" | "asystole" | "avb1" | "wenckebach" | "mobitz2" | "avb3" | "pvc" | "paced";
export type EcgFinding =
  | "stemi-anterior"
  | "stemi-inferior"
  | "stemi-lateral"
  | "st-depression"
  | "pericarditis"
  | "lvh"
  | "lbbb"
  | "rbbb"
  | "hyperkalemia"
  | "hypokalemia"
  | "long-qt"
  | "short-qt"
  | "wpw"
  | "pe"
  | "brugada"
  | "q-inferior"
  | "q-anterior";
export type EcgMark = "p" | "pr" | "qrs" | "qt" | "rr" | "waves";
type LeadName = "I" | "II" | "III" | "aVR" | "aVL" | "aVF" | "V1" | "V2" | "V3" | "V4" | "V5" | "V6";
type Vec = [number, number, number];

export interface EcgSpec {
  type: "ecg";
  title: string;
  note: string;
  lang: Lang;
  rhythm: EcgRhythm;
  /** Beats per minute: the ventricles' rate, the atria's in a complete block. */
  rate: number;
  /** Complete block only: the escape rhythm's rate and origin. */
  escapeRate: number;
  escape: "junctional" | "ventricular";
  /** Flutter: atrial waves per conducted beat (0: variable). */
  conduction: number;
  /** Ventricular extrasystoles: one now and then, every other beat, every third. */
  pattern: "isolated" | "bigeminy" | "trigeminy";
  findings: EcgFinding[];
  layout: "12" | "strip";
  lead: LeadName;
  marks: EcgMark[];
}

// --- Words ----------------------------------------------------------------------------

const RHYTHM_NAMES: Record<EcgRhythm, [string, string]> = {
  sinus: ["Rythme sinusal", "Sinus rhythm"],
  af: ["Fibrillation atriale", "Atrial fibrillation"],
  flutter: ["Flutter atrial", "Atrial flutter"],
  svt: ["Tachycardie jonctionnelle", "Supraventricular tachycardia"],
  vt: ["Tachycardie ventriculaire", "Ventricular tachycardia"],
  vf: ["Fibrillation ventriculaire", "Ventricular fibrillation"],
  torsades: ["Torsades de pointes", "Torsades de pointes"],
  asystole: ["Asystolie", "Asystole"],
  avb1: ["BAV du 1er degré", "First-degree AV block"],
  wenckebach: ["BAV 2 Mobitz I (Wenckebach)", "Mobitz I (Wenckebach)"],
  mobitz2: ["BAV 2 Mobitz II", "Mobitz II block"],
  avb3: ["BAV complet (3e degré)", "Complete heart block"],
  pvc: ["Extrasystoles ventriculaires", "Premature ventricular beats"],
  paced: ["Rythme électro-entraîné", "Paced rhythm"],
};

const FINDING_NAMES: Record<EcgFinding, [string, string]> = {
  "stemi-anterior": ["STEMI antérieur", "Anterior STEMI"],
  "stemi-inferior": ["STEMI inférieur", "Inferior STEMI"],
  "stemi-lateral": ["STEMI latéral", "Lateral STEMI"],
  "st-depression": ["Sous-décalage ST diffus", "Diffuse ST depression"],
  pericarditis: ["Péricardite aiguë", "Acute pericarditis"],
  lvh: ["HVG avec surcharge", "LVH with strain"],
  lbbb: ["Bloc de branche gauche", "Left bundle branch block"],
  rbbb: ["Bloc de branche droit", "Right bundle branch block"],
  hyperkalemia: ["Hyperkaliémie", "Hyperkalaemia"],
  hypokalemia: ["Hypokaliémie", "Hypokalaemia"],
  "long-qt": ["QT long", "Long QT"],
  "short-qt": ["QT court", "Short QT"],
  wpw: ["Préexcitation (WPW)", "Pre-excitation (WPW)"],
  pe: ["Aspect S1Q3T3 (embolie pulmonaire)", "S1Q3T3 (pulmonary embolism)"],
  brugada: ["Brugada type 1", "Brugada type 1"],
  "q-inferior": ["Ondes Q inférieures (séquelle)", "Inferior Q waves (old MI)"],
  "q-anterior": ["Ondes Q antérieures (séquelle)", "Anterior Q waves (old MI)"],
};

const RHYTHM_WORDS: [EcgRhythm, RegExp][] = [
  ["vf", /fibrillation ?ventric|^vf\b|^fv\b|v-?fib/],
  ["torsades", /torsad/],
  ["vt", /tachycardie ?ventric|ventricular ?tachy|^vt\b|^tv\b/],
  ["af", /fibrillation|^af\b|^fa\b|a-?fib|^acfa/],
  ["flutter", /flutter/],
  ["asystole", /asystol/],
  ["avb3", /bav ?(?:3|iii)|3e? ?degr|third|troisi[eè]me|complet|complete|avb ?3/],
  ["mobitz2", /mobitz ?(?:ii|2)|type ?(?:ii|2)/],
  ["wenckebach", /wenckebach|mobitz|luciani|bav ?(?:2|ii)|second/],
  ["avb1", /bav ?(?:1|i)\b|1er|premier|first|avb ?1/],
  ["svt", /svt|tsv|jonction|junction|nodal|avnrt|r[eé]entr|bouveret|supra/],
  ["pvc", /extrasystol|^esv|pvc|premature|bigemin|trigemin/],
  ["paced", /pace|stimul|entra[iî]n/],
];

const FINDING_WORDS: [EcgFinding | "stemi" | "q", RegExp][] = [
  ["brugada", /brugada/],
  ["pericarditis", /p[eé]ricard/],
  ["wpw", /wpw|wolff|pr[eé].?excit/],
  ["pe", /embol|s1 ?q3|\bpe\b|\bep\b/],
  ["lbbb", /bbg|lbbb|branche gauche|left bundle/],
  ["rbbb", /bbd|rbbb|branche droit|right bundle/],
  ["lvh", /hvg|lvh|hypertroph/],
  ["hyperkalemia", /hyper ?k/],
  ["hypokalemia", /hypo ?k/],
  ["long-qt", /qt.?long|long.?qt|lqt|allong/],
  ["short-qt", /qt.?court|short.?qt/],
  ["q", /onde ?q|q ?wave|n[eé]crose|s[eé]quelle|ancien|old|\bq\b/],
  ["st-depression", /sous.?d[eé]cal|depress|isch[eé]m|nstemi|subendo/],
  ["stemi", /stemi|st ?\+|sus.?d[eé]cal|elevat|[eé]l[eé]vation|infarct|idm|sca/],
];

const PLAIN_RHYTHMS = new Set<EcgRhythm>(["vf", "torsades", "asystole"]);
const MORPHOLOGY = new Set<EcgFinding>(["stemi-anterior", "stemi-inferior", "stemi-lateral", "st-depression", "pericarditis", "lvh", "lbbb", "rbbb", "wpw", "pe", "brugada", "q-inferior", "q-anterior"]);

function words(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => (typeof item === "string" ? item : "")).filter(Boolean);
  return typeof value === "string" ? value.split(/[,;+]/) : [];
}

function numberIn(value: unknown): number {
  if (typeof value === "number") return value;
  const match = typeof value === "string" ? /\d+(?:[.,]\d+)?/.exec(value) : null;
  return match ? parseFloat(match[0].replace(",", ".")) : NaN;
}

function leadOf(value: unknown): LeadName | null {
  const word = String(value ?? "").trim().toUpperCase().replace(/^D(?=[I1-3])/, "");
  const map: Record<string, LeadName> = { I: "I", "1": "I", II: "II", "2": "II", III: "III", "3": "III", AVR: "aVR", AVL: "aVL", AVF: "aVF" };
  if (map[word]) return map[word];
  const chest = /^V([1-6])$/.exec(word);
  return chest ? (`V${chest[1]}` as LeadName) : null;
}

/** The tracing a block asks for, normalized and bounded (the record is the block's JSON object, its type an ECG). */
export function parseEcg(record: Record<string, unknown>): EcgSpec {
  const lang: Lang = /^en/i.test(String(record.lang ?? "")) ? "en" : "fr";
  const rhythmWord = `${String(record.rhythm ?? record.rythme ?? record.rhythme ?? "")}`.toLowerCase();
  let rhythm: EcgRhythm = "sinus";
  for (const [name, pattern] of RHYTHM_WORDS) {
    if (pattern.test(rhythmWord)) {
      rhythm = name;
      break;
    }
  }
  const findings: EcgFinding[] = [];
  const add = (finding: EcgFinding) => {
    if (!findings.includes(finding) && findings.length < 4) findings.push(finding);
  };
  for (const raw of words(record.findings ?? record.anomalies ?? record.signs ?? record.signes)) {
    const word = raw.trim().toLowerCase();
    for (const [name, pattern] of FINDING_WORDS) {
      if (!pattern.test(word)) continue;
      if (name === "stemi") add(/inf[eé]r/.test(word) ? "stemi-inferior" : /lat[eé]r/.test(word) ? "stemi-lateral" : "stemi-anterior");
      else if (name === "q") add(/inf[eé]r/.test(word) ? "q-inferior" : "q-anterior");
      else add(name);
      break;
    }
  }
  if (findings.includes("lbbb") && findings.includes("rbbb")) findings.splice(findings.indexOf("rbbb"), 1);
  if (findings.includes("long-qt") && findings.includes("short-qt")) findings.splice(findings.indexOf("short-qt"), 1);
  if (findings.includes("hyperkalemia") && findings.includes("hypokalemia")) findings.splice(findings.indexOf("hypokalemia"), 1);

  const defaults: Record<EcgRhythm, number> = { sinus: 75, af: 110, flutter: 150, svt: 180, vt: 170, vf: 0, torsades: 60, asystole: 0, avb1: 70, wenckebach: 80, mobitz2: 80, avb3: 80, pvc: 75, paced: 70 };
  let rate = numberIn(record.rate ?? record.fc ?? record.hr ?? record.frequence ?? record["fréquence"]);
  if (!Number.isFinite(rate)) rate = rhythm === "sinus" && /tachy/.test(rhythmWord) ? 120 : rhythm === "sinus" && /brady/.test(rhythmWord) ? 45 : defaults[rhythm];
  rate = clamp(Math.round(rate), rhythm === "vt" || rhythm === "svt" ? 120 : 30, rhythm === "sinus" || rhythm === "pvc" ? 180 : 240);
  if (rhythm === "torsades") rate = clamp(rate, 40, 80);
  const conductionWord = String(record.conduction ?? record.ratio ?? "");
  const rateGiven = Number.isFinite(numberIn(record.rate ?? record.fc ?? record.hr));
  // Flutter: 4:1 unless said otherwise — its sawtooth then shows between the beats.
  const conduction = /var|irr/i.test(conductionWord) ? 0 : clamp(Math.round(numberIn(conductionWord)) || (rhythm === "flutter" && rateGiven ? Math.round(300 / rate) : 4), 2, 4);
  if (rhythm === "flutter") rate = conduction ? Math.round(300 / conduction) : 100;
  const escapeWord = String(record.escape ?? record.echappement ?? record["échappement"] ?? "").toLowerCase();
  const escape = /jonc|junc|nod|fin/.test(escapeWord) ? "junctional" : "ventricular";
  const escapeRate = clamp(Math.round(numberIn(record.escapeRate ?? record.ventricularRate ?? record.qrsRate)) || (escape === "junctional" ? 45 : 36), 20, 60);
  const patternWord = String(record.pattern ?? record.type_esv ?? rhythmWord).toLowerCase();
  const pattern = /bigemin/.test(patternWord) ? "bigeminy" : /trigemin/.test(patternWord) ? "trigeminy" : "isolated";

  const layoutWord = String(record.layout ?? record.leads ?? record.derivations ?? record["dérivations"] ?? "").toLowerCase();
  const morphology = findings.some((finding) => MORPHOLOGY.has(finding));
  let layout: "12" | "strip" = /12|douze|twelve|full|complet/.test(layoutWord) ? "12" : /strip|rhythm|rythme|long|monitor|scope|d ?ii|dii|single|une/.test(layoutWord) ? "strip" : morphology ? "12" : "strip";
  if (PLAIN_RHYTHMS.has(rhythm)) layout = "strip";

  const marks: EcgMark[] = [];
  for (const raw of words(record.marks ?? record.calipers ?? record.measures ?? record.mesures ?? record.annotations)) {
    const word = raw.trim().toLowerCase();
    const mark: EcgMark | null = /onde|wave|pqrst|lettre/.test(word) ? "waves" : /^qtc?\b|qt/.test(word) ? "qt" : /qrs/.test(word) ? "qrs" : /^pr|pr\b|pq/.test(word) ? "pr" : /rr|fc|rate|fr[eé]q/.test(word) ? "rr" : /^p\b/.test(word) ? "p" : null;
    if (mark && !marks.includes(mark)) marks.push(mark);
  }
  if (!marks.length && !PLAIN_RHYTHMS.has(rhythm)) {
    if (rhythm === "sinus" && !findings.length) marks.push("waves", "pr", "qrs", "qt");
    else if (rhythm === "avb1" || findings.includes("wpw")) marks.push("pr", "qrs");
    else if (findings.includes("long-qt") || findings.includes("short-qt")) marks.push("qt");
    else if (findings.includes("hyperkalemia") || findings.includes("hypokalemia")) marks.push("waves");
  }
  const title = clean(record.title, 110) || (findings.length ? FINDING_NAMES[findings[0]][lang === "en" ? 1 : 0] : RHYTHM_NAMES[rhythm][lang === "en" ? 1 : 0]);
  return {
    type: "ecg",
    title,
    note: clean(record.note, 220),
    lang,
    rhythm,
    rate,
    escapeRate,
    escape,
    conduction,
    pattern,
    findings,
    layout,
    lead: leadOf(record.lead ?? record.derivation ?? record["dérivation"]) ?? (rhythm === "af" && layout === "strip" ? "V1" : "II"),
    marks: marks.slice(0, 5),
  };
}

/** What the tracing shows, in words: its rhythm, its rate and its findings. */
function rhythmCaption(spec: EcgSpec): string {
  const en = spec.lang === "en";
  const name = RHYTHM_NAMES[spec.rhythm][en ? 1 : 0];
  switch (spec.rhythm) {
    case "sinus":
      return `${spec.rate > 100 ? (en ? "Sinus tachycardia" : "Tachycardie sinusale") : spec.rate < 60 ? (en ? "Sinus bradycardia" : "Bradycardie sinusale") : name} · ${spec.rate}/min`;
    case "af":
      return en ? `${name} · mean rate ≈ ${spec.rate}/min` : `${name} · FC moyenne ≈ ${spec.rate}/min`;
    case "flutter":
      return spec.conduction ? `${name} ${spec.conduction}:1 · ${spec.rate}/min` : `${name} · ${en ? "variable block" : "conduction variable"}`;
    case "avb3":
      return en ? `${name} · P ${spec.rate}/min · QRS ${spec.escapeRate}/min` : `${name} · P ${spec.rate}/min · QRS ${spec.escapeRate}/min`;
    case "mobitz2":
      return `${name} · 3:2`;
    case "pvc":
      return `${name}${spec.pattern === "bigeminy" ? (en ? " · bigeminy" : " · bigéminisme") : spec.pattern === "trigeminy" ? (en ? " · trigeminy" : " · trigéminisme") : ""}`;
    case "vf":
    case "asystole":
      return name;
    case "paced":
      return `${name} · VVI ${spec.rate}/min`;
    default:
      return `${name} · ${spec.rate}/min`;
  }
}

export function ecgEyebrow(spec: EcgSpec): string {
  if (spec.lang === "en") return spec.layout === "12" ? "12-lead ECG" : "ECG strip";
  return spec.layout === "12" ? "ECG 12 dérivations" : "Tracé ECG";
}

export function ecgAlt(spec: EcgSpec): string {
  const en = spec.lang === "en";
  const findings = spec.findings.map((finding) => FINDING_NAMES[finding][en ? 1 : 0]);
  return `${spec.title}. ${en ? "ECG" : "ECG"} : ${[rhythmCaption(spec), ...findings].join(", ")}.`;
}

// --- The heart's electrical vector ------------------------------------------------------
// x: towards the patient's left, y: downwards, z: forwards (towards V1–V2).

const unit = (x: number, y: number, z: number): Vec => {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
};

/** Each lead's axis and gain: limb leads on the hexaxial frame, chest leads around the thorax. */
const LEADS: Record<LeadName, [number, number, number, number]> = {
  I: [1, 0, 0, 1],
  II: [0.5, 0.866, 0, 1],
  III: [-0.5, 0.866, 0, 1],
  aVR: [-0.866, -0.5, 0, 0.9],
  aVL: [0.866, -0.5, 0, 0.9],
  aVF: [0, 1, 0, 0.9],
  V1: [-0.5, 0, 0.86, 1.1],
  V2: [-0.09, 0, 0.99, 1.5],
  V3: [0.26, 0.12, 0.96, 1.6],
  V4: [0.57, 0.15, 0.81, 1.5],
  V5: [0.87, 0.15, 0.5, 1.2],
  V6: [0.99, 0.12, 0.09, 1],
};
const LEAD_ORDER: LeadName[] = ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"];

const DT = 2;
const SPAN = 10000;

/** One wave of the vector: a bell (sharper when `p` < 2), steeper on one side when `sl` ≠ `sr`. Times in ms. */
interface Wave {
  c: number;
  sl: number;
  sr: number;
  p: number;
  d: Vec;
  a: number;
}

/** A shift of the baseline held from `from` to `to` (an ST segment, a PR segment). */
interface Plateau {
  from: number;
  rise: number;
  to: number;
  fall: number;
  d: Vec;
  a: number;
}

interface Part {
  waves: Wave[];
  plateaus: Plateau[];
}

interface Ventricle extends Part {
  qrs: number;
  qt: number;
  spike: boolean;
}

type BeatKind = "n" | "v" | "paced" | "j";

interface Beat {
  p: number | null;
  q: number | null;
  kind: BeatKind;
  pr: number;
}

interface BeatInfo {
  pOn: number | null;
  pEnd: number | null;
  qOn: number | null;
  j: number;
  tEnd: number;
  kind: BeatKind;
  rr: number;
  /** A P wave no QRS follows: blocked (2nd degree) or dissociated (complete block, VT). */
  lone: boolean;
}

interface Signal {
  t0: number;
  n: number;
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
  extra: Partial<Record<LeadName, Float64Array>>;
  phase: number[];
  beats: BeatInfo[];
}

const wave = (c: number, s: number, d: Vec, a: number, p = 2, sr = s): Wave => ({ c, sl: s, sr, p, d, a });

const STEMI: [EcgFinding, Vec][] = [
  ["stemi-anterior", unit(0.15, -0.3, 0.95)],
  ["stemi-inferior", unit(-0.25, 0.95, -0.05)],
  ["stemi-lateral", unit(0.85, -0.45, 0.1)],
];

/** Depolarization and repolarization of the ventricles for one beat (times from the QRS onset). */
function ventricle(kind: BeatKind, f: Set<EcgFinding>, rr: number, torsades: boolean): Ventricle {
  let waves: Wave[];
  let qrs: number;
  let discordant = false;
  if (kind === "v") {
    waves = [wave(35, 20, unit(-0.35, -0.75, 0.45), 1.3, 1.8), wave(95, 26, unit(-0.2, -0.6, 0.35), 1, 1.8)];
    qrs = 165;
    discordant = true;
  } else if (kind === "paced") {
    waves = [wave(45, 20, unit(0.3, -0.75, -0.55), 1.2, 1.8), wave(105, 22, unit(0.2, -0.6, -0.5), 0.9, 1.8)];
    qrs = 165;
    discordant = true;
  } else if (f.has("lbbb")) {
    waves = [wave(25, 14, unit(0.6, 0.3, -0.5), 0.7, 1.7), wave(70, 18, unit(0.8, 0.25, -0.55), 1.15, 1.7), wave(110, 16, unit(0.7, 0.1, -0.6), 0.85, 1.7)];
    qrs = 150;
    discordant = true;
  } else {
    let septal = wave(12, 7, unit(-0.45, 0.2, 0.85), 0.25, 1.6);
    let main = unit(0.75, 0.55, -0.2);
    let mainAmp = 1.6;
    let mainWidth = 10;
    let terminal = wave(68, 9, unit(-0.55, -0.45, -0.7), 0.45, 1.6);
    qrs = 92;
    if (f.has("lvh")) {
      main = unit(0.78, 0.45, -0.42);
      mainAmp = 2.8;
      mainWidth = 11;
      terminal = wave(70, 9, terminal.d, 0.6, 1.6);
      qrs = 100;
    }
    if (f.has("q-inferior")) {
      septal = wave(14, 9, unit(-0.1, -0.9, 0.2), 0.5, 1.6);
      main = unit(0.85, 0.3, -0.2);
    }
    if (f.has("q-anterior")) {
      septal = wave(14, 9, unit(0.25, 0.1, -0.95), 0.55, 1.6);
      main = unit(0.8, 0.5, -0.35);
    }
    if (f.has("pe")) {
      septal = wave(12, 7, unit(0.3, -0.6, 0.7), 0.3, 1.6);
      main = unit(0.55, 0.75, -0.2);
      terminal = wave(70, 10, unit(-0.9, -0.05, -0.3), 0.65, 1.6);
    }
    waves = [septal, wave(42, mainWidth, main, mainAmp, 1.6), terminal];
    if (f.has("rbbb")) {
      waves.push(wave(112, 13, unit(-0.65, 0.05, 0.76), 0.75, 1.7));
      qrs = 140;
    }
    if (f.has("wpw")) {
      waves = waves.map((w) => ({ ...w, c: w.c + 30 }));
      waves.unshift(wave(36, 20, main, 0.5));
      qrs += 30;
    }
  }
  if (f.has("hyperkalemia") && kind === "n") {
    waves = waves.map((w) => ({ ...w, c: w.c * 1.2, sl: w.sl * 1.3, sr: w.sr * 1.3 }));
    qrs = Math.round(qrs * 1.22);
  }

  let factor = f.has("long-qt") ? 1.38 : f.has("short-qt") ? 0.8 : 1;
  if (torsades) factor = 1.45;
  if (f.has("hypokalemia")) factor *= 1.08;
  if (f.has("hyperkalemia")) factor *= 0.94;
  const qt = Math.round(400 * Math.sqrt(clamp(rr, 300, 2000) / 1000) * factor + Math.max(0, qrs - 92) * 0.6);
  let tc = 0.78 * qt;
  let tl = 0.15 * qt;
  let tr = 0.09 * qt;
  let tDir = unit(0.7, 0.6, 0.25);
  let tAmp = 0.35;
  const plateaus: Plateau[] = [];
  if (discordant) {
    const mean = waves.reduce<Vec>((sum, w) => [sum[0] + w.a * w.d[0], sum[1] + w.a * w.d[1], sum[2] + w.a * w.d[2]], [0, 0, 0]);
    tDir = unit(-mean[0], -mean[1], -mean[2]);
    tAmp = 0.45;
    plateaus.push({ from: qrs - 12, rise: 24, to: tc, fall: tr * 2, d: tDir, a: 0.1 });
  } else {
    if (f.has("rbbb")) tDir = unit(0.7, 0.6, -0.35);
    if (f.has("pe")) tDir = unit(0.75, 0.2, -0.45);
    if (f.has("q-anterior")) tDir = unit(0.75, 0.55, -0.45);
    if (f.has("q-inferior")) tDir = unit(0.85, 0.2, 0.3);
    if (f.has("lvh")) {
      tDir = unit(-0.65, -0.25, 0.45);
      tAmp = 0.3;
      plateaus.push({ from: qrs - 6, rise: 22, to: tc, fall: tr * 2, d: tDir, a: 0.08 });
    }
    if (f.has("wpw")) tAmp *= 0.7;
    if (f.has("hyperkalemia")) {
      tDir = unit(0.55, 0.55, 0.6);
      tAmp = 0.95;
      tc = 0.74 * qt;
      tl = 0.085 * qt;
      tr = 0.07 * qt;
    }
    if (f.has("hypokalemia")) {
      tAmp *= 0.35;
      waves.push(wave(qt + 80, 38, tDir, 0.14));
      plateaus.push({ from: qrs, rise: 30, to: tc, fall: tr * 2, d: unit(-tDir[0], -tDir[1], -tDir[2]), a: 0.05 });
    }
    for (const [finding, d] of STEMI) {
      if (!f.has(finding)) continue;
      plateaus.push({ from: qrs - 8, rise: 16, to: tc, fall: tr * 1.6, d, a: 0.32 });
      waves.push(wave(tc, tl * 0.8, d, 0.3, 2, tr));
    }
    if (f.has("st-depression")) {
      plateaus.push({ from: qrs - 4, rise: 22, to: tc - 0.08 * qt, fall: tr * 1.6, d: unit(-0.45, -0.55, -0.65), a: 0.15 });
      tAmp *= 0.6;
    }
    if (f.has("pericarditis")) plateaus.push({ from: qrs - 12, rise: 70, to: tc, fall: tr * 2, d: unit(0.6, 0.75, 0.25), a: 0.17 });
  }
  waves.push(wave(tc, tl, tDir, tAmp, 2, tr));
  return { waves, plateaus, qrs, qt, spike: kind === "paced" };
}

/** The atria's depolarization: right then left atrium (times from the P onset). */
function atrium(f: Set<EcgFinding>, pr: number): Part & { dur: number } {
  const k = f.has("hyperkalemia") ? 0.4 : 1;
  const s = f.has("hyperkalemia") ? 1.2 : 1;
  const plateaus: Plateau[] = [];
  if (f.has("pericarditis")) plateaus.push({ from: 92, rise: 18, to: pr - 4, fall: 14, d: unit(-0.5, -0.75, -0.3), a: 0.07 });
  return { waves: [wave(30 * s, 16 * s, unit(0.25, 0.85, 0.45), 0.12 * k), wave(62 * s, 17 * s, unit(0.85, 0.35, -0.4), 0.11 * k)], plateaus, dur: Math.round(100 * s) };
}

function addPart(s: Signal, at: number, part: Part): void {
  for (const w of part.waves) {
    const c = at + w.c;
    const i0 = Math.max(0, Math.floor((c - 4.5 * w.sl - s.t0) / DT));
    const i1 = Math.min(s.n - 1, Math.ceil((c + 4.5 * w.sr - s.t0) / DT));
    for (let i = i0; i <= i1; i += 1) {
      const t = s.t0 + i * DT;
      const v = w.a * Math.exp(-0.5 * Math.pow(Math.abs(t - c) / (t < c ? w.sl : w.sr), w.p));
      s.x[i] += v * w.d[0];
      s.y[i] += v * w.d[1];
      s.z[i] += v * w.d[2];
    }
  }
  for (const p of part.plateaus) {
    const from = at + p.from;
    const to = at + p.to;
    const i0 = Math.max(0, Math.floor((from - s.t0) / DT));
    const i1 = Math.min(s.n - 1, Math.ceil((to + p.fall - s.t0) / DT));
    for (let i = i0; i <= i1; i += 1) {
      const t = s.t0 + i * DT;
      const v = p.a * smoothstep(from, from + p.rise, t) * (1 - smoothstep(to, to + p.fall, t));
      s.x[i] += v * p.d[0];
      s.y[i] += v * p.d[1];
      s.z[i] += v * p.d[2];
    }
  }
}

/** The beats of 10 s of the rhythm (and the 2.4 s before, so the tracing starts mid-rhythm). */
function schedule(spec: EcgSpec, random: () => number): Beat[] {
  const beats: Beat[] = [];
  const start = -2400;
  const end = SPAN + 800;
  const rr = 60000 / Math.max(1, spec.rate);
  const sway = () => 1 + 0.012 * normal(random);
  const basePr = spec.findings.includes("wpw") ? 110 : spec.rhythm === "avb1" ? 290 : 160;
  switch (spec.rhythm) {
    case "af": {
      for (let q = start; q < end; q += Math.max(330, rr * (0.55 + 0.9 * random()))) beats.push({ p: null, q, kind: "n", pr: 0 });
      break;
    }
    case "flutter": {
      for (let f = Math.floor(start / 200) * 200; f < end; f += 200 * (spec.conduction || [2, 4, 3, 2, 4][Math.floor(random() * 5)])) beats.push({ p: null, q: f + 230, kind: "n", pr: 0 });
      break;
    }
    case "svt":
    case "paced": {
      for (let q = start + random() * rr; q < end; q += rr) beats.push({ p: null, q, kind: spec.rhythm === "paced" ? "paced" : "n", pr: 0 });
      break;
    }
    case "vt": {
      for (let q = start + random() * rr; q < end; q += rr) beats.push({ p: null, q, kind: "v", pr: 0 });
      for (let p = start + random() * 800; p < end; p += 800 * sway()) beats.push({ p, q: null, kind: "n", pr: 0 });
      break;
    }
    case "avb3": {
      const pp = 60000 / spec.rate;
      for (let p = start + random() * pp; p < end; p += pp * sway()) beats.push({ p, q: null, kind: "n", pr: 0 });
      const ee = 60000 / spec.escapeRate;
      for (let q = start + random() * ee; q < end; q += ee) beats.push({ p: null, q, kind: spec.escape === "junctional" ? "j" : "v", pr: 0 });
      break;
    }
    case "wenckebach":
    case "mobitz2": {
      const prs = spec.rhythm === "wenckebach" ? [160, 260, 310, 0] : [170, 170, 0];
      const pp = 60000 / spec.rate;
      let i = 0;
      for (let p = start; p < end; p += pp, i += 1) {
        const pr = prs[i % prs.length];
        beats.push({ p, q: pr ? p + pr : null, kind: "n", pr });
      }
      break;
    }
    case "vf":
    case "asystole":
      break;
    default: {
      // Sinus (and its variants): extrasystoles replace a beat, torsades start on a T wave.
      let slot = 0;
      for (let q = start + random() * rr; q < end; q += rr * sway(), slot += 1) {
        if (spec.rhythm === "torsades" && q > 1800) {
          beats.push({ p: null, q: q - rr * 0.5, kind: "v", pr: 0 });
          break;
        }
        const ectopic =
          spec.rhythm === "pvc" &&
          (spec.pattern === "bigeminy" ? slot % 2 === 1 : spec.pattern === "trigeminy" ? slot % 3 === 2 : Math.abs(q - 3600) < rr / 2 || Math.abs(q - 7900) < rr / 2);
        if (ectopic) {
          beats.push({ p: q - basePr, q: null, kind: "n", pr: basePr });
          beats.push({ p: null, q: q - rr * 0.42, kind: "v", pr: 0 });
        } else beats.push({ p: q - basePr, q, kind: "n", pr: basePr });
      }
    }
  }
  return beats.sort((a, b) => (a.q ?? a.p ?? 0) - (b.q ?? b.p ?? 0));
}

/** The vector over the 10 s shown, beat by beat, with the atrial waves of flutter and fibrillation or the chaos of VF. */
function synthesize(spec: EcgSpec, random: () => number): Signal {
  const t0 = -200;
  const count = Math.ceil((SPAN + 400) / DT) + 1;
  const s: Signal = {
    t0,
    n: count,
    x: new Float64Array(count),
    y: new Float64Array(count),
    z: new Float64Array(count),
    extra: {},
    phase: LEAD_ORDER.map(() => random() * 6.283),
    beats: [],
  };
  const f = new Set(spec.findings);
  const beats = schedule(spec, random);
  const qs = beats.filter((beat) => beat.q !== null).map((beat) => beat.q as number);
  for (const beat of beats) {
    let pOn: number | null = null;
    let pEnd: number | null = null;
    if (beat.p !== null) {
      const atrial = atrium(f, beat.pr || 160);
      addPart(s, beat.p, atrial);
      pOn = beat.p;
      pEnd = beat.p + atrial.dur;
    }
    if (beat.q === null) {
      if (pOn !== null && spec.rhythm !== "pvc") s.beats.push({ pOn, pEnd, qOn: null, j: 0, tEnd: 0, kind: "n", rr: 0, lone: true });
      continue;
    }
    const index = qs.indexOf(beat.q);
    const rr = index > 0 ? beat.q - qs[index - 1] : 60000 / Math.max(30, spec.rhythm === "avb3" ? spec.escapeRate : spec.rate);
    const v = ventricle(beat.kind, f, rr, spec.rhythm === "torsades");
    addPart(s, beat.q, v);
    if (v.spike) {
      const i = Math.round((beat.q - 4 - t0) / DT);
      if (i >= 0 && i < count) {
        s.x[i] += 0.66;
        s.y[i] += 1.76;
        s.z[i] += 1.1;
      }
    }
    if (f.has("brugada") && beat.kind === "n") {
      const j = beat.q + v.qrs;
      const tc = beat.q + 0.78 * v.qt;
      for (const [lead, k] of [["V1", 1], ["V2", 0.8]] as const) {
        let extra = s.extra[lead];
        if (!extra) {
          extra = new Float64Array(count);
          s.extra[lead] = extra;
        }
        for (let i = Math.max(0, Math.floor((j - 30 - t0) / DT)); i < Math.min(count, Math.ceil((beat.q + v.qt + 80 - t0) / DT)); i += 1) {
          const t = t0 + i * DT;
          const cove = 0.32 * smoothstep(j - 14, j, t) * Math.pow(1 - smoothstep(j, tc + 20, t), 0.8);
          extra[i] += k * (cove - 0.24 * Math.exp(-0.5 * ((t - tc) / (0.1 * v.qt)) ** 2));
        }
      }
    }
    s.beats.push({ pOn: beat.p !== null ? beat.p : null, pEnd, qOn: beat.q, j: beat.q + v.qrs, tEnd: beat.q + v.qt, kind: beat.kind, rr, lone: false });
  }

  const add = (i: number, v: number, d: Vec) => {
    s.x[i] += v * d[0];
    s.y[i] += v * d[1];
    s.z[i] += v * d[2];
  };
  if (spec.rhythm === "af") {
    const d = unit(-0.25, 0.75, 0.6);
    const hz = [5.1 + random(), 6.4 + random(), 7.9 + random()];
    const ph = hz.map(() => random() * 6.283);
    for (let i = 0; i < count; i += 1) {
      const t = (t0 + i * DT) / 1000;
      const v = 0.05 * (Math.sin(6.283 * hz[0] * t + ph[0]) + 0.7 * Math.sin(6.283 * hz[1] * t + ph[1]) + 0.45 * Math.sin(6.283 * hz[2] * t + ph[2])) * (0.75 + 0.25 * Math.sin(1.9 * t + ph[0]));
      add(i, v, d);
    }
  } else if (spec.rhythm === "flutter") {
    // Typical flutter: negative sawtooth in DII, DIII, aVF, positive in V1, 300/min.
    const d = unit(0.15, 0.95, -0.35);
    for (let i = 0; i < count; i += 1) {
      const u = ((((t0 + i * DT) % 200) + 200) % 200) / 200;
      const v = u < 0.55 ? 0.05 - 0.1 * (u / 0.55) : u < 0.75 ? -0.05 - 0.17 * smoothstep(0.55, 0.75, u) : -0.22 + 0.27 * smoothstep(0.75, 1, u);
      add(i, v * 1.45, d);
    }
  } else if (spec.rhythm === "vf") {
    const hz = [3.9 + random(), 4.8 + random(), 5.9 + random(), 7.2 + random()];
    const ph = hz.map(() => random() * 6.283);
    const turn = random() * 6.283;
    for (let i = 0; i < count; i += 1) {
      const t = (t0 + i * DT) / 1000;
      const envelope = 0.4 + 0.17 * Math.sin(1.3 * t + ph[1]) + 0.09 * Math.sin(3.1 * t + ph[2]);
      const v =
        envelope *
        ((0.8 + 0.3 * Math.sin(0.9 * t + ph[3])) * Math.sin(6.283 * hz[0] * t + ph[0]) +
          (0.5 + 0.3 * Math.sin(1.7 * t + ph[0])) * Math.sin(6.283 * hz[1] * t + ph[1]) +
          0.4 * Math.sin(6.283 * hz[2] * t + ph[2]) +
          0.25 * Math.sin(6.283 * hz[3] * t + ph[3]));
      const theta = turn + 0.5 * t;
      add(i, v, unit(Math.cos(theta), Math.sin(theta), 0.4 * Math.sin(theta * 0.5)));
    }
  } else if (spec.rhythm === "torsades") {
    const last = qs.length ? qs[qs.length - 1] : 1800;
    const onset = last + 140;
    const d = unit(0.4, 0.85, 0.3);
    for (let i = Math.max(0, Math.floor((onset - t0) / DT)); i < count; i += 1) {
      const t = t0 + i * DT - onset;
      const envelope = 1.15 * Math.sin((Math.PI * (t + 500)) / 1700) * smoothstep(0, 300, t);
      add(i, envelope * Math.sin((6.283 * 4.3 * t) / 1000), d);
    }
  }
  return s;
}

/** A lead's voltage (mV) at time `t` (ms): the vector on its axis, its own extras, a breath of baseline wander. */
function voltage(s: Signal, lead: LeadName, t: number): number {
  const i = clamp(Math.round((t - s.t0) / DT), 0, s.n - 1);
  const [lx, ly, lz, gain] = LEADS[lead];
  const extra = s.extra[lead];
  const phase = s.phase[LEAD_ORDER.indexOf(lead)];
  return (s.x[i] * lx + s.y[i] * ly + s.z[i] * lz) * gain + (extra ? extra[i] : 0) + 0.016 * Math.sin(t * 0.00132 + phase) + 0.009 * Math.sin(t * 0.0031 + phase * 1.7);
}

// --- Drawing --------------------------------------------------------------------------------

interface Paper {
  card: string;
  bg: string;
  small: string;
  big: string;
  trace: string;
  glow: string;
  label: string;
  accent: string;
  up: string;
  down: string;
  chipInk: string;
  ink: string;
  muted: string;
  faint: string;
}

/** ECG paper in the light theme; a monitor's screen in the dark one. */
const PAPER: Record<"light" | "dark", Paper> = {
  light: { card: "#ffffff", bg: "#fff7f6", small: "#f4cbc6", big: "#e59c94", trace: "#141414", glow: "", label: "#9f1239", accent: "#1d4ed8", up: "#dc2626", down: "#2563eb", chipInk: "#ffffff", ink: "#0f172a", muted: "#64748b", faint: "#94a3b8" },
  dark: { card: "#14171c", bg: "#050e09", small: "#0f2c1b", big: "#1b4d2e", trace: "#4ade80", glow: "#22c55e", label: "#86efac", accent: "#7dd3fc", up: "#f87171", down: "#7dd3fc", chipInk: "#05110b", ink: "#f1f5f9", muted: "#a3acbb", faint: "#64748b" },
};

const GRID_WIDE: LeadName[][] = [
  ["I", "aVR", "V1", "V4"],
  ["II", "aVL", "V2", "V5"],
  ["III", "aVF", "V3", "V6"],
];
const GRID_NARROW: LeadName[][] = [
  ["I", "V1"],
  ["II", "V2"],
  ["III", "V3"],
  ["aVR", "V4"],
  ["aVL", "V5"],
  ["aVF", "V6"],
];

interface Cell {
  lead: LeadName;
  r: number;
  t0: number;
  t1: number;
  rhythm: boolean;
  x: number;
}

function leadName(lead: LeadName, en: boolean): string {
  return en || !/^I+$/.test(lead) ? lead : `D${lead}`;
}

function decimal(value: number, en: boolean): string {
  const text = (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, "");
  return en ? text : text.replace(".", ",");
}

function gridPattern(id: string, k: number, ox: number, oy: number, paper: Paper): string {
  const tile = 5 * k;
  let small = "";
  for (let i = 1; i < 5; i += 1) small += `M${n(i * k)} 0V${n(tile)}M0 ${n(i * k)}H${n(tile)}`;
  return (
    `<pattern id="${id}" width="${n(tile)}" height="${n(tile)}" patternUnits="userSpaceOnUse" x="${n(ox)}" y="${n(oy)}">` +
    `<path d="${small}" stroke="${paper.small}" stroke-width="0.55" fill="none"/><path d="M0 0H${n(tile)}V${n(tile)}H0Z" stroke="${paper.big}" stroke-width="1" fill="none"/></pattern>`
  );
}

function chip(x: number, y: number, text: string, color: string, ink: string, measure: Measure, anchor: "start" | "middle" | "end"): string {
  const w = measure(text, 10, 700) * 1.05 + 12;
  const left = anchor === "end" ? x - w : anchor === "middle" ? x - w / 2 : x;
  return `<rect x="${n(left)}" y="${n(y)}" width="${n(w)}" height="15" rx="7.5" fill="${color}"/><text x="${n(left + w / 2)}" y="${n(y + 7.8)}" text-anchor="middle" dominant-baseline="central" font-size="10" font-weight="700" fill="${ink}">${esc(text)}</text>`;
}

/** A lead's tracing from `t0` to `t1`, `k` px per mm at 25 mm/s and `gain` mm per mV. */
function tracePath(signal: Signal, lead: LeadName, t0: number, t1: number, x: number, base: number, k: number, gain: number): string {
  const points: Point[] = [];
  for (let t = t0; t <= t1 + 0.01; t += DT) points.push({ x: x + (t - t0) * 0.025 * k, y: base - voltage(signal, lead, t) * gain * k });
  return pathOf(simplify(points, 0.16));
}

/** The time of a lead's extreme within [a, b]: its highest point (`sign` 1) or lowest (-1). */
function extreme(signal: Signal, lead: LeadName, a: number, b: number, sign: number): { t: number; v: number } {
  let best = { t: a, v: voltage(signal, lead, a) };
  for (let t = a; t <= b; t += DT) {
    const v = voltage(signal, lead, t);
    if (v * sign > best.v * sign) best = { t, v };
  }
  return best;
}

/**
 * The tracing drawn for a box `width` px wide: twelve leads in their classic
 * layout (3 × 4 and a DII rhythm strip; 6 × 2 on a phone) or a rhythm strip,
 * then, when intervals are asked for, one complex magnified with its waves
 * named, its calipers and the table of its measures.
 */
export function renderEcg(spec: EcgSpec, options: DrawOptions): Drawing {
  const P = PAPER[options.theme === "dark" ? "dark" : "light"];
  const { measure } = options;
  const en = spec.lang === "en";
  const W = Math.max(300, Math.round(options.width));
  const f = new Set(spec.findings);
  const signal = synthesize(spec, randomFrom(hashText(JSON.stringify([spec.rhythm, spec.rate, spec.escapeRate, spec.escape, spec.conduction, spec.pattern, spec.findings]))));
  const pad = W >= 480 ? 12 : 8;
  const paperX = pad;
  const paperY = pad;
  const paperW = W - pad * 2;
  const CAL = 7;
  const twelve = spec.layout === "12";
  const wide = W >= 600;
  const grid = twelve ? (wide ? GRID_WIDE : GRID_NARROW) : [];
  const secs = twelve ? 0 : clamp(Math.floor(paperW / 65), 3, 10);
  const k = twelve ? paperW / (CAL + grid[0].length * 62.5 + 2) : paperW / (CAL + secs * 25 + 2);
  const rowMm = twelve ? (wide ? 25 : 22) : 27;
  const rows = twelve ? grid.length + 1 : Math.max(1, Math.floor(10 / secs + 1e-6));
  const x0 = paperX + (1 + CAL) * k;
  const paperH = (rows * rowMm + 2) * k;
  const rowTop = (r: number) => paperY + k + r * rowMm * k;
  const baseOf = (r: number) => rowTop(r) + 0.58 * rowMm * k;
  const cells: Cell[] = [];
  if (twelve) {
    grid.forEach((row, r) => row.forEach((lead, c) => cells.push({ lead, r, t0: c * 2500, t1: (c + 1) * 2500, rhythm: false, x: x0 + c * 62.5 * k })));
    cells.push({ lead: spec.lead, r: grid.length, t0: 0, t1: grid[0].length * 2500, rhythm: true, x: x0 });
  } else {
    for (let r = 0; r < rows; r += 1) cells.push({ lead: spec.lead, r, t0: r * secs * 1000, t1: (r + 1) * secs * 1000, rhythm: true, x: x0 });
  }
  const xAt = (cell: Cell, t: number) => cell.x + (t - cell.t0) * 0.025 * k;

  // 10 mm/mV, halved when the voltages would leave their rows (an LVH's): as an ECG machine does, said under the tracing.
  let peak = 0;
  for (const cell of cells) for (let t = cell.t0; t <= cell.t1; t += 6) peak = Math.max(peak, Math.abs(voltage(signal, cell.lead, t)));
  const gain = peak > 2.1 ? 5 : 10;
  const tw = clamp(0.44 * k, 1, 1.6);

  let defs = `<clipPath id="ec"><rect x="${n(paperX)}" y="${n(paperY)}" width="${n(paperW)}" height="${n(paperH)}" rx="8"/></clipPath>${gridPattern("eg", k, x0, paperY + k, P)}`;
  let under = "";
  let paths = "";
  let over = "";

  // ST shifts, measured on the tracing itself (J + 60 ms against the PR segment): each lead that shows one is framed and tagged.
  const ups: LeadName[] = [];
  const downs: LeadName[] = [];
  if (twelve && (spec.findings.some((finding) => finding.indexOf("stemi") === 0) || f.has("st-depression"))) {
    const ref = signal.beats.find((b) => b.qOn !== null && b.kind === "n" && b.qOn > 2400 && b.qOn < 7600);
    if (ref && ref.qOn !== null) {
      for (const cell of cells) {
        if (cell.rhythm) continue;
        const d = voltage(signal, cell.lead, ref.j + 60) - voltage(signal, cell.lead, ref.qOn - 24);
        if (Math.abs(d) < 0.08) continue;
        const color = d > 0 ? P.up : P.down;
        (d > 0 ? ups : downs).push(cell.lead);
        const top = rowTop(cell.r) + 1.5;
        under += `<rect x="${n(cell.x + 1.5)}" y="${n(top)}" width="${n(62.5 * k - 3)}" height="${n(rowMm * k - 3)}" rx="6" fill="${color}" fill-opacity="0.08" stroke="${color}" stroke-opacity="0.5"/>`;
        over += chip(cell.x + 62.5 * k - 4, top + 3, d > 0 ? "ST ↑" : "ST ↓", color, P.chipInk, measure, "end");
      }
    }
  }

  for (const cell of cells) {
    const base = baseOf(cell.r);
    paths += `<path d="${tracePath(signal, cell.lead, cell.t0, cell.t1, cell.x, base, k, gain)}"/>`;
    if (cell.x > x0 + 1) paths += `<path d="M${n(cell.x)} ${n(base - 3 * k)}V${n(base + 3 * k)}"/>`;
    if (twelve || cell.r === 0) over += haloText(cell.x + 4, rowTop(cell.r) + 8, leadName(cell.lead, en), { size: 10.5, weight: 700, fill: P.label, halo: P.bg });
  }
  for (let r = 0; r < (twelve ? rows : 1); r += 1) {
    const base = baseOf(r);
    const x = paperX + k;
    paths += `<path d="M${n(x)} ${n(base)}H${n(x + k)}V${n(base - gain * k)}H${n(x + 6 * k)}V${n(base)}H${n(x + 7 * k)}"/>`;
  }

  // On the rhythm strip: every P wave named (blocked ones in red), the PR lengthening of a Wenckebach, each extrasystole tagged.
  const pMarkers = spec.rhythm === "wenckebach" || spec.rhythm === "mobitz2" || spec.rhythm === "avb3" || spec.rhythm === "vt";
  for (const cell of cells) {
    if (!cell.rhythm) continue;
    const base = baseOf(cell.r);
    for (const beat of signal.beats) {
      if (pMarkers && beat.pOn !== null && beat.pEnd !== null) {
        const tp = (beat.pOn + beat.pEnd) / 2;
        if (tp > cell.t0 + 60 && tp < cell.t1 - 60) {
          const blocked = beat.lone && (spec.rhythm === "wenckebach" || spec.rhythm === "mobitz2");
          const y = Math.max(rowTop(cell.r) + 7, base - (Math.max(0, voltage(signal, cell.lead, tp)) * gain + 4.2) * k);
          over += haloText(xAt(cell, tp), y, "P", { size: 10.5, weight: 800, fill: blocked ? P.up : P.accent, halo: P.bg, anchor: "middle" });
        }
      }
      if (spec.rhythm === "wenckebach" && beat.pOn !== null && beat.qOn !== null && beat.pOn > cell.t0 + 20 && beat.qOn < cell.t1 - 20) {
        const xa = xAt(cell, beat.pOn);
        const xb = xAt(cell, beat.qOn);
        const y = base + 5.2 * k;
        over += `<path d="M${n(xa)} ${n(y - 3)}V${n(y + 3)}M${n(xa)} ${n(y)}H${n(xb)}M${n(xb)} ${n(y - 3)}V${n(y + 3)}" stroke="${P.accent}" stroke-width="1.3" fill="none"/>`;
        over += haloText((xa + xb) / 2, y + 9, String(Math.round(beat.qOn - beat.pOn)), { size: 10, weight: 700, fill: P.accent, halo: P.bg, anchor: "middle" });
      }
      if (spec.rhythm === "pvc" && beat.kind === "v" && beat.qOn !== null && beat.qOn > cell.t0 + 100 && beat.qOn < cell.t1 - 200) {
        const top = extreme(signal, cell.lead, beat.qOn, beat.tEnd, 1).v;
        const y = Math.max(rowTop(cell.r) + 3, base - Math.max(0, top) * gain * k - 21);
        over += chip(xAt(cell, beat.qOn + 70), y, en ? "PVC" : "ESV", P.up, P.chipInk, measure, "middle");
      }
    }
  }

  // The magnified complex: its waves, its calipers, its measures.
  let block = "";
  let blockBottom = paperY + paperH;
  const conducted = signal.beats.filter((b) => b.qOn !== null);
  const candidates: { beat: BeatInfo; next: BeatInfo | null; cell: Cell; start: number; end: number; two: boolean }[] = [];
  if (spec.marks.length) {
    for (const cell of cells) {
      if (!cell.rhythm) continue;
      conducted.forEach((beat, i) => {
        if (beat.qOn === null || (beat.kind !== "n" && beat.kind !== "j")) return;
        const next = conducted[i + 1] ?? null;
        const start = (beat.pOn ?? beat.qOn - 110) - 70;
        const tail = f.has("hypokalemia") ? 220 : 90;
        const two = wide && next !== null && next.qOn !== null && next.kind === beat.kind && next.tEnd + tail <= cell.t1 - 60;
        const end = two && next ? next.tEnd + tail : spec.marks.includes("rr") && next && next.qOn !== null ? next.qOn + 150 : beat.tEnd + tail;
        if (start >= cell.t0 + 250 && end <= cell.t1 - 60) candidates.push({ beat, next, cell, start, end, two });
      });
    }
  }
  const pick = candidates[1] ?? candidates[0];
  if (pick && pick.beat.qOn !== null) {
    const { beat, next, cell, start, end } = pick;
    const q0 = pick.beat.qOn;
    const span = (end - start) * 0.025;
    const fullTable = 236;
    const sideRoom = paperW - 26 - span * 9.5;
    const table: "side" | "compact" | "below" = wide && sideRoom >= fullTable ? "side" : sideRoom >= 128 ? "compact" : "below";
    const tableW = table === "side" ? fullTable : table === "compact" ? Math.min(170, sideRoom) : paperW;
    const k2 = clamp((table === "below" ? paperW - 12 : paperW - 26 - tableW) / span, k * 1.8, 9.5);
    const lw = span * k2 + 12;

    // Rows of the table: measured on this very complex.
    const ms = (value: number) => `${Math.round(value / 10) * 10} ms`;
    const rr = beat.rr;
    const qt = beat.tEnd - q0;
    const qtc = qt / Math.sqrt(clamp(rr, 300, 2000) / 1000);
    const pr = beat.pOn !== null ? q0 - beat.pOn - (f.has("wpw") ? 10 : 0) : 0;
    const rows2: [string, string, string, boolean][] = [];
    const all = spec.marks.includes("waves");
    if (all || spec.marks.includes("rr")) rows2.push([en ? "Rate" : "FC", `${spec.rate}/min`, "60–100", spec.rate < 60 || spec.rate > 100]);
    if (spec.marks.includes("p") && beat.pOn !== null && beat.pEnd !== null) rows2.push(["P", ms(beat.pEnd - beat.pOn), "< 120 ms", beat.pEnd - beat.pOn >= 120]);
    if ((all || spec.marks.includes("pr")) && beat.pOn !== null) rows2.push(["PR", ms(pr), "120–200 ms", pr < 120 || pr > 200]);
    if (all || spec.marks.includes("qrs")) rows2.push(["QRS", ms(beat.j - q0), "< 120 ms", beat.j - q0 >= 120]);
    if (all || spec.marks.includes("qt")) {
      rows2.push(["QT", ms(qt), "", false]);
      rows2.push(["QTc", ms(qtc), "< 440 ms", qtc > 445 || qtc < 340]);
    }

    // Calipers, each on the first level its bracket and label leave free.
    const lx = paperX;
    const ly = paperY + paperH + 14;
    const X = (t: number) => lx + 6 + (t - start) * 0.025 * k2;
    let vmax = 0.25;
    let vmin = -0.25;
    for (let t = start; t <= end; t += DT) {
      const v = voltage(signal, cell.lead, t);
      vmax = Math.max(vmax, v);
      vmin = Math.min(vmin, v);
    }
    const lettersRoom = all ? 22 : 10;
    const base2 = ly + lettersRoom + 6 + vmax * gain * k2;
    const calTop = base2 - vmin * gain * k2 + (all ? 26 : 16);
    const rPeak = extreme(signal, cell.lead, q0, beat.j, 1);
    const items: { a: number; b: number; text: string }[] = [];
    if (spec.marks.includes("p") && beat.pOn !== null && beat.pEnd !== null) items.push({ a: beat.pOn, b: beat.pEnd, text: `P ${ms(beat.pEnd - beat.pOn)}` });
    if ((all || spec.marks.includes("pr")) && beat.pOn !== null) items.push({ a: beat.pOn, b: q0, text: `PR ${ms(pr)}` });
    if (all || spec.marks.includes("qrs")) items.push({ a: q0, b: beat.j, text: `QRS ${ms(beat.j - q0)}` });
    if (all || spec.marks.includes("qt")) items.push({ a: q0, b: beat.tEnd, text: `QT ${ms(qt)}` });
    if ((spec.marks.includes("rr") || (all && pick.two)) && next && next.qOn !== null) {
      const r2 = extreme(signal, cell.lead, next.qOn, next.j, 1);
      items.push({ a: rPeak.t, b: r2.t, text: `RR ${ms(r2.t - rPeak.t)}` });
    }
    const placed: { left: number; right: number; level: number }[] = [];
    let levels = 0;
    let calipers = "";
    for (const item of items) {
      const xa = X(item.a);
      const xb = X(item.b);
      const half = (measure(item.text, 11.5, 700) * 1.05) / 2;
      const center = (xa + xb) / 2;
      const left = Math.min(xa, center - half) - 6;
      const right = Math.max(xb, center + half) + 6;
      let level = 0;
      while (placed.some((p) => p.level === level && p.left < right && left < p.right)) level += 1;
      placed.push({ left, right, level });
      levels = Math.max(levels, level + 1);
      const y = calTop + level * 27;
      calipers += `<path d="M${n(xa)} ${n(base2)}V${n(y)}M${n(xb)} ${n(base2)}V${n(y)}" stroke="${P.accent}" stroke-width="0.9" stroke-dasharray="2 2.5" stroke-opacity="0.55" fill="none"/>`;
      calipers += `<path d="M${n(xa)} ${n(y - 5)}V${n(y + 5)}M${n(xa)} ${n(y)}H${n(xb)}M${n(xb)} ${n(y - 5)}V${n(y + 5)}" stroke="${P.accent}" stroke-width="1.5" fill="none"/>`;
      calipers += haloText(clamp(center, lx + half + 4, lx + lw - half - 4), y + 12, item.text, { size: 11.5, weight: 700, fill: P.accent, halo: P.bg });
    }
    const lh = calTop - ly + (levels ? levels * 27 + 8 : 0);

    // Waves named where they peak.
    let letters = "";
    if (all) {
      const put = (t: number, v: number, text: string) => {
        const y = base2 - v * gain * k2 + (v >= 0 ? -11 : 12);
        letters += haloText(X(t), y, text, { size: 13, weight: 800, fill: P.accent, halo: P.bg, anchor: "middle" });
      };
      if (beat.pOn !== null && beat.pEnd !== null) {
        const p = extreme(signal, cell.lead, beat.pOn, beat.pEnd, 1);
        put(p.t, p.v, "P");
      }
      const q = extreme(signal, cell.lead, q0, rPeak.t, -1);
      if (q.v < -0.05 && q.t < rPeak.t - 4) put(q.t, q.v, "Q");
      put(rPeak.t, rPeak.v, "R");
      const s = extreme(signal, cell.lead, rPeak.t, beat.j + 10, -1);
      if (s.v < -0.05 && s.t > rPeak.t + 4) put(s.t, s.v, "S");
      const tUp = extreme(signal, cell.lead, beat.j + 40, beat.tEnd, 1);
      const tDown = extreme(signal, cell.lead, beat.j + 40, beat.tEnd, -1);
      const tWave = Math.abs(tUp.v) >= Math.abs(tDown.v) ? tUp : tDown;
      put(tWave.t, tWave.v, "T");
      if (f.has("hypokalemia")) {
        const u = extreme(signal, cell.lead, beat.tEnd, beat.tEnd + 200, 1);
        put(u.t, u.v, "U");
      }
    }

    // Block position: centred when the panel and its table leave room on either side.
    const tableH = 20 + rows2.length * (table === "compact" ? 36 : 26);
    const blockW = table === "below" ? lw : lw + 14 + tableW;
    const shift = table === "below" ? Math.max(0, (paperW - lw) / 2) : Math.max(0, (paperW - blockW) / 2);
    defs += gridPattern("eg2", k2, lx + shift + 6, base2, P) + `<clipPath id="el"><rect x="${n(lx + shift)}" y="${n(ly)}" width="${n(lw)}" height="${n(lh)}" rx="8"/></clipPath>`;
    const loupePath = tracePath(signal, cell.lead, start, end, lx + shift + 6, base2, k2, gain);
    const zoom = `${leadName(cell.lead, en)} · ${en ? "zoom" : "zoom"} ×${decimal(k2 / k, en)}`;
    block += `<g transform="translate(${n(shift)} 0)">` + `<rect x="${n(lx)}" y="${n(ly)}" width="${n(lw)}" height="${n(lh)}" rx="8" fill="${P.bg}"/><rect x="${n(lx)}" y="${n(ly)}" width="${n(lw)}" height="${n(lh)}" rx="8" fill="url(#eg2)" stroke="${P.accent}" stroke-opacity="0.45"/></g>`;
    block += `<g clip-path="url(#el)" fill="none" stroke-linejoin="round" stroke-linecap="round">${P.glow ? `<path d="${loupePath}" stroke="${P.glow}" stroke-width="5" stroke-opacity="0.18"/>` : ""}<path d="${loupePath}" stroke="${P.trace}" stroke-width="1.8"/></g>`;
    block += `<g transform="translate(${n(shift)} 0)">${calipers}${letters}${chip(lx + lw - 6, ly + 5, zoom, P.accent, P.chipInk, measure, "end")}</g>`;

    // Where it comes from on the strip.
    const ra = xAt(cell, start);
    const rb = xAt(cell, end);
    const rt = rowTop(cell.r) + 2;
    const rh = rowMm * k - 4;
    over += `<rect x="${n(ra)}" y="${n(rt)}" width="${n(rb - ra)}" height="${n(rh)}" rx="5" fill="${P.accent}" fill-opacity="0.07" stroke="${P.accent}" stroke-width="1.3" stroke-dasharray="4 3"/>`;
    over += `<path d="M${n((ra + rb) / 2)} ${n(rt + rh)}V${n(ly)}" stroke="${P.accent}" stroke-width="1.1" stroke-dasharray="3 3" stroke-opacity="0.7" fill="none"/>`;

    // The measures.
    const tx = table === "below" ? paperX : paperX + shift + lw + 14;
    const ty = table === "below" ? ly + lh + 12 : ly;
    let rowsSvg = `<text x="${n(tx)}" y="${n(ty + 8)}" dominant-baseline="central" font-size="10.5" font-weight="700" letter-spacing="0.6" fill="${P.faint}">${en ? "MEASURED ON THIS COMPLEX" : "MESURÉ SUR CE COMPLEXE"}</text>`;
    rows2.forEach(([label, value, norm, abnormal], i) => {
      const y = ty + 20 + i * (table === "compact" ? 36 : 26);
      rowsSvg += `<path d="M${n(tx)} ${n(y)}H${n(tx + tableW)}" stroke="${P.faint}" stroke-opacity="0.35" stroke-width="0.8"/>`;
      rowsSvg += `<text x="${n(tx)}" y="${n(y + 13)}" dominant-baseline="central" font-size="12.5" font-weight="700" fill="${P.muted}">${esc(label)}</text>`;
      rowsSvg += `<text x="${n(tx + 46)}" y="${n(y + 13)}" dominant-baseline="central" font-size="13.5" font-weight="700" fill="${abnormal ? P.up : P.ink}">${esc(value)}${abnormal ? " ⚠" : ""}</text>`;
      if (norm) {
        rowsSvg +=
          table === "compact"
            ? `<text x="${n(tx + 46)}" y="${n(y + 28)}" dominant-baseline="central" font-size="10.5" fill="${P.muted}">${esc(`${en ? "normal" : "norme"} ${norm}`)}</text>`
            : `<text x="${n(tx + tableW)}" y="${n(y + 13)}" text-anchor="end" dominant-baseline="central" font-size="11.5" fill="${P.muted}">${esc(norm)}</text>`;
      }
    });
    block += rowsSvg;
    blockBottom = Math.max(ly + lh, ty + tableH);
  }

  // Under the paper: speed and gain, the rhythm, what the tracing shows.
  const speed = `25 mm/s · ${gain} mm/mV`;
  const rhythm = rhythmCaption(spec);
  let caption = "";
  let cy = blockBottom + 14;
  const oneLine = measure(speed, 11.5, 500) + measure(rhythm, 12, 700) + 24 <= paperW;
  caption += `<text x="${n(paperX + 2)}" y="${n(cy)}" dominant-baseline="central" font-size="12" font-weight="700" fill="${P.ink}">${esc(rhythm)}</text>`;
  if (oneLine) caption += `<text x="${n(paperX + paperW - 2)}" y="${n(cy)}" text-anchor="end" dominant-baseline="central" font-size="11.5" fill="${P.muted}">${esc(speed)}</text>`;
  else {
    cy += 18;
    caption += `<text x="${n(paperX + 2)}" y="${n(cy)}" dominant-baseline="central" font-size="11.5" fill="${P.muted}">${esc(speed)}</text>`;
  }
  const order = (list: LeadName[]) => list.sort((a, b) => LEAD_ORDER.indexOf(a) - LEAD_ORDER.indexOf(b)).map((lead) => leadName(lead, en)).join(", ");
  const extraParts: { text: string; color: string }[] = [];
  if (ups.length) extraParts.push({ text: "ST ↑", color: P.up }, { text: ` ${order(ups)}`, color: P.muted });
  if (ups.length && downs.length) extraParts.push({ text: " · ", color: P.faint });
  if (downs.length) extraParts.push({ text: "ST ↓", color: P.down }, { text: ` ${order(downs)}${ups.length && spec.findings.some((x) => x.indexOf("stemi") === 0) ? (en ? " (reciprocal)" : " (miroir)") : ""}`, color: P.muted });
  if (spec.rhythm === "wenckebach" || spec.rhythm === "mobitz2")
    extraParts.push({ text: "P", color: P.accent }, { text: en ? " conducted · " : " conduite · ", color: P.muted }, { text: "P", color: P.up }, { text: en ? " blocked" : " bloquée", color: P.muted });
  if (spec.rhythm === "avb3") extraParts.push({ text: "P", color: P.accent }, { text: en ? " and QRS beat independently" : " et QRS battent sans relation", color: P.muted });
  if (spec.rhythm === "vt") extraParts.push({ text: "P", color: P.accent }, { text: en ? " dissociated from the QRS" : " dissociées des QRS", color: P.muted });
  if (extraParts.length) {
    const width = extraParts.reduce((sum, part) => sum + measure(part.text, 11.5, 600), 0);
    cy += 18;
    caption +=
      width <= paperW
        ? `<text x="${n(paperX + 2)}" y="${n(cy)}" dominant-baseline="central" font-size="11.5" font-weight="600">${extraParts.map((part) => `<tspan fill="${part.color}">${esc(part.text)}</tspan>`).join("")}</text>`
        : `<text x="${n(paperX + 2)}" y="${n(cy)}" dominant-baseline="central" font-size="11.5" font-weight="600" fill="${P.muted}">${esc(wrap(extraParts.map((part) => part.text).join("").replace(/\s+/g, " "), 11.5, 600, paperW, measure, 1)[0] ?? "")}</text>`;
  }
  const H = Math.ceil(cy + 10 + pad);

  defs += `<g id="et" fill="none" stroke-linejoin="round" stroke-linecap="round">${paths}</g>`;
  const traces = `${P.glow ? `<use href="#et" stroke="${P.glow}" stroke-width="${n(tw * 2.8)}" stroke-opacity="0.2"/>` : ""}<use href="#et" stroke="${P.trace}" stroke-width="${n(tw)}"/>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family='${SCHEMA_FONT}' role="img"><title>${esc(spec.title)}</title><defs>${defs}</defs>` +
    `<rect width="${W}" height="${H}" fill="${P.card}"/>` +
    `<rect x="${n(paperX)}" y="${n(paperY)}" width="${n(paperW)}" height="${n(paperH)}" rx="8" fill="${P.bg}"/>` +
    `<rect x="${n(paperX)}" y="${n(paperY)}" width="${n(paperW)}" height="${n(paperH)}" rx="8" fill="url(#eg)"/>` +
    `<g clip-path="url(#ec)">${under}${traces}</g>${over}${block}${caption}</svg>`;
  const drawing = { svg, width: W, height: H };
  return options.framed ? frame(drawing, { title: spec.title, note: spec.note }, { bg: P.card, ink: P.ink, muted: P.muted, faint: P.faint }, measure) : drawing;
}
