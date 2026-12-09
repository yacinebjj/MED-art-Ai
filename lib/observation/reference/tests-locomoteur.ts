import { clinicalTest as t, type ClinicalTest } from "./types";

/** Orthopédie et rhumatologie : genou, épaule, poignet et main, rachis et bassin. */
export const LOCOMOTEUR_TESTS: readonly ClinicalTest[] = [
  // ——— Genou ———
  t(
    "lachman",
    "Test de Lachman",
    "genou",
    "Rupture du ligament croisé antérieur (LCA) après une torsion du genou.",
    "Décubitus dorsal, genou fléchi à 20–30°, muscles relâchés ; examinateur du côté atteint.",
    "Une main tient l'extrémité inférieure de la cuisse, l'autre l'extrémité supérieure du tibia, pouce sur la tubérosité tibiale.",
    [
      "Fléchis le genou à 20–30° (sur ta cuisse ou un coussin).",
      "Stabilise le fémur d'une main.",
      "Tire le tibia vers l'avant d'un coup sec de l'autre main ; apprécie le déplacement et l'arrêt, compare au côté sain.",
    ],
    "Translation antérieure du tibia avec arrêt mou ou retardé → rupture du LCA (le test le plus sensible, même en aigu).",
    "Arrêt dur et immédiat → LCA intact."
  ),
  t(
    "tiroir-anterieur",
    "Tiroir antérieur (genou à 90°)",
    "genou",
    "Rupture du LCA (moins sensible que le Lachman en aigu).",
    "Décubitus dorsal, hanche à 45°, genou à 90°, pied à plat ; l'examinateur s'assoit sur le pied.",
    "Les deux mains autour de l'extrémité supérieure du tibia, pouces sur l'interligne articulaire.",
    [
      "Assieds-toi sur le pied du patient pour le fixer.",
      "Vérifie que les ischio-jambiers sont relâchés.",
      "Tire le tibia vers l'avant, en rotation neutre, puis interne et externe ; compare au côté sain.",
    ],
    "Translation antérieure du tibia nettement plus grande que du côté sain → rupture du LCA ; positif en rotation externe → lésion périphérique interne associée.",
    "Pas de translation, arrêt dur."
  ),
  t(
    "tiroir-posterieur",
    "Tiroir postérieur",
    "genou",
    "Rupture du ligament croisé postérieur (LCP) : choc « tableau de bord », chute sur le genou fléchi.",
    "Même position : genou à 90°, pied fixé.",
    "Profil des tubérosités tibiales des deux genoux fléchis.",
    [
      "Regarde de profil les deux genoux fléchis à 90° : la tubérosité tibiale est-elle « avalée » ?",
      "Pousse le tibia vers l'arrière.",
      "Apprécie la translation postérieure et l'arrêt.",
    ],
    "Recul postérieur du tibia, tubérosité tibiale avalée → rupture du LCP.",
    "Pas de recul postérieur."
  ),
  t(
    "ressaut",
    "Ressaut rotatoire (pivot shift, Macintosh)",
    "genou",
    "Instabilité rotatoire antéro-latérale par rupture du LCA (test très spécifique).",
    "Décubitus dorsal, patient bien relâché.",
    "Une main tient le pied en rotation interne, l'autre appuie sur la face externe de la jambe (valgus).",
    [
      "Genou en extension : rotation interne du tibia et valgus.",
      "Fléchis progressivement le genou.",
      "Sens et observe le ressaut vers 20–40° de flexion.",
    ],
    "Ressaut : le plateau tibial externe, subluxé en avant, se réduit brutalement vers 30° de flexion → rupture du LCA ; le patient reconnaît souvent sa sensation de dérobement.",
    "Flexion fluide, sans ressaut."
  ),
  t(
    "mcmurray",
    "Test de McMurray",
    "genou",
    "Lésion méniscale : douleur de l'interligne, blocages, épanchements à répétition.",
    "Décubitus dorsal, genou en flexion maximale.",
    "Une main sur l'interligne articulaire, l'autre tient le pied.",
    [
      "Fléchis complètement le genou.",
      "Ménisque interne : rotation externe du pied et valgus, puis étends lentement le genou.",
      "Ménisque externe : rotation interne et varus, puis étends.",
    ],
    "Claquement douloureux perçu sur l'interligne → lésion méniscale (interne en rotation externe, externe en rotation interne).",
    "Ni claquement ni douleur."
  ),
  t(
    "appley",
    "Test d'Appley (grinding test)",
    "genou",
    "Distinguer une lésion méniscale d'une lésion ligamentaire.",
    "Décubitus ventral, genou fléchi à 90° ; l'examinateur fixe la cuisse avec son genou.",
    "Talon et plante du pied.",
    [
      "Fixe la cuisse du patient contre la table.",
      "Compression : appuie sur le talon vers la table en imprimant des rotations interne et externe.",
      "Distraction : tire le pied vers le haut avec les mêmes rotations.",
    ],
    "Douleur en compression-rotation → lésion méniscale ; douleur en distraction-rotation → lésion ligamentaire (collatéraux).",
    "Aucune douleur."
  ),
  t(
    "choc-rotulien",
    "Choc rotulien",
    "genou",
    "Épanchement intra-articulaire du genou (hydarthrose, hémarthrose).",
    "Décubitus dorsal, genou en extension, quadriceps relâché.",
    "Cul-de-sac sous-quadricipital (au-dessus de la rotule), rotule.",
    [
      "Chasse le liquide du cul-de-sac sous-quadricipital avec la paume, placée au-dessus de la rotule et appuyée vers le bas.",
      "De l'autre main, appuie d'un coup sec de l'index sur la rotule vers la trochlée.",
      "Sens le choc de la rotule contre le fémur.",
    ],
    "La rotule s'enfonce, heurte la trochlée puis remonte → épanchement abondant : hémarthrose (LCA, fracture), hydarthrose (arthrose, arthrite, chondrocalcinose) → ponction.",
    "Rotule fixe, sans choc (un petit épanchement reste possible : cherche le bombement)."
  ),
  t(
    "rabot",
    "Signe du rabot",
    "genou",
    "Chondropathie fémoro-patellaire (syndrome rotulien, arthrose fémoro-patellaire).",
    "Décubitus dorsal, genou en extension, quadriceps relâché.",
    "La rotule.",
    [
      "Appuie la rotule contre la trochlée avec la paume.",
      "Fais-la glisser de haut en bas et latéralement, comme un rabot.",
      "Demande s'il a mal ; sens des crépitations.",
    ],
    "Douleur, avec ou sans crépitations → chondropathie fémoro-patellaire.",
    "Glissement indolore."
  ),
  t(
    "varus-valgus",
    "Varus et valgus forcés",
    "genou",
    "Lésion des ligaments collatéraux médial (LCM) ou latéral (LCL).",
    "Décubitus dorsal, genou à 20–30° de flexion, puis en extension complète.",
    "Une main sur la face externe (valgus) ou interne (varus) du genou, l'autre tient la cheville.",
    [
      "Genou à 30° : force le valgus, puis le varus.",
      "Recommence en extension complète.",
      "Apprécie le bâillement de l'interligne et la douleur.",
    ],
    "Valgus douloureux ou bâillement interne → lésion du LCM ; varus → lésion du LCL. Laxité en extension complète → lésion associée du pivot central : lésion grave.",
    "Pas de bâillement, arrêt dur."
  ),

  // ——— Épaule ———
  t(
    "neer",
    "Test de Neer",
    "epaule",
    "Conflit sous-acromial (tendinopathie de la coiffe des rotateurs).",
    "Patient assis ou debout ; examinateur derrière lui.",
    "Une main bloque l'omoplate, l'autre tient le bras.",
    [
      "Bloque l'omoplate d'une main.",
      "Élève passivement le bras tendu vers l'avant, en rotation interne (pouce vers le bas).",
      "Monte jusqu'à l'élévation maximale.",
    ],
    "Douleur de l'épaule entre 70° et 120° d'élévation → conflit sous-acromial (supra-épineux).",
    "Élévation complète et indolore."
  ),
  t(
    "hawkins",
    "Test de Hawkins (Hawkins-Kennedy)",
    "epaule",
    "Conflit sous-acromial antéro-supérieur.",
    "Patient assis ou debout.",
    "Bras à 90° d'antépulsion, coude fléchi à 90°.",
    [
      "Place le bras à 90° d'antépulsion, coude fléchi à 90°.",
      "Stabilise le coude.",
      "Imprime une rotation interne brusque (avant-bras vers le bas).",
    ],
    "Douleur antérieure de l'épaule → conflit antéro-supérieur (supra-épineux, bourse sous-acromiale).",
    "Indolore."
  ),
  t(
    "yocum",
    "Test de Yocum",
    "epaule",
    "Conflit antéro-interne (sous le ligament acromio-coracoïdien et l'articulation acromio-claviculaire).",
    "Patient assis ou debout.",
    "Main du patient posée sur l'épaule opposée.",
    [
      "Demande de poser la main sur l'épaule opposée.",
      "Demande d'élever le coude vers l'avant contre ta résistance, sans hausser l'épaule.",
      "Note la douleur.",
    ],
    "Douleur → conflit antéro-interne (tendinopathie du supra-épineux).",
    "Indolore."
  ),
  t(
    "jobe",
    "Test de Jobe",
    "epaule",
    "Tendinopathie ou rupture du supra-épineux.",
    "Debout ou assis ; examinateur face au patient.",
    "Bras à 90° d'abduction dans le plan de l'omoplate (30° vers l'avant), coudes tendus, pouces vers le sol.",
    [
      "Place les deux bras en position, pouces vers le sol.",
      "Appuie sur les avant-bras vers le bas en demandant de résister.",
      "Compare la force et la douleur des deux côtés.",
    ],
    "Douleur seule → tendinopathie du supra-épineux ; bras qui cède, impossibilité de résister → rupture du supra-épineux.",
    "Résistance normale et indolore."
  ),
  t(
    "palm-up",
    "Palm-up test",
    "epaule",
    "Tendinopathie du chef long du biceps.",
    "Debout ou assis.",
    "Bras tendu vers l'avant à 90°, paume vers le haut.",
    ["Place le bras tendu en avant, paume vers le haut.", "Appuie sur l'avant-bras vers le bas.", "Demande de résister."],
    "Douleur antérieure de l'épaule, dans la gouttière bicipitale → tendinopathie du long biceps.",
    "Indolore."
  ),
  t(
    "patte",
    "Test de Patte",
    "epaule",
    "Lésion de l'infra-épineux (rotateur externe).",
    "Assis ou debout.",
    "Bras à 90° d'abduction, coude à 90°, main vers le haut.",
    [
      "Place le bras à 90° d'abduction, coude fléchi à 90°.",
      "Demande une rotation externe (main vers l'arrière) contre ta résistance.",
      "Compare les deux côtés.",
    ],
    "Douleur → tendinopathie de l'infra-épineux ; faiblesse ou impossibilité → rupture de l'infra-épineux.",
    "Rotation externe forte et indolore."
  ),
  t(
    "gerber",
    "Test de Gerber (lift-off)",
    "epaule",
    "Lésion du sous-scapulaire (rotateur interne).",
    "Debout ou assis.",
    "Dos de la main posé dans le bas du dos (région lombaire).",
    [
      "Demande de placer le dos de la main dans le bas du dos.",
      "Demande de décoller la main du dos, vers l'arrière.",
      "Oppose une résistance.",
    ],
    "Impossible de décoller la main, ou faiblesse → rupture du sous-scapulaire ; douleur seule → tendinopathie. Si la rotation interne est trop douloureuse, fais le belly-press test.",
    "Décollement franc contre résistance."
  ),
  t(
    "apprehension",
    "Tiroir et test d'appréhension de l'épaule",
    "epaule",
    "Instabilité antérieure de l'épaule (luxations récidivantes).",
    "Décubitus dorsal ou assis ; examinateur derrière.",
    "Tête humérale ; bras à 90° d'abduction et en rotation externe.",
    [
      "Tiroir : stabilise l'omoplate, saisis la tête humérale et translate-la en avant puis en arrière.",
      "Appréhension : bras à 90° d'abduction, coude à 90°, porte-le progressivement en rotation externe en poussant la tête humérale vers l'avant.",
      "Recentrage : appuie la tête humérale vers l'arrière ; l'appréhension disparaît-elle ?",
    ],
    "Crainte d'une luxation (contraction de défense) en abduction-rotation externe, soulagée par le recentrage → instabilité antérieure ; translation excessive au tiroir → laxité.",
    "Pas d'appréhension, translation symétrique."
  ),

  // ——— Poignet et main ———
  t(
    "phalen",
    "Test de Phalen",
    "main",
    "Syndrome du canal carpien (compression du nerf médian).",
    "Patient assis, coudes sur la table.",
    "Poignets en flexion maximale, dos des mains l'un contre l'autre.",
    [
      "Demande de mettre le dos des mains l'un contre l'autre, poignets en flexion maximale.",
      "Fais tenir 60 s.",
      "Demande où apparaissent les fourmillements.",
    ],
    "Paresthésies en moins de 60 s dans le territoire du médian (pouce, index, majeur, moitié externe de l'annulaire) → syndrome du canal carpien.",
    "Aucune paresthésie en 1 min."
  ),
  t(
    "tinel",
    "Signe de Tinel",
    "main",
    "Canal carpien (au poignet), nerf ulnaire (au coude), repousse d'un nerf lésé.",
    "Poignet en légère extension, paume vers le haut.",
    "Pli de flexion du poignet, entre les tendons du grand et du petit palmaire (canal carpien).",
    [
      "Repère le trajet du nerf médian au poignet.",
      "Percute-le du doigt ou du marteau, 4 à 6 fois.",
      "Demande s'il ressent une décharge électrique, et où.",
    ],
    "Décharge irradiant dans les doigts du médian → compression du nerf médian (canal carpien) ; au coude (gouttière épitrochléo-olécrânienne) → nerf ulnaire.",
    "Aucune décharge."
  ),
  t(
    "finkelstein",
    "Test de Finkelstein",
    "main",
    "Ténosynovite de De Quervain (long abducteur et court extenseur du pouce).",
    "Patient assis, avant-bras en position neutre.",
    "Styloïde radiale.",
    [
      "Demande de fermer le poing sur le pouce (pouce dans la paume).",
      "Imprime une inclinaison du poignet vers le bord ulnaire (cubital).",
      "Note la douleur.",
    ],
    "Douleur vive à la styloïde radiale → ténosynovite de De Quervain (mère d'un nourrisson, gestes répétés).",
    "Indolore (une gêne modérée des deux côtés est normale).",
    "Le test d'Allen (perméabilité de l'arcade palmaire) se trouve dans les tests cardio-vasculaires."
  ),

  // ——— Rachis et bassin ———
  t(
    "schober",
    "Indice de Schober",
    "rachis",
    "Raideur du rachis lombaire : spondyloarthrite, lombalgie chronique.",
    "Debout, pieds joints, dos nu.",
    "Ligne des fossettes lombaires (épines iliaques postéro-supérieures) ≈ L5 ; un point à ce niveau et un autre 10 cm au-dessus.",
    [
      "Marque un point sur les épineuses au niveau des fossettes lombaires, puis un second 10 cm plus haut.",
      "Demande une flexion maximale du tronc, genoux tendus.",
      "Mesure la nouvelle distance entre les deux points.",
    ],
    "Distance en flexion < 14 cm (gain < 4 cm) → raideur lombaire : spondyloarthrite ankylosante, lombalgie, arthrose.",
    "La distance passe de 10 à 15 cm ou plus (Schober 10/15)."
  ),
  t(
    "doigts-sol",
    "Distance doigts-sol",
    "rachis",
    "Mobilité globale du rachis et des hanches ; suivi d'une lombalgie.",
    "Debout, pieds joints, genoux tendus.",
    "Extrémité du majeur ; le sol.",
    [
      "Demande de se pencher en avant au maximum, genoux tendus, bras pendants.",
      "Mesure la distance entre le bout du majeur et le sol.",
      "Note-la pour suivre l'évolution.",
    ],
    "Distance augmentée → raideur rachidienne (lombalgie aiguë, hernie discale avec contracture, spondyloarthrite) ou rétraction des ischio-jambiers : signe non spécifique.",
    "0 cm : le patient touche le sol (selon l'âge et la souplesse)."
  ),
  t(
    "sonnette",
    "Signe de la sonnette",
    "rachis",
    "Lombosciatique ou cruralgie : souffrance radiculaire.",
    "Debout ou à plat ventre, dos nu.",
    "2 cm en dehors des épineuses, en regard des espaces L4-L5 et L5-S1 (la ligne des crêtes iliaques passe par L4-L5).",
    [
      "Repère les espaces L4-L5 et L5-S1.",
      "Appuie fortement du pouce en para-vertébral, de chaque côté.",
      "Demande si la pression reproduit la douleur dans le membre.",
    ],
    "Douleur irradiant dans le membre à la pression → conflit disco-radiculaire à ce niveau (L4-L5 → racine L5 ; L5-S1 → racine S1).",
    "Pas d'irradiation (une douleur seulement locale n'est pas spécifique)."
  ),
  t(
    "faber",
    "Test de Patrick (FABER)",
    "rachis",
    "Atteinte de la hanche (coxarthrose) ou de l'articulation sacro-iliaque (sacro-iliite).",
    "Décubitus dorsal.",
    "Talon posé sur le genou opposé (jambe en « 4 ») ; épine iliaque antéro-supérieure opposée.",
    [
      "Place le talon du côté testé sur le genou opposé (Flexion, ABduction, Rotation Externe).",
      "Stabilise l'épine iliaque antéro-supérieure opposée d'une main.",
      "Appuie doucement sur le genou fléchi vers la table.",
    ],
    "Douleur de l'aine → atteinte de la hanche (coxarthrose, ostéonécrose) ; douleur fessière postérieure → sacro-iliite (spondyloarthrite) ; genou qui ne descend pas → raideur de hanche.",
    "Le genou descend vers la table, sans douleur."
  ),
  t(
    "gaenslen",
    "Test de Gaenslen",
    "rachis",
    "Atteinte sacro-iliaque.",
    "Décubitus dorsal au bord de la table, la fesse du côté testé dépassant légèrement.",
    "Hanche opposée fléchie contre la poitrine ; membre testé pendant hors de la table.",
    [
      "Fais tenir au patient son genou opposé fléchi contre la poitrine.",
      "Laisse pendre le membre testé hors de la table.",
      "Appuie sur la cuisse pendante vers le sol (hyperextension de la hanche).",
    ],
    "Douleur sacro-iliaque ou fessière du côté testé → sacro-iliite (spondyloarthrite, infection, post-partum).",
    "Indolore."
  ),
  t(
    "cisaillement-si",
    "Tests de provocation sacro-iliaque (cisaillement)",
    "rachis",
    "Sacro-iliite : lombo-fessalgie inflammatoire, spondyloarthrite.",
    "Décubitus ventral pour le cisaillement, dorsal pour l'écartement, latéral pour la compression.",
    "Sacrum ; épines iliaques antéro-supérieures ; aile iliaque.",
    [
      "Cisaillement : patient sur le ventre, appuie fermement du talon de la main sur le sacrum, vers la table.",
      "Écartement : patient sur le dos, appuie sur les deux épines iliaques antéro-supérieures, en dehors et en arrière.",
      "Compression : patient sur le côté, appuie sur l'aile iliaque vers le bas.",
    ],
    "Douleur fessière sacro-iliaque reproduite (3 tests positifs ou plus = sacro-iliite probable) → spondyloarthrite, sacro-iliite infectieuse ; après un traumatisme, pense à une fracture du bassin.",
    "Indolore."
  ),
];
