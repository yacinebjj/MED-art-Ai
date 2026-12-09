/**
 * Observation médicale — the intake templates, one per terrain de stage
 * (lib/observation/terrains.ts). Shared by the workspace (loaded on demand,
 * once a terrain is chosen) and the generation route, which rebuilds the
 * template from the terrain id and reads ONLY the fields it defines: the
 * labels the model sees never come from the browser.
 *
 * A template is a list of sections in the order of a CHU observation
 * (cadre → identité → motif → antécédents → histoire → examen →
 * paraclinique → synthèse). Every examination field carries the classic
 * normal description, inserted by its "Normal" button and editable.
 */

import { findTerrain, type Terrain } from "./terrains";

export type FieldKind = "text" | "area" | "num" | "choice" | "chips" | "date";

export interface ObsField {
  id: string;
  label: string;
  kind: FieldKind;
  placeholder?: string;
  unit?: string;
  options?: readonly string[];
  /** The standard normal finding, inserted by the field's "Normal" button. */
  normal?: string;
  /** A key element of this terrain's observation — listed when left empty. */
  key?: boolean;
  /** Asked only for this sex (gynéco-obstétrical history, prostate, bourses…). */
  only?: "F" | "M";
  hint?: string;
  /** Value of a new observation: a fixed text, or today's date. */
  prefill?: string;
}

export type ObsPart = "cadre" | "anamnese" | "examen" | "paraclinique" | "synthese";

export interface ObsSection {
  id: string;
  title: string;
  part: ObsPart;
  subtitle?: string;
  /** Short fields side by side (identity, constants) instead of one per row. */
  grid?: boolean;
  /** Left out of the observation when empty, instead of flagged "à compléter". */
  optional?: boolean;
  fields: ObsField[];
}

export interface ObservationTemplate {
  terrain: Terrain;
  sections: ObsSection[];
  /** Set for terrains whose patient is always a woman (obstetrics, gynaecology). */
  fixedSex?: "F";
  /** A child or a newborn: no adult BMI, growth charts instead. */
  pediatric?: boolean;
  /** What the generation insists on for this terrain. */
  focus: string;
  /** The document's title: "Observation médicale", or the terrain's own. */
  docTitle: string;
}

export type ObsValue = string | string[];
export type ObsValues = Record<string, ObsValue>;

export const PART_LABELS: Record<ObsPart, string> = {
  cadre: "Cadre",
  anamnese: "Anamnèse",
  examen: "Examen clinique",
  paraclinique: "Paraclinique",
  synthese: "Synthèse",
};

/** Upper bounds, enforced by the route too. */
export const MAX_TEXT_CHARS = 600;
export const MAX_AREA_CHARS = 4000;
export const MAX_CHIPS = 24;

// ── Field builders ───────────────────────────────────────────────────────

type Extra = Partial<Omit<ObsField, "id" | "label" | "kind">>;

const text = (id: string, label: string, extra: Extra = {}): ObsField => ({ id, label, kind: "text", ...extra });
const area = (id: string, label: string, extra: Extra = {}): ObsField => ({ id, label, kind: "area", ...extra });
const num = (id: string, label: string, unit: string, extra: Extra = {}): ObsField => ({ id, label, kind: "num", unit, ...extra });
const choice = (id: string, label: string, options: readonly string[], extra: Extra = {}): ObsField => ({ id, label, kind: "choice", options, ...extra });
const chips = (id: string, label: string, options: readonly string[], extra: Extra = {}): ObsField => ({ id, label, kind: "chips", options, ...extra });
const date = (id: string, label: string, extra: Extra = {}): ObsField => ({ id, label, kind: "date", ...extra });

const section = (id: string, title: string, part: ObsPart, fields: ObsField[], extra: Partial<Pick<ObsSection, "subtitle" | "grid" | "optional">> = {}): ObsSection => ({
  id,
  title,
  part,
  fields,
  ...extra,
});

export const TODAY_PREFILL = "__today__";

// ── Cadre & identité ─────────────────────────────────────────────────────

function cadre(terrain: Terrain): ObsSection {
  return section(
    "cadre",
    "Cadre de l'observation",
    "cadre",
    [
      text("service", "Service", { prefill: terrain.name }),
      text("etablissement", "Établissement", { placeholder: "CHU Mustapha Pacha, Alger" }),
      date("date_examen", "Date de l'examen", { prefill: TODAY_PREFILL }),
      date("date_entree", "Date d'entrée"),
      choice("mode_admission", "Admis(e) par", ["Les urgences", "La consultation", "Transfert d'un autre service", "Admission programmée"]),
      text("salle_lit", "Salle / lit", { placeholder: "Salle 3, lit 12" }),
      text("redacteur", "Rédigée par", { placeholder: "Votre nom — externe de 5e année" }),
    ],
    { grid: true }
  );
}

const INITIALES = text("initiales", "Initiales du patient", { placeholder: "B. A.", key: true, hint: "Initiales uniquement : secret médical." });
const SEXE = choice("sexe", "Sexe", ["Masculin", "Féminin"], { key: true });
const PROFESSION = text("profession", "Profession", { placeholder: "Enseignant, retraité, sans profession…" });
const ORIGINE = text("origine", "Originaire de / demeurant à", { placeholder: "Originaire et demeurant à Blida" });
const COUVERTURE = choice("couverture", "Couverture sociale", ["Assuré(e) social(e)", "Non assuré(e)"]);
const NIVEAU = choice("niveau", "Niveau socio-économique", ["Bas", "Moyen", "Bon"]);
const CONSANGUINITE = choice("consanguinite", "Consanguinité des parents", ["Pas de consanguinité", "1er degré", "2e degré", "Éloignée"]);
const GROUPE = choice("groupe_sanguin", "Groupe sanguin", ["A+", "A−", "B+", "B−", "AB+", "AB−", "O+", "O−"]);

function identiteAdulte(extra: ObsField[] = []): ObsSection {
  return section(
    "identite",
    "Identité du patient",
    "anamnese",
    [
      INITIALES,
      num("age", "Âge", "ans", { key: true }),
      SEXE,
      PROFESSION,
      ORIGINE,
      choice("situation", "Situation familiale", ["Célibataire", "Marié(e)", "Divorcé(e)", "Veuf / veuve"]),
      num("enfants", "Nombre d'enfants", ""),
      COUVERTURE,
      NIVEAU,
      ...extra,
    ],
    { grid: true }
  );
}

function identiteEnfant(): ObsSection {
  return section(
    "identite",
    "Identité de l'enfant",
    "anamnese",
    [
      { ...INITIALES, label: "Initiales de l'enfant" },
      text("age", "Âge", { placeholder: "18 mois", key: true }),
      SEXE,
      text("rang", "Rang dans la fratrie", { placeholder: "2e sur 3" }),
      choice("informateur", "Informateur", ["La mère", "Le père", "Les deux parents", "Un autre accompagnant"]),
      CONSANGUINITE,
      ORIGINE,
      COUVERTURE,
      NIVEAU,
      area("parents", "Parents : âge, profession, santé", { placeholder: "Père 38 ans, commerçant, bien portant ; mère 32 ans, femme au foyer, diabétique" }),
    ],
    { grid: true }
  );
}

function identiteNouveauNe(): ObsSection {
  return section(
    "identite",
    "Identité du nouveau-né",
    "anamnese",
    [
      { ...INITIALES, label: "Nouveau-né (initiales)", placeholder: "Bébé de Mme B." },
      text("age", "Âge (heures / jours de vie)", { placeholder: "J3 de vie", key: true }),
      SEXE,
      CONSANGUINITE,
      ORIGINE,
      NIVEAU,
    ],
    { grid: true }
  );
}

function identiteFemme(extra: ObsField[] = []): ObsSection {
  return section(
    "identite",
    "Identité de la patiente",
    "anamnese",
    [
      { ...INITIALES, label: "Initiales de la patiente" },
      num("age", "Âge", "ans", { key: true }),
      PROFESSION,
      ORIGINE,
      choice("situation", "Situation familiale", ["Célibataire", "Mariée", "Divorcée", "Veuve"]),
      COUVERTURE,
      NIVEAU,
      ...extra,
    ],
    { grid: true }
  );
}

// ── Anamnèse ─────────────────────────────────────────────────────────────

const motif = (placeholder: string, label = "Motif d'hospitalisation"): ObsSection =>
  section("motif", label, "anamnese", [area("motif", label, { placeholder, key: true })]);

const TERRAIN_GENERAL = ["HTA", "Diabète de type 2", "Diabète de type 1", "Dyslipidémie", "Asthme", "BPCO", "Tuberculose traitée", "Cardiopathie", "Insuffisance rénale chronique", "Dysthyroïdie", "Ulcère gastro-duodénal", "Hépatite virale", "Épilepsie", "AVC"];

function antecedentsPersonnels(options: { terrain?: readonly string[]; extra?: ObsField[]; obstetrical?: boolean } = {}): ObsSection {
  return section("atcd_perso", "Antécédents personnels", "anamnese", [
    chips("atcd_terrain", "Terrain", ["Aucun antécédent notable", ...(options.terrain ?? TERRAIN_GENERAL)]),
    area("atcd_medicaux", "Médicaux — précisions", { placeholder: "HTA depuis 10 ans sous amlodipine 5 mg/j, bien équilibrée…" }),
    area("atcd_chirurgicaux", "Chirurgicaux", { placeholder: "Cholécystectomie en 2018, suites simples…" }),
    ...(options.obstetrical === false ? [] : [area("atcd_gyneco", "Gynéco-obstétricaux", { only: "F" as const, placeholder: "Ménarche à 13 ans, cycles réguliers, G3P3, contraception orale…" })]),
    ...(options.extra ?? []),
    chips("toxiques", "Habitudes toxiques", ["Non-fumeur", "Tabac", "Ex-fumeur", "Tabac à chiquer (chemma)", "Alcool", "Cannabis"]),
    text("toxiques_precisions", "Précisions", { placeholder: "Tabac : 25 paquets-années, sevré depuis 2 ans" }),
    area("mode_vie", "Mode de vie et environnement", { placeholder: "Enseignant, marié, 3 enfants ; appartement au 4e étage sans ascenseur ; sédentaire ; pas de voyage récent ni d'animaux" }),
    chips("allergies", "Allergies", ["Aucune allergie connue", "Pénicilline", "AINS / aspirine", "Produits de contraste iodés", "Alimentaire"]),
    area("traitements", "Traitements en cours", { placeholder: "Metformine 850 mg × 2/j, amlodipine 5 mg/j…" }),
  ]);
}

function antecedentsFamiliaux(extra: readonly string[] = []): ObsSection {
  return section("atcd_fam", "Antécédents familiaux", "anamnese", [
    chips("fam", "Dans la famille", ["Aucun antécédent familial notable", "Consanguinité des parents", "Diabète", "HTA", "Cardiopathie / mort subite", "Cancer", "Tuberculose", "Maladie héréditaire", ...extra]),
    area("fam_precisions", "Précisions", { placeholder: "Père diabétique, mère décédée d'un AVC à 60 ans…" }),
  ]);
}

const SIGNES_GENERAUX = ["Fièvre", "Frissons", "Sueurs nocturnes", "Asthénie", "Anorexie", "Amaigrissement", "Altération de l'état général"];

function histoire(options: { signes: readonly string[]; extra?: ObsField[]; label?: string }): ObsSection {
  return section("hdm", "Histoire de la maladie", "anamnese", [
    text("debut", "Début des troubles", { placeholder: "Il y a 5 jours, de façon brutale" }),
    chips("signes", options.label ?? "Signes fonctionnels", options.signes),
    chips("signes_generaux", "Signes généraux", SIGNES_GENERAUX),
    area("caracterisation", "Caractérisation du signe principal (PQRST)", {
      placeholder: "P : provoqué / calmé par… · Q : type… · R : siège, irradiation… · S : intensité (EVA), signes associés… · T : début, durée, horaire, évolution",
    }),
    ...(options.extra ?? []),
    area("hdm_recit", "Récit chronologique", {
      key: true,
      placeholder: "Comment tout a commencé, l'évolution jour après jour, les signes associés, les traitements reçus, les examens déjà faits, l'état à l'admission…",
    }),
    text("hdm_traitements", "Traitements reçus avant l'admission", { placeholder: "Amoxicilline 1 g × 2/j pendant 3 jours, sans amélioration" }),
  ]);
}

// ── Examen général & constantes ──────────────────────────────────────────

function examenGeneral(extra: ObsField[] = []): ObsSection {
  return section("examen_general", "Examen général", "examen", [
    choice("etat_general", "État général", ["Bon état général", "État général conservé", "État général altéré"], { key: true }),
    choice("conscience", "Conscience", ["Normale, bien orienté(e)", "Obnubilation", "Confusion", "Agitation", "Coma"]),
    chips("teguments", "Téguments et muqueuses", ["Normocolorés", "Pâleur cutanéo-muqueuse", "Ictère", "Subictère conjonctival", "Cyanose", "Pli cutané de déshydratation", "Œdèmes des membres inférieurs", "Purpura", "Hippocratisme digital"]),
    text("teguments_precisions", "Précisions", { placeholder: "Œdèmes blancs, mous, prenant le godet, jusqu'à mi-jambe" }),
    chips("ganglions", "Aires ganglionnaires", ["Libres", "Adénopathies cervicales", "Adénopathies sus-claviculaires", "Adénopathies axillaires", "Adénopathies inguinales"]),
    text("ganglions_precisions", "Précisions", { placeholder: "Siège, taille, consistance, mobilité, sensibilité" }),
    ...extra,
  ]);
}

const TA = text("ta", "TA", { unit: "mmHg", placeholder: "120/80", key: true });
const FC = num("fc", "FC", "bpm", { key: true });
const FR = num("fr", "FR", "cpm");
const TEMP = num("temperature", "Température", "°C", { key: true });
const SPO2 = num("spo2", "SpO₂", "%");
const GLYCEMIE = num("glycemie", "Glycémie capillaire", "g/L");
const POIDS = num("poids", "Poids", "kg");
const TAILLE = num("taille", "Taille", "cm");
const EVA = num("eva", "Douleur (EVA)", "/10");

function constantes(extra: ObsField[] = [], base: ObsField[] = [TA, FC, FR, TEMP, SPO2, GLYCEMIE, POIDS, TAILLE, EVA]): ObsSection {
  return section("constantes", "Constantes", "examen", [...base, ...extra], { grid: true });
}

// ── Examen par appareils ─────────────────────────────────────────────────

type SystemId = "cardio" | "pulmo" | "abdo" | "uro" | "neuro" | "osteo" | "cutane" | "cou" | "seins" | "endocrino";

interface SystemSpec {
  title: string;
  subtitle?: string;
  /** One-paragraph normal examination, for the compact form. */
  normal: string;
  /** Field by field, for the terrain's main system(s). */
  detailed: ObsField[];
  only?: "F" | "M";
}

const SYSTEMS: Record<SystemId, SystemSpec> = {
  cardio: {
    title: "Examen cardio-vasculaire",
    subtitle: "Inspection · Palpation · Auscultation · Pouls",
    normal: "Bruits du cœur bien perçus, réguliers, sans souffle ni bruit surajouté ; pouls périphériques présents et symétriques ; pas de turgescence jugulaire ni d'œdème des membres inférieurs.",
    detailed: [
      area("cv_inspection", "Inspection", { normal: "Pas de déformation thoracique ni de cicatrice ; choc de pointe non visible ; pas de turgescence jugulaire." }),
      area("cv_palpation", "Palpation", { normal: "Choc de pointe perçu au 5e espace intercostal gauche, sur la ligne médio-claviculaire, sans frémissement ; signe de Harzer négatif ; pas de reflux hépato-jugulaire." }),
      chips("cv_signes", "À l'auscultation", ["Souffle systolique", "Souffle diastolique", "Galop", "Frottement péricardique", "Rythme irrégulier", "Éclat de B2"]),
      area("cv_auscultation", "Auscultation", {
        key: true,
        placeholder: "Foyer, temps, intensité (/6), timbre, irradiation du souffle…",
        normal: "B1 et B2 bien perçus, réguliers, sans souffle ni bruit surajouté (pas de galop, pas de frottement péricardique).",
      }),
      area("cv_pouls", "Pouls et axes vasculaires", { normal: "Pouls périphériques présents, bien frappés et symétriques ; pas de souffle carotidien, fémoral ni abdominal." }),
      text("cv_ta_bras", "TA aux deux bras", { placeholder: "D : 140/90 — G : 135/85 mmHg" }),
      text("cv_orthostatisme", "TA couché / debout", { placeholder: "Couché 130/80 — debout à 3 min 105/70 mmHg" }),
      area("cv_membres", "Membres inférieurs", { normal: "Pas d'œdème des membres inférieurs ; mollets souples et indolores ; pas de varices." }),
      area("cv_peripherique", "Signes périphériques", { normal: "Pas d'hippocratisme digital ; pas de faux panaris d'Osler, de placard de Janeway ni d'hémorragie en flammèche sous-unguéale ; pas de xanthélasma ni de xanthome tendineux." }),
    ],
  },
  pulmo: {
    title: "Examen pleuro-pulmonaire",
    subtitle: "Inspection · Palpation · Percussion · Auscultation",
    normal: "Ampliation thoracique symétrique, vibrations vocales bien transmises, sonorité normale, murmure vésiculaire bien perçu et symétrique sans râles surajoutés.",
    detailed: [
      area("pp_inspection", "Inspection", { normal: "Thorax de morphologie normale ; ampliation thoracique ample et symétrique ; pas de signe de lutte respiratoire ; pas de cyanose ni d'hippocratisme digital." }),
      area("pp_palpation", "Palpation", { normal: "Vibrations vocales bien transmises et symétriques." }),
      area("pp_percussion", "Percussion", { normal: "Sonorité normale des deux champs pulmonaires." }),
      chips("pp_signes", "À l'auscultation", ["Râles crépitants", "Râles sous-crépitants", "Râles sibilants", "Ronchi", "Souffle tubaire", "Souffle pleurétique", "Frottement pleural", "Abolition du murmure vésiculaire"]),
      area("pp_auscultation", "Auscultation", { key: true, placeholder: "Siège et caractère des râles, souffle…", normal: "Murmure vésiculaire bien perçu et symétrique, sans râles surajoutés." }),
    ],
  },
  abdo: {
    title: "Examen abdominal",
    subtitle: "Inspection · Palpation · Percussion · Auscultation · TR",
    normal: "Abdomen souple, dépressible et indolore, sans masse ni organomégalie ; pas de matité déclive ; orifices herniaires libres ; bruits hydro-aériques présents.",
    detailed: [
      area("ab_inspection", "Inspection", { normal: "Abdomen plat, respirant normalement, sans voussure, sans circulation veineuse collatérale ni cicatrice." }),
      chips("ab_signes", "Anomalies", ["Sensibilité", "Défense", "Contracture", "Masse", "Hépatomégalie", "Splénomégalie", "Signe de Murphy", "Point de McBurney douloureux", "Ascite", "Circulation veineuse collatérale"]),
      area("ab_palpation", "Palpation", {
        key: true,
        placeholder: "Siège de la douleur, défense, masse, flèche hépatique, rate…",
        normal: "Abdomen souple, dépressible et indolore ; pas de défense ni de contracture ; pas de masse palpable ; foie et rate non palpables ; signe de Murphy négatif.",
      }),
      area("ab_manoeuvres", "Manœuvres et signes spécifiques", { normal: "Point de McBurney indolore ; signes de Blumberg et de Rovsing négatifs ; psoïtis négatif ; pas de signe du flot." }),
      area("ab_percussion", "Percussion", { normal: "Pas de matité déclive des flancs ; matité hépatique de hauteur normale." }),
      area("ab_auscultation", "Auscultation", { normal: "Bruits hydro-aériques présents." }),
      text("ab_herniaires", "Orifices herniaires", { normal: "Orifices herniaires libres." }),
      area("ab_tr", "Toucher rectal", { normal: "Ampoule rectale vide, pas de masse palpable, doigtier revenant propre ; cul-de-sac de Douglas indolore." }),
    ],
  },
  uro: {
    title: "Examen uro-néphrologique",
    normal: "Fosses lombaires libres, pas de contact lombaire, ébranlement lombaire indolore ; pas de globe vésical ; organes génitaux externes d'aspect normal.",
    detailed: [
      area("ur_lombaires", "Fosses lombaires", { normal: "Fosses lombaires libres ; pas de contact lombaire ; ébranlement lombaire indolore." }),
      text("ur_points", "Points urétéraux", { normal: "Points urétéraux supérieurs et moyens indolores." }),
      text("ur_vessie", "Globe vésical", { normal: "Pas de globe vésical." }),
      area("ur_oge", "Organes génitaux externes", { normal: "Organes génitaux externes d'aspect normal." }),
      text("ur_bu", "Bandelette urinaire", { placeholder: "Protéines ++, sang −, leucocytes −, nitrites −" }),
      text("ur_diurese", "Diurèse / aspect des urines", { placeholder: "1 200 mL/24 h, urines claires" }),
    ],
  },
  neuro: {
    title: "Examen neurologique",
    normal: "Conscience normale, orientation conservée ; pas de déficit sensitivo-moteur ; réflexes ostéo-tendineux présents et symétriques, réflexe cutané plantaire en flexion ; paires crâniennes sans anomalie ; pas de syndrome méningé.",
    detailed: [
      area("ne_conscience", "Conscience", { normal: "Conscience normale (Glasgow 15/15), orientation temporo-spatiale conservée." }),
      area("ne_fonctions", "Fonctions supérieures", { normal: "Langage, mémoire et praxies sans anomalie." }),
      area("ne_nc", "Paires crâniennes", { normal: "Paires crâniennes sans anomalie : pupilles égales et réactives, oculomotricité normale, pas de paralysie faciale." }),
      area("ne_motricite", "Motricité", { key: true, placeholder: "Testing (cotation /5), Barré, Mingazzini, côté atteint…", normal: "Force musculaire cotée à 5/5 aux quatre membres ; manœuvres de Barré et de Mingazzini tenues." }),
      text("ne_tonus", "Tonus", { normal: "Tonus normal, sans spasticité ni rigidité." }),
      area("ne_reflexes", "Réflexes", { key: true, normal: "Réflexes ostéo-tendineux présents et symétriques ; réflexe cutané plantaire en flexion des deux côtés." }),
      area("ne_sensibilite", "Sensibilité", { normal: "Sensibilités superficielle et profonde conservées et symétriques." }),
      area("ne_coordination", "Coordination et équilibre", { normal: "Épreuves doigt-nez et talon-genou normales ; pas d'adiadococinésie ; signe de Romberg négatif." }),
      area("ne_mouvements", "Mouvements anormaux", { normal: "Pas de tremblement, de mouvement anormal ni de fasciculation ; pas d'astérixis." }),
      text("ne_marche", "Marche", { normal: "Marche normale." }),
      text("ne_meninge", "Syndrome méningé", { normal: "Pas de raideur de nuque ; signes de Kernig et de Brudzinski négatifs." }),
      text("ne_sphincters", "Sphincters", { normal: "Pas de trouble sphinctérien." }),
    ],
  },
  osteo: {
    title: "Examen ostéo-articulaire",
    normal: "Pas de déformation ni de tuméfaction articulaire ; articulations libres et indolores ; rachis indolore et mobile.",
    detailed: [
      area("oa_inspection", "Inspection", { normal: "Pas de déformation, de tuméfaction ni de rougeur articulaire ; pas d'amyotrophie." }),
      area("oa_palpation", "Palpation", { key: true, normal: "Articulations indolores, sans chaleur locale ni épanchement." }),
      area("oa_mobilite", "Mobilité", { normal: "Mobilités active et passive complètes et indolores." }),
      area("oa_manoeuvres", "Manœuvres spécifiques", { normal: "Signe de Lasègue négatif ; pas de choc rotulien ; pas de laxité ligamentaire ; squeeze test négatif." }),
      area("oa_rachis", "Rachis", { normal: "Rachis indolore à la palpation et à la percussion des épineuses ; mobilité conservée." }),
    ],
  },
  cutane: {
    title: "Examen cutanéo-muqueux et des phanères",
    normal: "Peau, muqueuses et phanères sans lésion.",
    detailed: [
      chips("cu_signes", "Lésion élémentaire", ["Macule", "Papule", "Vésicule", "Bulle", "Pustule", "Nodule", "Plaque", "Squames", "Croûtes", "Érosion", "Ulcération", "Atrophie", "Cicatrice"]),
      area("cu_lesions", "Description des lésions", { key: true, placeholder: "Nombre, taille, couleur, limites, topographie, disposition, évolution…" }),
      area("cu_muqueuses", "Muqueuses", { normal: "Muqueuses buccale, génitale et oculaire sans lésion." }),
      area("cu_phaneres", "Phanères", { normal: "Cheveux et ongles sans anomalie." }),
    ],
  },
  cou: {
    title: "Examen ORL et du cou",
    normal: "Cavité buccale et oropharynx sans anomalie ; thyroïde non palpable ; pas d'adénopathie cervicale.",
    detailed: [],
  },
  seins: {
    title: "Examen des seins",
    normal: "Seins symétriques, sans rétraction cutanée ni écoulement mamelonnaire ; pas de nodule palpable ; aires axillaires libres.",
    detailed: [],
    only: "F",
  },
  endocrino: {
    title: "Examen endocrinien",
    normal: "Pas de goitre ; pas de signe de dysthyroïdie.",
    detailed: [
      area("en_thyroide", "Thyroïde", { key: true, normal: "Pas de goitre visible ni palpable, pas de nodule, pas de souffle thyroïdien." }),
      text("en_signes", "Signes de dysthyroïdie", { placeholder: "Tremblement fin des extrémités, peau chaude et moite…" }),
      area("en_pieds", "Examen des pieds", { normal: "Pieds sans plaie ni trouble trophique ; pouls pédieux et tibiaux postérieurs perçus ; sensibilité au monofilament conservée." }),
      text("en_morpho", "Morphotype", { placeholder: "Obésité androïde, tour de taille 104 cm, acanthosis nigricans…" }),
    ],
  },
};

/** A system examined in full (one field per step) — the terrain's own. */
function detailed(id: SystemId, extra: ObsField[] = []): ObsSection {
  const spec = SYSTEMS[id];
  const fields = [...spec.detailed, ...extra];
  return section(`sys_${id}`, spec.title, "examen", spec.only ? fields.map((field) => ({ ...field, only: field.only ?? spec.only })) : fields, { subtitle: spec.subtitle });
}

/** The other systems: one field each, with their normal examination. */
function compact(...ids: SystemId[]): ObsSection {
  return section(
    "sys_autres",
    "Examen des autres appareils",
    "examen",
    ids.map((id) => area(`${id}_global`, SYSTEMS[id].title, { normal: SYSTEMS[id].normal, only: SYSTEMS[id].only }))
  );
}

// ── Paraclinique & synthèse ──────────────────────────────────────────────

function paraclinique(extra: ObsField[] = []): ObsSection {
  return section("paraclinique", "Examens complémentaires disponibles", "paraclinique", [
    ...extra,
    area("para_biologie", "Biologie", { placeholder: "FNS : Hb 9,8 g/dL, GB 12 000/mm³ ; CRP 48 mg/L ; urée 0,35 g/L ; créatinine 9 mg/L…" }),
    area("para_imagerie", "Imagerie", { placeholder: "Radiographie thoracique de face : opacité basale droite…" }),
    area("para_autres", "Autres examens", { placeholder: "Fibroscopie, ponction, examen anatomopathologique…" }),
  ]);
}

function synthese(extra: ObsField[] = []): ObsSection {
  return section("synthese", "Votre synthèse (facultatif)", "synthese", [
    ...extra,
    area("syn_hypotheses", "Vos hypothèses diagnostiques", { placeholder: "Ce que vous évoquez — l'IA les reprend et les discute" }),
    area("syn_conduite", "Conduite déjà tenue / traitement en cours", { placeholder: "Aspirine 250 mg IVD, oxygénothérapie 3 L/min…" }),
  ]);
}

// ── Terrain-specific blocks ──────────────────────────────────────────────

const ECG = area("para_ecg", "ECG", { placeholder: "Rythme sinusal, FC 98/min, sus-décalage du segment ST de V1 à V4…" });

const PEDIATRIC_HISTORY: ObsField[] = [
  area("perinatal", "Période périnatale", { placeholder: "Grossesse suivie, accouchement à terme par voie basse, cri immédiat, poids de naissance 3 200 g…" }),
  text("alimentation", "Alimentation", { placeholder: "Allaitement maternel exclusif jusqu'à 6 mois, diversification à 6 mois" }),
  text("developpement", "Développement psychomoteur", { placeholder: "Tenue de tête à 3 mois, assis à 7 mois, marche à 13 mois" }),
  choice("vaccination", "Vaccination (PEV)", ["À jour", "Incomplète", "Non vacciné(e)"], { key: true }),
  text("vaccination_precisions", "Précisions vaccinales", { placeholder: "Dernier vaccin reçu à 11 mois" }),
];

const PEDIATRIC_CONSTANTS: ObsField[] = [
  num("poids", "Poids", "kg", { key: true }),
  num("taille", "Taille", "cm"),
  num("pc", "Périmètre crânien", "cm"),
  text("courbes", "Situation sur les courbes", { placeholder: "Poids à −1 DS, taille à la moyenne" }),
  TEMP,
  FC,
  FR,
  SPO2,
  text("trc", "Temps de recoloration cutanée", { placeholder: "< 3 s" }),
];

const HYDRATATION = area("hydratation", "État d'hydratation", {
  normal: "Bon état d'hydratation : pas de pli cutané, yeux non cernés, fontanelle normotendue, muqueuses humides.",
});

function buildSections(terrain: Terrain): { sections: ObsSection[]; fixedSex?: "F"; focus: string; docTitle?: string } {
  const C = cadre(terrain);
  switch (terrain.id) {
    case "cardiologie":
      return {
        focus: "Sémiologie cardio-vasculaire : facteurs de risque cardio-vasculaire, caractères de la douleur thoracique et de la dyspnée (NYHA), auscultation par foyers (siège, temps, intensité et irradiation d'un souffle), signes d'insuffisance cardiaque, pouls et ECG.",
        sections: [
          C,
          identiteAdulte(),
          motif("Douleur thoracique constrictive évoluant depuis 3 heures"),
          antecedentsPersonnels({
            extra: [chips("fdr", "Facteurs de risque cardio-vasculaire", ["Tabagisme", "HTA", "Diabète", "Dyslipidémie", "Obésité", "Sédentarité", "Hérédité coronarienne", "Ménopause", "RAA dans l'enfance"], { key: true })],
          }),
          antecedentsFamiliaux(),
          histoire({
            signes: ["Douleur thoracique", "Dyspnée d'effort", "Orthopnée", "Dyspnée paroxystique nocturne", "Palpitations", "Syncope", "Lipothymie", "Œdèmes des membres inférieurs", "Toux", "Hémoptysie", "Dyspnée de repos", "Toux nocturne", "Sueurs profuses", "Nausées / vomissements", "Douleur dorsale", "Claudication intermittente", "Asthénie d'effort", "Prise de poids rapide", "Hépatalgie d'effort"],
            extra: [
              text("dt_siege", "Douleur : siège et irradiation", { placeholder: "Rétrosternale, irradiant au bras gauche et à la mâchoire" }),
              choice("dt_type", "Douleur : type", ["Constrictive", "Brûlure", "Pesanteur", "Piqûre", "Déchirure"]),
              text("dt_duree", "Douleur : durée, déclenchement, trinitrine", { placeholder: "Plus de 30 min, au repos, non calmée par la trinitrine" }),
              choice("nyha", "Dyspnée (NYHA)", ["Stade I", "Stade II", "Stade III", "Stade IV"]),
            ],
          }),
          examenGeneral(),
          constantes(),
          detailed("cardio"),
          detailed("pulmo"),
          compact("abdo", "neuro", "uro", "osteo", "cou"),
          paraclinique([{ ...ECG, key: true }]),
          synthese(),
        ],
      };
    case "pneumologie":
      return {
        focus: "Sémiologie respiratoire : tabagisme (paquets-années), exposition professionnelle, contage tuberculeux et vaccination BCG, caractères de la toux, de l'expectoration, de l'hémoptysie et de la dyspnée (mMRC), examen pleuro-pulmonaire complet (inspection, palpation, percussion, auscultation) et radiographie thoracique.",
        sections: [
          C,
          identiteAdulte(),
          motif("Toux productive avec fièvre traînante depuis 3 semaines"),
          antecedentsPersonnels({
            extra: [
              choice("bcg", "Vaccination BCG", ["Cicatrice BCG présente", "Pas de cicatrice BCG"]),
              text("contage", "Contage tuberculeux", { placeholder: "Frère traité pour tuberculose pulmonaire il y a 6 mois", key: true }),
              text("exposition", "Exposition professionnelle / environnementale", { placeholder: "Boulanger depuis 15 ans, chauffage au charbon…" }),
            ],
          }),
          antecedentsFamiliaux(),
          histoire({
            signes: ["Toux sèche", "Toux productive", "Expectoration purulente", "Hémoptysie", "Dyspnée", "Douleur thoracique", "Sifflements", "Dysphonie", "Dyspnée d'effort", "Dyspnée de repos", "Orthopnée", "Bronchorrhée", "Vomique", "Toux chronique (> 3 semaines)", "Ronflements / apnées du sommeil", "Somnolence diurne", "Dysphagie", "Œdèmes des membres inférieurs"],
            extra: [
              text("expectoration", "Expectoration : aspect, abondance", { placeholder: "Muco-purulente, un demi-crachoir par jour" }),
              text("hemoptysie", "Hémoptysie : abondance", { placeholder: "Crachats striés de sang" }),
              choice("mmrc", "Dyspnée (mMRC)", ["0", "1", "2", "3", "4"]),
            ],
          }),
          examenGeneral(),
          constantes(),
          detailed("pulmo", [
            area("pp_gravite", "Signes de gravité respiratoire", {
              normal: "Parole aisée, pas de sueurs ni de trouble de la conscience ; pas d'astérixis ; pas de signe d'insuffisance cardiaque droite (turgescence jugulaire, hépatalgie, œdèmes).",
            }),
          ]),
          compact("cardio", "abdo", "neuro", "osteo", "cou"),
          paraclinique([area("para_radio", "Radiographie thoracique", { key: true, placeholder: "Opacités excavées du lobe supérieur droit…" }), text("para_bk", "Bacilloscopie / GeneXpert", { placeholder: "BK crachats ×3 : positif (++)" })]),
          synthese(),
        ],
      };
    case "gastro":
      return {
        focus: "Sémiologie digestive et hépatique : transit, douleurs abdominales, hémorragies digestives (hématémèse, méléna, rectorragie), ictère, examen abdominal complet avec toucher rectal, signes d'insuffisance hépatocellulaire et d'hypertension portale.",
        sections: [
          C,
          identiteAdulte(),
          motif("Hématémèse de moyenne abondance ce matin"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          histoire({
            signes: ["Douleur abdominale", "Nausées", "Vomissements", "Hématémèse", "Méléna", "Rectorragie", "Diarrhée", "Constipation", "Ictère", "Prurit", "Dysphagie", "Pyrosis", "Ballonnement", "Épigastralgies", "Régurgitations", "Odynophagie", "Satiété précoce", "Alternance diarrhée-constipation", "Ténesme / épreintes", "Urines foncées", "Selles décolorées", "Augmentation du volume abdominal"],
            extra: [
              text("douleur_abdo", "Douleur : siège, type, irradiation", { placeholder: "Épigastrique, à type de crampe, sans irradiation, rythmée par les repas" }),
              text("transit", "Transit", { placeholder: "Selles normales, pas de trouble du transit" }),
            ],
          }),
          examenGeneral(),
          constantes(),
          detailed("abdo", [
            area("ab_ihc_htp", "Signes d'insuffisance hépatocellulaire et d'HTP", {
              normal: "Pas d'angiomes stellaires, pas d'érythrose palmaire, pas de flapping ; pas de circulation veineuse collatérale ni d'ascite.",
            }),
          ]),
          compact("cardio", "pulmo", "neuro", "uro", "cou"),
          paraclinique(),
          synthese(),
        ],
      };
    case "neurologie":
      return {
        focus: "Sémiologie neurologique : latéralité, mode d'installation et évolution, examen neurologique complet (conscience, fonctions supérieures, paires crâniennes, motricité cotée, tonus, réflexes, sensibilité, coordination, marche, syndrome méningé) et regroupement en syndromes topographiques.",
        sections: [
          C,
          identiteAdulte([choice("lateralite", "Latéralité", ["Droitier(ère)", "Gaucher(ère)"])]),
          motif("Hémiplégie droite d'installation brutale ce matin"),
          antecedentsPersonnels({ extra: [chips("fdr", "Facteurs de risque vasculaire", ["Tabagisme", "HTA", "Diabète", "Dyslipidémie", "Fibrillation atriale", "Cardiopathie emboligène"])] }),
          antecedentsFamiliaux(),
          histoire({
            signes: ["Céphalées", "Vomissements", "Déficit moteur", "Troubles sensitifs", "Troubles du langage", "Troubles visuels", "Vertiges", "Crises convulsives", "Troubles de la marche", "Troubles sphinctériens", "Troubles de la conscience", "Paresthésies", "Diplopie", "Troubles de la déglutition", "Troubles de la mémoire", "Mouvements anormaux", "Tremblements", "Asymétrie faciale", "Perte de connaissance brève", "Douleurs radiculaires", "Photophobie"],
            extra: [choice("installation", "Mode d'installation", ["Brutal", "Rapide (heures)", "Progressif", "Par poussées"], { key: true })],
          }),
          examenGeneral(),
          constantes(),
          detailed("neuro"),
          compact("cardio", "pulmo", "abdo", "osteo", "cou"),
          paraclinique(),
          synthese(),
        ],
      };
    case "nephrologie":
      return {
        focus: "Sémiologie néphrologique : diurèse, œdèmes (siège, caractères), HTA, bandelette urinaire, état d'hydratation, abord de dialyse s'il existe, et bilan rénal (urée, créatinine, ionogramme, protéinurie).",
        sections: [
          C,
          identiteAdulte(),
          motif("Œdèmes généralisés depuis 2 semaines"),
          antecedentsPersonnels({ extra: [text("dialyse", "Dialyse", { placeholder: "Hémodialyse depuis 2019, 3 séances/semaine, FAV radiale gauche" })] }),
          antecedentsFamiliaux(["Polykystose rénale", "Néphropathie"]),
          histoire({
            signes: ["Œdèmes", "Oligurie", "Polyurie", "Urines mousseuses", "Hématurie", "Douleurs lombaires", "Prise de poids", "Dyspnée", "Nausées", "Prurit", "Anurie", "Nycturie", "Brûlures mictionnelles", "Urines troubles", "Colique néphrétique", "Bouffissure des paupières", "Céphalées", "Vomissements", "Crampes", "Arthralgies", "Éruption cutanée"],
            extra: [text("oedemes", "Œdèmes : siège, ancienneté, caractères", { placeholder: "Blancs, mous, indolores, prenant le godet, des chevilles aux genoux" })],
          }),
          examenGeneral(),
          constantes([num("diurese", "Diurèse", "mL/24 h", { key: true })]),
          detailed("uro", [
            area("ur_abord", "Abord de dialyse (FAV / cathéter)", {
              normal: "Fistule artério-veineuse fonctionnelle : thrill palpable, souffle continu à l'auscultation, sans signe inflammatoire.",
            }),
          ]),
          compact("cardio", "pulmo", "abdo", "neuro", "osteo"),
          paraclinique(),
          synthese(),
        ],
      };
    case "endocrinologie":
      return {
        focus: "Sémiologie endocrinienne : type et ancienneté du diabète, traitement et équilibre (HbA1c, hypoglycémies), complications dégénératives, examen des pieds, morphotype (IMC, tour de taille), thyroïde.",
        sections: [
          C,
          identiteAdulte(),
          motif("Déséquilibre glycémique avec glycémies à 3 g/L"),
          antecedentsPersonnels({
            extra: [
              text("diabete", "Diabète : type, ancienneté, traitement, HbA1c", { placeholder: "Diabète de type 2 depuis 12 ans, insuline mixte 2 injections/j, HbA1c 10,2 %", key: true }),
              text("hypoglycemies", "Hypoglycémies", { placeholder: "2 hypoglycémies ressenties par semaine" }),
              chips("complications", "Complications connues", ["Rétinopathie", "Néphropathie", "Neuropathie", "Pied diabétique", "Coronaropathie", "AOMI", "AVC"]),
            ],
          }),
          antecedentsFamiliaux(["Dysthyroïdie"]),
          histoire({ signes: ["Polyurie", "Polydipsie", "Polyphagie", "Amaigrissement", "Asthénie", "Troubles visuels", "Paresthésies", "Plaie du pied", "Palpitations", "Tremblements", "Thermophobie", "Frilosité", "Malaises hypoglycémiques", "Sueurs", "Prise de poids", "Tuméfaction cervicale", "Diarrhée", "Constipation", "Troubles des règles", "Troubles de l'érection", "Infections à répétition", "Crampes"] }),
          examenGeneral(),
          constantes([num("tour_taille", "Tour de taille", "cm")]),
          detailed("endocrino"),
          compact("cardio", "pulmo", "abdo", "neuro", "uro", "cutane"),
          paraclinique(),
          synthese(),
        ],
      };
    case "hematologie":
      return {
        focus: "Sémiologie hématologique : regrouper les signes en syndromes anémique, hémorragique, infectieux et tumoral ; décrire les adénopathies (siège, taille, consistance, mobilité, sensibilité), la rate et le foie ; transfusions antérieures et consanguinité.",
        sections: [
          C,
          identiteAdulte(),
          motif("Pâleur et asthénie intense avec ecchymoses spontanées"),
          antecedentsPersonnels({ extra: [text("transfusions", "Transfusions antérieures", { placeholder: "Transfusé 2 fois en 2024 (culots globulaires)" })] }),
          antecedentsFamiliaux(["Hémoglobinopathie", "Hémophilie"]),
          histoire({ signes: ["Asthénie", "Dyspnée d'effort", "Palpitations", "Vertiges", "Épistaxis", "Gingivorragies", "Ecchymoses spontanées", "Ménorragies", "Fièvre", "Douleurs osseuses", "Prurit", "Céphalées", "Pâleur", "Hématomes", "Hématurie", "Méléna", "Infections à répétition", "Adénopathies", "Pesanteur de l'hypochondre gauche", "Prurit à l'eau", "Urines foncées", "Ictère"] }),
          examenGeneral(),
          constantes(),
          section("sys_hemato", "Organes hématopoïétiques et syndrome hémorragique", "examen", [
            area("hm_ganglions", "Aires ganglionnaires", { key: true, placeholder: "Siège, taille, consistance, mobilité, sensibilité", normal: "Aires ganglionnaires libres." }),
            area("hm_rate", "Rate", { key: true, placeholder: "Splénomégalie type … de Hackett", normal: "Rate non palpable." }),
            text("hm_foie", "Foie", { normal: "Foie non palpable." }),
            area("hm_hemorragique", "Signes hémorragiques", { normal: "Pas de purpura, pas d'ecchymose, pas de saignement muqueux." }),
            text("hm_os", "Douleurs osseuses provoquées", { normal: "Pas de douleur à la pression du sternum ni à la percussion des os longs." }),
          ]),
          compact("cardio", "pulmo", "abdo", "neuro", "osteo", "cou"),
          paraclinique([area("para_fns", "Hémogramme / frottis", { key: true, placeholder: "Hb 6,2 g/dL, VGM 88 fL, plaquettes 18 000/mm³, blastes 40 % au frottis" })]),
          synthese(),
        ],
      };
    case "rhumatologie":
      return {
        focus: "Sémiologie rhumatologique : horaire mécanique ou inflammatoire de la douleur, dérouillage matinal, topographie et symétrie de l'atteinte, manifestations extra-articulaires, examen articulaire et rachidien complet (indices de Schober, distance doigts-sol, sacro-iliaques).",
        sections: [
          C,
          identiteAdulte(),
          motif("Polyarthralgies inflammatoires des mains depuis 3 mois"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(["Spondyloarthrite", "Psoriasis"]),
          histoire({
            signes: ["Arthralgies", "Gonflement articulaire", "Raideur", "Rachialgies", "Talalgies", "Fessalgies", "Douleurs nocturnes", "Douleur thoracique antérieure", "Œil rouge douloureux", "Aphtose buccale", "Lésions de psoriasis", "Diarrhée chronique", "Phénomène de Raynaud", "Syndrome sec", "Myalgies", "Faiblesse musculaire", "Paresthésies des mains"],
            extra: [
              choice("horaire", "Horaire de la douleur", ["Mécanique", "Inflammatoire", "Mixte"], { key: true }),
              text("derouillage", "Dérouillage matinal", { placeholder: "1 heure" }),
              text("topographie", "Articulations atteintes", { placeholder: "MCP et IPP des deux mains, symétrique" }),
              chips("extra_articulaire", "Signes extra-articulaires", ["Psoriasis", "Uvéite", "Aphtose buccale", "Aphtose génitale", "Diarrhée chronique", "Syndrome sec", "Phénomène de Raynaud", "Photosensibilité"]),
            ],
          }),
          examenGeneral(),
          constantes(),
          detailed("osteo", [
            text("oa_mesures", "Schober / distance doigts-sol", { placeholder: "Schober 10/13 ; DDS 25 cm" }),
            text("oa_sacro", "Sacro-iliaques", { normal: "Manœuvres sacro-iliaques indolores." }),
            text("oa_compte", "Articulations douloureuses / gonflées", { placeholder: "8 douloureuses, 5 gonflées" }),
          ]),
          compact("cardio", "pulmo", "abdo", "neuro", "cutane"),
          paraclinique(),
          synthese(),
        ],
      };
    case "medecine-interne":
      return {
        focus: "Démarche de médecine interne : signes généraux, atteintes systémiques (cutanées, articulaires, muqueuses — aphtose, vasculaires, oculaires), examen de tous les appareils, regroupement syndromique soigneux.",
        sections: [
          C,
          identiteAdulte(),
          motif("Fièvre prolongée avec altération de l'état général"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(["Maladie auto-immune"]),
          histoire({ signes: ["Fièvre prolongée", "Arthralgies", "Myalgies", "Éruption cutanée", "Aphtose buccale", "Aphtose génitale", "Phénomène de Raynaud", "Syndrome sec", "Photosensibilité", "Baisse de la vision", "Douleurs thoraciques", "Toux", "Œil rouge douloureux", "Thrombose veineuse", "Céphalées", "Claudication de la mâchoire", "Faiblesse musculaire", "Paresthésies", "Dyspnée", "Hémoptysie", "Douleurs abdominales", "Alopécie", "Fausses couches à répétition"] }),
          examenGeneral(),
          constantes(),
          detailed("cardio"),
          detailed("pulmo"),
          detailed("abdo"),
          detailed("cutane"),
          compact("neuro", "osteo", "uro", "cou", "seins"),
          paraclinique(),
          synthese(),
        ],
      };
    case "infectiologie":
      return {
        focus: "Démarche infectiologique : caractères de la fièvre, contage et expositions à risque (lait cru, animaux, chiens, voyage, soins), porte d'entrée, foyer infectieux, signes de gravité (sepsis, choc, purpura), syndrome méningé, éruption, adénopathies et hépato-splénomégalie.",
        sections: [
          C,
          identiteAdulte(),
          motif("Fièvre à 39,5 °C avec frissons depuis 10 jours"),
          antecedentsPersonnels({ extra: [text("vaccinations", "Vaccinations", { placeholder: "Calendrier vaccinal à jour, pas de rappel récent" })] }),
          antecedentsFamiliaux(),
          histoire({
            signes: ["Céphalées", "Vomissements", "Toux", "Diarrhée", "Brûlures mictionnelles", "Éruption cutanée", "Arthralgies", "Myalgies", "Douleurs abdominales", "Raideur de nuque", "Photophobie", "Confusion", "Dyspnée", "Expectoration purulente", "Odynophagie", "Douleurs lombaires", "Douleurs rachidiennes", "Douleur testiculaire", "Ictère", "Adénopathies", "Plaie / porte d'entrée cutanée"],
            extra: [
              text("fievre", "Fièvre : début, type, frissons, sueurs", { key: true, placeholder: "Ondulante, vespérale, avec sueurs nocturnes" }),
              chips("expositions", "Expositions à risque", ["Lait cru / fromage frais", "Contact avec des animaux", "Contact avec des chiens", "Voyage récent", "Piqûre / morsure", "Soins dentaires récents", "Rapports à risque", "Cas similaires dans l'entourage"]),
              text("porte_entree", "Porte d'entrée suspectée", { placeholder: "Plaie du pied gauche" }),
            ],
          }),
          examenGeneral([
            area("gravite", "Signes de gravité", { normal: "Pas de signe de choc (pas de marbrures, temps de recoloration cutanée < 3 s), pas de détresse respiratoire, pas de purpura extensif, conscience normale." }),
          ]),
          constantes(),
          section("sys_infectio", "Foyer infectieux et porte d'entrée", "examen", [
            area("inf_foyer", "Recherche du foyer infectieux", { placeholder: "Gorge, dents, poumons, cœur (souffle ?), abdomen, fosses lombaires, peau, articulations, méninges, cathéters…" }),
            area("inf_porte", "Porte d'entrée à l'examen", { normal: "Pas de plaie, d'intertrigo ni de foyer dentaire visible ; pas de cathéter ni de sonde." }),
            text("inf_hsm", "Hépato-splénomégalie", { normal: "Foie et rate non palpables." }),
            text("inf_eruption", "Éruption / purpura", { normal: "Pas d'éruption ni de purpura." }),
          ], { optional: true }),
          compact("cardio", "pulmo", "abdo", "neuro", "uro", "osteo", "cutane", "cou"),
          paraclinique(),
          synthese(),
        ],
      };
    case "oncologie":
      return {
        focus: "Observation oncologique : localisation et histologie du cancer, stade TNM, traitements reçus (chirurgie, chimiothérapie avec protocole et cures, radiothérapie) et leurs toxicités, indice de performance OMS, douleur et état nutritionnel, examen du site tumoral et recherche de signes d'extension.",
        sections: [
          C,
          identiteAdulte(),
          motif("Admis pour sa 4e cure de chimiothérapie"),
          section("onco_histoire", "Histoire oncologique", "anamnese", [
            area("cancer", "Cancer : localisation, histologie, date du diagnostic, stade TNM", { key: true, placeholder: "Adénocarcinome du côlon sigmoïde, diagnostiqué en mars 2026, pT3N1M0" }),
            area("traitements_onco", "Traitements reçus", { placeholder: "Colectomie gauche en avril 2026 ; FOLFOX, 3 cures reçues…" }),
            text("toxicites", "Toxicités", { placeholder: "Neuropathie périphérique grade 1, nausées" }),
          ]),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          histoire({ signes: ["Douleur", "Asthénie", "Anorexie", "Amaigrissement", "Nausées", "Vomissements", "Diarrhée", "Mucite", "Fièvre", "Dyspnée", "Constipation", "Toux", "Douleurs osseuses", "Paresthésies des extrémités", "Œdèmes", "Céphalées", "Troubles sphinctériens", "Saignement", "Dysphagie", "Troubles du sommeil", "Anxiété"] }),
          examenGeneral([
            choice("ps_oms", "Indice de performance OMS", ["0", "1", "2", "3", "4"], { key: true }),
            num("poids_habituel", "Poids habituel", "kg"),
            text("douleur", "Douleur et antalgiques", { placeholder: "EVA 5/10 sous palier 2" }),
          ]),
          constantes(),
          section("sys_onco", "Site tumoral et signes d'extension", "examen", [
            area("site_tumoral", "Examen du site tumoral", { key: true }),
            area("extension", "Recherche de signes d'extension", { normal: "Pas d'adénopathie périphérique, pas d'hépatomégalie, pas d'ascite, pas de douleur osseuse provoquée, examen neurologique normal." }),
          ]),
          compact("cardio", "pulmo", "abdo", "neuro", "seins"),
          paraclinique(),
          synthese(),
        ],
      };
    case "medecine-generale":
      return {
        docTitle: "Observation de consultation",
        focus: "Observation de consultation de médecine générale : motif de consultation, terrain, histoire, examen général et orienté par la plainte, puis conduite à tenir pratique (traitement, surveillance, orientation).",
        sections: [
          C,
          identiteAdulte(),
          motif("Fièvre et maux de gorge depuis 2 jours", "Motif de consultation"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          histoire({ signes: ["Fièvre", "Toux", "Odynophagie", "Céphalées", "Douleur abdominale", "Diarrhée", "Brûlures mictionnelles", "Dyspnée", "Douleur thoracique", "Éruption cutanée", "Rhinorrhée", "Otalgie", "Vomissements", "Constipation", "Lombalgies", "Arthralgies", "Vertiges", "Palpitations", "Troubles du sommeil", "Anxiété", "Prurit"] }),
          examenGeneral(),
          constantes(),
          compact("cardio", "pulmo", "abdo", "cou", "neuro", "uro", "osteo", "cutane"),
          paraclinique(),
          synthese(),
        ],
      };
    case "chirurgie-generale":
      return {
        focus: "Observation chirurgicale : caractères de la douleur abdominale, troubles du transit et vomissements, examen abdominal complet (défense, contracture, masses, orifices herniaires, toucher rectal), retentissement général, score ASA et contexte opératoire.",
        sections: [
          C,
          identiteAdulte(),
          motif("Douleur de la fosse iliaque droite depuis 24 heures"),
          antecedentsPersonnels({ extra: [choice("asa", "Score ASA", ["ASA I", "ASA II", "ASA III", "ASA IV", "ASA V"])] }),
          antecedentsFamiliaux(),
          histoire({
            signes: ["Douleur abdominale", "Nausées", "Vomissements", "Arrêt des matières et des gaz", "Diarrhée", "Fièvre", "Ictère", "Masse abdominale", "Tuméfaction de l'aine", "Rectorragie", "Distension abdominale", "Hématémèse", "Méléna", "Dysphagie", "Constipation", "Douleur anale", "Tuméfaction ombilicale", "Tuméfaction cervicale", "Tuméfaction du sein", "Urines foncées", "Prurit"],
            extra: [text("douleur_abdo", "Douleur : siège, type, irradiation", { key: true, placeholder: "Péri-ombilicale puis fosse iliaque droite, continue, sans irradiation" })],
          }),
          examenGeneral(),
          constantes(),
          detailed("abdo"),
          compact("cardio", "pulmo", "uro", "neuro"),
          section(
            "contexte_op",
            "Contexte opératoire (si concerné)",
            "examen",
            [
              choice("moment_op", "Moment de l'examen", ["Préopératoire", "Postopératoire"]),
              text("intervention", "Intervention / jour postopératoire", { placeholder: "Appendicectomie, J2 postopératoire" }),
              area("suivi_op", "Suivi postopératoire", { placeholder: "Cicatrice propre, drain ramenant 50 mL séro-hématique, reprise du transit…" }),
            ],
            { optional: true }
          ),
          paraclinique(),
          synthese(),
        ],
      };
    case "orthopedie":
      return {
        focus: "Observation de traumatologie : circonstances et mécanisme du traumatisme, côté dominant, impotence fonctionnelle, examen de la région atteinte (attitude, déformation, plaie et son type selon Cauchoix-Duparc), examen vasculaire et nerveux en aval, articulations sus- et sous-jacentes, lésions associées.",
        sections: [
          C,
          identiteAdulte([choice("cote_dominant", "Côté dominant", ["Droitier(ère)", "Gaucher(ère)"])]),
          motif("Traumatisme fermé de la jambe gauche suite à une chute"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          section("traumatisme", "Circonstances du traumatisme", "anamnese", [
            area("circonstances", "Date, heure, mécanisme, énergie", { key: true, placeholder: "Chute d'une hauteur de 3 m hier à 18 h, réception sur le pied gauche, mécanisme indirect" }),
            choice("impotence", "Impotence fonctionnelle", ["Totale", "Partielle", "Absente"], { key: true }),
            text("premiers_soins", "Premiers soins reçus", { placeholder: "Immobilisation par attelle, antalgiques" }),
            area("hdm_recit", "Évolution depuis le traumatisme", { placeholder: "Douleur, gonflement, soins reçus…" }),
          ]),
          examenGeneral(),
          constantes(),
          section("region", "Examen de la région traumatisée", "examen", [
            area("re_inspection", "Inspection", { key: true, placeholder: "Attitude vicieuse, déformation, œdème, ecchymose, plaie (siège, taille, type Cauchoix-Duparc)" }),
            area("re_palpation", "Palpation", { placeholder: "Points douloureux exquis, crépitation, mobilité anormale" }),
            area("re_mobilite", "Mobilité", { placeholder: "Mobilité active et passive des articulations voisines" }),
            area("re_manoeuvres", "Manœuvres spécifiques de la région", { placeholder: "Lachman et tiroirs négatifs ; pas de douleur à l'étirement passif des loges…" }),
            area("vasculaire", "Examen vasculaire en aval", { key: true, normal: "Pouls distaux perçus, extrémité chaude et bien colorée, temps de recoloration cutanée < 3 s." }),
            area("nerveux", "Examen nerveux en aval", { key: true, normal: "Sensibilité et motricité distales conservées." }),
            area("lesions_associees", "Lésions associées", { normal: "Pas de lésion associée : rachis, bassin, thorax et abdomen sans anomalie." }),
          ]),
          compact("cardio", "pulmo", "abdo", "neuro"),
          paraclinique(),
          synthese(),
        ],
      };
    case "urologie":
      return {
        focus: "Sémiologie urologique : troubles mictionnels (remplissage, vidange), caractères de l'hématurie, coliques néphrétiques, examen des fosses lombaires, du globe vésical, des organes génitaux externes et toucher rectal prostatique.",
        sections: [
          C,
          identiteAdulte(),
          motif("Hématurie macroscopique totale depuis 1 semaine"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          histoire({
            signes: ["Pollakiurie", "Dysurie", "Brûlures mictionnelles", "Impériosités", "Rétention aiguë d'urines", "Incontinence", "Jet faible", "Hématurie", "Colique néphrétique", "Pyurie", "Douleur scrotale", "Nycturie", "Gouttes retardataires", "Sensation de vidange incomplète", "Miction par regorgement", "Pneumaturie", "Écoulement urétral", "Tuméfaction scrotale", "Troubles de l'érection", "Hémospermie", "Douleurs lombaires", "Anurie"],
            extra: [choice("hematurie", "Hématurie", ["Initiale", "Terminale", "Totale"])],
          }),
          examenGeneral(),
          constantes(),
          detailed("uro", [
            area("ur_bourses", "Bourses", { only: "M", normal: "Testicules en place, de taille et de consistance normales ; épididymes et cordons sans anomalie." }),
            area("ur_tr", "Toucher rectal (prostate)", { only: "M", key: true, normal: "Prostate de volume normal, élastique, indolore, à surface régulière, sillon médian conservé." }),
          ]),
          compact("cardio", "pulmo", "abdo", "neuro"),
          paraclinique(),
          synthese(),
        ],
      };
    case "neurochirurgie":
      return {
        focus: "Observation neurochirurgicale : circonstances du traumatisme, perte de connaissance initiale et intervalle libre, syndrome d'hypertension intracrânienne, score de Glasgow détaillé, pupilles, déficit, examen du rachis et niveau lésionnel, troubles sphinctériens.",
        sections: [
          C,
          identiteAdulte(),
          motif("Traumatisme crânien suite à un accident de la voie publique"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          histoire({
            signes: ["Céphalées", "Vomissements en jet", "Troubles visuels", "Crises convulsives", "Troubles de la conscience", "Déficit moteur", "Rachialgies", "Troubles sphinctériens", "Radiculalgie", "Paresthésies", "Troubles de l'équilibre", "Troubles du comportement", "Troubles du langage", "Diplopie", "Rhinorrhée claire", "Claudication neurogène", "Anesthésie en selle", "Perte de connaissance initiale"],
            extra: [area("traumatisme", "Traumatisme : circonstances, perte de connaissance, intervalle libre", { placeholder: "AVP piéton, perte de connaissance initiale de 5 min, intervalle libre de 2 h" })],
          }),
          examenGeneral(),
          constantes(),
          detailed("neuro", [
            text("gcs_detail", "Glasgow détaillé (Y / V / M)", { key: true, placeholder: "Y3 V4 M6 = 13/15" }),
            text("pupilles", "Pupilles", { key: true, normal: "Pupilles égales, rondes et réactives à la lumière." }),
            area("crane", "Scalp et base du crâne", { normal: "Pas de plaie du scalp ; pas d'otorragie ni de rhinorrhée ; pas d'ecchymose périorbitaire ni rétro-mastoïdienne." }),
            area("rachis", "Rachis et niveau lésionnel", { normal: "Rachis indolore, sans déformation ; pas de niveau sensitif." }),
          ]),
          compact("cardio", "pulmo", "abdo", "osteo"),
          paraclinique(),
          synthese(),
        ],
      };
    case "chirurgie-thoracique":
      return {
        focus: "Observation de chirurgie thoracique : tabagisme, traumatisme thoracique éventuel, examen pleuro-pulmonaire complet, drainage thoracique (bullage, aspect et volume du liquide), cicatrices, et imagerie thoracique.",
        sections: [
          C,
          identiteAdulte(),
          motif("Pneumothorax droit drainé aux urgences"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          histoire({ signes: ["Douleur thoracique", "Dyspnée", "Toux", "Hémoptysie", "Traumatisme thoracique", "Fièvre", "Expectoration purulente", "Vomique", "Dysphonie", "Dysphagie", "Douleur pariétale", "Œdème en pèlerine"] }),
          examenGeneral(),
          constantes(),
          detailed("pulmo", [area("drainage", "Drainage thoracique", { placeholder: "Drain antérieur droit depuis J2, bullage persistant, 150 mL séro-hématique / 24 h" })]),
          compact("cardio", "abdo", "neuro", "osteo"),
          paraclinique(),
          synthese(),
        ],
      };
    case "chirurgie-cardiovasculaire":
      return {
        focus: "Observation de chirurgie cardio-vasculaire : facteurs de risque, claudication intermittente (périmètre de marche, stade de Leriche et Fontaine), examen de tous les pouls, souffles vasculaires, index de pression systolique, troubles trophiques, insuffisance veineuse, et examen cardiaque.",
        sections: [
          C,
          identiteAdulte(),
          motif("Claudication intermittente du mollet droit à 200 m"),
          antecedentsPersonnels({ extra: [chips("fdr", "Facteurs de risque cardio-vasculaire", ["Tabagisme", "HTA", "Diabète", "Dyslipidémie", "Obésité", "Hérédité"], { key: true })] }),
          antecedentsFamiliaux(),
          histoire({
            signes: ["Claudication intermittente", "Douleurs de décubitus", "Troubles trophiques", "Douleur thoracique", "Dyspnée", "Palpitations", "Œdèmes", "Varices", "Membre froid et douloureux", "Paresthésies", "Dysfonction érectile", "Douleur abdominale", "Masse abdominale battante", "Lourdeur des jambes", "Ulcère de jambe", "Syncope", "Déficit transitoire (AIT)"],
            extra: [
              text("perimetre", "Périmètre de marche", { placeholder: "200 m sur terrain plat" }),
              choice("leriche", "Stade de Leriche et Fontaine", ["I", "II", "III", "IV"]),
            ],
          }),
          examenGeneral(),
          constantes(),
          section("sys_vasculaire", "Examen vasculaire périphérique", "examen", [
            area("pouls_detail", "Pouls (fémoraux, poplités, pédieux, tibiaux postérieurs)", { key: true, normal: "Tous les pouls périphériques sont perçus et symétriques." }),
            text("souffles", "Souffles vasculaires", { normal: "Pas de souffle carotidien, abdominal ni fémoral." }),
            text("ips", "Index de pression systolique", { placeholder: "IPS droit 0,6 — gauche 0,9" }),
            text("buerger", "Épreuve de Buerger", { placeholder: "Pâleur plantaire à l'élévation, érythrose de déclivité à gauche" }),
            area("trophique", "Troubles trophiques", { normal: "Pas de trouble trophique, pas d'ulcère ni de gangrène." }),
            area("veineux", "Réseau veineux", { normal: "Pas de varices ni de signe d'insuffisance veineuse." }),
          ]),
          detailed("cardio"),
          compact("pulmo", "abdo", "neuro"),
          paraclinique(),
          synthese(),
        ],
      };
    case "chirurgie-pediatrique":
      return {
        focus: "Observation de chirurgie pédiatrique : informateur, antécédents périnataux et vaccinaux, examen adapté à l'âge (poids, constantes normales pour l'âge), examen abdominal, orifices herniaires, organes génitaux externes et bourses, recherche de malformations.",
        sections: [
          C,
          identiteEnfant(),
          motif("Tuméfaction inguinale droite intermittente"),
          section("atcd_enfant", "Antécédents de l'enfant", "anamnese", [
            ...PEDIATRIC_HISTORY,
            area("atcd_medicaux", "Médicaux et chirurgicaux", { placeholder: "Pas d'hospitalisation antérieure" }),
            chips("allergies", "Allergies", ["Aucune allergie connue", "Pénicilline", "AINS", "Alimentaire"]),
          ]),
          antecedentsFamiliaux(),
          histoire({ signes: ["Douleur abdominale", "Vomissements", "Fièvre", "Tuméfaction inguinale", "Tuméfaction scrotale", "Arrêt des matières et des gaz", "Rectorragie", "Pleurs incessants", "Vomissements bilieux", "Distension abdominale", "Constipation", "Diarrhée", "Refus alimentaire", "Masse abdominale", "Boiterie", "Brûlures mictionnelles", "Testicule non palpable", "Traumatisme"] }),
          examenGeneral([HYDRATATION]),
          constantes([], PEDIATRIC_CONSTANTS),
          detailed("abdo", [
            area("oge_enfant", "Organes génitaux externes et bourses", { normal: "Organes génitaux externes normaux ; testicules en place dans les bourses (garçon)." }),
            area("malformations", "Malformations", { normal: "Pas de malformation apparente." }),
          ]),
          compact("cardio", "pulmo", "neuro", "osteo"),
          paraclinique(),
          synthese(),
        ],
      };
    case "maxillo-faciale":
      return {
        focus: "Observation de chirurgie maxillo-faciale et stomatologie : examen exobuccal (asymétrie, tuméfaction, ATM, ouverture buccale, sensibilité du V, adénopathies cervico-faciales) puis endobuccal (hygiène, formule dentaire, muqueuses, articulé dentaire).",
        sections: [
          C,
          identiteAdulte(),
          motif("Tuméfaction génienne gauche douloureuse depuis 4 jours"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          histoire({ signes: ["Douleur dentaire", "Tuméfaction", "Trismus", "Fièvre", "Dysphagie", "Saignement", "Hypoesthésie labio-mentonnière", "Traumatisme facial", "Mobilité dentaire", "Fistule cutanée", "Ulcération buccale", "Hypersialorrhée", "Halitose", "Trouble de l'articulé", "Diplopie", "Dyspnée", "Douleur de l'ATM"] }),
          examenGeneral(),
          constantes(),
          section("exobuccal", "Examen exobuccal", "examen", [
            area("exo_inspection", "Inspection", { key: true, placeholder: "Asymétrie faciale, tuméfaction (siège, taille, couleur), plaie, cicatrice" }),
            area("exo_palpation", "Palpation", { placeholder: "Consistance, chaleur, fluctuation, points douloureux, sensibilité du V" }),
            text("ouverture", "Ouverture buccale", { placeholder: "2 cm (trismus serré)", normal: "Ouverture buccale normale, sans trismus." }),
            text("atm", "Articulations temporo-mandibulaires", { normal: "ATM libres et indolores, sans ressaut ni craquement." }),
            text("adp_face", "Adénopathies cervico-faciales", { normal: "Pas d'adénopathie cervico-faciale." }),
          ]),
          section("endobuccal", "Examen endobuccal", "examen", [
            text("hygiene", "Hygiène bucco-dentaire", { placeholder: "Mauvaise, tartre abondant" }),
            area("denture", "Denture / formule dentaire", { key: true, placeholder: "36 délabrée, mobile, douloureuse à la percussion…" }),
            area("muqueuses_buccales", "Muqueuses", { normal: "Muqueuses buccales saines." }),
            text("articule", "Articulé dentaire", { normal: "Articulé dentaire normal." }),
          ]),
          compact("cardio", "pulmo", "abdo", "neuro"),
          paraclinique(),
          synthese(),
        ],
      };
    case "brules":
      return {
        focus: "Observation de brûlé : agent et circonstances, heure, premiers soins, surface cutanée brûlée en pourcentage (règle des 9 de Wallace), profondeur par degré, localisations à risque (face, mains, périnée, plis, lésions circulaires), signes d'inhalation de fumées, poids pour le remplissage, retentissement hémodynamique.",
        sections: [
          C,
          identiteAdulte(),
          motif("Brûlure thermique par eau bouillante du membre supérieur droit et du thorax"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          section("brulure_hdm", "Circonstances de la brûlure", "anamnese", [
            choice("agent", "Agent", ["Thermique (liquide)", "Thermique (flamme)", "Électrique", "Chimique"], { key: true }),
            text("heure", "Date et heure de la brûlure", { placeholder: "Aujourd'hui à 10 h" }),
            text("lieu", "Lieu / espace clos", { placeholder: "Cuisine, espace clos" }),
            area("premiers_soins", "Premiers soins", { placeholder: "Refroidissement à l'eau 10 min, pansement…" }),
            area("hdm_recit", "Évolution depuis la brûlure", { placeholder: "Douleur, soins reçus, transfert…" }),
          ]),
          examenGeneral(),
          constantes(),
          section("bilan_brulure", "Bilan de la brûlure", "examen", [
            num("scb", "Surface cutanée brûlée", "%", { key: true }),
            chips("profondeur", "Profondeur", ["1er degré", "2e degré superficiel", "2e degré profond", "3e degré"], { key: true }),
            chips("localisations", "Localisations à risque", ["Face", "Cou", "Mains", "Pieds", "Périnée", "Plis de flexion", "Lésions circulaires"]),
            area("description_brulure", "Description topographique", { placeholder: "Membre supérieur droit en totalité (9 %), face antérieure du thorax (9 %)…" }),
            area("inhalation", "Signes d'inhalation de fumées", { normal: "Pas de suie dans les narines ni l'oropharynx, pas de brûlure des vibrisses, voix normale, pas de détresse respiratoire." }),
          ]),
          compact("cardio", "pulmo", "abdo", "neuro"),
          paraclinique(),
          synthese(),
        ],
      };
    case "pediatrie":
      return {
        focus: "Observation pédiatrique : informateur, consanguinité, antécédents périnataux, alimentation, développement psychomoteur et vaccination selon le PEV algérien, mensurations rapportées aux courbes, constantes interprétées selon l'âge, état d'hydratation, signes de lutte respiratoire, examen ORL (tympans, gorge).",
        sections: [
          C,
          identiteEnfant(),
          motif("Fièvre et toux chez un nourrisson de 9 mois"),
          section("atcd_enfant", "Antécédents de l'enfant", "anamnese", [
            ...PEDIATRIC_HISTORY,
            area("atcd_medicaux", "Médicaux et chirurgicaux", { placeholder: "Bronchiolite à 3 mois, hospitalisé 4 jours" }),
            chips("allergies", "Allergies", ["Aucune allergie connue", "Protéines de lait de vache", "Pénicilline", "Alimentaire"]),
            text("fratrie", "Fratrie", { placeholder: "2 frères bien portants" }),
          ]),
          antecedentsFamiliaux(["Asthme / atopie"]),
          histoire({ signes: ["Fièvre", "Toux", "Gêne respiratoire", "Vomissements", "Diarrhée", "Refus de téter / de manger", "Convulsions", "Éruption", "Pleurs incessants", "Somnolence", "Rhinorrhée", "Otalgie / otorrhée", "Douleur abdominale", "Constipation", "Brûlures mictionnelles", "Boiterie", "Ictère", "Pâleur", "Cassure de la courbe de poids", "Sifflements"] }),
          examenGeneral([HYDRATATION, text("fontanelle", "Fontanelle antérieure", { normal: "Fontanelle antérieure normotendue." })]),
          constantes([], PEDIATRIC_CONSTANTS),
          detailed("pulmo", [text("lutte", "Signes de lutte respiratoire", { normal: "Pas de signe de lutte : pas de tirage, pas de battement des ailes du nez, pas de geignement." })]),
          compact("cardio", "abdo", "neuro", "uro", "cutane"),
          section("orl_enfant", "Examen ORL", "examen", [area("orl", "Tympans et gorge", { normal: "Tympans normaux des deux côtés ; gorge non inflammatoire." })]),
          paraclinique(),
          synthese(),
        ],
      };
    case "neonatologie":
      return {
        focus: "Observation néonatale : anamnèse maternelle et obstétricale, facteurs de risque d'infection materno-fœtale, terme, Apgar, mensurations de naissance, coloration (ictère), tonus, réflexes archaïques, score de Silverman, pouls fémoraux, perméabilité anale, hanches, malformations.",
        sections: [
          C,
          identiteNouveauNe(),
          motif("Détresse respiratoire à H2 de vie"),
          section("maternel", "Anamnèse maternelle et obstétricale", "anamnese", [
            area("mere", "Mère : âge, gestité/parité, groupe Rh, sérologies, pathologies de la grossesse", { placeholder: "Mère de 29 ans, G2P2, O+, sérologies négatives, diabète gestationnel sous régime" }),
            chips("imf", "Facteurs de risque d'infection materno-fœtale", ["Rupture de la poche des eaux > 12 h", "Fièvre maternelle", "Liquide amniotique teinté / fétide", "Infection urinaire maternelle", "Prématurité inexpliquée", "Portage de streptocoque B"], { key: true }),
            area("accouchement", "Accouchement : terme, voie, présentation, réanimation", { key: true, placeholder: "38 SA, césarienne pour souffrance fœtale, présentation céphalique" }),
            text("apgar", "Apgar (1 / 5 / 10 min)", { key: true, placeholder: "7 / 9 / 10" }),
          ]),
          antecedentsFamiliaux(),
          histoire({ signes: ["Détresse respiratoire", "Cyanose", "Ictère", "Refus de téter", "Vomissements", "Hypotonie", "Convulsions", "Hypothermie", "Fièvre", "Vomissements bilieux", "Distension abdominale", "Retard d'émission du méconium", "Apnées", "Geignement", "Pâleur", "Hypoglycémie", "Perte de poids excessive", "Trémulations"] }),
          section("mensurations", "Mensurations de naissance", "examen", [num("poids_naissance", "Poids", "g", { key: true }), num("taille_naissance", "Taille", "cm"), num("pc", "Périmètre crânien", "cm"), text("terme", "Terme", { placeholder: "38 SA + 3 j" })], { grid: true }),
          constantes([text("trc", "Temps de recoloration cutanée", { placeholder: "< 3 s" })], [TEMP, FC, FR, SPO2, GLYCEMIE]),
          section("examen_nne", "Examen du nouveau-né", "examen", [
            chips("coloration", "Coloration", ["Rose", "Pâle", "Ictère", "Cyanose", "Érythrosique", "Marbrures"]),
            text("cri", "Cri", { normal: "Cri vigoureux." }),
            text("tonus_nne", "Tonus", { normal: "Tonus actif et passif normal pour le terme." }),
            area("reflexes_archaiques", "Réflexes archaïques", { key: true, normal: "Réflexes archaïques présents : succion, points cardinaux, grasping, Moro, marche automatique." }),
            num("silverman", "Score de Silverman", "/10"),
            text("fontanelles", "Fontanelles et sutures", { normal: "Fontanelle antérieure normotendue, sutures normales." }),
            area("cardio_nne", "Cœur et pouls fémoraux", { normal: "Bruits du cœur réguliers, sans souffle ; pouls fémoraux perçus." }),
            area("abdo_nne", "Abdomen et cordon", { normal: "Abdomen souple, cordon ombilical propre, pas d'organomégalie." }),
            text("oge_anus", "OGE et anus", { normal: "Organes génitaux externes normaux, anus perméable." }),
            text("hanches", "Hanches", { normal: "Hanches stables (manœuvres d'Ortolani et de Barlow négatives)." }),
            area("malformations", "Malformations", { normal: "Pas de malformation apparente : palais intact, clavicules intactes." }),
          ]),
          paraclinique(),
          synthese(),
        ],
      };
    case "obstetrique":
      return {
        fixedSex: "F",
        focus: "Observation obstétricale : gestité et parité, groupe et rhésus, terme exact en SA à partir de la DDR ou de l'échographie de datation, suivi et sérologies, antécédents obstétricaux détaillés (utérus cicatriciel), pathologies de la grossesse, examen obstétrical (HU, présentation, BCF, contractions, spéculum, toucher vaginal, score de Bishop) et signes de prééclampsie.",
        sections: [
          C,
          identiteFemme([text("gp", "Gestité / parité", { placeholder: "G3P2", key: true }), GROUPE]),
          motif("Contractions utérines douloureuses à 37 SA"),
          section("grossesse", "Grossesse actuelle", "anamnese", [
            date("ddr", "Date des dernières règles"),
            text("terme", "Terme", { key: true, placeholder: "37 SA + 2 j" }),
            choice("suivi", "Suivi", ["Grossesse suivie", "Grossesse mal suivie", "Grossesse non suivie"]),
            area("echographies", "Échographies", { placeholder: "Datation à 12 SA concordante ; morphologique à 22 SA normale" }),
            text("serologies", "Sérologies", { placeholder: "Toxoplasmose immune, rubéole immune, TPHA-VDRL négatif, AgHBs négatif" }),
            chips("pathologies_grossesse", "Pathologies de la grossesse", ["HTA gravidique", "Prééclampsie", "Diabète gestationnel", "Menace d'accouchement prématuré", "Anémie", "Infection urinaire", "Placenta prævia", "RCIU"]),
          ]),
          section("atcd_obst", "Antécédents", "anamnese", [
            area("atcd_obstetricaux", "Obstétricaux", { key: true, placeholder: "2015 : accouchement à terme par voie basse, fille de 3 200 g ; 2019 : césarienne pour siège…" }),
            area("atcd_gyneco", "Gynécologiques", { placeholder: "Ménarche à 13 ans, cycles réguliers de 28 jours" }),
            area("atcd_medicaux", "Médicaux et chirurgicaux", { placeholder: "Pas d'antécédent particulier" }),
            chips("allergies", "Allergies", ["Aucune allergie connue", "Pénicilline", "AINS / aspirine", "Alimentaire"]),
            area("traitements", "Traitements en cours", { placeholder: "Fer, acide folique" }),
          ]),
          antecedentsFamiliaux(),
          histoire({ signes: ["Contractions utérines", "Perte de liquide amniotique", "Métrorragies", "Diminution des mouvements actifs fœtaux", "Céphalées", "Troubles visuels", "Barre épigastrique", "Brûlures mictionnelles", "Fièvre", "Acouphènes", "Œdèmes", "Douleur abdominale", "Leucorrhées", "Prurit", "Vomissements", "Douleurs lombaires", "Dyspnée"] }),
          examenGeneral([text("bu_proteinurie", "Bandelette urinaire", { placeholder: "Protéinurie : traces" })]),
          constantes([], [TA, FC, TEMP, POIDS, TAILLE]),
          section("examen_obstetrical", "Examen obstétrical", "examen", [
            num("hu", "Hauteur utérine", "cm", { key: true }),
            choice("presentation", "Présentation", ["Céphalique", "Siège", "Transverse"]),
            num("bcf", "Bruits du cœur fœtal", "bpm", { key: true }),
            text("cu", "Contractions utérines", { placeholder: "3 toutes les 10 min, de 40 s, bonne intensité" }),
            choice("maf", "Mouvements actifs fœtaux", ["Perçus", "Diminués", "Absents"]),
            area("speculum", "Spéculum", { normal: "Col d'aspect normal, pas de saignement ni d'écoulement de liquide amniotique." }),
            area("toucher_vaginal", "Toucher vaginal", { key: true, placeholder: "Col postérieur, mi-long, ramolli, perméable à 1 doigt ; présentation céphalique haute ; poche des eaux intacte ; bassin cliniquement normal" }),
            num("bishop", "Score de Bishop", "/13"),
            area("preeclampsie", "Signes de prééclampsie à l'examen", { normal: "Pas d'œdème des membres inférieurs ni du visage ; réflexes ostéo-tendineux normaux, non diffusés ; hypochondre droit indolore." }),
          ]),
          compact("cardio", "pulmo", "seins", "neuro"),
          paraclinique([text("para_rcf", "Enregistrement du rythme cardiaque fœtal", { placeholder: "RCF de base 140 bpm, bonne variabilité, accélérations présentes" })]),
          synthese(),
        ],
      };
    case "gynecologie":
      return {
        fixedSex: "F",
        focus: "Observation gynécologique : caractères des cycles et du saignement, contraception, ménopause, antécédents obstétricaux, dernier frottis, examen des seins, examen gynécologique (vulve, spéculum, toucher vaginal combiné au palper abdominal).",
        sections: [
          C,
          identiteFemme([text("gp", "Gestité / parité", { placeholder: "G2P2" })]),
          motif("Métrorragies post-ménopausiques depuis 1 mois"),
          section("atcd_gyn", "Antécédents gynéco-obstétricaux", "anamnese", [
            area("atcd_gyneco", "Gynécologiques", { key: true, placeholder: "Ménarche à 12 ans, cycles réguliers, ménopause à 51 ans, dernier frottis en 2023 normal" }),
            text("contraception", "Contraception", { placeholder: "Pilule œstroprogestative de 2010 à 2020" }),
            area("atcd_obstetricaux", "Obstétricaux", { placeholder: "2 accouchements par voie basse" }),
          ]),
          antecedentsPersonnels({ obstetrical: false }),
          antecedentsFamiliaux(["Cancer du sein", "Cancer de l'ovaire"]),
          histoire({ signes: ["Métrorragies", "Ménorragies", "Aménorrhée", "Douleurs pelviennes", "Dysménorrhée", "Leucorrhées", "Masse pelvienne", "Prurit vulvaire", "Dyspareunie", "Infertilité", "Bouffées de chaleur", "Spanioménorrhée", "Saignement post-coïtal", "Métrorragies post-ménopausiques", "Pesanteur pelvienne", "Fuites urinaires", "Galactorrhée", "Hirsutisme", "Nodule du sein", "Mastodynies", "Signes sympathiques de grossesse"] }),
          examenGeneral(),
          constantes(),
          section("sys_seins", "Examen des seins", "examen", [area("seins", "Seins et aires axillaires", { key: true, normal: SYSTEMS.seins.normal })]),
          section("examen_gyneco", "Examen gynécologique", "examen", [
            area("vulve", "Vulve et périnée", { normal: "Vulve et périnée d'aspect normal." }),
            area("speculum", "Spéculum", { normal: "Col macroscopiquement sain, pas de leucorrhées pathologiques, pas de saignement endo-utérin." }),
            area("toucher_vaginal", "Toucher vaginal", { key: true, normal: "Utérus de taille normale, antéversé, mobile et indolore ; culs-de-sac libres ; annexes non palpables." }),
          ]),
          compact("abdo", "cardio", "pulmo", "uro"),
          paraclinique(),
          synthese(),
        ],
      };
    case "orl":
      return {
        focus: "Observation ORL : signes otologiques, rhinologiques et pharyngo-laryngés, otoscopie bilatérale, acoumétrie (Weber, Rinne), rhinoscopie, examen de la cavité buccale et de l'oropharynx, laryngoscopie indirecte, examen cervical et ganglionnaire, examen vestibulaire et du nerf facial.",
        sections: [
          C,
          identiteAdulte(),
          motif("Otorrhée droite chronique avec baisse de l'audition"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          histoire({ signes: ["Otalgie", "Otorrhée", "Hypoacousie", "Acouphènes", "Vertiges", "Obstruction nasale", "Rhinorrhée", "Épistaxis", "Anosmie", "Dysphonie", "Dysphagie", "Odynophagie", "Dyspnée", "Tuméfaction cervicale", "Plénitude d'oreille", "Éternuements en salve", "Douleurs faciales", "Ronflements / apnées", "Trismus", "Paralysie faciale", "Stridor", "Crachats sanglants"] }),
          examenGeneral(),
          constantes(),
          section("examen_orl", "Examen ORL", "examen", [
            area("otoscopie", "Otoscopie", { key: true, normal: "Conduits auditifs externes libres ; tympans normaux, nacrés, translucides, avec triangle lumineux, des deux côtés." }),
            text("acoumetrie", "Acoumétrie (Weber, Rinne)", { normal: "Weber indifférent ; Rinne positif des deux côtés." }),
            area("rhinoscopie", "Rhinoscopie antérieure", { normal: "Fosses nasales perméables, muqueuse rosée, cloison médiane, cornets normaux." }),
            area("bouche_pharynx", "Cavité buccale et oropharynx", { normal: "Cavité buccale et oropharynx sans anomalie ; amygdales de taille normale, non inflammatoires." }),
            area("larynx", "Laryngoscopie indirecte", { normal: "Larynx d'aspect normal, cordes vocales mobiles." }),
            area("cou", "Examen cervical", { key: true, normal: "Pas d'adénopathie cervicale ; thyroïde non palpable ; pas de tuméfaction." }),
            text("vestibulaire", "Examen vestibulaire", { normal: "Pas de nystagmus spontané ; Romberg négatif ; pas de déviation des index." }),
            text("facial", "Nerf facial (VII)", { normal: "Motricité faciale normale et symétrique." }),
          ]),
          compact("cardio", "pulmo", "neuro"),
          paraclinique(),
          synthese(),
        ],
      };
    case "ophtalmologie":
      return {
        focus: "Observation ophtalmologique : caractères de la baisse d'acuité visuelle et des signes fonctionnels, examen œil par œil (OD puis OG) — acuité visuelle de loin et de près, annexes, segment antérieur à la lampe à fente, tonus oculaire, fond d'œil, oculomotricité.",
        sections: [
          C,
          identiteAdulte(),
          motif("Baisse brutale de l'acuité visuelle de l'œil droit"),
          antecedentsPersonnels({ extra: [text("atcd_ophtalmo", "Antécédents ophtalmologiques", { placeholder: "Port de lunettes, chirurgie de la cataracte OG en 2022" })] }),
          antecedentsFamiliaux(["Glaucome"]),
          histoire({ signes: ["Baisse d'acuité visuelle", "Œil rouge", "Douleur oculaire", "Photophobie", "Larmoiement", "Diplopie", "Myodésopsies", "Phosphènes", "Métamorphopsies", "Sécrétions", "Prurit oculaire", "Sensation de corps étranger", "Halos colorés", "Amputation du champ visuel", "Céphalées", "Nausées / vomissements", "Ptosis", "Exophtalmie", "Traumatisme oculaire", "Sécheresse oculaire"] }),
          examenGeneral(),
          constantes(),
          section("examen_ophtalmo", "Examen ophtalmologique", "examen", [
            text("av_od", "AV de loin OD", { key: true, placeholder: "1/10 non améliorable" }),
            text("av_og", "AV de loin OG", { key: true, placeholder: "10/10" }),
            text("av_pres", "AV de près (Parinaud)", { placeholder: "OD P14 — OG P2" }),
            area("annexes", "Annexes", { normal: "Paupières et voies lacrymales normales." }),
            area("sa_od", "Segment antérieur OD", { normal: "Conjonctive blanche, cornée claire, chambre antérieure calme et de profondeur normale, iris normal, pupille ronde et réactive, cristallin clair." }),
            area("sa_og", "Segment antérieur OG", { normal: "Conjonctive blanche, cornée claire, chambre antérieure calme et de profondeur normale, iris normal, pupille ronde et réactive, cristallin clair." }),
            text("pio", "Tonus oculaire", { placeholder: "OD 14 — OG 15 mmHg" }),
            area("fo_od", "Fond d'œil OD", { normal: "Papille bien colorée à bords nets, macula d'aspect normal, vaisseaux de calibre normal, rétine à plat." }),
            area("fo_og", "Fond d'œil OG", { normal: "Papille bien colorée à bords nets, macula d'aspect normal, vaisseaux de calibre normal, rétine à plat." }),
            text("oculomotricite", "Oculomotricité", { normal: "Oculomotricité normale, pas de strabisme." }),
          ]),
          compact("cardio", "neuro"),
          paraclinique(),
          synthese(),
        ],
      };
    case "dermatologie":
      return {
        focus: "Observation dermatologique : description rigoureuse de la lésion élémentaire (type, nombre, taille, couleur, limites, surface), topographie et disposition, prurit, évolution, facteurs déclenchants et médicaments, signe de Nikolsky, muqueuses, phanères et aires ganglionnaires.",
        sections: [
          C,
          identiteAdulte(),
          motif("Éruption bulleuse prurigineuse du tronc depuis 10 jours"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(["Psoriasis", "Atopie"]),
          histoire({
            signes: ["Prurit", "Douleur", "Brûlure", "Suintement", "Fièvre", "Arthralgies", "Éruption", "Desquamation", "Bulles", "Lésions muqueuses", "Chute de cheveux", "Lésion pigmentée qui change", "Plaie chronique", "Photosensibilité", "Dépigmentation", "Atteinte des ongles"],
            extra: [text("declenchant", "Facteurs déclenchants / médicaments", { placeholder: "Prise d'allopurinol 3 semaines avant" })],
          }),
          examenGeneral(),
          constantes(),
          detailed("cutane", [text("nikolsky", "Signe de Nikolsky", { placeholder: "Négatif" })]),
          compact("cardio", "pulmo", "abdo", "neuro", "osteo"),
          paraclinique(),
          synthese(),
        ],
      };
    case "psychiatrie":
      return {
        focus: "Observation psychiatrique : anamnèse biographique, antécédents psychiatriques et observance, mode d'hospitalisation, examen psychiatrique complet (présentation et contact, vigilance, humeur et affects, cours et contenu de la pensée, perceptions, comportement, conduites instinctuelles, risque suicidaire, conscience des troubles), puis examen somatique. La synthèse regroupe les signes en syndromes psychiatriques.",
        sections: [
          C,
          identiteAdulte(),
          motif("Agitation et propos incohérents depuis 1 semaine"),
          section("biographie", "Anamnèse biographique", "anamnese", [
            area("biographie", "Enfance, scolarité, vie professionnelle et affective, événements marquants", { placeholder: "Enfance sans particularité, scolarité arrêtée en 3e AS, chômeur, célibataire…" }),
          ]),
          section("atcd_psy", "Antécédents", "anamnese", [
            area("atcd_psychiatriques", "Psychiatriques", { key: true, placeholder: "Hospitalisé 2 fois (2022, 2024), traité par rispéridone, observance médiocre" }),
            area("atcd_medicaux", "Médicaux et chirurgicaux", { placeholder: "Pas d'antécédent somatique" }),
            chips("toxiques", "Conduites addictives", ["Aucune", "Tabac", "Cannabis", "Alcool", "Psychotropes", "Autres substances"]),
            area("traitements", "Traitements en cours", { placeholder: "Rispéridone 4 mg/j" }),
          ]),
          antecedentsFamiliaux(["Trouble psychiatrique", "Suicide dans la famille"]),
          section("hdm", "Histoire de la maladie", "anamnese", [
            choice("mode_hospitalisation", "Mode d'hospitalisation", ["Libre", "À la demande d'un tiers", "D'office"]),
            area("hdm_recit", "Récit chronologique", { key: true, placeholder: "Début, troubles du comportement, facteurs déclenchants, rupture thérapeutique…" }),
          ]),
          section("examen_psy", "Examen psychiatrique", "examen", [
            area("presentation", "Présentation et contact", { key: true, placeholder: "Tenue, hygiène, mimique, contact (syntone, méfiant, distant)…" }),
            text("vigilance", "Vigilance, orientation, attention, mémoire", { placeholder: "Vigilant, orienté, attention labile" }),
            area("humeur", "Humeur et affects", { key: true, placeholder: "Humeur exaltée, labilité émotionnelle…" }),
            text("cours_pensee", "Cours de la pensée", { placeholder: "Tachypsychie, fuite des idées, barrages…" }),
            area("contenu_pensee", "Contenu de la pensée", { key: true, placeholder: "Idées délirantes : thèmes, mécanismes, adhésion, systématisation" }),
            text("perceptions", "Perceptions", { placeholder: "Hallucinations acoustico-verbales…" }),
            text("comportement", "Comportement et psychomotricité", { placeholder: "Agitation psychomotrice, déambulation" }),
            text("instinct", "Sommeil, appétit, sexualité", { placeholder: "Insomnie totale, anorexie" }),
            area("suicide", "Risque suicidaire", { key: true, placeholder: "Idées suicidaires, scénario, antécédents de tentative…" }),
            text("insight", "Conscience des troubles et jugement", { placeholder: "Pas de conscience des troubles, jugement altéré" }),
          ]),
          constantes(),
          compact("cardio", "pulmo", "abdo", "neuro"),
          paraclinique(),
          synthese(),
        ],
      };
    case "readaptation":
      return {
        focus: "Observation de médecine physique et de réadaptation : pathologie causale et date, déficiences (bilan articulaire avec amplitudes, testing musculaire coté, spasticité selon Ashworth, sensibilité, équilibre), marche et aides techniques, autonomie (MIF / Barthel), douleur, et objectifs de rééducation.",
        sections: [
          C,
          identiteAdulte(),
          motif("Rééducation d'une hémiplégie gauche post-AVC"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          histoire({ signes: ["Déficit moteur", "Spasticité", "Douleur", "Raideur articulaire", "Troubles de l'équilibre", "Troubles de la marche", "Troubles sphinctériens", "Troubles de la déglutition", "Chutes", "Troubles sensitifs", "Troubles du langage", "Troubles cognitifs", "Fatigabilité", "Escarres", "Troubles de l'humeur", "Amyotrophie", "Œdème du membre"] }),
          examenGeneral(),
          constantes(),
          section("bilan_mpr", "Bilan de rééducation", "examen", [
            area("bilan_articulaire", "Bilan articulaire (amplitudes)", { key: true, placeholder: "Épaule gauche : flexion 90°, abduction 70°…" }),
            area("testing", "Testing musculaire (/5)", { key: true, placeholder: "Membre supérieur gauche : 2/5 en proximal, 1/5 en distal…" }),
            text("spasticite", "Spasticité (Ashworth)", { placeholder: "Ashworth 2 aux fléchisseurs du coude gauche" }),
            text("sensibilite_mpr", "Sensibilité", { placeholder: "Hypoesthésie de l'hémicorps gauche" }),
            text("equilibre", "Équilibre", { placeholder: "Station assise stable, station debout avec aide" }),
            area("marche", "Marche et aides techniques", { placeholder: "Marche avec canne tripode sur 20 m, fauchage du membre inférieur gauche" }),
            text("autonomie", "Autonomie (MIF / Barthel)", { placeholder: "Barthel 45/100" }),
            text("objectifs", "Objectifs du patient", { placeholder: "Reprendre la marche sans aide" }),
          ]),
          compact("neuro", "osteo", "cardio", "pulmo"),
          paraclinique(),
          synthese(),
        ],
      };
    case "urgences":
      return {
        docTitle: "Observation des urgences",
        focus: "Observation des urgences : heure et mode d'arrivée, niveau de gravité au tri, évaluation ABCDE avec constantes, gestes et traitements déjà réalisés, examen orienté par la plainte, réévaluation, et orientation.",
        sections: [
          C,
          identiteAdulte(),
          motif("Dyspnée aiguë", "Motif de recours aux urgences"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          histoire({ signes: ["Douleur thoracique", "Dyspnée", "Douleur abdominale", "Malaise", "Perte de connaissance", "Traumatisme", "Fièvre", "Céphalées", "Déficit", "Vomissements", "Hémorragie", "Palpitations", "Convulsions", "Confusion / agitation", "Intoxication", "Hématémèse / méléna", "Rétention d'urines", "Douleur de membre", "Éruption / purpura", "Brûlure", "Morsure / piqûre"] }),
          section("abcde", "Évaluation initiale (ABCDE)", "examen", [
            text("arrivee", "Heure et mode d'arrivée", { placeholder: "14 h 20, par la Protection civile" }),
            choice("tri", "Gravité au tri", ["Urgence vitale", "Urgence relative", "Non urgent"], { key: true }),
            text("abcde_a", "A — Voies aériennes", { normal: "Voies aériennes libres." }),
            text("abcde_b", "B — Respiration", { normal: "Pas de détresse respiratoire." }),
            text("abcde_c", "C — Circulation", { normal: "Pas de signe de choc : extrémités chaudes, temps de recoloration cutanée < 3 s, pas de marbrures." }),
            text("abcde_d", "D — Neurologique", { normal: "Glasgow 15/15, pupilles égales et réactives, pas de déficit." }),
            text("abcde_e", "E — Exposition", { normal: "Pas de lésion cutanée ni de traumatisme visible." }),
          ]),
          constantes(),
          compact("cardio", "pulmo", "abdo", "neuro", "uro", "osteo"),
          section(
            "urgences_suivi",
            "Prise en charge aux urgences",
            "examen",
            [
              area("gestes", "Gestes et traitements réalisés", { placeholder: "Voie veineuse, oxygénothérapie 6 L/min, salbutamol en nébulisation…" }),
              area("reevaluation", "Réévaluation", { placeholder: "Amélioration de la dyspnée, SpO₂ 96 % sous 2 L/min" }),
            ],
            { optional: true }
          ),
          paraclinique([{ ...ECG, key: false }]),
          synthese(),
        ],
      };
    case "reanimation":
      return {
        focus: "Observation de réanimation : motif d'admission, défaillances d'organes une par une (neurologique avec Glasgow ou RASS, respiratoire avec mode ventilatoire et réglages, hémodynamique avec PAM, amines et lactates, rénale avec diurèse horaire, hépatique, hématologique, infectieuse), score SOFA, dispositifs invasifs.",
        sections: [
          C,
          identiteAdulte(),
          motif("Choc septique d'origine pulmonaire", "Motif d'admission en réanimation"),
          antecedentsPersonnels(),
          antecedentsFamiliaux(),
          histoire({ signes: ["Détresse respiratoire", "Choc", "Coma", "Convulsions", "Fièvre", "Oligurie", "Hémorragie", "Ictère", "Agitation / confusion", "Douleur thoracique", "Arrêt cardio-respiratoire récupéré", "Intoxication", "Polytraumatisme", "Brûlures étendues", "Hypoglycémie", "Vomissements", "Déficit neurologique"] }),
          constantes([num("pam", "PAM", "mmHg"), num("diurese_h", "Diurèse horaire", "mL/h")]),
          section("defaillances", "Défaillances d'organes", "examen", [
            text("def_neuro", "Neurologique", { placeholder: "Sous sédation (midazolam + fentanyl), RASS −4" }),
            area("def_resp", "Respiratoire", { key: true, placeholder: "VM en VAC : Vt 450 mL, FR 18, PEP 8, FiO₂ 60 % ; SpO₂ 94 % ; GDS…" }),
            area("def_hemo", "Hémodynamique", { key: true, placeholder: "Noradrénaline 0,3 µg/kg/min, lactates 3,8 mmol/L, marbrures des genoux" }),
            text("def_renale", "Rénale", { placeholder: "Diurèse 20 mL/h, créatinine 25 mg/L" }),
            text("def_autres", "Hépatique / hématologique / infectieuse", { placeholder: "Bilirubine 18 mg/L, plaquettes 85 000/mm³" }),
            num("sofa", "Score SOFA", "/24"),
            area("dispositifs", "Dispositifs", { placeholder: "Cathéter veineux central jugulaire droit J2, sonde urinaire, sonde gastrique" }),
          ]),
          compact("cardio", "pulmo", "abdo", "neuro", "cutane"),
          paraclinique(),
          synthese(),
        ],
      };
    case "anesthesie":
      return {
        docTitle: "Consultation pré-anesthésique",
        focus: "Consultation pré-anesthésique : intervention prévue, antécédents anesthésiques et transfusionnels, allergies, traitements à adapter (anticoagulants, antiagrégants, antidiabétiques), évaluation des voies aériennes (Mallampati, ouverture de bouche, distance thyro-mentonnière, mobilité cervicale, denture), classe ASA, puis conclusion sur l'aptitude et les consignes (jeûne, traitements, bilan).",
        sections: [
          C,
          identiteAdulte(),
          motif("Cholécystectomie cœlioscopique programmée", "Intervention prévue"),
          antecedentsPersonnels({ extra: [area("atcd_anesthesiques", "Anesthésiques et transfusionnels", { key: true, placeholder: "Anesthésie générale en 2018 sans incident ; jamais transfusé" })] }),
          antecedentsFamiliaux(["Incident anesthésique familial"]),
          histoire({ signes: ["Dyspnée d'effort", "Douleur thoracique", "Palpitations", "Ronflements / apnées du sommeil", "Reflux gastro-œsophagien", "Saignements anormaux", "Toux / infection respiratoire récente", "Syncope", "Orthopnée", "Œdèmes des membres inférieurs", "Claudication intermittente", "Somnolence diurne", "Dents mobiles", "Douleurs cervicales"] }),
          examenGeneral(),
          constantes(),
          section("voies_aeriennes", "Évaluation des voies aériennes", "examen", [
            choice("mallampati", "Mallampati", ["Classe I", "Classe II", "Classe III", "Classe IV"], { key: true }),
            num("ouverture_bouche", "Ouverture de bouche", "cm"),
            num("dtm", "Distance thyro-mentonnière", "cm"),
            choice("mobilite_cervicale", "Mobilité cervicale", ["Normale", "Limitée"]),
            text("denture", "Denture / prothèses", { placeholder: "Prothèse amovible supérieure" }),
            text("stopbang", "Score STOP-BANG", { placeholder: "4/8 : ronflements, HTA, IMC 36, sexe masculin" }),
          ], { grid: true }),
          compact("cardio", "pulmo", "abdo", "neuro"),
          paraclinique(),
          synthese([choice("asa", "Classe ASA", ["ASA I", "ASA II", "ASA III", "ASA IV", "ASA V"], { key: true })]),
        ],
      };
    default:
      return { focus: "", sections: [] };
  }
}

export function templateFor(terrainId: string): ObservationTemplate | null {
  const terrain = findTerrain(terrainId);
  if (!terrain) return null;
  const { sections, fixedSex, focus, docTitle } = buildSections(terrain);
  if (!sections.length) return null;
  const pediatric = terrain.id === "pediatrie" || terrain.id === "neonatologie" || terrain.id === "chirurgie-pediatrique";
  return { terrain, sections, fixedSex, pediatric, focus, docTitle: docTitle ?? "Observation médicale" };
}

// ── Values ───────────────────────────────────────────────────────────────

export function isFilled(value: ObsValue | undefined): boolean {
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === "string" && value.trim().length > 0;
}

/** The patient's sex, as far as the form knows it. */
export function patientSex(template: ObservationTemplate, values: ObsValues): "F" | "M" | null {
  if (template.fixedSex) return template.fixedSex;
  const sexe = values.sexe;
  if (sexe === "Féminin") return "F";
  if (sexe === "Masculin") return "M";
  return null;
}

/** A field shown for this patient: sex-specific fields wait until the sex is known. */
export function isFieldShown(field: ObsField, sex: "F" | "M" | null): boolean {
  return !field.only || field.only === sex;
}

/** Today in the local time zone, as an <input type="date"> value. */
export function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function initialValues(template: ObservationTemplate): ObsValues {
  const values: ObsValues = {};
  for (const sectionItem of template.sections) {
    for (const field of sectionItem.fields) {
      if (field.prefill === TODAY_PREFILL) values[field.id] = todayIso();
      else if (field.prefill) values[field.id] = field.prefill;
    }
  }
  return values;
}
