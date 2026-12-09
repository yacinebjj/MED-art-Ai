import { AUTRES_SERVICES } from "./services-autres";
import { CHIRURGIE_SERVICES } from "./services-chirurgie";
import { MEDECINE_SERVICES } from "./services-medecine";
import { AUTRES_TESTS } from "./tests-autres";
import { CARDIO_PNEUMO_TESTS } from "./tests-cardio-pneumo";
import { LOCOMOTEUR_TESTS } from "./tests-locomoteur";
import { NEURO_TESTS } from "./tests-neuro";
import type { ClinicalTest, ServiceReference, TestGroupId } from "./types";

export type { ClinicalTest, ServiceReference, TestGroupId } from "./types";

export const TEST_GROUPS: readonly { id: TestGroupId; label: string }[] = [
  { id: "cardio", label: "Cardio-vasculaire" },
  { id: "pneumo", label: "Pleuro-pulmonaire" },
  { id: "neuro", label: "Neurologie" },
  { id: "genou", label: "Genou" },
  { id: "epaule", label: "Épaule" },
  { id: "main", label: "Poignet & main" },
  { id: "rachis", label: "Rachis & bassin" },
  { id: "abdo", label: "Abdomen & digestif" },
  { id: "uro", label: "Rein & voies urinaires" },
  { id: "endoc", label: "Endocrinologie" },
  { id: "orl", label: "ORL" },
  { id: "ophtalmo", label: "Ophtalmologie" },
  { id: "obst", label: "Gynéco-obstétrique" },
  { id: "pediatrie", label: "Pédiatrie & néonatologie" },
  { id: "urgences", label: "Urgences & scores" },
];

export const CLINICAL_TESTS: readonly ClinicalTest[] = [...CARDIO_PNEUMO_TESTS, ...NEURO_TESTS, ...LOCOMOTEUR_TESTS, ...AUTRES_TESTS];

const BY_ID = new Map(CLINICAL_TESTS.map((test) => [test.id, test]));

export function findTest(id: string): ClinicalTest | undefined {
  return BY_ID.get(id);
}

const SERVICES: Readonly<Record<string, ServiceReference>> = { ...MEDECINE_SERVICES, ...CHIRURGIE_SERVICES, ...AUTRES_SERVICES };

export function serviceReference(terrainId: string): ServiceReference | undefined {
  return Object.prototype.hasOwnProperty.call(SERVICES, terrainId) ? SERVICES[terrainId] : undefined;
}

/** The terrain's own tests first, in examination order, then the rest of its groups. */
export function testsForService(terrainId: string): ClinicalTest[] {
  const reference = serviceReference(terrainId);
  if (!reference) return [];
  const seen = new Set<string>();
  const out: ClinicalTest[] = [];
  const add = (test: ClinicalTest | undefined) => {
    if (test && !seen.has(test.id)) {
      seen.add(test.id);
      out.push(test);
    }
  };
  reference.tests.forEach((id) => add(findTest(id)));
  reference.groups?.forEach((group) => CLINICAL_TESTS.forEach((test) => test.group === group && add(test)));
  return out;
}

/** "a · b · c" → ["a", "b", "c"]. */
export function splitList(list: string): string[] {
  return list
    .split(" · ")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** The order of every physical examination, with how to do each step and what is normal or not. */
export const EXAM_STEPS: readonly { title: string; how: string; normal: string; abnormal: string }[] = [
  {
    title: "Constantes et examen général",
    how: "TA aux deux bras, FC, FR, SpO₂, température, glycémie capillaire, poids, taille (IMC), douleur (EVA) ; puis état général (OMS), conscience, conjonctives, hydratation, téguments, œdèmes et aires ganglionnaires.",
    normal: "TA < 140/90 mmHg · FC 60–100/min · FR 12–20/min · SpO₂ ≥ 95 % · T° < 38 °C · conjonctives colorées · pas d'ictère, de cyanose, de pli cutané, d'œdème ni d'adénopathie.",
    abnormal: "Fièvre, hypotension, tachycardie, polypnée, désaturation, pâleur, ictère, cyanose, déshydratation, amaigrissement, adénopathie (siège, taille, consistance, mobilité).",
  },
  {
    title: "Inspection",
    how: "Patient dévêtu jusqu'à la région examinée, bien éclairé, toujours en comparant les deux côtés : morphologie, attitude, déformations, cicatrices, lésions cutanées, circulation veineuse, mouvements respiratoires, battements visibles.",
    normal: "Morphologie symétrique, mouvements amples et synchrones, peau saine.",
    abnormal: "Asymétrie, voussure, tirage, balancement, circulation collatérale, cicatrice, déformation, amyotrophie, éruption.",
  },
  {
    title: "Palpation",
    how: "Mains réchauffées, en commençant loin de la zone douloureuse, d'abord superficielle puis profonde : douleur provoquée, défense, masse (siège, taille, consistance, mobilité, battements), organes (foie, rate, reins, thyroïde), vibrations vocales, choc de pointe, pouls.",
    normal: "Souple, indolore, sans masse ; organes non palpables ou de taille normale ; pouls présents et symétriques.",
    abnormal: "Défense ou contracture, masse, organomégalie, frémissement, vibrations modifiées, pouls abolis ou asymétriques.",
  },
  {
    title: "Percussion",
    how: "Majeur de la main gauche à plat (plessimètre), frappé d'un coup sec du majeur droit ; comparer les deux côtés, délimiter les matités (foie, rate, globe vésical, épanchement).",
    normal: "Sonorité pulmonaire, tympanisme abdominal, flèche hépatique de 10 à 12 cm sur la ligne médio-claviculaire.",
    abnormal: "Matité (liquide, condensation, organe augmenté de volume), tympanisme ou hypersonorité (gaz, pneumothorax, emphysème).",
  },
  {
    title: "Auscultation",
    how: "Au calme, patient détendu : membrane pour les sons aigus (B1-B2, souffles, murmure vésiculaire), cloche pour les sons graves (galop, roulement mitral) ; comparer et noter le temps, le siège, l'intensité et l'irradiation de chaque bruit.",
    normal: "B1-B2 réguliers sans souffle ; murmure vésiculaire symétrique ; bruits hydro-aériques présents.",
    abnormal: "Souffle, galop, frottement, râles, murmure aboli, silence abdominal (iléus) ou bruits de lutte (occlusion), souffle vasculaire.",
  },
  {
    title: "Tests et manœuvres spécifiques",
    how: "En fin d'examen de chaque appareil, les manœuvres propres au motif (voir l'onglet Tests) : un résultat précis — positif ou négatif, côté, angle, score.",
    normal: "Chaque test négatif écrit comme tel : un signe recherché et absent est une donnée.",
    abnormal: "Chaque test positif nommé, avec ce qu'il évoque.",
  },
];
