/**
 * Is this picture about what the reply asked for? Shared by every repository
 * the Copilot's image engine searches (lib/medical-image-engine.ts). A wrong
 * medical picture is worse than none, so a candidate must have (see
 * relevance() for the exact rule):
 *  - every QUALIFIER of the query (left/right, normal, acute/chronic,
 *    anterior/posterior…) in its own name — a right bundle branch block never
 *    illustrates a left one;
 *  - one of its MODALITIES when it names one (ECG, X-ray, CT, MRI,
 *    ultrasound, histology…) — an anatomy drawing never stands in for a trace;
 *  - its other key words, mostly in its own name — "respiratory failure"
 *    whose description mentions the heart is not "heart failure".
 * Words are compared through synonyms (hepatic = liver, electrocardiogram =
 * ECG, radiographie = X-ray…) and inflections (nephron/nephrons,
 * histology/histological), in English and French. A single letter that names
 * the thing (« onde P », "hepatitis B", « vitamine D ») must be there too.
 */

const STOPWORDS = new Set([
  // English
  "the", "of", "and", "or", "in", "on", "at", "to", "for", "with", "from", "by", "an", "as", "is", "are", "its", "this", "that", "into", "showing", "shows", "show", "view", "views", "human",
  "after", "before", "during", "between", "within", "without", "via", "using", "used", "one", "two", "three", "four", "five", "six",
  "deux", "trois", "quatre", "cinq", "selon", "ainsi",
  // French
  "le", "la", "les", "un", "une", "des", "du", "de", "et", "ou", "en", "au", "aux", "dans", "sur", "par", "pour", "avec", "sans", "qui", "que", "son", "sa", "ses", "ce", "cette", "chez", "montrant", "vue", "humain", "humaine",
  "lors", "apres", "avant", "entre",
]);

/** Kinds of picture, sources and case-report boilerplate: they neither count toward a match nor are required. */
const GENERIC = new Set([
  "diagram", "diagrams", "schema", "schemas", "scheme", "schematic", "illustration", "illustrations", "image", "images", "picture", "figure", "fig", "photo", "photograph", "drawing",
  "labeled", "labelled", "label", "labels", "unlabeled", "unlabelled", "legende", "svg", "png", "jpg", "jpeg", "gif", "file", "simple", "simplified", "version", "vector", "english", "french",
  "cropped", "crop", "edited", "detail", "detailed", "overview", "anatomy", "anatomie", "medical", "medicale", "representation", "representations", "coupe", "planche",
  "waveform", "waveforms", "trace", "tracing", "tracings", "strip", "recording", "graph", "chart", "curve", "plot", "pattern", "panel", "panels", "case", "patient", "patients", "year", "old",
  "diagramme", "legendee", "schematique", "photographie", "aspect", "type",
  "blausen", "gray", "grays", "openstax", "servier", "bioart", "nih", "lynch", "wikimedia", "wikipedia", "commons",
]);

/** Synonyms and translations, folded to one form before anything is compared. */
const CANONICAL = new Map<string, string>([
  // Modalities
  ["ekg", "ecg"], ["ecgs", "ecg"], ["electrocardiogram", "ecg"], ["electrocardiograms", "ecg"], ["electrocardiography", "ecg"], ["electrocardiographic", "ecg"], ["electrocardiogramme", "ecg"], ["electrocardiogrammes", "ecg"], ["electrocardiographie", "ecg"], ["electrocardiographique", "ecg"], ["electrocardiographiques", "ecg"],
  ["xray", "xray"], ["xrays", "xray"], ["radiograph", "xray"], ["radiographs", "xray"], ["radiography", "xray"], ["radiographic", "xray"], ["roentgenogram", "xray"], ["radiographie", "xray"],
  ["tomography", "ct"], ["tomographic", "ct"], ["scanner", "ct"], ["tomodensitometrie", "ct"],
  ["irm", "mri"], ["resonance", "mri"],
  ["ultrasonography", "ultrasound"], ["sonography", "ultrasound"], ["sonographic", "ultrasound"], ["sonogram", "ultrasound"], ["echography", "ultrasound"], ["echographie", "ultrasound"], ["ultrasonographic", "ultrasound"],
  ["echocardiogram", "echocardiography"], ["echocardiographic", "echocardiography"], ["echocardiographie", "echocardiography"],
  ["angiogram", "angiography"], ["angiographic", "angiography"], ["angiographie", "angiography"], ["arteriography", "angiography"],
  ["endoscopic", "endoscopy"], ["endoscopie", "endoscopy"], ["colonoscopy", "endoscopy"], ["gastroscopy", "endoscopy"],
  ["micrograph", "histology"], ["micrographs", "histology"], ["photomicrograph", "histology"], ["microscopy", "histology"], ["microscopic", "histology"], ["histological", "histology"],
  ["histologic", "histology"], ["histopathology", "histology"], ["histopathological", "histology"], ["histologie", "histology"], ["histologique", "histology"], ["microscopie", "histology"],
  // Organs (adjective = noun, French = English)
  ["hepatic", "liver"], ["hepatique", "liver"], ["foie", "liver"],
  ["renal", "kidney"], ["kidneys", "kidney"], ["rein", "kidney"], ["reins", "kidney"], ["renale", "kidney"],
  ["cardiac", "heart"], ["cardiaque", "heart"], ["coeur", "heart"], ["hearts", "heart"],
  ["pulmonary", "lung"], ["lungs", "lung"], ["poumon", "lung"], ["poumons", "lung"], ["pulmonaire", "lung"],
  ["gastric", "stomach"], ["estomac", "stomach"],
  ["cerebral", "brain"], ["cerveau", "brain"], ["cerebrale", "brain"],
  ["cutaneous", "skin"], ["peau", "skin"],
  ["ocular", "eye"], ["eyes", "eye"], ["oeil", "eye"],
  ["neuronal", "neuron"], ["neurons", "neuron"], ["neurone", "neuron"], ["neurones", "neuron"],
  // Qualifiers (French = English)
  ["gauche", "left"], ["droit", "right"], ["droite", "right"], ["normale", "normal"], ["normaux", "normal"], ["normales", "normal"],
  ["anterieur", "anterior"], ["anterieure", "anterior"], ["posterieur", "posterior"], ["posterieure", "posterior"],
  ["aigu", "acute"], ["aigue", "acute"], ["chronique", "chronic"], ["superieur", "superior"], ["inferieur", "inferior"],
  ["superieure", "superior"], ["inferieure", "inferior"], ["anormal", "abnormal"], ["anormale", "abnormal"], ["laterale", "lateral"],
  ["proximale", "proximal"], ["distale", "distal"], ["benin", "benign"], ["benigne", "benign"], ["maligne", "malignant"], ["malin", "malignant"],
  ["foetal", "fetal"], ["foetale", "fetal"],
  // Words with a contrary (OPPOSITES): « instable » and "unstable" are one, as « stable » and "stable".
  ...([
    ["masculin", "male"], ["masculine", "male"], ["feminin", "female"], ["feminine", "female"], ["primaire", "primary"], ["primaires", "primary"], ["secondaire", "secondary"], ["secondaires", "secondary"],
    ["ouvert", "open"], ["ouverte", "open"], ["ouvertes", "open"], ["fermee", "closed"], ["fermees", "closed"], ["instable", "unstable"], ["interne", "internal"], ["internes", "internal"], ["externe", "external"], ["externes", "external"],
    ["premier", "first"], ["premiere", "first"], ["deuxieme", "second"], ["seconde", "second"], ["troisieme", "third"], ["quatrieme", "fourth"], ["profond", "deep"], ["profonde", "deep"], ["profondes", "deep"], ["superficiel", "superficial"], ["superficielle", "superficial"], ["superficielles", "superficial"],
    ["ascendant", "ascending"], ["ascendante", "ascending"], ["descendant", "descending"], ["descendante", "descending"], ["centrale", "central"],
    ["hemorragique", "hemorrhagic"], ["hemorragiques", "hemorrhagic"], ["haemorrhagic", "hemorrhagic"], ["ischaemic", "ischemic"], ["ischemiques", "ischemic"],
    ["positif", "positive"], ["negatif", "negative"], ["systolique", "systolic"], ["diastolique", "diastolic"], ["obstructif", "obstructive"], ["restrictif", "restrictive"],
    ["nephrotique", "nephrotic"], ["nephritique", "nephritic"], ["moteur", "motor"], ["motrice", "motor"], ["sensoriel", "sensory"], ["sensorielle", "sensory"], ["afferente", "afferent"], ["efferente", "efferent"],
    ["sympathique", "sympathetic"], ["parasympathique", "parasympathetic"], ["agoniste", "agonist"], ["agonistes", "agonist"], ["antagoniste", "antagonist"], ["antagonistes", "antagonist"],
    ["flechisseur", "flexor"], ["flechisseurs", "flexor"], ["extenseur", "extensor"], ["extenseurs", "extensor"], ["myeloide", "myeloid"], ["lymphoide", "lymphoid"], ["lymphoblastique", "lymphoblastic"],
    ["choc", "shock"], ["epidermoide", "squamous"], ["basocellulaire", "basal"], ["canalaire", "ductal"], ["crurale", "femoral"], ["ombilicale", "umbilical"], ["rhumatoide", "rheumatoid"], ["goutteuse", "gouty"], ["kystique", "cystic"],
    ["microcytaire", "microcytic"], ["macrocytaire", "macrocytic"], ["bacterien", "bacterial"], ["bacterienne", "bacterial"], ["virale", "viral"], ["insipide", "insipidus"],
  ] as [string, string][]),
  // Medical French = English (accents removed): a French caption or file name finds the English-titled picture.
  ...([
    ["systeme", "system"], ["nerveux", "nervous"], ["nerveuse", "nervous"], ["nerf", "nerve"], ["nerfs", "nerve"], ["noeud", "node"], ["sinusal", "sinus"], ["sinusale", "sinus"],
    ["auriculoventriculaire", "atrioventricular"], ["faisceau", "bundle"], ["branche", "branch"], ["branches", "branch"], ["bloc", "block"], ["tissu", "tissue"],
    ["onde", "wave"], ["ondes", "wave"], ["complexe", "complex"], ["intervalle", "interval"], ["derivation", "lead"], ["derivations", "lead"],
    // ECG electrodes are "leads" in the pictures' English titles ("Precordial leads").
    ["precordiale", "precordial"], ["precordiales", "precordial"], ["peripherique", "peripheral"], ["peripheriques", "peripheral"],
    ["electrode", "lead"], ["electrodes", "lead"], ["leads", "lead"],
    ["cavite", "chamber"], ["cavites", "chamber"], ["oreillette", "atrium"], ["oreillettes", "atrium"], ["ventricule", "ventricle"], ["ventricules", "ventricle"],
    ["ventriculaire", "ventricular"], ["auriculaire", "atrial"], ["valvule", "valve"], ["valvules", "valve"], ["valves", "valve"], ["mitrale", "mitral"],
    ["tricuspide", "tricuspid"], ["aortique", "aortic"], ["aorte", "aorta"], ["artere", "artery"], ["arteres", "artery"], ["arteriel", "arterial"], ["arterielle", "arterial"],
    ["coronaire", "coronary"], ["coronaires", "coronary"], ["veine", "vein"], ["veines", "vein"], ["veineux", "venous"], ["veineuse", "venous"], ["capillaire", "capillary"],
    ["capillaires", "capillary"], ["vaisseau", "vessel"], ["vaisseaux", "vessel"], ["sang", "blood"], ["sanguin", "blood"], ["sanguine", "blood"], ["globule", "cell"],
    ["globules", "cell"], ["rouge", "red"], ["rouges", "red"], ["blanc", "white"], ["blancs", "white"], ["plaquette", "platelet"], ["plaquettes", "platelet"],
    ["hematie", "erythrocyte"], ["hematies", "erythrocyte"], ["cellule", "cell"], ["cellules", "cell"], ["cellulaire", "cell"], ["noyau", "nucleus"],
    ["mitochondrie", "mitochondria"], ["proteine", "protein"], ["proteines", "protein"], ["recepteur", "receptor"], ["recepteurs", "receptor"],
    ["canaux", "canal"], ["channels", "channel"], ["pompe", "pump"], ["potentiel", "potential"], ["repos", "resting"], ["depolarisation", "depolarization"], ["repolarisation", "repolarization"],
    ["musculaire", "muscle"], ["muscles", "muscle"], ["squelettique", "skeletal"], ["lisse", "smooth"], ["strie", "striated"], ["osseux", "bone"], ["osseuse", "bone"],
    ["articulation", "joint"], ["vertebre", "vertebra"], ["vertebres", "vertebra"], ["vertebrale", "vertebral"], ["crane", "skull"], ["bassin", "pelvis"],
    ["derme", "dermis"], ["epiderme", "epidermis"], ["bronche", "bronchus"], ["bronches", "bronchus"], ["bronchique", "bronchial"], ["alveole", "alveolus"],
    ["alveoles", "alveolus"], ["alveolaire", "alveolar"], ["plevre", "pleura"], ["pleurale", "pleural"], ["trachee", "trachea"], ["thoracique", "chest"],
    ["diaphragme", "diaphragm"], ["respiratoire", "respiratory"], ["oesophage", "esophagus"], ["gastrique", "stomach"], ["intestin", "intestine"],
    ["intestins", "intestine"], ["intestinal", "intestine"], ["intestinale", "intestine"], ["biliaire", "biliary"], ["pancreatique", "pancreatic"],
    ["digestif", "digestive"], ["glomerule", "glomerulus"], ["glomerules", "glomerulus"], ["glomerulaire", "glomerular"], ["tubule", "tubule"],
    ["tubulaire", "tubular"], ["urinaire", "urinary"], ["vessie", "bladder"], ["uretere", "ureter"], ["uretre", "urethra"], ["cervelet", "cerebellum"],
    ["encephale", "brain"], ["epiniere", "spinal"], ["axone", "axon"], ["myeline", "myelin"], ["hypophyse", "pituitary"], ["thyroide", "thyroid"],
    ["surrenale", "adrenal"], ["surrenales", "adrenal"], ["insuline", "insulin"], ["yeux", "eye"], ["retine", "retina"], ["cornee", "cornea"], ["oreille", "ear"],
    ["cochlee", "cochlea"], ["ovaire", "ovary"], ["ovaires", "ovary"], ["foetus", "fetus"], ["embryon", "embryo"], ["sein", "breast"], ["testicule", "testis"],
    ["insuffisance", "failure"], ["infarctus", "infarction"], ["ischemie", "ischemia"], ["ischemique", "ischemic"], ["avc", "stroke"], ["strokes", "stroke"], ["necrose", "necrosis"], ["tumeur", "tumor"], ["tumeurs", "tumor"],
    ["metastase", "metastasis"], ["metastases", "metastasis"], ["hemorragie", "hemorrhage"], ["thrombose", "thrombosis"], ["embolie", "embolism"],
    ["anevrisme", "aneurysm"], ["stenose", "stenosis"], ["hypertrophie", "hypertrophy"], ["tachycardie", "tachycardia"], ["bradycardie", "bradycardia"],
    ["arythmie", "arrhythmia"], ["pneumonie", "pneumonia"], ["asthme", "asthma"], ["diabete", "diabetes"], ["cirrhose", "cirrhosis"], ["hepatite", "hepatitis"],
    ["anemie", "anemia"], ["leucemie", "leukemia"], ["atherosclerose", "atherosclerosis"], ["oedeme", "edema"], ["epanchement", "effusion"], ["ulcere", "ulcer"],
    ["steatose", "steatosis"], ["fibrose", "fibrosis"], ["sclerose", "sclerosis"], ["brulure", "burn"], ["brulures", "burn"], ["burns", "burn"], ["degre", "degree"], ["reflexe", "reflex"], ["reflexes", "reflex"],
    ["carcinome", "carcinoma"], ["lymphome", "lymphoma"], ["pression", "pressure"], ["mecanisme", "mechanism"], ["physiologie", "physiology"],
    ["frontale", "frontal"], ["sagittale", "sagittal"], ["transversale", "transverse"], ["axiale", "axial"],
    // Two languages, two roots: never a French word that English spells too (« rage », « gale », « rate », « main », « calcul »).
    ["kyste", "cyst"], ["kystes", "cyst"], ["cysts", "cyst"], ["hydatique", "hydatid"], ["verrue", "wart"], ["verrues", "wart"], ["warts", "wart"], ["fievre", "fever"], ["teigne", "tinea"], ["peste", "plague"], ["lepre", "leprosy"],
    ["oreillons", "mumps"], ["rougeole", "measles"], ["rubeole", "rubella"], ["varicelle", "chickenpox"], ["coqueluche", "pertussis"], ["whooping", "pertussis"], ["variole", "smallpox"], ["grippe", "influenza"], ["paludisme", "malaria"], ["diphterie", "diphtheria"],
    ["scorbut", "scurvy"], ["rachitisme", "rickets"], ["goitre", "goiter"], ["goutte", "gout"], ["vertige", "vertigo"], ["surdite", "deafness"], ["cecite", "blindness"], ["acouphenes", "tinnitus"], ["orgelet", "stye"], ["panaris", "paronychia"],
    ["ictere", "jaundice"], ["abces", "abscess"], ["abscesses", "abscess"], ["toux", "cough"], ["dyspnee", "dyspnea"], ["dyspnoea", "dyspnea"], ["apnee", "apnea"], ["apnoea", "apnea"], ["diarrhee", "diarrhea"], ["diarrhoea", "diarrhea"], ["cephalee", "headache"], ["cephalees", "headache"],
    ["grossesse", "pregnancy"], ["accouchement", "childbirth"], ["cesarienne", "cesarean"], ["caesarean", "cesarean"], ["gemellaire", "twin"], ["gemellaires", "twin"], ["sommeil", "sleep"], ["douleur", "pain"], ["douleurs", "pain"],
    ["entorse", "sprain"], ["luxation", "dislocation"], ["plaie", "wound"], ["plaies", "wound"], ["wounds", "wound"], ["morsure", "bite"], ["morsures", "bite"], ["bites", "bite"], ["piqure", "sting"], ["piqures", "sting"], ["vipere", "viper"], ["scorpionique", "scorpion"], ["envenimation", "envenomation"], ["noyade", "drowning"],
    ["genou", "knee"], ["genoux", "knee"], ["cheville", "ankle"], ["pied", "foot"], ["pieds", "foot"], ["feet", "foot"], ["epaule", "shoulder"], ["coude", "elbow"], ["poignet", "wrist"], ["hanche", "hip"], ["cuisse", "thigh"], ["jambe", "leg"], ["jambes", "leg"], ["doigt", "finger"], ["doigts", "finger"], ["orteil", "toe"], ["orteils", "toe"], ["ongle", "nail"], ["ongles", "nail"],
    ["langue", "tongue"], ["nez", "nose"], ["gorge", "throat"], ["bouche", "mouth"], ["machoire", "jaw"], ["gencive", "gingiva"], ["gencives", "gingiva"], ["dentaire", "dental"], ["dentaires", "dental"], ["palais", "palate"],
    ["omoplate", "scapula"], ["clavicule", "clavicle"], ["perone", "fibula"], ["cubitus", "ulna"], ["cubital", "ulnar"], ["rotule", "patella"], ["astragale", "talus"], ["menisque", "meniscus"], ["trijumeau", "trigeminal"], ["crural", "femoral"], ["colonne", "column"], ["cristallin", "lens"], ["tympan", "eardrum"], ["osselets", "ossicles"],
    ["peritoine", "peritoneum"], ["caecum", "cecum"], ["surrenalien", "adrenal"], ["surrenalienne", "adrenal"], ["mammaire", "mammary"], ["greffe", "transplant"], ["greffes", "transplant"], ["rejet", "rejection"], ["anticorps", "antibody"], ["antibodies", "antibody"], ["vih", "hiv"], ["sida", "aids"], ["bpco", "copd"], ["adn", "dna"], ["arn", "rna"], ["uree", "urea"],
    ["sodique", "sodium"], ["sodiques", "sodium"], ["potassique", "potassium"], ["potassiques", "potassium"], ["calcique", "calcium"], ["calciques", "calcium"], ["lombaire", "lumbar"], ["lombaires", "lumbar"], ["echinococcose", "echinococcosis"],
    // Picture words, in English for the search (relevance ignores them, see GENERIC).
    ["diagramme", "diagram"], ["schema", "diagram"], ["schemas", "diagram"], ["schematique", "diagram"], ["photographie", "photo"],
    // English plurals and nouns, folded to one form (and so recognised in a caption).
    ["nephron", "nephron"], ["nephrons", "nephron"], ["hepatocyte", "hepatocyte"], ["hepatocytes", "hepatocyte"], ["sarcomere", "sarcomere"],
    ["synapse", "synapse"], ["synapses", "synapse"], ["alveoli", "alveolus"], ["villi", "villus"], ["villosite", "villus"], ["villosites", "villus"],
    ["glomeruli", "glomerulus"], ["bronchi", "bronchus"], ["ventricles", "ventricle"], ["atria", "atrium"], ["arteries", "artery"], ["veins", "vein"],
    ["cells", "cell"], ["bones", "bone"], ["nerves", "nerve"], ["vessels", "vessel"], ["sinus", "sinus"], ["node", "node"], ["nodes", "node"],
  ] as [string, string][]),
]);

/** « Atrio-ventriculaire », "pre-eclampsia": one word, with or without its hyphen. */
const JOINED =
  /\b(pre|hyper|hypo|peri|endo|gastro|cardio|broncho|naso|oro|retro|intra|extra|inter|sub|supra|infra|auto|poly|micro|macro|neuro|osteo|hepato|spleno|nephro|auriculo|atrio|ventriculo|temporo|sterno|cleido|costo|vertebro|thoraco|lombo|lumbo|sacro|ilio|recto|vesico|utero|immuno|musculo|cranio|maxillo|bucco|cervico|laryngo|pharyngo|pleuro|veno)-(?=[a-z]{4})/g;
/** Words that mean it only together (« otite moyenne » is no average, "heart block" no blocked heart), in English before anything else is read. Folded, accents off. */
const TERMS: readonly (readonly [RegExp, string])[] = [
  [JOINED, "$1"],
  [/\b(?:heart|a[ -]?v)[ -]?blocks?\b/g, "atrioventricular block"],
  [/\botites? (?:moyennes?|media)\b/g, "otitis media"],
  [/\boreilles? moyennes?\b/g, "middle ear"],
  [/\boreilles? internes?\b/g, "inner ear"],
  [/\bqueue de cheval\b/g, "cauda equina"],
  [/\bmoelle epiniere\b/g, "spinal cord"],
  [/\bmoelle osseuse\b/g, "bone marrow"],
  [/\bvesicule biliaire\b/g, "gallbladder"],
  [/\bhernies? discales?\b/g, "disc herniation"],
  // An ion's « canal » is a channel; the body's others are canals, ducts, tunnels.
  [/\bcana(?:l|ux)(?= (?:(?:a|au|du) )?(?:ionique|sodi|potassi|calci|chlor|na\b|k\b|ca\b|voltage|ryanodine))/g, "channel"],
  [/\bcanal carpien\b/g, "carpal tunnel"], [/\bcanal arteriel\b/g, "ductus arteriosus"], [/\bcanal thoracique\b/g, "thoracic duct"], [/\bcanal rachidien\b/g, "spinal canal"],
  [/\b(?:canal |conduit )?choledoque\b/g, "common bile duct"], [/\b(?:canal|conduit) cystique\b/g, "cystic duct"], [/\b(?:canal|conduit) deferent\b/g, "vas deferens"], [/\b(?:canal|tube) collecteur\b/g, "collecting duct"],
  [/\btubes? digestifs?\b/g, "digestive tract"], [/\bappareil(?= (?:digestif|urinaire|respiratoire|genital|cardiovasculaire|locomoteur|reproducteur))/g, "system"],
  [/\bveine porte\b/g, "portal vein"], [/\bveine cave\b/g, "vena cava"], [/\bpolygone de willis\b/g, "circle of willis"], [/\btronc cerebral\b/g, "brainstem"], [/\b(?:bulbe rachidien|moelle allongee)\b/g, "medulla oblongata"],
  [/\b(?:liquide cephalo[ -]?rachidien|liquide cerebro[ -]?spinal|lcr)\b/g, "cerebrospinal fluid"], [/\bnoyaux gris(?: centraux)?\b/g, "basal ganglia"], [/\b(?:substance noire|locus niger)\b/g, "substantia nigra"],
  [/\bsubstance blanche\b/g, "white matter"], [/\bsubstance grise\b/g, "gray matter"], [/\bdure[ -]mere\b/g, "dura mater"], [/\bpie[ -]mere\b/g, "pia mater"], [/\bamygdales? (?:cerebrales?|limbiques?)\b/g, "amygdala"], [/\bamygdales?\b/g, "tonsil"], [/\bartere humerale\b/g, "brachial artery"],
  [/\bvoile du palais\b/g, "soft palate"], [/\bfentes? palatines?\b/g, "cleft palate"], [/\bfentes? labiales?\b/g, "cleft lip"], [/\bcordes? vocales?\b/g, "vocal cord"], [/\bfosses? nasales?\b/g, "nasal cavity"],
  [/\bcreux poplite\b/g, "popliteal fossa"], [/\bcreux axillaire\b/g, "axilla"], [/\btriangle de scarpa\b/g, "femoral triangle"], [/\bcoiffe des rotateurs\b/g, "rotator cuff"], [/\bplancher pelvien\b/g, "pelvic floor"],
  [/\bgrand (?:omentum|epiploon)\b/g, "greater omentum"], [/\bpetit (?:omentum|epiploon)\b/g, "lesser omentum"], [/\bintestin grele\b/g, "small intestine"], [/\bgros intestin\b/g, "large intestine"],
  [/\btrompes? (?:uterines?|de fallope)\b/g, "fallopian tube"], [/\bcol (?:uterin|de l.uterus)\b/g, "cervix"], [/\bfausses? couches?\b/g, "miscarriage"], [/\b(?:la|de la) main\b/g, " hand"],
  [/\bkystes? hydatiques?\b/g, "hydatid cyst"], [/\bhydatidose\b/g, "hydatid"], [/\bmaladie du charbon\b/g, "anthrax"], [/\bcoup de chaleur\b/g, "heat stroke"], [/\bescarres?\b/g, "pressure ulcer"],
  [/\b(?:calculs?|lithiases?) (?:renale?s?|renaux|urinaires?)\b/g, "kidney stone"], [/\b(?:calculs?|lithiases?) (?:vesiculaires?|biliaires?)\b/g, "gallstone"], [/\baccidents? vasculaires? cerebra(?:l|ux)\b/g, "stroke"],
  [/\b(?:trisomie 21|syndrome de down)\b/g, "down syndrome"], [/\bmucoviscidose\b/g, "cystic fibrosis"], [/\bdrepanocytose\b/g, "sickle cell"], [/\bponction lombaire\b/g, "lumbar puncture"], [/\bdrain thoracique\b/g, "chest tube"],
];

/** What a picture is: a trace, a radiograph, a slide… */
const MODALITIES = new Set(["ecg", "xray", "ct", "mri", "ultrasound", "echocardiography", "angiography", "endoscopy", "histology"]);

/** Whether a folded word is an organ's name: alone, it says where, not what (an injured kidney is not every kidney). */
export const isOrgan = (word: string): boolean => ORGANS.has(word) || word === "chest" || word === "myocardial";
/** Whether a folded word only says which one, or how: left, acute, internal… */
export const isQualifier = (word: string): boolean => QUALIFIERS.has(word) || /^(?:internal|external|deep|superficial|primary|secondary|first|second|third|stable|unstable)$/.test(word);

/** Organs: the subject of most medical pictures. One a short query names must be in the picture's own name; its other word can be in the description ("heart chamber" → "Heart numlabels", whose description names the chambers). */
const ORGANS = new Set([
  "heart", "liver", "kidney", "lung", "brain", "stomach", "skin", "eye", "ear", "intestine", "colon", "esophagus", "pancreas", "spleen", "thyroid",
  "bladder", "uterus", "ovary", "testis", "prostate", "breast", "placenta", "bone", "muscle", "nerve", "artery", "vein", "aorta", "trachea",
  "bronchus", "larynx", "pharynx", "cerebellum", "spinal", "retina", "cornea", "skull", "pelvis", "vertebra", "joint", "blood",
]);

/** Words that flip the meaning when they differ: a picture must have every one the query has. */
const QUALIFIERS = new Set([
  "left", "right", "normal", "abnormal", "anterior", "posterior", "superior", "inferior", "medial", "lateral", "proximal", "distal",
  "acute", "chronic", "upper", "lower", "benign", "malignant", "fetal", "neonatal", "pediatric", "adult", "male", "female",
]);

/** A text's plain words: camelCase and digits split, accents and case removed, ligatures spelled out ("cœur" → "coeur": NFD leaves "œ" whole, and "cœur" became "ur"). */
function plainWords(text: string): string {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .replace(/(\d)([A-Za-z])/g, "$1 $2")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae");
}

/**
 * Folded words of a text, for comparing: plain words, "x-ray" (also "X- ray",
 * "x ray") kept whole, a view phrase left out ("coupe frontale", "sagittal
 * section": how the picture is cut, not what it shows — "frontal" alone, as in
 * "frontal lobe", stays), synonyms and translations folded to one form.
 */
export function foldedWords(text: string): string[] {
  return TERMS.reduce((said, [term, english]) => said.replace(term, english), plainWords(text))
    .replace(/\b(?:coupes?|vues?|plans?)\s+(?:frontales?|sagittales?|transversales?|axiales?|coronales?)\b/g, " ")
    .replace(/\b(?:frontal|sagittal|transverse|axial|coronal)\s+(?:sections?|views?|planes?|cuts?)\b/g, " ")
    .replace(/\bx\s*-?\s*rays?\b/g, "xray")
    .replace(/\bmagnetic\s+resonance(?:\s+imaging)?\b/g, "mri")
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 2)
    .map((word) => CANONICAL.get(word) ?? word);
}

/** The words a picture's text must answer: no stopwords, no generic picture words, no bare numbers. */
export function keyWords(text: string): string[] {
  const words = Array.from(new Set(foldedWords(text).filter((word) => !STOPWORDS.has(word) && !GENERIC.has(word) && !/^\d+$/.test(word))));
  // « Complexe QRS » is all in "QRS": "Wide QRS", "QRS notch".
  return words.includes("qrs") ? words.filter((word) => word !== "complex") : words;
}

/** Things a single letter tells apart: a P wave is not a T wave, hepatitis B not hepatitis C. In English word order ("P wave", "vitamin D"). */
const LETTERED = new Map<string, "before" | "after">([
  ["wave", "before"], ["cell", "before"], ["lymphocyte", "before"], ["lymphocytes", "before"],
  ["hepatitis", "after"], ["vitamin", "after"], ["vitamine", "after"], ["protein", "after"], ["factor", "after"], ["facteur", "after"],
  ["chromosome", "after"], ["influenza", "after"], ["grippe", "after"], ["ig", "after"], ["immunoglobulin", "after"], ["immunoglobuline", "after"],
  ["hemoglobin", "after"], ["hemoglobine", "after"], ["streptococcus", "after"], ["streptocoque", "after"],
]);

/** The letters a text names something with, beside their word: « l'onde P » → [wave, p]. French elisions (« l'onde », « d'ECG ») are not letters. */
function lettered(text: string): { word: string; letter: string }[] {
  const tokens = plainWords(text.replace(/\b(?:[cdjlmnst]|qu)['’]/gi, " ").replace(/['’]s\b/gi, " "))
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => CANONICAL.get(word) ?? word);
  const pairs: { word: string; letter: string }[] = [];
  tokens.forEach((token, index) => {
    if (!LETTERED.has(token)) return;
    // "P wave", « onde P »: either side, the usual one first. "a wave" is an article, "vitamin A" is not.
    const sides = [tokens[index + 1], tokens[index - 1]];
    const letter = sides.find((side, place) => /^[a-z]$/.test(side ?? "") && (side !== "a" || place === 0));
    if (letter && !(letter === "a" && token === "wave")) pairs.push({ word: token, letter });
  });
  return pairs;
}

/**
 * Whether `text` names the same letter as `wanted` (« onde P » / "P wave") — true when `wanted` has none.
 * `text` that names the thing with other letters only ("U wave"), or with none, does not.
 */
export function sameLetters(wanted: string, text: string): boolean {
  const letters = lettered(wanted);
  if (letters.length === 0) return true;
  const said = lettered(text);
  return letters.every(({ word, letter }) => said.some((pair) => pair.word === word && pair.letter === letter));
}

/** Whether `text` names the thing of `wanted` with another letter: a "U wave" when a P wave is wanted. */
export function otherLetter(wanted: string, text: string): boolean {
  const said = lettered(text);
  return lettered(wanted).some(({ word, letter }) => {
    const named = said.filter((pair) => pair.word === word);
    return named.length > 0 && !named.some((pair) => pair.letter === letter);
  });
}

/** Words that say the contrary of one another, as foldedWords gives them. */
const OPPOSITES: readonly (readonly [string, string])[] = [
  ["left", "right"], ["anterior", "posterior"], ["superior", "inferior"], ["upper", "lower"], ["inner", "outer"], ["internal", "external"], ["deep", "superficial"], ["medial", "lateral"], ["proximal", "distal"],
  ["ascending", "descending"], ["central", "peripheral"], ["small", "large"], ["male", "female"], ["acute", "chronic"], ["benign", "malignant"], ["normal", "abnormal"], ["primary", "secondary"], ["stable", "unstable"], ["stable", "prinzmetal"],
  ["open", "closed"], ["ischemic", "hemorrhagic"], ["bacterial", "viral"], ["positive", "negative"], ["systolic", "diastolic"], ["arterial", "venous"], ["obstructive", "restrictive"], ["nephrotic", "nephritic"],
  ["insipidus", "mellitus"], ["red", "white"], ["microcytic", "macrocytic"], ["myeloid", "lymphoid"], ["myeloid", "lymphoblastic"], ["myeloid", "lymphocytic"], ["motor", "sensory"], ["afferent", "efferent"],
  ["sympathetic", "parasympathetic"], ["agonist", "antagonist"], ["flexor", "extensor"],
];

/** Kinds of one illness that are not one another, as foldedWords gives them: septic shock is not cardiogenic shock. */
const KINDS: readonly (readonly [readonly string[], readonly string[]])[] = [
  [["sclerosis"], ["multiple", "amyotrophic", "tuberous", "systemic"]],
  [["anemia", "anaemia"], ["aplastic", "hemolytic", "pernicious", "megaloblastic", "sideroblastic", "sickle", "iron"]],
  [["arthritis"], ["rheumatoid", "septic", "psoriatic", "gouty", "reactive"]],
  [["hernia"], ["inguinal", "hiatal", "umbilical", "femoral", "incisional", "diaphragmatic"]],
  [["shock"], ["septic", "anaphylactic", "cardiogenic", "hypovolemic", "hemorrhagic", "neurogenic"]],
  [["infarction"], ["myocardial", "heart", "brain", "lung", "kidney", "spleen", "splenic", "intestine", "mesenteric"]],
  [["stenosis", "regurgitation"], ["aortic", "mitral", "tricuspid", "lung", "pyloric", "carotid", "spinal", "kidney"]],
  [["aneurysm"], ["aortic", "brain", "ventricular", "popliteal", "coronary"]],
  [["hypertension"], ["arterial", "portal", "lung", "intracranial"]],
  [["herpes"], ["simplex", "zoster", "genital", "labialis"]],
  [["carcinoma"], ["squamous", "basal", "hepatocellular", "urothelial", "papillary", "medullary", "follicular", "lobular", "ductal"]],
  [["block"], ["atrioventricular", "av", "bundle", "branch", "sinoatrial", "nerve"]],
  [["paralysis", "palsy"], ["facial", "brain", "bulbar", "radial", "ulnar"]],
];
/** A word that makes it another thing altogether, unless it is asked for: "lupus vulgaris" is a tuberculosis of the skin, "diabetes insipidus" has nothing to do with sugar. */
const ANOTHER_THING = new Map<string, readonly string[]>([
  ["lupus", ["vulgaris", "pernio"]], ["diabetes", ["insipidus"]], ["hypertension", ["portal", "intracranial"]], ["stroke", ["heat", "volume"]], ["fibrosis", ["cystic"]], ["angina", ["ludwig", "vincent"]],
]);

/** What a number tells apart: type 1 and type 2 diabetes, a second and a third degree burn, the VIIth nerve, factors VIII and IX. */
const NUMBERED = new Map<string, string>([
  ["type", "type"], ["class", "class"], ["classe", "class"], ["grade", "grade"], ["stage", "stage"], ["stade", "stage"], ["phase", "phase"], ["degree", "degree"], ["degre", "degree"],
  ["factor", "factor"], ["facteur", "factor"], ["nerve", "nerve"], ["trisomy", "trisomy"], ["trisomie", "trisomy"], ["chromosome", "chromosome"], ["mobitz", "mobitz"],
]);
/** Of those, the ones whose number is said before them too: « troisième degré », "sixth nerve". */
const NUMBER_FIRST = new Set(["degree", "nerve", "stage", "phase"]);
const NUMBERS = new Map<string, string>([
  ...["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"].map((roman, index): [string, string] => [roman, String(index + 1)]),
  ...["first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth", "premier deuxieme troisieme quatrieme cinquieme sixieme septieme huitieme neuvieme dixieme onzieme douzieme", "premiere seconde"].flatMap((words) =>
    words.split(" ").map((word, index): [string, string] => [word, String(index + 1)])
  ),
]);
const BEFORE_A_NUMBER = new Set(["cranial", "cranien", "craniens", "number", "numero", "no", "de", "du", "of", "the", "le", "la"]);

/** The numbered things a text names: « diabète de type 1 » → type → 1. */
function numbersIn(text: string): Map<string, Set<string>> {
  const tokens = plainWords(text)
    // « 3e degré », "3rd degree", « VIIe paire »: the number alone.
    .replace(/\b(\d+|[ivx]+)\s*(?:st|nd|rd|th|er|ere|e|eme)\b/g, "$1")
    .split(/[^a-z0-9]+/)
    .filter((token) => token && !BEFORE_A_NUMBER.has(token))
    .map((token) => CANONICAL.get(token) ?? token);
  const numberOf = (token = "", letters = false) => NUMBERS.get(token) ?? (/^\d{1,2}$/.test(token) ? String(Number(token)) : letters && /^[a-d]$/.test(token) ? token : null);
  const found = new Map<string, Set<string>>();
  tokens.forEach((token, index) => {
    const kind = NUMBERED.get(token);
    const number = kind && (numberOf(tokens[index + 1], kind !== "nerve") ?? (NUMBER_FIRST.has(kind) ? numberOf(tokens[index - 1]) : null));
    if (kind && number) found.set(kind, (found.get(kind) ?? new Set()).add(number));
  });
  return found;
}

/** A text's words, and those it says are not so: « lymphome non hodgkinien », "Non-small cell carcinoma". */
function affirmed(text: string): { said: string[]; denied: string[] } {
  const words = foldedWords(text);
  return { said: words.filter((word, index) => word !== "non" && words[index - 1] !== "non"), denied: words.filter((_, index) => words[index - 1] === "non") };
}

/**
 * Whether a picture's own name says the contrary of what is asked: "Chronic
 * kidney disease" for « insuffisance rénale aiguë », "Type 2 diabetes" for
 * type 1, "Non-Hodgkin lymphoma" for Hodgkin's. A name that says both, or
 * neither, contradicts nothing.
 */
export function contradicts(asked: string, name: string): boolean {
  const mine = affirmed(asked);
  const shown = affirmed(name);
  const has = (words: readonly string[], word: string) => words.some((other) => sameWord(word, other));
  if (OPPOSITES.some((pair) => [pair, [pair[1], pair[0]]].some(([one, other]) => mine.said.includes(one) && !mine.said.includes(other) && shown.said.includes(other) && !shown.said.includes(one)))) return true;
  if (shown.denied.some((word) => has(mine.said, word) && !has(mine.denied, word) && !has(shown.said, word))) return true;
  if (mine.denied.some((word) => has(shown.said, word) && !has(shown.denied, word) && !has(mine.said, word))) return true;
  const isAnotherKind = KINDS.some(([heads, kinds]) => {
    if (![mine.said, shown.said].every((words) => heads.some((head) => has(words, head)))) return false;
    const asks = kinds.filter((kind) => has(mine.said, kind));
    const says = kinds.filter((kind) => has(shown.said, kind));
    return asks.length > 0 && says.length > 0 && !says.some((kind) => asks.includes(kind));
  });
  if (isAnotherKind) return true;
  if (Array.from(ANOTHER_THING).some(([thing, others]) => has(mine.said, thing) && others.some((other) => has(shown.said, other) && !has(mine.said, other)))) return true;
  const numbers = numbersIn(name);
  return Array.from(numbersIn(asked)).some(([kind, wanted]) => numbers.has(kind) && !Array.from(numbers.get(kind) ?? []).some((number) => wanted.has(number)));
}

/**
 * The words worth sending to an English-language repository's search (Commons
 * in English, Open-i, Wellcome): the text's words folded to English — a
 * French caption ("Coupe du cœur gauche") asks for "heart left" — letters and
 * digits only, stopwords and picture words out, each once, at most 12. "xray"
 * goes out as "x-ray": written as one word it finds nothing in either Commons
 * or Open-i (checked live).
 */
export function searchWords(text: string): string {
  // Of the picture words, only those that steer a search toward illustrations stay ("heart failure diagram" finds drawings,
  // "heart failure" finds charts); the rest ("trace", "strip"…) only blur it. Relevance ignores them all.
  const letters = new Map(lettered(text).map(({ word, letter }) => [word, letter]));
  return Array.from(new Set(foldedWords(text).filter((word) => !STOPWORDS.has(word) && (!GENERIC.has(word) || SEARCH_STEERS.has(word)))))
    .slice(0, 12)
    .map((word) => {
      const letter = letters.get(word);
      if (letter) return LETTERED.get(word) === "before" ? `${letter} ${word}` : `${word} ${letter}`;
      return word === "xray" ? "x-ray" : word;
    })
    .join(" ");
}

/** Picture words worth keeping in a search query. */
const SEARCH_STEERS = new Set(["diagram", "diagrams", "schematic", "illustration", "illustrations", "drawing", "anatomy", "labeled", "labelled"]);

/** The words of a French caption as written (accents off), for Commons' own French descriptions. */
export function frenchSearchWords(text: string): string {
  return plainWords(text)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 2 && !STOPWORDS.has(word))
    .slice(0, 12)
    .join(" ");
}

/** Every word this file understands: the folded forms, their French and English variants, the modalities and qualifiers. */
const RECOGNIZED = new Set<string>([...Array.from(CANONICAL.keys()), ...Array.from(CANONICAL.values()), ...Array.from(MODALITIES), ...Array.from(QUALIFIERS)]);

/**
 * Does a picture agree with the caption the reply gave it? Judged only when
 * the caption names at least `minimumUnderstood` things this file
 * understands (an organ, a structure, a modality, a qualifier…): then the
 * picture must have one of those words. A searched picture is judged on one
 * (another candidate can take its place); the exact file the model named
 * only on two — its description may be terse, so it takes a clear mismatch
 * (an example copied into another answer) to set it aside.
 */
export function captionAgrees(caption: string, candidate: CandidateText, minimumUnderstood = 1): boolean {
  const understood = Array.from(
    new Set(
      plainWords(caption)
        .split(/[^a-z0-9]+/)
        .filter((word) => RECOGNIZED.has(word) && !GENERIC.has(word))
        .map((word) => CANONICAL.get(word) ?? word)
    )
  );
  if (understood.length < Math.max(1, minimumUnderstood)) return true;
  const have = foldedWords(`${candidate.primary} ${candidate.full}`);
  return understood.some((word) => have.some((candidateWord) => sameWord(word, candidateWord)));
}

/**
 * What may follow the common beginning of two forms of ONE word, in English
 * and in French: a plural, a feminine, an adjective, the noun of an action —
 * never an inflammation, a tumour, a cell, an operation: « cystite » is not
 * "cystic", « néphron » not "nephrotic", « adénome » not "adenocarcinoma",
 * « choléra » not "cholesterol", « myocardite » not "myocardial".
 */
const ENDINGS = new Set([
  "", "s", "es", "e", "x", "ux", "a", "ae", "i", "y", "ies", "ie", "us", "um", "is", "os", "on", "ons", "as", "ia",
  "l", "le", "al", "als", "ale", "ales", "aux", "ial", "iale", "iel", "ielle", "eal", "ceal", "geal",
  "r", "re", "ar", "ary", "ry", "ire", "ires", "aire", "aires", "naire", "ular", "lar", "ian", "ien", "iens", "ienne", "iennes", "en", "enne", "inal", "inale",
  "c", "ic", "ics", "ical", "ically", "ique", "iques", "que", "ques", "tic", "tique", "tiques", "atic", "atique", "cic", "nic", "ac",
  "ous", "ious", "tous", "eux", "euse", "euses", "se", "ses", "use", "sis", "sy", "m", "sm", "ism", "isme", "asis", "iasis", "iase",
  "d", "ed", "ated", "ing", "ion", "ions", "ation", "ations", "cation", "tion", "tions", "f", "fs", "ve", "ves", "ive", "ives", "ory", "oire", "oires",
  "t", "nt", "ant", "ante", "ants", "ent", "ente", "ents", "ce", "ces", "cy", "ance", "ity", "ities", "ness", "ge", "ges",
]);
/** An infection and its germ: « bilharziose », "schistosoma"; "aspergillosis", "aspergillus". */
const GERMS = new Set(["osis", "ose", "oses", "otic"]);
const OF_A_GERM = new Set(["a", "us", "i", "is", "es", "as", "e", "um"]);
/** Written alike, and nothing to do with each other: a « côlon » and a "colony", a "rectum" and the rectus muscles, the "coronary" arteries and a "coronal" section, « angine » (a sore throat) and "angina". */
const NOT_ALIKE: readonly (readonly [RegExp, RegExp])[] = [
  [/^colon(?:ic|ique|s)?$/, /^colon(?:y|ies|ie)/], [/^corne(?:a|al|e|en|enne)$/, /^corne(?:r|um)/], [/^rect(?:um|al|ale)$/, /^rect(?:us|i)$/], [/^radia(?:l|le|ux|lis)$/, /^radiat/],
  [/^coronal|^corona$/, /^coronar|^coronair/], [/^cytokines?$/, /^cytokinesis/], [/^caudal/, /^caudat/], [/^sensors?$/, /^sensor(?:y|iel)/], [/^branch(?:es|e|ed|ing)?$/, /^branchi/],
  [/^fibros/, /^fibr(?:ous|eu)/], [/^angine$/, /^angina/], [/^digital(?:e|ly)?$/, /^digitalis/], [/^lactat(?:e|es)$/, /^lactati/], [/^tetan(?:us|os)$/, /^tetan(?:y|ie)$/],
  [/^scler(?:a|al|e|otique)$/, /^scleros/], [/^vaccini(?:a|ae)$/, /^vaccin(?:e|es|ation|ated)?$/], [/^macules?$/, /^macula/], [/^fibrillat/, /^fibrill(?!at)/], [/^gluten/, /^glute(?!n)/],
  [/^vesical/, /^vesic(?!al)/], [/^transient/, /^transit/], [/^plants?$/, /^plantar|^plantaire/], [/^second(?:e|s)?$/, /^seconda/], [/^later$/, /^lateral/], [/^access(?!or)/, /^accessor/],
  [/^menin$/, /^mening/], [/^calcis$/, /^calcium/], [/^vertebrat/, /^vertebr(?!at)/], [/^equine$/, /^equin(?:us)?$/], [/^archer/, /^arch(?:es|e)?$/], [/^column?s?$/, /^columnar/], [/^corps$/, /^corpse/],
  [/^organ(?:e|es|s)?$/, /^organi/], [/^media$/, /^medial/], [/^physic(?:s|al)?$/, /^physician/], [/^calcul(?:us|i)$/, /^calculat/], [/^splenic/, /^splenius/], [/^steriles?$/, /^sterilets?$/],
  [/^candida(?!t)|^candidi/, /^candidat/], [/^oreilles?$/, /^oreillons/], [/^neurites?$/, /^neuritis$/], [/^ha?emophil(?!us)/, /^ha?emophilus/],
];

/** One word, or two forms of it ("lead"/"leads", "histology"/"histological", « cirrhose »/"cirrhotic"). */
export function sameWord(a: string, b: string): boolean {
  if (a === b || a === `${b}s` || b === `${a}s` || a === `${b}es` || b === `${a}es`) return true;
  let common = 0;
  while (common < a.length && a[common] === b[common]) common += 1;
  if (common < 5) return false;
  const [one, other] = [a.slice(common), b.slice(common)];
  if (NOT_ALIKE.some(([left, right]) => (left.test(a) && right.test(b)) || (left.test(b) && right.test(a)))) return false;
  // « infectio-n », "infectio-us".
  if ((/^ns?$/.test(one) && other === "us") || (/^ns?$/.test(other) && one === "us")) return true;
  return (ENDINGS.has(one) && ENDINGS.has(other)) || (GERMS.has(one) && OF_A_GERM.has(other)) || (GERMS.has(other) && OF_A_GERM.has(one));
}

/** What a repository says about a picture: its own name (a title, a caption's first sentence) and everything else. */
export interface CandidateText {
  /** The picture's own title, or its caption's first sentence: what the picture IS. */
  primary: string;
  /** All of it — title, description, caption, categories. */
  full: string;
  /** The same, apart, for the medical gate (lib/medical-domain.ts): the description alone, and the repository's categories one by one. */
  description?: string;
  categories?: readonly string[];
}

/**
 * How well a picture answers `query`: null when it doesn't pass, else a
 * score in (0, 1.2] — the share of key words it has, plus 0.2 for a matching
 * modality. To pass:
 *  - a modality of the query (ECG, X-ray…) anywhere in what is said of it;
 *  - the letter that names the thing (P wave, hepatitis B) anywhere, and no
 *    other in its own name (a "U wave" is not a P wave);
 *  - every qualifier of the query (left, right, normal…) in its OWN name —
 *    a right bundle branch block whose description mentions "left" fails;
 *  - every organ of the query in its own name — "respiratory failure" is not
 *    "heart failure", whatever its description says;
 *  - its other key words: up to two, in its own name (or, beside an organ,
 *    anywhere); more, two of them in its own name, two thirds anywhere, the
 *    longest anywhere.
 * A picture that has the words in its own name ranks above one that only
 * has them in its description.
 */
export function relevance(query: string, candidate: CandidateText): number | null {
  const wanted = keyWords(query);
  if (wanted.length === 0) return null;
  const own = foldedWords(candidate.primary);
  const all = foldedWords(`${candidate.primary} ${candidate.full}`);
  const inOwn = (word: string) => own.some((candidateWord) => sameWord(word, candidateWord));
  const inAll = (word: string) => all.some((candidateWord) => sameWord(word, candidateWord));

  const modalities = wanted.filter((word) => MODALITIES.has(word));
  const content = wanted.filter((word) => !MODALITIES.has(word));
  if (modalities.length > 0 && !modalities.some(inAll)) return null;
  if (!sameLetters(query, `${candidate.primary} . ${candidate.full}`) || otherLetter(query, candidate.primary)) return null;
  if (!content.filter((word) => QUALIFIERS.has(word)).every(inOwn)) return null;
  if (content.length === 0) return 1.2;

  const matched = content.filter(inAll).length;
  const ownMatched = content.filter(inOwn).length;
  const organs = content.filter((word) => ORGANS.has(word));
  if (!organs.every(inOwn)) return null;
  if (content.length <= 2) {
    // An organ in its own name, the other word anywhere; without an organ, both in its own name.
    if (organs.length > 0 ? matched < content.length : ownMatched < content.length) return null;
  } else {
    const anchor = content.reduce((longest, word) => (word.length > longest.length ? word : longest), content[0]);
    if (ownMatched < 2 || !inAll(anchor) || matched < Math.ceil((content.length * 2) / 3)) return null;
  }
  return matched / content.length + ownMatched / (content.length * 10) + (modalities.length > 0 ? 0.2 : 0);
}

/** A study's own figures: groups, animals, charts, statistics — nothing a student learns a sign from. */
const RESEARCH_FIGURE =
  /\b(?:rats?|mice|mouse|murine|rabbits?|pigs?|zebrafish|in vitro|knockout|wild[- ]type|western blot|gene expression|expression (?:of|levels?)|(?:control|treatment|treated|sham) groups?|groups? [a-d]\b|cohorts?|trials?|meta-?analys[ie]s|forest plot|funnel plot|flow ?charts?|flow diagram|algorithm|kaplan|survival curves?|roc curves?|receiver operating|regression|scatter ?plot|box ?plots?|bar graph|histogram|odds ratio|hazard ratio|confidence interval|prevalence|incidence|mortality|fractions? (?:in|of)|percentage|proportion of|p ?[<=] ?0|n ?= ?\d|study (?:design|population)|questionnaire|software|prototype|wearable|vest|smartphone|patch|sensors?|circuits?|devices?|dataset|database|neural network|(?:deep|machine) learning|block diagram|proposed|novel|algorithmic|simulation|simulated|finite element|recorded with|manufactured)\b/i;

/** A clinical picture whose own name says how it was taken (an ECG, a radiograph, a slide, a photograph of the sign), from one patient — not a study's chart. */
export function isClinicalFigure({ primary, full }: CandidateText): boolean {
  if (RESEARCH_FIGURE.test(full)) return false;
  return foldedWords(primary).some((word) => MODALITIES.has(word)) || /\b(?:photographs?|clinical (?:image|picture|photo\w*|appearance)|biops\w+|stain(?:ed|ing)?|smear|fundus)\b/i.test(primary);
}

/** Whether a text names more than a kind of picture: "ECG" alone does not, "P wave ECG" does. */
export function namesMoreThanModality(text: string): boolean {
  return keyWords(text).some((word) => !MODALITIES.has(word));
}

/** What kind of picture a request is after, from its words (French or English) — it decides which repository is favoured. */
export type ImageKind = "diagram" | "imaging" | "microscopy" | "trace";

/** Words that ask for a drawing, not a recording: an ECG "lead placement" or a "schéma" is a diagram. */
const DIAGRAM_CUES = new Set([
  "diagram", "diagrams", "schema", "schemas", "schematic", "scheme", "illustration", "labeled", "labelled", "legende",
  "anatomy", "anatomie", "placement", "position", "mechanism", "mecanisme", "structure",
]);

export function imageKind(text: string): ImageKind {
  const words = new Set(foldedWords(text));
  if (words.has("histology")) return "microscopy";
  if (["xray", "ct", "mri", "ultrasound", "echocardiography", "angiography", "endoscopy"].some((word) => words.has(word))) return "imaging";
  if (words.has("ecg") && !Array.from(DIAGRAM_CUES).some((word) => words.has(word))) return "trace";
  return "diagram";
}
