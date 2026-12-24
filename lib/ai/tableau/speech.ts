import type { TableauLanguage, TableauSpeechLang } from "./types";

/**
 * Mode Tableau — medical notation read aloud. What a board writes (Na⁺, 120 mmHg, HTA, β-bloquants,
 * ≥ 140/90, PaO₂…) becomes what a teacher says (« sodium », « 120 millimètres de mercure », « hypertension
 * artérielle », « bêta bloquants », « supérieur ou égal à 140 sur 90 », « pression artérielle en oxygène »).
 *
 * One caption word at a time: the caption keeps the written form, the karaoke maps every spoken word back
 * to it. The word before is given for the units that follow a number (« 300 ms »). Only unambiguous
 * abbreviations are expanded (« PA » may be a pressure or an action potential, « IRA » a kidney or a lung,
 * « OD » an atrium or an eye: they are left as written). No dependency, never throws: safe in a client chunk.
 */

type Say = { fr: string; en: string };
const T = (fr: string, en: string): Say => ({ fr, en });

/** Abbreviations, exact case, per language. */
const ABBR: Record<TableauLanguage, Record<string, string>> = {
  fr: {
    HTA: "hypertension artérielle",
    HTAP: "hypertension artérielle pulmonaire",
    PNN: "polynucléaires neutrophiles",
    PNE: "polynucléaires éosinophiles",
    PNB: "polynucléaires basophiles",
    IDM: "infarctus du myocarde",
    AVC: "accident vasculaire cérébral",
    AIT: "accident ischémique transitoire",
    SCA: "syndrome coronarien aigu",
    FC: "fréquence cardiaque",
    TA: "tension artérielle",
    PAM: "pression artérielle moyenne",
    VG: "ventricule gauche",
    VD: "ventricule droit",
    NAV: "nœud auriculo-ventriculaire",
    BBG: "bloc de branche gauche",
    BBD: "bloc de branche droit",
    FA: "fibrillation auriculaire",
    ACFA: "arythmie complète par fibrillation auriculaire",
    FEVG: "fraction d'éjection du ventricule gauche",
    VES: "volume d'éjection systolique",
    RVS: "résistances vasculaires systémiques",
    DFG: "débit de filtration glomérulaire",
    SNC: "système nerveux central",
    SNA: "système nerveux autonome",
    LCR: "liquide céphalorachidien",
    AINS: "anti-inflammatoires non stéroïdiens",
    IEC: "inhibiteurs de l'enzyme de conversion",
    ARA2: "antagonistes des récepteurs de l'angiotensine 2",
    ARAII: "antagonistes des récepteurs de l'angiotensine 2",
    HBPM: "héparines de bas poids moléculaire",
    AVK: "antivitamines K",
    AOD: "anticoagulants oraux directs",
    NFS: "numération formule sanguine",
    Hb: "hémoglobine",
    HbA1c: "hémoglobine glyquée",
    TVP: "thrombose veineuse profonde",
    OAP: "œdème aigu du poumon",
    SDRA: "syndrome de détresse respiratoire aiguë",
    DT1: "diabète de type 1",
    DT2: "diabète de type 2",
    AMPc: "AMP cyclique",
    GMPc: "GMP cyclique",
    SRAA: "système rénine angiotensine aldostérone",
    PTH: "parathormone",
    PEC: "prise en charge",
    CAT: "conduite à tenir",
    ATCD: "antécédents",
    TTT: "traitement",
    TDM: "scanner",
    ETT: "échographie transthoracique",
    ETO: "échographie transœsophagienne",
    HTIC: "hypertension intracrânienne",
    MMII: "membres inférieurs",
    MMSS: "membres supérieurs",
    ICG: "insuffisance cardiaque gauche",
    ICD: "insuffisance cardiaque droite",
    SpO2: "saturation en oxygène",
    "SpO₂": "saturation en oxygène",
    PaO2: "pression artérielle en oxygène",
    "PaO₂": "pression artérielle en oxygène",
    PaCO2: "pression artérielle en CO2",
    "PaCO₂": "pression artérielle en CO2",
  },
  en: {
    HTN: "hypertension",
    MI: "myocardial infarction",
    CHF: "congestive heart failure",
    HF: "heart failure",
    AF: "atrial fibrillation",
    BP: "blood pressure",
    SV: "stroke volume",
    EF: "ejection fraction",
    LVEF: "left ventricular ejection fraction",
    LV: "left ventricle",
    RV: "right ventricle",
    GFR: "glomerular filtration rate",
    AKI: "acute kidney injury",
    CKD: "chronic kidney disease",
    CNS: "central nervous system",
    CSF: "cerebrospinal fluid",
    NSAID: "non steroidal anti inflammatory drug",
    NSAIDs: "non steroidal anti inflammatory drugs",
    ACEi: "ACE inhibitors",
    DVT: "deep vein thrombosis",
    ACS: "acute coronary syndrome",
    Hb: "hemoglobin",
    HbA1c: "glycated hemoglobin",
    WBC: "white blood cells",
    RBC: "red blood cells",
    CBC: "complete blood count",
    ARDS: "acute respiratory distress syndrome",
    cAMP: "cyclic AMP",
    cGMP: "cyclic GMP",
    RAAS: "renin angiotensin aldosterone system",
    PTH: "parathyroid hormone",
    SpO2: "oxygen saturation",
    "SpO₂": "oxygen saturation",
    PaO2: "arterial oxygen pressure",
    "PaO₂": "arterial oxygen pressure",
    PaCO2: "arterial carbon dioxide pressure",
    "PaCO₂": "arterial carbon dioxide pressure",
  },
};

/** Ions and small molecules, with a written or superscript charge. */
const IONS: [RegExp, Say][] = [
  [/^Na(\+|⁺)$/, T("sodium", "sodium")],
  [/^K(\+|⁺)$/, T("potassium", "potassium")],
  [/^Ca(2\+|²⁺|\+\+|⁺⁺)$/, T("calcium", "calcium")],
  [/^Mg(2\+|²⁺|\+\+|⁺⁺)$/, T("magnésium", "magnesium")],
  [/^Cl(-|⁻|−|–)$/, T("chlorure", "chloride")],
  [/^H(\+|⁺)$/, T("protons", "protons")],
  [/^HCO(3|₃)(-|⁻|−|–)$/, T("bicarbonates", "bicarbonate")],
  [/^Fe(2\+|²⁺|3\+|³⁺)$/, T("fer", "iron")],
  [/^NH(4|₄)(\+|⁺)$/, T("ammonium", "ammonium")],
  [/^H(2|₂)O$/, T("eau", "water")],
];

/** Units always spelled out (no other reading), keyed in lower case. */
const UNITS_ANYWHERE: Record<string, Say> = {
  mmhg: T("millimètres de mercure", "millimeters of mercury"),
  cmh2o: T("centimètres d'eau", "centimeters of water"),
  "cmh₂o": T("centimètres d'eau", "centimeters of water"),
  bpm: T("battements par minute", "beats per minute"),
  "meq/l": T("milliéquivalents par litre", "milliequivalents per liter"),
  "mmol/l": T("millimoles par litre", "millimoles per liter"),
  "µmol/l": T("micromoles par litre", "micromoles per liter"),
  "μmol/l": T("micromoles par litre", "micromoles per liter"),
  "mg/kg": T("milligrammes par kilo", "milligrams per kilogram"),
  "mg/kg/j": T("milligrammes par kilo et par jour", "milligrams per kilogram per day"),
  "mg/kg/d": T("milligrammes par kilo et par jour", "milligrams per kilogram per day"),
  "mg/j": T("milligrammes par jour", "milligrams per day"),
  "mg/l": T("milligrammes par litre", "milligrams per liter"),
  "mg/dl": T("milligrammes par décilitre", "milligrams per deciliter"),
  "g/dl": T("grammes par décilitre", "grams per deciliter"),
  "ml/min": T("millilitres par minute", "milliliters per minute"),
  "ml/min/1,73m²": T("millilitres par minute pour 1,73 mètre carré", "milliliters per minute per 1.73 square meters"),
  "ml/min/1.73m²": T("millilitres par minute pour 1,73 mètre carré", "milliliters per minute per 1.73 square meters"),
  "l/min": T("litres par minute", "liters per minute"),
  "mosm/kg": T("milliosmoles par kilo", "milliosmoles per kilogram"),
  "mosm/l": T("milliosmoles par litre", "milliosmoles per liter"),
  "ui/l": T("unités par litre", "units per liter"),
  "kg/m²": T("kilos par mètre carré", "kilograms per square meter"),
  "kg/m2": T("kilos par mètre carré", "kilograms per square meter"),
  "pg/ml": T("picogrammes par millilitre", "picograms per milliliter"),
  "ng/ml": T("nanogrammes par millilitre", "nanograms per milliliter"),
  "ng/l": T("nanogrammes par litre", "nanograms per liter"),
  "µg/l": T("microgrammes par litre", "micrograms per liter"),
  "μg/l": T("microgrammes par litre", "micrograms per liter"),
  "µg/ml": T("microgrammes par millilitre", "micrograms per milliliter"),
  "μg/ml": T("microgrammes par millilitre", "micrograms per milliliter"),
  "µg/kg/min": T("microgrammes par kilo et par minute", "micrograms per kilogram per minute"),
  "μg/kg/min": T("microgrammes par kilo et par minute", "micrograms per kilogram per minute"),
  "ui/ml": T("unités par millilitre", "units per milliliter"),
  "ui/kg": T("unités par kilo", "units per kilogram"),
  "ui/kg/h": T("unités par kilo et par heure", "units per kilogram per hour"),
  "g/j": T("grammes par jour", "grams per day"),
  "g/24h": T("grammes par 24 heures", "grams per 24 hours"),
  "mg/24h": T("milligrammes par 24 heures", "milligrams per 24 hours"),
  "mg/m²": T("milligrammes par mètre carré", "milligrams per square meter"),
  "ml/kg": T("millilitres par kilo", "milliliters per kilogram"),
  "ml/kg/h": T("millilitres par kilo et par heure", "milliliters per kilogram per hour"),
  "ml/h": T("millilitres par heure", "milliliters per hour"),
  "l/j": T("litres par jour", "liters per day"),
  "l/min/m²": T("litres par minute et par mètre carré", "liters per minute per square meter"),
  "ml/m²": T("millilitres par mètre carré", "milliliters per square meter"),
  "cm²": T("centimètres carrés", "square centimeters"),
  "mm²": T("millimètres carrés", "square millimeters"),
  "cm/s": T("centimètres par seconde", "centimeters per second"),
  "m/s": T("mètres par seconde", "meters per second"),
  "/mm³": T("par millimètre cube", "per cubic millimeter"),
  "/mm3": T("par millimètre cube", "per cubic millimeter"),
};

/** Units read as such only after a number (« 300 ms », « 5 mg »). A one-letter unit must match its case. */
const UNITS_AFTER_NUMBER: Record<string, Say> = {
  "g/l": T("grammes par litre", "grams per liter"),
  "G/L": T("giga par litre", "billion per liter"),
  mg: T("milligrammes", "milligrams"),
  µg: T("microgrammes", "micrograms"),
  μg: T("microgrammes", "micrograms"),
  mcg: T("microgrammes", "micrograms"),
  kg: T("kilos", "kilograms"),
  g: T("grammes", "grams"),
  ml: T("millilitres", "milliliters"),
  dl: T("décilitres", "deciliters"),
  l: T("litres", "liters"),
  L: T("litres", "liters"),
  ms: T("millisecondes", "milliseconds"),
  s: T("secondes", "seconds"),
  min: T("minutes", "minutes"),
  h: T("heures", "hours"),
  j: T("jours", "days"),
  mv: T("millivolts", "millivolts"),
  mmol: T("millimoles", "millimoles"),
  mosm: T("milliosmoles", "milliosmoles"),
  ui: T("unités internationales", "international units"),
  cm: T("centimètres", "centimeters"),
  mm: T("millimètres", "millimeters"),
  µm: T("micromètres", "micrometers"),
  μm: T("micromètres", "micrometers"),
  nm: T("nanomètres", "nanometers"),
  hz: T("hertz", "hertz"),
  pg: T("picogrammes", "picograms"),
  ng: T("nanogrammes", "nanograms"),
  meq: T("milliéquivalents", "milliequivalents"),
  kcal: T("kilocalories", "kilocalories"),
  "%": T("pour cent", "percent"),
  "°c": T("degrés", "degrees"),
  "/min": T("par minute", "per minute"),
};

/** What comes under the bar of a unit (« mL/kg/j ») that no table spells out. */
const PER_NAMES: Record<string, Record<TableauSpeechLang, string>> = {
  kg: { fr: "par kilo", en: "per kilogram", ar: "لكل كيلوغرام" },
  l: { fr: "par litre", en: "per liter", ar: "لكل لتر" },
  dl: { fr: "par décilitre", en: "per deciliter", ar: "لكل ديسيلتر" },
  ml: { fr: "par millilitre", en: "per milliliter", ar: "لكل مليلتر" },
  "m²": { fr: "par mètre carré", en: "per square meter", ar: "لكل متر مربع" },
  m2: { fr: "par mètre carré", en: "per square meter", ar: "لكل متر مربع" },
  "mm³": { fr: "par millimètre cube", en: "per cubic millimeter", ar: "لكل مليمتر مكعب" },
  mm3: { fr: "par millimètre cube", en: "per cubic millimeter", ar: "لكل مليمتر مكعب" },
  s: { fr: "par seconde", en: "per second", ar: "في الثانية" },
  min: { fr: "par minute", en: "per minute", ar: "في الدقيقة" },
  h: { fr: "par heure", en: "per hour", ar: "في الساعة" },
  "24h": { fr: "par 24 heures", en: "per 24 hours", ar: "في 24 ساعة" },
  j: { fr: "par jour", en: "per day", ar: "في اليوم" },
  d: { fr: "par jour", en: "per day", ar: "في اليوم" },
  day: { fr: "par jour", en: "per day", ar: "في اليوم" },
};

function composedUnit(core: string, lang: TableauSpeechLang): string | undefined {
  const [head, ...under] = core.toLowerCase().split("/");
  if (!head || !under.length || under.length > 3) return undefined;
  const top = lang === "ar" ? AR_UNITS[head] : unitAfterNumber(head)?.[lang];
  const per = under.map((part) => PER_NAMES[part]?.[lang]);
  return top && per.every(Boolean) ? `${top} ${per.join(lang === "fr" ? " et " : " ")}` : undefined;
}

/** Symbols written as words of their own (≈ × → = and – are read by ./voice). */
const SYMBOLS: Record<string, Say> = {
  "≥": T("supérieur ou égal à", "greater than or equal to"),
  "≤": T("inférieur ou égal à", "less than or equal to"),
  ">": T("supérieur à", "greater than"),
  "<": T("inférieur à", "less than"),
  "±": T("plus ou moins", "plus or minus"),
  "≠": T("différent de", "different from"),
  "~": T("environ", "about"),
  "↑": T("augmentation", "increase"),
  "↓": T("diminution", "decrease"),
  "↗": T("augmente", "rises"),
  "↘": T("diminue", "falls"),
  "⇒": T("donc", "so"),
  "=>": T("donc", "so"),
};

/** An arrow written after a word (FC↑): read as a verb. */
const ARROW_AFTER: Record<string, Say> = {
  "↑": T("augmente", "rises"),
  "↗": T("augmente", "rises"),
  "↓": T("diminue", "falls"),
  "↘": T("diminue", "falls"),
};

const GREEK: Record<string, Say> = {
  α: T("alpha", "alpha"),
  β: T("bêta", "beta"),
  γ: T("gamma", "gamma"),
  δ: T("delta", "delta"),
  Δ: T("delta", "delta"),
  ε: T("epsilon", "epsilon"),
  κ: T("kappa", "kappa"),
  λ: T("lambda", "lambda"),
  µ: T("mu", "mu"),
  μ: T("mu", "mu"),
  π: T("pi", "pi"),
  σ: T("sigma", "sigma"),
  ω: T("oméga", "omega"),
};

// Explicit classes (no \p{…}): every regex here parses on old Safari.
const GREEK_ONE = /[αβγδΔεκλµμπσω]/;
const GREEK_ALL = /[αβγδΔεκλµμπσω]/g;
const ALNUM = /[0-9A-Za-zÀ-ÖØ-öø-ÿŒœÆæ]/;
const LETTERISH = /[A-Za-zÀ-ÖØ-öø-ÿŒœÆæαβγδΔεκλµμπσω⁺⁻²³₂₃]/;
const NUM = "\\d+(?:[.,]\\d+)?";
const NUMBER = new RegExp(`^[+−-]?${NUM}$`);
const RATIO = new RegExp(`^(${NUM})/(${NUM})$`);
const PER = /^(\d+)([a-zA-Z]{1,3})\/(\d+)$/;
const RANGE = new RegExp(`^(${NUM})[-–—](${NUM})(\\D.*)?$`);
const FUSED = new RegExp(`^([+−-]?${NUM})(\\D.*)$`);
const LEAD = /^[«(["“‘']+/;
const TRAIL = /[»)\]"”’.,;:!?…]+$/;

/** A number, possibly a range (0,12–0,20) or approximate (≈ 300): what a unit may follow. */
function isNumberWord(raw: string): boolean {
  const w = raw.replace(LEAD, "").replace(TRAIL, "");
  return /\d$/.test(w) && /^[≈~<>≤≥±+−-]?[\d.,–-]+$/.test(w);
}

/** The decimal mark of the language (0.5 → « 0,5 »), never on a thousands group (1,500). */
function decimal(n: string, lang: TableauLanguage): string {
  const m = /^(\d+)[.,](\d+)$/.exec(n);
  if (!m || (m[2].length === 3 && m[1] !== "0")) return n;
  return `${m[1]}${lang === "fr" ? "," : "."}${m[2]}`;
}

function signed(num: string, lang: TableauLanguage): string {
  const sign = /^[+−-]/.test(num) ? num[0] : "";
  const n = decimal(sign ? num.slice(1) : num, lang);
  if (sign === "+") return `plus ${n}`;
  if (sign) return `${lang === "fr" ? "moins" : "minus"} ${n}`;
  return n;
}

function unitAfterNumber(core: string): Say | undefined {
  return UNITS_AFTER_NUMBER[core] ?? (core.length > 1 ? UNITS_AFTER_NUMBER[core.toLowerCase()] : undefined);
}

function speakCore(core: string, lang: TableauLanguage, prevNumber: boolean, depth: number): string {
  const abbr = ABBR[lang][core];
  if (abbr) return abbr;
  for (const [re, say] of IONS) if (re.test(core)) return say[lang];
  const symbol = SYMBOLS[core];
  if (symbol) return symbol[lang];
  const any = UNITS_ANYWHERE[core.toLowerCase()];
  if (any) return any[lang];
  if (prevNumber) {
    const unit = unitAfterNumber(core)?.[lang] ?? composedUnit(core, lang);
    if (unit) return unit;
  }
  if (NUMBER.test(core)) return signed(core, lang);
  const over = lang === "fr" ? "sur" : "over";
  // 120/80 → « 120 sur 80 ».
  const ratio = RATIO.exec(core);
  if (ratio) return `${decimal(ratio[1], lang)} ${over} ${decimal(ratio[2], lang)}`;
  // 24h/24, 7j/7 → « 24 heures sur 24 ».
  const per = PER.exec(core);
  const perUnit = per ? unitAfterNumber(per[2]) : undefined;
  if (per && perUnit) return `${per[1]} ${perUnit[lang]} ${over} ${per[3]}`;
  if (depth > 2) return core;
  // 60-100, 0,12–0,20 s → « 60 à 100 ».
  const range = RANGE.exec(core);
  if (range) {
    const unit = range[3] ? speakCore(range[3], lang, true, depth + 1) : "";
    return `${decimal(range[1], lang)} ${lang === "fr" ? "à" : "to"} ${decimal(range[2], lang)}${unit ? ` ${unit}` : ""}`;
  }
  // ≥140, <0,5 : the symbol, then the number.
  const cmp = /^(≥|≤|>|<|±|~)(.+)$/.exec(core);
  if (cmp) return `${SYMBOLS[cmp[1]][lang]} ${speakCore(cmp[2], lang, false, depth + 1)}`;
  // ↑FC, FC↑ : the arrow as a word.
  const before = /^([↑↓↗↘])(.+)$/.exec(core);
  if (before) return `${SYMBOLS[before[1]][lang]} ${speakCore(before[2], lang, false, depth + 1)}`;
  const after = /^(.+?)([↑↓↗↘])$/.exec(core);
  if (after) return `${speakCore(after[1], lang, false, depth + 1)} ${ARROW_AFTER[after[2]][lang]}`;
  // 120mmHg, 300ms, 90% : the number, then its unit.
  const fused = FUSED.exec(core);
  if (fused) {
    const unit = speakCore(fused[2], lang, true, depth + 1);
    if (unit !== fused[2]) return `${signed(fused[1], lang)} ${unit}`;
  }
  // Na⁺/K⁺-ATPase, β-bloquants : piece by piece.
  const pieces = splitPieces(core);
  if (pieces.length > 1) {
    const spoken = pieces.map((p) => speakCore(p, lang, false, depth + 1));
    if (spoken.some((s, i) => s !== pieces[i])) return spoken.join(" ");
  }
  // β1, IL-1β, TNFα : the letter's name, apart from its neighbours.
  if (GREEK_ONE.test(core)) {
    return core.replace(GREEK_ALL, (ch: string, at: number) => {
      const name = GREEK[ch] ? GREEK[ch][lang] : ch;
      const pre = at > 0 && ALNUM.test(core[at - 1]) ? " " : "";
      const post = at + 1 < core.length && ALNUM.test(core[at + 1]) ? " " : "";
      return `${pre}${name}${post}`;
    });
  }
  // A charge left on an unknown species (Zn²⁺): not read.
  return core.replace(/[¹²³⁴](?=[⁺⁻])/g, "");
}

/** Splits on « / », and on « - » between two letters (never a minus sign before a number). */
function splitPieces(core: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < core.length; i++) {
    const ch = core[i];
    if (ch === "/" || (ch === "-" && i > 0 && LETTERISH.test(core[i - 1]) && i + 1 < core.length && LETTERISH.test(core[i + 1]))) {
      if (cur) out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out.length ? out : [core];
}

/** The spoken form of one caption word (punctuation and a French elision kept around it). */
export function speakWord(word: string, lang: TableauLanguage, prev?: string | null): string {
  try {
    // Board markup slipped into the speech (Na^{+}, H_{2}O): read without its braces.
    const src = word.includes("{") ? word.replace(/[\^_]\{([^}]*)\}/g, "$1") : word;
    const lead = LEAD.exec(src)?.[0] ?? "";
    const rest = src.slice(lead.length);
    const trail = TRAIL.exec(rest)?.[0] ?? "";
    const core0 = rest.slice(0, rest.length - trail.length);
    if (!core0) return src;
    const elided = lang === "fr" ? /^((?:qu|jusqu|lorsqu|puisqu|[ldjnmstc])['’])(.+)$/i.exec(core0) : null;
    const pre = elided ? elided[1] : "";
    const core = elided ? elided[2] : core0;
    const spoken = speakCore(core, lang, Boolean(prev) && isNumberWord(prev ?? ""), 0);
    return spoken === core ? src : `${lead}${pre}${spoken}${trail}`;
  } catch {
    return word;
  }
}

// ───────────── a whole sentence ─────────────

/** One word of a caption, what is said for it ("" when it is part of the word before), and in which language. */
export interface SpokenWord {
  text: string;
  say: string;
  lang: TableauSpeechLang;
}

/** Signs a voice skips or reads by their name, once the words are known. */
const SIGNS: Record<TableauLanguage, readonly [RegExp, string][]> = {
  fr: [
    [/₂/g, "2"],
    [/₃/g, "3"],
    [/[⁺⁻]/g, ""],
    [/^≈$/, "environ"],
    [/^×$/, "fois"],
    [/^→$/, ","],
    [/^=$/, "égale"],
    [/^&$/, "et"],
    [/(\d)–(?=\d)/g, "$1 à "],
    [/–/g, " "],
  ],
  en: [
    [/₂/g, "2"],
    [/₃/g, "3"],
    [/[⁺⁻]/g, ""],
    [/^≈$/, "about"],
    [/^×$/, "times"],
    [/^→$/, ","],
    [/^=$/, "equals"],
    [/^&$/, "and"],
    [/(\d)–(?=\d)/g, "$1 to "],
    [/–/g, " "],
  ],
};

const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12, XIII: 13 };
/** After these, a Roman numeral is a number: « stade III », « nerf X », « facteur VIII », « NYHA II ». */
const NUMBERED = /^[(«"“]*(?:stades?|types?|grades?|classes?|phases?|nerfs?|facteurs?|niveaux?|degr[ée]s?|temps|angiotensine|NYHA|KDIGO|GOLD|ASA|stages?|class|nerves?|factors?|levels?|degrees?|angiotensin)$/i;

function romanOf(word: string, prev: string | null): string | null {
  if (!prev || !NUMBERED.test(prev)) return null;
  const core = word.replace(TRAIL, "");
  return Object.prototype.hasOwnProperty.call(ROMAN, core) ? `${ROMAN[core]}${word.slice(core.length)}` : null;
}

const AR_UNITS: Record<string, string> = {
  mmhg: "مليمتر زئبقي",
  cmh2o: "سنتيمتر ماء",
  bpm: "نبضة في الدقيقة",
  "/min": "في الدقيقة",
  "mmol/l": "ميلي مول لكل لتر",
  "µmol/l": "ميكرو مول لكل لتر",
  "μmol/l": "ميكرو مول لكل لتر",
  "meq/l": "ميلي مكافئ لكل لتر",
  "mg/l": "مليغرام لكل لتر",
  "mg/dl": "مليغرام لكل ديسيلتر",
  "mg/kg": "مليغرام لكل كيلوغرام",
  "mg/kg/j": "مليغرام لكل كيلوغرام في اليوم",
  "mg/j": "مليغرام في اليوم",
  "g/l": "غرام لكل لتر",
  "g/dl": "غرام لكل ديسيلتر",
  "g/j": "غرام في اليوم",
  "ml/min": "مليلتر في الدقيقة",
  "l/min": "لتر في الدقيقة",
  "pg/ml": "بيكوغرام لكل مليلتر",
  "ng/ml": "نانوغرام لكل مليلتر",
  "kg/m²": "كيلوغرام لكل متر مربع",
  "ui/l": "وحدة لكل لتر",
  mg: "مليغرام",
  µg: "ميكروغرام",
  μg: "ميكروغرام",
  kg: "كيلوغرام",
  g: "غرام",
  ml: "مليلتر",
  l: "لتر",
  cm: "سنتيمتر",
  mm: "مليمتر",
  ms: "ميلي ثانية",
  s: "ثانية",
  min: "دقيقة",
  h: "ساعة",
  j: "يوم",
  "%": "بالمئة",
  "٪": "بالمئة",
  "°c": "درجة مئوية",
};
const AR_SIGNS: Record<string, string> = {
  "≥": "أكبر من أو يساوي",
  "≤": "أقل من أو يساوي",
  ">": "أكبر من",
  "<": "أقل من",
  "=": "يساوي",
  "≈": "حوالي",
  "~": "حوالي",
  "±": "زائد أو ناقص",
  "×": "ضرب",
  "+": "زائد",
  "≠": "لا يساوي",
  "↑": "ارتفاع",
  "↓": "انخفاض",
  "→": "،",
  "←": "،",
  "⇒": "إذن",
};
const ARABIC = /[\u0600-\u06FF\u0750-\u077F]/;
const LATIN = /[A-Za-zÀ-ÖØ-öø-ÿŒœ]/g;

/** A word of a lesson taught in Arabic: its units and signs in Arabic, its French terms by a French voice. */
function arabicWord(word: string, prev: string | null): SpokenWord {
  const lead = /^[«(["“‘']+/.exec(word)?.[0] ?? "";
  const rest = word.slice(lead.length);
  const trail = /[»)\]"”’.,;:!?…،؛؟]+$/.exec(rest)?.[0] ?? "";
  const core = rest.slice(0, rest.length - trail.length);
  const ar = (say: string): SpokenWord => ({ text: word, say: `${lead}${say}${trail}`, lang: "ar" });
  if (AR_SIGNS[core]) return ar(AR_SIGNS[core]);
  const afterNumber = prev !== null && /[\d٠-٩]$/.test(prev);
  const unit = AR_UNITS[core.toLowerCase()] ?? (afterNumber ? composedUnit(core, "ar") : undefined);
  if (unit && (afterNumber || core.length > 3 || core === "%")) return ar(unit);
  // ≥140, 120/80, 60–100, 90%, 120mmHg.
  const sign = /^([≥≤><≈~±])(.+)$/.exec(core);
  if (sign && /\d/.test(sign[2])) return ar(`${AR_SIGNS[sign[1]]} ${arabicWord(sign[2], null).say}`);
  const ratio = /^(\d+(?:[.,]\d+)?)\/(\d+(?:[.,]\d+)?)$/.exec(core);
  if (ratio) return ar(`${ratio[1]} على ${ratio[2]}`);
  const range = /^(\d+(?:[.,]\d+)?)[-–—](\d+(?:[.,]\d+)?)(\D.*)?$/.exec(core);
  if (range) return ar(`${range[1]} إلى ${range[2]}${range[3] ? ` ${AR_UNITS[range[3].toLowerCase()] ?? range[3]}` : ""}`);
  const fused = /^(\d+(?:[.,]\d+)?)([^\d.,].*)$/.exec(core);
  if (fused && AR_UNITS[fused[2].toLowerCase()]) return ar(`${fused[1]} ${AR_UNITS[fused[2].toLowerCase()]}`);
  if (ARABIC.test(core)) return ar(core.replace(/ـ/g, ""));
  const french = speakWord(word, "fr", prev);
  return (french.match(LATIN) ?? []).length >= 3 ? { text: word, say: french, lang: "fr" } : { text: word, say: word, lang: "ar" };
}

const DIGITS = /^\d{1,3}$/;
const GROUP = /^(\d{3})([.,;:!?…)»]*)$/;

/** A comparison with a number, the way a teacher says it: « au-dessus de 140 », « 65 ans ou plus », « est d'au moins 50 ». */
const COMPARED: Record<TableauLanguage, { above: string; below: string; more: string; less: string; atLeast: string; atMost: string; verb: RegExp }> = {
  fr: { above: "au-dessus de", below: "en dessous de", more: "ou plus", less: "ou moins", atLeast: "d'au moins", atMost: "d'au plus", verb: /^(?:est|sont|reste|restent|était|soit|soient|être)$/i },
  en: { above: "above", below: "below", more: "or more", less: "or less", atLeast: "at least", atMost: "at most", verb: /^(?:is|are|stays?|remains?|was|be)$/i },
};
/** What a number counts, written in full. */
const COUNTED = /^(?:ans?|mois|semaines?|jours?|heures?|minutes?|secondes?|points?|critères?|fois|years?|months?|weeks?|days?|hours?|seconds?|criteria|times)$/i;

function isUnitWord(word: string): boolean {
  const core = word.replace(TRAIL, "");
  return Boolean(UNITS_ANYWHERE[core.toLowerCase()] ?? unitAfterNumber(core) ?? composedUnit(core, "fr")) || COUNTED.test(core);
}

/** Reads the comparisons of a sentence (`out`: its words, already read one by one). */
function compare(words: readonly string[], out: SpokenWord[], lang: TableauLanguage): void {
  const say = COMPARED[lang];
  words.forEach((word, i) => {
    const m = /^([«(["“]*)([<>≥≤])(.*)$/.exec(word);
    const number = m ? m[3] || words[i + 1] || "" : "";
    if (!m || !/^[+−-]?\d/.test(number)) return;
    const [, lead, sign, own] = m;
    const value = own ? speakWord(own, lang, null) : "";
    const before = (text: string) => `${lead}${text}${value ? ` ${value}` : ""}`;
    if (sign === ">" || sign === "<") {
      out[i].say = before(sign === ">" ? say.above : say.below);
      return;
    }
    if (say.verb.test(words[i - 1] ?? "")) {
      out[i].say = before(sign === "≥" ? say.atLeast : say.atMost);
      return;
    }
    // After the number, its thousands and its unit.
    let last = own ? i : i + 1;
    while (!TRAIL.test(words[last]) && GROUP.test(words[last + 1] ?? "")) last += 1;
    if (!TRAIL.test(words[last]) && isUnitWord(words[last + 1] ?? "")) last += 1;
    out[i].say = `${lead}${value}`;
    while (last > i && !out[last].say) last -= 1;
    const end = TRAIL.exec(out[last].say)?.[0] ?? "";
    out[last].say = `${out[last].say.slice(0, out[last].say.length - end.length)} ${sign === "≥" ? say.more : say.less}${end}`;
  });
}

/** « PA » before a figure is a blood pressure (elsewhere it may be an action potential: left as written). */
const PRESSURE_NEXT = /^(?:[<>≥≤≈=]|\d{2,3}\/\d{2,3}|systolique|diastolique|moyenne)/;

/** Every word of a text as it is said, in order: what the voice reads, while the captions keep what is written. */
export function spokenWords(text: string, lang: TableauSpeechLang): SpokenWord[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out = words.map((word, i): SpokenWord => {
    const prev = i > 0 ? words[i - 1] : null;
    if (lang === "fr" && /^[«(]?PA$/.test(word) && PRESSURE_NEXT.test(words[i + 1] ?? "")) return { text: word, say: word.replace("PA", "pression artérielle"), lang };
    if (/^[-–—•·]$/.test(word)) {
      // « 60 – 100 » is a range; any other dash is a breath.
      const range = prev !== null && /\d$/.test(prev) && /^\d/.test(words[i + 1] ?? "");
      return { text: word, say: range ? (lang === "fr" ? "à" : lang === "en" ? "to" : "إلى") : lang === "ar" ? "،" : ",", lang };
    }
    if (lang === "ar") return arabicWord(word, prev);
    const said = romanOf(word, prev) ?? speakWord(word, lang, prev);
    return { text: word, say: SIGNS[lang].reduce((say, [sign, name]) => say.replace(sign, name), said), lang };
  });
  // « 1 500 mL »: one number, not « un, cinq cents ».
  let head = -1;
  words.forEach((word, i) => {
    const group = GROUP.exec(word);
    if (!group || i === 0 || !(head >= 0 || DIGITS.test(words[i - 1])) || (head < 0 && words[i - 1] === "0")) {
      head = -1;
      return;
    }
    if (head < 0) head = i - 1;
    out[head].say = `${out[head].say.replace(/[.,;:!?…)»]+$/, "")}${word}`;
    out[i].say = "";
    if (group[2]) head = -1;
  });
  if (lang !== "ar") compare(words, out, lang);
  // An arrow, a dash: a breath after the word before, not a sign on its own.
  out.forEach((word, i) => {
    if (i === 0 || (word.say !== "," && word.say !== "،")) return;
    const before = out[i - 1];
    if (before.say && before.lang === word.lang && !/[.,;:!?…،؛؟]$/.test(before.say)) before.say += word.say;
    word.say = "";
  });
  return out;
}
