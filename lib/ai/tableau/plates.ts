/**
 * Tableau Live 2.0 — the anatomical plates the board draws itself (the `plate` op), on the sketch's own
 * 200 × 100 canvas (./sketch), the drawing kept within x ≈ 56–144 so that the pins fit in the margins on
 * both sides. Each plate: its strokes (atlas materials, ./types TABLEAU_FILLS), its named points (what a
 * `pin` labels, with the words a lesson or a narration may use for them) and its layers (`reveal`).
 *
 * Shared by the server (names, points and layers are checked) and the client (drawing). No dependency:
 * safe in a client chunk.
 */
import { TABLEAU_PLATES, type TableauColor, type TableauFill, type TableauPlateName, type TableauSketchStroke } from "./types";

type Width = TableauSketchStroke["width"];
const k = (d: string, color: TableauColor, width: Width, fill: TableauFill = "none", tip = false): TableauSketchStroke => ({ d, color, width, fill, tip });
/** A closed circle path. */
const circ = (cx: number, cy: number, r: number): string => `M${cx - r} ${cy}A${r} ${r} 0 1 1 ${cx + r} ${cy}A${r} ${r} 0 1 1 ${cx - r} ${cy}Z`;

export interface PlatePoint {
  x: number;
  y: number;
  words: string[];
}
export interface PlateLayer {
  words: string[];
  strokes: TableauSketchStroke[];
}
export interface PlateDef {
  words: string[];
  strokes: TableauSketchStroke[];
  points: Record<string, PlatePoint>;
  layers: Record<string, PlateLayer>;
}

const p = (x: number, y: number, ...words: string[]): PlatePoint => ({ x, y, words });

export const PLATES: Record<TableauPlateName, PlateDef> = {
  heart: {
    words: ["coeur", "heart", "cardiaque", "coupe du coeur", "cavites cardiaques"],
    strokes: [
      k("M70 30 C61 41 59 62 71 76 C83 89 103 97 117 95 C133 91 143 72 141 51 C140 39 135 30 126 29 Z", "red", "bold", "muscle"),
      k("M68 34 C66 42 69 48 78 49 C85 49 88 46 88 40 C88 35 84 32 77 32 C72 32 69 32 68 34 Z", "blue", "normal", "lumen"),
      k("M69 56 C68 67 76 80 93 86 C99 82 100 68 99 55 C91 53 78 53 69 56 Z", "blue", "normal", "lumen"),
      k("M114 34 C113 41 116 47 125 47 C133 47 138 44 138 38 C138 33 134 31 127 31 C120 31 115 31 114 34 Z", "red", "normal", "lumen"),
      k("M107 55 C105 68 108 82 115 88 C124 85 132 73 133 58 C127 53 115 52 107 55 Z", "red", "normal", "lumen"),
      k("M90 54 L90 9 L99 9 L99 54 Z", "blue", "normal", "lumen"),
      k("M103 54 L103 15 C103 7 110 4 118 4 C126 4 133 8 133 15 L133 27 L126 27 L126 15 C126 11 123 9 118 9 C113 9 111 11 111 15 L111 54 Z", "red", "normal", "lumen"),
      k("M70 4 L78 4 L78 33 L70 33 Z", "blue", "normal", "lumen"),
      k("M138 35 L147 33 L147 40 L138 42 Z", "red", "normal", "lumen"),
      k("M73 51 Q76 56 79 52 M80 52 Q83 56 86 51", "slate", "fine"),
      k("M117 49 Q120 54 123 50 M124 50 Q127 54 130 49", "slate", "fine"),
      k("M90 31 Q94.5 35 99 31 M103 33 Q107 37 111 33", "slate", "fine"),
    ],
    points: {
      od: p(78, 41, "oreillette droite", "atrium droit", "right atrium", "ra"),
      vd: p(84, 70, "ventricule droit", "right ventricle", "rv"),
      og: p(126, 39, "oreillette gauche", "atrium gauche", "left atrium", "la"),
      vg: p(120, 70, "ventricule gauche", "left ventricle", "lv"),
      septum: p(102, 72, "septum interventriculaire", "septum", "interventricular septum", "siv"),
      aorte: p(118, 6, "aorte", "aorta", "crosse aortique", "aortic arch"),
      ap: p(94.5, 16, "artere pulmonaire", "tronc pulmonaire", "pulmonary artery", "pulmonary trunk"),
      vcs: p(74, 12, "veine cave superieure", "veine cave", "superior vena cava", "vena cava", "svc"),
      vp: p(145, 37, "veines pulmonaires", "veine pulmonaire", "pulmonary veins", "pulmonary vein"),
      tricuspide: p(80, 53, "valve tricuspide", "tricuspide", "tricuspid valve", "tricuspid"),
      mitrale: p(123, 51, "valve mitrale", "mitrale", "mitral valve", "mitral", "bicuspide"),
      valve_pulmonaire: p(94.5, 33, "valve pulmonaire", "sigmoide pulmonaire", "pulmonary valve", "pulmonic valve"),
      valve_aortique: p(107, 35, "valve aortique", "sigmoide aortique", "aortic valve"),
      apex: p(117, 94, "apex", "pointe du coeur", "pointe"),
      myocarde: p(137, 64, "myocarde", "myocardium", "paroi", "muscle cardiaque", "wall"),
      noeud_sinusal: p(75, 34, "noeud sinusal", "noeud sino atrial", "sinus node", "sa node", "sinoatrial node"),
      noeud_av: p(98, 51, "noeud auriculo ventriculaire", "noeud atrio ventriculaire", "noeud av", "av node", "atrioventricular node"),
      his: p(102, 58, "faisceau de his", "bundle of his", "his"),
      purkinje: p(112, 89, "reseau de purkinje", "fibres de purkinje", "purkinje fibers", "purkinje"),
    },
    layers: {
      flux: {
        words: ["flux", "circulation", "trajet du sang", "blood flow", "flow", "sang"],
        strokes: [
          k("M74 7 L74 27", "blue", "normal", "none", true),
          k("M79 44 C80 50 81 56 82 63", "blue", "normal", "none", true),
          k("M86 72 C92 66 95 50 95 14", "blue", "normal", "none", true),
          k("M146 37 L134 38", "red", "normal", "none", true),
          k("M125 42 C124 50 123 56 121 63", "red", "normal", "none", true),
          k("M118 76 C110 66 107 52 107 14", "red", "normal", "none", true),
        ],
      },
      conduction: {
        words: ["conduction", "tissu nodal", "systeme de conduction", "conduction system", "voies de conduction", "electrique"],
        strokes: [
          k(circ(75, 34, 2.2), "orange", "fine", "tint"),
          k("M76 36 C84 42 92 47 97 50", "orange", "normal"),
          k(circ(98, 51, 2), "orange", "fine", "tint"),
          k("M99 53 L102 59", "orange", "bold"),
          k("M101 60 C99 68 97 76 96 82 M103 60 C107 68 110 78 113 86", "orange", "normal"),
          k("M96 82 C100 90 108 92 113 86", "orange", "fine"),
        ],
      },
    },
  },

  vessel: {
    words: ["artere", "vaisseau", "artery", "vessel", "paroi arterielle", "arterial wall", "atherome", "atherosclerose"],
    strokes: [
      k("M56 14 C86 12 114 12 144 14 L144 22 C114 20 86 20 56 22 Z", "amber", "normal", "tissue"),
      k("M56 22 C86 20 114 20 144 22 L144 31 C114 29 86 29 56 31 Z", "red", "normal", "muscle"),
      k("M56 31 C86 29 114 29 144 31 L144 34 C114 32 86 32 56 34 Z", "pink", "fine", "tint"),
      k("M56 34 C86 32 114 32 144 34 L144 66 C114 68 86 68 56 66 Z", "red", "fine", "blood"),
      k("M56 66 C86 68 114 68 144 66 L144 69 C114 71 86 71 56 69 Z", "pink", "fine", "tint"),
      k("M56 69 C86 71 114 71 144 69 L144 78 C114 80 86 80 56 78 Z", "red", "normal", "muscle"),
      k("M56 78 C86 80 114 80 144 78 L144 86 C114 88 86 88 56 86 Z", "amber", "normal", "tissue"),
    ],
    points: {
      adventice: p(128, 17.5, "adventice", "adventitia", "tunique externe", "tunica externa"),
      media: p(72, 26, "media", "tunique moyenne", "tunica media", "muscle lisse", "smooth muscle"),
      intima: p(100, 32, "intima", "tunique interne", "tunica intima"),
      endothelium: p(84, 33.5, "endothelium", "cellules endotheliales", "endothelial cells"),
      lumiere: p(66, 50, "lumiere", "lumen", "lumiere arterielle", "sang", "blood"),
      paroi: p(100, 83, "paroi", "paroi arterielle", "wall", "arterial wall"),
      plaque: p(100, 41, "plaque d atherome", "plaque", "atherome", "atheroma", "plaque atheromateuse"),
      chape: p(110, 45, "chape fibreuse", "chape", "fibrous cap"),
      coeur_lipidique: p(98, 36, "coeur lipidique", "noyau lipidique", "lipid core", "necrotic core"),
      thrombus: p(120, 52, "thrombus", "caillot", "clot", "thrombose"),
    },
    layers: {
      plaque: {
        words: ["plaque", "atherome", "atherosclerose", "atherosclerosis", "stenose", "stenosis"],
        strokes: [k("M82 34 C88 48 112 50 122 34 Z", "amber", "normal", "plaque"), k("M90 34 C95 41 107 42 112 34 Z", "orange", "fine", "tint")],
      },
      thrombus: {
        words: ["thrombus", "thrombose", "caillot", "clot", "rupture", "occlusion"],
        strokes: [k("M108 47 C112 56 125 58 129 50 C127 44 118 43 108 47 Z", "red", "normal", "clot")],
      },
      flux: {
        words: ["flux", "debit", "blood flow", "flow", "ecoulement", "circulation"],
        strokes: [k("M60 50 L80 50", "indigo", "normal", "none", true), k("M122 60 L142 60", "indigo", "normal", "none", true)],
      },
    },
  },

  neuron: {
    words: ["neurone", "neuron", "cellule nerveuse", "nerve cell"],
    strokes: [
      k("M64 42 L59 33 L57 26 M59 33 L62 25 M62 56 L58 65 L56 73 M58 65 L63 72 M70 39 L68 29 L64 21 M68 29 L73 21 M78 42 L82 34 L80 27 M82 34 L87 30", "purple", "normal"),
      k("M62 43 C58 51 62 61 70 63 C78 65 85 57 83 48 C81 40 70 36 62 43 Z", "purple", "normal", "cell"),
      k(circ(71, 50, 5.2), "indigo", "fine", "tint"),
      k("M83 46 L89 49 L89 52.5 L83 55 Z", "purple", "fine", "tint"),
      k("M89 50.8 L136 50.8", "purple", "normal"),
      k("M92 46 L100 46 C102.4 46 102.4 55.6 100 55.6 L92 55.6 C89.6 55.6 89.6 46 92 46 Z", "amber", "fine", "tint"),
      k("M108 46 L116 46 C118.4 46 118.4 55.6 116 55.6 L108 55.6 C105.6 55.6 105.6 46 108 46 Z", "amber", "fine", "tint"),
      k("M124 46 L130 46 C132.4 46 132.4 55.6 130 55.6 L124 55.6 C121.6 55.6 121.6 46 124 46 Z", "amber", "fine", "tint"),
      k("M136 50.8 L141 44 M136 50.8 L142 51 M136 50.8 L141 58", "purple", "normal"),
      k(`${circ(141.8, 43, 1.8)}${circ(143, 51, 1.8)}${circ(141.8, 58.6, 1.8)}`, "purple", "fine", "tint"),
    ],
    points: {
      dendrites: p(58, 30, "dendrites", "dendrite", "arborisation dendritique"),
      soma: p(66, 59, "corps cellulaire", "soma", "pericaryon", "cell body"),
      noyau: p(71, 50, "noyau", "nucleus"),
      cone: p(86, 50.8, "cone d emergence", "cone axonique", "segment initial", "axon hillock", "initial segment"),
      axone: p(120, 50.8, "axone", "axon"),
      myeline: p(112, 46, "gaine de myeline", "myeline", "myelin sheath", "myelin", "cellule de schwann", "schwann cell", "oligodendrocyte"),
      ranvier: p(104, 50.8, "noeud de ranvier", "noeuds de ranvier", "node of ranvier", "ranvier"),
      terminaison: p(143, 51, "terminaison axonale", "bouton synaptique", "bouton terminal", "axon terminal", "synaptic bouton", "terminaison"),
    },
    layers: {
      influx: {
        words: ["influx", "influx nerveux", "potentiel d action", "conduction saltatoire", "saltatory conduction", "action potential", "propagation"],
        strokes: [
          k("M89 41 Q96.5 33 104 41", "orange", "normal", "none", true),
          k("M104 41 Q112 33 120 41", "orange", "normal", "none", true),
          k("M120 41 Q128 33 136 41", "orange", "normal", "none", true),
        ],
      },
    },
  },

  synapse: {
    words: ["synapse", "synapse chimique", "chemical synapse", "jonction synaptique", "neurotransmission"],
    strokes: [
      k("M76 6 L76 30 C76 46 88 52 100 52 C112 52 124 46 124 30 L124 6 Z", "purple", "normal", "cell"),
      k("M60 62 C80 59 120 59 140 62 L140 94 L60 94 Z", "blue", "normal", "cell"),
      k("M82 14 C82 10 94 10 94 14 C94 18 82 18 82 14 Z", "red", "fine", "tint"),
      k(`${circ(90, 26, 3.6)}${circ(100, 20, 3.6)}${circ(110, 28, 3.6)}${circ(95, 36, 3.6)}${circ(106, 39, 3.6)}`, "amber", "fine", "tint"),
      k("M79 43 L83 43 L83 49 L79 49 Z", "green", "fine", "tint"),
      k("M117 43 L121 43 L121 49 L117 49 Z", "cyan", "fine", "tint"),
      k("M85 56 L85 61 L90 61 L90 56 M97.5 56 L97.5 61 L102.5 61 L102.5 56 M110 56 L110 61 L115 61 L115 56", "orange", "bold"),
    ],
    points: {
      presynaptique: p(112, 12, "element presynaptique", "bouton presynaptique", "terminaison presynaptique", "presynaptic terminal", "presynaptique", "presynaptic"),
      vesicules: p(100, 20, "vesicules synaptiques", "vesicules", "synaptic vesicles", "vesicles", "neurotransmetteurs", "neurotransmitters"),
      mitochondrie: p(88, 14, "mitochondrie", "mitochondrion", "mitochondria"),
      canal_calcique: p(81, 46, "canaux calciques", "canal calcique", "calcium channels", "calcium channel", "canaux voltage dependants"),
      fente: p(100, 56, "fente synaptique", "fente", "synaptic cleft", "cleft"),
      recepteurs: p(112.5, 58.5, "recepteurs postsynaptiques", "recepteurs", "recepteur", "receptors", "receptor"),
      postsynaptique: p(100, 80, "element postsynaptique", "membrane postsynaptique", "neurone postsynaptique", "postsynaptic neuron", "postsynaptic", "postsynaptique"),
      transporteur: p(119, 46, "transporteur", "recapture", "reuptake", "transporter"),
    },
    layers: {
      liberation: {
        words: ["liberation", "exocytose", "exocytosis", "release", "liberation des neurotransmetteurs"],
        strokes: [
          k("M100 40 L100 50", "amber", "normal", "none", true),
          k(`${circ(94, 56.5, 1)}${circ(99, 57.5, 1)}${circ(104, 56, 1)}${circ(108, 57.5, 1)}${circ(91, 58, 1)}`, "orange", "fine", "tint"),
        ],
      },
      calcium: {
        words: ["calcium", "entree de calcium", "influx calcique", "calcium influx", "ca2"],
        strokes: [k("M68 49 L78 46", "green", "normal", "none", true)],
      },
      recapture: {
        words: ["recapture", "reuptake", "recaptage"],
        strokes: [k("M108 57 C114 55 118 52 119 49.5", "cyan", "normal", "none", true)],
      },
      potentiel: {
        words: ["potentiel postsynaptique", "pps", "epsp", "depolarisation postsynaptique", "ions", "canaux ioniques"],
        strokes: [k("M100 62 L100 76", "orange", "normal", "none", true)],
      },
    },
  },

  nephron: {
    words: ["nephron", "nephrone", "rein", "kidney", "tubule renal"],
    strokes: [
      k(circ(68, 22, 11), "cyan", "normal", "tint"),
      k("M62 22 C59 15 66 12 68 17 C70 12 77 15 74 21 C79 25 73 31 68 27 C63 31 57 26 62 22 Z", "red", "normal", "blood"),
      k("M56 11 L62 16", "red", "bold"),
      k("M62 28 L56 33", "red", "normal"),
      k("M78 27 C82 17 86 31 90 23 C94 15 98 27 96 34", "green", "bold"),
      k("M96 34 L96 84 C96 92 108 92 108 84 L108 40", "orange", "bold"),
      k("M108 40 C108 31 114 36 117 29 C120 21 126 31 130 26 L134 25", "cyan", "bold"),
      k("M134 10 L134 94", "amber", "bold"),
    ],
    points: {
      glomerule: p(68, 22, "glomerule", "glomerulus", "capillaires glomerulaires", "flocculus"),
      capsule: p(75.8, 14.2, "capsule de bowman", "capsule", "bowman capsule", "espace urinaire", "chambre urinaire"),
      afferente: p(57, 12, "arteriole afferente", "afferent arteriole", "afferente"),
      efferente: p(57, 32, "arteriole efferente", "efferent arteriole", "efferente"),
      tcp: p(88, 22, "tube contourne proximal", "tubule proximal", "proximal convoluted tubule", "tcp", "pct"),
      anse_descendante: p(96, 62, "branche descendante", "anse descendante", "descending limb"),
      anse: p(102, 90, "anse de henle", "loop of henle", "anse"),
      anse_ascendante: p(108, 62, "branche ascendante", "branche ascendante large", "ascending limb", "thick ascending limb"),
      tcd: p(121, 27, "tube contourne distal", "tubule distal", "distal convoluted tubule", "tcd", "dct"),
      collecteur: p(134, 66, "tube collecteur", "canal collecteur", "collecting duct", "collecteur"),
    },
    layers: {
      filtration: {
        words: ["filtration", "filtration glomerulaire", "glomerular filtration", "ultrafiltration", "urine primitive", "dfg"],
        strokes: [k("M68 30 C72 32 76 31 79 28", "blue", "normal", "none", true)],
      },
      reabsorption: {
        words: ["reabsorption", "reabsorption tubulaire", "tubular reabsorption", "eau", "water", "sodium"],
        strokes: [
          k("M86 30 L86 39", "green", "normal", "none", true),
          k("M94 64 L86 64", "blue", "normal", "none", true),
          k("M110 64 L118 64", "orange", "normal", "none", true),
          k("M132 78 L124 78", "blue", "normal", "none", true),
        ],
      },
      secretion: {
        words: ["secretion", "secretion tubulaire", "tubular secretion"],
        strokes: [k("M84 40 C85 36 86 33 87 31", "purple", "normal", "none", true), k("M126 38 L124 31", "purple", "normal", "none", true)],
      },
    },
  },

  cell: {
    words: ["cellule", "cell", "cellule eucaryote", "eukaryotic cell", "organites", "organelles"],
    strokes: [
      k("M57 50 A43 41 0 1 1 143 50 A43 41 0 1 1 57 50 Z", "green", "normal", "cell"),
      k(circ(90, 50, 14), "purple", "normal", "cell"),
      k(circ(86, 46, 4), "indigo", "fine", "tint"),
      k("M108 36 C115 42 115 56 108 63 M112 33 C120 42 120 57 112 66 M116 31 C125 42 125 59 116 68", "blue", "normal"),
      k("M127 41 C133 46 133 55 127 60 M130 39 C137 45 137 55 130 62 M133 40 C140 45 140 55 133 61", "orange", "normal"),
      k("M70 24 C70 19 86 19 86 24 C86 29 70 29 70 24 Z", "red", "normal", "tint"),
      k("M73 24 L75 21 L77 27 L79 21 L81 27 L83 22", "red", "fine"),
      k("M72 77 C72 72 88 72 88 77 C88 82 72 82 72 77 Z", "red", "normal", "tint"),
      k("M75 77 L77 74 L79 80 L81 74 L83 80 L85 75", "red", "fine"),
      k(circ(106, 79, 4), "amber", "fine", "tint"),
      k(circ(131, 69, 2.8), "orange", "fine", "tint"),
    ],
    points: {
      membrane: p(100, 9, "membrane plasmique", "membrane cellulaire", "cell membrane", "plasma membrane", "membrane"),
      cytoplasme: p(66, 60, "cytoplasme", "cytosol", "cytoplasm", "hyaloplasme"),
      noyau: p(90, 58, "noyau", "nucleus", "chromatine", "chromatin"),
      nucleole: p(86, 46, "nucleole", "nucleolus"),
      reticulum: p(116, 50, "reticulum endoplasmique", "reticulum endoplasmique granuleux", "reticulum", "endoplasmic reticulum", "rough er", "reg", "rer"),
      golgi: p(134, 50, "appareil de golgi", "golgi", "golgi apparatus", "dictyosome"),
      mitochondrie: p(78, 24, "mitochondrie", "mitochondries", "mitochondria", "mitochondrion"),
      lysosome: p(106, 79, "lysosome", "lysosomes"),
      vesicule: p(131, 69, "vesicule de secretion", "vesicule", "secretory vesicle", "vesicle"),
    },
    layers: {
      secretion: {
        words: ["secretion", "voie de secretion", "exocytose", "secretory pathway", "exocytosis"],
        strokes: [
          k("M120 68 C124 70 128 68 130 64", "orange", "normal", "none", true),
          k("M138 58 C139 62 137 66 134 68", "orange", "normal", "none", true),
          k("M133 72 L137 77", "orange", "normal", "none", true),
        ],
      },
    },
  },

  alveolus: {
    words: ["alveole", "alveolus", "alveoles", "alveoli", "poumon", "lung", "hematose"],
    strokes: [
      k("M70 3 L78 3 L80 17 L72 19 Z", "cyan", "normal", "tint"),
      k(circ(92, 40, 26), "cyan", "normal", "tint"),
      k("M61.9 50.9 A32 32 0 1 0 112.6 15.5 L117.7 9.4 A40 40 0 1 1 54.4 53.7 Z", "red", "normal", "blood"),
      k("M87 68.6 A29 29 0 0 0 119.3 49.9", "purple", "fine"),
      k(circ(67.6, 31.1, 3.2), "pink", "fine", "tint"),
    ],
    points: {
      alveole: p(92, 36, "alveole", "alveole pulmonaire", "alveolus", "alveoli", "espace alveolaire", "air alveolaire"),
      bronchiole: p(74, 6, "bronchiole", "bronchiole respiratoire", "canal alveolaire", "alveolar duct", "voies aeriennes"),
      capillaire: p(117.5, 65.5, "capillaire pulmonaire", "capillaire", "pulmonary capillary", "capillary", "sang"),
      membrane: p(101.9, 67.3, "membrane alveolo capillaire", "barriere alveolo capillaire", "alveolar capillary membrane", "blood air barrier", "barriere"),
      pneumocyte2: p(67.6, 31.1, "pneumocyte de type 2", "pneumocyte ii", "pneumocyte 2", "type ii pneumocyte", "surfactant"),
      pneumocyte1: p(66.9, 46.7, "pneumocyte de type 1", "pneumocyte i", "pneumocyte 1", "type i pneumocyte", "epithelium alveolaire"),
      hematie: p(92, 76, "hematie", "globule rouge", "red blood cell", "erythrocyte", "hemoglobine"),
      o2: p(97, 62, "o2", "oxygene", "oxygen"),
      co2: p(109, 61, "co2", "dioxyde de carbone", "gaz carbonique", "carbon dioxide"),
    },
    layers: {
      echanges: {
        words: ["echanges gazeux", "echanges", "diffusion", "gas exchange", "hematose", "o2", "co2"],
        strokes: [k("M96 52 C98 60 98 66 97 74", "blue", "normal", "none", true), k("M112 70 C110 64 108 58 104 52", "orange", "normal", "none", true)],
      },
      surfactant: {
        words: ["surfactant", "film de surfactant"],
        strokes: [k("M69.4 31.8 A24 24 0 0 1 112.8 28", "pink", "fine")],
      },
    },
  },

  joint: {
    words: ["articulation", "joint", "articulation synoviale", "synovial joint", "genou", "knee"],
    strokes: [
      k("M80 4 L120 4 L120 28 C120 40 110 44 100 44 C90 44 80 40 80 28 Z", "amber", "normal", "tissue"),
      k("M78 96 L122 96 L122 70 C122 62 112 57 100 57 C88 57 78 62 78 70 Z", "amber", "normal", "tissue"),
      k("M80 34 C72 40 72 60 78 66 C84 58 92 54 100 54 C108 54 116 58 122 66 C128 60 128 40 120 34 C116 42 108 47 100 47 C92 47 84 42 80 34 Z", "cyan", "fine", "fluid"),
      k("M80 30 C81 41 90 47 100 47 C110 47 119 41 120 30 C120 40 110 44 100 44 C90 44 80 40 80 30 Z", "cyan", "fine", "tint"),
      k("M78 68 C80 59 90 54 100 54 C110 54 120 59 122 68 C120 61 111 57 100 57 C89 57 80 61 78 68 Z", "cyan", "fine", "tint"),
      k("M79 30 C67 38 67 62 77 71 M121 30 C133 38 133 62 123 71", "pink", "bold"),
      k("M80 24 C62 34 62 66 79 77 M120 24 C138 34 138 66 121 77", "slate", "bold"),
    ],
    points: {
      os: p(100, 16, "os", "epiphyse", "bone", "epiphysis", "extremite osseuse"),
      os_sous_chondral: p(100, 40, "os sous chondral", "subchondral bone", "plaque sous chondrale"),
      cartilage: p(100, 45.5, "cartilage articulaire", "cartilage", "cartilage hyalin", "hyaline cartilage", "articular cartilage"),
      liquide: p(100, 50.5, "liquide synovial", "synovie", "synovial fluid", "interligne", "cavite articulaire", "joint space", "pincement", "joint space narrowing"),
      synoviale: p(68, 50, "membrane synoviale", "synoviale", "synovium", "synovial membrane"),
      capsule: p(136, 50, "capsule articulaire", "capsule", "joint capsule", "capsule fibreuse"),
      osteophyte: p(73, 30, "osteophytes", "osteophyte", "becs osseux"),
      pannus: p(84, 42, "pannus", "pannus synovial"),
    },
    layers: {
      arthrose: {
        words: ["arthrose", "osteoarthritis", "osteophytes", "pincement", "usure du cartilage", "degenerative"],
        strokes: [
          k("M80 27 L73 30 L80 33 M120 27 L127 30 L120 33 M78 71 L71 68 L78 65 M122 71 L129 68 L122 65", "amber", "bold"),
          k("M88 45 L92 43.5 L96 46 L100 43.8 L104 46 L108 43.5 L112 45", "red", "fine"),
        ],
      },
      synovite: {
        words: ["synovite", "synovitis", "pannus", "polyarthrite rhumatoide", "polyarthrite", "inflammation", "arthrite", "arthritis"],
        strokes: [
          k("M79 31 C64 40 64 60 77 70 C73 60 73 42 79 31 Z", "pink", "normal", "tissue"),
          k("M121 31 C136 40 136 60 123 70 C127 60 127 42 121 31 Z", "pink", "normal", "tissue"),
          k("M79 34 C83 42 88 45 93 46 M121 34 C117 42 112 45 107 46", "red", "bold"),
        ],
      },
    },
  },
};

/** Lower case, no accents, words separated by single spaces ("Nœud sino-atrial" → "noeud sino atrial"). */
export function plainWords(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** The key among `entries` that `raw` names: the key itself, one of its words, or (4 letters and more) a word it contains. */
function lookup(raw: unknown, entries: [string, string[]][]): string | null {
  if (typeof raw !== "string") return null;
  const q = plainWords(raw);
  if (!q) return null;
  const underscored = q.replace(/ /g, "_");
  for (const [key, words] of entries) if (key === underscored || words.some((w) => plainWords(w) === q)) return key;
  if (q.length < 4) return null;
  let best: { key: string; len: number } | null = null;
  for (const [key, words] of entries) {
    for (const w of words.map(plainWords)) {
      if (w.length < 4) continue;
      const hit = ` ${q} `.includes(` ${w} `) || ` ${w} `.includes(` ${q} `);
      if (hit && (!best || w.length > best.len)) best = { key, len: w.length };
    }
  }
  return best?.key ?? null;
}

export function plateName(raw: unknown): TableauPlateName | null {
  return lookup(
    raw,
    TABLEAU_PLATES.map((name) => [name, PLATES[name].words])
  ) as TableauPlateName | null;
}

export function platePoint(name: TableauPlateName, raw: unknown): string | null {
  return lookup(raw, Object.entries(PLATES[name].points).map(([key, point]) => [key, point.words]));
}

export function plateLayer(name: TableauPlateName, raw: unknown): string | null {
  return lookup(raw, Object.entries(PLATES[name].layers).map(([key, layer]) => [key, layer.words]));
}
