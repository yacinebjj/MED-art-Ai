import type { ServiceReference } from "./types";

/** Médecine : diagnostics (du plus fréquent aux urgences vitales), syndromes, bilans, conduite à tenir. */
export const MEDECINE_SERVICES: Readonly<Record<string, ServiceReference>> = {
  cardiologie: {
    frequent:
      "Cardiopathie ischémique (angor stable, SCA sans sus-décalage) · Insuffisance cardiaque (FEVG altérée ou préservée) · Fibrillation et flutter atriaux · HTA et cardiopathie hypertensive · Valvulopathies (rétrécissement mitral rhumatismal, rétrécissement aortique, insuffisance mitrale) · Péricardite aiguë · Cardiomyopathies (dilatée, hypertrophique) · Endocardite infectieuse",
    vital: "SCA avec sus-décalage du ST · Dissection aortique · Embolie pulmonaire à haut risque · Tamponnade · OAP et choc cardiogénique · Tachycardie ventriculaire, BAV complet · Urgence hypertensive",
    syndromes:
      "Douleur thoracique (coronarienne, péricardique, aortique, pariétale) · Insuffisance cardiaque gauche (dyspnée, orthopnée, crépitants, galop) · Insuffisance cardiaque droite (turgescence jugulaire, reflux hépato-jugulaire, hépatomégalie, œdèmes) · Syndrome valvulaire (souffle) · Syndrome péricardique (douleur positionnelle, frottement) · Fièvre + souffle (endocardite)",
    bilan1:
      "ECG 12 dérivations (dans les 10 min si douleur) · Troponine ultrasensible (H0 puis H1 ou H3) · NT-proBNP ou BNP · NFS, ionogramme, créatinine, glycémie, bilan lipidique, TSH · Radiographie thoracique · Échocardiographie transthoracique",
    bilan2:
      "Coronarographie (SCA, ischémie documentée) · Épreuve d'effort, échographie de stress ou scintigraphie · Holter ECG, MAPA · Angio-TDM thoracique (dissection, embolie) · Hémocultures × 3 et échographie transœsophagienne (endocardite) · IRM cardiaque",
    cat:
      "Scope, oxygène si SpO₂ < 90 %, voie veineuse · SCA ST+ : angioplastie primaire (≤ 120 min) ou thrombolyse, double antiagrégation, anticoagulation · OAP : position assise, diurétique de l'anse IV, dérivés nitrés si la TA le permet · FA : contrôle de la fréquence ou du rythme, anticoagulation selon le CHA₂DS₂-VASc · Contrôle des facteurs de risque, éducation, réadaptation",
    tests: ["godet", "rhj", "harzer", "valsalva", "squatting", "orthostatisme", "ips", "homans", "auscultation-pulmonaire"],
  },
  pneumologie: {
    frequent:
      "Tuberculose pulmonaire et pleurale · Pneumopathies infectieuses · Asthme · BPCO et exacerbations · Pleurésies (tuberculeuse, néoplasique, parapneumonique) · Cancer bronchopulmonaire · Dilatation des bronches · Pneumothorax spontané · Pneumopathies interstitielles · Kyste hydatique du poumon",
    vital: "Asthme aigu grave · Pneumothorax compressif · Embolie pulmonaire · Hémoptysie massive · Exacerbation de BPCO avec acidose respiratoire · Pneumopathie grave, SDRA",
    syndromes:
      "Condensation (vibrations augmentées, matité, souffle tubaire, crépitants) · Épanchement liquidien (vibrations abolies, matité, murmure aboli) · Épanchement gazeux (tympanisme, vibrations et murmure abolis) · Syndrome bronchique (toux, expectoration, ronchi) · Syndrome obstructif (sibilants, expiration prolongée) · Syndrome infectieux et altération de l'état général (tuberculose, cancer)",
    bilan1:
      "Radiographie thoracique de face (± profil) · Gaz du sang, SpO₂ · NFS, CRP, ionogramme · Recherche de BK : 3 crachats (examen direct, GeneXpert, culture) · IDR ou Quantiféron · Ponction pleurale si épanchement (aspect, protides, LDH, cytologie, BK, ADA)",
    bilan2:
      "TDM thoracique (angio-TDM si embolie suspectée) · Spirométrie avec test de réversibilité (asthme, BPCO) · Fibroscopie bronchique (aspiration, biopsies, lavage) · Biopsie pleurale · Échocardiographie (cœur pulmonaire) · Sérologie VIH devant une tuberculose",
    cat:
      "Oxygène titré (cible 88–92 % si BPCO, ≥ 94 % sinon) · Asthme aigu grave : β2-mimétiques nébulisés, corticoïdes, oxygène · Tuberculose : déclaration, isolement respiratoire, traitement du programme national (2RHZE/4RH), enquête autour du cas · Pneumothorax : exsufflation ou drainage selon la tolérance · Pleurésie abondante : ponction évacuatrice · Sevrage tabagique, vaccins (grippe, pneumocoque)",
    tests: ["vibrations-vocales", "percussion-thorax", "auscultation-pulmonaire", "tirage", "balancement", "hoover", "pemberton"],
  },
  gastro: {
    frequent:
      "Ulcère gastroduodénal et gastrite (H. pylori, AINS) · Reflux gastro-œsophagien · Hépatites virales B et C · Cirrhose et ses complications · Lithiase biliaire · Pancréatite aiguë ou chronique · Maladies inflammatoires de l'intestin (Crohn, RCH) · Cancers digestifs (œsophage, estomac, côlon-rectum, foie, pancréas) · Troubles fonctionnels intestinaux · Kyste hydatique du foie",
    vital: "Hémorragie digestive haute (rupture de varices œsophagiennes, ulcère) · Encéphalopathie hépatique, insuffisance hépatique aiguë · Infection du liquide d'ascite · Pancréatite aiguë grave · Colite aiguë grave · Angiocholite",
    syndromes:
      "Hypertension portale (circulation collatérale, splénomégalie, ascite, varices) · Insuffisance hépatocellulaire (ictère, angiomes stellaires, érythrose palmaire, TP bas) · Cholestase (ictère, prurit, urines foncées, selles décolorées) · Syndrome ulcéreux (épigastralgie rythmée par les repas) · Hémorragie digestive · Syndrome diarrhéique ou dysentérique · Syndrome occlusif",
    bilan1:
      "NFS, TP, groupage-Rh si saignement · Bilan hépatique (ASAT, ALAT, GGT, PAL, bilirubine), albumine · Lipasémie · Ionogramme, créatinine, CRP · Sérologies VHB (AgHBs, anti-HBc) et VHC · Échographie abdominale · FOGD (en urgence si hémorragie haute, après stabilisation)",
    bilan2:
      "Coloscopie totale avec biopsies · TDM abdominale (pancréatite à 72 h, tumeur) · Ponction d'ascite (polynucléaires, protides, cytologie) · Charge virale, élastométrie ou biopsie hépatique · Bili-IRM, écho-endoscopie · Marqueurs tumoraux (ACE, CA 19-9, AFP) pour le bilan d'extension · Recherche de H. pylori",
    cat:
      "Hémorragie haute : 2 voies veineuses, remplissage, transfusion (cible Hb 7–8 g/dL), IPP IV, vasoactif (terlipressine) et antibioprophylaxie si cirrhose, FOGD dans les 12 h · Pancréatite : antalgiques, réhydratation, évaluation de la gravité · Encéphalopathie : lactulose, traiter la cause déclenchante · Ascite : ponction, régime peu salé, diurétiques · Éradication de H. pylori, arrêt des AINS et de l'alcool",
    tests: ["murphy", "flot", "matite-declive", "glacon", "toucher-rectal", "mcburney", "blumberg"],
  },
  neurologie: {
    frequent:
      "AVC ischémique ou hémorragique, AIT · Épilepsie · Céphalées (migraine, céphalée de tension) · Neuropathies périphériques (diabète) · Maladie de Parkinson · Sclérose en plaques · Myasthénie · Démences (Alzheimer) · Compressions médullaires · Méningo-encéphalites",
    vital: "AVC dans la fenêtre de thrombolyse ou de thrombectomie · Hémorragie méningée · État de mal épileptique · Méningite bactérienne · Compression médullaire aiguë · Guillain-Barré avec atteinte respiratoire · Crise myasthénique · HTIC avec engagement",
    syndromes:
      "Syndrome pyramidal (déficit, ROT vifs, Babinski, Hoffmann) · Syndrome cérébelleux (dysmétrie, adiadococinésie, ataxie) · Syndrome extrapyramidal (tremblement de repos, rigidité, akinésie) · Syndrome méningé (céphalée, raideur, Kernig, Brudzinski) · HTIC (céphalées, vomissements, œdème papillaire) · Syndrome neurogène périphérique (déficit distal, aréflexie, troubles sensitifs en chaussettes) · Syndrome médullaire (niveau sensitif, troubles sphinctériens) · Syndrome vestibulaire",
    bilan1:
      "Glycémie capillaire immédiate · TDM cérébrale sans injection en urgence (ou IRM de diffusion) · ECG, NFS, plaquettes, TP/TCA, ionogramme, créatinine, CRP · Ponction lombaire (après imagerie s'il y a des signes de localisation) si méningite, ou hémorragie méningée avec scanner normal · EEG (épilepsie, encéphalite)",
    bilan2:
      "IRM cérébrale et médullaire · Angio-TDM ou angio-IRM des troncs supra-aortiques, écho-Doppler · Échocardiographie, Holter ECG (cause cardio-embolique) · ENMG (neuropathie, myasthénie, Guillain-Barré) · Anticorps anti-récepteurs de l'acétylcholine, bilan auto-immun · Bilan d'une démence (MMSE, B12, TSH, sérologies syphilis et VIH)",
    cat:
      "AVC : unité neurovasculaire, glycémie, respect de la TA (sauf > 220/120, ou < 185/110 avant thrombolyse), thrombolyse IV dans les 4 h 30 sans contre-indication, thrombectomie si occlusion proximale · Crise de plus de 5 min : benzodiazépine puis antiépileptique IV · Méningite suspecte : antibiothérapie (C3G) ± dexaméthasone, sans attendre la PL si purpura ou retard · Prévention des complications du décubitus, kinésithérapie",
    tests: ["glasgow", "nihss", "photomoteur", "mrc", "barre", "mingazzini", "babinski", "hoffmann", "romberg", "kernig", "brudzinski", "lasegue"],
    groups: ["neuro"],
  },
  nephrologie: {
    frequent:
      "Insuffisance rénale chronique (diabète, HTA, glomérulopathies, uropathies) · Insuffisance rénale aiguë (fonctionnelle, obstructive, organique) · Syndrome néphrotique · Glomérulonéphrites · Néphropathie diabétique et hypertensive · Polykystose rénale · Infections urinaires hautes · Troubles hydro-électrolytiques",
    vital: "Hyperkaliémie menaçante (> 6,5 mmol/L ou signes ECG) · OAP de surcharge · Acidose métabolique sévère · Péricardite ou encéphalopathie urémique · Glomérulonéphrite rapidement progressive · Obstacle sur rein unique",
    syndromes:
      "Insuffisance rénale (urée et créatinine élevées, oligurie) · Syndrome néphrotique (protéinurie > 3 g/24 h, albuminémie < 30 g/L, œdèmes) · Syndrome néphritique (hématurie, HTA, œdèmes, oligurie) · Syndrome urémique (nausées, prurit, troubles de conscience) · Syndrome œdémateux · Surcharge hydrosodée",
    bilan1:
      "Créatinine avec DFG (CKD-EPI), urée · Ionogramme (kaliémie), bicarbonates, calcémie, phosphorémie · NFS (anémie) · Bandelette urinaire, rapport protéines/créatinine urinaire, ECBU, sédiment (hématies, cylindres) · Ionogramme urinaire (IRA) · Échographie rénale et vésicale · ECG (hyperkaliémie)",
    bilan2:
      "Protéinurie des 24 h, électrophorèse des protides · Bilan immunologique (anticorps antinucléaires, ANCA, anti-MBG, complément, cryoglobulinémie) · Sérologies VHB, VHC, VIH · PTH, vitamine D · Ponction-biopsie rénale · Écho-Doppler des artères rénales · Bilan pré-dialyse (sérologies, cartographie veineuse)",
    cat:
      "Hyperkaliémie : ECG, gluconate de calcium si signes ECG, insuline-glucose, β2-mimétiques, résines, épuration si sévère · IRA : traiter la cause (remplissage si fonctionnelle, levée d'obstacle), arrêter les néphrotoxiques, adapter les doses · IRC : néphroprotection (IEC ou ARA2, TA < 130/80, régime), traiter l'anémie et les troubles phosphocalciques, préparer l'épuration · Dialyse en urgence : hyperkaliémie réfractaire, OAP, acidose sévère, urémie compliquée",
    tests: ["godet", "orthostatisme", "contact-lombaire", "ballottement-renal", "giordano", "globe-vesical"],
  },
  endocrinologie: {
    frequent:
      "Diabète de type 2 et de type 1 · Complications du diabète (pied, rétinopathie, néphropathie, neuropathie) · Hyperthyroïdie (Basedow, goitre multinodulaire toxique) · Hypothyroïdie (Hashimoto) · Nodules et goitres thyroïdiens · Obésité, syndrome métabolique · Insuffisance surrénalienne · Adénomes hypophysaires · Hyperparathyroïdie",
    vital: "Acidocétose diabétique · Syndrome d'hyperosmolarité · Hypoglycémie sévère · Insuffisance surrénalienne aiguë · Crise aiguë thyrotoxique · Coma myxœdémateux · Hypocalcémie aiguë (tétanie)",
    syndromes:
      "Syndrome polyuro-polydipsique · Thyrotoxicose (tachycardie, amaigrissement, tremblement, thermophobie) · Hypothyroïdie (asthénie, frilosité, prise de poids, bradycardie) · Syndrome tumoral hypophysaire (céphalées, troubles visuels) · Syndrome cushingoïde · Insuffisance surrénalienne (asthénie, hypotension, mélanodermie) · Tétanie",
    bilan1:
      "Glycémie à jeun, HbA1c, glycémie capillaire, cétonémie ou cétonurie · Ionogramme, créatinine (DFG), bilan lipidique · Rapport albumine/créatinine urinaire · TSH (± T4 libre, T3 libre) · Calcémie, phosphorémie, albumine · ECG · Fond d'œil",
    bilan2:
      "Anticorps anti-récepteur de la TSH, anti-TPO · Échographie thyroïdienne ± cytoponction (EU-TIRADS) · Scintigraphie thyroïdienne · Cortisol à 8 h, test au Synacthène, ACTH · Cortisol libre urinaire, freinage minute · PTH, vitamine D · IRM hypophysaire · Écho-Doppler artériel, monofilament, ENMG (pied diabétique)",
    cat:
      "Acidocétose : réhydratation, insuline IV, potassium selon la kaliémie, cause déclenchante · Hypoglycémie : resucrage oral (15 g) ou glucosé 30 % IV, glucagon · Diabète : éducation, règles hygiéno-diététiques, metformine en première intention (type 2), insuline (type 1), objectifs d'HbA1c personnalisés, dépistage annuel des complications, examen des pieds · Hyperthyroïdie : bêtabloquant, antithyroïdien de synthèse · Hypothyroïdie : lévothyroxine progressive · Insuffisance surrénalienne aiguë : hydrocortisone IV et remplissage en urgence",
    tests: ["thyroide", "chvostek", "trousseau", "pemberton", "ips", "buerger", "rot-achilleen", "orthostatisme"],
  },
  hematologie: {
    frequent:
      "Anémies (ferriprive, inflammatoire, carence en B12 ou folates, hémolytique) · Hémoglobinopathies (thalassémie, drépanocytose) · Leucémies aiguës et chroniques · Lymphomes (Hodgkin, non hodgkiniens) · Myélome multiple · Syndromes myéloprolifératifs · Purpura thrombopénique immunologique · Hémophilie et troubles de l'hémostase · Aplasie médullaire",
    vital: "Neutropénie fébrile · Anémie aiguë mal tolérée · Hémorragie grave sur thrombopénie ou trouble de l'hémostase · CIVD · Hyperleucocytose avec leucostase · Syndrome de lyse tumorale · Hypercalcémie, compression médullaire (myélome)",
    syndromes:
      "Syndrome anémique (pâleur, asthénie, dyspnée, tachycardie, souffle) · Syndrome hémorragique (purpura, ecchymoses, gingivorragies, hémarthroses) · Syndrome infectieux (neutropénie) · Syndrome tumoral (adénopathies, splénomégalie, hépatomégalie) · Insuffisance médullaire · Syndrome hémolytique (ictère, splénomégalie, urines foncées)",
    bilan1:
      "NFS avec plaquettes, réticulocytes, frottis sanguin · Ferritine, fer sérique, coefficient de saturation · Vitamine B12, folates · TP, TCA, fibrinogène · LDH, bilirubine libre, haptoglobine, test de Coombs · CRP, ionogramme, créatinine, calcémie, uricémie · Électrophorèse des protéines sériques",
    bilan2:
      "Myélogramme ± biopsie ostéo-médullaire, immunophénotypage, caryotype · Biopsie-exérèse ganglionnaire · Électrophorèse de l'hémoglobine · Immunofixation, chaînes légères libres (myélome) · Dosage des facteurs de coagulation · TDM thoraco-abdomino-pelvienne, TEP-scanner (lymphome) · Endoscopies digestives devant une carence martiale",
    cat:
      "Neutropénie fébrile : hémocultures puis antibiothérapie à large spectre en urgence, isolement · Anémie mal tolérée : transfusion de culots globulaires compatibles · Thrombopénie hémorragique : transfusion de plaquettes selon la cause ; corticoïdes ou immunoglobulines si PTI · Leucémie aiguë : hospitalisation en hématologie, prévention de la lyse (hydratation, hypo-uricémiant) · Supplémentation martiale ou vitaminique et traitement de la cause",
    tests: ["orthostatisme", "trc", "qsofa"],
  },
  rhumatologie: {
    frequent:
      "Arthrose (genou, hanche, rachis, mains) · Polyarthrite rhumatoïde · Spondyloarthrites · Lombalgie, lombosciatique, cruralgie · Goutte, chondrocalcinose · Tendinopathies de la coiffe des rotateurs, canal carpien · Ostéoporose · Lupus et connectivites · Maladie de Paget, métastases osseuses",
    vital: "Arthrite septique · Spondylodiscite infectieuse (dont tuberculeuse : mal de Pott) · Syndrome de la queue de cheval · Sciatique paralysante ou hyperalgique · Compression médullaire (métastase, myélome) · Artérite à cellules géantes (risque de cécité)",
    syndromes:
      "Syndrome articulaire inflammatoire (douleur nocturne, dérouillage > 30 min) · Syndrome mécanique (douleur à l'effort, calmée par le repos) · Mono-, oligo- ou polyarthrite · Syndrome rachidien et radiculaire · Syndrome pelvi-rachidien (spondyloarthrite) · Syndrome canalaire (canal carpien)",
    bilan1:
      "NFS, VS, CRP · Uricémie, créatinine, bilan hépatique · Facteur rhumatoïde, anticorps anti-CCP · Radiographies des articulations douloureuses, du rachis et du bassin (sacro-iliaques) · Ponction articulaire si épanchement (cellularité, cristaux, culture — obligatoire devant une monoarthrite) · Bandelette urinaire",
    bilan2:
      "Anticorps antinucléaires, anti-ADN natif, complément · HLA-B27 · IRM du rachis et des sacro-iliaques · TDM du rachis · Échographie articulaire · Ostéodensitométrie · Électrophorèse des protéines (myélome), PSA · ENMG (canal carpien, radiculopathie)",
    cat:
      "Arthrite septique : ponction, hémocultures, antibiothérapie IV, lavage chirurgical · Queue de cheval : IRM et chirurgie en urgence · Lombosciatique commune : antalgiques, AINS de courte durée, maintien de l'activité, kinésithérapie · Poussée inflammatoire : AINS, corticoïdes courts, traitement de fond (méthotrexate dans la PR) · Goutte : colchicine pendant la crise, hypo-uricémiant à distance · Ostéoporose : calcium, vitamine D, bisphosphonates, prévention des chutes",
    tests: ["lasegue", "leri", "sonnette", "schober", "doigts-sol", "faber", "cisaillement-si", "gaenslen", "choc-rotulien", "neer", "jobe", "phalen", "tinel"],
    groups: ["genou", "epaule", "main", "rachis"],
  },
  "medecine-interne": {
    frequent:
      "Fièvre prolongée inexpliquée · Connectivites (lupus, Sjögren, sclérodermie) · Vascularites (Horton, Behçet, Takayasu) · Sarcoïdose · Maladie thromboembolique veineuse · Anémie et syndrome inflammatoire inexpliqués · Diabète et HTA compliqués · Infections au long cours (tuberculose extra-pulmonaire, brucellose, endocardite) · Cancer révélé par une altération de l'état général",
    vital: "Sepsis et choc · Embolie pulmonaire · Poussée viscérale de lupus (rénale, neurologique) · Vascularite avec atteinte rénale ou pulmonaire · Hypercalcémie sévère · Hyponatrémie sévère symptomatique · Maladie de Horton avec signes visuels",
    syndromes:
      "Syndrome inflammatoire biologique (VS, CRP, fibrinogène élevés) · Altération de l'état général (asthénie, anorexie, amaigrissement) · Fièvre prolongée (> 3 semaines) · Syndrome sec · Phénomène de Raynaud · Polyadénopathies, splénomégalie · Atteinte multisystémique (peau, articulations, reins, séreuses)",
    bilan1:
      "NFS, VS, CRP, électrophorèse des protéines · Ionogramme, créatinine, calcémie, bilan hépatique, LDH, CPK · Bandelette urinaire, protéinurie · Hémocultures si fièvre · Radiographie thoracique, échographie abdominale · IDR ou Quantiféron ; sérologies VIH, VHB, VHC, brucellose selon le contexte",
    bilan2:
      "Anticorps antinucléaires et leurs spécificités, ANCA, complément, cryoglobulinémie · Enzyme de conversion de l'angiotensine · TDM thoraco-abdomino-pelvienne, TEP-scanner · Biopsies orientées (artère temporale, glandes salivaires accessoires, peau, rein) · Échocardiographie (endocardite) · Anticorps antiphospholipides",
    cat:
      "Traiter d'abord ce qui menace (sepsis, défaillance d'organe) · Pas de corticoïdes ni d'antibiotiques à l'aveugle avant les prélèvements utiles, sauf gravité · Horton avec signes visuels : corticothérapie immédiate · Anticoagulation d'une maladie thromboembolique · Hiérarchiser les pistes : infection, cancer, maladie inflammatoire",
    tests: ["orthostatisme", "godet", "homans", "trc", "qsofa"],
  },
  infectiologie: {
    frequent:
      "Infections respiratoires (pneumonies, grippe) · Tuberculose · Brucellose · Fièvre typhoïde · Leishmaniose viscérale et cutanée · Hépatites virales · Infection à VIH · Méningites et méningo-encéphalites · Infections urinaires · Paludisme d'importation (Grand Sud, retour d'Afrique subsaharienne) · Rickettsioses (fièvre boutonneuse)",
    vital: "Sepsis et choc septique · Purpura fulminans · Méningite bactérienne · Paludisme grave à P. falciparum · Tétanos · Exposition au risque rabique · Endocardite compliquée",
    syndromes:
      "Syndrome infectieux (fièvre, frissons, sueurs) · Syndrome méningé · Syndrome septicémique · Syndrome pseudo-grippal · Fièvre éruptive · Syndrome dysentérique · Fièvre au retour d'un voyage",
    bilan1:
      "NFS, CRP, procalcitonine · Hémocultures (2 à 3 paires avant tout antibiotique) · ECBU, radiographie thoracique · Frottis et goutte épaisse ou TDR si séjour en zone d'endémie palustre · Ponction lombaire si syndrome méningé · Ionogramme, créatinine, bilan hépatique, lactates · Sérologies orientées (Wright pour la brucellose, VIH, hépatites)",
    bilan2:
      "Échographie ou TDM selon le point d'appel · Échocardiographie (endocardite) · PCR (méningites), charge virale VIH, cultures spécifiques (BK) · Myélogramme (leishmaniose viscérale) · Ponction d'un foyer profond",
    cat:
      "Sepsis : prélèvements puis antibiothérapie probabiliste dans l'heure, remplissage (30 mL/kg si hypotension ou lactates ≥ 4), contrôle de la source · Purpura fulminans : C3G immédiate, dès la suspicion · Isolement adapté (respiratoire, contact) · Déclaration obligatoire (tuberculose, méningite, brucellose, typhoïde, leishmaniose…) · Prophylaxie de l'entourage si besoin",
    tests: ["qsofa", "trc", "kernig", "brudzinski", "glasgow", "photomoteur"],
  },
  oncologie: {
    frequent:
      "Cancer du sein · Cancers colorectaux · Cancer bronchopulmonaire · Cancer de la prostate · Cancer de la vessie · Cancers de la thyroïde · Cancer de l'estomac · Cancer du col utérin · Lymphomes · Cancer du cavum (fréquent au Maghreb)",
    vital: "Neutropénie fébrile après chimiothérapie · Compression médullaire métastatique · Syndrome cave supérieur · Hypercalcémie maligne · Syndrome de lyse tumorale · Embolie pulmonaire · HTIC (métastases cérébrales)",
    syndromes:
      "Syndrome tumoral (masse, adénopathies) · Altération de l'état général · Syndrome paranéoplasique · Syndrome compressif (médiastinal, médullaire) · Toxicités des traitements (hématologique, digestive, cutanée, neurologique) · Douleur cancéreuse",
    bilan1:
      "NFS, ionogramme, créatinine, calcémie, bilan hépatique, LDH, albumine · Preuve histologique (biopsie) avant tout traitement · Bilan d'extension TNM : TDM thoraco-abdomino-pelvienne · Marqueurs utiles au suivi (ACE, CA 15-3, CA 19-9, PSA, AFP…) · État général (OMS), état nutritionnel",
    bilan2:
      "IRM (cerveau, foie, pelvis), scintigraphie osseuse, TEP-scanner · Biologie moléculaire de la tumeur (HER2, récepteurs hormonaux, RAS, EGFR, PD-L1…) · Échocardiographie avant anthracyclines ou trastuzumab · Bilan préthérapeutique (fonctions rénale, hépatique, cardiaque) · Consultation d'oncogénétique si indiquée",
    cat:
      "Réunion de concertation pluridisciplinaire : chirurgie, chimiothérapie, radiothérapie, thérapies ciblées · Urgences : antibiothérapie de la neutropénie fébrile ; corticoïdes et IRM, puis radiothérapie ou chirurgie, pour la compression médullaire ; hyperhydratation et bisphosphonates pour l'hypercalcémie · Traitement de la douleur (paliers OMS), soins de support, nutrition · Annonce et accompagnement",
    tests: ["pemberton", "qsofa", "trc", "mrc", "glasgow"],
  },
  "medecine-generale": {
    frequent:
      "Infections ORL et respiratoires (rhinopharyngite, angine, otite, sinusite, bronchite) · Suivi de l'HTA, du diabète et des dyslipidémies · Gastro-entérites, troubles digestifs fonctionnels · Infections urinaires · Lombalgies et douleurs ostéo-articulaires · Asthme · Anxiété, dépression, insomnie · Dermatoses courantes · Suivi de grossesse, contraception · Vaccination de l'enfant (PEV)",
    vital: "Douleur thoracique (SCA) · AVC (visage, bras, parole) · Méningite, purpura fébrile · Déshydratation du nourrisson · Crise d'asthme grave · Prééclampsie · Idées suicidaires",
    syndromes:
      "Syndrome fébrile · Syndrome grippal · Douleur abdominale · Syndrome dépressif · Syndrome métabolique (obésité abdominale, HTA, dyslipidémie, hyperglycémie)",
    bilan1:
      "Constantes, glycémie capillaire, bandelette urinaire, ECG au cabinet · NFS, glycémie à jeun, HbA1c, bilan lipidique, créatinine · ECBU si bandelette positive · Radiographie thoracique si signes respiratoires persistants · Test rapide du streptocoque devant une angine",
    bilan2:
      "Échographie selon l'orientation · Avis spécialisé devant un signe d'alarme · Dépistages organisés selon l'âge (sein, col, côlon)",
    cat:
      "Reconnaître l'urgence et adresser (SAMU, urgences) · Traitement symptomatique ; antibiotique seulement si l'infection bactérienne est probable · Maladies chroniques : objectifs (TA < 140/90, HbA1c ≈ 7 %), observance, éducation · Prévention : vaccinations, sevrage tabagique, conseils hygiéno-diététiques",
    tests: ["orthostatisme", "godet", "mcburney", "murphy", "giordano", "lasegue", "kernig", "deshydratation", "bu-preeclampsie", "triage"],
  },
};
