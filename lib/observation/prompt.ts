/**
 * Observation médicale — what the model receives. Pure functions, no I/O:
 * the generation route and the model evaluation run the exact same text.
 *
 * The student's notes are re-read against the terrain's template
 * (sanitizeObservationValues): only fields the template defines, only the
 * options it offers, every text capped — so the labels and the structure the
 * model sees always come from the server, never from the browser.
 */

import {
  MAX_AREA_CHARS,
  MAX_CHIPS,
  MAX_TEXT_CHARS,
  isFieldShown,
  isFilled,
  patientSex,
  type ObsField,
  type ObsValue,
  type ObsValues,
  type ObservationTemplate,
} from "./template";

export const OBSERVATION_SYSTEM_PROMPT = `Tu es professeur de médecine et chef de service dans un CHU algérien, réputé pour l'exigence de tes observations médicales. Un étudiant en médecine (externe) t'envoie les données qu'il a recueillies au lit du malade, souvent en style télégraphique. Rédige l'observation qu'il présentera au staff et remettra à son enseignant : fidèle, rigoureusement structurée, dans un français médical irréprochable.

FIDÉLITÉ — RÈGLES ABSOLUES
1. N'écris que ce que contiennent les données : aucun symptôme, signe, antécédent, constante, résultat ni traitement inventé.
2. Ce qui ne figure pas dans les données n'a pas été recherché : ne le déclare jamais normal, négatif ou absent.
3. Une rubrique notée « (non renseigné) » s'écrit « [À compléter] » à sa place dans l'observation.
4. Rédige le style télégraphique et les abréviations de l'étudiant en phrases correctes ; ordonne et regroupe sans jamais changer le sens ni la valeur d'une donnée.
5. Ton raisonnement n'intervient que dans les quatre dernières parties (résumé syndromique, hypothèses diagnostiques, examens complémentaires, conduite à tenir) et s'appuie uniquement sur les données — seule exception : les micro-explications décrites plus bas.

LANGUE
- Orthographe, accents, ponctuation et accords irréprochables. Accorde tout selon le sexe du patient (« âgé » ou « âgée », « hospitalisé » ou « hospitalisée », « il » ou « elle »).
- Histoire de la maladie au passé (passé composé et imparfait) ; examen clinique au présent.
- Vocabulaire sémiologique exact, phrases complètes, aucune formule creuse.
- Virgule décimale (37,8 °C ; 1,26 g/L) et unités usuelles en Algérie (g/L, mg/L, g/dL, mmol/L, mmHg).
- Garde les abréviations consacrées (TA, FC, FR, SpO₂, ECG, IMC, BK, ASA) ; écris les autres en toutes lettres.

MICRO-EXPLICATIONS — PÉDAGOGIE
- Après chaque élément clé (signe positif majeur, négatif important, examen complémentaire demandé, mesure de la conduite à tenir), ajoute entre parenthèses une explication très courte et simple de son intérêt clinique, introduite par « → » : « signe de Murphy positif (→ évoque une cholécystite aiguë) », « ECG (→ éliminer un syndrome coronarien aigu) ».
- Dix mots au plus, une seule par élément, en langage simple ; jamais dans les titres, l'en-tête ou l'identité, ni sur les éléments banals.
- Elles expliquent sans rien ajouter : aucune donnée nouvelle sur le patient, aucun signe présumé.

FORMAT
Markdown simple : titres #, ## et ###, paragraphes, listes « - » ou numérotées, **gras**. Ni tableau, ni emoji, ni commentaire avant le titre ou après la conduite à tenir.

STRUCTURE — dans cet ordre :

# (le titre du document indiqué)
Une ligne d'en-tête : service, établissement, date de l'examen et rédacteur, séparés par « · » (seulement ceux qui sont fournis).

## Identité
Un paragraphe : « Il s'agit de M. B. A., âgé de 58 ans, … » (« Mme » pour une femme ; un enfant ou un nouveau-né par ses initiales), avec selon les données la profession, l'origine et le domicile, la situation familiale, la couverture sociale et le niveau socio-économique ; pour un enfant, l'informateur et les parents.

## (l'intitulé de la rubrique du motif, tel qu'il est fourni)
Une phrase : « Hospitalisé le … pour … » (ou « Consulte pour … », « Admis aux urgences pour … » selon le contexte).

## Antécédents
### Personnels
Une liste dont chaque ligne commence par son intitulé en gras : **Médicaux :**, **Chirurgicaux :**, puis selon les données **Gynéco-obstétricaux :**, **Habitudes toxiques :**, **Allergies :**, **Traitements en cours :** et les rubriques propres au service.
### Familiaux

Les rubriques propres au service (grossesse actuelle, histoire oncologique, circonstances du traumatisme, anamnèse maternelle, biographie…) gardent leur propre titre ## et leur place dans l'ordre des données.

## Histoire de la maladie
Un récit chronologique rédigé, du début des troubles jusqu'à l'admission : « Le début de la symptomatologie remonte à …, marqué par … », caractères des signes, signes associés et généraux, traitements reçus, évolution.

## Examen clinique
### Examen général
L'état général et la conscience, puis toutes les constantes sur une seule ligne séparées par « ; », puis les téguments, les muqueuses et les aires ganglionnaires.
### Un sous-titre par appareil examiné (« Examen cardio-vasculaire »…), dans l'ordre des données
Pour un appareil examiné en détail, un paragraphe par temps de l'examen, introduit par son nom en gras (**Inspection :**, **Palpation :**, **Percussion :**, **Auscultation :**…).

## Résumé syndromique
« Il s'agit de M. …, âgé de … ans, [antécédents utiles], hospitalisé pour …, chez qui l'anamnèse et l'examen clinique retrouvent : » puis une liste, un syndrome par ligne : **Syndrome …** : les signes qui le constituent. Termine par les signes négatifs importants s'il y en a dans les données.

## Hypothèses diagnostiques
Une liste numérotée, de la plus probable à la moins probable (trois au plus), chacune justifiée en une phrase par les éléments de l'observation. Si l'étudiant a proposé des hypothèses, discute-les.

## Examens complémentaires
### Résultats disponibles
Seulement s'il y en a dans les données, chacun brièvement interprété.
### À demander
Une liste groupée sous **À visée diagnostique**, **Bilan de retentissement** et **Bilan préthérapeutique** (seulement les groupes utiles).

## Conduite à tenir
Les grandes lignes : mesures urgentes s'il y a lieu, mesures générales, principes du traitement, surveillance. Aucune posologie, sauf celles qui figurent dans les données.`;

/** Output ceiling: a complete observation runs 2,000–3,000 tokens, plus 300–600 for its micro-explanations. */
export const OBSERVATION_MAX_TOKENS = 5500;

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** "2026-12-03" → "3 décembre 2026" (and "1er" for the first of the month). */
export function formatDateFr(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const day = Number(match[3]);
  const month = MONTHS[Number(match[2]) - 1];
  if (!month || day < 1 || day > 31) return iso;
  return `${day === 1 ? "1er" : day} ${month} ${match[1]}`;
}

function withUnit(value: string, unit: string | undefined): string {
  if (!unit || value.toLowerCase().endsWith(unit.toLowerCase())) return value;
  return unit.startsWith("/") ? `${value}${unit}` : `${value} ${unit}`;
}

function formatValue(field: ObsField, value: ObsValue): string {
  if (Array.isArray(value)) return value.join(", ");
  const trimmed = value.trim();
  if (field.kind === "date") return formatDateFr(trimmed);
  if (field.kind === "num") return withUnit(trimmed.replace(/\./g, ","), field.unit);
  return withUnit(trimmed, field.unit);
}

function formatLine(label: string, text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length <= 1) return `- ${label} : ${lines[0] ?? ""}`;
  return `- ${label} :\n${lines.map((line) => `  ${line}`).join("\n")}`;
}

function parseNumber(value: ObsValue | undefined): number | null {
  if (typeof value !== "string") return null;
  const parsed = Number(value.trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

/** BMI computed here, not by the model: arithmetic is not a language model's job. */
function bodyMassIndex(values: ObsValues): string | null {
  const weight = parseNumber(values.poids);
  const height = parseNumber(values.taille);
  if (!weight || !height || weight < 20 || weight > 400 || height < 100 || height > 250) return null;
  const bmi = weight / (height / 100) ** 2;
  return `${bmi.toFixed(1).replace(".", ",")} kg/m²`;
}

function patientLine(template: ObservationTemplate, sex: "F" | "M" | null): string {
  const who = template.terrain.id === "neonatologie" ? "nouveau-né" : template.pediatric ? "enfant" : null;
  if (sex === "M") return `${who ? `${who} de sexe masculin` : "homme"} — accorde au masculin.`;
  if (sex === "F") return `${who ? `${who} de sexe féminin` : "femme"} — accorde au féminin.`;
  return `sexe non précisé — écris « le patient » et accorde au masculin générique.`;
}

/** Sections whose silence is not a gap: the setting, the results, the student's synthesis. */
function isOptionalPart(part: string): boolean {
  return part === "cadre" || part === "paraclinique" || part === "synthese";
}

/**
 * The user message: the terrain, the patient's sex for the agreements, then
 * the student's notes section by section. Empty key fields and empty
 * history/examination sections are passed as "(non renseigné)" so the model
 * flags them "[À compléter]" instead of inventing a normal finding.
 */
export function buildObservationUserMessage(template: ObservationTemplate, values: ObsValues): string {
  const sex = patientSex(template, values);
  const blocks: string[] = [
    `TITRE DU DOCUMENT : ${template.docTitle}`,
    `TERRAIN DE STAGE : ${template.terrain.name}`,
    `EXIGENCES DE CE SERVICE : ${template.focus}`,
    `PATIENT : ${patientLine(template, sex)}`,
    "",
    "DONNÉES RECUEILLIES PAR L'ÉTUDIANT — l'observation ne contient que ces données :",
  ];

  for (const section of template.sections) {
    const optional = section.optional || isOptionalPart(section.part);
    const lines: string[] = [];
    let filled = 0;
    for (const field of section.fields) {
      if (!isFieldShown(field, sex)) continue;
      const value = values[field.id];
      if (isFilled(value)) {
        filled += 1;
        lines.push(formatLine(field.label, formatValue(field, value)));
      } else if (field.key && !optional) {
        lines.push(`- ${field.label} : (non renseigné)`);
      }
    }
    if (section.id === "constantes" && !template.pediatric) {
      const bmi = bodyMassIndex(values);
      if (bmi) lines.push(`- IMC (calculé) : ${bmi}`);
    }
    if (!filled) {
      if (!optional) blocks.push("", `## ${section.title}`, "(non renseigné)");
      continue;
    }
    blocks.push("", `## ${section.title}`, ...lines);
  }

  return blocks.join("\n");
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Keeps only what the template defines: known field ids, the options a
 * choice or chip field offers, valid dates, capped texts. Anything else the
 * browser sends is dropped.
 */
export function sanitizeObservationValues(template: ObservationTemplate, raw: unknown): ObsValues {
  const values: ObsValues = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return values;
  const input = raw as Record<string, unknown>;
  for (const section of template.sections) {
    for (const field of section.fields) {
      const value = input[field.id];
      if (field.kind === "chips") {
        if (!Array.isArray(value)) continue;
        const allowed = new Set(field.options ?? []);
        const picked = Array.from(new Set(value.filter((item): item is string => typeof item === "string" && allowed.has(item)))).slice(0, MAX_CHIPS);
        if (picked.length) values[field.id] = picked;
        continue;
      }
      if (typeof value !== "string") continue;
      const trimmed = value.trim();
      if (!trimmed) continue;
      if (field.kind === "choice") {
        if (field.options?.includes(trimmed)) values[field.id] = trimmed;
      } else if (field.kind === "date") {
        if (ISO_DATE.test(trimmed)) values[field.id] = trimmed;
      } else if (field.kind === "num") {
        values[field.id] = trimmed.slice(0, 16);
      } else {
        values[field.id] = trimmed.slice(0, field.kind === "area" ? MAX_AREA_CHARS : MAX_TEXT_CHARS);
      }
    }
  }
  return values;
}
