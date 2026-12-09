/**
 * Observation médicale — the clinical "how to" behind the form.
 *
 * • fieldGuide(): for every point of the physical examination, how to perform
 *   it (patient position, landmarks, exact gesture, normal vs pathological);
 *   for the key history fields, what to ask and how to phrase it. Lines read
 *   "Label : text" — the UI sets each label in bold.
 * • interviewGuide(): per terrain de stage, what to ask and how — key
 *   questions with their aim and a natural Algerian Darija phrasing, the PQRST
 *   of the main symptom, associated signs, red flags, terrain and way of life.
 *
 * Client-only teaching data, loaded on demand after the form has painted
 * (components/observation/guides.tsx): never sent to the model, never part of
 * the template the server checks — adding or rewording a guide changes
 * nothing about what a student's observation contains.
 */

const g = (...lines: string[]): string => lines.join("\n");

function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

const AV = g("Geste : échelle de Monoyer à 5 m, l'autre œil caché ; sans puis avec correction (trou sténopéique si la vision baisse).", "Note : en dixièmes (10/10 = normal).");
const SA = g(
  "Geste : lampe à fente (ou lampe et loupe) — conjonctive, cornée (fluorescéine), chambre antérieure (Tyndall, hypopyon), iris, pupille, cristallin.",
  "Pathologique : cercle périkératique (kératite, uvéite, glaucome aigu), ulcère qui prend la fluorescéine.",
);
const FO = g(
  "Geste : ophtalmoscope, ou lampe à fente avec lentille, pupille dilatée.",
  "Cherche : papille (œdème, excavation), vaisseaux, macula, hémorragies, exsudats (rétinopathie diabétique ou hypertensive).",
);
const GANGLIONS = g(
  "Position : assis ; pour le cou, place-toi derrière le patient.",
  "Geste : pulpe des doigts en petits cercles — aires cervicales, sus-claviculaires, axillaires, inguinales.",
  "Note : siège, taille (cm), consistance, mobilité, sensibilité, fistule.",
  "Pathologique : ganglion sus-claviculaire gauche (Troisier) = cancer abdominal jusqu'à preuve du contraire.",
);
const SILVERMAN = g(
  "Cherche (score de Silverman, 0 à 2 chacun) : balancement thoraco-abdominal, tirage intercostal, entonnoir xiphoïdien, battement des ailes du nez, geignement expiratoire.",
  "Grave : score élevé (≥ 5), apnées, cyanose, épuisement.",
);

const FIELD_GUIDES: Readonly<Record<string, string>> = {
  // ——— Identité, motif ———
  profession: g("Pourquoi : expositions professionnelles (poussières, amiante, produits chimiques, animaux) et retentissement de la maladie sur le travail."),
  origine: g("Pourquoi : pathologies géographiques (paludisme au retour du Grand Sud, leishmaniose, kyste hydatique en zone d'élevage) et accès aux soins."),
  couverture: g("Pourquoi : prise en charge des examens et des traitements (carte Chifa) — elle pèse sur l'observance."),
  niveau: g("Pourquoi : conditionne l'accès aux examens et aux traitements, l'observance et le suivi."),
  motif: g(
    "Question : « Qu'est-ce qui vous amène ? » — puis reformule en termes médicaux.",
    "Note : un ou deux symptômes principaux avec leur durée (« douleur thoracique depuis 3 heures »), jamais un diagnostic.",
  ),
  informateur: g("Note : qui donne les renseignements (mère, père, accompagnant) et sa fiabilité."),
  rang: g("Note : rang dans la fratrie (ex. 2e de 4 enfants)."),
  consanguinite: g(
    "Question : « Le père et la mère sont-ils de la même famille ? Cousins germains ? »",
    "Pourquoi : la consanguinité augmente le risque de maladies autosomiques récessives.",
  ),
  parents: g("Question : « Quel âge ont le père et la mère ? Leur métier ? Ils sont en bonne santé ? »"),
  groupe_sanguin: g("Pourquoi : rhésus négatif → prévention de l'allo-immunisation (anti-D) ; le groupe sert aussi en cas d'hémorragie."),

  // ——— Antécédents, mode de vie ———
  atcd_terrain: g("Question : « Vous avez une maladie chronique : diabète, tension, asthme, maladie du cœur, des reins ? »", "Note : coche le terrain, puis précise l'ancienneté et le traitement."),
  atcd_medicaux: g(
    "Question : « Vous êtes suivi pour une maladie ? Déjà hospitalisé ? Tuberculose, hépatite, rhumatisme articulaire dans l'enfance ? »",
    "Précise : année du diagnostic, traitement, suivi, complications, hospitalisations.",
  ),
  atcd_chirurgicaux: g("Question : « Vous avez déjà été opéré ? De quoi, quand, où ? »", "Précise : intervention, année, type d'anesthésie, complications, transfusions."),
  atcd_gyneco: g(
    "Question : « Premières règles à quel âge ? Cycles réguliers ? Dernières règles ? Grossesses, accouchements, césariennes ? Contraception ? Ménopause ? »",
    "Note : gestité et parité, voie d'accouchement, contraception, âge de la ménopause.",
  ),
  atcd_obstetricaux: g(
    "Question : « Combien de grossesses, d'accouchements ? Par voie basse ou césarienne, et pourquoi ? Poids des bébés ? Fausses couches ? Complications (hémorragie, tension, diabète) ? »",
  ),
  toxiques: g(
    "Question : « Vous fumez ? Depuis quel âge, combien par jour ? La chemma ? L'alcool ? Autre chose ? »",
    "Calcule : paquets-années = (cigarettes par jour ÷ 20) × années de tabagisme.",
    "Précise : date de sevrage, chicha, cannabis, psychotropes.",
  ),
  allergies: g(
    "Question : « Vous êtes allergique à un médicament, un aliment, l'iode, le latex ? Qu'est-ce qui s'est passé ? »",
    "Précise : produit et réaction (urticaire, œdème de Quincke, choc) — une intolérance digestive n'est pas une allergie.",
  ),
  traitements: g(
    "Question : « Montrez-moi vos médicaments ou votre ordonnance. Vous prenez autre chose : plantes, remèdes, compléments ? »",
    "Note : DCI, dose, rythme, ancienneté, observance, automédication, phytothérapie.",
  ),
  mode_vie: g(
    "Question : « Vous travaillez dans quoi ? Vous vivez avec qui, où ? Vous faites du sport ? Vous mangez comment ? »",
    "Précise : profession et expositions, logement (étages, eau, animaux), activité physique, alimentation, voyages récents, autonomie, couverture sociale.",
  ),
  fam: g(
    "Question : « Dans la famille (parents, frères, sœurs, enfants), quelqu'un a une maladie du cœur, du diabète, de la tension, un cancer, une maladie héréditaire ? Vos parents sont cousins ? »",
    "Précise : lien de parenté, âge de survenue (mort subite, cancer précoce), consanguinité.",
  ),

  // ——— Histoire de la maladie ———
  debut: g("Question : « Depuis quand exactement ? C'est venu d'un coup ou petit à petit ? Que faisiez-vous à ce moment-là ? »", "Note : date ou durée, mode brutal ou progressif, facteur déclenchant."),
  signes: g(
    "Comment : une question ouverte d'abord (« Qu'est-ce que vous ressentez ? »), puis passe en revue chaque appareil.",
    "Note : coche les signes présents ; écris dans le récit les négatifs importants (« pas de fièvre »).",
  ),
  signes_generaux: g(
    "Question : « Vous avez maigri ? Combien de kilos, en combien de temps ? Fièvre, sueurs la nuit ? Fatigue ? Appétit ? »",
    "Pourquoi : AEG ou sueurs nocturnes → infection chronique (tuberculose) ou cancer.",
  ),
  caracterisation: g(
    "P — Provoqué, calmé : effort, repas, position, respiration, toux, médicaments ?",
    "Q — Qualité : serrement, brûlure, piqûre, déchirure, colique, pesanteur ?",
    "R — Région : siège exact (fais-le montrer du doigt), irradiation ?",
    "S — Sévérité : EVA de 0 à 10, signes associés, retentissement (sommeil, activités) ?",
    "T — Temps : début, durée, horaire, fréquence, évolution ?",
  ),
  hdm_recit: g(
    "Comment : dans l'ordre chronologique, avec dates et heures, du premier symptôme jusqu'à l'admission (ou depuis l'accident).",
    "Inclure : signes associés, négatifs importants, traitements reçus (dose, durée, effet), examens déjà faits, état à l'arrivée.",
  ),
  hdm_traitements: g(
    "Question : « Vous avez pris quelque chose avant de venir ? Quoi, quelle dose, combien de jours ? Ça a servi ? »",
    "Pourquoi : un antibiotique déjà pris peut décapiter une infection et fausser les prélèvements.",
  ),

  // ——— Anamnèse propre aux services ———
  fdr: g(
    "Question : « Vous avez de la tension, du diabète, du cholestérol ? Vous fumez ? Dans la famille, un infarctus ou un AVC jeune ? »",
    "Liste : âge, sexe masculin, HTA, diabète, dyslipidémie, tabac, obésité, sédentarité, hérédité (homme < 55 ans, femme < 65 ans).",
  ),
  dt_siege: g(
    "Question : « Montrez-moi avec la main où ça fait mal. Ça part vers le bras, la mâchoire, le dos ? »",
    "Pourquoi : rétrosternale en barre irradiant au bras gauche et à la mâchoire = coronarienne ; dorsale et migratrice = dissection aortique.",
  ),
  dt_type: g(
    "Question : « Ça serre, ça brûle, ça pique ? Ça change quand vous respirez ou changez de position ? »",
    "Pourquoi : constrictive = coronarienne ; augmentée à l'inspiration et calmée penché en avant = péricardite ; déchirante = dissection.",
  ),
  dt_duree: g(
    "Question : « Ça dure combien de temps ? Ça vient à l'effort ? Ça passe au repos, avec la Trinitrine ? »",
    "Pourquoi : moins de 20 min, cédant au repos ou à la Trinitrine = angor ; plus de 20 min, résistant = syndrome coronarien aigu.",
  ),
  nyha: g(
    "Question : « Qu'est-ce qui vous essouffle : marcher vite, marcher à plat, monter un étage, vous habiller, même au repos ? »",
    "Classe : I aucune gêne · II efforts importants · III efforts modestes (marche à plat) · IV moindre effort ou repos.",
  ),
  bcg: g("Comment : cherche la cicatrice vaccinale (face externe du bras ou de l'épaule gauche) et vérifie le carnet."),
  contage: g(
    "Question : « Quelqu'un autour de vous (maison, travail, quartier) tousse depuis longtemps ou a été traité pour la tuberculose ? »",
    "Précise : lien, durée et proximité du contact, date, traitement du cas index.",
  ),
  exposition: g(
    "Question : « Quel est votre métier ? Poussières, fumées, produits chimiques, amiante ? Oiseaux, moisissures, chauffage au bois ou au charbon ? »",
    "Pourquoi : pneumopathies professionnelles et d'hypersensibilité, BPCO sans tabac.",
  ),
  expectoration: g(
    "Question : « Vous crachez ? De quelle couleur, combien par jour, surtout le matin ? »",
    "Précise : muqueuse, purulente, striée de sang, mousseuse rosée (OAP), vomique (abcès, kyste hydatique rompu).",
  ),
  hemoptysie: g(
    "Question : « Vous avez craché du sang ? En filets ou du sang pur ? Combien : une cuillère, un verre ? Après une quinte de toux ? »",
    "Pourquoi : l'abondance et la tolérance font la gravité ; distingue-la d'une hématémèse ou d'un saignement du nez.",
  ),
  mmrc: g(
    "Question : « Vous êtes essoufflé quand : en montant une côte, en marchant avec les gens de votre âge, après 100 m, en vous habillant ? »",
    "Échelle : 0 effort intense · 1 marche rapide ou côte · 2 plus lent que les gens de son âge · 3 arrêt après 100 m · 4 au moindre geste.",
  ),
  douleur_abdo: g(
    "Question : « Montrez-moi où ça a commencé et où ça fait mal maintenant. Ça part dans le dos, l'épaule, les organes génitaux ? Ça vient par crises ? »",
    "Précise : siège initial et actuel, irradiation, type (crampe, torsion, brûlure, colique), lien aux repas, position antalgique.",
  ),
  transit: g(
    "Question : « Vous allez à la selle comment, combien de fois ? Selles dures, liquides, noires, avec du sang, grasses ? Les gaz passent ? »",
    "Pourquoi : un changement récent du transit après 50 ans impose une coloscopie.",
  ),
  lateralite: g(
    "Question : « Vous écrivez de quelle main ? »",
    "Pourquoi : le langage siège dans l'hémisphère dominant (le gauche chez presque tous les droitiers) : une aphasie le localise.",
  ),
  installation: g(
    "Question : « C'est arrivé d'un coup, en quelques secondes, ou sur des heures, des jours ? À quelle heure exactement ? Remarqué au réveil ? »",
    "Pourquoi : brutal = vasculaire ; l'heure où le patient a été vu normal pour la dernière fois décide de la thrombolyse ou de la thrombectomie.",
  ),
  dialyse: g(
    "Question : « Vous êtes dialysé ? Depuis quand, combien de séances par semaine, où ? Vous urinez encore ? »",
    "Précise : technique (hémodialyse, dialyse péritonéale), abord, diurèse résiduelle, poids sec, dernière séance.",
  ),
  oedemes: g(
    "Question : « Vos pieds, vos jambes ou vos paupières gonflent ? Plutôt le matin ou le soir ? Depuis quand ? »",
    "Pourquoi : paupières au réveil = syndrome néphrotique ; déclives et vespéraux = cardiaque ou veineux.",
  ),
  diabete: g(
    "Question : « Diabète depuis quand ? Comprimés ou insuline, quelles doses ? Dernière HbA1c ? Vous contrôlez au doigt ? »",
    "Précise : type, ancienneté, traitement, observance, HbA1c, autosurveillance, éducation, jeûne du Ramadan.",
  ),
  hypoglycemies: g(
    "Question : « Il vous arrive d'avoir des sueurs, des tremblements, une faim brutale, un malaise ? Vous avez mesuré le sucre à ce moment-là ? »",
    "Précise : fréquence, horaire, glycémie mesurée, resucrage, hypoglycémies non ressenties.",
  ),
  complications: g(
    "Question : « Vous voyez bien ? Fond d'œil fait ? Fourmillements des pieds ? Plaies ? Douleur de la poitrine ou des mollets à la marche ? Urines mousseuses ? »",
    "Précise : microangiopathie (rétine, rein, nerfs) et macroangiopathie (cœur, artères des jambes, cerveau).",
  ),
  transfusions: g("Question : « Vous avez déjà été transfusé ? Combien de fois, pourquoi ? Une réaction ? »"),
  horaire: g(
    "Question : « Ça fait mal plutôt la nuit et le matin, ou le soir après l'effort ? Ça vous réveille ? »",
    "Pourquoi : nocturne avec dérouillage > 30 min = inflammatoire ; à l'effort, calmé par le repos = mécanique.",
  ),
  derouillage: g("Question : « Le matin, combien de temps vous faut-il pour être bien dérouillé ? »", "Pourquoi : plus de 30 min = rythme inflammatoire (polyarthrite, spondyloarthrite)."),
  topographie: g(
    "Question : « Montrez-moi toutes les articulations qui font mal ou qui gonflent. »",
    "Précise : mono-, oligo- ou polyarthrite, symétrie, petites ou grosses articulations, rachis, fesses (en bascule), talons.",
  ),
  extra_articulaire: g(
    "Question : « Œil rouge et douloureux, aphtes, plaques de psoriasis, diarrhée, brûlures urinaires, doigts blancs au froid, yeux secs ? »",
    "Pourquoi : oriente vers une spondyloarthrite, une maladie de Behçet, une connectivite.",
  ),
  vaccinations: g("Comment : demande le carnet ; précise tétanos (dernier rappel), hépatite B, grippe, pneumocoque, COVID-19."),
  fievre: g(
    "Question : « Vous avez pris la température ? Combien ? Depuis quand ? Avec des frissons, des sueurs ? À quelle heure ? »",
    "Précise : courbe (continue, intermittente, ondulante = brucellose, en plateau = typhoïde), frissons (bactériémie), antipyrétiques pris.",
  ),
  expositions: g(
    "Question : « Vous buvez du lait ou du lben sans le faire bouillir ? Contact avec des moutons, chèvres, chiens ? Voyage récent (Sud, Afrique) ? Piqûre, morsure ? »",
    "Pourquoi : brucellose, kyste hydatique, leishmaniose, paludisme d'importation, fièvre boutonneuse, rage.",
  ),
  porte_entree: g(
    "Question : « Une plaie, une piqûre, des soins dentaires, une sonde, une injection, un cathéter récemment ? »",
    "Pourquoi : la porte d'entrée oriente vers le germe et l'antibiothérapie.",
  ),
  cancer: g(
    "Question : « Quand et comment a-t-on découvert la maladie ? Quels traitements : chirurgie, chimiothérapie, radiothérapie ? »",
    "Précise : histologie, stade TNM, date du diagnostic, protocole, cycle en cours, réponse.",
  ),
  traitements_onco: g("Précise : protocole, nombre de cures, date de la dernière cure (nadir à J7–J14), radiothérapie (site, dose), chirurgie, réponse."),
  toxicites: g(
    "Question : « Après la chimio : nausées, plaies dans la bouche, diarrhée, fourmillements des doigts, fièvre, essoufflement ? »",
    "Précise : grade de chaque toxicité, report ou réduction de dose.",
  ),
  ps_oms: g(
    "Comment : juge l'autonomie réelle sur la journée.",
    "Échelle : 0 activité normale · 1 limité aux efforts · 2 autonome, alité < 50 % du jour · 3 alité > 50 % · 4 grabataire.",
  ),
  douleur: g(
    "Question : « Où avez-vous mal ? Combien sur 10 ? Le traitement suffit ? Des accès douloureux ? »",
    "Précise : type (nociceptif ; neuropathique : brûlure, décharge), palier OMS, doses, efficacité, effets indésirables.",
  ),
  poids_habituel: g("Question : « Vous pesiez combien avant la maladie ? »", "Calcule : perte en % — plus de 5 % en 1 mois ou de 10 % en 6 mois = dénutrition."),
  asa: g("Classe : ASA 1 sain · 2 maladie systémique légère · 3 maladie systémique sévère · 4 menace vitale permanente · 5 moribond · « U » si urgence."),
  cote_dominant: g("Question : « Vous êtes droitier ou gaucher ? Quel est votre métier, votre sport ? »"),
  circonstances: g(
    "Question : « Comment c'est arrivé exactement ? Chute de quelle hauteur, sur quoi ? Accident de la route : vitesse, ceinture, éjecté ? »",
    "Pourquoi : le mécanisme et l'énergie prédisent les lésions associées.",
  ),
  impotence: g("Question : « Vous avez pu remarcher ou bouger le membre juste après ? »", "Précise : totale ou partielle, immédiate ou secondaire."),
  premiers_soins: g("Question : « Qu'est-ce qui a été fait avant d'arriver : immobilisation, pansement, médicaments, réduction ? »"),
  hematurie: g(
    "Question : « Les urines sont rouges ? Au début, à la fin ou pendant toute la miction ? Avec des caillots ? »",
    "Pourquoi : initiale = urètre ou prostate ; terminale = vessie ; totale = non localisatrice.",
  ),
  traumatisme: g(
    "Question (au patient et aux témoins) : « Il a perdu connaissance ? Combien de temps ? Il a vomi, convulsé ? Il a reparlé normalement entre-temps ? »",
    "Précise : mécanisme, intervalle libre (hématome extradural), anticoagulants, alcool.",
  ),
  perimetre: g(
    "Question : « Combien de mètres pouvez-vous marcher avant que le mollet fasse mal et vous oblige à vous arrêter ? Ça passe en combien de temps au repos ? »",
    "Pourquoi : quantifie la claudication (stade II de Leriche et Fontaine).",
  ),
  leriche: g("Stades : I asymptomatique · II claudication intermittente · III douleurs de décubitus · IV troubles trophiques (ulcère, gangrène)."),
  perinatal: g("Question : « La grossesse s'est bien passée ? Né à terme ? Par voie basse ou césarienne ? Poids de naissance ? Il a crié tout de suite ? Hospitalisé à la naissance ? »"),
  alimentation: g(
    "Question : « Allaitement maternel ou lait artificiel ? Combien de biberons, de quelle quantité ? Diversification à quel âge ? »",
    "Pourquoi : erreurs de dilution, intolérances, carences.",
  ),
  developpement: g(
    "Question : « À quel âge a-t-il tenu sa tête, s'est-il assis, a-t-il marché, dit ses premiers mots ? Et à l'école ? »",
    "Repères : tenue de tête à 3 mois · assis à 6–8 mois · marche à 12–18 mois · premiers mots vers 12 mois.",
  ),
  vaccination: g("Comment : vérifie le carnet de santé dose par dose selon le calendrier national (PEV) ; note les retards et les rappels manquants."),
  fratrie: g("Question : « Combien de frères et sœurs ? Ils sont en bonne santé ? Un décès en bas âge ? »", "Pourquoi : maladies héréditaires, surtout en cas de consanguinité."),
  mere: g("Question (à la mère) : « Votre âge ? Combien de grossesses, d'enfants ? Groupe sanguin ? Sérologies faites ? Tension, diabète, infection pendant la grossesse ? »"),
  imf: g(
    "Question : « Fièvre pendant le travail ? Poche des eaux rompue combien d'heures avant ? Liquide clair ou teinté ? Infection urinaire ou vaginale ? Prélèvement vaginal (streptocoque B) ? »",
    "Pourquoi : rupture > 12 h, fièvre maternelle, liquide teinté ou fétide, prématurité = risque d'infection materno-fœtale.",
  ),
  accouchement: g("Précise : terme, voie (basse, instrumentale, césarienne et motif), présentation, durée du travail, liquide amniotique, réanimation à la naissance."),
  apgar: g("Score : 0 à 2 pour chacun — fréquence cardiaque, respiration, tonus, réactivité, coloration — à 1, 5 et 10 min.", "Normal : ≥ 7 à 5 min."),
  gp: g("Comment : G = nombre total de grossesses (celle-ci comprise) ; P = nombre d'accouchements (≥ 22 SA).", "Précise : fausses couches, IVG, césariennes, enfants vivants."),
  ddr: g(
    "Question : « Le premier jour de vos dernières règles ? Vos cycles sont réguliers ? »",
    "Calcule : le terme en SA depuis la DDR ; corrige-le par l'échographie du 1er trimestre (longueur cranio-caudale).",
  ),
  terme: g("Comment : en semaines d'aménorrhée (SA), depuis la DDR ou, mieux, l'échographie précoce."),
  suivi: g("Question : « Vous avez été suivie pendant la grossesse ? Combien de consultations, chez qui ? »"),
  echographies: g("Précise : date et terme de chaque échographie, biométries, morphologie, placenta, liquide amniotique."),
  serologies: g("Précise : toxoplasmose, rubéole, syphilis, hépatite B, VIH — résultat et date ; groupe, rhésus, RAI."),
  pathologies_grossesse: g("Question : « Tension, diabète, saignements, infections urinaires, menace d'accouchement prématuré pendant cette grossesse ? »"),
  contraception: g("Question : « Vous utilisez une contraception ? Laquelle, depuis quand, bien prise ? »"),
  atcd_ophtalmo: g("Question : « Lunettes, lentilles ? Opération des yeux, glaucome, choc sur l'œil ? Diabète, tension ? »"),
  declenchant: g(
    "Question : « Un nouveau médicament dans les 6 dernières semaines ? Un produit, une crème, un aliment, le soleil, une piqûre, un contact ? »",
    "Pourquoi : une toxidermie survient typiquement 4 jours à 6 semaines après l'introduction d'un médicament.",
  ),
  biographie: g(
    "Question : « Racontez-moi votre parcours : enfance, scolarité, travail, famille, mariage, événements qui vous ont marqué. »",
    "Pourquoi : repère la personnalité antérieure, les facteurs de stress et les ressources.",
  ),
  atcd_psychiatriques: g(
    "Question : « Vous avez déjà été suivi ou hospitalisé en psychiatrie ? Des traitements ? Une tentative de suicide ? »",
    "Précise : diagnostic, hospitalisations, traitements et observance, tentatives (date, moyen).",
  ),
  mode_hospitalisation: g("Précise : libre, à la demande d'un tiers ou d'office ; qui accompagne, et pourquoi maintenant."),
  agent: g(
    "Question : « Brûlé par quoi : eau ou huile bouillante, flamme, gaz, électricité, produit chimique ? »",
    "Pourquoi : l'agent prédit la profondeur et les lésions associées (électrisation → cœur, reins, muscles).",
  ),
  heure: g("Pourquoi : l'heure de la brûlure fixe le départ du remplissage (la moitié des apports des 24 premières heures dans les 8 premières)."),
  lieu: g("Question : « Vous étiez dans un endroit fermé ? Il y avait beaucoup de fumée ? »", "Pourquoi : espace clos = risque d'inhalation de fumées et d'intoxication au CO ou aux cyanures."),
  arrivee: g("Note : heure exacte, mode (moyens propres, ambulance, SAMU, protection civile), accompagnant, état à l'arrivée."),
  tri: g("Comment : classe selon la gravité (échelle de tri du service) ; réévalue à chaque changement d'état."),
  gestes: g("Note : chaque geste et chaque traitement avec l'heure, la dose et la réponse obtenue."),
  reevaluation: g("Note : constantes et examen répétés à heure fixe, réponse aux traitements, orientation décidée."),
  atcd_anesthesiques: g(
    "Question : « Vous avez déjà été endormi ? Ça s'est bien passé ? Réveil difficile, nausées, allergie, intubation difficile, transfusion ? Un problème grave avec l'anesthésie dans la famille ? »",
    "Pourquoi : hyperthermie maligne, déficit en pseudocholinestérase, allergie aux curares.",
  ),

  // ——— Examen général et constantes ———
  etat_general: g(
    "Comment : dès l'entrée dans la chambre — faciès, posture, autonomie, élocution, état nutritionnel, coopération.",
    "Normal : bon état général, patient conscient et coopérant.",
    "Pathologique : AEG, faciès souffrant ou toxique, position antalgique, cachexie.",
  ),
  conscience: g(
    "Geste : parle au patient, puis stimule (pression du lit unguéal ou sus-orbitaire) : ouverture des yeux (1–4), réponse verbale (1–5), réponse motrice (1–6) = score de Glasgow.",
    "Normal : conscient, orienté dans le temps et l'espace (GCS 15).",
  ),
  teguments: g(
    "Comment : à la lumière du jour — conjonctives (pâleur), sclérotiques (ictère), lèvres et ongles (cyanose), peau (purpura, marbrures), pli cutané (déshydratation).",
    "Normal : téguments bien colorés, muqueuses humides.",
  ),
  ganglions: GANGLIONS,
  hm_ganglions: GANGLIONS,
  ta: g(
    "Position : assis ou couché depuis 5 min, bras soutenu à hauteur du cœur, brassard adapté au bras.",
    "Geste : aux deux bras la première fois, puis garde le bras le plus élevé.",
    "Normal : < 140/90 mmHg ; hypotension si systolique < 90 mmHg.",
  ),
  fc: g("Geste : pouls radial avec 2 ou 3 doigts pendant 1 min ; régularité, amplitude.", "Normal : 60–100 bpm chez l'adulte."),
  fr: g("Geste : compte les mouvements du thorax pendant 1 min sans prévenir le patient (il modifierait sa respiration).", "Normal : 12–20 cycles/min chez l'adulte."),
  temperature: g("Comment : thermomètre électronique (axillaire : ajoute 0,5 °C ; voie rectale chez le nourrisson).", "Fièvre : ≥ 38 °C ; hypothermie < 36 °C."),
  spo2: g(
    "Geste : oxymètre sur un doigt chaud, sans vernis ; lis après stabilisation de la courbe.",
    "Normal : ≥ 95 % à l'air ambiant (cible 88–92 % chez l'insuffisant respiratoire chronique).",
  ),
  glycemie: g("Geste : désinfecte, pique la face latérale de la pulpe, essuie la première goutte.", "Normal : 0,70–1,10 g/L à jeun ; hypoglycémie < 0,70 g/L."),
  poids: g("Geste : pèse le patient déshabillé, sur la même balance à chaque fois.", "Calcule : IMC = poids (kg) / taille² (m) — normal de 18,5 à 24,9."),
  taille: g("Geste : debout, pieds joints, dos contre la toise (avant 2 ans : couché)."),
  eva: g(
    "Question : « De 0 à 10, combien avez-vous mal ? 0, c'est rien ; 10, la pire douleur imaginable. »",
    "Note : au repos et à la mobilisation ; réévalue après l'antalgique.",
  ),
  trc: g(
    "Geste : appuie 5 s sur la pulpe d'un doigt ou sur le sternum, relâche et compte le temps de recoloration.",
    "Normal : < 3 s ; allongé = hypoperfusion (choc, déshydratation).",
  ),
  pc: g("Geste : mètre ruban passant par la glabelle et la protubérance occipitale ; garde la plus grande mesure.", "Note : reporte-le sur la courbe (percentiles)."),
  courbes: g("Comment : reporte poids, taille et PC sur les courbes du carnet ; une cassure de courbe compte plus qu'une valeur isolée."),
  hydratation: g(
    "Cherche : perte de poids, pli cutané persistant, yeux creux, fontanelle déprimée, muqueuses sèches, TRC allongé, oligurie, tachycardie.",
    "Évalue : déshydratation < 5 % légère · 5–10 % modérée · > 10 % sévère (choc).",
  ),
  gravite: g(
    "Cherche : FR ≥ 22, PAS ≤ 100 mmHg, confusion (qSOFA ≥ 2), marbrures, TRC > 3 s, oligurie, purpura, SpO₂ basse.",
    "Pourquoi : repère le sepsis et le choc septique, à traiter dans l'heure.",
  ),
  diurese: g("Comment : mesure sur 24 h (ou par heure si le patient est sondé).", "Pathologique : oligurie < 500 mL/24 h, anurie < 100 mL/24 h, polyurie > 3 L/24 h."),
  tour_taille: g(
    "Geste : mètre ruban à mi-distance entre la dernière côte et la crête iliaque, en fin d'expiration.",
    "Pathologique : ≥ 94 cm chez l'homme, ≥ 80 cm chez la femme = obésité abdominale.",
  ),
  pam: g("Calcule : PAM = (PAS + 2 × PAD) / 3.", "Cible : ≥ 65 mmHg dans le choc."),
  diurese_h: g("Geste : sonde urinaire, mesure horaire.", "Normal : ≥ 0,5 mL/kg/h ; en dessous pendant 6 h = insuffisance rénale aiguë (KDIGO)."),

  // ——— Cardio-vasculaire ———
  cv_inspection: g(
    "Position : couché à 45°, torse nu, tête tournée vers la gauche.",
    "Cherche : cicatrice (sternotomie), déformation thoracique, choc de pointe visible, turgescence jugulaire (> 3 cm au-dessus de l'angle de Louis), reflux hépato-jugulaire, cyanose.",
  ),
  cv_palpation: g(
    "Position : décubitus dorsal puis latéral gauche.",
    "Geste : paume à plat sur la région précordiale — choc de pointe au 5e espace intercostal gauche, sur la ligne médio-claviculaire.",
    "Pathologique : choc de pointe dévié en bas et en dehors (cardiomégalie), frémissement (thrill), signe de Harzer (ventricule droit).",
  ),
  cv_signes: g("Comment : coche ce que tu entends, puis décris chaque anomalie dans « Auscultation » (temps, foyer, irradiation, intensité)."),
  cv_auscultation: g(
    "Position : décubitus, puis latéral gauche (foyer mitral, roulement), puis assis penché en avant en expiration (insuffisance aortique).",
    "Foyers : aortique (2e espace intercostal droit), pulmonaire (2e gauche), tricuspide (bas du sternum), mitral (pointe).",
    "Geste : membrane pour les bruits aigus, cloche pour les graves (B3, B4, roulement) ; palpe le pouls carotidien en même temps pour situer systole et diastole.",
    "Normal : B1 B2 réguliers, sans souffle ni bruit surajouté.",
    "Pathologique : souffle (temps, foyer, irradiation, intensité sur 6), galop, frottement péricardique, clic.",
  ),
  cv_pouls: g(
    "Geste : palpe les deux côtés en même temps — radiaux, huméraux, fémoraux, poplités, pédieux, tibiaux postérieurs ; les carotides un côté à la fois.",
    "Normal : tous perçus et symétriques.",
    "Pathologique : pouls aboli ou asymétrique (ischémie, dissection) ; fémoraux faibles et retardés (coarctation).",
  ),
  cv_ta_bras: g(
    "Geste : TA aux deux bras, l'un après l'autre, dans les mêmes conditions.",
    "Pathologique : différence > 20 mmHg de systolique → dissection aortique, sténose sous-clavière.",
  ),
  cv_orthostatisme: g(
    "Geste : TA après 5 min couché, puis à 1 et 3 min debout.",
    "Pathologique : baisse ≥ 20 mmHg de systolique ou ≥ 10 mmHg de diastolique = hypotension orthostatique.",
  ),
  cv_membres: g(
    "Geste : appuie 5 s sur la face interne du tibia et derrière la malléole (godet) ; palpe les mollets ; inspecte les varices.",
    "Pathologique : œdème blanc, mou, indolore, prenant le godet (cardiaque, rénal) ; mollet tendu et douloureux (phlébite).",
  ),
  cv_peripherique: g(
    "Geste : regarde les mains, les ongles, les paupières, les yeux, les tendons.",
    "Cherche : faux panaris d'Osler, placards de Janeway, hémorragies en flammèches sous les ongles (endocardite) ; xanthélasma, arc cornéen, xanthomes tendineux (dyslipidémie) ; hippocratisme digital.",
  ),

  // ——— Pleuro-pulmonaire ———
  pp_inspection: g(
    "Position : assis, torse nu, de face puis de dos.",
    "Cherche : FR, signes de lutte (tirage, battement des ailes du nez, balancement thoraco-abdominal), thorax en tonneau, asymétrie, cyanose, hippocratisme digital.",
  ),
  pp_palpation: g(
    "Geste : mains à plat dans le dos, le patient dit « trente-trois » → vibrations vocales ; puis pouces sur la ligne médiane, inspiration profonde → ampliation.",
    "Normal : vibrations bien transmises et symétriques.",
    "Pathologique : augmentées = condensation ; diminuées ou abolies = épanchement pleural, pneumothorax.",
  ),
  pp_percussion: g(
    "Geste : majeur gauche bien à plat dans un espace intercostal, frappe sa 2e phalange avec le majeur droit (mouvement du poignet), de haut en bas, en comparant les deux côtés.",
    "Normal : sonorité normale et symétrique.",
    "Pathologique : matité (condensation, épanchement liquidien) ; tympanisme (pneumothorax, emphysème).",
  ),
  pp_signes: g("Comment : coche les bruits entendus, puis précise siège, temps respiratoire et modification à la toux dans « Auscultation »."),
  pp_auscultation: g(
    "Position : assis, bouche ouverte, respiration ample et lente par la bouche.",
    "Geste : membrane, de haut en bas, symétriquement — faces postérieure, latérales et antérieure ; fais tousser.",
    "Normal : murmure vésiculaire bien perçu et symétrique, sans bruit surajouté.",
    "Pathologique : crépitants (pneumonie, OAP, fibrose), ronchi (bronches), sibilants (asthme, BPCO), frottement pleural, souffle tubaire.",
  ),
  pp_gravite: g(
    "Cherche : FR > 30/min, SpO₂ < 90 %, tirage, balancement thoraco-abdominal, parole impossible, cyanose, sueurs, troubles de conscience, astérixis (hypercapnie), signes droits aigus.",
    "Pourquoi : impose oxygène, gaz du sang et avis de réanimation.",
  ),

  // ——— Abdomen ———
  ab_inspection: g(
    "Position : décubitus dorsal, bras le long du corps, jambes légèrement fléchies, abdomen découvert du sternum au pubis.",
    "Cherche : distension, cicatrices, circulation veineuse collatérale, ondulations péristaltiques, voussure, respiration abdominale (absente dans la péritonite).",
  ),
  ab_signes: g("Comment : coche les anomalies trouvées, puis localise et décris chacune en palpation ou en percussion."),
  ab_palpation: g(
    "Geste : mains réchauffées, à plat ; commence loin de la zone douloureuse en regardant le visage du patient ; superficielle puis profonde, dans les 9 quadrants ; foie et rate à l'inspiration.",
    "Normal : abdomen souple, dépressible, indolore, sans masse ni organomégalie.",
    "Pathologique : défense, contracture (péritonite), masse (siège, taille, mobilité), hépatomégalie, splénomégalie.",
  ),
  ab_manoeuvres: g(
    "Murphy : doigts sous le rebord costal droit, inspiration profonde → arrêt respiratoire douloureux = cholécystite.",
    "McBurney : douleur au tiers externe de la ligne ombilic–épine iliaque antéro-supérieure droite = appendicite.",
    "Blumberg : décompression brutale douloureuse = irritation péritonéale.",
    "Rovsing : appui en fosse iliaque gauche, douleur à droite.",
    "Psoïtis : flexion de la cuisse contre résistance douloureuse.",
    "Flot : chiquenaude sur un flanc perçue sur l'autre = ascite abondante.",
  ),
  ab_percussion: g(
    "Geste : percute des flancs vers l'ombilic, puis en décubitus latéral (matité déclive mobile) ; flèche hépatique sur la ligne médio-claviculaire.",
    "Normal : tympanisme péri-ombilical, flèche hépatique de 10 à 12 cm.",
    "Pathologique : matité déclive mobile (ascite), disparition de la matité pré-hépatique (pneumopéritoine), tympanisme diffus (occlusion).",
  ),
  ab_auscultation: g(
    "Geste : membrane posée au moins 1 min autour de l'ombilic.",
    "Normal : bruits hydro-aériques présents.",
    "Pathologique : silence (iléus, péritonite), bruits métalliques en rafales (occlusion mécanique), souffle (anévrisme, sténose artérielle).",
  ),
  ab_herniaires: g(
    "Position : debout puis couché.",
    "Geste : palpe les orifices inguinaux, cruraux et ombilical ; fais tousser (impulsion à la toux).",
    "Pathologique : tuméfaction impulsive et réductible (hernie) ; dure, douloureuse, non impulsive, non réductible = hernie étranglée (urgence).",
  ),
  ab_tr: g(
    "Position : décubitus latéral gauche cuisses fléchies, ou décubitus dorsal cuisses fléchies et écartées.",
    "Geste : préviens le patient, doigtier lubrifié, introduction douce de l'index ; explore les parois, la prostate ou le cul-de-sac de Douglas, puis regarde le doigtier.",
    "Pathologique : masse, Douglas douloureux (péritonite pelvienne), sang ou méléna, fécalome.",
  ),
  ab_ihc_htp: g(
    "Cherche : insuffisance hépatocellulaire — ictère, angiomes stellaires, érythrose palmaire, ongles blancs, flapping, fœtor ; hypertension portale — circulation veineuse collatérale, splénomégalie, ascite.",
  ),

  // ——— Uro-néphrologie ———
  ur_lombaires: g(
    "Position : assis penché en avant, puis couché.",
    "Geste : palpation bimanuelle (contact lombaire), puis ébranlement : main à plat sur la fosse lombaire, frappe douce du poing.",
    "Pathologique : contact lombaire (gros rein), ébranlement douloureux (pyélonéphrite, colique néphrétique).",
  ),
  ur_points: g(
    "Geste : appuie sur les points urétéraux supérieurs (bord externe du grand droit, à hauteur de l'ombilic) et moyens (union du tiers externe et du tiers moyen de la ligne bi-iliaque).",
    "Pathologique : douleur = obstacle ou infection de l'uretère.",
  ),
  ur_vessie: g("Geste : palpe et percute l'hypogastre.", "Pathologique : globe vésical = matité convexe vers le haut, tendue, envie pressante à la palpation (rétention)."),
  ur_oge: g(
    "Position : debout puis couché.",
    "Geste : inspecte, puis palpe testicule, épididyme et cordon de chaque côté ; regarde le méat.",
    "Pathologique : bourse augmentée (hydrocèle : transillumination positive), testicule douloureux et ascensionné (torsion), écoulement urétral.",
  ),
  ur_bu: g(
    "Geste : bandelette dans des urines fraîches du milieu du jet, lecture au temps indiqué sur le flacon.",
    "Cherche : leucocytes et nitrites (infection), sang, protéines, glucose, cétones.",
  ),
  ur_diurese: g(
    "Comment : mesure sur 24 h (ou par heure si sondé) ; note couleur et aspect.",
    "Pathologique : oligurie < 500 mL/24 h, anurie < 100 mL/24 h, polyurie > 3 L/24 h, urines troubles ou rouges.",
  ),
  ur_abord: g(
    "Geste : inspecte la fistule artério-veineuse, palpe le frémissement (thrill), ausculte le souffle continu ; inspecte le point d'entrée du cathéter.",
    "Pathologique : thrill absent (thrombose), rougeur, écoulement (infection), anévrisme.",
  ),
  ur_bourses: g(
    "Geste : palpe chaque testicule entre le pouce et deux doigts, puis l'épididyme et le cordon ; transillumine une grosse bourse.",
    "Pathologique : testicule dur et irrégulier (tumeur) ; testicule ascensionné et douloureux (torsion : urgence avant 6 h).",
  ),
  ur_tr: g(
    "Position : décubitus latéral gauche ou genu-pectorale, vessie vide.",
    "Normal : prostate de la taille d'une châtaigne, lisse, élastique, sillon médian perçu, indolore.",
    "Pathologique : nodule dur et irrégulier (cancer) ; prostate chaude et très douloureuse (prostatite : pas de massage) ; hypertrophie homogène (HBP).",
  ),

  // ——— Neurologie ———
  ne_conscience: g(
    "Geste : appelle, puis stimule (pression sus-orbitaire ou du lit unguéal) : yeux (1–4), verbal (1–5), moteur (1–6).",
    "Normal : GCS 15/15 ; coma si GCS ≤ 8.",
  ),
  ne_fonctions: g(
    "Comment : orientation (temps, lieu, personnes), mémoire (rappel de 3 mots), langage (dénommer, comprendre, répéter, écrire), praxies, calcul.",
    "Pathologique : aphasie, désorientation, héminégligence, troubles de la mémoire.",
  ),
  ne_nc: g(
    "Geste : odorat (I) ; acuité, champ visuel, pupilles et réflexe photomoteur (II, III) ; oculomotricité (III, IV, VI) ; sensibilité de la face, mastication, réflexe cornéen (V) ; plisser le front, fermer les yeux, sourire (VII) ; audition (VIII) ; voile et déglutition (IX, X) ; hausser les épaules (XI) ; tirer la langue (XII).",
    "Pathologique : paralysie faciale centrale (bas du visage seul) ou périphérique (toute l'hémiface).",
  ),
  ne_motricite: g(
    "Geste : Barré (bras tendus, paumes vers le haut, yeux fermés) et Mingazzini (couché, cuisses et genoux fléchis à 90°) pendant 20 s ; puis force segmentaire de 0 à 5 contre résistance, en comparant les deux côtés.",
    "Normal : force 5/5 aux quatre membres, pas de chute aux manœuvres.",
    "Pathologique : déficit (hémi-, para-, tétra-, monoplégie), chute du membre.",
  ),
  ne_tonus: g(
    "Geste : patient détendu, mobilise passivement coude, poignet et genou à différentes vitesses.",
    "Pathologique : spasticité (pyramidale, « en lame de canif », dépendante de la vitesse) ; rigidité (extrapyramidale, « en tuyau de plomb », roue dentée) ; hypotonie.",
  ),
  ne_reflexes: g(
    "Geste : marteau tenu lâche, muscle détendu, frappe le tendon et compare droite et gauche — bicipital (C5), stylo-radial (C6), tricipital (C7), rotulien (L4), achilléen (S1) ; puis cutané plantaire (bord externe de la plante, du talon vers les orteils).",
    "Normal : réflexes présents et symétriques, cutané plantaire en flexion.",
    "Pathologique : vifs, diffusés, polycinétiques avec Babinski (extension du gros orteil) = syndrome pyramidal ; abolis = atteinte périphérique.",
  ),
  ne_sensibilite: g(
    "Geste : yeux fermés — tact (coton), douleur (pique-touche), chaud et froid, position du gros orteil (proprioception), diapason sur les reliefs osseux (vibration) ; de distal à proximal, en comparant les deux côtés.",
    "Cherche : niveau sensitif (moelle), atteinte d'un hémicorps, en chaussettes (polyneuropathie), radiculaire.",
  ),
  ne_coordination: g(
    "Geste : doigt-nez et talon-genou, yeux ouverts puis fermés ; marionnettes (mouvements alternatifs rapides) ; Romberg (pieds joints, yeux fermés).",
    "Pathologique : dysmétrie, adiadococinésie (cérébelleux) ; Romberg positif = trouble proprioceptif ou vestibulaire.",
  ),
  ne_mouvements: g(
    "Geste : observe au repos, bras tendus, puis pendant un mouvement (doigt-nez) ; bras tendus, poignets en extension pour l'astérixis.",
    "Cherche : tremblement de repos (parkinsonien) ou d'action, myoclonies, chorée, astérixis (encéphalopathie), fasciculations.",
  ),
  ne_marche: g(
    "Geste : regarde la marche normale, sur les pointes, sur les talons, en tandem, le demi-tour.",
    "Pathologique : fauchage (hémiplégie), ébrieuse (cérébelleux), talonnante (proprioceptive), à petits pas (parkinsonienne), steppage (nerf fibulaire).",
  ),
  ne_meninge: g(
    "Geste : couché à plat — flexion passive de la nuque ; Kernig (flexion de la cuisse genou tendu → flexion réflexe du genou) ; Brudzinski (flexion de la nuque → flexion des genoux).",
    "Pathologique : raideur méningée et fièvre = méningite jusqu'à preuve du contraire (ponction lombaire).",
  ),
  ne_sphincters: g(
    "Question : « Vous arrivez à vous retenir ? Des fuites d'urines ou de selles ? Du mal à uriner ? »",
    "Pathologique : rétention ou incontinence avec déficit = atteinte de la moelle ou de la queue de cheval (urgence).",
  ),
  gcs_detail: g(
    "Comment : Y (1–4) + V (1–5) + M (1–6), noté en détail (ex. Y3 V4 M6 = 13) ; c'est la meilleure réponse motrice qui compte.",
    "Grave : GCS ≤ 8 = coma → protéger les voies aériennes ; une baisse de 2 points ou plus = aggravation.",
  ),
  pupilles: g(
    "Geste : lampe dans chaque œil ; compare taille et symétrie, réflexe photomoteur direct et consensuel.",
    "Pathologique : mydriase aréactive d'un côté = engagement temporal (urgence neurochirurgicale) ; myosis serré des deux côtés (opiacés, protubérance).",
  ),
  crane: g(
    "Geste : palpe tout le scalp (plaie, hématome, embarrure) ; cherche un écoulement clair du nez ou de l'oreille (LCR), des ecchymoses en lunettes ou derrière l'oreille (signe de Battle).",
    "Pathologique : ces signes = fracture de la base du crâne.",
  ),
  rachis: g(
    "Geste : en traumatologie, rachis immobilisé ; palpe les épineuses de haut en bas sans mobiliser ; teste force et sensibilité pour fixer un niveau.",
    "Pathologique : douleur exquise, déformation, niveau sensitif ou moteur, priapisme, rétention.",
  ),

  // ——— Ostéo-articulaire ———
  oa_inspection: g(
    "Position : debout puis couché, articulations découvertes ; compare toujours au côté opposé.",
    "Cherche : déformation, tuméfaction, rougeur, amyotrophie, attitude vicieuse, désaxation (varus, valgus).",
  ),
  oa_palpation: g(
    "Geste : dos de la main pour la chaleur ; palpe l'interligne, les culs-de-sac (épanchement), les insertions tendineuses (enthèses).",
    "Pathologique : chaleur et gonflement = arthrite ; douleur de l'interligne (ménisque, arthrose) ; synovite.",
  ),
  oa_mobilite: g(
    "Geste : mobilité active puis passive, mesurée en degrés (goniomètre), comparée au côté sain.",
    "Pathologique : limitation, douleur en fin de course, craquements, laxité.",
  ),
  oa_manoeuvres: g(
    "Lasègue : couché, élévation de la jambe tendue → douleur radiculaire avant 60° = sciatique.",
    "Choc rotulien : chasse le liquide du cul-de-sac sous-quadricipital, puis appuie sur la rotule → choc = épanchement du genou.",
    "Tiroirs et Lachman : genou fléchi, tire le tibia vers l'avant (ligament croisé antérieur) ou pousse-le en arrière (postérieur).",
    "Squeeze test : serre latéralement les métacarpo- ou métatarso-phalangiennes → douleur = synovite (polyarthrite).",
  ),
  oa_rachis: g(
    "Geste : de profil (lordose, cyphose) et de dos (scoliose, gibbosité en flexion) ; palpe et percute les épineuses ; mesure la distance doigts-sol et l'indice de Schober.",
    "Pathologique : raideur (spondyloarthrite : Schober allongé de moins de 4 cm), douleur exquise (tassement, spondylodiscite).",
  ),
  oa_mesures: g(
    "Schober : repère L5 et un point 10 cm au-dessus ; en flexion maximale, la distance doit atteindre au moins 14 à 15 cm.",
    "Doigts-sol : flexion en avant genoux tendus, distance en cm.",
    "Ajoute : flèches occipitale et cervicale, ampliation thoracique.",
  ),
  oa_sacro: g(
    "Geste : compression et écartement du bassin, cisaillement, appui sur une jambe, pression directe des sacro-iliaques.",
    "Pathologique : douleur fessière reproduite = sacro-iliite.",
  ),
  oa_compte: g(
    "Comment : compte les articulations douloureuses et les articulations gonflées parmi les 28 du DAS28 (épaules, coudes, poignets, métacarpo-phalangiennes, interphalangiennes proximales, genoux).",
    "Pourquoi : mesure l'activité de la polyarthrite.",
  ),

  // ——— Peau, endocrinologie, hématologie ———
  cu_signes: g("Comment : identifie la lésion élémentaire (macule, papule, vésicule, bulle, pustule, nodule, ulcération, squame…) avant toute interprétation."),
  cu_lesions: g(
    "Comment : toute la peau à la lumière du jour, cuir chevelu, plis, paumes, plantes, muqueuses et ongles compris.",
    "Décris : lésion élémentaire, couleur, taille, nombre, topographie, groupement, vitropression (un érythème s'efface, un purpura ne s'efface pas).",
  ),
  cu_muqueuses: g("Geste : bouche (langue, gencives, palais, joues), conjonctives, organes génitaux.", "Cherche : érosions, aphtes, bulles, énanthème, candidose."),
  cu_phaneres: g("Cherche : alopécie (diffuse, en plaques), ongles (ponctuations, décollement, stries, koïlonychie, leuconychie), pilosité."),
  nikolsky: g(
    "Geste : frotte doucement la peau saine avec la pulpe du doigt.",
    "Pathologique : l'épiderme se décolle = Nikolsky positif (nécrolyse épidermique toxique, pemphigus) → urgence.",
  ),
  en_thyroide: g(
    "Position : assis, cou légèrement en extension ; place-toi derrière le patient.",
    "Geste : palpe la thyroïde avec la pulpe des doigts et fais avaler une gorgée d'eau (le goitre monte à la déglutition) ; ausculte à la recherche d'un souffle.",
    "Note : taille, consistance, nodule (taille, mobilité), sensibilité, ganglions, souffle (maladie de Basedow).",
  ),
  en_signes: g(
    "Cherche : thyrotoxicose (tachycardie, tremblement fin, sueurs, amaigrissement, rétraction palpébrale, exophtalmie) ou hypothyroïdie (bradycardie, peau sèche, frilosité, infiltration, réflexes lents).",
  ),
  en_pieds: g(
    "Geste : inspecte la plante, les espaces entre les orteils et les ongles ; palpe les pouls pédieux et tibiaux postérieurs ; monofilament de 10 g sur 3 points plantaires ; diapason sur le gros orteil.",
    "Pathologique : plaie, mal perforant, déformation, hyperkératose, perte de sensibilité = pied à risque.",
  ),
  en_morpho: g(
    "Cherche : obésité androïde, vergetures pourpres larges, bosse de bison (Cushing) ; mélanodermie (Addison) ; exophtalmie (Basedow) ; acanthosis nigricans (insulinorésistance) ; traits épaissis (acromégalie).",
  ),
  hm_rate: g(
    "Position : décubitus dorsal puis latéral droit.",
    "Geste : main à plat, de la fosse iliaque droite vers le rebord costal gauche, pendant l'inspiration ; percute l'espace de Traube.",
    "Pathologique : rate palpable = splénomégalie (mesurée en cm sous le rebord costal).",
  ),
  hm_foie: g(
    "Geste : cherche le bord inférieur du foie de la fosse iliaque droite vers le rebord costal, à l'inspiration ; mesure la flèche hépatique.",
    "Note : débord, bord (mousse ou tranchant), consistance, surface, sensibilité.",
  ),
  hm_hemorragique: g(
    "Cherche : purpura (ne s'efface pas à la vitropression), ecchymoses, hématomes, saignement des gencives, épistaxis, bulles hémorragiques dans la bouche (gravité).",
  ),
  hm_os: g(
    "Geste : appuie sur le sternum, percute les os longs et le rachis.",
    "Pathologique : douleur osseuse provoquée = infiltration de la moelle (leucémie aiguë, myélome, métastases).",
  ),

  // ——— Infectiologie, oncologie ———
  inf_foyer: g(
    "Comment : examen de la tête aux pieds à la recherche du foyer — ORL et dents, poumons, cœur (un souffle nouveau = endocardite), abdomen, fosses lombaires, peau, articulations, méninges, points de ponction et cathéters.",
  ),
  inf_porte: g("Cherche : plaie, intertrigo, ongle incarné, abcès dentaire, cathéter, sonde, piqûre ou morsure."),
  inf_hsm: g(
    "Geste : palpe le foie et la rate (décubitus latéral droit pour la rate).",
    "Pourquoi : une splénomégalie fébrile oriente vers brucellose, leishmaniose, typhoïde, paludisme, endocardite.",
  ),
  inf_eruption: g("Geste : vitropression de toute lésion.", "Urgence : purpura fébrile qui s'étend = purpura fulminans → antibiotique immédiat."),
  site_tumoral: g("Comment : inspecte et palpe la tumeur ou la cicatrice : taille (cm), consistance, fixité, peau en regard, ulcération, ganglions de drainage."),
  extension: g("Cherche : ganglions (sus-claviculaires), hépatomégalie nodulaire, ascite, épanchement pleural, douleurs osseuses, signes neurologiques."),

  // ——— Traumatologie, chirurgie ———
  re_inspection: g(
    "Cherche : déformation (angulation, raccourcissement, rotation), œdème, ecchymose, plaie en regard (fracture ouverte : classe-la selon Cauchoix).",
    "Toujours : compare avec le côté sain.",
  ),
  re_palpation: g(
    "Geste : palpe doucement, d'abord à distance puis vers le foyer.",
    "Cherche : douleur exquise, déformation, chaleur ; ne recherche jamais volontairement une mobilité anormale.",
  ),
  re_mobilite: g("Comment : mobilité active douce ; si une fracture est suspectée, pas de mobilisation forcée — immobilise d'abord, radiographie ensuite."),
  re_manoeuvres: g(
    "Comment : tests propres à la région si la douleur le permet — Lachman et tiroirs au genou, testing de la coiffe à l'épaule, tabatière anatomique au poignet (scaphoïde).",
    "Urgence : douleur croissante à l'étirement passif des muscles = syndrome des loges.",
  ),
  vasculaire: g(
    "Geste : pouls en aval, TRC, chaleur et coloration des extrémités, comparés au côté sain.",
    "Urgence : membre froid, pâle, sans pouls = lésion artérielle.",
  ),
  nerveux: g(
    "Geste : sensibilité et motricité en aval de la lésion (ex. nerf radial : extension du poignet et du pouce, sensibilité de la face dorsale de la 1re commissure).",
    "Note : avant et après toute réduction ou immobilisation.",
  ),
  lesions_associees: g("Comment : examen complet de la tête aux pieds — crâne, rachis, thorax, abdomen, bassin — surtout après un traumatisme à haute énergie."),
  pouls_detail: g(
    "Geste : fémoral (milieu du pli inguinal), poplité (creux poplité, genou fléchi, bout des doigts des deux mains), pédieux (dos du pied, entre 1er et 2e métatarsiens), tibial postérieur (derrière la malléole interne).",
    "Note : présent, diminué ou aboli, de chaque côté.",
  ),
  souffles: g("Geste : stéthoscope posé sans appuyer sur les carotides, l'aorte abdominale, les fémorales.", "Pathologique : souffle systolique = sténose artérielle."),
  ips: g(
    "Geste : patient couché depuis 10 min ; pression systolique à la cheville (sonde doppler sur la pédieuse et la tibiale postérieure) ÷ pression systolique humérale la plus haute.",
    "Normal : 0,9 à 1,3 · AOMI < 0,9 · ischémie critique < 0,5 · > 1,3 = artères incompressibles (diabète).",
  ),
  buerger: g(
    "Geste : jambes surélevées à 45° pendant 1 à 2 min, puis pendantes au bord du lit.",
    "Pathologique : pâleur à l'élévation puis recoloration lente et érythrose de déclivité = ischémie sévère.",
  ),
  trophique: g("Cherche : peau fine et dépilée, ongles épais, ulcère (siège, taille, fond), nécrose, gangrène."),
  veineux: g(
    "Geste : debout — varices, œdème, dermite ocre, ulcère veineux (malléole interne) ; mollet (phlébite).",
    "Note : le signe de Homans est peu fiable — appuie-toi sur le score de Wells.",
  ),
  drainage: g("Note : siège et type du drain, bullage (fuite aérienne), oscillations à la respiration, aspect et quantité du liquide (mL/24 h)."),
  oge_enfant: g(
    "Geste : vérifie la position des testicules (palpe le canal inguinal), le méat (hypospadias), les bourses (hydrocèle, hernie : transillumination).",
    "Urgence : bourse aiguë douloureuse = torsion jusqu'à preuve du contraire.",
  ),
  malformations: g("Comment : examen systématique — face, palais, oreilles, rachis, anus, membres, doigts, OGE, souffle cardiaque."),

  moment_op: g("Note : préopératoire, ou postopératoire avec le jour (J0, J1…) — l'examen et la surveillance en dépendent."),
  intervention: g("Note : date, intervention, voie d'abord, type d'anesthésie, constatations et incidents opératoires (compte rendu opératoire)."),
  suivi_op: g(
    "Cherche : cicatrice (rougeur, écoulement, désunion), drains (aspect, quantité), reprise du transit (gaz, selles), douleur (EVA), mollets (phlébite), température, diurèse, premier lever.",
  ),

  // ——— Maxillo-facial ———
  exo_inspection: g("Cherche : asymétrie faciale, tuméfaction (siège, peau en regard), plaie, fistule cutanée, ecchymose, enfoncement."),
  exo_palpation: g(
    "Geste : palpe en comparant les deux côtés les reliefs osseux (rebords orbitaires, pommettes, arcades zygomatiques, mandibule) et la sensibilité (V2, V3).",
    "Pathologique : marche d'escalier, mobilité anormale, crépitation, hypoesthésie (nerf infra-orbitaire ou alvéolaire inférieur).",
  ),
  ouverture: g("Geste : mesure la distance entre les incisives, bouche grande ouverte.", "Normal : ≥ 40 mm (3 travers de doigt) ; moins = trismus (infection, fracture, ATM)."),
  atm: g("Geste : doigts juste devant les tragus pendant l'ouverture et la fermeture.", "Cherche : douleur, craquement, ressaut, déviation de la mandibule."),
  adp_face: g("Geste : palpe les aires sous-mentales, sous-mandibulaires, jugulo-carotidiennes, parotidiennes et spinales."),
  hygiene: g("Note : plaque, tartre, état des gencives (saignement, récession), halitose."),
  denture: g("Comment : formule dentaire (numérotation FDI) — dents absentes, cariées, obturées, mobiles, prothèses ; percute la dent suspecte (douloureuse si causale)."),
  muqueuses_buccales: g(
    "Geste : abaisse-langue et lumière — joues, plancher, bords de langue, palais, gencives, vestibules.",
    "Pathologique : ulcération de plus de 15 jours (biopsie), leucoplasie, tuméfaction, fistule.",
  ),
  articule: g(
    "Geste : fais serrer les dents doucement et regarde l'engrènement.",
    "Pathologique : trouble de l'articulé = fracture de la mandibule ou du maxillaire jusqu'à preuve du contraire.",
  ),

  // ——— Brûlures ———
  scb: g(
    "Comment : règle des 9 de Wallace chez l'adulte (tête 9 %, chaque membre supérieur 9 %, tronc 18 % devant et 18 % derrière, chaque membre inférieur 18 %, périnée 1 %) ; paume du patient, doigts compris ≈ 1 % ; table de Lund et Browder chez l'enfant.",
    "Note : ne compte pas le 1er degré.",
  ),
  profondeur: g(
    "Repères : 1er degré = érythème douloureux · 2e superficiel = phlyctènes, fond rouge, très douloureux · 2e profond = fond blanc rosé, peu douloureux · 3e = cartonné, blanc ou brun, indolore, sans recoloration.",
  ),
  localisations: g("Cherche : visage et cou, mains, pieds, périnée, plis de flexion, brûlures circulaires (effet garrot → incisions de décharge)."),
  description_brulure: g("Comment : zone par zone, profondeur et pourcentage, en précisant les phlyctènes, l'aspect du fond et la recoloration."),
  inhalation: g(
    "Cherche : brûlure de la face, vibrisses brûlées, suies dans la bouche ou les crachats, voix rauque, toux, stridor.",
    "Urgence : risque d'œdème laryngé → intubation précoce.",
  ),

  // ——— Pédiatrie, néonatologie ———
  fontanelle: g("Geste : enfant calme, tenu à la verticale ; palpe la fontanelle antérieure à plat.", "Pathologique : bombée (HTIC, méningite) ; déprimée (déshydratation)."),
  lutte: SILVERMAN,
  silverman: SILVERMAN,
  orl: g(
    "Geste : otoscope en tirant le pavillon en arrière et en bas chez le nourrisson ; abaisse-langue pour la gorge, l'enfant bien tenu.",
    "Cherche : tympan rouge et bombé (otite moyenne aiguë), angine, rhinopharyngite.",
  ),
  coloration: g("Cherche : rose, cyanose (centrale : lèvres et langue), ictère (dans les 24 premières heures = pathologique), pâleur, érythrose, marbrures."),
  cri: g("Normal : cri vigoureux.", "Pathologique : faible, geignard ou aigu (atteinte neurologique, infection)."),
  tonus_nne: g("Geste : tiré-assis (redressement de la tête), suspension ventrale.", "Normal : quadriflexion, bon tonus axial et périphérique."),
  reflexes_archaiques: g(
    "Geste : Moro (lâche la tête de quelques cm → extension et abduction des bras puis embrassement), succion, points cardinaux, grasping, marche automatique.",
    "Pathologique : absents ou asymétriques (souffrance cérébrale, paralysie du plexus brachial).",
  ),
  fontanelles: g(
    "Geste : palpe les fontanelles antérieure et postérieure et les sutures, enfant calme.",
    "Pathologique : bombée, très large, ou fermée (craniosténose), chevauchement des sutures.",
  ),
  cardio_nne: g(
    "Geste : ausculte le cœur, palpe les pouls fémoraux, mesure la SpO₂ à la main droite et à un pied.",
    "Pathologique : souffle, fémoraux absents (coarctation), écart de SpO₂ > 3 % (cardiopathie dépendante du canal artériel).",
  ),
  abdo_nne: g(
    "Geste : palpe l'abdomen (foie à 1–2 cm du rebord costal), inspecte le cordon (2 artères et 1 veine), cherche une distension.",
    "Pathologique : masse, distension, omphalite.",
  ),
  oge_anus: g("Geste : vérifie la perméabilité de l'anus, l'émission du méconium (avant 48 h), les testicules en place, le méat, des OGE bien différenciés."),
  hanches: g(
    "Geste : Ortolani (cuisse fléchie, abduction → ressaut de réduction) et Barlow (adduction, pression vers l'arrière → luxation).",
    "Pathologique : ressaut ou instabilité = hanche luxable → échographie.",
  ),

  poids_naissance: g(
    "Geste : nouveau-né nu, sur une balance tarée.",
    "Repères : 2 500 à 4 000 g à terme ; < 2 500 g = petit poids de naissance ; reporte-le sur la courbe selon le terme (hypotrophie < 10e percentile).",
  ),
  taille_naissance: g("Geste : toise horizontale, tête contre la butée, jambe tendue, pied à angle droit.", "Normal : environ 50 cm à terme."),

  // ——— Obstétrique, gynécologie ———
  hu: g(
    "Position : décubitus dorsal, vessie vide.",
    "Geste : mètre ruban du bord supérieur de la symphyse pubienne au fond utérin.",
    "Repère : ≈ 4 cm par mois jusqu'au 7e mois (28 cm), puis ≈ 30 cm à 8 mois et 32 cm à terme.",
  ),
  presentation: g(
    "Geste : manœuvres de Léopold — palpe le fond utérin, les flancs (le dos), puis le pôle inférieur (tête dure, ronde, ballottante = céphalique).",
    "Note : céphalique, siège ou transverse — à confirmer par l'échographie.",
  ),
  bcf: g(
    "Geste : doppler (ou stéthoscope de Pinard) du côté du dos fœtal ; prends le pouls maternel en même temps pour ne pas les confondre.",
    "Normal : 110–160 bpm.",
  ),
  cu: g("Geste : main posée sur le fond utérin pendant 10 min.", "Note : fréquence (par 10 min), durée, intensité, relâchement entre les contractions."),
  maf: g("Question : « Le bébé bouge comme d'habitude ? Moins qu'avant ? »", "Pathologique : diminution des mouvements = vitalité fœtale à vérifier (enregistrement du RCF)."),
  bishop: g(
    "Comment : dilatation, effacement, consistance, position du col, hauteur de la présentation (0 à 2 ou 0 à 3 chacun, total sur 13).",
    "Interprétation : ≥ 6–7 = col favorable au déclenchement.",
  ),
  preeclampsie: g(
    "Cherche : TA ≥ 140/90 avec protéinurie, céphalées, phosphènes, acouphènes, barre épigastrique, réflexes vifs, œdèmes, oligurie.",
    "Grave : TA ≥ 160/110, signes neurologiques, HELLP, oligurie → avis urgent.",
  ),
  bu_proteinurie: g(
    "Geste : bandelette dans des urines fraîches du milieu du jet.",
    "Pathologique : protéinurie ≥ 2+ avec HTA = prééclampsie jusqu'à preuve du contraire ; nitrites et leucocytes = infection.",
  ),
  speculum: g(
    "Position : position gynécologique (décubitus dorsal, cuisses fléchies et écartées).",
    "Geste : spéculum fermé, introduit en oblique, tourné puis ouvert pour exposer le col.",
    "Cherche : aspect du col, ectropion, lésion, saignement, leucorrhées ; frottis si indiqué.",
  ),
  toucher_vaginal: g(
    "Geste : deux doigts dans le vagin, l'autre main sur l'hypogastre (toucher bimanuel).",
    "Note : col ; utérus (taille, position, mobilité, sensibilité) ; annexes (masse, douleur) ; culs-de-sac (douleur du Douglas).",
  ),
  seins: g(
    "Position : assise, mains sur les hanches puis bras levés (inspection), puis couchée, main derrière la tête (palpation).",
    "Geste : pulpe des doigts, chaque quadrant et le prolongement axillaire, aréole et mamelon (écoulement), creux axillaires et sus-claviculaires.",
    "Note : nodule (siège en heures, taille, consistance, mobilité), rétraction, peau d'orange, écoulement.",
  ),
  vulve: g("Cherche : lésions, ulcérations, condylomes, leucorrhées, cicatrices, prolapsus à la poussée, fuite d'urine à la toux."),

  // ——— ORL ———
  otoscopie: g(
    "Geste : tire le pavillon en haut et en arrière chez l'adulte ; spéculum adapté, gestes doux.",
    "Normal : conduit libre, tympan gris nacré, triangle lumineux.",
    "Pathologique : tympan rouge et bombé (otite aiguë), perforation, rétraction, cholestéatome, bouchon.",
  ),
  acoumetrie: g(
    "Weber : diapason vibrant au sommet du crâne → latéralisé du côté sourd = surdité de transmission ; du côté sain = surdité de perception.",
    "Rinne : diapason sur la mastoïde puis devant l'oreille → mieux entendu par l'os (Rinne négatif) = surdité de transmission.",
  ),
  rhinoscopie: g(
    "Geste : spéculum nasal ou otoscope, tête légèrement en arrière.",
    "Cherche : déviation de la cloison, polypes, aspect de la muqueuse, croûtes, saignement (tache vasculaire).",
  ),
  bouche_pharynx: g(
    "Geste : abaisse-langue et lumière — amygdales, voile, luette, piliers, base de langue ; palpe si besoin.",
    "Pathologique : angine, voussure avec luette déviée (phlegmon), ulcération, tumeur.",
  ),
  larynx: g("Comment : miroir laryngé (laryngoscopie indirecte) ou nasofibroscopie : aspect et mobilité des cordes vocales."),
  cou: g(
    "Geste : palpe les aires ganglionnaires secteur par secteur, la thyroïde (à la déglutition) et les glandes salivaires.",
    "Note : siège, taille, consistance, mobilité, sensibilité de chaque masse.",
  ),
  vestibulaire: g(
    "Cherche : nystagmus spontané (sens, direction), Romberg, marche les yeux fermés, head impulse test, manœuvre de Dix-Hallpike.",
    "Périphérique : nystagmus horizonto-rotatoire dans une seule direction, Romberg latéralisé du côté atteint.",
  ),
  facial: g(
    "Geste : plisser le front, fermer fort les yeux, gonfler les joues, sourire, siffler.",
    "Périphérique : tout l'hémivisage (signe de Charles Bell) ; centrale : le front est épargné.",
  ),

  // ——— Ophtalmologie ———
  av_od: AV,
  av_og: AV,
  av_pres: g("Geste : échelle de Parinaud à 33 cm, avec la correction de près.", "Normal : P2."),
  annexes: g("Cherche : paupières (ptosis, chalazion, ectropion, entropion), voies lacrymales, orbite (exophtalmie, tuméfaction)."),
  sa_od: SA,
  sa_og: SA,
  pio: g("Geste : tonomètre à air pulsé ou à aplanation (Goldmann).", "Normal : 10–21 mmHg ; très élevée avec un œil rouge et douloureux = glaucome aigu."),
  fo_od: FO,
  fo_og: FO,
  oculomotricite: g(
    "Geste : fais suivre ton doigt dans les 9 directions du regard ; test de l'écran (cover test).",
    "Pathologique : diplopie, strabisme, limitation (paralysie du III, du IV ou du VI).",
  ),

  // ——— Psychiatrie ———
  vigilance: g(
    "Comment : vigilance, orientation dans le temps et l'espace, attention (soustraire 7 en série, mois à l'envers), mémoire.",
    "Pathologique : désorientation, inattention fluctuante = confusion → cause organique d'abord.",
  ),
  humeur: g(
    "Question : « Comment vous sentez-vous ces derniers temps ? Vous prenez encore plaisir aux choses ? »",
    "Cherche : tristesse, anhédonie, culpabilité, euphorie, irritabilité, labilité, anxiété.",
  ),
  cours_pensee: g("Cherche : accélération (tachypsychie, fuite des idées), ralentissement (bradypsychie), barrages, diffluence."),
  contenu_pensee: g("Cherche : idées délirantes (thème, mécanisme, adhésion, systématisation), obsessions, idées de ruine, de culpabilité, de persécution."),
  perceptions: g(
    "Question : « Vous entendez des voix quand personne n'est là ? Vous voyez des choses que les autres ne voient pas ? »",
    "Cherche : hallucinations (auditives, visuelles, cénesthésiques), attitude d'écoute.",
  ),
  comportement: g("Cherche : agitation ou ralentissement psychomoteur, bizarreries, stéréotypies, agressivité, retrait, catatonie."),
  instinct: g(
    "Question : « Comment dormez-vous ? Vous mangez ? »",
    "Cherche : insomnie (d'endormissement, réveil précoce), hypersomnie, anorexie, hyperphagie, troubles sexuels.",
  ),
  suicide: g(
    "Question (directe — la poser ne pousse pas à l'acte) : « Vous avez pensé à mourir, à vous faire du mal ? Vous avez imaginé comment ? Vous en avez les moyens ? »",
    "Évalue : idées, scénario, moyens, antécédents, facteurs protecteurs (RUD : risque, urgence, dangerosité).",
  ),
  insight: g(
    "Question : « Selon vous, qu'est-ce qui vous arrive ? Vous pensez avoir besoin de soins ? »",
    "Note : conscience des troubles, adhésion au traitement, jugement.",
  ),

  // ——— Rééducation ———
  bilan_articulaire: g(
    "Geste : amplitudes actives et passives au goniomètre, articulation par articulation, comparées au côté sain.",
    "Note : raideurs, rétractions, douleur en fin de course.",
  ),
  testing: g("Cotation (MRC) : 0 aucune contraction · 1 contraction sans mouvement · 2 mouvement sans pesanteur · 3 contre la pesanteur · 4 contre une résistance partielle · 5 force normale."),
  spasticite: g("Geste : mobilisation passive rapide du segment.", "Ashworth modifiée : 0 normal · 1 et 1+ légère · 2 modérée · 3 forte · 4 segment fixé."),
  sensibilite_mpr: g("Geste : tact, piqûre, chaud et froid, position des articulations, vibration — cartographie et comparaison au côté sain."),
  equilibre: g("Tests : Romberg, appui sur une jambe (en secondes), échelle de Berg ou de Tinetti."),
  marche: g("Note : périmètre, vitesse sur 10 m, boiterie, aides techniques ; Timed Up and Go (plus de 13,5 s = risque de chute)."),
  autonomie: g("Comment : MIF ou indice de Barthel — toilette, habillage, alimentation, continence, transferts, déplacements, escaliers."),
  objectifs: g("Question : « Qu'est-ce qui compte le plus pour vous de récupérer ? »", "Note : des objectifs concrets, mesurables, négociés avec le patient."),

  // ——— Urgences, réanimation, anesthésie ———
  abcde_a: g(
    "Cherche : le patient parle-t-il ? Bruits (stridor, ronflement, gargouillement), corps étranger, sang, vomissements.",
    "Action : libère les voies aériennes, aspire, canule ; intubation si GCS ≤ 8 ; protège le rachis cervical en traumatologie.",
  ),
  abcde_b: g("Cherche : FR, SpO₂, signes de lutte, ampliation et auscultation symétriques, pneumothorax compressif.", "Action : oxygène ; exsufflation d'un pneumothorax compressif."),
  abcde_c: g("Cherche : FC, TA, TRC, marbrures, pouls, saignement extériorisé, ECG.", "Action : deux voies veineuses, remplissage, compression d'une hémorragie."),
  abcde_d: g("Cherche : GCS, pupilles, glycémie capillaire, déficit, convulsions."),
  abcde_e: g("Comment : déshabille entièrement, cherche les lésions devant et derrière (retournement en bloc), prends la température, puis couvre (hypothermie)."),
  def_neuro: g("Note : GCS (ou RASS sous sédation), pupilles, déficit, convulsions."),
  def_resp: g("Note : mode ventilatoire, FiO₂, PEP, SpO₂, gaz du sang.", "Calcule : PaO₂/FiO₂ — < 300 SDRA léger · < 200 modéré · < 100 sévère."),
  def_hemo: g("Cherche : PAM < 65 mmHg, lactates > 2 mmol/L, marbrures (score de 0 à 5), TRC > 3 s, besoin d'amines (doses)."),
  def_renale: g("Note : diurèse horaire, créatinine, kaliémie, bilan entrées-sorties, épuration extrarénale."),
  def_autres: g("Note : bilirubine, plaquettes, TP, foyer infectieux et antibiothérapie (date de début)."),
  sofa: g(
    "Comment : 6 organes (respiratoire, coagulation, foie, cardiovasculaire, neurologique, rein), de 0 à 4 chacun.",
    "Interprétation : une hausse de 2 points ou plus avec une infection = sepsis.",
  ),
  dispositifs: g("Note : sonde d'intubation, cathéters (type, siège, date de pose), sonde urinaire, drains — retire tout dispositif inutile."),
  mallampati: g(
    "Position : assis, tête droite, bouche grande ouverte, langue tirée, sans phonation.",
    "Classe : I voile, luette, piliers · II luette visible · III base de la luette · IV palais dur seul (III–IV = intubation difficile probable).",
  ),
  ouverture_bouche: g("Geste : distance entre les incisives, bouche grande ouverte.", "Pathologique : < 3 cm (2 travers de doigt) = intubation difficile."),
  dtm: g(
    "Geste : distance du bord du cartilage thyroïde à la pointe du menton, tête en extension maximale.",
    "Pathologique : < 6,5 cm (3 travers de doigt) = intubation difficile.",
  ),
  mobilite_cervicale: g("Geste : flexion, extension et rotation du cou.", "Pathologique : extension limitée (spondyloarthrite, polyarthrite, traumatisme) = intubation difficile."),
  stopbang: g(
    "Critères : ronflement, fatigue diurne, apnées observées, HTA, IMC > 35, âge > 50 ans, tour de cou > 40 cm, sexe masculin.",
    "Interprétation : ≥ 3 risque intermédiaire d'apnées du sommeil · ≥ 5 risque élevé.",
  ),

  // ——— Systèmes résumés (examen « Autres appareils ») ———
  cardio_global: g("Résumé : pouls et TA, choc de pointe, auscultation des 4 foyers (B1 B2, souffle ?), jugulaires, œdèmes et mollets."),
  pulmo_global: g("Résumé : FR et signes de lutte, vibrations vocales, percussion, auscultation symétrique (murmure vésiculaire, crépitants, sibilants)."),
  abdo_global: g("Résumé : inspection, palpation des 9 quadrants (défense ? masse ?), foie et rate, percussion (ascite ?), orifices herniaires, bruits hydro-aériques."),
  neuro_global: g("Résumé : conscience (GCS), orientation, nerfs crâniens, force (Barré, Mingazzini), réflexes, cutané plantaire, sensibilité, coordination, marche, raideur de nuque."),
  uro_global: g("Résumé : fosses lombaires (contact, ébranlement), globe vésical, OGE, bandelette urinaire."),
  osteo_global: g("Résumé : articulations (gonflement, chaleur, mobilité), rachis (douleur, raideur), mollets."),
  cutane_global: g("Résumé : peau et muqueuses à la lumière du jour (pâleur, ictère, éruption, purpura), phanères."),
  cou_global: g("Résumé : thyroïde (à la déglutition), aires ganglionnaires cervicales et sus-claviculaires, jugulaires, souffle carotidien."),
  seins_global: g("Résumé : inspection (rétraction, peau d'orange), palpation des 4 quadrants, de l'aréole, du mamelon et des creux axillaires."),
  endocrino_global: g("Résumé : thyroïde, morphotype, signes de dysthyroïdie, pieds chez le diabétique."),
};

/** Where one field id means a different gesture in a given terrain. */
const TERRAIN_FIELD_GUIDES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  obstetrique: {
    speculum: g(
      "Geste : spéculum stérile ; en cas de saignement au 3e trimestre, pas de toucher vaginal avant l'échographie (placenta prævia).",
      "Cherche : origine du saignement, liquide amniotique dans le vagin (test à la nitrazine), aspect du col.",
    ),
    toucher_vaginal: g(
      "Geste : doigtier stérile, deux doigts, l'autre main sur le fond utérin ; contre-indiqué si un placenta prævia est connu ou suspecté.",
      "Note : col (position, longueur, consistance, ouverture), présentation (nature, hauteur), poche des eaux.",
    ),
  },
  neonatologie: {
    age: g("Note : en heures de vie les premiers jours — l'ictère, l'hypoglycémie et le risque infectieux s'interprètent selon l'âge en heures."),
  },
  psychiatrie: {
    presentation: g("Cherche : tenue, hygiène, mimique, regard, contact (adapté, fuyant, familier, hostile), attitude pendant l'entretien."),
    toxiques: g(
      "Question : « Vous buvez de l'alcool ? Vous fumez du cannabis ? Vous prenez des comprimés pour dormir ou vous calmer ? »",
      "Précise : produit, quantité, fréquence, ancienneté, dépendance, sevrage.",
    ),
  },
  anesthesie: {
    motif: g("Note : intervention prévue, côté, date, caractère programmé ou urgent, type d'anesthésie envisagé."),
    denture: g("Cherche : prothèse amovible (à retirer avant le bloc), dents mobiles ou fragiles (risque de bris ou d'inhalation à la laryngoscopie)."),
  },
  brules: {
    premiers_soins: g(
      "Question : « Qu'est-ce qui a été fait : eau du robinet sur la brûlure, pendant combien de temps ? Des produits appliqués (dentifrice, huile, henné) ? »",
      "Bon geste : eau tempérée pendant 15 min dans l'heure, sans refroidir le patient.",
    ),
  },
};

/** How to perform (examination) or ask (history) one field, for one terrain. */
export function fieldGuide(terrainId: string, fieldId: string): string | undefined {
  const local = own(TERRAIN_FIELD_GUIDES, terrainId);
  return (local && own(local, fieldId)) ?? own(FIELD_GUIDES, fieldId);
}

/** [what to ask, why it matters, the same question in Algerian Darija]. */
export type InterviewQuestion = readonly [ask: string, aim: string, darija: string];

export interface InterviewGuide {
  questions: readonly InterviewQuestion[];
  /** The main symptom's PQRST, as it applies to this terrain. */
  pqrst: string;
  associated: string;
  redFlags: string;
  terrain: string;
}

/** Every interview opens the same way, whatever the terrain. */
export const OPENING_QUESTIONS: readonly InterviewQuestion[] = [
  ["Qu'est-ce qui vous amène aujourd'hui ?", "Le motif avec ses mots — laisse parler 1 à 2 min sans interrompre", "واش اللي جابك اليوم؟ واش راك تحس؟"],
  ["Depuis quand ? Ça a commencé comment ?", "Date de début, mode brutal ou progressif, circonstances", "من وقتاش؟ بدات مرة وحدة ولا شوية بشوية؟"],
  ["Et depuis, ça évolue comment ?", "Aggravation, amélioration, épisodes", "ومن بعد، راهي تزيد ولا تنقص؟"],
  ["Vous avez pris quelque chose ? Déjà consulté ?", "Traitements reçus, examens déjà faits", "شربت شي دوا؟ شفت طبيب قبل؟ درت تحاليل ولا راديو؟"],
  [
    "Maladies connues, traitements au long cours, allergies ?",
    "Terrain, interactions, sécurité",
    "عندك شي مرض كيما السكر ولا الطانسيو؟ راك تشرب دوا ديما؟ عندك الحساسية لشي دوا؟",
  ],
];

/** One step of the interview, in the order it is led at the bedside. */
export interface AnamnesisStep {
  title: string;
  aim: string;
  questions: readonly InterviewQuestion[];
  tip?: string;
}

/**
 * The interview in its strict order, the same for every terrain: welcome and
 * identity, the reason for admission, the history of the illness, the review
 * of systems with the red flags, then the full history and way of life. The
 * terrain's own questions, PQRST and red flags (interviewGuide) slot into
 * steps 3 and 4.
 */
export const ANAMNESIS_STEPS: readonly AnamnesisStep[] = [
  {
    title: "Accueil, identité et terrain",
    aim: "Se présenter, obtenir l'accord du patient, situer qui il est et sur quel terrain survient la maladie.",
    questions: [
      ["Bonjour, je suis étudiant(e) en médecine dans le service. Je peux vous poser quelques questions et vous examiner ?", "Se présenter, obtenir le consentement, mettre à l'aise", "السلام عليكم، أنا طالب طب في المصلحة. نقدر نسقسيك شوية أسئلة ونفحصك؟"],
      ["Comment vous appelez-vous ? Quel âge avez-vous ?", "Identité et âge, qui orientent toutes les hypothèses", "واش سميتك؟ شحال في عمرك؟"],
      ["Vous êtes d'où ? Vous habitez où ?", "Origine et domicile : pathologies régionales, accès aux soins", "منين راك؟ وين تسكن؟"],
      ["Quel est votre métier ? Vous êtes marié(e) ? Vous avez des enfants ?", "Profession (expositions), situation familiale", "واش تخدم؟ راك مزوّج؟ عندك الذراري؟"],
      ["Vous avez la carte Chifa ? Vous vivez avec qui ?", "Couverture sociale, niveau socio-économique, entourage", "عندك كارطة الشفاء؟ مع من راك عايش؟"],
      ["Vous fumez ? Vous avez du diabète, de la tension, du cholestérol ?", "Facteurs de risque à repérer d'emblée", "تكمي؟ عندك السكر، الطانسيو ولا الكوليسترول؟"],
    ],
  },
  {
    title: "Motif d'hospitalisation ou de consultation",
    aim: "Un ou deux symptômes principaux avec leur durée, dans les mots du patient puis en termes médicaux — jamais un diagnostic.",
    questions: [
      ["Qu'est-ce qui vous amène aujourd'hui ?", "Le motif avec ses mots — laisse parler 1 à 2 min sans interrompre", "واش اللي جابك اليوم؟ واش راك تحس؟"],
      ["Qu'est-ce qui vous gêne le plus ?", "Hiérarchiser : le symptôme principal", "واش اللي مقلقك كثر حاجة؟"],
      ["Qui vous a envoyé ? Vous êtes venu directement ?", "Mode d'admission : urgences, médecin traitant, transfert", "شكون بعثك لهنا؟ جيت وحدك ولا بعثوك من سبيطار آخر؟"],
    ],
  },
  {
    title: "Histoire de la maladie",
    aim: "Du début des troubles jusqu'à aujourd'hui, pas à pas : début, mode d'installation, caractères du signe (PQRST / SOCRATES), facteurs déclenchants et calmants, évolution, traitements déjà pris.",
    questions: [
      ["Depuis quand exactement ? Que faisiez-vous à ce moment-là ?", "Date de début et circonstances", "من وقتاش بالضبط؟ واش كنت دير كي بدات؟"],
      ["C'est venu d'un coup ou petit à petit ?", "Mode d'installation : brutal, rapide ou progressif", "جاتك مرة وحدة ولا شوية بشوية؟"],
      ["Montrez-moi où. Ça va ailleurs ? Ça ressemble à quoi ?", "Siège, irradiation, type du symptôme", "وريني وين. يمشي لبلاصة أخرى؟ كيفاش تحس بيه؟"],
      ["C'est fort comment, de 0 à 10 ? Qu'est-ce qui l'aggrave, qu'est-ce qui le calme ?", "Intensité (EVA), facteurs déclenchants et calmants", "قدّاش قوي من 0 حتى 10؟ واش يزيدو وواش ينقّصو؟"],
      ["Ça vient à quel moment ? Ça dure combien de temps ? Ça revient ?", "Horaire, durée, rythme, récidives", "وقتاش يجيك؟ شحال يقعد؟ يعاود يرجع؟"],
      ["Depuis le début, ça s'aggrave, ça s'améliore ?", "Évolution chronologique", "من اللي بدا، راه يزيد ولا ينقص؟"],
      ["Vous avez pris des médicaments, fait des analyses ? Ça a changé quelque chose ?", "Traitements reçus, examens déjà faits, effet", "شربت شي دوا ولا درت تحاليل؟ تبدّل والو؟"],
    ],
    tip: "PQRST : Provoqué ou calmé par · Qualité · Région et irradiation · Sévérité · Temps (début, durée, évolution). SOCRATES : Site · Onset · Character · Radiation · Associations · Time course · Exacerbating/relieving · Severity.",
  },
  {
    title: "Interrogatoire de l'appareil, signes généraux, autres appareils et red flags",
    aim: "Les autres signes de l'appareil concerné, puis les signes généraux, puis la revue des autres appareils ; chaque signe d'alarme recherché, présent ou absent, se note.",
    questions: [
      ["Vous avez de la fièvre, des frissons, des sueurs la nuit ?", "Syndrome infectieux ; sueurs nocturnes (tuberculose, lymphome)", "عندك السخانة، الرعشة، ولا تعرق في الليل؟"],
      ["Vous avez perdu du poids ? Combien, en combien de temps ? Et l'appétit ?", "Altération de l'état général : asthénie, anorexie, amaigrissement", "نقص وزنك؟ قدّاش وفي قدّاش من وقت؟ راك تشتهي الماكلة؟"],
      ["Vous êtes fatigué ? Vous dormez bien ?", "Asthénie, sommeil", "راك عيان؟ راك ترقد مليح؟"],
      ["Vous toussez ? Vous êtes essoufflé ? Une douleur dans la poitrine ?", "Revue respiratoire et cardiaque", "راك تكحّ؟ يتقطع عليك النفس؟ عندك وجع في صدرك؟"],
      ["Le ventre, les selles, les urines : quelque chose d'anormal ?", "Revue digestive et urinaire", "الكرش، الطواليط، البول: كاين حاجة ماشي نورمال؟"],
      ["Des maux de tête, des vertiges, une faiblesse d'un côté ? Des douleurs dans les articulations ? Des boutons sur la peau ?", "Revue neurologique, ostéo-articulaire et cutanée", "عندك وجع الراس، الدوخة، ولا ضعف في جيهة؟ وجع في المفاصل؟ حبوب في الجلد؟"],
    ],
    tip: "Red flags communs : fièvre élevée avec frissons · amaigrissement > 5 % en un mois · sueurs nocturnes · saignement (hématémèse, méléna, hémoptysie, hématurie) · douleur brutale et intense · déficit neurologique · malaise ou syncope · troubles de la conscience.",
  },
  {
    title: "Antécédents et mode de vie",
    aim: "Antécédents personnels (médicaux, chirurgicaux, gynéco-obstétricaux, allergiques, médicamenteux) et familiaux, puis le mode de vie.",
    questions: [
      ["Vous êtes suivi pour une maladie ? Vous avez déjà été hospitalisé ?", "Antécédents médicaux (diabète, HTA, tuberculose, hépatite, rhumatisme articulaire aigu)", "عندك شي مرض تتبّع عليه؟ رقدت في السبيطار قبل؟"],
      ["Vous avez déjà été opéré ? Transfusé ?", "Antécédents chirurgicaux, anesthésies, transfusions", "عملت شي عملية قبل؟ زادولك الدم؟"],
      ["(À une femme) Vos règles sont régulières ? Combien de grossesses, d'accouchements ? Une contraception ?", "Antécédents gynéco-obstétricaux : gestité, parité, dernières règles, contraception, ménopause", "العادة الشهرية تجيك في وقتها؟ شحال من مرة حملتي وولدتي؟ راكي تاخذي دوا باش ما تحمليش؟"],
      ["Vous êtes allergique à un médicament ? Quels médicaments prenez-vous chaque jour ?", "Allergies (avec le type de réaction), traitements en cours (nom, dose)", "عندك الحساسية لشي دوا؟ واش من دوا تشرب كل يوم؟"],
      ["Dans la famille, quelqu'un a la même maladie, le diabète, la tension, un cancer ? Vos parents sont cousins ?", "Antécédents familiaux, consanguinité", "في العايلة كاين واحد عندو نفس المرض، السكر، الطانسيو ولا الكونسير؟ باباك ويماك ولاد عم؟"],
      ["Vous fumez ? Combien par jour et depuis combien d'années ? La chemma, l'alcool, d'autres produits ?", "Tabac en paquets-années, tabac à chiquer, alcool, toxiques", "تكمي؟ شحال من دخانة في النهار ومن شحال من عام؟ الشمّة، الشراب، ولا حاجة أخرى؟"],
      ["Comment mangez-vous, bougez-vous, dormez-vous ? Quelqu'un est malade autour de vous ? Vous avez voyagé ?", "Alimentation, activité, sommeil, contage (tuberculose), voyages (paludisme), animaux", "كيفاش تاكل، تتحرك، ترقد؟ كاين واحد مريض حداك؟ سافرت مؤخرا؟"],
    ],
    tip: "Paquets-années = (cigarettes par jour ÷ 20) × années de tabagisme.",
  },
];

const INTERVIEW_GUIDES: Readonly<Record<string, InterviewGuide>> = {
  cardiologie: {
    questions: [
      ["Où avez-vous mal ? Montrez-moi avec la main.", "Siège (rétrosternal, en barre ?) et irradiation (bras gauche, mâchoire, dos)", "وين يوجعك؟ وريني بيدك. يمشي الوجع للذراع ولا للحنك ولا للظهر؟"],
      ["Ça serre, ça brûle, ça pique ?", "Constrictive = coronarienne ; déchirante = dissection ; changeant avec la respiration = péricardite", "كيفاش الوجع: يزيّر، يحرق ولا ينغز؟"],
      ["Ça vient à l'effort ? Ça passe au repos, avec la Trinitrine ? Ça dure combien ?", "Angor d'effort ou syndrome coronarien aigu (> 20 min, au repos)", "يجيك كي تمشي ولا تطلع الدروج؟ يروح كي ترتاح؟ شحال يقعد؟"],
      ["Vous êtes essoufflé ? À quel effort ? Vous pouvez dormir à plat ?", "Dyspnée (NYHA), orthopnée, dyspnée paroxystique nocturne", "يتقطع عليك النفس كي تمشي ولا تطلع الدروج؟ تقدر ترقد مسطّح ولا لازم تزيد المخدات؟"],
      ["Votre cœur bat vite ou irrégulier ? Vous êtes tombé, avez perdu connaissance ?", "Palpitations, syncope (trouble du rythme, rétrécissement aortique)", "تحس قلبك يضرب بالزربة ولا مخلّط؟ طحت ولا غاب عليك العقل؟"],
      ["Vos jambes gonflent le soir ? Un mollet douloureux ?", "Œdèmes (insuffisance cardiaque droite), phlébite", "رجليك ينتفخو في العشية؟ كاين ساق يوجعك؟"],
      ["Tension, diabète, cholestérol, tabac ? Un infarctus jeune dans la famille ?", "Facteurs de risque cardiovasculaire", "عندك الطانسيو، السكر، الكوليسترول؟ تكمي؟ كاين في العايلة واحد جاتو أزمة قلبية وهو صغير؟"],
    ],
    pqrst: "P : effort, froid, émotion, repas / repos, Trinitrine · Q : constrictive, brûlure, déchirure, piqûre · R : rétrosternale, irradiation au bras gauche, à la mâchoire, au dos · S : EVA, sueurs, nausées · T : début, durée (< ou > 20 min), répétition, crescendo.",
    associated: "Dyspnée, orthopnée, palpitations, syncope, lipothymie, sueurs, nausées, fièvre (péricardite, endocardite), toux, hémoptysie, œdèmes, claudication.",
    redFlags: "Douleur > 20 min résistant à la Trinitrine (SCA) · douleur dorsale déchirante avec asymétrie tensionnelle (dissection) · syncope d'effort · dyspnée de repos avec crépitants (OAP) · hypotension, marbrures (choc) · dyspnée brutale avec phlébite (embolie pulmonaire).",
    terrain: "Facteurs de risque (âge, HTA, diabète, dyslipidémie, tabac en paquets-années, obésité, sédentarité, hérédité), coronaropathie connue, rhumatisme articulaire dans l'enfance (valvulopathie), traitements (antiagrégants, anticoagulants), activité physique, profession.",
  },
  pneumologie: {
    questions: [
      ["Vous toussez depuis quand ? Toux sèche ou avec des crachats ?", "Toux aiguë ou chronique (> 3 semaines : tuberculose, cancer)", "من وقتاش راك تكح؟ كحة يابسة ولا بالبلغم؟"],
      ["Les crachats sont de quelle couleur ? Il y a du sang ? Combien ?", "Expectoration purulente, hémoptysie (la quantifier)", "البلغم واش من لون؟ تكح بالدم؟ شحال؟"],
      ["Vous êtes essoufflé quand ? Ça siffle ?", "Dyspnée (mMRC), sibilants (asthme, BPCO)", "يتقطع عليك النفس وقتاش؟ تسمع صدرك يصفّر؟"],
      ["Vous avez maigri ? Fièvre, sueurs la nuit ?", "Syndrome général : tuberculose, cancer", "نقصت في الميزان؟ تجيك السخانة والعرق في الليل؟"],
      ["Quelqu'un autour de vous tousse ou a été traité pour la tuberculose ?", "Contage tuberculeux", "كاين واحد في الدار ولا في الخدمة يكح بزاف ولا كان عندو السل؟"],
      ["Vous fumez ? Depuis quand, combien ? Et votre travail ?", "Paquets-années, expositions professionnelles", "تكمي؟ من وقتاش وشحال في النهار؟ واش تخدم؟ كاين الغبرة ولا الدخان في الخدمة؟"],
      ["Mal dans la poitrine quand vous respirez ou toussez ?", "Douleur pleurale (pleurésie, pneumothorax, embolie)", "يوجعك صدرك كي تتنفس ولا تكح؟"],
    ],
    pqrst: "P : effort, décubitus, saison, allergènes, froid · Q : toux sèche, productive, sifflante ; douleur en coup de poignard · R : douleur latéralisée (plèvre) · S : mMRC, gêne pour parler, sommeil · T : début, durée (> 3 semaines = chronique), horaire (nocturne : asthme ; matinal : BPCO).",
    associated: "Fièvre, sueurs nocturnes, amaigrissement, hémoptysie, douleur thoracique, dysphonie, dysphagie, œdèmes, ronflements.",
    redFlags: "Hémoptysie abondante · dyspnée de repos, cyanose, tirage · SpO₂ < 90 % · confusion, somnolence (hypercapnie) · douleur thoracique brutale (pneumothorax, embolie) · AEG chez un fumeur (cancer).",
    terrain: "Tabac (paquets-années), chemma, BCG, tuberculose antérieure (traitement complet ?), asthme et atopie, expositions professionnelles (BTP, mines, textile, boulangerie) et domestiques (oiseaux, chauffage), voyages.",
  },
  gastro: {
    questions: [
      ["Où avez-vous mal ? Ça part ailleurs ?", "Siège ; irradiation dorsale (pancréas) ou à l'épaule droite (vésicule)", "وين يوجعك في كرشك؟ يمشي الوجع للظهر ولا للكتف؟"],
      ["Ça a un lien avec les repas ?", "Ulcère (rythmé par les repas), colique hépatique (après un repas gras)", "الوجع يجيك كي تاكل ولا كي تكون جيعان؟"],
      ["Vous avez vomi ? Du sang, ou du noir comme du marc de café ?", "Hématémèse", "رجّعت؟ خرج معاك الدم ولا حاجة كحلة كي القهوة؟"],
      ["Vos selles sont comment ? Noires, avec du sang, liquides ?", "Méléna, rectorragie, troubles du transit", "كي تروح للطواليت، الخروج كحل كي القطران؟ فيه الدم؟ الكرش تجري؟"],
      ["Vos yeux ont jauni ? Urines foncées, selles claires ? Ça gratte ?", "Ictère : cholestase ou hépatite", "عينيك صفارو؟ البول كحل والخروج بيض؟ يحكّك بدنك؟"],
      ["Vous avez du mal à avaler ? Des brûlures qui remontent ?", "Dysphagie (cancer si progressive), reflux", "تحبس لك الماكلة كي تبلع؟ يطلع لك الحريق للصدر؟"],
      ["Vous avez maigri ? Combien ?", "AEG : cancer digestif", "نقصت في الميزان؟ شحال من كيلو؟"],
    ],
    pqrst: "P : repas, jeûne, position, AINS · Q : crampe, brûlure, torsion, colique · R : épigastre, hypochondre droit, fosse iliaque, irradiation dorsale ou scapulaire · S : EVA, retentissement · T : début brutal ou progressif, durée, crises, périodicité.",
    associated: "Nausées, vomissements, hématémèse, méléna, rectorragie, troubles du transit, ictère, prurit, fièvre, dysphagie, pyrosis, ballonnement, AEG.",
    redFlags: "Hématémèse ou méléna avec malaise · défense, contracture · ictère fébrile (angiocholite) · arrêt des matières et des gaz · dysphagie progressive avec amaigrissement · rectorragie après 50 ans.",
    terrain: "AINS et aspirine, anticoagulants, alcool, hépatites virales (transfusions, soins dentaires, tatouages), ulcère connu, chirurgie abdominale, cancers digestifs dans la famille, phytothérapie hépatotoxique.",
  },
  neurologie: {
    questions: [
      ["Ça s'est installé d'un coup ou progressivement ? À quelle heure exactement ?", "Brutal = vasculaire ; l'heure décide de la thrombolyse", "بدا مرة وحدة ولا شوية بشوية؟ في أي ساعة بالضبط؟"],
      ["Une partie de votre corps est faible ou engourdie ?", "Déficit moteur ou sensitif, topographie", "كاين جيهة من بدنك ما تتحركش ولا تقلت؟ تحس بالتنمال؟"],
      ["Vous avez du mal à parler ou à trouver vos mots ?", "Aphasie, dysarthrie", "صعيب عليك تهدر ولا تلقى الكلمات؟"],
      ["Mal à la tête ? Le pire de votre vie ? Avec des vomissements ?", "Céphalée en coup de tonnerre (hémorragie méningée), HTIC", "راسك يوجعك؟ أكثر وجع شفتو في حياتك؟ ترجّع معاه؟"],
      ["Vous voyez double ou flou ? Perte de la vue d'un œil ?", "Diplopie, cécité monoculaire transitoire", "تشوف زوج زوج ولا مضبّب؟ راح لك الشوف من عين وحدة؟"],
      ["Vous avez déjà fait des crises, perdu connaissance ? Mordu la langue ?", "Épilepsie : témoins, morsure latérale de langue, perte d'urines", "جاتك شي مرة كريز؟ طحت وغاب عليك العقل؟ عضّيت لسانك؟"],
    ],
    pqrst: "P : effort, toux, position (HTIC) · Q : pulsatile, en étau, en coup de tonnerre · R : hémicrânie, occipitale, territoire du déficit · S : EVA, retentissement · T : installation (secondes, heures, jours), durée, récidive, horaire (matinal : HTIC).",
    associated: "Vomissements, fièvre, raideur de nuque, troubles visuels, vertiges, convulsions, troubles sphinctériens, confusion.",
    redFlags: "Déficit brutal (AVC : note l'heure de début) · céphalée en coup de tonnerre · fièvre et raideur de nuque · troubles de conscience · crises en série · rétention d'urines avec déficit des jambes (compression médullaire).",
    terrain: "Facteurs de risque vasculaire, fibrillation auriculaire, anticoagulants, AVC ou AIT antérieurs, épilepsie, migraine, latéralité, alcool, traumatisme récent.",
  },
  nephrologie: {
    questions: [
      ["Vos pieds ou vos paupières gonflent ?", "Œdèmes : syndrome néphrotique (paupières au réveil), rétention hydrosodée", "رجليك ولا عينيك ينتفخو؟ في الصباح ولا في العشية؟"],
      ["Vous urinez combien ? Moins, plus, la nuit ?", "Oligurie, polyurie, nycturie", "تبول بزاف ولا شوية؟ تنوض في الليل تبول؟"],
      ["Les urines moussent ? Elles sont rouges ?", "Protéinurie, hématurie", "البول فيه الرغوة؟ أحمر؟"],
      ["Vous avez pris du poids récemment ?", "Rétention hydrosodée", "زدت في الميزان هاد الأيام؟"],
      ["Démangeaisons, nausées, grande fatigue ?", "Syndrome urémique", "يحكّك بدنك؟ تجيك الغثيان ولا العيا بزاف؟"],
      ["Médicaments récents : anti-inflammatoires, scanner injecté, plantes ?", "Néphrotoxiques", "شربت دوا تاع الوجع ولا الأعشاب؟ درت سكانير بالدوا؟"],
    ],
    pqrst: "P : sel, position, médicaments · Q : œdème blanc et mou ; douleur lombaire colique ou sourde · R : paupières, membres inférieurs, anasarque ; des lombes vers les OGE · S : prise de poids (kg), dyspnée · T : début, évolution.",
    associated: "HTA, dyspnée, hématurie, urines mousseuses, oligurie, fièvre, arthralgies, éruption (vascularite), prurit, nausées.",
    redFlags: "Anurie · OAP (dyspnée, orthopnée) · hyperkaliémie suspectée (faiblesse, troubles du rythme) · HTA sévère · fièvre avec douleur lombaire (pyélonéphrite obstructive).",
    terrain: "Diabète, HTA, néphropathie connue (DFG, dialyse), uropathie, lithiase, néphrotoxiques (AINS, IEC, aminosides, produits de contraste), polykystose familiale, consanguinité.",
  },
  endocrinologie: {
    questions: [
      ["Vous buvez et urinez beaucoup, même la nuit ?", "Syndrome polyuro-polydipsique (diabète)", "تشرب الما بزاف؟ تبول بزاف حتى في الليل؟"],
      ["Vous avez maigri sans le vouloir ?", "Diabète déséquilibré, hyperthyroïdie", "نقصت في الميزان بلا ما تحب؟"],
      ["Sueurs, tremblements, faim soudaine, malaise ?", "Hypoglycémies", "يجيك العرق والرعشة والجوع مرة وحدة؟"],
      ["Vous supportez mal la chaleur ou le froid ? Le cœur bat vite ?", "Hyper- ou hypothyroïdie", "ما تحملش السخانة ولا البرد؟ قلبك يضرب بالزربة؟"],
      ["Vous voyez bien ? Fourmillements des pieds ? Une plaie qui ne guérit pas ?", "Complications du diabète", "تشوف مليح؟ تحس بالتنمال في رجليك؟ عندك جرح ما يبراش؟"],
      ["Votre traitement : comprimés, insuline, quelles doses ? Vous le prenez bien ?", "Schéma, observance, éducation", "واش من دوا تشرب؟ الأنسولين شحال؟ راك تشربو كيما قالك الطبيب؟"],
    ],
    pqrst: "P : écart alimentaire, oubli de traitement, infection, stress · Q : polyurie, polydipsie, polyphagie, amaigrissement · S : retentissement, signes de cétose (nausées, douleurs abdominales) · T : ancienneté, rapidité d'installation.",
    associated: "Asthénie, troubles visuels, paresthésies, plaies du pied, infections à répétition, palpitations, tremblements, thermophobie, goitre, troubles des règles.",
    redFlags: "Vomissements, douleurs abdominales, polypnée (acidocétose) · confusion et déshydratation (hyperosmolarité) · hypoglycémie sévère · pied diabétique infecté ou ischémique · fièvre et tachycardie chez un hyperthyroïdien (crise aiguë).",
    terrain: "Type et ancienneté du diabète, HbA1c, traitement et observance, autosurveillance, complications connues, antécédents familiaux (diabète, thyroïde), alimentation, activité physique, jeûne du Ramadan.",
  },
  hematologie: {
    questions: [
      ["Vous êtes fatigué, essoufflé, avec des palpitations ?", "Syndrome anémique", "تحس روحك عيّان؟ يتقطع عليك النفس؟ قلبك يضرب؟"],
      ["Vous saignez facilement : nez, gencives, bleus sans coup ?", "Syndrome hémorragique", "يخرج لك الدم من النيف ولا اللثة؟ تطلع لك زرقات بلا ما تضرب؟"],
      ["Vous faites des infections à répétition, de la fièvre ?", "Syndrome infectieux (neutropénie)", "تمرض بزاف؟ تجيك السخانة ديما؟"],
      ["Vous avez des boules au cou, aux aisselles, à l'aine ?", "Syndrome tumoral (adénopathies)", "كاين شي حبات في رقبتك ولا تحت باطك؟"],
      ["Sueurs la nuit, démangeaisons, perte de poids ?", "Signes généraux (lymphome)", "تعرق في الليل؟ يحكّك بدنك؟ نقصت في الميزان؟"],
      ["Règles abondantes ? Sang dans les selles ?", "Cause d'une carence en fer", "العادة الشهرية تجيك بزاف؟ الخروج فيه الدم ولا كحل؟"],
    ],
    pqrst: "Syndrome anémique : asthénie, dyspnée, palpitations · Syndrome hémorragique : siège, spontané ou provoqué · Syndrome infectieux : fréquence, gravité · Syndrome tumoral : adénopathies, rate · Pour chacun : début, rapidité d'installation, évolution.",
    associated: "Fièvre, douleurs osseuses, prurit à l'eau, sueurs nocturnes, amaigrissement, ictère, urines foncées (hémolyse).",
    redFlags: "Saignement muqueux ou bulles hémorragiques dans la bouche · fièvre chez un neutropénique · anémie mal tolérée (angor, dyspnée de repos) · purpura fébrile · syndrome tumoral qui grossit vite.",
    terrain: "Transfusions, médicaments (anticoagulants, AINS, chimiothérapie), alimentation (carence), hémoglobinopathie ou hémophilie dans la famille, consanguinité, origine géographique.",
  },
  rhumatologie: {
    questions: [
      ["Quelles articulations font mal ? Montrez-moi.", "Topographie : mono-, oligo-, polyarthrite, symétrie, rachis", "وريني المفاصل اللي يوجعوك."],
      ["Ça fait mal plutôt la nuit et le matin, ou le soir après l'effort ?", "Rythme inflammatoire ou mécanique", "يوجعك أكثر في الليل والصباح ولا في العشية كي تخدم؟"],
      ["Le matin, combien de temps pour être dérouillé ?", "Dérouillage > 30 min = inflammatoire", "في الصباح شحال تقعد باش تولي تتحرك مليح؟"],
      ["Les articulations gonflent ? Elles sont chaudes ?", "Arthrite ou simple arthralgie", "المفاصل ينتفخو ولا يسخنو؟"],
      ["Mal au bas du dos, aux fesses, aux talons ? Ça vous réveille la nuit ?", "Spondyloarthrite (rachialgie inflammatoire, enthésite)", "يوجعك الظهر ولا الكعب؟ ينوّضك في الليل؟"],
      ["Œil rouge, aphtes, plaques sur la peau, diarrhée ou brûlures urinaires récentes ?", "Signes extra-articulaires (uvéite, Behçet, psoriasis, arthrite réactionnelle)", "جاتك العين حمرا ولا الحبوب في الفم؟ الكرش جرات ولا البول حرقك قبل؟"],
    ],
    pqrst: "P : repos ou effort, efficacité des AINS · Q : inflammatoire ou mécanique · R : topographie, symétrie, axiale ou périphérique · S : EVA, retentissement fonctionnel · T : début, mode aigu ou chronique, poussées.",
    associated: "Fièvre, AEG, éruption, aphtes, uvéite, syndrome sec, Raynaud, diarrhée, urétrite, psoriasis.",
    redFlags: "Monoarthrite fébrile (arthrite septique : ponction en urgence) · rachialgie fébrile (spondylodiscite) · déficit neurologique · AEG avec douleurs osseuses (myélome, métastases).",
    terrain: "Psoriasis, MICI, spondyloarthrite dans la famille, goutte (alimentation, diurétiques), traitements (corticoïdes, AINS, traitements de fond), profession, retentissement.",
  },
  "medecine-interne": {
    questions: [
      ["La fièvre dure depuis quand ? Elle a un rythme ?", "Fièvre prolongée (> 3 semaines)", "من وقتاش السخانة؟ تجيك في وقت معيّن؟"],
      ["Douleurs des articulations, des muscles ?", "Connectivite, vascularite", "يوجعوك المفاصل ولا العضلات؟"],
      ["Aphtes dans la bouche ou sur les organes génitaux ?", "Maladie de Behçet, fréquente au Maghreb", "تطلع لك الحبوب في الفم ولا في الأعضاء؟"],
      ["Doigts qui blanchissent au froid ? Yeux et bouche secs ?", "Raynaud, syndrome sec", "صوابعك يولّو بيض كي يكون البرد؟ عينيك وفمك ناشفين؟"],
      ["Plaques au soleil ? Baisse de la vue ?", "Lupus, uvéite", "يطلع لك الحمورية كي تقعد في الشمس؟ نقص لك الشوف؟"],
      ["Une phlébite, des fausses couches ?", "Syndrome des antiphospholipides, Behçet", "جاتك جلطة في الرجل؟ طاح لك الحمل؟"],
      ["Vous avez maigri ? Sueurs la nuit ?", "Cancer, infection chronique", "نقصت في الميزان؟ تعرق في الليل؟"],
    ],
    pqrst: "Revue des systèmes : pour chaque signe, début, rythme, durée, évolution et chronologie des signes entre eux.",
    associated: "Fièvre, AEG, arthralgies, myalgies, éruption, aphtose, Raynaud, syndrome sec, photosensibilité, uvéite, thromboses, toux, douleurs thoraciques.",
    redFlags: "Déficit neurologique · baisse brutale de la vue (maladie de Horton, uvéite postérieure) · insuffisance rénale rapidement progressive · hémoptysie (vascularite) · thrombose inexpliquée.",
    terrain: "Maladies auto-immunes, thromboses, fausses couches, médicaments, tuberculose, origine, consanguinité, voyages.",
  },
  infectiologie: {
    questions: [
      ["La fièvre depuis quand ? Combien ? Avec des frissons ?", "Courbe thermique, frissons (bactériémie)", "من وقتاش السخانة؟ شحال؟ يجيك البرد والرعشة؟"],
      ["Vous buvez du lait ou du lben sans le bouillir ? Contact avec des moutons, chèvres, chiens ?", "Brucellose, kyste hydatique, leishmaniose", "تشرب الحليب ولا اللبن بلا ما تغليه؟ عندك الغنم ولا المعز ولا الكلاب؟"],
      ["Un voyage récent ? Où ?", "Paludisme d'importation (Grand Sud, Afrique subsaharienne)", "سافرت هاد الأيام؟ لوين؟"],
      ["Une plaie, une piqûre, une morsure, des soins dentaires ?", "Porte d'entrée", "عندك شي جرح ولا قرصة ولا عضة؟ رحت عند طبيب الأسنان؟"],
      ["Toux, brûlures urinaires, diarrhée, maux de tête ?", "Foyer infectieux", "تكح؟ يحرقك البول؟ الكرش تجري؟ راسك يوجعك؟"],
      ["Vaccins à jour ? Risques d'infection sexuelle (avec tact) ?", "Statut vaccinal, IST et VIH", "اللقاحات كاملين؟"],
    ],
    pqrst: "P : antipyrétiques ou antibiotiques déjà pris · Q : fièvre continue, intermittente, ondulante (brucellose), en plateau (typhoïde) · R : foyer · S : tolérance, frissons, sueurs · T : début, durée (> 3 semaines = prolongée).",
    associated: "Frissons, sueurs, céphalées, toux, brûlures urinaires, diarrhée, éruption, arthralgies, myalgies, ictère, douleurs abdominales.",
    redFlags: "Purpura fébrile · confusion, raideur de nuque · hypotension, marbrures (sepsis) · fièvre au retour d'une zone d'endémie palustre · fièvre chez un neutropénique · fièvre avec un souffle cardiaque nouveau.",
    terrain: "Immunodépression (diabète, VIH, corticoïdes, chimiothérapie), splénectomie, matériel (valve, prothèse, cathéter), vaccins, voyages, animaux, alimentation (lait cru), profession (éleveur, boucher, vétérinaire).",
  },
  oncologie: {
    questions: [
      ["Comment se passe le traitement ? La dernière cure, c'était quand ?", "Date de la dernière cure (nadir à J7–J14)", "كيفاش راك مع الدوا؟ آخر شيميو وقتاش؟"],
      ["Vous avez de la fièvre ?", "Neutropénie fébrile = urgence", "عندك السخانة؟"],
      ["Nausées, vomissements, diarrhée, plaies dans la bouche ?", "Toxicités digestives, mucite", "عندك الغثيان، ترجّع، الكرش تجري، جروح في الفم؟"],
      ["Où avez-vous mal ? Le traitement contre la douleur suffit ?", "Douleur (EVA), palier, accès douloureux", "وين يوجعك؟ الدوا تاع الوجع راهو يكفيك؟"],
      ["Vous mangez ? Vous avez maigri ?", "Dénutrition", "راك تاكل؟ نقصت في الميزان؟"],
      ["Fourmillements des doigts ? Essoufflement ?", "Neurotoxicité, cardiotoxicité, embolie pulmonaire", "تحس بالتنمال في صوابعك؟ يتقطع عليك النفس؟"],
    ],
    pqrst: "Douleur — P : mouvement, nuit · Q : nociceptive ou neuropathique (brûlure, décharge) · R : site tumoral, métastases osseuses · S : EVA, consommation d'antalgiques · T : continue, accès paroxystiques.",
    associated: "Asthénie, anorexie, amaigrissement, nausées, mucite, diarrhée, fièvre, dyspnée, œdèmes, troubles neurologiques.",
    redFlags: "Fièvre après chimiothérapie · compression médullaire (rachialgie, déficit, troubles sphinctériens) · syndrome cave supérieur · hypercalcémie (confusion, soif) · dyspnée brutale (embolie).",
    terrain: "Histologie, stade, traitements reçus, indice OMS, comorbidités, entourage, souhaits du patient.",
  },
  "medecine-generale": {
    questions: [
      ["Qu'est-ce qui vous inquiète le plus ?", "Attentes et craintes du patient", "واش اللي مقلقك أكثر؟"],
      ["Fièvre ? Toux ? Mal à la gorge ?", "Infection respiratoire haute ou basse", "عندك السخانة؟ تكح؟ حلقك يوجعك؟"],
      ["Brûlures en urinant ? Diarrhée ?", "Infection urinaire, gastro-entérite", "يحرقك البول؟ الكرش تجري؟"],
      ["Vous dormez bien ? Et le moral ?", "Dépistage anxio-dépressif", "راك ترقد مليح؟ المورال كيفاش؟"],
      ["Dernier contrôle de la tension, du sucre, du cholestérol ?", "Prévention et dépistage", "آخر مرة قست الطانسيو ولا السكر وقتاش؟"],
    ],
    pqrst: "Signe principal : P, Q, R, S, T (voir le champ « Caractérisation »).",
    associated: "Selon l'appareil : fièvre, AEG, signes respiratoires, digestifs, urinaires, cutanés.",
    redFlags: "Douleur thoracique · dyspnée de repos · déficit neurologique · fièvre mal tolérée · AEG · saignement.",
    terrain: "Maladies chroniques, traitements, vaccins, dépistages selon l'âge et le sexe, mode de vie, contexte familial et social.",
  },
  "chirurgie-generale": {
    questions: [
      ["Où avez-vous mal ? Où ça a commencé ?", "Migration de l'ombilic vers la fosse iliaque droite = appendicite", "وين يوجعك؟ وين بدا الوجع؟"],
      ["Vous avez vomi ?", "Occlusion, péritonite", "رجّعت؟"],
      ["Vous allez à la selle ? Les gaz passent ?", "Arrêt des matières et des gaz = occlusion", "رحت للطواليت؟ خرجت الريح؟"],
      ["Fièvre, frissons ?", "Sepsis, abcès, angiocholite", "عندك السخانة ولا الرعشة؟"],
      ["Une boule à l'aine ou au nombril qui ne rentre plus ?", "Hernie étranglée", "عندك حبة في الفخذ ولا في الصرة ما ولاتش تدخل؟"],
      ["Vous avez déjà été opéré du ventre ?", "Brides (occlusion), cicatrices", "درت شي عملية في كرشك قبل؟"],
      ["Dernier repas, dernière boisson ?", "Jeûne avant l'anesthésie", "آخر مرة كليت ولا شربت وقتاش؟"],
    ],
    pqrst: "P : mouvements, toux, repas · Q : continue (péritonite), colique (occlusion, lithiase) · R : siège initial et actuel, irradiation · S : EVA, faciès, immobilité · T : début brutal (perforation, volvulus) ou progressif, évolution.",
    associated: "Nausées, vomissements, fièvre, arrêt du transit, ictère, rectorragie, masse, troubles urinaires.",
    redFlags: "Contracture abdominale · choc (pâleur, tachycardie, hypotension) · hernie douloureuse non réductible · fièvre, ictère et douleur (angiocholite) · vomissements fécaloïdes.",
    terrain: "Antécédents chirurgicaux, anticoagulants et antiagrégants, comorbidités (ASA), jeûne, allergies, grossesse possible chez la femme en âge de procréer.",
  },
  orthopedie: {
    questions: [
      ["Comment c'est arrivé exactement ?", "Mécanisme et énergie du traumatisme", "كيفاش صرات بالضبط؟ طحت من شحال؟"],
      ["Vous avez pu marcher ou bouger le membre juste après ?", "Impotence fonctionnelle", "قدرت تمشي ولا تحرك يدك ولا رجلك من بعد؟"],
      ["Où avez-vous mal exactement ?", "Siège ; recherche d'autres lésions", "وين يوجعك بالضبط؟"],
      ["Fourmillements, engourdissement, froid au bout du membre ?", "Complications vasculaires et nerveuses", "تحس بالتنمال ولا البرودة في صوابعك؟"],
      ["Droitier ou gaucher ? Votre métier ?", "Retentissement fonctionnel", "تخدم بيدك اليمين ولا اليسار؟ واش تخدم؟"],
      ["Dernier repas ? Vaccin contre le tétanos ?", "Anesthésie, plaie", "آخر مرة كليت وقتاش؟ درت لقاح التيتانوس؟"],
    ],
    pqrst: "P : mobilisation, appui · Q : vive, sourde · R : siège, irradiation · S : EVA · T : immédiate ou secondaire, évolution.",
    associated: "Plaie, saignement, paresthésies, autres douleurs (rachis, thorax, abdomen), perte de connaissance.",
    redFlags: "Membre froid, pâle, sans pouls · déficit sensitif ou moteur · fracture ouverte · douleur croissante à l'étirement passif (syndrome des loges) · traumatisme à haute énergie (polytraumatisé).",
    terrain: "Côté dominant, profession, sport, ostéoporose, anticoagulants, diabète, tabac (consolidation), antécédents sur le même membre.",
  },
  urologie: {
    questions: [
      ["Vous urinez souvent, la nuit ? Avec urgence ?", "Pollakiurie, nycturie, impériosités", "تبول بزاف؟ تنوض في الليل؟ ما تقدرش تحبس؟"],
      ["Le jet est faible ? Vous devez pousser ?", "Dysurie, obstacle (prostate)", "البول يخرج ضعيف؟ لازم تزيّر؟"],
      ["Ça brûle quand vous urinez ?", "Infection urinaire", "يحرقك البول؟"],
      ["Du sang dans les urines ? Au début, à la fin, ou tout le long ?", "Hématurie : chronologie mictionnelle", "كاين الدم في البول؟ في اللول، في اللخر ولا ديما؟"],
      ["Une douleur dans le dos qui descend vers le bas-ventre ?", "Colique néphrétique", "يوجعك الظهر ويهبط للتحت؟"],
      ["Fièvre ? Douleur des bourses ?", "Pyélonéphrite, prostatite, orchi-épididymite, torsion", "عندك السخانة؟ يوجعوك les bourses؟"],
    ],
    pqrst: "P : boissons, mouvements (aucune position ne soulage la colique) · Q : colique, pesanteur, brûlure · R : de la fosse lombaire vers les OGE · S : EVA, agitation · T : début brutal, durée, récidives.",
    associated: "Fièvre, frissons, nausées, vomissements, hématurie, troubles mictionnels, écoulement urétral.",
    redFlags: "Colique néphrétique fébrile ou anurique (drainage urgent) · rétention aiguë d'urines · douleur scrotale brutale (torsion : moins de 6 h) · hématurie avec caillots mal tolérée.",
    terrain: "Lithiase, infections, chirurgie urologique, tabac (tumeurs de vessie), anticoagulants, diabète, vie sexuelle, PSA.",
  },
  neurochirurgie: {
    questions: [
      ["Il y a eu un coup sur la tête ? Une perte de connaissance ?", "Intervalle libre (hématome extradural)", "ضربت راسك؟ غاب عليك العقل؟ شحال؟"],
      ["Un mal de tête qui s'aggrave, surtout le matin, avec des vomissements ?", "Hypertension intracrânienne", "راسك يوجعك ويزيد، خاصة في الصباح، وترجّع؟"],
      ["Vous voyez flou, double ?", "Œdème papillaire, paralysie du VI", "تشوف مضبّب ولا زوج زوج؟"],
      ["Faiblesse ou engourdissement des bras, des jambes ?", "Déficit, compression", "يديك ولا رجليك ضعاف ولا فيهم التنمال؟"],
      ["Mal au dos qui descend dans la jambe ? Du mal à uriner ?", "Radiculalgie, syndrome de la queue de cheval", "الظهر يوجعك ويهبط للرجل؟ صعيب عليك تبول؟"],
      ["Vous prenez un traitement qui fluidifie le sang ?", "Risque hémorragique", "راك تشرب دوا يرقّق الدم؟"],
    ],
    pqrst: "P : toux, effort (HTIC, hernie discale), décubitus · Q : en étau, radiculaire (décharge électrique) · R : trajet radiculaire · S : EVA, déficit · T : progressif (tumeur) ou brutal (hémorragie).",
    associated: "Vomissements en jet, troubles visuels, convulsions, troubles de conscience, déficit, troubles sphinctériens.",
    redFlags: "Baisse de la conscience, anisocorie · intervalle libre · anesthésie en selle et rétention (queue de cheval) · déficit qui progresse.",
    terrain: "Anticoagulants, alcool, cancer connu (métastases), chirurgie neurochirurgicale antérieure, valve de dérivation.",
  },
  "chirurgie-thoracique": {
    questions: [
      ["Une douleur brutale dans la poitrine ? Essoufflement ?", "Pneumothorax", "جاك الوجع في صدرك مرة وحدة؟ يتقطع عليك النفس؟"],
      ["Vous crachez du sang ?", "Hémoptysie (cancer, aspergillome, dilatation des bronches)", "تكح بالدم؟"],
      ["Un choc sur le thorax ?", "Volet costal, hémothorax", "ضربت في صدرك؟"],
      ["Vous fumez ? Vous avez maigri ?", "Cancer bronchique", "تكمي؟ نقصت في الميزان؟"],
      ["Contact avec des chiens ? Un kyste connu ?", "Kyste hydatique pulmonaire", "عندك الكلاب ولا تقرب ليهم؟"],
    ],
    pqrst: "P : inspiration, toux, mouvement · Q : en coup de poignard (plèvre) · R : latéralisée · S : dyspnée · T : brutale ou progressive.",
    associated: "Toux, hémoptysie, fièvre, dysphonie, dysphagie, AEG.",
    redFlags: "Détresse respiratoire, déviation trachéale, hypotension (pneumothorax compressif) · hémoptysie massive · hémothorax avec choc.",
    terrain: "Tabac, BPCO, tuberculose, profession (amiante), chirurgie thoracique antérieure, fonction respiratoire.",
  },
  "chirurgie-cardiovasculaire": {
    questions: [
      ["En marchant, le mollet fait mal et vous oblige à vous arrêter ? Après combien de mètres ?", "Claudication intermittente (périmètre de marche)", "كي تمشي يجيك وجع في الساق ويخليك توقف؟ بعد شحال من متر؟"],
      ["Mal aux pieds la nuit, calmé jambes pendantes ?", "Douleurs de décubitus (ischémie critique)", "رجليك يوجعوك في الليل وترتاح كي تهبطهم من السرير؟"],
      ["Une plaie au pied qui ne guérit pas ?", "Troubles trophiques", "عندك جرح في رجلك ما يبراش؟"],
      ["Le membre est devenu brutalement froid, pâle, douloureux ?", "Ischémie aiguë", "رجلك ولات باردة وبيضا مرة وحدة؟"],
      ["Une douleur brutale et intense dans la poitrine, le dos ou le ventre ?", "Dissection, rupture d'anévrisme", "جاك وجع قوي في صدرك ولا ظهرك ولا كرشك مرة وحدة؟"],
      ["Varices, jambes lourdes ?", "Insuffisance veineuse", "عندك الدوالي؟ رجليك ثقال؟"],
    ],
    pqrst: "P : marche (périmètre), décubitus · Q : crampe, brûlure · R : mollet, cuisse, fesse (niveau de la lésion) · S : périmètre en mètres · T : ancienneté, aggravation.",
    associated: "Dysfonction érectile (syndrome de Leriche), troubles trophiques, œdèmes, douleur thoracique, dyspnée, palpitations.",
    redFlags: "Ischémie aiguë (douleur, pâleur, pouls aboli, paresthésies, paralysie, froideur) · douleur abdominale avec masse battante et choc (rupture d'anévrisme) · douleurs de décubitus, nécrose.",
    terrain: "Facteurs de risque (le tabac surtout), diabète, coronaropathie, AVC, insuffisance rénale, anticoagulants et antiagrégants.",
  },
  "chirurgie-pediatrique": {
    questions: [
      ["(Aux parents) Depuis quand a-t-il mal ? Où ?", "Siège de la douleur", "من وقتاش يشكي؟ وين يوجعو؟"],
      ["Il a vomi ? C'était vert ?", "Vomissements bilieux = occlusion (volvulus)", "رجّع؟ كان أخضر؟"],
      ["Il a fait ses selles ? Il y avait du sang ?", "Invagination (selles « gelée de groseille »)", "دار الكاكا؟ فيه الدم؟"],
      ["Il pleure par crises en se pliant, puis se calme ?", "Invagination intestinale aiguë", "يبكي مرة مرة ويطوي روحو، ومن بعد يهدا؟"],
      ["Une boule à l'aine ou aux bourses ?", "Hernie étranglée, torsion", "كاين شي حبة في الفخذ ولا في les bourses؟"],
      ["Il boit, il urine bien ?", "Déshydratation", "راهو يشرب ويبول مليح؟"],
    ],
    pqrst: "Souvent par les parents — P : alimentation, mouvements · Q : par crises (colique) ou continue · R : siège montré · S : pleurs, refus de jouer · T : début, évolution.",
    associated: "Fièvre, vomissements, troubles du transit, rectorragie, signes urinaires, toux (une pneumonie de la base donne mal au ventre).",
    redFlags: "Vomissements bilieux · bourse aiguë douloureuse (torsion) · déshydratation · pâleur, léthargie · masse abdominale.",
    terrain: "Âge, poids, période néonatale, vaccins, antécédents chirurgicaux, jeûne, allergies.",
  },
  "maxillo-faciale": {
    questions: [
      ["Où avez-vous mal ? Une dent ?", "Douleur dentaire, cellulite d'origine dentaire", "وين يوجعك؟ ضرسة؟"],
      ["Le gonflement a commencé quand ? Il augmente ?", "Cellulite (extension)", "الانتفاخ وقتاش بدا؟ راهو يكبر؟"],
      ["Vous arrivez à ouvrir la bouche ? À avaler ?", "Trismus, dysphagie (plancher buccal)", "تقدر تحل فمك مليح؟ تبلع مليح؟"],
      ["Vos dents s'emboîtent comme avant ?", "Trouble de l'articulé = fracture", "سنانك يتلاقاو كيما قبل؟"],
      ["La lèvre ou le menton sont engourdis ?", "Atteinte du nerf alvéolaire inférieur (V3)", "تحس الشفة ولا الدقن نايمين؟"],
      ["Vous fumez ? La chemma ? Une plaie dans la bouche qui ne guérit pas ?", "Cancer de la cavité buccale", "تكمي ولا تشمّ الشمة؟ عندك جرح في فمك ما يبراش؟"],
    ],
    pqrst: "P : mastication, chaud ou froid · Q : pulsatile (pulpite), sourde · R : dent, irradiation à l'oreille · S : EVA, insomnie · T : début, évolution.",
    associated: "Fièvre, trismus, dysphagie, dyspnée, hypersialorrhée, saignement, hypoesthésie.",
    redFlags: "Dyspnée, dysphagie, cellulite du plancher buccal (angine de Ludwig) · trismus serré fébrile · extension cervicale ou médiastinale.",
    terrain: "Tabac, chemma, alcool, hygiène bucco-dentaire, diabète, immunodépression, anticoagulants.",
  },
  brules: {
    questions: [
      ["Brûlé par quoi : eau, huile, flamme, gaz, électricité, produit ?", "L'agent prédit la profondeur et les lésions associées", "تحرقت بواش؟ الما السخون، الزيت، النار، الغاز، الضو ولا شي دوا؟"],
      ["Quand exactement ? Qu'est-ce qui a été fait ensuite ?", "Heure (départ du remplissage), refroidissement", "وقتاش بالضبط؟ واش درتو من بعد؟"],
      ["Dans un endroit fermé ? Avec beaucoup de fumée ?", "Inhalation de fumées, monoxyde de carbone", "كنت في بلاصة مغلقة؟ كان الدخان بزاف؟"],
      ["La voix a changé ? Du mal à respirer ?", "Brûlure des voies aériennes", "صوتك تبدّل؟ صعيب عليك تتنفس؟"],
      ["Vous êtes tombé, avez perdu connaissance ?", "Traumatisme associé", "طحت ولا غاب عليك العقل؟"],
      ["Vaccin contre le tétanos ?", "Prophylaxie", "درت لقاح التيتانوس؟"],
    ],
    pqrst: "Agent, heure, durée de contact, lieu (clos ?), refroidissement (eau tempérée 15 min), étendue (SCB), profondeur, localisations à risque (visage, mains, périnée, plis, brûlures circulaires).",
    associated: "Dyspnée, dysphonie, toux avec suies, céphalées ou confusion (CO), douleur thoracique ou palpitations (électrisation), traumatismes.",
    redFlags: "Inhalation (voix rauque, suies, stridor) · SCB > 20 % chez l'adulte, > 10 % chez l'enfant · brûlure circulaire (effet garrot) · électrisation (troubles du rythme, rhabdomyolyse) · lésions évocatrices de maltraitance chez l'enfant.",
    terrain: "Âge, poids (calcul du remplissage), comorbidités, tétanos, contexte (domestique, professionnel, geste suicidaire, maltraitance).",
  },
  pediatrie: {
    questions: [
      ["(Aux parents) La fièvre depuis quand ? Combien ?", "Fièvre, tolérance", "من وقتاش السخانة؟ شحال؟"],
      ["Il tousse ? Il respire vite ou avec effort ?", "Détresse respiratoire (bronchiolite, pneumonie)", "يكح؟ يتنفس بالزربة ولا بالسيف؟"],
      ["Il tète, il mange bien ? Il vomit ? La diarrhée ?", "Déshydratation", "راهو يرضع ولا ياكل مليح؟ يرجّع؟ الكرش تجري؟"],
      ["Il urine bien ? Combien de couches mouillées ?", "Diurèse (déshydratation)", "يبول مليح؟ شحال من كوش مبلولة؟"],
      ["Il est plus endormi que d'habitude ? Il a convulsé ?", "Signes neurologiques (méningite)", "راهو راقد بزاف على العادة؟ جاتو كريز؟"],
      ["Il est bien vacciné ? Vous avez le carnet ?", "Calendrier vaccinal", "تلقّح كامل؟ عندك الكارني؟"],
      ["Quelqu'un est malade à la maison ou à la crèche ?", "Contage", "كاين واحد مريض في الدار ولا في الكريش؟"],
    ],
    pqrst: "Par les parents : début, intensité, tolérance (jeu, alimentation, sommeil), évolution, traitements donnés (doses par kg).",
    associated: "Fièvre, toux, gêne respiratoire, vomissements, diarrhée, éruption, convulsions, pleurs, somnolence, refus alimentaire.",
    redFlags: "Nourrisson de moins de 3 mois fébrile · purpura · détresse respiratoire · déshydratation > 10 % · léthargie, hypotonie, fontanelle bombée · convulsions.",
    terrain: "Grossesse, accouchement, période néonatale, alimentation, développement psychomoteur, vaccins, antécédents, fratrie, consanguinité, conditions de vie.",
  },
  neonatologie: {
    questions: [
      ["(À la mère) Grossesse suivie ? Né à terme ?", "Prématurité, pathologies maternelles", "الحمل كان متبوع؟ ولدتي في شهرك؟"],
      ["Fièvre pendant le travail ? La poche s'est rompue combien d'heures avant ?", "Facteurs d'infection materno-fœtale", "جاتك السخانة وقت الولادة؟ الما تاعك تهرّق قبل الولادة بشحال؟"],
      ["Le liquide était clair ?", "Liquide méconial ou teinté", "الما كان صافي؟"],
      ["Il a crié tout de suite ?", "Adaptation à la naissance (Apgar)", "بكى في الحين؟"],
      ["Il tète bien ? Combien de fois par jour ?", "Alimentation", "راهو يرضع مليح؟ شحال من مرة في النهار؟"],
      ["Il a fait le méconium ? Il a uriné ?", "Perméabilité digestive et diurèse (avant 24–48 h)", "دار الكاكا الكحلة؟ بال؟"],
      ["Il devient jaune ? Depuis quand ?", "Ictère précoce (avant 24 h = pathologique)", "راهو يصفار؟ من وقتاش؟"],
    ],
    pqrst: "Par la mère et l'équipe : heure d'apparition (en heures de vie), évolution, tolérance.",
    associated: "Détresse respiratoire, cyanose, ictère, refus de téter, vomissements (bilieux ?), hypotonie, convulsions, hypothermie, fièvre.",
    redFlags: "Détresse respiratoire (Silverman élevé) · ictère avant 24 h · vomissements bilieux · hypotonie, convulsions · hypoglycémie · hypothermie ou fièvre (infection).",
    terrain: "Âge maternel, groupe et rhésus, sérologies (toxoplasmose, rubéole, syphilis, hépatite B, VIH), diabète gestationnel, HTA, prélèvement vaginal, corticothérapie anténatale, mode d'accouchement.",
  },
  obstetrique: {
    questions: [
      ["La date de vos dernières règles ? Le terme ?", "Âge gestationnel", "آخر عادة شهرية وقتاش؟ شحال عندك في الحمل؟"],
      ["Vous avez des contractions ? Toutes les combien ?", "Travail, menace d'accouchement prématuré", "عندك الطلق؟ كل شحال يجيك؟"],
      ["Vous perdez du liquide ou du sang ?", "Rupture des membranes, métrorragies (placenta)", "يهبط لك الما ولا الدم؟"],
      ["Le bébé bouge bien ?", "Vitalité fœtale (mouvements actifs)", "تحسي الطفل يتحرك مليح؟"],
      ["Maux de tête, vision trouble, douleur en barre au creux de l'estomac ?", "Prééclampsie", "راسك يوجعك؟ تشوفي النجوم ولا مضبّب؟ يوجعك فم المعدة؟"],
      ["Brûlures en urinant ? Fièvre ?", "Infection urinaire, chorioamniotite", "يحرقك البول؟ عندك السخانة؟"],
      ["Vos grossesses et accouchements précédents ? Une césarienne ?", "Parité, utérus cicatriciel", "شحال من مرة ولدتي؟ درتي سيزارين؟"],
    ],
    pqrst: "P : repos, position · Q : contractions (durcissement intermittent) ou douleur permanente (hématome rétroplacentaire) · R : abdominale, lombaire · S : intensité · T : début, fréquence, durée, régularité.",
    associated: "Métrorragies, perte de liquide, céphalées, troubles visuels, barre épigastrique, œdèmes, fièvre, signes urinaires, diminution des mouvements actifs.",
    redFlags: "Métrorragies du 3e trimestre (pas de toucher vaginal avant l'échographie) · TA ≥ 160/110 ou signes neurologiques · utérus de bois avec métrorragies (HRP) · absence de mouvements fœtaux · fièvre avec rupture des membranes · procidence du cordon.",
    terrain: "Gestité et parité, groupe et rhésus, sérologies, diabète, HTA, césarienne antérieure, suivi de la grossesse, échographies, âge.",
  },
  gynecologie: {
    questions: [
      ["La date de vos dernières règles ? Cycles réguliers ?", "Éliminer une grossesse", "آخر عادة شهرية وقتاش؟ تجيك في وقتها؟"],
      ["Des saignements en dehors des règles, après les rapports, après la ménopause ?", "Métrorragies (après la ménopause : cancer de l'endomètre)", "يجيك الدم برّا العادة؟ ولا من بعد العلاقة؟ ولا من بعد ما حبستي؟"],
      ["Des douleurs du bas-ventre ? Pendant les règles ou les rapports ?", "Endométriose, infection, kyste", "يوجعك تحت الكرش؟ في وقت العادة ولا في العلاقة؟"],
      ["Des pertes ? Une odeur, des démangeaisons ?", "Infection génitale", "عندك الإفرازات؟ فيها الريحة ولا الحكة؟"],
      ["Une contraception ? Un projet de grossesse ?", "Contexte, infertilité", "راكي تستعملي حبوب منع الحمل؟ تحبي تجيبي ذرية؟"],
      ["Le dernier frottis ? Une boule dans un sein ?", "Dépistage", "آخر مرة درتي الفروتي وقتاش؟ حسيتي بشي حبة في الصدر؟"],
    ],
    pqrst: "P : règles, rapports, effort · Q : crampe, torsion, pesanteur · R : latéralisée, irradiation lombaire ou à la cuisse · S : EVA · T : cyclique ou non, début brutal (torsion, grossesse extra-utérine).",
    associated: "Métrorragies, leucorrhées, fièvre, troubles urinaires ou digestifs, masse pelvienne, bouffées de chaleur, dyspareunie.",
    redFlags: "Douleur, métrorragies et retard de règles (grossesse extra-utérine) · choc · douleur brutale latéralisée (torsion d'annexe) · fièvre et douleur pelvienne (salpingite) · saignement après la ménopause.",
    terrain: "Ménarche, cycles, gestité et parité, contraception, antécédents gynécologiques et chirurgicaux, IST, frottis, mammographie, cancers du sein ou de l'ovaire dans la famille.",
  },
  orl: {
    questions: [
      ["Vous entendez moins bien ? D'une oreille ou des deux ?", "Surdité de transmission ou de perception", "ولّيت تسمع شوية؟ من ودن وحدة ولا الزوج؟"],
      ["Mal à l'oreille ? Ça coule ?", "Otite (moyenne aiguë, externe, cholestéatome)", "ودنك توجعك؟ يخرج منها الما؟"],
      ["La tête tourne ? Combien de temps ? Des bourdonnements ?", "Vertige périphérique ou central", "الدنيا تدور بيك؟ شحال يقعد؟ تسمع الزنزنة في ودنك؟"],
      ["Le nez est bouché ? D'un côté ? Il saigne ?", "Obstruction (polype, tumeur), épistaxis", "نيفك مسدود؟ من جيهة وحدة؟ يخرج منو الدم؟"],
      ["Mal en avalant ? La voix a changé ?", "Angine, phlegmon ; dysphonie de plus de 3 semaines = laryngoscopie", "يوجعك حلقك كي تبلع؟ صوتك تبدّل؟"],
      ["Une boule dans le cou ?", "Adénopathie cervicale", "كاين حبة في رقبتك؟"],
    ],
    pqrst: "P : déglutition, mouchage, mouvements de la tête · Q : otalgie, vertige rotatoire · R : uni- ou bilatéral · S : retentissement · T : début, durée (vertige de quelques secondes : VPPB ; d'heures : Ménière ; de jours : névrite).",
    associated: "Fièvre, céphalées, troubles visuels, paralysie faciale, dyspnée, dysphagie, amaigrissement.",
    redFlags: "Dyspnée laryngée (stridor) · trismus avec luette déviée (phlegmon) · surdité brutale (urgence, avant 48 h) · paralysie faciale · dysphonie persistante chez un fumeur · épistaxis abondante.",
    terrain: "Tabac, alcool, chemma, exposition au bruit, antécédents otologiques, allergies, médicaments ototoxiques.",
  },
  ophtalmologie: {
    questions: [
      ["Vous voyez moins bien ? D'un coup ou progressivement ? Quel œil ?", "Baisse de vision brutale (urgence) ou progressive", "نقص الشوف مرة وحدة ولا شوية بشوية؟ في أنهي عين؟"],
      ["L'œil est rouge ? Il fait mal ?", "Œil rouge douloureux : glaucome aigu, kératite, uvéite", "عينك حمرا؟ توجعك؟"],
      ["La lumière vous gêne ?", "Photophobie (kératite, uvéite)", "الضو يقلقك؟"],
      ["Vous voyez double ? Des mouches, des éclairs, un voile ?", "Diplopie, décollement de rétine", "تشوف زوج زوج؟ تشوف الذبان ولا البرق ولا ستار قدام عينك؟"],
      ["Les lignes droites paraissent tordues ?", "Métamorphopsies (macula)", "الخطوط المستقيمة تبانلك معوجين؟"],
      ["Diabète ? Tension ? Un choc ou un corps étranger dans l'œil ?", "Terrain, traumatisme", "عندك السكر ولا الطانسيو؟ ضربت عينك ولا دخلها شي حاجة؟"],
    ],
    pqrst: "P : lumière, mouvements des yeux · Q : flou, voile, amputation du champ visuel · R : œil atteint · S : acuité visuelle · T : brutal ou progressif, durée.",
    associated: "Céphalées, nausées (glaucome aigu), larmoiement, sécrétions, prurit, diplopie, signes neurologiques.",
    redFlags: "Baisse brutale de la vision · œil rouge douloureux avec baisse de vision · traumatisme perforant, brûlure chimique (lavage immédiat) · éclairs et voile (décollement de rétine) · diplopie avec céphalée.",
    terrain: "Lunettes, chirurgie oculaire, glaucome, diabète, HTA, corticoïdes, glaucome dans la famille.",
  },
  dermatologie: {
    questions: [
      ["Depuis quand ? Où ça a commencé ? Ça s'est étendu ?", "Chronologie, topographie", "من وقتاش؟ وين بدات؟ راهي تزيد؟"],
      ["Ça gratte ? Ça brûle ?", "Prurit, douleur", "يحكّك ولا يحرقك؟"],
      ["Un nouveau médicament dans les semaines d'avant ?", "Toxidermie", "شربت دوا جديد قبل؟"],
      ["Contact avec un produit, un animal, le soleil ?", "Dermatite de contact, photosensibilité", "قسيت شي حاجة جديدة؟ قعدت في الشمس؟"],
      ["Quelqu'un à la maison a la même chose ?", "Gale, teigne, contagion", "كاين واحد آخر في الدار عندو كيفك؟"],
      ["Des lésions dans la bouche, les yeux, les parties génitales ? De la fièvre ?", "Atteinte muqueuse (syndrome de Stevens-Johnson)", "عندك جروح في الفم ولا العينين؟ السخانة؟"],
    ],
    pqrst: "P : soleil, contact, médicament · Q : prurit, douleur, brûlure · R : topographie (plis, zones exposées, symétrie) · S : étendue, retentissement · T : début, évolution, récidives.",
    associated: "Fièvre, arthralgies, atteinte muqueuse, AEG, adénopathies.",
    redFlags: "Décollement cutané, Nikolsky positif · atteinte muqueuse · fièvre avec éruption étendue (DRESS) · purpura nécrotique · lésion pigmentée qui change (critères ABCDE).",
    terrain: "Atopie, psoriasis, médicaments, profession, contacts, voyages, animaux, antécédents familiaux.",
  },
  psychiatrie: {
    questions: [
      ["Qui a souhaité cette consultation : vous, ou votre entourage ?", "Demande, mode d'arrivée", "شكون اللي حب تجي لهنا؟ نتا ولا العايلة؟"],
      ["Comment est votre moral ces dernières semaines ?", "Humeur, anhédonie", "كيفاش المورال هاد الأيام؟ مازال تفرح بالحوايج؟"],
      ["Vous dormez bien ? Vous mangez ?", "Conduites instinctuelles", "راك ترقد مليح؟ تاكل مليح؟"],
      ["Vous entendez des voix ou voyez des choses que les autres ne perçoivent pas ?", "Hallucinations", "تسمع أصوات وما كان حتى واحد؟ تشوف حوايج ما يشوفوهمش الناس؟"],
      ["Vous avez l'impression qu'on vous veut du mal ?", "Idées délirantes de persécution", "تحس بلي كاين شكون حاب يضرّك؟"],
      ["Vous avez pensé à vous faire du mal, à mourir ? Vous avez imaginé comment ?", "Risque suicidaire — le demander ne pousse pas à l'acte", "جاتك فكرة تقتل روحك؟ خمّمت كيفاش؟"],
      ["Alcool, cannabis, comprimés ?", "Conduites addictives", "تشرب الشراب ولا تكمي الزطلة ولا تاخذ الحبوب؟"],
    ],
    pqrst: "Début, facteur déclenchant (deuil, conflit, perte d'emploi, substances), évolution, retentissement (travail, famille), épisodes antérieurs.",
    associated: "Insomnie, anorexie, anxiété, agitation, ralentissement, plaintes somatiques, consommation de substances.",
    redFlags: "Idées suicidaires avec scénario et moyens · agitation, hétéro-agressivité · refus alimentaire · confusion (cause organique ?) · catatonie.",
    terrain: "Antécédents psychiatriques (hospitalisations, tentatives, traitements), addictions, antécédents familiaux, biographie, entourage, soutien, situation sociale.",
  },
  readaptation: {
    questions: [
      ["Qu'est-ce qui vous gêne le plus au quotidien ?", "Objectifs du patient", "واش أكثر حاجة تقلقك في حياتك اليومية؟"],
      ["Vous marchez seul ? Avec une canne ? Sur quelle distance ?", "Périmètre, aides techniques", "تمشي وحدك ولا بالعكاز؟ شحال تقدر تمشي؟"],
      ["Vous tombez ?", "Chutes, équilibre", "تطيح؟ شحال من مرة؟"],
      ["Vous arrivez à vous laver, vous habiller, manger seul ?", "Autonomie (Barthel, MIF)", "تقدر تغسل وتلبس وتاكل وحدك؟"],
      ["Des fuites d'urines ? Du mal à avaler ?", "Sphincters, déglutition", "يهرب لك البول؟ صعيب عليك تبلع؟"],
      ["Des douleurs ? Des raideurs ?", "Douleur, spasticité", "عندك الوجع ولا اليباسة؟"],
    ],
    pqrst: "Atteinte initiale (date, cause), récupération, douleur (EVA), retentissement sur les activités et la vie sociale.",
    associated: "Douleur, spasticité, troubles cognitifs, dépression, escarres, troubles de la déglutition.",
    redFlags: "Chutes répétées · escarre · fausses routes · phlébite · dépression sévère.",
    terrain: "Pathologie initiale, comorbidités, logement (étages, escaliers), entourage, aides, profession, projet.",
  },
  urgences: {
    questions: [
      ["Qu'est-ce qui s'est passé ? Depuis quand ?", "Motif, heure de début", "واش صرا؟ من وقتاش؟"],
      ["Où avez-vous mal ? Combien sur 10 ?", "Douleur (EVA)", "وين يوجعك؟ شحال من 10؟"],
      ["Vous respirez bien ?", "B — respiration", "راك تتنفس مليح؟"],
      ["Vous avez perdu connaissance ? Convulsé ?", "D — neurologique", "غاب عليك العقل؟ جاتك كريز؟"],
      ["Maladies, médicaments (anticoagulants, insuline), allergies ?", "Terrain à risque", "عندك شي مرض؟ راك تشرب دوا يرقّق الدم ولا الأنسولين؟ عندك الحساسية؟"],
      ["Le dernier repas ?", "Jeûne (anesthésie)", "آخر مرة كليت وقتاش؟"],
    ],
    pqrst: "Plainte principale en 30 secondes (P, Q, R, S, T), après la stabilisation ABCDE.",
    associated: "Selon la plainte ; cherche activement les signes de gravité.",
    redFlags: "Toute anomalie ABCDE · douleur thoracique · déficit neurologique · purpura fébrile · hémorragie active · détresse respiratoire.",
    terrain: "SAMPLE : Signes, Allergies, Médicaments, Passé médical, dernier repas (Last meal), Événement.",
  },
  reanimation: {
    questions: [
      ["(À la famille, à l'équipe) Que s'est-il passé ? Depuis quand ?", "Histoire, chronologie", "واش صرا؟ من وقتاش؟"],
      ["Comment allait-il avant ? Il était autonome ?", "Autonomie antérieure (projet de soins)", "كيفاش كان قبل؟ يمشي ويقضي حوايجو وحدو؟"],
      ["Maladies chroniques, traitements ?", "Comorbidités", "عندو شي مرض مزمن؟ واش يشرب من دوا؟"],
      ["Des allergies ?", "Sécurité", "عندو الحساسية لشي دوا؟"],
      ["A-t-il exprimé des souhaits sur ses soins ?", "Directives anticipées, limitation des traitements", "قال لكم شي حاجة على العلاج اللي يحب ولا ما يحبش؟"],
    ],
    pqrst: "Défaillance : organe(s), début, évolution, traitements reçus (remplissage, amines, ventilation) et réponse.",
    associated: "Fièvre, oligurie, hémorragie, troubles de conscience, convulsions, ictère.",
    redFlags: "Hypotension malgré le remplissage · hypoxémie réfractaire · GCS ≤ 8 · lactates en hausse · anurie · purpura extensif.",
    terrain: "Autonomie, comorbidités, traitements (anticoagulants, immunosuppresseurs), souhaits du patient.",
  },
  anesthesie: {
    questions: [
      ["Vous avez déjà été opéré ? L'anesthésie s'est bien passée ?", "Antécédents anesthésiques (intubation difficile, nausées, allergie)", "عمرك درت عملية؟ البنج جاز مليح؟"],
      ["Un problème grave avec l'anesthésie dans la famille ?", "Hyperthermie maligne, déficit en pseudocholinestérase", "كاين في العايلة واحد صرا لو مشكل مع البنج؟"],
      ["Vous montez un étage sans vous arrêter ?", "Capacité fonctionnelle (≥ 4 MET)", "تقدر تطلع طابق بلا ما توقف؟"],
      ["Vous ronflez ? Vous vous endormez dans la journée ?", "Apnées du sommeil (STOP-BANG)", "تشخر في الليل؟ ترقد في النهار بلا ما تحس؟"],
      ["Vous saignez facilement ?", "Hémostase", "يخرج لك الدم بالساهل ولا ما يحبسش؟"],
      ["Vous prenez un anticoagulant, un antiagrégant, de l'insuline ?", "Gestion des traitements autour de l'intervention", "راك تشرب دوا يرقّق الدم ولا الأنسولين؟"],
      ["Des allergies ? Des dents fragiles ou un dentier ?", "Allergie, intubation", "عندك الحساسية؟ عندك سنان يتحركو ولا طقم؟"],
    ],
    pqrst: "Symptômes cardio-respiratoires : dyspnée d'effort, douleur thoracique, palpitations — à quel effort (MET), depuis quand, stables ou non.",
    associated: "Reflux, ronflements, saignements, infection en cours.",
    redFlags: "Angor instable, insuffisance cardiaque décompensée, valvulopathie sévère · critères d'intubation difficile · allergie aux curares ou au latex · infection respiratoire en cours · jeûne non respecté.",
    terrain: "Classe ASA, comorbidités, traitements à poursuivre ou à arrêter, jeûne, tabac (arrêt), consentement, grossesse possible.",
  },
};

/** The terrain's interview guide: what to ask, why, and how to say it in Darija. */
export function interviewGuide(terrainId: string): InterviewGuide | undefined {
  return own(INTERVIEW_GUIDES, terrainId);
}
