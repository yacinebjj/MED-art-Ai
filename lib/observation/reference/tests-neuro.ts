import { clinicalTest as t, type ClinicalTest } from "./types";

const ROT = "Évaluer l'arc réflexe : aboli ou diminué dans une atteinte radiculaire ou neuropathique ; vif, diffusé, polycinétique dans un syndrome pyramidal.";

/** Neurologie : nerfs crâniens un par un, motricité, réflexes, coordination, méninges, scores. */
export const NEURO_TESTS: readonly ClinicalTest[] = [
  // ——— Les 12 paires crâniennes ———
  t(
    "nc-i",
    "I — Nerf olfactif",
    "neuro",
    "Anosmie : traumatisme crânien, méningiome olfactif, Parkinson, infection virale.",
    "Patient assis, yeux fermés.",
    "Chaque narine séparément.",
    [
      "Bouche une narine.",
      "Présente une odeur familière non irritante (café, menthe, savon) sous l'autre.",
      "Demande de l'identifier, puis compare les deux côtés.",
    ],
    "Anosmie unilatérale → lésion de la gouttière olfactive (méningiome, traumatisme de l'étage antérieur) ; bilatérale → rhinite, traumatisme, Parkinson, maladie d'Alzheimer, infection virale.",
    "Odeur perçue et reconnue des deux côtés.",
    "N'utilise pas d'ammoniaque ni de vinaigre : ils stimulent le trijumeau."
  ),
  t(
    "nc-ii",
    "II — Nerf optique",
    "neuro",
    "Baisse de vision, céphalées (HTIC), AVC, névrite optique.",
    "Patient assis face à l'examinateur, à 1 m.",
    "Chaque œil séparément.",
    [
      "Acuité visuelle de chaque œil (échelle de Monoyer, ou compte des doigts).",
      "Champ visuel par confrontation (voir sa fiche).",
      "Réflexe photomoteur et fond d'œil (papille).",
    ],
    "Baisse d'acuité, scotome, amputation du champ visuel (hémianopsie latérale homonyme : lésion rétro-chiasmatique ; bitemporale : chiasma), œdème papillaire (HTIC), atrophie optique, déficit pupillaire afférent (Marcus Gunn).",
    "Acuité, champ visuel et papille normaux."
  ),
  t(
    "nc-iii",
    "III — Nerf oculomoteur",
    "neuro",
    "Diplopie, ptosis, mydriase : anévrisme de la communicante postérieure, engagement temporal, diabète.",
    "Patient assis, tête maintenue immobile par l'examinateur.",
    "Paupière supérieure, pupille, mouvements de l'œil en haut, en bas et en dedans.",
    [
      "Inspecte : ptosis ? position de l'œil au repos ? taille des pupilles ?",
      "Fais suivre ton doigt en « H » sans bouger la tête ; demande s'il voit double.",
      "Teste le réflexe photomoteur et la convergence.",
    ],
    "Paralysie complète : ptosis, œil en bas et en dehors, mydriase aréactive → compression (anévrisme, engagement temporal) : URGENCE. Paralysie avec pupille épargnée → atteinte micro-vasculaire (diabète, HTA).",
    "Motilité complète, pas de diplopie, pupilles égales et réactives."
  ),
  t(
    "nc-iv",
    "IV — Nerf trochléaire",
    "neuro",
    "Diplopie verticale, surtout après un traumatisme crânien.",
    "Patient assis, tête droite.",
    "Muscle oblique supérieur : il abaisse l'œil en adduction.",
    [
      "Fais regarder en dedans puis vers le bas (vers le nez et le sol).",
      "Demande si la diplopie augmente en lisant ou en descendant un escalier.",
      "Cherche une inclinaison compensatrice de la tête vers l'épaule opposée.",
    ],
    "Défaut d'abaissement de l'œil en adduction, diplopie verticale aggravée vers le bas, tête inclinée du côté sain → atteinte du IV (traumatisme crânien surtout).",
    "Abaissement normal, pas de diplopie."
  ),
  t(
    "nc-v",
    "V — Nerf trijumeau",
    "neuro",
    "Névralgie ou hypoesthésie faciale, lésion du tronc cérébral ou du sinus caverneux.",
    "Patient assis, yeux fermés.",
    "Trois territoires : V1 (front), V2 (pommette), V3 (menton) ; masséters et temporaux ; cornée.",
    [
      "Sensibilité au toucher (coton) et à la piqûre dans V1, V2 et V3, de façon comparative.",
      "Motricité : fais serrer les dents (palpe masséters et temporaux), puis ouvrir la bouche contre résistance.",
      "Réflexe cornéen : effleure la cornée avec un coton, le patient regardant de l'autre côté.",
    ],
    "Hypoesthésie dans un territoire, réflexe cornéen aboli (signe précoce du neurinome de l'acoustique, du sinus caverneux), mâchoire déviée du côté paralysé à l'ouverture.",
    "Sensibilité symétrique, réflexe cornéen présent (clignement des deux yeux), mastication normale."
  ),
  t(
    "nc-vi",
    "VI — Nerf abducens",
    "neuro",
    "Diplopie horizontale ; HTIC (atteinte non localisatrice).",
    "Patient assis, tête immobile.",
    "Muscle droit latéral : il porte l'œil en dehors.",
    [
      "Fais regarder latéralement de chaque côté.",
      "Vérifie que l'œil atteint l'angle externe.",
      "Demande si la diplopie horizontale augmente en regardant du côté atteint.",
    ],
    "Défaut d'abduction, œil dévié en dedans, diplopie horizontale maximale du côté atteint → HTIC (faux signe de localisation), sinus caverneux, diabète.",
    "Abduction complète des deux yeux."
  ),
  t(
    "nc-vii",
    "VII — Nerf facial",
    "neuro",
    "Paralysie faciale : idiopathique (Bell), AVC, otite, zona auriculaire, fracture du rocher.",
    "Patient assis, face à l'examinateur.",
    "Front, paupières, sillon naso-génien, commissure labiale.",
    [
      "Au repos : asymétrie, sillon naso-génien effacé, commissure abaissée ?",
      "Fais plisser le front, fermer fort les yeux, gonfler les joues, montrer les dents, siffler.",
      "Demande le goût (deux tiers antérieurs de la langue) et une gêne aux bruits (hyperacousie).",
    ],
    "Paralysie périphérique : tout l'hémivisage, front compris ; à la fermeture, l'œil remonte (signe de Charles Bell) → Bell, zona, otite, fracture du rocher. Paralysie centrale : moitié inférieure seule, front respecté → AVC, tumeur.",
    "Mimique symétrique."
  ),
  t(
    "nc-viii",
    "VIII — Nerf vestibulo-cochléaire",
    "neuro",
    "Hypoacousie, acouphènes, vertiges.",
    "Patient assis, après une otoscopie.",
    "Les deux oreilles ; les yeux (nystagmus).",
    [
      "Audition : voix chuchotée à 60 cm, frottement des doigts à chaque oreille.",
      "Weber et Rinne au diapason (voir leurs fiches).",
      "Vestibule : nystagmus spontané, Romberg, marche ; Dix-Hallpike si le vertige est positionnel.",
    ],
    "Surdité de perception (neurinome, presbyacousie, ototoxicité) ou de transmission. Syndrome vestibulaire périphérique harmonieux : nystagmus horizonto-rotatoire, déviations du côté atteint. Nystagmus vertical ou changeant de sens → origine centrale.",
    "Audition symétrique, pas de nystagmus, équilibre normal."
  ),
  t(
    "nc-ix",
    "IX — Nerf glossopharyngien",
    "neuro",
    "Troubles de la déglutition, AVC du tronc cérébral, tumeur du trou déchiré postérieur.",
    "Patient assis, bouche ouverte, lampe.",
    "Paroi postérieure du pharynx, tiers postérieur de la langue.",
    [
      "Touche la paroi pharyngée avec un abaisse-langue, de chaque côté (réflexe nauséeux).",
      "Observe la paroi pharyngée pendant le réflexe.",
      "Demande des fausses routes, surtout aux solides.",
    ],
    "Réflexe nauséeux aboli d'un côté, paroi pharyngée attirée vers le côté sain (signe du rideau) → atteinte IX-X : syndrome de Wallenberg, tumeur du trou déchiré postérieur.",
    "Réflexe nauséeux présent et symétrique."
  ),
  t(
    "nc-x",
    "X — Nerf vague",
    "neuro",
    "Dysphonie, dysphagie, fausses routes : AVC du tronc, SLA, chirurgie thyroïdienne.",
    "Patient assis, bouche ouverte.",
    "Luette, voile du palais.",
    [
      "Fais dire « Aaah » : observe l'élévation du voile et la position de la luette.",
      "Écoute la voix (bitonale, nasonnée) et la toux.",
      "Fais boire une gorgée d'eau : fausse route ? reflux par le nez ?",
    ],
    "Voile qui ne s'élève pas d'un côté, luette déviée vers le côté sain, voix bitonale (paralysie récurrentielle), fausses routes → atteinte du X : Wallenberg, nerf récurrent après thyroïdectomie, tumeur médiastinale.",
    "Voile symétrique, luette médiane, voix et déglutition normales."
  ),
  t(
    "nc-xi",
    "XI — Nerf spinal (accessoire)",
    "neuro",
    "Après un curage ganglionnaire cervical ; épaule tombante ; torticolis.",
    "Patient assis ; examinateur derrière puis devant.",
    "Sterno-cléido-mastoïdien (SCM), trapèze.",
    [
      "Demande de tourner la tête contre ta main et palpe le SCM opposé.",
      "Demande de hausser les épaules contre résistance.",
      "Compare la force et la trophicité des deux côtés.",
    ],
    "Rotation de la tête vers le côté sain faible (SCM), épaule tombante, haussement d'épaule faible (trapèze) → lésion du XI (curage cervical, trou déchiré postérieur).",
    "Force symétrique."
  ),
  t(
    "nc-xii",
    "XII — Nerf hypoglosse",
    "neuro",
    "Dysarthrie, troubles de la déglutition, SLA.",
    "Patient assis, bouche ouverte.",
    "La langue, au repos dans la bouche puis tirée.",
    [
      "Observe la langue au repos : atrophie, fasciculations ?",
      "Fais tirer la langue : est-elle déviée ?",
      "Fais pousser la joue avec la langue contre ton doigt, de chaque côté.",
    ],
    "Langue déviée VERS le côté atteint quand elle est tirée, hémi-atrophie avec fasciculations → lésion périphérique du XII ; fasciculations bilatérales → SLA.",
    "Langue médiane, force symétrique, sans fasciculation."
  ),

  // ——— Motricité ———
  t(
    "mrc",
    "Testing musculaire MRC (0 à 5)",
    "neuro",
    "Quantifier un déficit moteur : AVC, neuropathie, compression médullaire, radiculopathie, myopathie.",
    "Patient installé selon le muscle testé ; l'examinateur stabilise le segment proximal.",
    "Muscle par muscle, en proximal et en distal (deltoïde, biceps, triceps, extenseurs du poignet, psoas, quadriceps, releveurs du pied, triceps sural), toujours comparé au côté opposé.",
    [
      "Demande le mouvement contre la pesanteur.",
      "Oppose ensuite une résistance croissante.",
      "Cote de 0 à 5 et note la topographie du déficit.",
    ],
    "0 aucune contraction · 1 contraction sans mouvement · 2 mouvement sans pesanteur · 3 contre la pesanteur · 4 contre une résistance partielle · 5 force normale. Déficit hémicorporel → lésion centrale ; distal et symétrique → polyneuropathie ; proximal → myopathie, myasthénie ; dans un territoire → racine ou tronc nerveux.",
    "Force cotée 5/5 partout."
  ),
  t(
    "barre",
    "Manœuvre de Barré",
    "neuro",
    "Dépister un déficit moteur discret (syndrome pyramidal débutant).",
    "Membres inférieurs : décubitus ventral, jambes fléchies à 90° sur les cuisses. Membres supérieurs : bras tendus en avant, paumes vers le haut, yeux fermés.",
    "Les deux jambes (ou les deux bras) côte à côte, à la même hauteur.",
    [
      "Installe la position et demande de la tenir 20 à 30 s (yeux fermés pour les bras).",
      "Observe une chute progressive ou une oscillation d'un côté.",
      "Compare les deux côtés.",
    ],
    "Chute progressive de la jambe, ou chute avec pronation du bras, du côté déficitaire → déficit moteur discret, syndrome pyramidal (AVC, tumeur, compression médullaire).",
    "Position tenue symétriquement, sans chute."
  ),
  t(
    "mingazzini",
    "Manœuvre de Mingazzini",
    "neuro",
    "Déficit moteur discret des membres inférieurs, surtout proximal (patient qui ne peut se mettre sur le ventre).",
    "Décubitus dorsal, cuisses fléchies à 90° sur le bassin, jambes à 90° sur les cuisses (horizontales).",
    "Genoux et talons au même niveau.",
    [
      "Place les deux membres inférieurs en position, puis lâche-les.",
      "Demande de tenir 20 à 30 s.",
      "Observe une chute progressive de la cuisse ou de la jambe.",
    ],
    "Chute progressive du côté déficitaire → déficit moteur (atteinte pyramidale, AVC, compression médullaire).",
    "Position tenue symétriquement."
  ),

  // ——— Réflexes ostéo-tendineux ———
  t(
    "rot-bicipital",
    "Réflexe bicipital (C5-C6)",
    "neuro",
    ROT,
    "Avant-bras en demi-flexion et demi-pronation, posé relâché sur l'avant-bras de l'examinateur.",
    "Tendon du biceps au pli du coude.",
    ["Place ton pouce sur le tendon du biceps.", "Percute ton pouce avec le marteau.", "Observe la flexion du coude et compare."],
    "Aboli ou diminué → atteinte de la racine C5-C6 ou neuropathie ; vif, diffusé, polycinétique → syndrome pyramidal (lésion au-dessus de C5).",
    "Flexion du coude d'amplitude normale, symétrique."
  ),
  t(
    "rot-styloradial",
    "Réflexe stylo-radial (C5-C6)",
    "neuro",
    ROT,
    "Avant-bras demi-fléchi, pouce vers le haut, reposant dans la main de l'examinateur.",
    "Bord externe du radius, 3 à 5 cm au-dessus du poignet (styloïde radiale).",
    ["Relâche l'avant-bras du patient dans ta main.", "Percute la styloïde radiale.", "Observe la flexion du coude (muscle brachio-radial)."],
    "Aboli → racine C6 ; inversé (flexion des doigts sans flexion du coude) → lésion médullaire en C5-C6 (myélopathie cervicarthrosique) ; vif → syndrome pyramidal.",
    "Flexion du coude symétrique."
  ),
  t(
    "rot-tricipital",
    "Réflexe tricipital (C7)",
    "neuro",
    ROT,
    "Bras en abduction soutenu par l'examinateur, coude à 90°, avant-bras pendant.",
    "Tendon du triceps, 2 cm au-dessus de l'olécrâne.",
    ["Soutiens le bras du patient, avant-bras pendant.", "Percute le tendon tricipital.", "Observe l'extension du coude."],
    "Aboli → racine C7 (névralgie cervico-brachiale C7) ; vif → syndrome pyramidal.",
    "Extension du coude symétrique."
  ),
  t(
    "rot-rotulien",
    "Réflexe rotulien (L4)",
    "neuro",
    ROT,
    "Assis jambes pendantes, ou couché, le genou soulevé en légère flexion par l'avant-bras de l'examinateur.",
    "Tendon rotulien, entre la pointe de la rotule et la tubérosité tibiale.",
    [
      "Installe le genou relâché en légère flexion.",
      "Percute le tendon rotulien.",
      "Observe l'extension du genou ; s'il est absent, renforce par la manœuvre de Jendrassik (le patient tire sur ses doigts crochetés).",
    ],
    "Aboli → racine L4 (cruralgie), neuropathie (diabète) ; vif, polycinétique, diffusé, avec clonus de la rotule → syndrome pyramidal.",
    "Extension du genou symétrique."
  ),
  t(
    "rot-achilleen",
    "Réflexe achilléen (S1)",
    "neuro",
    ROT,
    "À genoux sur une chaise, pieds dans le vide ; ou couché, jambe fléchie en rotation externe, pied en légère flexion dorsale.",
    "Tendon d'Achille, 3 à 4 cm au-dessus du calcanéum.",
    ["Installe le patient à genoux sur le bord d'une chaise.", "Percute le tendon d'Achille.", "Observe la flexion plantaire et cherche un clonus du pied."],
    "Aboli → sciatique S1, polyneuropathie (diabète, alcool), sujet âgé ; vif avec clonus inépuisable → syndrome pyramidal ; décontraction lente → hypothyroïdie.",
    "Flexion plantaire symétrique."
  ),

  // ——— Réflexes cutanés et signes pyramidaux ———
  t(
    "babinski",
    "Signe de Babinski (réflexe cutané plantaire)",
    "neuro",
    "Rechercher un syndrome pyramidal.",
    "Décubitus dorsal, membre inférieur détendu, en légère flexion.",
    "Bord externe de la plante, du talon vers la base du 5e orteil, puis en dedans sous les métatarsiens.",
    [
      "Prends une pointe mousse (clé, extrémité du marteau).",
      "Stimule lentement le bord externe de la plante, du talon vers les orteils, puis en dedans.",
      "Observe le premier mouvement du gros orteil.",
    ],
    "Extension lente et majestueuse du gros orteil (± écartement des orteils en éventail) → atteinte du faisceau pyramidal : AVC, compression médullaire, SEP, tumeur. Normal chez le nourrisson avant la marche.",
    "Flexion des orteils → réponse normale ; aucune réponse → indifférent."
  ),
  t(
    "hoffmann",
    "Signe de Hoffmann",
    "neuro",
    "Syndrome pyramidal aux membres supérieurs (myélopathie cervicale).",
    "Main du patient relâchée, poignet légèrement en extension ; l'examinateur tient le majeur.",
    "Dernière phalange du majeur.",
    [
      "Tiens le majeur du patient entre ton index et ton majeur.",
      "D'un coup sec du pouce, fais une chiquenaude sur l'ongle (flexion brusque de la phalange distale).",
      "Observe le pouce et l'index.",
    ],
    "Flexion-adduction du pouce et flexion de l'index → hyperréflexie : syndrome pyramidal au-dessus de C6 (myélopathie cervicarthrosique, SEP). Bilatéral et isolé, il peut être constitutionnel chez un sujet aux réflexes vifs.",
    "Aucun mouvement."
  ),
  t(
    "cutanes-abdominaux",
    "Réflexes cutanés abdominaux",
    "neuro",
    "Syndrome pyramidal ; niveau d'une lésion médullaire (T7 à T12).",
    "Décubitus dorsal, abdomen relâché, genoux légèrement fléchis.",
    "Trois étages de chaque côté : sus-ombilical (T7-T8), ombilical (T9-T10), sous-ombilical (T11-T12).",
    [
      "Avec une pointe mousse, stimule rapidement la peau de dehors en dedans, vers l'ombilic.",
      "Teste les trois étages de chaque côté.",
      "Observe la contraction et la déviation de l'ombilic vers le côté stimulé.",
    ],
    "Aboli d'un côté → syndrome pyramidal du même côté ; aboli sous un étage → niveau médullaire ; aboli tôt dans la SEP. Souvent absent chez l'obèse, la multipare, après une chirurgie abdominale (non interprétable).",
    "Contraction présente et symétrique aux trois étages."
  ),

  // ——— Coordination (cervelet) ———
  t(
    "doigt-nez",
    "Épreuve doigt-nez",
    "neuro",
    "Syndrome cérébelleux (dysmétrie) ou ataxie proprioceptive.",
    "Patient assis ou debout, bras en abduction, index tendu.",
    "Le bout du nez du patient (ou le doigt de l'examinateur).",
    [
      "Demande de toucher le bout du nez avec l'index, le bras partant de l'extension latérale.",
      "Répète plusieurs fois, yeux ouverts puis fermés.",
      "Observe la trajectoire et l'arrivée sur la cible.",
    ],
    "Dysmétrie (dépasse la cible), tremblement intentionnel à l'approche, décomposition du geste → syndrome cérébelleux du même côté (AVC cérébelleux, SEP, alcool). Trouble seulement yeux fermés → ataxie proprioceptive.",
    "Geste précis et fluide."
  ),
  t(
    "talon-genou",
    "Épreuve talon-genou",
    "neuro",
    "Syndrome cérébelleux du membre inférieur.",
    "Décubitus dorsal.",
    "Genou opposé, crête tibiale.",
    [
      "Demande de poser le talon sur le genou opposé.",
      "Puis de le faire glisser le long de la crête du tibia jusqu'à la cheville.",
      "Répète yeux ouverts puis fermés.",
    ],
    "Talon qui dépasse le genou, oscille, glisse en zigzag → syndrome cérébelleux du même côté ; trouble seulement yeux fermés → ataxie proprioceptive.",
    "Geste précis et régulier."
  ),
  t(
    "marionnettes",
    "Marionnettes (diadococinésie)",
    "neuro",
    "Syndrome cérébelleux.",
    "Patient assis, coudes fléchis à 90°, mains devant lui.",
    "Les deux mains en prono-supination.",
    [
      "Demande des mouvements rapides et alternés de prono-supination des deux mains.",
      "Ou de frapper alternativement la paume et le dos de la main sur la cuisse.",
      "Compare la vitesse et la régularité des deux côtés.",
    ],
    "Mouvements lents, irréguliers, désordonnés d'un côté (adiadococinésie) → syndrome cérébelleux du même côté. Lents mais réguliers → syndrome extrapyramidal ou déficit moteur.",
    "Mouvements rapides, réguliers et symétriques."
  ),
  t(
    "romberg",
    "Signe de Romberg",
    "neuro",
    "Trouble de l'équilibre : distinguer ataxie proprioceptive, vestibulaire et cérébelleuse.",
    "Debout, pieds joints, bras le long du corps ; examinateur tout près, prêt à rattraper.",
    "Talons et pointes des pieds joints.",
    [
      "Demande de tenir debout pieds joints, yeux ouverts, 30 s.",
      "Fais fermer les yeux 30 s.",
      "Observe des oscillations ou une chute, et leur direction.",
    ],
    "Chute dès la fermeture des yeux, sans direction → Romberg positif : ataxie proprioceptive (cordons postérieurs : carence en B12, neuropathie, tabès). Déviation lente toujours du même côté, après une latence → syndrome vestibulaire (côté atteint). Instabilité déjà yeux ouverts, non aggravée → syndrome cérébelleux.",
    "Équilibre conservé yeux fermés."
  ),

  // ——— Radiculaire et méningé ———
  t(
    "lasegue",
    "Signe de Lasègue",
    "neuro",
    "Lombosciatique : souffrance de la racine L5 ou S1.",
    "Décubitus dorsal, jambes tendues.",
    "Talon ; angle entre la cuisse et le plan du lit.",
    [
      "Soulève lentement le membre inférieur tendu (genou en extension) par le talon.",
      "Arrête-toi à l'apparition de la douleur.",
      "Note l'angle et le trajet de la douleur ; teste aussi le côté sain.",
    ],
    "Douleur radiculaire reproduite dans la fesse, la cuisse et la jambe avant 60° → conflit disco-radiculaire (hernie L4-L5 ou L5-S1) ; note l'angle (« Lasègue à 30° »). Lasègue croisé (douleur du côté malade en levant la jambe saine) → très évocateur de hernie discale.",
    "Élévation au-delà de 70° sans douleur radiculaire (une simple tension à l'arrière de la cuisse ne compte pas)."
  ),
  t(
    "leri",
    "Signe de Léri (Lasègue inversé)",
    "neuro",
    "Cruralgie : souffrance de la racine L3 ou L4.",
    "Décubitus ventral.",
    "Face antérieure de la cuisse.",
    [
      "Patient à plat ventre.",
      "Fléchis passivement le genou (talon vers la fesse), puis étends la hanche si besoin.",
      "Demande où apparaît la douleur.",
    ],
    "Douleur de la face antérieure de la cuisse sur le trajet crural → cruralgie (hernie L3-L4 ou L2-L3), atteinte diabétique, hématome du psoas sous anticoagulants.",
    "Pas de douleur crurale."
  ),
  t(
    "kernig",
    "Signe de Kernig",
    "neuro",
    "Syndrome méningé : méningite, hémorragie méningée.",
    "Décubitus dorsal (ou assis jambes tendues).",
    "Hanche et genou.",
    [
      "Fléchis la cuisse à 90° sur le bassin.",
      "Essaie d'étendre la jambe sur la cuisse.",
      "Variante : fais asseoir le patient jambes tendues et observe une flexion des genoux.",
    ],
    "Résistance douloureuse à l'extension du genou, ou flexion des genoux à l'assise → raideur méningée : méningite, hémorragie méningée. URGENCE : imagerie si signes de localisation, ponction lombaire, antibiotiques sans retard si méningite purulente suspectée.",
    "Extension complète et indolore."
  ),
  t(
    "brudzinski",
    "Signe de Brudzinski",
    "neuro",
    "Syndrome méningé.",
    "Décubitus dorsal, membres inférieurs tendus.",
    "Nuque ; hanches et genoux.",
    [
      "Place une main derrière la nuque, l'autre sur le thorax.",
      "Fléchis passivement la nuque (menton vers le sternum).",
      "Observe les membres inférieurs.",
    ],
    "Flexion involontaire des hanches et des genoux à la flexion de la nuque → syndrome méningé.",
    "Pas de flexion des membres inférieurs."
  ),

  // ——— Scores ———
  t(
    "glasgow",
    "Score de Glasgow",
    "neuro",
    "Évaluer et suivre la conscience : traumatisme crânien, coma, AVC, intoxication.",
    "Patient allongé ; stimulation à la voix, puis douloureuse (pression du lit unguéal, du trapèze ou sus-orbitaire).",
    "Trois réponses : yeux (Y), verbale (V), motrice (M).",
    [
      "Y : spontanée 4 · à la voix 3 · à la douleur 2 · aucune 1.",
      "V : orientée 5 · confuse 4 · mots inappropriés 3 · sons incompréhensibles 2 · aucune 1.",
      "M : obéit 6 · localise 5 · évitement 4 · flexion stéréotypée (décortication) 3 · extension (décérébration) 2 · aucune 1 ; note aussi les pupilles.",
    ],
    "Score de 3 à 15 : 13–14 léger · 9–12 modéré · ≤ 8 coma grave → protéger les voies aériennes (intubation). Une perte de 2 points ou plus = aggravation : imagerie en urgence.",
    "15/15 = conscience normale."
  ),
  t(
    "nihss",
    "Score NIHSS",
    "neuro",
    "Mesurer la sévérité d'un AVC aigu, poser l'indication de thrombolyse ou de thrombectomie, suivre l'évolution.",
    "Patient allongé ou assis ; cotation en moins de 10 min.",
    "11 items, de la conscience à l'extinction (négligence).",
    [
      "Conscience (vigilance, questions, ordres), oculomotricité, champ visuel, paralysie faciale.",
      "Motricité de chaque bras (10 s) et de chaque jambe (5 s), ataxie, sensibilité.",
      "Langage (aphasie), dysarthrie, extinction ou négligence ; additionne les points.",
    ],
    "Score de 0 à 42 : 1–4 AVC mineur · 5–15 modéré · 16–20 modéré à sévère · > 20 sévère. Il guide la thrombolyse (dans les 4 h 30) et la thrombectomie (occlusion proximale).",
    "0 = aucun déficit mesurable."
  ),
];
