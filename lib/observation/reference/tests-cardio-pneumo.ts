import { clinicalTest as t, type ClinicalTest } from "./types";

/** Cardio-vasculaire et pleuro-pulmonaire. */
export const CARDIO_PNEUMO_TESTS: readonly ClinicalTest[] = [
  // ——— Cardio-vasculaire ———
  t(
    "rhj",
    "Reflux hépato-jugulaire",
    "cardio",
    "Rechercher une hyperpression veineuse centrale : insuffisance cardiaque droite ou globale.",
    "Patient demi-assis à 45°, tête légèrement tournée à gauche, respiration calme ; examinateur à sa droite.",
    "Veine jugulaire externe droite au-dessus de la clavicule ; hypochondre droit (foie).",
    [
      "Repère le niveau de remplissage de la jugulaire au repos.",
      "Appuie fermement et progressivement la paume sur l'hypochondre droit pendant 10 à 15 s ; le patient respire normalement, sans bloquer (pas de Valsalva).",
      "Observe la jugulaire pendant la compression puis au relâchement.",
    ],
    "Turgescence jugulaire qui apparaît ou augmente et persiste pendant toute la compression, puis s'effondre au relâchement → insuffisance cardiaque droite ou globale, surcharge volémique, péricardite constrictive, tamponnade.",
    "Élévation absente ou transitoire (moins de 10 s) → pas d'hyperpression veineuse centrale."
  ),
  t(
    "harzer",
    "Signe de Harzer",
    "cardio",
    "Hypertrophie ou dilatation du ventricule droit : HTAP, cœur pulmonaire chronique, insuffisance cardiaque droite.",
    "Décubitus dorsal ; examinateur à droite.",
    "Creux épigastrique, juste sous l'appendice xiphoïde.",
    [
      "Place la pulpe du pouce sous l'appendice xiphoïde, dirigée vers le haut et la gauche.",
      "Demande une inspiration profonde.",
      "Note où tu sens les battements : contre la pulpe (en haut) ou en arrière, vers l'ongle.",
    ],
    "Battements du ventricule droit perçus contre la pulpe du pouce → hypertrophie ventriculaire droite : HTAP, cœur pulmonaire chronique (BPCO), embolie pulmonaire, valvulopathie mitrale évoluée.",
    "Aucun battement, ou battements perçus en arrière (aorte abdominale) → signe négatif."
  ),
  t(
    "godet",
    "Signe du godet (œdèmes)",
    "cardio",
    "Œdèmes des membres inférieurs : insuffisance cardiaque, syndrome néphrotique, cirrhose, phlébite, insuffisance veineuse.",
    "Patient debout ou couché ; chez l'alité, cherche aussi aux lombes et au sacrum (œdème déclive).",
    "Face antérieure du tibia, cheville, dos du pied ; région sacrée.",
    [
      "Appuie fermement avec le pouce pendant 5 s sur un plan osseux (face antérieure du tibia).",
      "Retire le pouce et observe ou palpe la dépression.",
      "Remonte pour préciser l'extension (cheville, jambe, cuisse, lombes) et compare les deux côtés.",
    ],
    "Dépression persistante (godet) → œdème. Blanc, mou, indolore, bilatéral et déclive : insuffisance cardiaque, rénale (néphrotique), hépatique, dénutrition. Unilatéral, douloureux, chaud : phlébite, érysipèle.",
    "Pas de godet. Un œdème dur qui ne prend pas le godet évoque un lymphœdème ou un myxœdème."
  ),
  t(
    "valsalva",
    "Manœuvre de Valsalva",
    "cardio",
    "Auscultation dynamique d'un souffle systolique (cardiomyopathie hypertrophique obstructive, prolapsus mitral) ; manœuvre vagale d'une tachycardie supraventriculaire.",
    "Patient couché ou assis ; stéthoscope au foyer du souffle.",
    "Bord gauche du sternum (3e–4e espace intercostal) et apex.",
    [
      "Ausculte et caractérise le souffle au repos.",
      "Demande une expiration forcée glotte fermée pendant 10 à 15 s (« poussez comme pour aller à la selle »).",
      "Ausculte pendant l'effort, puis au relâchement.",
    ],
    "Souffle qui augmente pendant l'effort (le retour veineux baisse) → CMH obstructive ; clic plus précoce et souffle plus long → prolapsus valvulaire mitral. Sur une tachycardie : arrêt brutal → tachycardie jonctionnelle par réentrée.",
    "Souffle qui diminue pendant l'effort → comportement habituel des autres souffles (rétrécissement aortique, insuffisance mitrale)."
  ),
  t(
    "squatting",
    "Squatting (accroupissement)",
    "cardio",
    "Auscultation dynamique d'un souffle (CMH, prolapsus mitral), en miroir du Valsalva.",
    "Patient debout puis accroupi ; stéthoscope au foyer.",
    "Bord gauche du sternum, apex.",
    [
      "Ausculte le patient debout.",
      "Fais-le s'accroupir rapidement (le retour veineux et la postcharge augmentent).",
      "Ausculte accroupi, puis au relever brusque.",
    ],
    "Souffle de CMH qui diminue accroupi et augmente au relever ; clic du prolapsus mitral plus tardif accroupi. Chez l'enfant cyanosé, l'accroupissement spontané après l'effort évoque une tétralogie de Fallot.",
    "Souffle inchangé ou augmenté accroupi → pas d'argument pour une CMH obstructive."
  ),
  t(
    "orthostatisme",
    "Recherche d'hypotension orthostatique",
    "cardio",
    "Malaise, chute ou syncope au lever ; sujet âgé ; dysautonomie (diabète, Parkinson) ; hypovolémie ; traitement antihypertenseur.",
    "Décubitus 5 à 10 min, puis debout ; un aide prêt à retenir le patient.",
    "Brassard au bras, à hauteur du cœur.",
    [
      "Mesure TA et FC après 5 min de repos couché.",
      "Fais lever le patient en sécurisant une chute.",
      "Mesure TA et FC à 1, 3 et 5 min debout ; note les symptômes.",
    ],
    "Baisse de la PAS ≥ 20 mmHg et/ou de la PAD ≥ 10 mmHg dans les 3 min. Avec accélération de la FC → hypovolémie (déshydratation, hémorragie), médicaments ; sans accélération → dysautonomie (diabète, Parkinson) ou bêtabloquants.",
    "Variation inférieure aux seuils → pas d'hypotension orthostatique (à répéter si les symptômes sont typiques)."
  ),
  t(
    "ips",
    "Index de pression systolique (IPS)",
    "cardio",
    "Dépister et grader une artériopathie des membres inférieurs (claudication, diabète, sujet à risque cardiovasculaire).",
    "Décubitus dorsal strict depuis 5 à 10 min ; brassard et Doppler de poche (8 MHz).",
    "Artère brachiale au pli du coude ; pédieuse (dos du pied) et tibiale postérieure (derrière la malléole interne).",
    [
      "Mesure la pression systolique aux deux bras au Doppler et garde la plus haute.",
      "Brassard au-dessus des malléoles : mesure la pression en pédieuse et en tibiale postérieure, de chaque côté.",
      "IPS = pression la plus haute à la cheville ÷ pression la plus haute aux bras, pour chaque jambe.",
    ],
    "IPS < 0,90 = artériopathie (0,70–0,90 légère, 0,40–0,70 modérée, < 0,40 sévère : ischémie critique). IPS > 1,30 = artères incompressibles (médiacalcose du diabète, de l'insuffisant rénal) : non interprétable, faire une pression d'orteil.",
    "IPS entre 0,90 et 1,30 → normal."
  ),
  t(
    "buerger",
    "Épreuve de Buerger",
    "cardio",
    "Évaluer l'ischémie d'un membre inférieur dans l'artériopathie (AOMI).",
    "Décubitus dorsal, membres inférieurs tendus, puis assis jambes pendantes.",
    "Plante des pieds et orteils.",
    [
      "Surélève les deux jambes à 45–60° pendant 1 à 2 min (le patient peut faire des flexions-extensions des chevilles).",
      "Observe la coloration plantaire : pâleur ? de quel côté ?",
      "Fais asseoir le patient jambes pendantes et chronomètre la recoloration et le remplissage veineux.",
    ],
    "Pâleur plantaire à l'élévation puis recoloration retardée (> 15–20 s) avec érythrose de déclivité → ischémie sévère. Plus la pâleur survient tôt et à faible angle (< 20°), plus l'ischémie est grave.",
    "Coloration conservée à l'élévation et recoloration en moins de 15 s → pas d'ischémie significative."
  ),
  t(
    "homans",
    "Signe de Homans",
    "cardio",
    "Suspicion de thrombose veineuse profonde du mollet.",
    "Décubitus dorsal, genou légèrement fléchi, mollet relâché.",
    "Mollet (triceps sural).",
    [
      "Soutiens le genou en légère flexion.",
      "Fais une dorsiflexion passive et brusque du pied.",
      "Demande si une douleur apparaît dans le mollet et compare au côté sain ; cherche aussi chaleur, œdème unilatéral, diminution du ballant.",
    ],
    "Douleur du mollet à la dorsiflexion → évoque une TVP. Signe peu sensible et peu spécifique : intègre-le au score de Wells, puis D-dimères ou écho-Doppler veineux.",
    "Indolore → n'élimine pas une TVP."
  ),
  t(
    "trendelenburg",
    "Test de Trendelenburg (veineux)",
    "cardio",
    "Varices : situer l'incontinence valvulaire (crosse de la grande saphène ou perforantes).",
    "Décubitus dorsal, membre surélevé pour vider les veines, puis debout.",
    "Crosse de la grande saphène : au pli de l'aine, 2 à 3 cm sous et en dedans de l'artère fémorale.",
    [
      "Vide les varices en surélevant le membre.",
      "Pose un garrot (ou comprime au doigt) à la racine de la cuisse, sous la crosse.",
      "Fais lever le patient : observe le remplissage 30 s garrot en place, puis retire le garrot.",
    ],
    "Remplissage rapide de haut en bas au retrait du garrot → incontinence de la valvule ostiale de la grande saphène ; remplissage rapide garrot en place → perforantes incontinentes (ou petite saphène).",
    "Remplissage lent, de bas en haut, en plus de 30 s → valvules continentes.",
    "À ne pas confondre avec le signe de Trendelenburg de la hanche (chute du bassin du côté opposé en appui unipodal : insuffisance du moyen fessier)."
  ),
  t(
    "allen",
    "Test d'Allen",
    "cardio",
    "Vérifier l'arcade palmaire (artère ulnaire) avant une ponction ou un cathéter radial, une fistule artério-veineuse, un prélèvement de l'artère radiale.",
    "Patient assis, avant-bras posé, paume vers le haut ; examinateur face à lui.",
    "Pouls radial (gouttière du pouls) et ulnaire (en dehors du pisiforme), au poignet.",
    [
      "Demande au patient de serrer fort le poing pendant 30 s.",
      "Comprime en même temps les artères radiale et ulnaire.",
      "Fais ouvrir la main (paume pâle), relâche l'artère ulnaire seule et chronomètre la recoloration.",
    ],
    "Recoloration au-delà de 10 à 15 s, ou absente → arcade palmaire insuffisante : ne pas ponctionner ni cathétériser l'artère radiale de ce côté.",
    "Recoloration complète en moins de 7 s → suppléance ulnaire suffisante (7 à 15 s : douteux)."
  ),

  // ——— Pleuro-pulmonaire ———
  t(
    "vibrations-vocales",
    "Vibrations vocales",
    "pneumo",
    "Tout examen pleuro-pulmonaire : distinguer une condensation d'un épanchement.",
    "Patient assis, bras croisés devant lui pour dégager le dos ; examinateur derrière.",
    "Champs pulmonaires postérieurs, du sommet à la base, de façon symétrique ; puis faces latérales et antérieure.",
    [
      "Pose la face palmaire des deux mains à plat, symétriquement, sur le dos.",
      "Fais dire « trente-trois » (ou « wahed, tnine, tlata ») d'une voix forte et égale.",
      "Descends étage par étage en comparant droite et gauche.",
    ],
    "Vibrations augmentées → condensation pulmonaire (pneumonie franche lobaire). Diminuées ou abolies → épanchement pleural liquidien ou gazeux, atélectasie complète (ou paroi épaisse).",
    "Vibrations bien transmises et symétriques → normal."
  ),
  t(
    "percussion-thorax",
    "Percussion thoracique (matité, tympanisme)",
    "pneumo",
    "Rechercher un épanchement liquidien (matité), gazeux (tympanisme) ou une condensation.",
    "Assis pour le dos, couché pour la face antérieure.",
    "Espaces intercostaux du sommet à la base, de façon comparative ; limite inférieure du poumon en arrière (≈ 10e côte).",
    [
      "Pose le majeur de la main gauche à plat dans un espace intercostal.",
      "Frappe sa deuxième phalange avec le majeur droit replié, d'un coup sec du poignet.",
      "Compare symétriquement les deux côtés, étage par étage.",
    ],
    "Matité franche, déclive, « de bois », avec vibrations abolies → pleurésie ; matité avec vibrations augmentées → condensation ; tympanisme avec vibrations et murmure abolis → pneumothorax (unilatéral) ; hypersonorité bilatérale → emphysème.",
    "Sonorité normale et symétrique."
  ),
  t(
    "auscultation-pulmonaire",
    "Auscultation pulmonaire (râles et souffles)",
    "pneumo",
    "Tout examen pleuro-pulmonaire.",
    "Assis, bouche ouverte, respiration ample et lente ; examinateur derrière puis devant.",
    "Champs postérieurs, axillaires, antérieurs et sommets, de façon comparative.",
    [
      "Ausculte à la membrane, de haut en bas et symétriquement, en inspiration et en expiration.",
      "Caractérise chaque bruit : temps (inspiratoire, expiratoire), siège, modification par la toux.",
      "Devant un souffle, fais chuchoter « trente-trois » (pectoriloquie aphone).",
    ],
    "Crépitants (fins, en fin d'inspiration, non modifiés par la toux) → alvéoles : pneumonie, OAP, fibrose. Sous-crépitants ou ronchi (modifiés par la toux) → encombrement bronchique. Sibilants (sifflants, expiratoires) → bronchospasme : asthme, BPCO. Souffle tubaire → condensation ; souffle pleurétique (doux, expiratoire) → épanchement ; frottement pleural (aux deux temps, non modifié par la toux) → pleurite.",
    "Murmure vésiculaire bien perçu et symétrique, sans bruit surajouté."
  ),
  t(
    "tirage",
    "Tirage (intercostal, sus-sternal, sus-claviculaire)",
    "pneumo",
    "Évaluer une détresse respiratoire : asthme aigu grave, obstruction des voies aériennes, bronchiolite, laryngite.",
    "Patient torse nu, demi-assis ; inspection de face.",
    "Creux sus-sternal et sus-claviculaires, espaces intercostaux, région sous-costale.",
    [
      "Dénude complètement le cou et le thorax.",
      "Observe plusieurs cycles en inspiration.",
      "Repère la dépression inspiratoire des parties molles et son siège.",
    ],
    "Dépression inspiratoire = mise en jeu des muscles accessoires. Sus-sternal ou sus-claviculaire → obstacle haut (laryngite, corps étranger, épiglottite) ou détresse sévère ; intercostal ou sous-costal → obstacle bas (asthme, bronchiolite). Signe de gravité, avec battement des ailes du nez, balancement et cyanose.",
    "Pas de tirage."
  ),
  t(
    "balancement",
    "Balancement thoraco-abdominal (respiration paradoxale)",
    "pneumo",
    "Épuisement respiratoire, paralysie diaphragmatique, détresse respiratoire (BPCO décompensée, atteinte neuromusculaire, nourrisson).",
    "Décubitus dorsal ou demi-assis, thorax et abdomen découverts.",
    "Une main sur le sternum, l'autre sur l'épigastre.",
    [
      "Pose une main sur le sternum et l'autre sur l'épigastre.",
      "Observe le mouvement des deux mains pendant l'inspiration.",
      "Note si elles montent ensemble ou en sens inverse.",
    ],
    "Le thorax s'élève pendant que l'abdomen se creuse à l'inspiration → fatigue ou paralysie du diaphragme : signe de gravité qui pose la question d'une ventilation.",
    "Thorax et abdomen s'élèvent ensemble."
  ),
  t(
    "hoover",
    "Signe de Hoover",
    "pneumo",
    "Distension thoracique (BPCO, emphysème) : diaphragme aplati.",
    "Demi-assis ou couché, thorax découvert.",
    "Rebords costaux inférieurs : mains à plat de chaque côté, pouces près de l'appendice xiphoïde.",
    [
      "Place les mains à plat sur les rebords costaux, pouces vers la ligne médiane.",
      "Demande une inspiration profonde.",
      "Observe le mouvement des pouces.",
    ],
    "Les rebords costaux se rapprochent à l'inspiration au lieu de s'écarter → diaphragme aplati : BPCO, emphysème avec distension.",
    "Les pouces s'écartent à l'inspiration → normal.",
    "En neurologie, le « signe de Hoover » est un autre test : extension involontaire de la jambe dite paralysée quand le patient fléchit l'autre hanche (déficit fonctionnel)."
  ),
  t(
    "pemberton",
    "Manœuvre de Pemberton",
    "pneumo",
    "Goitre plongeant, masse médiastinale : compression du défilé thoracique supérieur (syndrome cave supérieur).",
    "Patient assis ou debout.",
    "Visage, veines jugulaires, respiration.",
    [
      "Demande au patient de lever les deux bras au-dessus de la tête, collés aux oreilles.",
      "Maintiens la position 1 à 2 min.",
      "Observe le visage, les jugulaires et la respiration (stridor).",
    ],
    "Érythrose ou cyanose du visage, turgescence jugulaire, dyspnée, stridor, vertiges → obstruction du défilé thoracique : goitre plongeant, masse médiastinale.",
    "Aucune modification."
  ),
];
