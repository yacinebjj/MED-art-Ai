/**
 * Observation médicale — the clinical rotations (terrains de stage) of the
 * Algerian medical faculties and CHUs, shown as a "periodic table": each
 * terrain is a tile with a two-letter symbol, coloured by family. Pure data,
 * no imports: the picker renders from this alone, the intake templates
 * (lib/observation/template.ts) load only once a terrain is chosen.
 */

export type TerrainFamily = "medecine" | "chirurgie" | "mere-enfant" | "specialites" | "urgences";

export interface Terrain {
  id: string;
  /** Two-letter tile symbol. */
  symbol: string;
  name: string;
  /** What the observation of this service insists on — shown under the name. */
  focus: string;
  family: TerrainFamily;
  /** Other names students search it by (abbreviations, old names). */
  aliases?: string;
}

export const TERRAIN_FAMILIES: { id: TerrainFamily; label: string }[] = [
  { id: "medecine", label: "Médecine" },
  { id: "chirurgie", label: "Chirurgie" },
  { id: "mere-enfant", label: "Mère & enfant" },
  { id: "specialites", label: "Spécialités" },
  { id: "urgences", label: "Urgences & réanimation" },
];

export const TERRAINS: Terrain[] = [
  // Médecine
  { id: "cardiologie", symbol: "Ca", name: "Cardiologie", focus: "Douleur thoracique, FDR, auscultation par foyers, IC", family: "medecine" },
  { id: "pneumologie", symbol: "Pn", name: "Pneumo-phtisiologie", focus: "Toux, contage tuberculeux, examen pleuro-pulmonaire", family: "medecine" },
  { id: "gastro", symbol: "Hg", name: "Hépato-gastro-entérologie", focus: "Transit, hémorragies digestives, foie, TR", family: "medecine", aliases: "HGE digestif" },
  { id: "neurologie", symbol: "Ne", name: "Neurologie", focus: "Mode d'installation, déficit, ROT, paires crâniennes", family: "medecine", aliases: "AVC" },
  { id: "nephrologie", symbol: "Np", name: "Néphrologie", focus: "Diurèse, œdèmes, BU, HTA, abord de dialyse", family: "medecine" },
  { id: "endocrinologie", symbol: "En", name: "Endocrinologie-Diabétologie", focus: "Équilibre glycémique, complications, thyroïde, pieds", family: "medecine", aliases: "endoc diabète thyroïde" },
  { id: "hematologie", symbol: "Hm", name: "Hématologie", focus: "Syndromes anémique, hémorragique, tumoral, infectieux", family: "medecine" },
  { id: "rhumatologie", symbol: "Rh", name: "Rhumatologie", focus: "Horaire de la douleur, articulations, rachis", family: "medecine" },
  { id: "medecine-interne", symbol: "Mi", name: "Médecine interne", focus: "Signes généraux, atteintes systémiques", family: "medecine", aliases: "MI" },
  { id: "infectiologie", symbol: "In", name: "Maladies infectieuses", focus: "Fièvre, contage, porte d'entrée, signes de gravité", family: "medecine", aliases: "infectieux fièvre" },
  { id: "oncologie", symbol: "On", name: "Oncologie médicale", focus: "Histologie, TNM, traitements reçus, état général (OMS)", family: "medecine" },
  { id: "medecine-generale", symbol: "Mg", name: "Médecine générale", focus: "Consultation en polyclinique / EPSP", family: "medecine", aliases: "MG EPSP polyclinique" },
  // Chirurgie
  { id: "chirurgie-generale", symbol: "Cg", name: "Chirurgie générale", focus: "Abdomen aigu, orifices herniaires, TR, ASA", family: "chirurgie" },
  { id: "orthopedie", symbol: "Ot", name: "Orthopédie-Traumatologie", focus: "Mécanisme, déformation, examen vasculo-nerveux distal", family: "chirurgie", aliases: "trauma traumatologie fracture" },
  { id: "urologie", symbol: "Ur", name: "Urologie", focus: "Troubles mictionnels, hématurie, bourses, TR prostatique", family: "chirurgie" },
  { id: "neurochirurgie", symbol: "Nc", name: "Neurochirurgie", focus: "Glasgow, pupilles, HTIC, rachis et niveau lésionnel", family: "chirurgie" },
  { id: "chirurgie-thoracique", symbol: "Ct", name: "Chirurgie thoracique", focus: "Examen pleuro-pulmonaire, drainage, traumatisme thoracique", family: "chirurgie" },
  { id: "chirurgie-cardiovasculaire", symbol: "Cv", name: "Chirurgie cardio-vasculaire", focus: "Claudication, pouls, troubles trophiques, IPS", family: "chirurgie", aliases: "CCV vasculaire" },
  { id: "chirurgie-pediatrique", symbol: "Cp", name: "Chirurgie pédiatrique", focus: "Abdomen de l'enfant, hernies, bourses, malformations", family: "chirurgie" },
  { id: "maxillo-faciale", symbol: "Mx", name: "Chirurgie maxillo-faciale", focus: "Examens exo- et endobuccal, ouverture buccale, denture", family: "chirurgie", aliases: "CMF stomatologie" },
  { id: "brules", symbol: "Br", name: "Chirurgie plastique & brûlés", focus: "Agent, surface brûlée, profondeur, inhalation", family: "chirurgie", aliases: "brûlure plastie" },
  // Mère & enfant
  { id: "pediatrie", symbol: "Pd", name: "Pédiatrie", focus: "Périnatal, croissance, développement, PEV, hydratation", family: "mere-enfant" },
  { id: "neonatologie", symbol: "Nn", name: "Néonatologie", focus: "Anamnèse infectieuse, Apgar, réflexes archaïques, Silverman", family: "mere-enfant", aliases: "néonat nouveau-né" },
  { id: "obstetrique", symbol: "Ob", name: "Obstétrique", focus: "Terme, HU, BCF, contractions, toucher vaginal", family: "mere-enfant", aliases: "maternité grossesse accouchement" },
  { id: "gynecologie", symbol: "Gy", name: "Gynécologie", focus: "Cycles, seins, spéculum, toucher vaginal", family: "mere-enfant" },
  // Spécialités
  { id: "orl", symbol: "Or", name: "ORL", focus: "Otoscopie, acoumétrie, rhinoscopie, cou", family: "specialites" },
  { id: "ophtalmologie", symbol: "Op", name: "Ophtalmologie", focus: "Acuité visuelle, lampe à fente, tonus, fond d'œil", family: "specialites", aliases: "ophtalmo" },
  { id: "dermatologie", symbol: "De", name: "Dermatologie", focus: "Lésion élémentaire, topographie, muqueuses, phanères", family: "specialites" },
  { id: "psychiatrie", symbol: "Ps", name: "Psychiatrie", focus: "Examen psychiatrique, biographie, risque suicidaire", family: "specialites", aliases: "psy" },
  { id: "readaptation", symbol: "Mp", name: "Médecine physique & réadaptation", focus: "Bilan articulaire, testing, marche, autonomie", family: "specialites", aliases: "MPR rééducation kiné" },
  // Urgences & réanimation
  { id: "urgences", symbol: "Um", name: "Urgences médico-chirurgicales", focus: "Tri, ABCDE, gestes déjà faits, réévaluation", family: "urgences", aliases: "UMC SAU" },
  { id: "reanimation", symbol: "Ra", name: "Réanimation", focus: "Défaillances d'organes, ventilation, amines, scores", family: "urgences", aliases: "réa USI" },
  { id: "anesthesie", symbol: "An", name: "Anesthésie (consultation pré-anesthésique)", focus: "ASA, critères d'intubation difficile, traitements", family: "urgences", aliases: "CPA anesthésie-réanimation" },
];

export function findTerrain(id: string | null | undefined): Terrain | undefined {
  return id ? TERRAINS.find((terrain) => terrain.id === id) : undefined;
}
