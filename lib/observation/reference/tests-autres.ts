import { clinicalTest as t, type ClinicalTest } from "./types";

/** Abdomen, rein et voies urinaires, endocrinologie, ORL, ophtalmologie, obstétrique, pédiatrie, urgences. */
export const AUTRES_TESTS: readonly ClinicalTest[] = [
  // ——— Abdomen et chirurgie digestive ———
  t(
    "murphy",
    "Signe de Murphy",
    "abdo",
    "Cholécystite aiguë.",
    "Décubitus dorsal, genoux fléchis ; examinateur à droite.",
    "Point cystique : croisement du rebord costal droit et du bord externe du muscle grand droit.",
    [
      "Place les doigts, recourbés, sous le rebord costal droit au point cystique.",
      "Demande une inspiration profonde.",
      "Observe si l'inspiration s'arrête net.",
    ],
    "Inspiration bloquée brutalement par la douleur (la vésicule descend contre les doigts) → cholécystite aiguë : échographie (paroi épaissie, calcul, Murphy échographique).",
    "Inspiration complète et indolore.",
    "Il peut manquer chez le sujet âgé ou diabétique."
  ),
  t(
    "mcburney",
    "Point de McBurney",
    "abdo",
    "Appendicite aiguë.",
    "Décubitus dorsal, genoux fléchis.",
    "Union du tiers externe et des deux tiers internes de la ligne qui va de l'ombilic à l'épine iliaque antéro-supérieure droite.",
    [
      "Commence la palpation loin de la douleur (fosse iliaque gauche), doucement.",
      "Termine par une pression progressive au point de McBurney.",
      "Note la douleur provoquée et la défense.",
    ],
    "Douleur provoquée, avec ou sans défense localisée de la fosse iliaque droite → appendicite aiguë (avec fièvre modérée, hyperleucocytose, CRP ; score d'Alvarado).",
    "Point indolore — n'élimine pas une appendicite rétro-cæcale ou pelvienne (fais le toucher rectal, le psoas, l'obturateur)."
  ),
  t(
    "blumberg",
    "Signe de Blumberg (douleur à la décompression)",
    "abdo",
    "Irritation péritonéale : appendicite, péritonite localisée.",
    "Décubitus dorsal, genoux fléchis.",
    "La zone douloureuse (souvent la fosse iliaque droite).",
    [
      "Enfonce lentement et profondément la main dans la paroi.",
      "Retire-la brusquement.",
      "Observe la douleur au relâchement.",
    ],
    "Douleur vive au relâchement brusque, plus forte qu'à la pression → irritation péritonéale : appendicite, péritonite.",
    "Pas de douleur au relâchement."
  ),
  t(
    "rovsing",
    "Signe de Rovsing",
    "abdo",
    "Appendicite aiguë.",
    "Décubitus dorsal.",
    "Fosse iliaque gauche, cadre colique gauche.",
    [
      "Appuie profondément en fosse iliaque gauche.",
      "Remonte en refoulant le contenu du côlon vers le cæcum, le long du cadre colique.",
      "Demande où il a mal.",
    ],
    "Douleur ressentie en fosse iliaque droite → appendicite aiguë (distension du cæcum).",
    "Pas de douleur à droite."
  ),
  t(
    "psoas",
    "Signe du psoas",
    "abdo",
    "Appendicite rétro-cæcale, abcès ou hématome du psoas.",
    "Décubitus dorsal, ou latéral gauche pour tester à droite.",
    "Hanche droite.",
    [
      "Sur le dos : demande de lever la jambe droite tendue contre ta main posée sur la cuisse.",
      "Ou, couché sur le côté gauche : étends passivement la hanche droite.",
      "Note une douleur de la fosse iliaque droite.",
    ],
    "Douleur de la fosse iliaque droite, ou flexion antalgique de la hanche (psoïtis) → appendicite rétro-cæcale, abcès du psoas (spondylodiscite, Crohn), hématome du psoas sous anticoagulants.",
    "Indolore."
  ),
  t(
    "obturateur",
    "Signe de l'obturateur",
    "abdo",
    "Appendicite pelvienne, abcès pelvien.",
    "Décubitus dorsal.",
    "Hanche et genou droits fléchis à 90°.",
    [
      "Fléchis la hanche et le genou droits à 90°.",
      "Imprime une rotation interne de la hanche (le pied part vers l'extérieur).",
      "Note une douleur hypogastrique.",
    ],
    "Douleur hypogastrique ou pelvienne droite → appendicite pelvienne, abcès pelvien (irritation du muscle obturateur interne) ; complète par le toucher rectal ou vaginal.",
    "Indolore."
  ),
  t(
    "flot",
    "Signe du flot",
    "abdo",
    "Ascite de moyenne ou grande abondance.",
    "Décubitus dorsal.",
    "Les deux flancs ; ligne médiane de l'abdomen.",
    [
      "Demande à un aide (ou au patient) d'appuyer le bord de la main sur la ligne médiane, pour bloquer la transmission par la paroi.",
      "Pose une main à plat sur un flanc.",
      "Donne une chiquenaude sur le flanc opposé.",
    ],
    "Onde liquidienne perçue par la main posée → ascite abondante (cirrhose, insuffisance cardiaque, carcinose péritonéale, syndrome néphrotique).",
    "Pas d'onde — n'élimine pas une petite ascite (échographie)."
  ),
  t(
    "matite-declive",
    "Matité déclive des flancs, mobile",
    "abdo",
    "Ascite (détectable à partir d'environ 1,5 L).",
    "Décubitus dorsal, puis sur le côté.",
    "Ombilic et flancs.",
    [
      "Percute de l'ombilic vers le flanc et marque la limite entre sonorité et matité.",
      "Fais tourner le patient sur le côté opposé et attends 30 à 60 s.",
      "Percute de nouveau : la matité s'est-elle déplacée vers le bas ?",
    ],
    "Matité des flancs concave vers le haut, qui se déplace avec la position, et sonorité péri-ombilicale → ascite libre.",
    "Flancs sonores, ou matité fixe (globe vésical, kyste, tumeur, ascite cloisonnée)."
  ),
  t(
    "glacon",
    "Signe du glaçon",
    "abdo",
    "Hépatomégalie (ou masse) au sein d'une ascite abondante.",
    "Décubitus dorsal.",
    "Hypochondre droit.",
    [
      "Pose les doigts à plat sur l'hypochondre droit.",
      "Déprime brusquement et brièvement la paroi.",
      "Sens l'organe s'enfoncer puis revenir heurter les doigts.",
    ],
    "Organe qui rebondit contre les doigts, comme un glaçon dans l'eau → hépatomégalie (ou splénomégalie) dans une ascite.",
    "Aucun rebond."
  ),
  t(
    "toucher-rectal",
    "Toucher rectal",
    "abdo",
    "Douleur abdominale aiguë, rectorragies ou méléna, troubles du transit, occlusion, prostate, traumatisme pelvien.",
    "Décubitus dorsal, cuisses fléchies et écartées (ou décubitus latéral) ; explique, obtiens l'accord, présence d'un témoin si besoin.",
    "Marge anale, sphincter, ampoule rectale, prostate (en avant chez l'homme), cul-de-sac de Douglas.",
    [
      "Inspecte la marge anale : fissure, hémorroïdes, fistule.",
      "Introduis lentement l'index ganté et lubrifié ; apprécie le tonus du sphincter, palpe la paroi sur tout son tour, puis la prostate ou le Douglas.",
      "Retire le doigt et regarde le doigtier : sang, méléna, glaires, selles.",
    ],
    "Douglas douloureux (pelvipéritonite, appendicite pelvienne) ou bombant (épanchement) ; masse (cancer du rectum) ; ampoule vide (occlusion) ou fécalome ; sang rouge ou méléna ; prostate dure et irrégulière (cancer) ou très douloureuse (prostatite) ; sphincter hypotonique (syndrome de la queue de cheval).",
    "Toucher indolore, doigtier propre, prostate souple et régulière."
  ),

  // ——— Rein et voies urinaires ———
  t(
    "contact-lombaire",
    "Contact lombaire",
    "uro",
    "Gros rein : tumeur, hydronéphrose, polykystose.",
    "Décubitus dorsal.",
    "Une main sous la fosse lombaire (angle costo-lombaire), l'autre à plat sur l'abdomen sous le rebord costal.",
    [
      "Glisse une main sous la fosse lombaire.",
      "Pose l'autre main à plat sur le flanc antérieur.",
      "Demande une inspiration profonde et pousse la main postérieure vers l'avant.",
    ],
    "Masse perçue par la main postérieure → gros rein (polykystose, tumeur, hydronéphrose).",
    "Aucune masse."
  ),
  t(
    "ballottement-renal",
    "Ballottement rénal",
    "uro",
    "Confirmer l'origine rénale d'une masse du flanc.",
    "Décubitus dorsal, une main en arrière, l'autre en avant (comme pour le contact lombaire).",
    "Fosse lombaire.",
    [
      "Garde les deux mains en place.",
      "Donne de petites impulsions brèves avec la main postérieure.",
      "Sens la masse venir frapper la main antérieure.",
    ],
    "La masse rebondit vers la main antérieure → masse rénale (contact lombaire + ballottement = gros rein).",
    "Pas de ballottement."
  ),
  t(
    "giordano",
    "Signe de Giordano (ébranlement lombaire)",
    "uro",
    "Pyélonéphrite aiguë, colique néphrétique.",
    "Patient assis, dos découvert.",
    "Angle costo-lombaire (sous la 12e côte, en dehors des muscles para-vertébraux).",
    [
      "Pose une main à plat sur la fosse lombaire.",
      "Frappe le dos de cette main avec le bord du poing, modérément.",
      "Compare les deux côtés.",
    ],
    "Douleur vive à l'ébranlement → pyélonéphrite aiguë, colique néphrétique (lithiase).",
    "Indolore."
  ),
  t(
    "points-ureteraux",
    "Points urétéraux",
    "uro",
    "Colique néphrétique, lithiase urétérale, pyélonéphrite.",
    "Décubitus dorsal.",
    "Point urétéral supérieur (hauteur de l'ombilic, bord externe du grand droit), moyen (union des tiers externe et moyen de la ligne entre les épines iliaques), inférieur (au toucher pelvien) ; points postérieurs costo-vertébral et costo-musculaire.",
    [
      "Palpe les points urétéraux antérieurs de haut en bas.",
      "Puis les points postérieurs, costo-vertébral et costo-musculaire.",
      "Compare droite et gauche.",
    ],
    "Douleur provoquée sur le trajet de l'uretère → lithiase urétérale, colique néphrétique, pyélonéphrite.",
    "Points indolores."
  ),
  t(
    "globe-vesical",
    "Globe vésical",
    "uro",
    "Rétention aiguë d'urines : adénome de prostate, anticholinergiques, post-opératoire, cause neurologique.",
    "Décubitus dorsal.",
    "Hypogastre, au-dessus du pubis.",
    [
      "Inspecte : voussure hypogastrique ?",
      "Palpe : masse médiane sus-pubienne, convexe vers le haut, tendue, douloureuse, qui donne envie d'uriner.",
      "Percute (matité convexe vers le haut) et confirme à l'échographie (bladder scan).",
    ],
    "Globe vésical → rétention aiguë d'urines : drainage (sonde urétrale, ou cathéter sus-pubien en cas de contre-indication) et recherche de la cause.",
    "Hypogastre souple et sonore."
  ),
  t(
    "toucher-pelvien",
    "Touchers pelviens (toucher vaginal combiné au palper)",
    "uro",
    "Douleur pelvienne, métrorragies, masse pelvienne, troubles mictionnels, bilan d'un cancer pelvien (col, vessie, rectum).",
    "Position gynécologique, vessie vide ; accord de la patiente, témoin.",
    "Col utérin, culs-de-sac vaginaux, utérus, annexes, paramètres ; main abdominale sur l'hypogastre.",
    [
      "Introduis l'index et le majeur gantés et lubrifiés jusqu'au col.",
      "Palper bimanuel : l'autre main déprime l'hypogastre pour apprécier l'utérus (taille, mobilité, sensibilité) puis chaque annexe.",
      "Complète par un toucher rectal si besoin (paramètres, cloison recto-vaginale).",
    ],
    "Douleur à la mobilisation de l'utérus (salpingite, GEU), masse latéro-utérine (kyste, GEU, abcès), utérus augmenté de volume (grossesse, fibrome), paramètres infiltrés (cancer du col ou de la vessie), cul-de-sac de Douglas bombant et douloureux (hémopéritoine).",
    "Utérus de taille normale, mobile et indolore ; annexes libres."
  ),

  // ——— Endocrinologie ———
  t(
    "chvostek",
    "Signe de Chvostek",
    "endoc",
    "Hypocalcémie (après thyroïdectomie, hypoparathyroïdie, carence en vitamine D), hypomagnésémie.",
    "Patient assis, visage détendu.",
    "Trajet du nerf facial, environ 2 cm en avant du tragus, sous l'arcade zygomatique.",
    [
      "Percute le nerf facial du doigt ou du marteau.",
      "Observe la commissure labiale et l'aile du nez.",
      "Compare les deux côtés.",
    ],
    "Contraction de la lèvre supérieure (± aile du nez, paupière) → hyperexcitabilité neuromusculaire : hypocalcémie, hypomagnésémie. Présent chez environ 10 % des sujets sains : peu spécifique.",
    "Aucune contraction."
  ),
  t(
    "trousseau",
    "Signe de Trousseau",
    "endoc",
    "Hypocalcémie (plus spécifique que le Chvostek).",
    "Patient assis, bras découvert.",
    "Brassard à tension au bras.",
    [
      "Gonfle le brassard 20 mmHg au-dessus de la pression systolique.",
      "Maintiens 3 min.",
      "Observe la main.",
    ],
    "Spasme carpien en « main d'accoucheur » (flexion du poignet et des métacarpo-phalangiennes, doigts tendus, pouce en adduction) → tétanie hypocalcémique : calcémie, albumine, magnésium, PTH, vitamine D.",
    "Pas de spasme en 3 min."
  ),
  t(
    "thyroide",
    "Palpation thyroïdienne",
    "endoc",
    "Goitre, nodule, dysthyroïdie, adénopathies cervicales.",
    "Patient assis, cou légèrement fléchi ; examinateur derrière lui.",
    "Cartilage thyroïde, cartilage cricoïde, isthme sous le cricoïde, lobes de part et d'autre de la trachée.",
    [
      "De face, cou en légère extension, observe la loge thyroïdienne pendant que le patient avale une gorgée d'eau.",
      "Derrière le patient, palpe de la pulpe des doigts l'isthme puis chaque lobe en le faisant déglutir (la thyroïde monte).",
      "Palpe les aires ganglionnaires, ausculte la glande (souffle) et cherche le pôle inférieur (goitre plongeant).",
    ],
    "Goitre (diffus, nodulaire ; vasculaire avec frémissement et souffle → Basedow), nodule (taille ; dur, fixé ou avec adénopathie → suspect de cancer), glande douloureuse (thyroïdite subaiguë de De Quervain), pôle inférieur non perçu (goitre plongeant).",
    "Thyroïde non palpable ou souple, mobile à la déglutition, sans nodule."
  ),

  // ——— ORL ———
  t(
    "dix-hallpike",
    "Manœuvre de Dix-Hallpike",
    "orl",
    "Vertige positionnel paroxystique bénin (VPPB) du canal semi-circulaire postérieur.",
    "Patient assis sur la table ; l'examinateur tient sa tête.",
    "Tête tournée de 45° vers l'oreille testée.",
    [
      "Patient assis, tourne sa tête de 45° vers le côté testé.",
      "Allonge-le rapidement sur le dos, la tête en légère extension (20–30°) au-delà du bord de la table.",
      "Observe les yeux 30 à 60 s (vertige, nystagmus), puis redresse-le.",
    ],
    "Après quelques secondes de latence, vertige intense et bref (< 1 min) avec nystagmus rotatoire battant vers l'oreille du dessous et vers le haut, épuisable, inversé au redressement → VPPB du canal postérieur de ce côté (manœuvre libératoire d'Epley ou de Sémont). Nystagmus sans latence, non épuisable, vertical pur → origine centrale : imagerie.",
    "Ni vertige ni nystagmus."
  ),
  t(
    "weber",
    "Test de Weber",
    "orl",
    "Hypoacousie d'une oreille : surdité de transmission ou de perception.",
    "Patient assis.",
    "Vertex (ou front, incisives).",
    [
      "Fais vibrer un diapason de 512 Hz.",
      "Pose son pied sur le vertex.",
      "Demande de quel côté il entend le mieux.",
    ],
    "Son latéralisé vers l'oreille malade → surdité de transmission de cette oreille (bouchon, otite, otospongiose) ; latéralisé vers l'oreille saine → surdité de perception de l'autre oreille.",
    "Son entendu au milieu (indifférent) → audition symétrique."
  ),
  t(
    "rinne",
    "Test de Rinne",
    "orl",
    "Hypoacousie : surdité de transmission ou de perception.",
    "Patient assis.",
    "Mastoïde, puis devant le conduit auditif externe.",
    [
      "Pose le diapason vibrant sur la mastoïde (conduction osseuse) jusqu'à ce que le patient ne l'entende plus.",
      "Place-le aussitôt à 1–2 cm devant le conduit (conduction aérienne).",
      "Demande s'il l'entend encore.",
    ],
    "Rinne négatif (osseuse > aérienne : il ne l'entend plus devant l'oreille) → surdité de transmission de cette oreille.",
    "Rinne positif (aérienne > osseuse) → normal, ou surdité de perception (les deux conductions baissent) : à lire avec le Weber."
  ),

  // ——— Ophtalmologie ———
  t(
    "photomoteur",
    "Réflexe photomoteur direct et consensuel",
    "ophtalmo",
    "Trouble visuel, coma, traumatisme crânien, AVC, anisocorie.",
    "Pièce peu éclairée, regard au loin.",
    "Les deux pupilles : taille, forme, symétrie.",
    [
      "Note la taille et la symétrie des pupilles.",
      "Éclaire un œil : observe la contraction de cet œil (direct) et de l'autre (consensuel).",
      "Lampe oscillante : passe rapidement d'un œil à l'autre.",
    ],
    "Mydriase aréactive d'un côté (direct et consensuel abolis à cet œil) → atteinte du III (engagement temporal, anévrisme) : URGENCE. Œil aveugle : direct aboli mais consensuel conservé quand on éclaire l'autre œil. Pupille qui se dilate à la lampe oscillante → déficit pupillaire afférent (Marcus Gunn : névrite optique). Myosis avec ptosis → syndrome de Claude Bernard-Horner.",
    "Pupilles égales, rondes, réactives en direct et en consensuel."
  ),
  t(
    "champ-visuel",
    "Champ visuel par confrontation (au doigt)",
    "ophtalmo",
    "AVC, tumeur de l'hypophyse, glaucome, céphalées, baisse de vision.",
    "Face à face à 1 m, yeux au même niveau.",
    "Les quatre quadrants de chaque œil ; l'examinateur ferme l'œil en miroir.",
    [
      "Le patient cache un œil et fixe ton nez ; tu caches ton œil opposé.",
      "Fais bouger les doigts dans chaque quadrant, à mi-distance, de la périphérie vers le centre.",
      "Demande quand il voit le mouvement et compare à ton propre champ.",
    ],
    "Hémianopsie latérale homonyme (lésion rétro-chiasmatique du côté opposé : AVC), hémianopsie bitemporale (chiasma : adénome hypophysaire), quadranopsie (lobe temporal ou pariétal), déficit d'un seul œil (rétine, nerf optique).",
    "Champ identique à celui de l'examinateur."
  ),

  // ——— Gynéco-obstétrique ———
  t(
    "leopold",
    "Manœuvres de Léopold",
    "obst",
    "Présentation, position et engagement du fœtus (à partir de 28 SA et pendant le travail).",
    "Patiente en décubitus dorsal, vessie vide, genoux fléchis.",
    "Fond utérin, flancs, région sus-pubienne.",
    [
      "1re manœuvre — mains sur le fond utérin : pôle céphalique (dur, rond, ballottant) ou siège (mou, irrégulier) ?",
      "2e manœuvre — mains sur les flancs : le dos (plan dur et continu) d'un côté, les petites parties de l'autre ; 3e manœuvre — au-dessus du pubis : la présentation est-elle mobile ?",
      "4e manœuvre — face aux pieds de la patiente, mains vers le pelvis : engagement et flexion de la tête.",
    ],
    "Présentation du siège ou transversale à terme → oriente le mode d'accouchement (version, césarienne) ; le côté du dos guide l'écoute des bruits du cœur fœtal.",
    "Présentation céphalique, dos latéral, tête fléchie et engagée en fin de grossesse : situation habituelle."
  ),
  t(
    "tarnier",
    "Signe de Tarnier",
    "obst",
    "Métrorragies ou contractions pendant la grossesse : menace d'avortement ou d'accouchement prématuré.",
    "Position gynécologique, vessie vide. Pas de toucher vaginal en cas de placenta prævia hémorragique connu ou suspect.",
    "Col utérin ; angle entre le col et le corps de l'utérus (segment inférieur).",
    [
      "Spéculum d'abord : origine du saignement, col ouvert, débris ovulaires ?",
      "Toucher vaginal : longueur, consistance, ouverture de l'orifice interne du col.",
      "Cherche l'angle normalement perçu entre le col et le corps de l'utérus.",
    ],
    "Disparition de l'angle entre le col et le corps utérin (le col s'efface dans le segment inférieur, orifice interne ouvert) → avortement imminent, inévitable ; au-delà de 22 SA, menace d'accouchement prématuré évoluée.",
    "Col long, fermé, angle conservé → grossesse évolutive, menace simple à surveiller."
  ),
  t(
    "bu-preeclampsie",
    "Bandelette urinaire et dépistage de la prééclampsie",
    "obst",
    "À chaque consultation dès 20 SA : protéinurie (prééclampsie), glycosurie, infection urinaire.",
    "Urines fraîches du milieu du jet ; TA mesurée assise, au repos, brassard adapté.",
    "Plages protéines, glucose, leucocytes, nitrites, sang, corps cétoniques.",
    [
      "Mesure la TA d'abord.",
      "Trempe la bandelette, égoutte, lis chaque plage au temps indiqué.",
      "Cherche les signes de gravité : céphalées, troubles visuels, barre épigastrique, réflexes vifs, oligurie, œdèmes brutaux.",
    ],
    "Protéinurie ≥ 2 croix (à confirmer : ≥ 0,3 g/24 h ou rapport protéines/créatinine ≥ 30 mg/mmol) avec TA ≥ 140/90 après 20 SA → prééclampsie ; sévère si TA ≥ 160/110, signes neurologiques, barre épigastrique, HELLP ou oligurie → hospitalisation, sulfate de magnésium, extraction selon le terme. Leucocytes ou nitrites → ECBU (bactériurie à traiter même sans symptôme).",
    "Bandelette négative et TA normale."
  ),

  // ——— Pédiatrie et néonatologie ———
  t(
    "deshydratation",
    "Évaluation de la déshydratation de l'enfant",
    "pediatrie",
    "Diarrhée aiguë, vomissements, fièvre chez le nourrisson et l'enfant.",
    "Enfant dévêtu, d'abord sur les genoux du parent, puis à plat ; pesée.",
    "Poids (comparé au dernier poids connu), pli cutané abdominal, fontanelle, yeux, muqueuses, temps de recoloration, conscience, diurèse.",
    [
      "Pèse l'enfant : perte de poids = (poids antérieur − poids actuel) ÷ poids antérieur.",
      "Pli cutané : pince la peau de l'abdomen latéralement 1 s, relâche — persiste-t-il ?",
      "Évalue les yeux, la fontanelle, les muqueuses, la soif, le temps de recoloration, le pouls et la conscience.",
    ],
    "< 5 % : pas de signe. 5–10 % : soif, yeux enfoncés, pli qui s'efface lentement, irritabilité → réhydratation orale (SRO). > 10 % : pli persistant, enfant léthargique, recoloration > 3 s, pouls rapide et filant, oligurie → déshydratation sévère : réhydratation IV en urgence.",
    "Aucun signe, poids conservé."
  ),
  t(
    "silverman",
    "Score de Silverman",
    "pediatrie",
    "Détresse respiratoire du nouveau-né.",
    "Nouveau-né dévêtu, au calme, sous table chauffante.",
    "Cinq critères cotés de 0 à 2.",
    [
      "Balancement thoraco-abdominal : 0 synchrone · 1 thorax immobile · 2 respiration paradoxale. Tirage intercostal : 0 absent · 1 modéré · 2 intense.",
      "Entonnoir xiphoïdien : 0 absent · 1 modéré · 2 intense. Battement des ailes du nez : 0 absent · 1 modéré · 2 intense.",
      "Geignement expiratoire : 0 absent · 1 au stéthoscope · 2 audible à l'oreille ; additionne.",
    ],
    "1 à 4 : détresse modérée (surveillance, oxygène) ; ≥ 5 : détresse sévère (ventilation). Causes : maladie des membranes hyalines, retard de résorption, infection, inhalation méconiale, pneumothorax, hernie diaphragmatique.",
    "0 : pas de détresse respiratoire."
  ),

  // ——— Urgences ———
  t(
    "trc",
    "Temps de recoloration capillaire (TRC)",
    "urgences",
    "Perfusion périphérique : choc, déshydratation de l'enfant, sepsis.",
    "Membre à hauteur du cœur, pièce tempérée.",
    "Pulpe d'un doigt ou lit unguéal (sternum chez le nourrisson).",
    ["Appuie 5 s sur la pulpe jusqu'au blanchiment.", "Relâche.", "Compte le temps de retour de la couleur."],
    "TRC > 3 s → hypoperfusion périphérique : choc (hypovolémique, septique), déshydratation sévère ; à lire avec la FC, la TA, les marbrures et la diurèse (faussé par le froid).",
    "TRC ≤ 2–3 s : perfusion correcte."
  ),
  t(
    "qsofa",
    "Score qSOFA",
    "urgences",
    "Patient suspect d'infection hors réanimation : dépister le risque d'évolution grave (sepsis).",
    "Au lit du malade, à l'admission et à chaque réévaluation.",
    "Trois critères, 1 point chacun.",
    [
      "Fréquence respiratoire ≥ 22/min.",
      "Altération de la conscience (Glasgow < 15).",
      "Pression artérielle systolique ≤ 100 mmHg.",
    ],
    "qSOFA ≥ 2 → risque élevé : cherche les défaillances d'organes (lactates, score SOFA), hémocultures, antibiothérapie dans l'heure, remplissage. Choc septique : vasopresseurs nécessaires pour une PAM ≥ 65 mmHg et lactates > 2 mmol/L malgré le remplissage.",
    "0 ou 1 → n'élimine pas un sepsis : surveille et réévalue."
  ),
  t(
    "triage",
    "Triage aux urgences (ABCDE)",
    "urgences",
    "Tout patient qui arrive aux urgences : classer selon la gravité pour fixer le délai de prise en charge.",
    "À l'accueil, en moins de 5 min : motif et constantes.",
    "Approche ABCDE ; échelle de tri en 5 niveaux.",
    [
      "Coup d'œil : détresse vitale ? A voies aériennes · B respiration · C circulation · D neurologique (Glasgow, pupilles, glycémie) · E exposition (température, lésions).",
      "Constantes : TA, FC, FR, SpO₂, température, glycémie capillaire, Glasgow, douleur (EVA).",
      "Attribue un niveau : 1 immédiat (arrêt, choc, détresse) · 2 dans les 20 min (douleur thoracique, déficit neurologique aigu) · 3 dans l'heure · 4 dans les 2 h · 5 non urgent ; réévalue l'attente.",
    ],
    "Détresse vitale (niveaux 1–2) → salle d'urgence vitale (déchocage), médecin immédiatement.",
    "Constantes normales, sans signe de gravité → niveaux 4–5, réévaluation pendant l'attente."
  ),
];
