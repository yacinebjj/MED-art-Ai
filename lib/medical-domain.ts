/**
 * What is medicine and what is not — the gate every picture of the Copilots
 * goes through before a student sees it (product order 2026-12-23: a question
 * on the ECG's waves had brought surfers and a cross-section of the Earth —
 * « onde P » is also a seismic wave, and "wave" alone is the sea's).
 *
 *  - isMedicalPicture(): what a repository says of a picture (its title, its
 *    description, its categories) must speak of medicine, and never of another
 *    field — sport, sea, geology, weather, astronomy, art, food, machines…
 *    No sign of medicine is a refusal: fewer pictures, or none, rather than
 *    one that is off the subject;
 *  - isTeachingPicture(): medical, but only the people, the places or the
 *    statistics around the subject: refused too;
 *  - isMedicalArticle(): the same for an encyclopedia article, whose pictures
 *    are only read when the article itself is a medical one;
 *  - namesMedicine(): whether a subject says medicine by itself (« infarctus
 *    du myocarde ») or needs the conversation's subject beside it (« onde P »,
 *    « les dérivations », « segment ST »);
 *  - speaksOfMedicine(): whether a whole reply is about medicine — asked when
 *    its subject is an everyday word (« le cœur »).
 *
 * Words are read folded (no accents, no case, no punctuation), in French and
 * English — Commons' categories are in English — with a short list for Arabic
 * subjects. Client-safe: no network, no server import.
 */

/** Lowercase, accents off, "œ" spelled out, camelCase split, everything but letters and digits a single space. */
export function foldField(text: string): string {
  return ` ${text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;
}

/** A list of words as one pattern: `*` is any ending, `_` a space inside a phrase. */
function words(list: string): RegExp {
  const parts = list
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/_/g, " ").replace(/\*/g, "[a-z]*"));
  return new RegExp(`\\b(?:${parts.join("|")})\\b`, "g");
}

/** Words only medicine (or the biology it is built on) uses. One is enough. */
const STRONG = words(`
  malformation* congenital* congenitau* deformit* clubfoot clubfeet club_foot pied_bot pieds_bots talipes deformation_congenitale division_cellulaire cell_division reproduction_cellulaire biologie_cellulaire cell_biology cell_cycle cycle_cellulaire mitose mitoses mitosis mitotic meiose meiosis meiotic eucaryot* eukaryot*
  cardio* cardiac cardiaque* myocard* pericard* endocard* electrocardio* electrophysiolog* ecg ecgs ekg ekgs qrs tachycard* bradycard* arrhythm* arythm* dysrhythm* fibrillat* extrasystol*
  systol* diastol* atrioventricul* auriculoventricul* ventricular ventriculaire* atrial auriculaire* aort* coronar* coronair* arteri* artery artere* venous veineu* vasculair* vasculit* vasoconstri* vasodilat*
  angiogr* angiopl* angiotens* angioed* thromb* embolism* embolie* ischem* ischaem* infarct* hemorrag* hemorrh* haemorrh* hematolog* haematolog* hematom* haematom* hematopoi* haematopoi* hemoglobin* haemoglobin* hemoly* haemoly* hemophil* haemophil* hemosta* haemosta* hemodynam* haemodynam*
  erythrocyt* leukocyt* leucocyt* lymphocyt* lymphat* lymphom* neutrophil* eosinophil* platelet* plaquettes anemi* anaemi* leukemi* leukaemi* leucemi* coagulat*
  pulmon* bronch* pleura* pleuresi* pneumon* pneumoth* pneumopath* pneumolog* trachea* trachee* respirat* alveol* asthm* copd bpco emphysem*
  nephr* renal renale* renaux kidney_* kidneys glomerul* urinar* urinair* ureter* urethr* uretr* urolog* prostat* dialys* creatinin* proteinur* hematur* oligur* anur*
  hepat* biliary biliaire* bilirub* cholecyst* cholang* cholesta* gallbladder* pancrea* gastric gastrique* gastrit* gastroint* gastroent* gastroesoph* intestin* duoden* jejun* ileum ileal colonosc* colorect* colitis colite* rectum rectal* oesophag* esophag* appendicit* periton* splen*
  neuroa* neurob* neuroc* neurod* neuroe* neurog* neuroh* neuroi* neurol* neurom[aeiou]* neuron* neuropa* neurophys* neuros* neurot* neurov* cerebr* cerebel* mening* encephal* hypothalam* thalam* synaps* synapt* axon* myelin* epilep* convuls* parkinson* alzheimer* dementia demence*
  dermat* dermis derme melanom* psoria* eczema* urticair* urticaria
  ophthalm* ophtalm* retina* retine* retinopath* cornea* cornee* glaucom* conjunctiv* otolog* cochlea* cochlee* laryn* pharyn* tonsil* rhinit* sinusit* otit* tympan*
  musculoskelet* musculaire* muscular musculature osteoa* osteob* osteoc* osteog* osteol* osteom* osteon* osteop* osteos* arthrit* arthros* arthrop[al]* arthrit* vertebral* vertebra vertebrae vertebre* femoral* femur* tibia* humerus humeral* clavic* scapul* pelvis pelvic pelvien* cranial* cranien* mandib* maxill*
  endocrin* thyroid* thyreo* parathyr* adrenal* surrenal* hypophys* pituitar* insulin* diabet* hormon* cortisol* corticoid* glucocorti* glycemi* glycaemi*
  uterus uterin* ovarian ovarien* ovaire* placenta* embryolog* fetal fetus foetus foetal* pregnan* grossesse* obstetr* gynecolog* gynaecolog* testicul* testis menstru* menopaus*
  immunit* immunol* immunod* immunog* immune* antibod* anticorps antigen* allerg* anaphyla* inflamm* macrophag* cytokin*
  bacteri* antibiot* virolog* viral virale* viraux parasit* infect* tubercul* malaria* paludisme plasmodium hiv vih streptococ* staphylococ* pathogen* epidemiolog* sepsis septic septique* septicem* bacteremi*
  tumor* tumour* tumeur* cancer* carcinom* sarcoma* sarcome* metasta* neoplas* oncolog* adenom* myelom* gliom* melanocyt*
  syndrom* disease* maladie* disorder* patholog* lesion* ulcer* oedem* edema* abscess* abces necros* necrot* fibros* cirrhos* scleros* stenos* hypertroph* hyperplas* dysplas* atroph* hypertens* hypotens* insuffisance*
  surger* surgic* surgeon* chirurg* patient* clinic* cliniqu* medical* medicine medecin* medicament* medication* therap* pharmac* vaccin* anesthes* anaesth* toxicolog* symptom* semiolog* prognos* auscult*
  xray* x_ray* x_rays radiograph* radiolog* radiother* tomograph* tomodens* mri irm ultrasonogra* ultrasound* echocardio* echograph* sonograph* endoscop* scintigra* electroencephal* electromyogra* eeg emg spirometr*
  histolog* histopath* cytolog* cytopath* epitheli* endotheli* anatom* physiolog* physiopath* pathophysiolog*
  human_body human_heart human_brain human_eye human_eyes human_ear human_skin human_lung human_lungs human_liver human_stomach human_blood human_cell human_cells human_bone human_bones human_muscle human_muscles human_skull human_skeleton human_nervous_system human_reproduct* human_digest* human_teeth
  lupus rheumat* rhumat* crohn* spondyl* sclerodermi* sarcoid* amyloid* autoimmun* auto_immun* cushing_s addison_s basedow* hashimoto* sjogren* behcet* kawasaki_disease guillain* huntington_s charcot* raynaud* marfan* klinefelter* turner_syndrome down_syndrome fallot* brugada* wellens* hodgkin* burkitt* kaposi*
  dengue zika ebola cholera typhoid* typhus rabies measles rougeole rubella rubeole varicell* chickenpox shingles herpes herpesvir* herpetic* herpetiform* mumps oreillons pertussis coqueluche tetanus tetanos diphter* poliomyel* syphili* gonorr* gonococ* chlamydia* candida candidal candidem* candidias* candidos* aspergillus aspergillos* aspergillom* covid* coronavir* influenza* scarlatin* leishmani* toxoplasm* schistosom* bilharzi* echinococ* hydatid* amoebiasis amibiase giardia*
  hyperthyro* hypothyro* hyperparathyr* hypoparathyr* hyperkal* hypokal* hypernatr* hyponatr* hypercalc* hypocalc* hyperglyc* hypoglyc* gynecomast* migraine* myasthen* paralys* vertigo* syncop* angina angor polyglobul* deshydrat* dehydrat* apnea apnees apnee dyspnee constipation
  aspirin* heparin* warfarin* morphin* paracetamol acetaminophen metformin* penicillin* diuretic* diuretiq* furosemid* digoxin* amiodaron* beta_block* betabloq* betablock* antivitamine* anticoagul* antiplatelet* antiagregant* antihistamin* antipsychotic* antidepress* analgesi*
  plexus cervelet diaphragm* gastrulat* interventricul* interauricul* interatrial cyst cysts kyste* accouchement* childbirth carpal carpien* carie caries periodont* parodont*
  scabies impetigo psoriasis acne vitiligo pemphig* erysipel* gout hyperuric* rickets rachitis* scurvy scorbut obesity obesite anorexi* bulimi* schizophren* bipolar_disorder* autis* stroke avc jaundice ictere* ascites ascite hernia* hernie* scoliosis scoliose hemorrhoid* hemorroid* varices varicose preeclamps* pre_eclamps* eclamps* thalassem* thalassaem* sickle_cell* drepanocyt* porphyri* phenylketon* mucoviscidos* cystic_fibrosis nystagm* strabism* cataract* myopi* keratoco*
  bundle_branch* bloc_de_branche heart_block* av_block* heart_failure heart_attack* heart_disease* heart_valve* heart_murmur* heart_sound* heart_rate circle_of_willis polygone_de_willis cercle_de_willis loop_of_henle anse_de_henle einthoven_s
  ligament* menisc* menisque* tendon tendons tendin* tendonit* biceps triceps quadriceps deltoid* deltoide* rotator_cuff* coiffe_des_rotateurs sternum sternal sciatic sciatique* lumbar lombaire* sacrum sacral sacree* coccyx fontanel* achilles_tendon
  dentin dentine* tooth_enamel email_dentaire dental_anatomy dental_implant* dental_pulp pulpe_dentaire malocclus* orthodont* endodont* gingiv* pulpit* stomatolog* odontolog*
  umbilical* ombilical* amnio* blastocyst* morula neural_tube* tube_neural karyotyp* caryotyp* gametogen* spermatogen* ovogen* oogen* spermatozo* follicul* corpus_luteum corpus_callosum
  lithias* gallstone* calculi goiter* goitre* leprosy leprae lepre pediculosis pedicul* ascari* anophel* trypanosom* filaria* helminth* nematod* cestod* taenia* tapeworm* yersinia* frostbite envenom* envenim* poisoning* saturnism* intoxication* west_nile
  tube_digestif tractus_digestif appareil_digestif appareil_genital* appareil_locomoteur appareil_urogenital* appareil_reproducteur systeme_digestif digestive_tract digestive_system alimentary_canal reproductive_system musculoskeletal large_intestine gros_intestin
  colon_sigmoid* sigmoid_colon colon_ascendant colon_descendant colon_transverse ascending_colon descending_colon transverse_colon caecum caecal* cecum cecal* vermiform* ileum ileon ileal* ileocaec* ileocec* periton* peritoine* retroperiton* inguinal* inguinaux mesenter* omentum omental* epiploon*
  epididym* vagin vagina* vulve* vulva* vulvo* epiphys* faisceau_de_his bundle_of_his his_bundle carotid* mediastin* plevre* corde*_vocale* vocal_cord* vocal_fold* fosses_nasales nasal_cavit* parotid* calcane* scaphoid* metacarp* metatars* dure_mere dura_mater cavernous_sinus sinus_caverneux
  axillary axillaire* poplite* perineum perinee* perineal* myofibril* mammograph* hemogramme* transaminas* aminotransferas* procalcitonin* troponin* d_dimer* hba1c hb_a1c triglycerid* acide_urique uric_acid phosphatase*_alcaline* alkaline_phosphatase* gamma_gt lipase* ecbu hemocultur* blood_culture* antibiogram* gram_stain* coloration_de_gram gram_negative gram_positive
  gentamic* metronidazol* spironolacton* noradrenalin* norepinephrin* epinephrin* dopamin* atropin* salbutamol prednison* prednisolon* hydrocortison* levothyrox* glibenclamid* clopidogrel acenocoumarol haloperidol* fluoxetin* phenytoin* valpro* carbamazepin* levodopa tramadol fentanyl ketamin* propofol
  brainstem brain_stem scleroderm* polycythem* polycythaem* pinworm* enterobi* hpv diphther* polio poliovir* dyslipid* gerd ards intussuscept* ringworm* tinea cesarean* caesarean* corticosteroid* electron_transport_chain respiratory_chain chaine_respiratoire hypersensitiv* lymph lymph_node*
  limbic limbique* putamen pallidum globus_pallidus caudate noyau_caude noyaux_gris* basal_ganglia ganglions_de_la_base internal_capsule capsule_interne bulbe_rachidien medulla_oblongata mesencephal* midbrain locus_niger substantia_nigra substance_noire substance_grise substance_blanche white_matter gray_matter grey_matter formation_reticulee reticular_formation pyramidal_tract* faisceau_pyramidal* faisceaux_pyramidaux lemnis* spinothalam* corticospinal* cerebrospinal* cephalo_rachidien* cephalorachidien* scissure_de_sylvius sylvian* sillon_central central_sulcus aire_de_broca aire_de_wernicke broca_s_area wernicke*
  aphasi* apraxi* agnosi* ataxi* choree chorees chorea choreiform* dystoni* myocloni* chiasma* optic_chiasm delirium* hypotherm* polytrauma* g6pd aplasi* aplastic kala_azar helicobacter* pityriasis* toxidermi* rosacea rosacee pelade alopeci* acouphene* tinnitus epistaxis dmla macular_degeneration orgelet* chalazi* hypopituit* panhypopituit* aldosteron* vasopressin* antidiuretic* denutrition* malnutrition* undernutrition* kwashiorkor
  tubule tubules tubular_necrosis canal_collecteur collecting_duct* volvulus hematemes* haematemes* melena eventration* fissure_anale anal_fissure* fistule* fistula* hemothora* haemothora* oxygenotherap* oxygen_therap* ventilation_mecanique mechanical_ventilation mitral mitrale* tricuspid* torsade_de_pointes torsades_de_pointes qt_long long_qt hypovolem* gangren* escarre* bedsore* pressure_ulcer* furoncl* furunc* panaris paronychi* azoosperm* cryptorchi* hydrocele* varicocele* hypospadia* neurulat*
  aminosid* aminoglycosid* beta_lactam* betalactam* macrolid* quinolon* fluoroquinolon* cephalospor* tetracyclin* opioid* opiac* benzodiazep* barbituri* neuroleptiq* nsaid* calcium_channel_blocker* inhibiteurs_calciques inhibiteur_calcique collagen* neoglucogen* gluconeogen* beta_oxydation beta_oxidation phosphorylat* cycle_de_l_uree urea_cycle membrane_plasmique plasma_membrane* reticulum_endoplasmique endoplasmic_reticulum golgi cytosquelett* cytoskelet* matrice_extracellulaire extracellular_matrix cartilag* thymus thymic thymom* graft_rejection rejet_de_greffe
  babinski* kernig* brudzinski* glasgow_coma* mydrias* mydriase* reflex_arc* arc_reflexe amygdal* uvula* bile_duct* bilio* cicatris* wound_healing burn_injur* blood_group* blood_typ* groupes_sanguins blood_smear* blood_count*
  wart warts verrue* condylom* molluscum* contagiosum intertrigo* naevus naevi nevus nevi cheloide* keloid* birthmark* port_wine_stain* engelure* chilblain* roseole roseola phlyctene* prurit* dandruff hair_loss baldness hair_follicle* pilosebac* ingrown_toenail* ongle*_incarne* athlete_s_foot nail_clubbing digital_clubbing hippocratisme*
  vomissement* vomiting emesis heartburn hiccup* hiccough* hoquet dysenter* enuresis enuresie torticolis torticollis lumbago hallux* bunion* nanisme dwarfism spina_bifida hydroceph* bec_de_lievre becs_de_lievre color_blind* colour_blind* daltonisme daltonien* deafness sore_throat* wheez* halitosis aphte* aphthous aphtous canker_sore* cold_sore* oral_thrush saliva salivary* bedwetting bed_wetting carbuncle* c_section* period_pain bird_flu chest_drain* chest_tube*
  beriberi pellagr* marasmus iron_deficiency night_blindness albinism* botulis* botulin* myxoed* myxed* hookworm* smallpox variol* monkeypox mpox river_blindness onchocerc* elephantiasis sleeping_sickness bubonic_plague pneumonic_plague lymphe stillb* breech_birth* breech_presentation* foreskin prepuce* growth_plate*
  pap_smear* nasogastr* cathet* stent stents stenting amputat* hip_replacement* knee_replacement* bristol_stool* echelle_de_bristol lacrim* lacrym* vestibular* vestibulaire* semicircular_canal* canaux_semi_circulaires aqueous_humo* humeur_aqueuse vitreous* humeur_vitree* pie_mere pia_mater subarachn* sous_arachn* eustachian* trompe_d_eustache
  chromosom* mitochondri* enzym* protein* proteine* amino_acid* acide_amine acides_amines nucleotid* dna adn rna arn genetic* genetique* genome* organelle* cytoplasm* biochem* biochimi* glycolys* krebs metabol* cell_biology cell_membrane* molecular_biology action_potential* potentiel_d_action ion_channel* neurotransmit*
`);

/** How medicine builds its words (« arthritis », "anaemia", "nephropathy", "cholecystectomy"): any of them, but the few everyday or scientific words built alike. */
const BUILT =
  /\b(?!(?:academia|bohemia|metamorphosis|apotheosis|hypnosis|symbiosis|osmosis|gnosis|kurtosis|analysis|catalysis|electrolysis|photolysis|pyrolysis|sympathy|empathy|telepathy|nostalgia|dichotomy|liguria|etruria|manchuria|spectroscopy|microscopy|stroboscopy|(?:pur|ex|com|pro|sup|op|dis|im|trans|juxta)poses|(?:en|dis|fore)?closes|prim?roses|mongooses)\b)[a-z]{2,}(?:itis|itides|ae?mia|osis|oses|pathy|pathies|ectom(?:y|ies)|ostomy|otomy|algia|plegia|uria|penia|pno?ea|rrho?ea|megaly|malacia|oscopy|cytes?|trophy|plasia|phagia|phasia|kinesia|esthesia|lysis|olols?|prils?|sartans?|statine?s?|mycine?s?|cilline?s?|floxacine?s?|prazoles?|conazoles?|azepams?|triptans?|gliptine?s?|gliflozine?s?|glutides?|tinibs?|ximab|zumab|dipine?s?|parine?s?|profene?s?|ocaine?s?|vir(?:us(?:es)?|idae|al))\b/g;

/** Words medicine shares with everyday life or another field: two different ones are needed. */
const WEAK = words(`
  heart hearts coeur* brain brains cerveau* lung lungs poumon* liver foie kidney rein reins stomach estomac* eye eyes oeil yeux ear ears oreille* skin peau blood sang sanguin* bone bones os osseu* muscle* nerve* nerf* nerveu* nervous vein veins veine* joint joints articulat* skull skulls crane tooth teeth dent dents dental* dentaire* tongue nose nez throat gorge knee* genou* hip hanche* shoulder* epaule* wrist poignet elbow coude spine rachis spinal*
  blessure* wound* injur* tissue* tissu* cell cells cellule* cellular cellulaire* gland glands glande* organ organs organe* node nodes noeud* valve valves valvul* ventric* atrium atria oreillette* vessel vessels vaisseau* vascular virus* embryo* epiderm* cortex cortical* membrane* skeletal skeleton* squelett*
  health sante hospital hopital* nurse* infirmier* treatment* traitement* diagnos* pain douleur* fever fievre* injur* trauma* fractur* wound* plaie* lead leads derivation* electrode*
  micrograph* microscop* spleen* bowel* urine* blood_pressure pulse pouls bladder vessie* rib ribs thorax* thorac* chest abdom* drug drugs
`);

/** Other fields that never teach medicine: one mention refuses the picture, whatever else is said of it — the homonyms of medicine's own words above all (« Canis lupus » is a wolf, « Cancer pagurus » a crab, « The Strokes » a band, a church has tympanums). */
const ELSEWHERE = words(`
  surf surfs surfing surfer* surfboard* ocean oceans oceanic oceanograph* sea seas seascape* seashore* seaside beach beaches plage plages coastline* tsunami* breaking_wave* water_wave* ocean_wave* sea_wave* wind_wave* gravity_wave* waves_in_art houle maree marees
  seism* earthquake* tremblement*_de_terre earth_tremor* geolog* geophys* geomorph* geodynam* tectoni* lithosph* asthenosph* volcan* magma* stratigraph* petrolog* mineralog* structure_of_the_earth structure_of_earth earth_structure earth_s_core earth_s_mantle earth_s_crust earth_s_interior interior_of_the_earth outer_core inner_core earth_cutaway structure_interne_de_la_terre paleontolog* palaeontolog* dinosaur* fossil fossils
  holotype* paratype* lectotype* *saurus *sauridae sauropod* theropod* ornithopod* mammoth mammoths mastodon* trilobite* ammonite* cretaceous jurassic triassic pleistocene pliocene miocene eocene mesozoic cenozoic paleozoic neandert* australopith* hominin* hominid* homo_erectus homo_habilis homo_naledi homo_heidelbergensis archaeolog* archeolog* excavation_of excavations
  astronom* astrophys* galaxy galaxies galactic nebula nebulae planet planets planetary constellation constellations solar_system spacecraft* telescop* zodiac*
  weather meteorolog* meteo climatolog* hurricane* tornado* cyclone* glacier* waterfall* thunderstorm*
  football* soccer* basketball* volleyball* rugby baseball* golf golfer golfers olympic* olympique* archery tir_a_l_arc marathon marathons skiing skier* skateboard* snowboard* surf_* tennis_player* tennis_court* swimming_pool*
  sailing sailboat* ships boats lighthouse* shipwreck* harbour* harbor* naval
  aircraft* airplane* aeroplane* aviation helicopter* missile* locomotive* railway* automobile* motorcycl* combustion_engine* internal_combustion
  brandenburg* eiffel* monument monuments church churches eglise eglises chapel chapels chapelle chapelles abbey abbeys abbaye abbayes priory monaster* monastere* convent convents couvent couvents basilica* basilique* leprosy_bell* leper_bell* church_bell* handbell* cathedral* mosque mosques castle castles palace palaces skyscraper* stadium* tourism*
  veterinar* zoolog* botan* plant_anatomy plant_morphology plant_physiology plant_patholog* plant_disease* insect_anatomy insect_morphology fish_anatomy bird_anatomy animal_anatomy anatomie_vegetale anatomie_animale flowers flowering_plants vascular_plants angiosperm*
  syncopation* contretemps musical_notation music_notation sheet_music music_theory theorie_de_la_musique solfege* note_values quaver* semiquaver* anacrusis rhythm_and_meter lilypond word_cloud* film_poster* movie_poster* television_series tv_series album_cover* record_label* music_video* rollercoaster* roller_coaster* nightclub* discotheque*
  chess heraldry numismat* philatel* video_game* anime manga
  supercomputer* computers computer_science data_cent* laptops robot robots
  canis_lupus canis_latrans canis_aureus canidae wolves gray_wolf grey_wolf loup_gris loups_gris zoo zoos zoo_animals
  cancer_pagurus cancer_magister cancer_borealis cancer_irroratus cancer_productus cancridae brachyura herpestes herpestid* mongoose*
  brooch* fibula_brooch* roman_fibula* bow_fibula* synedra diatom* sigmoid_function*
  seahorse* syngnathid* hippocampus_kuda hippocampus_reidi hippocampus_guttulatus hippocampus_hippocampus hippocampus_abdominalis hippocampus_erectus hippocampus_comes hippocampus_bargibanti
  patella_vulgata patella_caerulea patella_ferruginea patellidae limpet* gastropod* seashell* lepidoptera tineidae iris_germanica iris_pseudacorus iris_sibirica iris_versicolor iridaceae convallaria*
  stroke_order* brush_stroke* brushstroke* swimming_stroke* butterfly_stroke four_stroke* two_stroke* the_strokes heavy_metal_band* heavy_metal_music* thrash_metal concerts musical_groups guitarist* drummer*
  cataracts_of_the_nile cataract_of_the_nile nile_cataract* romanesque* tympana_of tympanums_of last_judgment* last_judgement* freediv* free_diving apnea_diving scuba* aspergillum aspergilla plague_column* retina_display* macbook*
  feather feathers plumage short_story short_stories novella* anthology anthologies first_page opening_page opening_pages twice_told_tales
  electromagnetic_wave* wave_propagation wave_mechanics wave_physics physics_of_waves mechanical_wave* longitudinal_wave* transverse_wave* sound_wave* standing_wave* wave_interference wave_equation* diffraction_of* propagation_of_waves mecanique_ondulatoire
`);

/** Fields that may touch medicine: they refuse the picture unless its own title, or two of its categories, are medical. */
const ASIDE = words(`
  sport sports athlet* swimm* cycling cyclist* gymnast* boxing wrestling racing yoga
  painting* sculptur* statue* mural murals museum* music musical* musician* song songs album albums movie* theatre* opera ballet danc* poet* novels comics fiction* mytholog* religio* jesus saint saints fashion* jewel* tattoo* art artworks
  building* house houses hotel* street* roads cities town towns village* bridges park parks garden* landscape* mountain* river* lake lakes island* forest* desert* sky cloud clouds snow rain storm storms
  politic* president* minister* election* protest* war wars military soldier* police econom* company companies people
  plant plants flower tree trees leaves fruit fruits vegetable* agricultur* crops bird birds fish fishes butterfl* beetle* reptil* amphibian* dog dogs cat cats horse horses cattle cows sheep pigs wildlife animals
  food foods cuisine* restaurant* beverage* beer* wine wines coffee* cheese* bread* meat cooking recipe* kitchen*
  software screenshot* website* user_interface* smartphone*
  electronics electronic_circuit* circuit_diagram* engineering engine engines machine* vehicle* cars trains weapon* guns optics acoustics mathemat* geometr* physics
  toys dolls furniture clothing* gemstone* garnet garnets
`);

/** Where a picture comes from, not what it shows: « Centers for Disease Control », « National Cancer Institute »… say nothing of it. */
const PROVENANCE =
  /\b(?:(?:us )?centers? for disease control(?: and prevention)?|national (?:cancer|eye|heart lung and blood|human genome research) institute(?: s)?|national institutes? of (?:health|mental health|allergy and infectious diseases?)|national (?:library|museum) of (?:medicine|health and medicine)|public health image library|(?:us )?(?:food and drug administration|department of health(?: and human services)?)|wellcome (?:collection|trust|images|library)|hospital (?:buildings?|in)|hospitals? in)\b/g;

/** Commons' own housekeeping (licences, uploads, tools): not read at all. */
const HOUSEKEEPING =
  /^(?:cc |pd |gfdl|fal\b|self published|files? |images? (?:from|by|with|uploaded|with)|photographs? (?:by|taken)|photos? (?:by|from)|uploaded|media (?:from|with|needing|contributed)|svg |created with|made with|licens|licenc|public domain|all |artworks? (?:with|without)|pages? |translat|valid |invalid|inkscape|author |attribution|copyright|flickr|extracted|derived|derivative|superseded|vector |quality images|featured |valued |wiki|commons|supported by|content media|open access|taken (?:with|on)|\d)/;

/** The picture's categories as a list (the repository joins them with "|"). */
function readable(categories: readonly string[]): string[] {
  // « SVG ECG graphs »: what is drawn, not how.
  return categories.map((category) => foldField(category).replace(/^ (?:valid )?svg (?!created|made|with|images? |files? |that )/, " ")).filter((category) => category.trim() !== "" && !HOUSEKEEPING.test(category.trimStart()));
}

function count(pattern: RegExp, text: string): Set<string> {
  const found = new Set<string>();
  const read = text.replace(PROVENANCE, " ");
  // Inflections of one word count once.
  for (const one of pattern === STRONG ? [STRONG, BUILT] : [pattern]) for (const match of Array.from(read.matchAll(one))) found.add(match[0].slice(0, 6));
  return found;
}

/** `search`, never `test`: a global pattern remembers where a `test` stopped, and the next reading would start there. */
const mentions = (pattern: RegExp, text: string): boolean => text.search(pattern) !== -1;

export interface FieldText {
  title: string;
  description?: string;
  categories?: readonly string[];
}

/** Whether what is said of a picture speaks of medicine, and of nothing else. See the head of this file. */
export function isMedicalPicture({ title, description = "", categories = [] }: FieldText): boolean {
  const own = foldField(title);
  const told = foldField(description);
  const listed = readable(categories);
  if (mentions(ELSEWHERE, own) || mentions(ELSEWHERE, told) || listed.some((category) => mentions(ELSEWHERE, category))) return false;
  const inTitle = count(STRONG, own).size > 0;
  const inCategories = listed.filter((category) => count(STRONG, category).size > 0).length;
  // Another field is named: the title's one word may be its own (« Vertigo » is a film, « Syncope » a rhythm).
  if (mentions(ASIDE, own) || listed.some((category) => mentions(ASIDE, category))) return inCategories >= 2 || (inTitle && (inCategories > 0 || count(STRONG, `${own} ${told}`).size > 1));
  if (inTitle || inCategories > 0) return true;
  // A description says many things: two medical words, or one with an organ in the title or the categories.
  const strong = count(STRONG, told).size;
  const weak = count(WEAK, `${own} ${listed.join(" ")}`).size;
  return strong >= 2 || (strong >= 1 && weak >= 1) || weak >= 2;
}

/** In a picture's title: the people, the places, the events and the objects around a disease, and its figures — medical, but nothing to learn it from. */
const AROUND_THE_SUBJECT =
  /\b(?:dr|docteur|doctors?|physicians?|surgeons?|nurses?|nursing|infirmi\w+|professors?|researchers?|scientists?|staff|volunteers?|soldiers?|airm[ae]n|sailors?|minister|president|willem einthoven|conference|congress|meeting|workshop|symposium|ceremony|award|campaign|awareness|publicity|protest|parade|fundrais\w+|charity|line for|queue|ribbons?|survivors?|response times?|summer camps?|etymology|gwas|gender|prescriptions?|remed(?:y|ies)|quack|troches|heredo ?syphilis|wax (?:models?|figures?)|dummy|entomology|modele en cire|cires? anatomiques?|moulages?|undated|memorial|belts?|eluting coating|for sale|shops?|usaf|hiroshima|nagasaki|heart shape in|child welfare|timeline|diagnosis chart|papyrus|treatise|frontispiece|title page|cigarette ad|advances in|exhibition|exhibit|museum|art|arts|arting|artwork|graffiti|murals?|posters?|watercolou?rs?|gouache|engravings?|etchings?|(?:chromo)?lithographs?|museo|musee|scholia|venn|ortholog\w*|questionnaires?|assessment form|woodcuts?|mezzotints?|aquatints?|oil painting|manuscripts?|chinese(?! liver fluke)|persian|tibetan|acu ?moxa|moxibustion|acupuncture|sensors?|leaflet|brochure|pamphlet|advert\w*|hospitals?|hopital|machines?|apparatus|appareil|equipment|watch|smartwatch|withings|guidelines?|book|cover|newspaper|stamps?|(?:death|mortality|case|incidence|prevalence|survival|infection) rates?|rates? of|estimates?|coverage|unicef|proportion|percentage|statistics?|prevalence|incidence|mortality|epidemiology|deaths?|burden|trends?|per 100|per capita|by (?:country|age|year|region|state)|costs?|survey|mice|mouse|murine|zebrafish|knockout|campa[ny]\w+|participa|ediciones|editorial|libro|livre|winter count|sun dance|aztec|kiowa|western blot|from patients|maps?|karte|carte|mapa|leonardo|da vinci|vesal\w+|vocabulary|flash ?cards?|3d print\w*|et al|sign language|pronunciation|dictionary|word ?cloud|century|siecle|medieval|ancient|beggars?|practice|training|trainees?|students?|classroom|test (?:devices?|kits?)|rapid tests?|in (?:germany|france|europe|africa|asia|india|china|the us|the uk|england|the united states))\b/;

/** An author's work (« H. H. Salter, On asthma »), a brand's slogan in quotes, an event somewhere (« … in Arua, Uganda »), or a picture of another century (« American practitioner (1912) ») — not a textbook plate's number, which opens its name (« 1904 Hemoglobin »): as written, before folding. */
const NOT_A_PLATE = /\(no description\)|^(?:(?:[Ff]ig(?:ure|ura)?|[Ii]mage|IMG|[Ii]mg|[Pp]hoto|[Pp]icture|[Ss]lide|[Uu]ntitled|[Ss]creenshot)[\s\d._-]*)+$|^(?:[A-Z]\. ?){1,3}\p{Lu}[\p{L}'’-]+\s*[:,]|^['"‘“]|\b(?:in|at|near)\s+(?:the\s+)?\p{Lu}[\p{L}.'’-]+,\s*\p{Lu}|\D\b(?:1[5-8]\d\d|19[0-6]\d)\b/u;

/** Another animal's disease, in the title or a category (« Dog with severe glaucoma », "Diseases of the eyes in dogs") — not the human words that sound like one (canine teeth, equine encephalitis, cri du chat, cat scratch disease). */
const ANIMALS =
  /\b(?:dogs?|puppy|canids?|wolf(?! hirschhorn)|wolves|wildlife|cats|feline|horses?|equine(?! encephal)|cows?|cattle|bovin\w*|calf (?!muscle|pain|vein|pump)|pigs?|porcine|sheep|ovine|goats?|poultry|chickens?|chicks?|rabbits?(?! (?:syndrome|fever))|rats?(?! bite)|monkeys?|primates?|macac\w*|macaques?|chimpanzees?|gorillas?|orang ?utans?|baboons?|lemurs?|animal (?:nails?|feet|hands?|teeth|skulls?|bones?|skeletons?|anatomy|heads?|eyes?|ears?|noses?|brains?|hearts?)|marsupials?|rodents?|birds?(?! beak)|avian|fish|fishes|piranhas?|trouts?|whales?|dolphins?|elephants?|giraffes?|donkeys?|camels?|hamsters?|guinea pigs?|octodon|degus?|chinchillas?|squirrels?|hedgehogs?|ferrets?|minks?|lizards?|crocodil\w*|salamanders?|teleost\w*|sharks?|frogs?|toads?|tadpoles?|xenopus|amphibians?|reptil\w*|snakes?(?! bites?)|turtles?|cephalopod\w*|octopus\w*|squids?|mollus[ck]s?|mollusca(?! contagios)|crustace\w*|decapods?|lobsters?|crayfish|shrimps?|earthworms?|insects?(?! (?:bite|sting))|drosophila|invertebrat\w*|in animals|veterinar\w*|canine (?!tooth|teeth|eminence|fossa|space|muscle|guidance))\b/;

const PART_OF_AN_ANIMAL = "anatomy|eyes?|heads?|skulls?|skeletons?|bones?|vertebrae|limbs?|limb bones|legs?|feet|teeth|tongues?|ears?|noses?|nostrils?|horns?|hair|skin|hearts?|brains?|lungs?|livers?|spleens?|kidneys?|stomachs?|digestive system|nervous system|muscles?";
/** Another species, as Commons files it: « Bovidae eyes », « Eyes of araneae », « Comparisons of animal stomachs », « Mammals in Wisentgehege Springe », « Unidentified Leporidae » (families of viruses aside). */
const OTHER_SPECIES = new RegExp(
  `\\b(?!\\w*viridae)(?:\\w+(?:idae|iformes)|serpentes|araneae|arachnida|gastropoda|cephalopoda|crustacea|insecta|amphibia|reptilia|aves|chiroptera|lepidoptera|orthoptera|diptera|hymenoptera|marsupialia|ruminants?|mammals?) (?:${PART_OF_AN_ANIMAL})\\b` +
    `|\\b(?:${PART_OF_AN_ANIMAL}) of (?:animals|araneae|arachnida|gastropoda|cephalopoda|crustacea|insecta|insects|serpentes|amphibia|reptiles|reptilia|birds|aves|fish|mammals)\\b` +
    "|\\bcomparisons? of animals?\\b|\\bmammals (?:in|of)\\b|\\b(?:physiology|diseases|biology) of (?:\\w+ )?animals\\b|\\bin zoos?\\b|^unidentified "
);
/** « Bison bonasus anatomy », « Vipera berus anatomy »: an organ filed under a Latin name medicine doesn't know. */
const LATIN_NAME_PART = /^([A-Z][a-z]{3,} [a-z]{3,}(?:us|a|um|is|i|ae|or|ax|ex|ix|os|on|es|ens|ans)) (?:anatomy|eyes|heads|skulls)$/;

/** « Right eye of the wisent », in its description. */
const ORGAN_OF_AN_ANIMAL = new RegExp(`\\b(?:${PART_OF_AN_ANIMAL}) of (?:an? |the )?(?:\\w+ )?(?:cows?|dogs?|cats?|horses?|sheep|pigs?|goats?|rabbits?|spiders?|snakes?|birds?|fish|frogs?|bison|wisent|molluscs?)\\b`);

/** A laboratory's animal, in its description: « gray matter in the rat spinal cord », « organization of the mouse lens », « normal pregnant rats » — not a stain (« mouse monoclonal antibody »). */
const LABORATORY_ANIMAL = new RegExp(
  `\\b(?:rats?|mouse|mice|murine|rabbits?|hamsters?|zebrafish|pigs?|porcine|bovine|xenopus) (?:\\w+ ){0,2}?(?:${PART_OF_AN_ANIMAL}|embryos?|lens|retina|spinal cord|cord|cortex|hippocamp\\w*|pancreas|uterus|endometrium|perimetrium|ovar(?:y|ies)|testes|testis|tibia|femur|aorta|arter(?:y|ies)|intestines?|cardiomyocytes?|neurons?)\\b` +
    `|\\b(?:${PART_OF_AN_ANIMAL}|endometrium|uterus|ovary|retina|spinal cord) of (?:an? |the )?(?:\\w+ )?(?:rats?|mouse|mice)\\b` +
    "|\\b(?:pregnant|transgenic|knock ?out|null|deficient|reconstituted|treated|diabetic|wild type|egfp|adult|male|female|newborn|isolated) (?:rats?|mice|mouse|rabbits?)\\b"
);

/** Filed as another animal's, whatever the picture's own name says. */
function isOtherSpecies(category: string): boolean {
  if (ANIMALS.test(foldField(category)) || OTHER_SPECIES.test(foldField(category).trim())) return true;
  const latin = LATIN_NAME_PART.exec(category.trim())?.[1];
  return latin !== undefined && !/^Human\b/.test(latin) && !namesMedicine(latin);
}

/** What a picture's words say when it shows something to learn: a drawing, a section, a trace, an examination, a sign. */
const FIGURE =
  /\b(?:diagram\w*|schema\w*|schematic\w*|scheme|illustrat(?:ions?|ed|es|ive|ing)|drawings?|infographic|flow ?charts?|atlas|labell?ed|anatom\w*|histolog\w*|histopath\w*|micrograph\w*|microscop\w*|stain\w*|h e|patholog\w*|cytolog\w*|smear|biops\w*|radiograph\w*|radiolog\w*|x ?rays?|ct|scans?|tomograph\w*|mri|magnetic resonance|ultraso\w*|sonogra\w*|echocardiogra\w*|doppler|angiogra\w*|arteriogra\w*|scintigra\w*|ecgs?|ekgs?|electrocardiogra\w*|p?qrs\w*|(?:[pqrstuj]|delta|epsilon) waves?|(?:st|pr|pq|qt|qtc|rr) (?:segment|interval)s?|sinus rhythm|eeg|emg|leads?|traces?|tracings?|waveforms?|(?:action|membrane|resting|pacemaker|evoked) potentials?|endoscop\w*|laparoscop\w*|colonoscop\w*|bronchoscop\w*|gastroscop\w*|fundus|funduscop\w*|slit lamp|otoscop\w*|dermoscop\w*|symptoms?|signs?|lesions?|rash|gross|specimen|autops\w*|dissect\w*|cadaver\w*|sections?|mechanism\w*|pathways?|cycle|structure|classification|distribution|patterns?|algorithm\w*|chart|markers?|genome|targets?|gray\w*|blausen|openstax|servier|osmosis|3d|animation|animated|morpholog\w*|gram|culture|deformit\w*|eruption|ulcer\w*|necros\w*|pathophysiolog\w*|physiolog\w*|embryolog\w*)\b/;

/**
 * What a picture's title and description name when it shows something of the
 * body: a part of it, a tissue, a cell, a sign. A disease's name alone is not
 * enough (product order 2026-12-23): « Leprosy bell », « Stalevo »,
 * « Parkinson's exercise class », a page of a book, a chapel named after
 * lepers are all filed under the disease, and teach nothing of it.
 */
const SHOWN = words(`
  head heads face faces facial neck necks cervical chest chests thorax thorac* abdom* trunk torso arm arms forearm* elbow* wrist* hand hands finger* thumb* nail nails toenail* knuckle* palm palms palmar leg legs thigh* knee* ankle* foot feet toe toes heel heels plantar skin cutaneous scalp hair hairs eye eyes ocular eyelid* iris pupil* cornea* retina* optic nose nasal ear ears lip lips mouth oral tongue gum gums tooth teeth dental dentin* palate* throat tonsil* jaw jaws cheek* breast* nipple* genital* penis vulva* vagina* anus anal buttock* groin spine spinal vertebra* rib ribs pelvi* hip hips shoulder* joint joints muscle* muscular tendon* ligament* bone bones cartilag* marrow femor* tibia* skull* crani*
  brain* cerebr* cerebell* cortex cortical nerve nerves plexus neuron* neural synap* presynap* axon* myelin* vessel* vascular arter* aort* vein veins venous capillar* heart hearts cardiac myocard* ventric* atria atrial atrium valve* bundle_branch* lung lungs pulmonary bronch* alveol* pleura* liver* hepatic hepatocyt* biliary bile kidney* renal glomerul* nephron* tubul* fallopian spleen* stomach* gastric duoden* intestin* bowel* ileum ileal colon colonic rectal rectum pancrea* gallbladder* bladder* ureter* urethra* prostat* uter* ovar* placent* fetal fetus* foetal foetus* embryo* testic* thyroid* pituitar* hypophys* adrenal* gland glands glandular lymph* thymus thymic cell cells cellular cytoplasm* nucleus nuclei nuclear membrane* epitheli* endotheli* tissue* mucos* blood plasma platelet* erythrocyt* leucocyt* leukocyt* neutrophil* macrophag* monocyt* chromosom* dna rna protein* receptor* enzym* hormon* antibod* molecul*
  edema* oedema* purpur* petechia* jaundic* icter* cyanos* cyanot* pallor erythema* vesicle vesicles bulla bullae bullous blister* pustul* papul* macul* plaque plaques nodul* crust* swelling swollen spot spots exanthem* enanthem* scar scars suture* goiter* goitre* exophthalm* ptosis hemorrhag* haemorrhag* bleeding hematoma* haematoma* bruis* gangren* tumor* tumour* cyst cysts polyp* stenos* dilat* aneurysm* fracture* dislocat* thromb* clot clots stone stones calculus calculi fistul* abscess* fibros* ascites inflam* paralys* palsy posture contractur* visual_field* visual_acuity bacill* bacteri* virus* viral virion* parasit* fung* larva* egg eggs worm worms mosquito* life_cycle
  tete visage cou bras coude* poignet* mains la_main doigt* pouce* ongle* jambe* genou* cheville* pied pieds orteil* talon* peau cutane* yeux oeil paupiere* pupille* nez oreille* levre* bouche langue gencive* dent dents gorge machoire* sein seins colonne_vertebrale vertebr* cotes bassin hanche* epaule* articulation* os cartilage* crane cerveau* cerebral* nerf nerfs vaisseau* artere* veine* coeur* cardiaque* poumon* pulmonaire* foie hepatique* rein reins renal* renaux la_rate estomac* gastrique* intestin* vessie uterus ovaire* foetal* glande* ganglion* cellul* noyau* membran* tissu* muqueuse* sang sanguin* oedeme* ictere* tumeur* kyste* luxation* hemorragi* cicatrice*
`);

/** Somebody doing something (« Stressed woman sitting at her office table »): an agency's photograph, not a sign. */
const POSED =
  /\b(?:wom[ae]n|m[ae]n|persons?|people|girls?|boys?|couples?|lady|ladies|business\w*|workers?|students?)\b.{0,70}\b(?:sitting|standing|relaxing|holding|lying|smiling|working|taking|walking|sleeping|drinking|eating|talking|massaging|having|using|wearing|leading|posing|looking|speaking|applying|washing|putting|brushing|cleaning|cooking|reading|writing|running|exercising)\b/;

/** Who treats, at work, in a description: an operating room, not what is operated on. */
const AT_WORK =
  /\b(?:technologists?|technicians?|doctors?|dr|nurses?|surgeons?|physicians?|midwi\w+|paramedics?|therapists?)\b.{0,60}\b(?:assist(?:s|ed|ing)?|perform(?:s|ing)|examin(?:es|ing)|holding|operating|administer(?:s|ing)|giv(?:es|ing)|checking|treating|taking|preparing|demonstrating|training)\b/;

/** The same, for a photograph somebody shared: only the words nothing else uses. */
const CERTAIN_FIGURE =
  /\b(?:diagram\w*|schematic\w*|illustrat\w*|infographic|anatom\w*|histolog\w*|histopath\w*|micrograph\w*|stained|biops\w*|radiograph\w*|x ?rays?|ct scans?|tomograph\w*|mri|ultraso\w*|echocardiogra\w*|angiogra\w*|ecgs?|electrocardiogra\w*|endoscop\w*|laparoscop\w*|fundus|slit lamp|otoscop\w*|dermoscop\w*|rash|lesions?|specimen|eruption|ulcers?|deformit\w*)\b/;

/** Pictures an institution published: never a passer-by's. */
const INSTITUTION = /\b(?:cdc|phil|public health image library|national institutes? of|nih|niaid|nci|nhlbi|centers for disease|world health organization)\b/;

/** Whether what is said of a picture names a figure — a drawing, a section, a trace, an examination, a sign. The best ones are shown first; a passer-by's photograph needs it to be shown at all. */
export function isFigure({ title, description = "", categories = [] }: FieldText): boolean {
  return FIGURE.test(`${foldField(title)} | ${foldField(description.slice(0, 400))} | ${readable(categories).join("|")}`);
}

/** A first name and a name, as a category (a disease's is written in sentence case: « Crohn's disease »). */
const PERSON = /^\p{Lu}[\p{L}'’-]+(?: \p{Lu}[\p{L}.'’-]*){1,3}$/u;

/** In its description or its categories: a disease's figures, not the disease. */
const STATISTICS =
  /\b(?:our world in data|owid|epidemiology of|epidemiological data|demograph\w+|statistics|healthcare in|health care in|health in|nursing in|death rates?|mortality rates?|(?:prevalence|incidence) (?:of|rates?|per)|per 100 ?000|per million|number of (?:cases|deaths|patients)|data (?:from|regarding|on)|estimates (?:derived|from)|survey|guidelines? for|treatment guidelines?|clinical trials?)\b/;

/** In its title or its description: one study's result, not what a course shows. */
const ONE_STUDY =
  /\b(?:1471 2(?:091|105|121|148|156|164|172|180|199|202|229)|1476 4598|1742 (?:2094|4690)|1743 422x|1750 1326|relationships? between (?!positive electrodes)|immunoreactiv\w*|cells? treated with|forest plot|funnel plot|volcano plot|manhatt[ao]n plot|heat ?map|kaplan|roc curves?|regression|haplotypes?|genome wide|agarose|cuprizone|transgenic|knock ?out|sham|in vitro|cell lines?|(?:tissue|adherent|primary) cultures?|experimental groups?|immuno ?locali[sz]ation|immuno ?stained for|immunoblot\w*|proliferative potential|grafts? transplanted|associations? (?:of|between)|associated with (?:the )?(?:risk|imminent)|proteom\w*|metabolom\w*|transcriptom\w*|(?:machine|deep) learning|chromatogram\w*|mass spectr\w*|(?:gc|lc) ms|characteri[sz]ation of|multinucleated giant cells? (?:subtypes?|foam)|colony forming|tube formation|effects? of .{3,90} on .{0,60}(?:cells?|formation|migration|expression|proliferation|viability|levels?|activity)|involvement of .{3,160} in .{3,160}|neural networks?|atomic force|afm|odds ratio|hazard ratio|healthy subjects|cohort|gene expression pattern|pbb ge|representative (?:experiments?|results?|data)|(?:stained|incubated|probed|labell?ed) with (?:an )?anti)\b/;

/**
 * Whether a medical picture teaches its subject: it says what it shows of the
 * body, and it is not the people, the places, the events, the machines or the
 * statistics around the subject (« Heart failure specialist nurses in
 * Germany », "Death rate from hypertension", a doctor with a patient, an
 * exhibition's panels…).
 */
export function isTeachingPicture({ title, description = "", categories = [] }: FieldText): boolean {
  // Filed under somebody's own name, which its title says: a known person, not a sign (« Charlotte Cleverley-Bisman »).
  if (categories.some((category) => PERSON.test(category.trim()) && title.includes(category.trim()))) return false;
  const own = foldField(title);
  if (NOT_A_PLATE.test(title) || AROUND_THE_SUBJECT.test(own) || POSED.test(own)) return false;
  const shown = `${title} . ${description.slice(0, 400)}`;
  if (!isFigure({ title, description, categories }) && !mentions(SHOWN, foldField(shown)) && !ARABIC_MEDICINE.test(shown)) return false;
  if (ANIMALS.test(own) || OTHER_SPECIES.test(own.trim()) || categories.some(isOtherSpecies)) return false;
  const told = foldField(description.slice(0, 600));
  if (ORGAN_OF_AN_ANIMAL.test(told) || LABORATORY_ANIMAL.test(told)) return false;
  if (/\b(?:for legend of|from (?:an? |the )?(?:cows?|dogs?|cats?|horses?|sheep|pigs?|goats?)|este libro|this book|book cover|front cover|couverture|petit journal|magazine|allegor\w+|satir\w+|pronunciation|idiots?|imbeciles?|feeble ?minded\w*)\b/.test(foldField(description)) || AT_WORK.test(foldField(description.slice(0, 400))) || ONE_STUDY.test(foldField(shown))) return false;
  // Somebody's photograph (shared on Flickr, told in the first person, or of a person who can be recognised), not an institution's: only when it says, in its name or its categories, what it shows.
  const said = categories.map(foldField).join("|");
  if ((/\b(?:flickr|personality rights)\b/.test(`${own}|${said}`) || (/\bmy\b/.test(foldField(description)) && !namesMedicine(title))) && !INSTITUTION.test(said) && !CERTAIN_FIGURE.test(`${own}|${readable(categories).join("|")}`)) return false;
  return !STATISTICS.test(`${foldField(description)} | ${categories.map(foldField).join("|")}`);
}

/** Somebody undressed, or their genitals: only for who asks about them. */
const INTIMATE = /\b(?:genitals?|genitalia|penis|penile|glans|foreskin|scrotum|scrotal|vulva|vulvar|labia|perine(?:um|al)|perianal|anus|pubic|nipples?)\b/;
const ASKS_INTIMATE =
  /\b(?:genit\w*|sexu\w*|sexe|ist|mst|stis?|stds?|peni\w*|verge|glans?|prepuce|foreskin|\w*phimosis|balanit\w*|hypospad\w*|epispad\w*|scrot\w*|testic\w*|test[ie]s|bourses?|cryptorch\w*|varicocel\w*|hydrocel\w*|orchi\w*|epididym\w*|vulv\w*|vagin\w*|hymen|clitoris|uter\w*|cervix|prostat\w*|perine\w*|an(?:us|al|ale|aux)|perianal\w*|ha?em+orr?h?oid\w*|proctolog\w*|rect(?:um|al|ale|aux)|seins?|mamm\w*|mamelon\w*|breasts?|nipples?|mastit\w*|syphili\w*|chancr\w*|gono\w*|blennorr?h?ag\w*|chlamyd\w*|trichomon\w*|condylom\w*|papillomavirus|hpv|herpes|accouchement|childbirth|episiotom\w*|pubert\w*|intersex\w*|circonci\w*|circumcis\w*|gyna?eco\w*|urolog\w*|androlog\w*|uret(?:h?r)\w*)\b/;

/** An intimate photograph nobody asked for (« Genital mole », for « nævus ») — not a drawing, a section or a scan. */
export function isUninvited(asked: string, { title, categories = [] }: FieldText): boolean {
  const said = `${foldField(title)}|${readable(categories).join("|")}`;
  return INTIMATE.test(said) && !CERTAIN_FIGURE.test(said) && !ASKS_INTIMATE.test(foldField(asked));
}

/** The English Wikipedia's own editors' groups that take care of medicine and its basic sciences. */
const MEDICAL_PROJECTS = /^(?:medicine|anatomy|physiology|neuroscience|pharmacology|dentistry|psychology|molecular (?:and cell )?biology|molecular biology|cell biology|biology|genetics|microbiology|viruses|nursing|women's health|hospitals|disability|reproductive medicine|metabolism|biophysics|chemicals|chemistry|covid-19)\b/i;
const MEDICAL_CORE_PROJECTS = /^(?:medicine|anatomy|physiology|neuroscience|pharmacology|dentistry|viruses|nursing|women's health|molecular|cell|microbiology)\b/i;

/** Arabic subjects: the letters of words only medicine uses (Darija borrows them too). */
const ARABIC_MEDICINE =
  /(?:قلب|شريان|وريد|دموي|الدم|رئ[ةو]|رئوي|تنفس|كبد|كلي|كلوي|كلى|معد[ةي]|أمعاء|امعاء|قولون|بنكرياس|دماغ|عصب|أعصاب|اعصاب|عضل|عظم|عظام|مفصل|جلد|عين|أذن|غد[ةد]|هرمون|سكري|ضغط الدم|تخطيط القلب|تشريح|فيزيولوجي|أعراض|اعراض|علاج|دواء|أدوية|مرض|أمراض|امراض|متلازم|التهاب|عدوى|فيروس|بكتير|جرثوم|مناع|لقاح|جراح|طبي|الطب|سرطان|ورم|أورام|خلي[ةو]|خلايا|أنسجة|جنين|حمل|نزيف|جلط|احتشاء|قصور|فقر الدم|سعال|حمى|تشخيص)/;

/** An article about a person (the doctor a sign is named after, filed by birth and death), or a page that only sorts homonyms. */
const NOT_A_SUBJECT =
  /(?:^|:)\s*(?:naissance (?:en|à|dans|au|aux|le)|d[ée]c[èe]s (?:en|à|dans|au|aux|le)|personnalit[ée]|homonymie|disambiguation|living people|\d{3,4}s? (?:births|deaths)|مواليد|وفيات)|page d['’]homonymie|disambiguation page|صفحة توضيح|\((?:homonymie|disambiguation|توضيح)\)/i;

/** Whether an encyclopedia article is a medical one: its categories, its short description, and (English) the editors' groups in charge of it. */
export function isMedicalArticle({ title, description = "", categories = [], projects = [] }: FieldText & { projects?: readonly string[] }): boolean {
  if ([title, description, ...categories].some((said) => NOT_A_SUBJECT.test(said))) return false;
  // « Arc réflexe (arme) »: what stands in brackets says which homonym it is — the name itself then proves nothing.
  const homonym = title.match(/\(([^()]+)\)\s*$/)?.[1];
  const own = foldField(`${homonym && !namesMedicine(homonym) ? homonym : title} ${description}`);
  const listed = readable(categories.map((category) => category.slice(category.indexOf(":") + 1)));
  if (mentions(ELSEWHERE, own) || listed.some((category) => mentions(ELSEWHERE, category))) return false;
  if (projects.some((project) => MEDICAL_CORE_PROJECTS.test(project))) return true;
  if (projects.length > 0 && !projects.some((project) => MEDICAL_PROJECTS.test(project))) return false;
  // An Arabic article: what it says of itself and where it is filed, never its title alone.
  if (/[\u0600-\u06FF]/.test(title)) return ARABIC_MEDICINE.test(`${description} ${categories.join(" ")}`);
  return count(STRONG, own).size > 0 || listed.some((category) => count(STRONG, category).size > 0) || count(WEAK, `${own} ${listed.join(" ")}`).size >= 2;
}

/** Ordinary words of the body, and the names doctors gave to diseases: as a subject they mean medicine here (« le cœur », « maladie de Graves »). */
const BODY = words(`
  heart coeur* brain cerveau* lung lungs poumon* liver foie kidney* rein reins stomach estomac* eye eyes oeil yeux ear oreille* skin peau blood sang bone bones os muscle* nerve* nerf* nervous nerveu* vein veins veine* skull crane tooth teeth dent dents joint joints articulation* spine rachis spinal* moelle tissue* tissu* cell cells cellule* cellular cellulaire* gland glands glande* virus* embryo* ventricule* ventricle* atrium oreillette* valve* valvule* noeud_sinusal sinus_node thorax* thorac* abdom* hanche* genou* epaule* bladder vessie* rate fracture* luxation* entorse* angine* teigne vertige* civd statine* transplant* fievre fever douleur* toux cough coma squelett* skeleton* vaisseau* vessel*
  infertilit* sterilit* surdit* cecite hypersensib* morbidit* spasticit* nodosit* toxicit* contractilit* excitabilit* heredit* sexualit* hyperactivit* tdah
  plaie* brulure* gelure* burns wound* cicatrice* morsure* piqure* noyade* electrisation electrocution* strangulation pendaison delivrance croup insomni* sommeil cephalee* boiterie* rhume* lepre peste poux tique* ascaris bcg bk sterilet* preservatif* puberte cortisone sueur* salive* salivaire* bile urine* pupille* pupillaire* myosis cristallin* osselet* coude* poignet* pouce* ongle* pied_bot pied*_creux pied*_plat* pied_diabetique main_tombante main_bote doigt_en_marteau doigt_a_ressaut doigt_de_gant fente_labi* cleft_lip club_foot flat_foot flat_feet wrist_drop trigger_finger
  reflexe* reflex reflexes frottis groupe*_sanguin* sanguin* globule* rhesus systeme_abo coombs dentaire* dental* denture* prothese* articule_croise classe_ii_d_angle classification_d_angle classification_de_kennedy classification_de_black digue_dentaire plaque_dentaire
  canal_lombaire* canal_arteriel trou_occipital foramen* grain*_de_beaute selle_turcique sella_turcica queue_de_cheval cauda_equina coup_de_chaleur coup*_de_soleil heat_stroke sunburn* mal_des_montagnes mal_de_pott mal_perforant* perte_de_connaissance corps_jaune corps_calleux corps_strie* corps_de_lewy corps_de_barr tache_aveugle blind_spot cafe_au_lait koplik bandelette_urinaire bandelette_de_reil bouche_seche jambe*_lourde* jambes_sans_repos restless_leg* descente_d_organe* fausse*_couche* miscarriage* fausse*_route* travail_premature presentation_du_siege degagement_de_la_tete apgar courbe_de_croissance age_osseux point*_de_suture suture*
  wallace regle_des_neuf rule_of_nines osborn onde_q_de_necrose einthoven scarpa hesselbach calot willis henle waldeyer arcade_palmaire babinski murphy signe_du_tiroir homans kernig brudzinski heimlich valsalva romberg test_a_la_sueur bouche_a_bouche defibrillat* garrot* sonde_naso* sonde_urinaire* sonde_vesicale ponction* intubat* numeration_formule numeration_sanguine vitesse_de_sedimentation voie_extrinseque voie_intrinseque voie*_du_complement systeme_du_complement fer_serique carence* lait_maternel tennis_elbow atlas_et_axis omoplate* trompe*_de_fallope arc*_branchia* potentiel_de_repos resting_potential potentiel_de_membrane lobe_frontal lobe_parietal lobe_temporal lobe_occipital voie*_pyramidale* glasgow ver_solitaire tanner starling poiseuille trou_anionique anion_gap sep sla
  colon sigmoide radius epiderme epidermis derme dermis langue tongue tongues sein seins breast breasts mamelon* nipple* rotule* patella patellar perone fibula fibular ulna cubitus humerus carpe tarse phalange* astragale* talus cheville* pied pieds iris bassin_osseux radio_du_bassin pouls pulse temperature_corporelle body_temperature saturation_en_oxygene oxygen_saturation pansement* platre* uree urea ldl hdl psa bnp pcr lithium region_cervicale
  cervix ovary ovaries ovarian testicle* scrotum axilla* capillary capillaries vena_cava fallopian_tube* eardrum* kneecap* collarbone* uvula
  spleen spleens back_pain hearing_loss nosebleed* bowel* lice louse boil boils stye styes preterm_birth premature_birth ankle* sprain* acl_tear dislocation* cpr drowning* snake_bite* scorpion_sting* ace_inhibitor* statin statins mhc
  tenia tenias tremblement* tremor* fente*_palatin* cleft_palate palais_mou palais_dur palais_osseux voile_du_palais soft_palate hard_palate corne*_anterieure* corne*_posterieure* cordons_posterieurs protuberance_annulaire lcr adh marasme* polype* polyp polyps rupture_prematuree_des_membranes ovulation* fecondation* fertilisation fertilization nidation ains avk iec cmh hla greffe*_de_* myopath* aquaporin*
  graves cushing addison conn paget wilson whipple still horton takayasu wegener goodpasture alport berger fanconi gilbert hirschsprung barrett meniere dupuytren chagas lyme rage grippe gale zona goutte lichen boulimie depressi* anxi* bipolaire* trisomie* cesarienne* contracept* fertilit* allaitement vih sida aids hta bpco avc idm sca aomi sopk sdra oap bav bbg bbd fa_ nfs crp gds rgo mst ist ivg fiv dfg tsh acth lh_fsh
  glucose lipide* lipid* cholesterol* lipoprotein* glucid* vitamin* potassium kaliemi* natremi* calcemi* hemostase homeostas* acido_basique acid_base gaz_du_sang blood_gas* ph_sanguin osmolal* filtration_glomerulaire cycle_cardiaque cardiac_cycle debit_cardiaque cardiac_output
`);

/** Everyday words that mean medicine here when the subject is nothing else (« Selles », « Le bras », « Seizure »): with other words, they may mean anything. */
const ALONE = new RegExp(
  `^(?:(?:les?|la|l|une?|des|the|an?) )?(?:${[
    "malaises?|evanouissements?|fainting|seizures?|concussion|whiplash|burn|blisters?|ampoules?|bruises?|scars?|scarring|rash|rashes|hives|itch|itching|cramp|cramps|crampes?|claquages?|foulures?|ticks?|roundworms?|plague|flu|piles|bloating",
    "stools?|selles|tears|larmes|regles|menstrues|periods?|cheveux|hair|poils?|fingernails?|toenails?|appendix|appendice|clubbing|hot flushes|hot flashes|bouffees de chaleur|snoring|ronflements?|breastfeeding|milk teeth|dents? de lait|bad breath|diaper rash|nappy rash|bee stings?|dog bites?",
    "pacemakers?|bypass|pontages?|prosthes[ei]s|stitches|sutures?|plaster cast|crutches|bequilles?|attelles?|splints?|perfusions?|growth charts?|autops(?:y|ies?)|asphyx(?:ia|ie)",
    "avant bras|bras|jambes?|cuisses?|mollets?|cou|nuque|dos|mains?|doigts?|orteils?|talons?|nez|bouche|joues?|menton|fesses?|cotes?|paume|arms?|forearms?|legs?|thigh|calf|neck|back|hands?|fingers?|thumbs?|toes?|foot|feet|heel|nose|mouth|cheeks?|chin|buttocks?|palm|ribs?",
    "gorge|levres?|gencives?|machoires?|paupieres?|aisselles?|aine|luette|ganglions?|capillaires|cage thoracique|membres? (?:superieurs?|inferieurs?)|voute plantaire|cuir chevelu|anus|penis",
    "(?:knee|hip|shoulder|elbow|wrist|ankle)s?(?: joints?)?|throat|jaws?|gums?|lips?|eyelids?|armpits?|groin|chest|lower back|lower legs?|(?:upper|lower) limbs?|rib cage|shoulder blades?",
  ].join("|")})$`
);

/** How French builds them (« polyarthrite », « anémie », « cholécystectomie »): only read in a subject — a mineral ends like a disease (« hématite »), and so do everyday words. */
const BUILT_IN_FRENCH =
  /\b(?!(?:granite|graphite|meteorite|dolomite|calcite|andesite|pyrite|bauxite|magnetite|stalactite|stalagmite|anthracite|kryptonite|bakelite|elite|petite|marmite|suite|dynamite|termite|hermaphrodite|website|opposite|definite|infinite|satellite|composite|favorite|visite|limite|conduite|poursuite|reussite|faillite|droite|(?:ecr|dro|reduct|constru|redu|produ|tradu|condu|instru|detru|interd|gratu|fortu|subs?cr|inscr|decr|maud|inhab)ite|merite|hypocrite|cosmopolite|insolite|explicite|implicite|illicite|licite|ermite|jesuite|israelite|sunnite|chiite|maronite|metamorphose|apotheose|virtuose|grandiose|(?:pro|sup|re|im|ex|dis|op|com|trans)pose|explose|arrose|analyse|catalyse|electrolyse|autonome|diplome|binome|monome|trinome|polynome|metronome|ergonome|agronome|gastronome|astronome|fantome|chrome|idiome|axiome|(?:velo|hippo|aero|palin|auto)drome|diploma|oklahoma|economie|autonomie|gastronomie|astronomie|academie|dichotomie|sympathie|telepathie|empathie|nostalgie|bibliophilie|cinephilie|spectroscopie|centurie|ligurie|mandchourie)s?\b)[a-z]{3,}(?:ite|ose|emie|pathie|tomie|stomie|algie|plegie|urie|penie|pnee|rrhee|megalie|malacie|scopie|cyte|blaste|philie|trophie|plasie|phagie|phasie|kinesie|esthesie|ptysie|lyse|ome|oma)s?\b/;

/** Whether a subject is a term only medicine uses (« infarctus du myocarde »), not a word it shares with everyday life (« le cœur », « une plaie »). */
export function isMedicalTerm(subject: string): boolean {
  if (ARABIC_MEDICINE.test(subject)) return true;
  const text = foldField(subject);
  return mentions(STRONG, text) || mentions(BUILT, text);
}

/** Whether a subject says medicine by itself; « onde P », « dérivations », « choc » do not, and need the conversation's subject beside them. */
export function namesMedicine(subject: string): boolean {
  if (isMedicalTerm(subject)) return true;
  const text = foldField(subject);
  // « Œil du cyclone »: a body's word in another field's subject.
  if (mentions(ELSEWHERE, text)) return false;
  if (ALONE.test(text.trim())) return true;
  // « Densité », « capacité » do not end like a disease: read before the accents go.
  return mentions(BODY, text) || BUILT_IN_FRENCH.test(foldField(subject.replace(/[a-zà-ÿ]+it[ée]s?(?![a-zà-ÿ])/gi, (word) => (/é/i.test(word.slice(-2)) ? " " : word))));
}

/** Arabic medical roots, each one read once. */
const ARABIC_ROOTS = new RegExp(ARABIC_MEDICINE.source, "g");

/**
 * Whether a text is about medicine as a whole — three different medical words
 * at least, two everyday words of the body counting for one. Asked when the
 * subject itself is an everyday word: a poem on « le cœur », a recipe with
 * « foie » get no picture.
 */
export function speaksOfMedicine(text: string): boolean {
  const folded = foldField(text);
  const arabic = new Set(Array.from(text.matchAll(ARABIC_ROOTS), (match) => match[0])).size;
  return count(STRONG, folded).size + arabic + count(WEAK, folded).size / 2 >= 3;
}

/** The strong medical word a text uses most, as it is written there (« électrocardiogramme »): the subject of a text whose title says only « L'onde P ». Null when medicine is hardly mentioned. */
export function leadingMedicalWord(text: string, minimum = 3): string | null {
  const seen = new Map<string, { word: string; times: number }>();
  let total = 0;
  for (const word of text.match(/[\p{L}][\p{L}\d-]{2,}/gu) ?? []) {
    const folded = foldField(word);
    if (!mentions(STRONG, folded) && !mentions(BUILT, folded)) continue;
    total += 1;
    const root = folded.trim().slice(0, 7);
    const entry = seen.get(root);
    if (entry) entry.times += 1;
    else seen.set(root, { word, times: 1 });
  }
  if (total < minimum) return null;
  let best: { word: string; times: number } | null = null;
  seen.forEach((entry) => {
    if (!best || entry.times > best.times) best = entry;
  });
  return (best as { word: string } | null)?.word ?? null;
}
