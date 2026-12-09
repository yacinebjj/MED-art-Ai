import type { ServiceReference } from "./types";

/** Mère et enfant, spécialités, urgences et réanimation. */
export const AUTRES_SERVICES: Readonly<Record<string, ServiceReference>> = {
  pediatrie: {
    frequent:
      "Infections respiratoires (bronchiolite, pneumonie, otite, angine) · Gastro-entérites et déshydratation · Asthme de l'enfant · Retard de croissance, malnutrition, rachitisme · Anémie ferriprive · Infections urinaires · Diabète de type 1 · Convulsions fébriles · Maladies génétiques (drépanocytose, thalassémie, mucoviscidose) · Cardiopathies congénitales",
    vital: "Déshydratation sévère, choc · Méningite, purpura fulminans · Détresse respiratoire (bronchiolite sévère, corps étranger, laryngite) · Acidocétose inaugurale · État de mal convulsif · Maltraitance",
    syndromes:
      "Déshydratation aiguë · Détresse respiratoire (polypnée, tirage, battement des ailes du nez) · Syndrome méningé (fontanelle bombée chez le nourrisson) · Syndrome infectieux · Retard staturo-pondéral · Syndrome anémique",
    bilan1:
      "Courbes de croissance (poids, taille, périmètre crânien), carnet vaccinal (PEV) · NFS, CRP, ionogramme, glycémie · Bandelette urinaire, ECBU (sondage ou poche chez le nourrisson) · Radiographie thoracique · Ponction lombaire si fièvre avec signes méningés, ou nourrisson de moins de 3 mois fébrile",
    bilan2:
      "Ferritine, bilan nutritionnel ; calcémie, vitamine D, PAL (rachitisme) · Échographies (rénale, abdominale, transfontanellaire) · Échocardiographie · Électrophorèse de l'hémoglobine · Test de la sueur · Anticorps anti-transglutaminase (malabsorption)",
    cat:
      "Déshydratation : SRO si < 10 % et bien tolérée ; réhydratation IV si sévère · Fièvre : paracétamol, hydratation, recherche de la cause · Bronchiolite : désobstruction nasale, repas fractionnés, oxygène si SpO₂ < 92 % · Convulsion : position latérale, benzodiazépine au-delà de 5 min · Doses au poids, rattrapage vaccinal, éducation des parents",
    tests: ["deshydratation", "trc", "silverman", "tirage", "balancement", "kernig", "brudzinski", "glasgow"],
  },
  neonatologie: {
    frequent:
      "Ictère néonatal (physiologique, incompatibilité ABO ou Rhésus) · Infection materno-fœtale · Détresse respiratoire (retard de résorption, maladie des membranes hyalines) · Prématurité, hypotrophie · Hypoglycémie néonatale · Asphyxie périnatale · Malformations congénitales · Difficultés d'allaitement, perte de poids",
    vital: "Infection néonatale grave · Détresse respiratoire sévère (Silverman ≥ 5) · Ictère précoce (< 24 h) ou intense (risque d'ictère nucléaire) · Hypoglycémie sévère · Convulsions néonatales · Cardiopathie ducto-dépendante · Hernie diaphragmatique, atrésie de l'œsophage",
    syndromes:
      "Détresse respiratoire néonatale · Infection néonatale (troubles hémodynamiques, hypo- ou hyperthermie, apnées) · Ictère (bilirubine libre ou conjuguée) · Hypotonie · Syndrome hémorragique (carence en vitamine K)",
    bilan1:
      "Apgar, Silverman, examen systématique (réflexes archaïques) · Glycémie capillaire · NFS, CRP (à H12–H24), hémoculture · Bilirubine (transcutanée puis sanguine), groupes de l'enfant et de la mère, Coombs direct · Gaz du sang · Radiographie thoracique si détresse",
    bilan2: "Ponction lombaire si infection suspectée · Échographie transfontanellaire, échocardiographie · Dépistages néonatals · Bilan malformatif",
    cat:
      "Prévenir l'hypothermie (peau à peau, incubateur), désobstruction, oxygène ou ventilation selon le Silverman · Antibiothérapie probabiliste si infection materno-fœtale suspectée, après les prélèvements · Photothérapie ou exsanguino-transfusion selon les courbes de bilirubine · Hypoglycémie : alimentation précoce, glucosé 10 % IV · Vitamine K, soutien de l'allaitement",
    tests: ["silverman", "trc", "tirage", "balancement", "deshydratation"],
  },
  obstetrique: {
    frequent:
      "Grossesse normale (suivi) · Prééclampsie, HTA gravidique · Diabète gestationnel · Menace d'accouchement prématuré · Rupture prématurée des membranes · Métrorragies (1er trimestre : fausse couche, GEU ; 3e trimestre : placenta prævia, HRP) · Anémie de la grossesse · Infections (urinaires, toxoplasmose, rubéole) · Grossesse prolongée · Accouchement, suites de couches",
    vital: "Éclampsie, HELLP syndrome · Hématome rétro-placentaire · Placenta prævia hémorragique · Hémorragie du post-partum · Rupture utérine (utérus cicatriciel) · GEU rompue · Embolie amniotique, procidence du cordon",
    syndromes:
      "Syndrome vasculo-rénal (HTA, protéinurie, œdèmes) · Hémorragie obstétricale · Menace d'accouchement prématuré (contractions et modifications du col) · Syndrome infectieux (chorioamniotite) · Anomalies du rythme cardiaque fœtal",
    bilan1:
      "Groupe, Rhésus, RAI · NFS, glycémie à jeun ou HGPO 75 g (24–28 SA) · Sérologies (toxoplasmose, rubéole, syphilis, VIH, VHB) · Bandelette urinaire à chaque consultation, ECBU · Échographies (11–14, 22 et 32 SA) · Prééclampsie : protéinurie, NFS-plaquettes, ASAT, ALAT, LDH, créatinine, uricémie, haptoglobine",
    bilan2: "Enregistrement du rythme cardiaque fœtal · Doppler ombilical et utérin · Mesure échographique du col · Prélèvement vaginal (streptocoque B à 35–37 SA) · Test de Kleihauer",
    cat:
      "Prééclampsie sévère : hospitalisation, antihypertenseurs (nicardipine, labétalol), sulfate de magnésium, corticothérapie anténatale avant 34 SA, extraction selon la gravité et le terme · Menace d'accouchement prématuré : tocolyse, corticoïdes · Rupture des membranes : antibiothérapie, surveillance infectieuse · Hémorragie du post-partum : délivrance artificielle, révision utérine, ocytociques, massage utérin, remplissage, transfusion · Anti-D si Rhésus négatif",
    tests: ["leopold", "bu-preeclampsie", "tarnier", "toucher-pelvien", "godet", "rot-rotulien"],
  },
  gynecologie: {
    frequent:
      "Troubles du cycle (aménorrhée, ménorragies, métrorragies) · Fibromes utérins · Kystes de l'ovaire · Infections génitales (vaginite, cervicite, salpingite) · Endométriose · Syndrome des ovaires polykystiques · Prolapsus génital · Ménopause · Cancers du col, de l'endomètre, de l'ovaire, du sein · Infertilité du couple",
    vital: "GEU rompue · Torsion d'annexe · Hémorragie génitale abondante · Kyste ovarien rompu ou hémorragique · Abcès tubo-ovarien, pelvipéritonite · Choc toxique",
    syndromes:
      "Douleur pelvienne aiguë · Hémorragie génitale · Masse pelvienne · Infection génitale haute · Syndrome des ovaires polykystiques (hyperandrogénie, troubles du cycle)",
    bilan1:
      "β-hCG devant toute douleur pelvienne ou tout saignement chez une femme en âge de procréer · Échographie pelvienne (sus-pubienne et endovaginale) · NFS, CRP, groupage-Rh · Prélèvement vaginal ; frottis cervico-utérin de dépistage · Examen des seins ; mammographie selon l'âge",
    bilan2:
      "Hystéroscopie, biopsie de l'endomètre · Colposcopie et biopsie si frottis anormal · IRM pelvienne · Bilan hormonal (FSH, LH, œstradiol, prolactine, testostérone, AMH) · CA 125 · Cœlioscopie diagnostique",
    cat:
      "GEU rompue ou torsion d'annexe : chirurgie en urgence (cœlioscopie) · Hémorragie abondante : remplissage, traitement hormonal ou geste hémostatique · Infection génitale haute : antibiothérapie, traitement du partenaire · Contraception, suivi gynécologique, dépistages",
    tests: ["toucher-pelvien", "blumberg", "obturateur", "toucher-rectal", "psoas"],
  },
  orl: {
    frequent:
      "Otites (aiguë, séromuqueuse, chronique, cholestéatome) · Angines, phlegmon péri-amygdalien · Sinusites · Rhinite allergique, polypose nasale · Surdités (presbyacousie, traumatique, brusque) · Vertiges (VPPB, névrite vestibulaire, Ménière) · Épistaxis · Cancers du cavum et du larynx · Nodules thyroïdiens, adénopathies cervicales · Paralysie faciale périphérique",
    vital: "Dyspnée laryngée (épiglottite, œdème de Quincke, corps étranger, tumeur) · Épistaxis grave · Complications des otites et des sinusites (mastoïdite, méningite, thrombophlébite, abcès orbitaire) · Cellulite cervicale · Surdité brusque (urgence dans les 48 h) · Fracture du rocher",
    syndromes:
      "Syndrome otologique (otalgie, otorrhée, hypoacousie, acouphènes) · Syndrome vestibulaire (vertige rotatoire, nystagmus, déviations) · Syndrome rhino-sinusien (obstruction, rhinorrhée, douleur faciale) · Syndrome pharyngé (odynophagie, dysphagie) · Syndrome laryngé (dysphonie, dyspnée inspiratoire, stridor) · Masse cervicale",
    bilan1:
      "Otoscopie, rhinoscopie, examen de la bouche et du pharynx, palpation du cou · Acoumétrie au diapason (Weber, Rinne) · Audiogramme tonal et vocal, tympanométrie · Nasofibroscopie · NFS, CRP selon le contexte",
    bilan2: "TDM des rochers, des sinus, du cou · IRM (neurinome de l'acoustique, cavum) · Vidéonystagmographie, potentiels évoqués auditifs · Biopsies (cavum, larynx) · Échographie cervicale et thyroïdienne",
    cat:
      "Dyspnée laryngée : position assise, oxygène, corticoïdes, adrénaline si Quincke ; jamais d'examen forcé de la gorge chez l'enfant (épiglottite) ; intubation ou trachéotomie · Épistaxis : compression, méchage, contrôle de la TA et de l'hémostase · Otite moyenne aiguë : antibiothérapie selon l'âge · VPPB : manœuvre libératoire · Surdité brusque : corticoïdes en urgence",
    tests: ["weber", "rinne", "dix-hallpike", "nc-vii", "nc-viii", "nc-ix", "nc-x", "thyroide", "romberg"],
    groups: ["orl"],
  },
  ophtalmologie: {
    frequent:
      "Troubles de la réfraction · Cataracte · Glaucome chronique · Rétinopathie diabétique · Conjonctivites · Kératites · Uvéites · Décollement de rétine · DMLA · Strabisme et amblyopie de l'enfant · Traumatismes oculaires",
    vital: "Glaucome aigu par fermeture de l'angle · Occlusion de l'artère centrale de la rétine · Décollement de rétine · Endophtalmie · Brûlure chimique de l'œil · Plaie du globe · Neuropathie optique ischémique (Horton)",
    syndromes:
      "Œil rouge douloureux avec baisse de vision (kératite, uvéite, glaucome aigu) · Œil rouge indolore sans baisse de vision (conjonctivite, hémorragie sous-conjonctivale) · Baisse de vision brutale ou progressive · Diplopie · Syndrome de Claude Bernard-Horner · Leucocorie de l'enfant (rétinoblastome)",
    bilan1:
      "Acuité visuelle de loin et de près, avec correction · Lampe à fente (± fluorescéine) · Tonus oculaire · Fond d'œil après dilatation · Réflexes pupillaires, champ visuel par confrontation, oculomotricité",
    bilan2: "Champ visuel automatisé · OCT (rétine, nerf optique) · Angiographie à la fluorescéine · Échographie oculaire (milieux opaques) · Biométrie (cataracte) · VS et CRP (Horton) ; IRM orbitaire et cérébrale (névrite optique, paralysies oculomotrices)",
    cat:
      "Brûlure chimique : lavage abondant immédiat (15 à 30 min) · Glaucome aigu : acétazolamide, collyres hypotonisants, puis iridotomie au laser · Occlusion artérielle : urgence (moins de 6 h), bilan cardiovasculaire · Plaie du globe : aucune pression, coque, antibiotiques, chirurgie · Jamais de corticoïde en collyre sans examen à la lampe à fente (kératite herpétique)",
    tests: ["photomoteur", "champ-visuel", "nc-ii", "nc-iii", "nc-iv", "nc-vi"],
    groups: ["ophtalmo"],
  },
  dermatologie: {
    frequent:
      "Dermatite atopique, eczéma de contact · Psoriasis · Acné · Infections cutanées (impétigo, érysipèle, mycoses, gale) · Leishmaniose cutanée (clou de Biskra) · Urticaire · Toxidermies · Pemphigoïde bulleuse · Vitiligo · Tumeurs cutanées (carcinomes basocellulaire et épidermoïde, mélanome)",
    vital: "Nécrolyse épidermique toxique (Lyell), Stevens-Johnson · DRESS · Dermohypodermite nécrosante (fasciite) · Purpura fulminans · Érythrodermie · Angio-œdème avec anaphylaxie · Mélanome (urgence diagnostique)",
    syndromes:
      "Lésion élémentaire (macule, papule, vésicule, bulle, pustule, nodule, ulcération) et sa topographie · Éruption fébrile · Syndrome bulleux · Prurit généralisé · Signes de gravité d'une toxidermie (décollement cutané, atteinte des muqueuses, fièvre, altération de l'état général)",
    bilan1:
      "Examen de toute la peau, des muqueuses et des phanères ; lumière de Wood · Prélèvements mycologiques et bactériologiques · Frottis ou biopsie du bord d'une lésion (leishmaniose) · NFS (éosinophilie), CRP, bilan hépatique et rénal (toxidermie) · Recherche d'un signe de Nikolsky",
    bilan2: "Biopsie cutanée (histologie, immunofluorescence directe) · Sérologies (syphilis, VIH) · Bilan d'extension d'un mélanome · Tests allergologiques (patch-tests) à distance",
    cat:
      "Toxidermie grave : arrêt du médicament suspect, hospitalisation (réanimation ou centre de brûlés), soins locaux · Érysipèle : amoxicilline, traitement de la porte d'entrée · Gale : traiter le patient et tout l'entourage, laver le linge · Anaphylaxie : adrénaline IM · Photoprotection, émollients, éducation",
    tests: ["godet", "trc", "qsofa"],
  },
  psychiatrie: {
    frequent:
      "Troubles dépressifs · Troubles anxieux (anxiété généralisée, attaques de panique, phobies) · Schizophrénie et troubles psychotiques · Trouble bipolaire · Addictions (cannabis, psychotropes, alcool) · Troubles du comportement de l'adolescent · Démences, confusion du sujet âgé · Troubles du sommeil · Stress post-traumatique",
    vital: "Risque suicidaire élevé (idées, plan, moyens) · Agitation avec auto- ou hétéro-agressivité · Confusion (cause organique à rechercher) · Syndrome malin des neuroleptiques, syndrome sérotoninergique · Sevrage compliqué (delirium tremens) · Catatonie · Refus alimentaire grave",
    syndromes:
      "Syndrome dépressif (tristesse, perte du plaisir, ralentissement) · Syndrome maniaque · Syndrome délirant (thèmes, mécanismes) · Syndrome dissociatif · Syndrome anxieux · Syndrome confusionnel · Syndrome de sevrage",
    bilan1:
      "Examen psychiatrique structuré (présentation, contact, humeur, pensée, perceptions, jugement, conscience des troubles) · Évaluation du risque suicidaire (risque, urgence, dangerosité) · Examen somatique et neurologique complet · Glycémie, NFS, ionogramme, calcémie, TSH, bilans hépatique et rénal · Toxiques urinaires, alcoolémie · ECG (QTc avant un antipsychotique)",
    bilan2: "Imagerie cérébrale (premier épisode psychotique, signe neurologique, sujet âgé) · EEG · Sérologies syphilis et VIH · Lithémie, dosages des traitements · Échelles (MADRS, PANSS, MMSE)",
    cat:
      "Sécuriser le patient, l'entourage et l'équipe ; retirer les moyens létaux · Éliminer une cause organique (confusion) · Hospitaliser si risque suicidaire élevé ou agitation dangereuse (librement ou sans consentement, selon la loi) · Traitement adapté : antidépresseur, antipsychotique, thymorégulateur, anxiolytique de courte durée · Alliance thérapeutique, psychoéducation, suivi",
    tests: ["glasgow", "photomoteur", "orthostatisme"],
  },
  readaptation: {
    frequent:
      "Hémiplégie après AVC · Lombalgie chronique · Suites de traumatismes et de chirurgie orthopédique (prothèses, ligamentoplasties) · Blessés médullaires (paraplégie, tétraplégie) · Amputés · Paralysie cérébrale de l'enfant · Maladies neuromusculaires · Polyarthrite, spondyloarthrite",
    vital: "Hyperréflexie autonome du blessé médullaire (lésion au-dessus de T6) · Escarres infectées, sepsis · TVP et embolie pulmonaire · Chute avec fracture · Fausses routes, pneumopathie d'inhalation · Rétention urinaire",
    syndromes:
      "Déficit moteur (testing MRC) · Spasticité (échelle d'Ashworth) · Douleur chronique · Limitation articulaire (goniométrie) · Perte d'autonomie (Barthel, MIF) · Troubles de la marche et de l'équilibre",
    bilan1:
      "Bilan articulaire (goniométrie) et musculaire (testing) · Marche, équilibre (Romberg, appui unipodal), risque de chute · Autonomie (Barthel, MIF) · Bilan vésico-sphinctérien et cutané (escarres) · Radiographies de contrôle",
    bilan2: "Bilan urodynamique · ENMG · Analyse quantifiée de la marche · Bilan neuropsychologique · Ostéodensitométrie",
    cat:
      "Programme de rééducation par objectifs (kinésithérapie, ergothérapie, orthophonie) · Prévenir les complications : escarres (retournements, matelas), TVP, rétractions (postures, attelles), troubles urinaires · Traiter la spasticité et la douleur · Appareillage, aides techniques, aménagement du domicile · Réinsertion sociale et professionnelle",
    tests: ["mrc", "barre", "mingazzini", "romberg", "rot-rotulien", "babinski", "schober", "doigts-sol"],
    groups: ["genou", "epaule", "rachis"],
  },
  urgences: {
    frequent:
      "Douleur thoracique · Dyspnée aiguë · Douleur abdominale aiguë · Traumatismes (polytraumatisé, traumatisme crânien) · Malaises, syncopes · Intoxications (médicaments, CO, organophosphorés) · Crises convulsives · Déficit neurologique aigu · Fièvre et sepsis · Hyper- et hypoglycémies · Piqûres de scorpion (Sud)",
    vital: "Arrêt cardio-respiratoire · Choc (hypovolémique, septique, cardiogénique, anaphylactique) · Détresse respiratoire aiguë · Coma · SCA, AVC, embolie pulmonaire, dissection aortique · Polytraumatisé instable · Intoxication grave au CO",
    syndromes:
      "Détresse respiratoire (polypnée, tirage, cyanose, SpO₂ basse) · Détresse circulatoire (hypotension, tachycardie, marbrures, TRC > 3 s, oligurie) · Détresse neurologique (Glasgow ≤ 8, convulsions, déficit) · Douleur aiguë · Infection grave (qSOFA ≥ 2)",
    bilan1:
      "Tri et constantes complètes (TA, FC, FR, SpO₂, température, glycémie capillaire, Glasgow, douleur) · ECG · Gaz du sang, lactates · NFS, ionogramme, créatinine, troponine, D-dimères, lipase, β-hCG selon le contexte · Groupage-Rh, TP/TCA · Échographie clinique (eFAST), radiographie thoracique",
    bilan2: "TDM (cérébrale, thoracique, abdomino-pelvienne ; corps entier chez le polytraumatisé) · Toxicologie (paracétamolémie, alcoolémie, carboxyhémoglobine) · Hémocultures, ponction lombaire selon l'orientation",
    cat:
      "Approche ABCDE : voies aériennes, oxygène, voies veineuses, remplissage, monitorage · Traiter tout de suite ce qui tue (choc, hypoxie, hypoglycémie, trouble du rythme) · Réévaluer après chaque geste · Antidotes (naloxone, atropine et pralidoxime, hydroxocobalamine, N-acétylcystéine) · Orientation : déchocage, bloc, réanimation, hospitalisation, ou sortie avec consignes",
    tests: ["triage", "glasgow", "qsofa", "trc", "photomoteur", "nihss", "tirage", "balancement", "orthostatisme"],
    groups: ["urgences"],
  },
  reanimation: {
    frequent:
      "Choc septique · Insuffisance respiratoire aiguë (pneumonie, SDRA, BPCO décompensée) · Comas (toxique, métabolique, neurologique) · Polytraumatisés, traumatisés crâniens graves · Suites de chirurgie lourde · Arrêt cardiaque récupéré · Intoxications graves · Acidocétose, désordres métaboliques sévères · Éclampsie et complications obstétricales",
    vital: "Défaillance multiviscérale · Hypoxémie réfractaire · Choc réfractaire · HTIC · Hyperkaliémie menaçante · Pneumothorax sous ventilation · Extubation accidentelle, sonde bouchée",
    syndromes:
      "Défaillance circulatoire (PAM < 65 mmHg, lactates > 2 mmol/L) · Défaillance respiratoire (PaO₂/FiO₂ < 300, SDRA) · Défaillance neurologique (Glasgow) · Défaillance rénale (oligurie, créatinine) · Défaillances hépatique et hématologique (CIVD)",
    bilan1:
      "Scores de gravité (SOFA, Glasgow, IGS II) · Gaz du sang artériel, lactates · NFS, plaquettes, TP/TCA, fibrinogène · Ionogramme, créatinine, urée, bilan hépatique, glycémie, phosphore, magnésium · Prélèvements microbiologiques (hémocultures, aspiration trachéale, ECBU) · Radiographie thoracique (position de la sonde et des cathéters)",
    bilan2: "Échocardiographie (hémodynamique) · TDM selon le point d'appel · Procalcitonine (durée des antibiotiques) · EEG, Doppler transcrânien · Monitorage invasif (pression artérielle sanglante)",
    cat:
      "Suppléer les défaillances : ventilation protectrice (6 mL/kg de poids idéal, PEP, décubitus ventral si SDRA sévère), remplissage puis noradrénaline (PAM ≥ 65 mmHg), épuration extrarénale · Antibiothérapie précoce et adaptée, contrôle de la source · Sédation-analgésie titrée ; prévention des escarres, de la TVP, de l'ulcère de stress et des pneumopathies acquises · Nutrition précoce · Information de la famille, réflexion éthique",
    tests: ["glasgow", "photomoteur", "qsofa", "trc", "balancement", "tirage", "rhj"],
  },
  anesthesie: {
    frequent:
      "Patient ASA 1–2 avant une chirurgie programmée · Cardiopathies (ischémique, valvulaire, insuffisance cardiaque) · HTA, diabète · Pathologie respiratoire (asthme, BPCO, apnées du sommeil) · Patient sous anticoagulants ou antiagrégants · Obésité · Allergies (latex, curares, antibiotiques) · Grossesse (péridurale, césarienne)",
    vital: "Intubation difficile non prévue · Choc anaphylactique peropératoire · Hyperthermie maligne (antécédents familiaux) · Inhalation (estomac plein) · Saignement chez le patient anticoagulé · Syndrome coronarien périopératoire",
    syndromes:
      "Critères d'intubation difficile (Mallampati III–IV, ouverture de bouche < 3 cm, distance thyro-mentonnière < 6 cm, mobilité cervicale réduite) · Critères de ventilation difficile au masque (barbe, obésité, apnées du sommeil, édentation, âge > 55 ans) · Terrain cardiovasculaire à risque (score de Lee, capacité < 4 METs) · Estomac plein",
    bilan1:
      "Classe ASA et score de Lee · Examen des voies aériennes (Mallampati, ouverture de bouche, distance thyro-mentonnière, mobilité du cou, dents) · Examens orientés par le terrain et l'intervention, jamais systématiques : NFS, plaquettes, TP/TCA, groupage-Rh-RAI, ionogramme, créatinine, glycémie · ECG selon la cardiopathie et l'âge · Radiographie thoracique si pathologie cardio-respiratoire",
    bilan2: "Échocardiographie, test d'effort ou avis cardiologique si capacité < 4 METs avant une chirurgie à risque · EFR, gaz du sang (insuffisant respiratoire) · Polysomnographie (apnées du sommeil) · Bilan allergologique (antécédent d'anaphylaxie)",
    cat:
      "Information, consentement, choix de la technique (générale ou locorégionale) · Jeûne préopératoire (6 h pour les solides, 2 h pour les liquides clairs) · Traitements : poursuivre bêtabloquants et statines ; adapter anticoagulants, antiagrégants, antidiabétiques, IEC · Prémédication, antibioprophylaxie, prévention des nausées et de la MTEV · Plan d'intubation difficile si critères (vidéolaryngoscope, fibroscope)",
    tests: ["allen", "orthostatisme", "glasgow"],
  },
};
