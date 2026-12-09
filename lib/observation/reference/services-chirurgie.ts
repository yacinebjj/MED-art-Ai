import type { ServiceReference } from "./types";

/** Chirurgie : diagnostics (du plus fréquent aux urgences vitales), syndromes, bilans, conduite à tenir. */
export const CHIRURGIE_SERVICES: Readonly<Record<string, ServiceReference>> = {
  "chirurgie-generale": {
    frequent:
      "Appendicite aiguë · Lithiase biliaire, cholécystite · Hernies de la paroi (inguinale, ombilicale), éventrations · Occlusions intestinales (brides, hernie étranglée, cancer du côlon) · Péritonites (ulcère perforé, appendiculaire) · Kyste hydatique du foie · Pathologie proctologique (hémorroïdes, fissure, fistule) · Cancers digestifs · Pancréatite aiguë · Traumatismes abdominaux",
    vital: "Péritonite généralisée · Occlusion avec strangulation (hernie étranglée, volvulus) · Hémopéritoine (traumatisme, rupture de rate) · Ischémie mésentérique · Angiocholite · Pancréatite aiguë grave · Rupture d'anévrisme de l'aorte abdominale",
    syndromes:
      "Syndrome péritonéal (contracture, défense, Douglas douloureux) · Syndrome occlusif (douleurs, vomissements, arrêt des matières et des gaz, météorisme) · Hémorragie interne (pâleur, tachycardie, hypotension, matité des flancs) · Syndrome infectieux · Angiocholite (douleur, fièvre, ictère : triade de Charcot)",
    bilan1:
      "NFS, CRP, groupage-Rh, RAI, TP/TCA · Ionogramme, créatinine, glycémie, lipasémie, bilan hépatique · β-hCG chez toute femme en âge de procréer · Radiographie de l'abdomen sans préparation (pneumopéritoine, niveaux hydro-aériques) · Échographie abdominale · Bilan préopératoire, classe ASA",
    bilan2:
      "TDM abdomino-pelvienne injectée (examen de référence en urgence) · Cholangio-IRM · Endoscopies (FOGD, coloscopie) · Bilan d'extension d'un cancer, marqueurs tumoraux",
    cat:
      "À jeun, voie veineuse, réhydratation, antalgiques (ils ne masquent pas le diagnostic) · Sonde nasogastrique si occlusion ou vomissements · Antibiothérapie si péritonite ou angiocholite · Chirurgie en urgence : péritonite, strangulation, hémopéritoine instable · Prévention thromboembolique, consultation d'anesthésie",
    tests: ["murphy", "mcburney", "blumberg", "rovsing", "psoas", "obturateur", "toucher-rectal", "flot", "matite-declive", "globe-vesical"],
    groups: ["abdo"],
  },
  orthopedie: {
    frequent:
      "Fractures (extrémité inférieure du radius, col du fémur, cheville, diaphyses) · Entorses (cheville, genou) · Luxations (épaule, coude, hanche) · Lésions ligamentaires et méniscales du genou · Traumatismes du rachis · Infections ostéo-articulaires · Coxarthrose, gonarthrose · Traumatismes de la main (plaies tendineuses)",
    vital: "Fracture ouverte · Syndrome des loges · Lésion artérielle (ischémie distale) · Fracture instable du bassin (choc hémorragique) · Traumatisme du rachis avec atteinte médullaire · Embolie graisseuse · Luxation de hanche (risque de nécrose)",
    syndromes:
      "Syndrome fracturaire (douleur, impotence, déformation, mobilité anormale) · Syndrome des loges (douleur à l'étirement, loge tendue, troubles sensitifs) · Ischémie distale (pâleur, froideur, pouls absents) · Déficit neurologique distal · Laxité articulaire, syndrome méniscal",
    bilan1:
      "Radiographies de face et de profil, avec les articulations sus- et sous-jacentes · Examen vasculo-nerveux distal noté avant et après réduction · NFS, groupage-Rh, TP/TCA, ionogramme, créatinine · ECG selon l'âge et le terrain",
    bilan2:
      "TDM (fractures articulaires, bassin, rachis) · IRM (ligaments, ménisques, moelle) · Écho-Doppler ou angio-TDM si lésion vasculaire suspectée · Mesure des pressions de loge · Scintigraphie, ponction si infection",
    cat:
      "Immobilisation provisoire, antalgie, surélévation, glace · Fracture ouverte : antibioprophylaxie, prévention antitétanique, parage chirurgical en urgence · Réduction et contention, ou ostéosynthèse · Syndrome des loges : aponévrotomie en urgence · Prévention thromboembolique, surveillance sous plâtre (couleur, chaleur, sensibilité, mobilité des doigts ou des orteils) · Rééducation",
    tests: ["lachman", "tiroir-anterieur", "choc-rotulien", "varus-valgus", "mcmurray", "neer", "jobe", "apprehension", "phalen", "lasegue", "allen", "mrc"],
    groups: ["genou", "epaule", "main", "rachis"],
  },
  urologie: {
    frequent:
      "Hypertrophie bénigne de la prostate · Lithiase urinaire, colique néphrétique · Infections urinaires (cystite, pyélonéphrite, prostatite) · Cancer de la vessie (hématurie) · Cancer de la prostate · Tumeurs du rein · Torsion du cordon spermatique · Hydrocèle, varicocèle · Traumatismes de l'appareil urinaire",
    vital: "Torsion du cordon (à opérer avant 6 h) · Colique néphrétique compliquée (fièvre = pyélonéphrite obstructive ; anurie ; rein unique) · Rétention aiguë d'urines · Hématurie avec caillots · Gangrène de Fournier · Priapisme · Traumatisme rénal avec choc",
    syndromes:
      "Syndrome obstructif bas (dysurie, jet faible, rétention) · Syndrome irritatif (pollakiurie, urgenturies, brûlures) · Hématurie (initiale, terminale, totale) · Colique néphrétique (douleur lombaire brutale irradiant vers les organes génitaux) · Infection urinaire · Bourse aiguë douloureuse",
    bilan1:
      "Bandelette urinaire, ECBU · Créatinine, ionogramme · NFS, CRP · PSA (après information) · Échographie rénale, vésicale et prostatique avec résidu post-mictionnel · Écho-Doppler des bourses — sans jamais retarder la chirurgie si torsion suspectée",
    bilan2:
      "Uro-TDM (lithiase, hématurie, tumeur) · Cystoscopie (hématurie) · Débitmétrie, score IPSS · IRM prostatique puis biopsies si PSA anormal · Cytologie urinaire · Scintigraphie rénale",
    cat:
      "Colique néphrétique : AINS (sauf contre-indication), antalgiques ; drainage en urgence (sonde JJ, néphrostomie) si fièvre, anurie ou rein unique · Rétention : sondage urétral ou cathéter sus-pubien · Torsion : exploration chirurgicale immédiate · Pyélonéphrite : antibiothérapie adaptée · Hématurie avec caillots : sonde à double courant, lavage",
    tests: ["giordano", "points-ureteraux", "contact-lombaire", "ballottement-renal", "globe-vesical", "toucher-rectal", "toucher-pelvien"],
    groups: ["uro"],
  },
  neurochirurgie: {
    frequent:
      "Traumatismes crâniens (hématomes extra- et sous-duraux, contusions) · Tumeurs cérébrales (gliomes, méningiomes, métastases) · Hernies discales lombaires et cervicales, canal lombaire étroit · Traumatismes du rachis · Hydrocéphalie · Hémorragie méningée par rupture d'anévrisme · Malformations (spina bifida)",
    vital: "Hématome extradural (intervalle libre) · Engagement cérébral (mydriase, coma) · Compression médullaire aiguë · Syndrome de la queue de cheval · Rupture d'anévrisme · Hydrocéphalie aiguë, dysfonction de valve",
    syndromes:
      "HTIC (céphalées, vomissements, troubles visuels, œdème papillaire) · Engagement (troubles de conscience, mydriase homolatérale, hémiplégie) · Syndrome lésionnel et sous-lésionnel médullaire · Syndrome radiculaire · Queue de cheval (anesthésie en selle, troubles sphinctériens)",
    bilan1:
      "Glasgow, pupilles et déficit, notés et répétés · TDM cérébrale sans injection (fenêtre osseuse) · TDM du rachis si traumatisme · NFS, plaquettes, TP/TCA, groupage-Rh · Glycémie, ionogramme",
    bilan2: "IRM cérébrale ou médullaire injectée · Angio-TDM, artériographie cérébrale (anévrisme) · EEG · Bilan d'extension d'une tumeur secondaire",
    cat:
      "Voies aériennes protégées si Glasgow ≤ 8 ; maintien de la pression artérielle et de l'oxygénation (éviter les agressions cérébrales secondaires) ; tête à 30° · Immobilisation du rachis jusqu'à l'imagerie · Évacuation chirurgicale en urgence d'un hématome compressif · Osmothérapie (mannitol, sérum salé hypertonique) en cas d'engagement, en attendant le bloc · Corticoïdes pour l'œdème autour d'une tumeur (jamais pour un traumatisme)",
    tests: ["glasgow", "photomoteur", "mrc", "babinski", "hoffmann", "rot-rotulien", "lasegue", "leri", "sonnette", "toucher-rectal"],
    groups: ["neuro"],
  },
  "chirurgie-thoracique": {
    frequent:
      "Pneumothorax (spontané, traumatique) · Hémothorax · Traumatismes thoraciques (fractures de côtes, volet costal, contusion pulmonaire) · Pleurésies purulentes, empyèmes · Kyste hydatique du poumon · Cancer bronchopulmonaire opérable · Dilatation des bronches localisée · Tumeurs du médiastin",
    vital: "Pneumothorax compressif · Hémothorax massif · Volet costal avec détresse · Tamponnade traumatique · Rupture trachéo-bronchique, aortique ou diaphragmatique · Hémoptysie massive",
    syndromes:
      "Épanchement gazeux · Épanchement liquidien · Détresse respiratoire aiguë · Syndrome médiastinal (dysphagie, dysphonie, syndrome cave supérieur) · Hémorragie (hémothorax)",
    bilan1: "Radiographie thoracique (debout si possible) · Gaz du sang, NFS, groupage-Rh, TP/TCA · ECG · Échographie pleurale au lit (eFAST)",
    bilan2: "TDM thoracique injectée · Fibroscopie bronchique · EFR et VO₂max (bilan d'opérabilité) · Sérologie hydatique · Échocardiographie",
    cat:
      "Pneumothorax compressif : exsufflation à l'aiguille puis drain thoracique · Hémothorax : drainage ; thoracotomie si plus de 1 500 mL d'emblée ou plus de 200 mL/h · Analgésie efficace (péridurale thoracique, blocs), kinésithérapie respiratoire · Surveillance du drain (bullage, débit, oscillation)",
    tests: ["vibrations-vocales", "percussion-thorax", "auscultation-pulmonaire", "tirage", "balancement", "pemberton", "rhj"],
  },
  "chirurgie-cardiovasculaire": {
    frequent:
      "Artériopathie oblitérante des membres inférieurs · Ischémie aiguë de membre · Anévrisme de l'aorte abdominale · Sténoses carotidiennes · Insuffisance veineuse, varices · Thrombose veineuse profonde · Valvulopathies et coronaropathies chirurgicales · Pied diabétique ischémique · Abords de dialyse (fistules artério-veineuses)",
    vital: "Ischémie aiguë de membre (douleur, pâleur, pouls absents, paresthésies, paralysie, froideur) · Rupture d'anévrisme de l'aorte abdominale · Dissection aortique · Ischémie critique avec gangrène humide · Embolie pulmonaire",
    syndromes:
      "Ischémie chronique (claudication, douleur de décubitus, troubles trophiques : stades de Leriche et Fontaine) · Ischémie aiguë · Insuffisance veineuse chronique (varices, œdème, dermite ocre, ulcère) · Masse abdominale battante (anévrisme)",
    bilan1:
      "IPS · Écho-Doppler artériel et veineux · NFS, plaquettes, TP/TCA, créatinine, glycémie, HbA1c, bilan lipidique · ECG · D-dimères si TVP suspectée (score de Wells)",
    bilan2: "Angio-TDM ou angio-IRM · Artériographie (à visée thérapeutique) · Échocardiographie, Holter (source embolique) · TcPO₂ (ischémie critique) · Bilan coronarien préopératoire",
    cat:
      "Ischémie aiguë : héparine IV immédiate, revascularisation en urgence (embolectomie, thrombolyse, pontage) · Artériopathie : contrôle des facteurs de risque, antiagrégant, statine, marche · Anévrisme rompu : bloc opératoire immédiat · TVP : anticoagulation, contention · Varices : contention, traitement endoveineux ou chirurgical",
    tests: ["ips", "buerger", "allen", "homans", "trendelenburg", "godet", "orthostatisme"],
  },
  "chirurgie-pediatrique": {
    frequent:
      "Appendicite de l'enfant · Invagination intestinale aiguë · Hernies inguinales et ombilicales · Ectopie testiculaire, hydrocèle · Torsion testiculaire · Sténose hypertrophique du pylore · Malformations (anorectales, maladie de Hirschsprung) · Fractures de l'enfant · Ingestion de corps étranger",
    vital: "Invagination intestinale aiguë · Volvulus sur malrotation (vomissements bilieux du nouveau-né) · Torsion testiculaire · Hernie étranglée · Péritonite appendiculaire · Déshydratation sévère (sténose du pylore) · Maltraitance (fractures inexpliquées)",
    syndromes: "Syndrome occlusif du nouveau-né et de l'enfant · Douleur abdominale aiguë · Syndrome péritonéal · Bourse aiguë · Déshydratation (vomissements)",
    bilan1:
      "NFS, CRP, ionogramme (alcalose hypochlorémique de la sténose du pylore), groupage-Rh · Échographie abdominale (invagination, pylore, appendicite) · Écho-Doppler testiculaire sans retarder la chirurgie · Radiographie de l'abdomen (occlusion)",
    bilan2: "TDM (traumatisme) · Lavement à l'air ou hydrostatique (réduction d'une invagination) · Transit œsogastroduodénal (malrotation) · Biopsie rectale (Hirschsprung)",
    cat:
      "À jeun, réhydratation IV, sonde nasogastrique si vomissements bilieux · Invagination : réduction sous contrôle radiologique, chirurgie si échec ou péritonite · Torsion : chirurgie en urgence · Antalgie adaptée au poids · Information et consentement des parents",
    tests: ["mcburney", "blumberg", "psoas", "obturateur", "deshydratation", "trc"],
  },
  "maxillo-faciale": {
    frequent:
      "Traumatismes de la face (fractures de la mandibule, du zygoma, des os propres du nez ; Le Fort) · Cellulites cervico-faciales d'origine dentaire · Kystes et tumeurs des maxillaires · Pathologie des glandes salivaires (lithiase, tumeurs de la parotide) · Cancers de la cavité buccale · Fentes labio-palatines · Dysfonctionnement de l'articulation temporo-mandibulaire",
    vital: "Obstruction des voies aériennes (fracture bifocale de la mandibule, cellulite du plancher buccal) · Hémorragie faciale massive · Cellulite cervico-faciale diffuse, médiastinite · Traumatisme crânien ou cervical associé · Fracture de l'orbite avec incarcération musculaire",
    syndromes:
      "Syndrome fracturaire facial (déformation, trouble de l'articulé dentaire, hypoesthésie V2 ou V3) · Infection cervico-faciale (trismus, tuméfaction, fièvre) · Syndrome tumoral (masse, ulcération, adénopathies) · Dysfonction de l'articulation temporo-mandibulaire",
    bilan1: "Radiographie panoramique dentaire · TDM du massif facial (fractures, cellulites) · NFS, CRP, glycémie · Bilan préopératoire",
    bilan2: "IRM (tumeurs, articulation temporo-mandibulaire) · Biopsie de toute lésion buccale qui persiste plus de 3 semaines · Échographie des glandes salivaires · Bilan d'extension d'un cancer (TDM cervico-thoracique, panendoscopie)",
    cat:
      "Libérer les voies aériennes (position, aspiration, intubation ou trachéotomie) · Hémostase · Cellulite : antibiothérapie IV, drainage chirurgical, traitement de la dent causale · Fracture : réduction et contention (blocage maxillo-mandibulaire, ostéosynthèse) · Antalgie, prévention antitétanique, hygiène buccale",
    tests: ["nc-v", "nc-vii", "nc-xii", "photomoteur", "glasgow"],
  },
  brules: {
    frequent:
      "Brûlures thermiques (liquides chauds chez l'enfant, flammes, gaz) · Brûlures électriques · Brûlures chimiques · Séquelles de brûlures (brides, rétractions) · Plaies complexes, pertes de substance · Escarres",
    vital: "Brûlure étendue (> 20 % de la surface corporelle chez l'adulte, > 10 % chez l'enfant) avec choc hypovolémique · Inhalation de fumées (CO, cyanures, œdème laryngé) · Brûlure circulaire (syndrome des loges, gêne respiratoire) · Électrisation (troubles du rythme, rhabdomyolyse) · Sepsis du brûlé",
    syndromes:
      "Choc hypovolémique du brûlé · Syndrome d'inhalation (suies, voix rauque, toux, dyspnée) · Syndrome infectieux · Syndrome des loges (brûlure circulaire) · Insuffisance rénale (rhabdomyolyse)",
    bilan1:
      "Surface brûlée (règle des 9 de Wallace ; paume du patient = 1 %) et profondeur (1er degré, 2e superficiel ou profond, 3e degré) · NFS, ionogramme, créatinine, protides, glycémie · Gaz du sang, carboxyhémoglobine, lactates · CPK, myoglobine et ECG si électrisation · Groupage-Rh",
    bilan2: "Fibroscopie bronchique (inhalation) · Prélèvements bactériologiques des brûlures · Radiographie thoracique",
    cat:
      "Arrêter la brûlure : refroidir 15 min à l'eau tiède (si < 20 % de la surface), retirer vêtements et bijoux · Remplissage selon Parkland (4 mL/kg/% de surface brûlée de Ringer lactate sur 24 h, la moitié dans les 8 premières heures) · Intubation précoce si inhalation sévère · Oxygène à haut débit (CO) · Incisions de décharge pour les brûlures circulaires · Antalgie, prévention antitétanique, pansements, nutrition hypercalorique, prévention de l'infection",
    tests: ["triage", "trc", "glasgow", "tirage", "qsofa"],
  },
};
