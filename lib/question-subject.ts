import { namesMedicine } from "@/lib/medical-domain";

/**
 * What a student's question, a heading or a bolded term NAMES, once
 * everything that asks for it is taken off — « Tu peux me détailler la
 * physiopathologie du diabète de type 1 stp ? » names « diabète de type 1 »
 * (lib/reply-image-topic.ts looks its pictures up).
 *
 * Read word by word, folded, not by a list of phrases: such a list never
 * ends (a hundred of 180 usual questions kept part of their request in their
 * subject, 2026-12-24), while the words requests are made of are few. What
 * ASKS is taken off the start, what comes after the subject off the end, and
 * what is left is copied as the student wrote it. A message with nothing left
 * (« Plus de détail », « et le traitement ? », « زيدني ») names no subject of
 * its own: isFollowUp() tells it from a new question whose subject cannot be
 * read.
 */

const MAX_SUBJECT_CHARS = 80;
const MAX_SUBJECT_WORDS = 8;
const MAX_FOLLOW_UP_WORDS = 14;

export const ARABIC = /[؀-ۿ]/;
export const LETTER = /[A-Za-zÀ-ɏ؀-ۿ]/;
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;

/** Accents and case out, apostrophes made one. */
export function normalized(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** The same for one word: Arabic hamzas, vowels and lengthening out too (« أعراض » and « اعراض » are one). */
const folded = (word: string) => normalized(word).replace(/[\u0640\u064B-\u065F\u0670]/g, "");
const listed = (words: string) => new Set(words.trim().split(/\s+/).map(folded));

/** Decoration around a subject, wherever it stands. */
const FILLER =
  /(^|[^\p{L}\p{N}])(?:en un coup d['’](?:oe|œ)il|en bref|en gros|en r[ée]sum[ée]|(?:plus )?en d[ée]tails?|(?:analyse|[ée]tude|version|lecture|explication) (?:approfondie|d[ée]taill[ée]e|compl[èe]te)|cours complet|approfondi(?:e|s|es)?|d[ée]taill[ée](?:e|s|es)?|pas [àa] pas|[ée]tape par [ée]tape|point par point|en pratique|en profondeur|simplement|clairement|facilement|rapidement|expliqu(?:é|ée|és|ées)|d[ée]crypt(?:é|ée|és|ées)|pour les nuls|de a [àa] z|les bases|l['’]essentiel|tout comprendre|tout savoir(?: sur)?|ce qu['’]il faut (?:savoir|retenir)|vue d['’]ensemble|c['’]?est quoi|qu['’]est[- ]ce que c['’]est|(?:[çc]a|cela) veut dire(?: quoi)?|in (?:more )?(?:depth|details?)|deep dive|a closer look|in a nutshell|explained|made simple|at a glance|the basics|step by step|stp|svp|s['’ ]?il (?:te|vous) pla[iî]t|please)(?![\p{L}\p{N}])/giu;
/** « Partie 2 : », « 1. », « III) »: a heading's number. */
const NUMBERING = /^(?:(?:partie|part|section|chapitre|chapter|[ée]tape|step|phase|niveau|level)\s+\S+\s*[:.\-–—]?\s*|(?:\d{1,2}|[IVX]{1,4}|[A-H])[.)]\s+)/i;

/** Words that ask, wherever they come at the start: a question's verbs, pronouns, articles and politeness — French, English, arabizi, Darja, Arabic. */
const ASKING = listed(`
  je j tu t il elle on nous vous ils elles me m moi toi te se s lui leur y en n ne pas rien ai as avons avez ont suis es est sommes etes sont etait serait etre avoir c ce cela ca cet cette ces mon ma mes ton ta tes son sa ses notre nos votre vos
  que qu qui quoi koi quel quelle quels quelles comment pourquoi pk quand combien ou si et mais donc alors aussi sinon car bon ben bah euh ok okay oui non merci svp stp plait bonjour bonsoir salut coucou docteur dr prof professeur copilot medart khouya khoya kho sahbi saha
  le la les l un une des du de d a au aux sur dans pour par chez avec devant entre depuis pendant cest jai jarrive jveux jcomprends jsuis
  veux veut voudrais voudrait voulais aimerais aimerait peux peut pouvez pourrais pourriez pourrait dois doit devrais faut faudrait besoin envie souhaite souhaiterais cherche essaie essaye arrive
  compris comprends comprend comprendre comprenne saisi saisis saisir apprendre apprends savoir sais connaitre connais retenir retient memoriser reviser revise revoir revois revoyons voir vois voyons etudier etudie etudions aide aider aidez
  explique expliquer expliquez expliques expliquons explik expliq reexplique reexpliquer detaille detailler detaillez detailles decris decrire decrivez definis definir developpe developper approfondis approfondir parle parler parles parlez dis dire dites raconte
  donne donner donnez donnes redonne fais faire fait faites refais refaire montre montrer montrez montres affiche afficher dessine dessiner dessines cite citer citez liste lister enumere enumerer resumer resumez resumes rappelle rappeler rappelles reprends reprendre reprenons commence commencer prepare preparer cree creer genere generer trouve trouver ajoute ajouter mets mettre propose regarde regardez observe observez passons correspond correspondent signifie signifient represente representent designe guerir guerit attraper transmettre
  compare comparer comparez comparaison diff differencie differencier difference differences distingue distinguer distinction lire lis lit lecture interpreter interprete interpretation reconnaitre reconnait reconnais identifier diagnostiquer traiter calculer poser realiser pratiquer effectuer examiner prescrire operer gerer evaluer explorer rechercher soigner prevenir eviter annoncer situe situent situer localiser compose composee constitue constituee sert servent fonctionne fonctionnent appelle
  plus encore davantage autre autres tout toute tous toutes bien mieux juste vraiment exactement maintenant ensuite
  what whats which who how why when where is are was were do does did can could would will should i you we it they me us my your the an of for with about and or to in on from between at
  explain describe define tell show give teach help need want like know understand learn see read interpret recognize recognise diagnose treat calculate perform understanding summarize summarise compare comparison difference differences draw mean simplify shorten translate hi hello hey thanks some another other more now then next
  wach wech wesh wash chno chnou chnowa chniya howa houwa howwa hiya hiyya hia ya3ni sma kifach kifech kifah 3lach 3leh nqra naqra nefhem nfham fhemtch fhamtch mafhemtch fhemt fhamt nefhemch na3raf chrah chrahli chra7li fahemni fhemni fahmni a3tini 3tini goulli golli 3la 3ala fi f ta3 dial had hada hadi nheb bghit wallah ya
  ما ماذا ماهو ماهي هو هي هم كيف كيفاش كفاش علاش لماذا متى أين وين شنو شنوة شنوا شنية واش وش اش اشرح اشرحلي اشرحي لي فهمني فهميني وضح وضحلي أعطيني عطيني أعطني قولي قلي حدثني عن على علي في من نحب نفهم نقرا نقرأ نعرف نحفظ أريد أن أفهم الفرق بين مقارنة هذا هذه هاد هادي تاع متاع ديال يعني معنى تعني و
  أعراض أسباب علاج تشخيص مضاعفات تعريف مراحل أنواع دور وظيفة وظائف فوائد راك
`);
/** Of those, the words that make a clause the request itself (« j'ai examen demain, EXPLIQUE-moi le néphron »). */
const REQUESTS = listed(`
  quoi koi quel quelle quels quelles comment pourquoi pk explique expliquer expliquez expliques expliquons explik expliq reexplique reexpliquer detaille detailler decris decrire definis definir parle parler donne donner donnez redonne fais refais montre montrer montrez dessine dessiner cite citer liste resumer rappelle rappeler reprends compare comparer difference differencier comprendre compris comprends
  what how why explain describe define tell show give teach difference understand wach wesh chno kifach chrahli fahemni a3tini ما ماذا ماهو ماهي كيف كيفاش علاش لماذا شنو واش اشرح اشرحلي فهمني وضح أعطيني الفرق
`);
/** Words that ask after « comment », « how »… only: elsewhere they name something (« marche ataxique », « analyse d'urines »). */
const ASKING_AFTER_HOW = listed("marche marchent forme forment passe passent traite traitent soigne soignent pose calcule analyse analyser mesure mesurer developpe produit fabrique transmet attrape opere realise work works form occur happen");
const HOW = listed("comment on se s how it kifach kifech kifah كيفاش كيف");
/** What a lesson is asked AS (« un schéma du », « une fiche sur »): off before « de », « sur »…; at the start of a question, off in any case for the first ones. */
const FORMATS_ALWAYS = listed(`
  cours fiche fiches revision revisions resume synthese syntheses schema schemas tableau tableaux image images photo photos video videos illustration illustrations dessin dessins exemple exemples topo expose explication explications rappel rappels memo introduction intro definition
  complet complete complets completes legende legendee legendes legendees annote annotee comparatif comparatifs comparative recapitulatif recapitulative clair claire simple simplifie simplifiee infos information informations detail details precision precisions darja darija arabe francais anglais
  overview summary diagram diagrams picture pictures lesson notes pic pics شرح درس ملخص صور صورة مخطط جدول
`);
const FORMATS_BEFORE_A_LINK = listed(`
  figure figures radio radios point points cle cles plan lecon lecons chapitre chapitres notion notions generalites bases astuce astuces truc trucs moyen moyens mnemotechnique mnemotechniques question questions paire paires liste cas essentiel focus zoom perle perles pearl pearls qcm qcms qcs quiz quizz flashcard flashcards exercice exercices list steps step
`);
/** Words about the words after them (« un petit rappel », « une bonne fiche »): off only before a lesson's format. */
const ADJECTIVES = listed("petit petite petits petites grand grande grands grandes gros grosse long longue court courte bon bonne beau belle belles vrai vraie nouveau nouvelle nouvelles rapide bref breve quick short brief good nice different differents differente differentes divers diverses premier premiere premiers premieres first main");
/** What is asked ABOUT a subject, off before « de » (« les signes de », « le traitement du ») — « anatomie », « histologie », « vascularisation » stay: they say what to show. */
const ASPECTS = listed(`
  partie parties part parts gravite severite severity valeur valeurs normale normales norme normes exacte exact precise medicament medicaments analyses anatomique anatomiques physio physiopath semio etio ttt trt diag
  signe signes symptome symptomes manifestations presentation cause causes etiologie etiologies origine origines traitement traitements therapeutique therapeutiques prise charge physiopathologie pathogenie mecanisme mecanismes action definition definitions diagnostic diagnostics diagnostique diagnostiques differentiel differentiels positif etiologique etiologiques complication complications consequence consequences
  epidemiologie pronostic evolution prevention depistage surveillance suivi bilan role roles fonction fonctions fonctionnement interet interets utilite importance indication indications contre posologie posologies dose doses effet effets secondaire secondaires indesirable indesirables critere criteres stade stades type types classification classifications facteur facteurs risque risques caracteristiques proprietes composition structure localisation siege trajet rapports
  physiologie semiologie clinique cliniques paraclinique paracliniques fonctionnel fonctionnels fonctionnelles physique physiques general generaux generales principal principaux principales examen examens complementaire complementaires exploration explorations demarche strategie conduite cat tenir etape etapes phase phases formes regulation histoire resultats elements regles principe principes
  sign signs symptom symptoms differential clinical features treatment treatments management diagnosis pathophysiology mechanism mechanisms role roles function functions definition complication complications etiology risk factor factors stage stages criteria physiology side effects effect uses indications adverse prognosis prevention workup approach phases importance types
`);
const LINKS = listed("de du des d of for pour concernant devant chez en in to against sur a au aux on about");
const JOINING = listed("et ou and or les la le l ses");
/** Heads of a name of their own: « critères de Duke », « signe de Babinski », « point de McBurney ». */
const NAMED_AFTER = listed("signe signes critere criteres classification stade stades score test triade loi echelle point points sign signs criteria stage stages");
/** The same, even written in lower case (« signe de babinski », never « signe de l'appendicite »). */
const NAMED_AFTER_ONE = listed("signe score test triade loi echelle point");
/** Where a subject ends: at a verb (« … donne une ascite »), or at words that open something else. */
const AFTER_A_SUBJECT = listed(`
  est sont fait font donne donnent provoque provoquent cause causent entraine entrainent engendre engendrent declenche declenchent peut peuvent doit doivent devient deviennent augmente augmentent diminue diminuent survient surviennent agit agissent apparait apparaissent sert servent se depuis comme comment pourquoi lorsque quand si parce car
  is are was does do occurs happens affects affect filter filters work works mean means like because when how why
`);
/** Off a subject's end, one by one: politeness, adverbs, joining words left alone, what was asked about it. */
const TRAILING = listed(`
  stp svp merci please thanks simplement facilement rapidement clairement bien mieux detail details detaille plus encore aussi bezaf bzaf bzf khouya khoya docteur prof moi nous lui toi
  avec et ou de du des la le les un une en dans sur pour par au aux chez sans que qui the of and or in on for with to from about
  tableau schema image images photo photos exemple exemples illustration illustrations darja darija arabe francais anglais english french arabic
  cause causes traitement traitements symptome symptomes signes fonctions diagnostic mecanisme mecanismes complications etapes physiopathologie treatment management symptoms symptom signs diagnosis pathophysiology
  grave graves dangereux dangereuse contagieux contagieuse dangerous contagious serious explication explications interpretation resume cours fiche definition definitions demain aujourd'hui maintenant من فضلك بليز بالتفصيل بالدارجة بالعربية بالفرنسية
`);
/** « … et ses étapes », « … avec un tableau », « … pour les nuls », « … en 5 points », « … chez l'enfant »: from its first word on, not the thing shown. */
const SECOND_REQUEST =
  /(?:^|[^\p{L}\p{N}])(?:(?:et|ainsi que)\s+(?:son|sa|ses|leurs?)|avec\s+(?:tous?\s+|toutes?\s+)?(?:un|une|des|le|la|les|tes|plein d|beaucoup d|quelques)?\s*['’e]?\s*(?:tableaux?|sch[ée]mas?|exemples?|images?|photos?|illustrations?|dessins?|d[ée]tails?|l[ée]gendes?|annotations?|signes|mots|analogies?|mn[ée]mo\p{L}*|qcm)|(?:adapt[ée]e?s?\s+)?(?:pour|[àa])\s+(?:un|une|les?|la|mon|ma|mes|l['’]|que|d[ée]butants?)\s*(?:nuls?|exam\p{L}*|r[ée]sidanat|concours|[ée]tudiants?|enfant|partiel|oral|bien|je|tu|d[ée]butants?)|(?:en|b|bel|bi)\s+(?:\d+|quelques|deux|trois|cinq|dix|darja|darija|arabe|fran[çc]ais|anglais)(?![\p{L}])|chez\s+(?:l['’]|le|la|les|un|une)?\s*(?:enfants?|nourrissons?|nouveaux?|adultes?|femmes?|hommes?|sujets?|personnes?|patients?|diab[ée]tiques?)|and\s+(?:its|their)|with\s+(?:a|an|some)\s+(?:table|diagram|example|picture)|for\s+(?:my|an?|the)\s+(?:exam|test|beginner|student)|in\s+(?:children|infants|adults|newborns|pregnan\p{L}+|the elderly|simple|english|french|arabic|darja))/iu;
/** « Une patiente de 60 ans avec une dyspnée »: the patient off, what they have stays. */
const PATIENT =
  /^.*?(?:^|[^\p{L}\p{N}])(?:patiente?|malade|homme|femme|enfant|nourrisson|monsieur|madame|man|woman|patient)\s+(?:(?:[âa]g[ée]e?\s+)?de\s+\d+\s*(?:ans|mois|jours)\s*)?(?:avec|(?:qui\s+)?(?:a|pr[ée]sente|souffre d['’e]s?|se plaint d['’e]s?|consulte pour|vient pour)|pr[ée]sentant|atteinte? d['’e]s?|ayant|(?:admis|hospitalis[ée]|venu)e?s?\s+pour|with|presenting with)\s+/iu;
/** A request in the middle of a clause: what it asks for comes after it (« Pour mon exam de demain explique-moi le néphron »). */
const ASKED_FOR =
  /(?:^|[^\p{L}\p{N}])(?:expli\p{L}*[- ]moi|(?:peux|pourrais)[- ]tu|(?:pouvez|pourriez)[- ]vous|tu peux|(?:donne|fais|montre|dessine|d[ée]taille|r[ée]sume|rappelle|parle|cite)\p{L}*[- ]moi|qu['’]est[- ]ce que?|what (?:is|are)|tell me|show me|give me)(?![\p{L}\p{N}])/giu;
/** « Radio du thorax » is a picture of its own; « radio de pneumonie » asks for one of pneumonia. */
const RADIOGRAPH_OF = /(^|[^\p{L}])radios?(?=\s+(?:du\s+|de la\s+|de l['’]|des\s+|d['’]|de\s+)?(?:thora\p{L}*|poumons?|pulmonaires?|abdom\p{L}*|crânes?|cranes?|rachis|bassin|hanches?|[ée]paules?|coudes?|poignets?|mains?|genoux?|chevilles?|pieds?)(?![\p{L}]))/iu;
/** Where one clause ends and another begins: punctuation, or a joining word before a new request. */
const CLAUSES =
  /[;:!?؟؛|\n]+|[,،](?!\d)|\.(?=\s|$)|\s[–—-]\s|\s(?:et|mais|car|puis|alors|donc|and|but|so)\s+(?=(?:j['’]|je\s|tu\s|on\s|il\s|elle\s|explique|peux|pourrais|donne|fais|montre|dis|comment|pourquoi|quel|c['’]est|i\s|you\s|can\s|could\s|explain|how\s|why\s|what\s))/iu;

/** « La différence entre l'asthme et la BPCO », « compare X et Y »: two subjects, joined by « vs » (sides()). */
const COMPARING = listed("diff difference differences differencier differencie distinguer distingue distinction comparer compare comparez comparaison comparison comparatif comparative الفرق مقارنة");
const APART = /\s+(?:(?:vs\.?|versus|contre|et|and|ou|or|avec|with|from|و)\s+|و(?=ال))/iu;
/** « Différencier l'asthme de la BPCO »: the last « de », when no other word parts them (« la maladie de Crohn de la RCH »). */
const APART_FROM = /^(.+)\s+(?:du\s+|des\s+|de\s+(?:la\s+|l['’])?|d['’])(.+)$/iu;

/** The words a message with no subject of its own is made of, beside those that ask: none of them names one. */
const NAMELESS = listed(`
  suite continue continuer continuez poursuis poursuivre vas va allez accord approfondi approfondie reformule reformuler simplifie simplifier precise preciser corrige traduis traduire traduction repete repeter court courte longue long grand grande facile facilement tres trop peu beaucoup super parfait genial excellent top bravo cool nickel magnifique fini finir stop arrete attends attend
  grave graves dangereux dangereuse contagieux contagieuse hereditaire mortel mortelle douloureux frequent frequente frequents frequentes rare rares important importante importants normal normale possible vrai faux premier premiere dernier derniere suivant suivante suivants suivantes apres ensuite avant demander maintenant aujourd'hui aujourd hui demain hier fois
  autrement infiniment brievement concretement reference medicament medicaments molecule molecules anatomie histologie embryologie imagerie radiologie pharmacologie vascularisation innervation rapport
  test tests ligne lignes mot mots phrase phrases paragraphe paragraphes minute minutes seconde secondes page pages reponse reponses avis chose choses recap attention langue notion exact exacte precis analyse analyser راك
  deux trois quatre cinq six sept huit neuf dix two three four five six seven eight nine ten
  keep going go further deeper shorter longer simpler simply better again depth example examples thank thx english french arabic language dangerous serious contagious common next then after now
  zid zidni zidli kter akthar aktar tafsil tafasil b bel bi wa w tsawer tswira sowar mital mithal chwiya bezaf bzaf bzf kml kemel kammel akmel
  زيد زيدني زيدلي كمل واصل أكثر المزيد مزيد تفاصيل تفصيل بالتفصيل بتفاصيل التفاصيل الصور مثال أمثلة العلاج والعلاج الأعراض الأسباب التشخيص المضاعفات شوية بزاف ممكن بالدارجة بالعربية بالعربي بالفرنسية بالإنجليزية شكرا صحيت مرحبا السلام عليكم
`);
/** Whom a question is about: no subject beside « chez », « si »… (« Et chez l'enfant ? »), one without (« examen du nouveau-né »). */
const PEOPLE = listed("enfant enfants adulte adultes femme femmes enceinte enceintes homme hommes nourrisson nourrissons nouveau-ne nouveau-nes sujet sujets age agee agees personne personnes patient patients patiente children child adult adults women men pregnant elderly");
const BESIDE_PEOPLE = listed("et chez si pour and in for if");
/** « lhypertension », « linfarctus »: the article typed without its apostrophe. */
const STUCK_ARTICLE = /^[ld](?=(?:hyper|hypo|infarct|insu|asthm|ecg|avc|anemi|hepat|angor|oedem|aort|estomac|epilep|emboli|appendic|arthr|osteo|endo|eczem|ulcer|hemo|electro|encephal|artere|atheros))/;
/** A whole specialty is no picture's subject. */
const TOO_WIDE = listed(`
  medecine medicine cardiologie cardio cardiology neurologie neuro neurology pneumologie pneumo pulmonology gastroenterologie gastro enterologie gastroenterology hepatologie nephrologie nephro nephrology urologie uro urology hematologie hemato hematology dermatologie dermato dermatology endocrinologie endocrino endocrinology rhumatologie rhumato rheumatology infectiologie infectieux pediatrie pediatrics gynecologie gyneco gynecology obstetrique obstetrics psychiatrie psychiatry ophtalmologie ophthalmology orl orthopedie orthopedics traumatologie chirurgie surgery reanimation anesthesie radiologie radiology
  anatomie anat anatomy histologie histo histology embryologie embryology physiologie physio physiology physiopathologie biochimie biochemistry biophysique pharmacologie pharmaco pharmacology microbiologie microbiology parasitologie immunologie immunology genetique genetics epidemiologie oncologie oncology geriatrie semiologie sante publique internat residanat externat medicale medicales generale generales interne legale
`);

/** Section names (« À retenir », « Red flags »…): whole, they name no subject. */
const SECTIONS = new Set(
  [
    "conclusion", "en bref", "l'essentiel", "sommaire", "remarque", "remarques", "important", "recap", "key points", "in short", "answer", "explanation", "takeaways", "key takeaways", "bottom line",
    "references", "sources", "mnemonique", "conseil", "conseils", "pour aller plus loin", "en pratique", "a savoir", "le saviez-vous", "objectif", "objectifs", "tips", "note", "enjeux",
    "rappel anatomique", "rappel physiologique", "rappel anatomique et physiologique", "bases anatomiques", "bases physiologiques", "bases anatomiques et physiologiques", "valeurs normales", "valeurs de reference", "methode de lecture", "technique",
    "pieges", "piege", "pieges d'examen", "piege d'examen", "red flags", "red flag", "signes de gravite", "gravite", "urgence", "urgences", "mise au point", "analyse", "approfondissement", "cas clinique commente",
    "correlations cliniques", "applications cliniques", "pharmacocinetique", "images commentees", "images supplementaires", "nouvelles images", "illustrations commentees", "planche", "planches", "galerie",
    "schema explicatif", "schemas explicatifs", "schemas commentes", "commented images", "raisonnement", "contexte", "clinical relevance", "normal values", "red flags and pitfalls", "pitfalls", "exam pitfalls", "background",
    "imaging", "الخلاصة", "مقدمة", "الفيزيولوجيا المرضية",
  ].map(folded)
);

/** Markdown and decoration out: the words a heading, a bolded term or a question says. */
export function plain(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~#>]+/g, " ")
    .replace(EMOJI, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** What the student typed: the first line that is not the name of a joined file. */
export function typed(question: string): string {
  return plain(question.split("\n").find((line) => LETTER.test(line) && !/^[📎🎧]/u.test(line.trim())) ?? "");
}

/** A word of a text, folded, and where it stands. */
interface Token {
  word: string;
  start: number;
  end: number;
}

function tokensOf(text: string): Token[] {
  // « Nouveau-né » is one word.
  const pattern = /nouveaux?[- ]n[ée]e?s?(?![\p{L}\p{N}])|[\p{L}\p{N}\p{M}]+/giu;
  const tokens: Token[] = [];
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) tokens.push({ word: folded(match[0]), start: match.index, end: match.index + match[0].length });
  return tokens;
}

/** « Expliqe », « reexplication »: the one request word students misspell most. */
const asks = (word: string) => ASKING.has(word) || /^(?:re)?expl(?:i(?:q|c)|q)/.test(word);
const isNumber = (word: string) => /^\d+$/.test(word);
/** A word that asks, or that is said about any subject. */
const namesNothing = (word: string) => asks(word) || NAMELESS.has(word) || ASPECTS.has(word) || FORMATS_ALWAYS.has(word) || FORMATS_BEFORE_A_LINK.has(word) || LINKS.has(word);
/** « Définition et enjeux », « Red flags & pièges d'examen »: section names, joined. */
const isSection = (text: string) =>
  folded(text)
    .split(/\s*(?:,|&|\/|\+|\bet\b|\band\b)\s*/)
    .every((part) => part === "" || SECTIONS.has(part) || part.split(/[\s'’-]+/).every(namesNothing));

interface Named {
  subject: string | null;
  /** The clause asks for it (« explique-moi… »), not only speaks of it. */
  requested: boolean;
}

/** What one clause names. `question`: typed by the student — a lesson's format is off even without « de » (« schéma néphron »). */
function namedIn(clause: string, question: boolean): Named {
  let text = clause
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/[«»“”"]/g, " ")
    .replace(FILLER, "$1 ")
    .replace(RADIOGRAPH_OF, "$1radiographie")
    .replace(/\s+/g, " ")
    .trim();
  let requested = /\bc['’]?\s?est quoi|qu['’]est[- ]ce/i.test(clause);
  if (question) {
    ASKED_FOR.lastIndex = 0;
    for (let match = ASKED_FOR.exec(text); match; match = ASKED_FOR.exec(text)) {
      if (tokensOf(text.slice(ASKED_FOR.lastIndex)).every(({ word }) => asks(word))) continue;
      text = text.slice(ASKED_FOR.lastIndex);
      requested = true;
      ASKED_FOR.lastIndex = 0;
    }
    text = text.replace(PATIENT, "");
  }
  const second = SECOND_REQUEST.exec(text);
  if (second && tokensOf(text.slice(0, second.index)).some(({ word }) => !asks(word))) text = text.slice(0, second.index);

  const tokens = tokensOf(text);
  const linked = (index: number) => tokens[index] !== undefined && LINKS.has(tokens[index].word);
  let first = 0;
  let how = false;
  let comparing = false;
  while (first < tokens.length) {
    const { word, end } = tokens[first];
    const next = tokens[first + 1]?.word ?? "";
    const after = text[end] ?? "";
    // « l'ECG », « j ai », « wach howa l ECG » — but « T cells », « C-peptide ».
    if (/^[a-z]$/.test(word) && !/['’]/.test(after)) {
      const written = text[tokens[first].start];
      const inverted = after === "-" && /^(?:il|elle|on|ils|elles)$/.test(next);
      if (!inverted && (after !== " " || !asks(word) || (written !== written.toLowerCase() && !asks(next)))) break;
    } else if (NAMED_AFTER.has(word) && namesAnother(text, tokens, first)) {
      break;
    } else if (ASPECTS.has(word) || FORMATS_BEFORE_A_LINK.has(word) || FORMATS_ALWAYS.has(word)) {
      // « les signes cliniques et le traitement de l'asthme »: the whole run, when a « de » ends it.
      let last = first;
      const about = (index: number) => {
        const at = tokens[index]?.word ?? "";
        return ASPECTS.has(at) || FORMATS_BEFORE_A_LINK.has(at) || FORMATS_ALWAYS.has(at) || JOINING.has(at);
      };
      while (about(last)) last += 1;
      if (last >= tokens.length || linked(last)) first = last - 1;
      else if (!(question && FORMATS_ALWAYS.has(word))) break;
    } else if (ADJECTIVES.has(word)) {
      if (!FORMATS_ALWAYS.has(next) && !FORMATS_BEFORE_A_LINK.has(next) && !ASPECTS.has(next)) break;
    } else if (isNumber(word)) {
      // « Les 12 paires de nerfs crâniens », not « 5-HT ».
      if (after !== " " || next.length < 3) break;
    } else if (!asks(word) && !(how && ASKING_AFTER_HOW.has(word))) {
      break;
    }
    if (HOW.has(word)) how = true;
    if (COMPARING.has(word)) comparing = true;
    if (REQUESTS.has(word) || /^(?:re)?expl/.test(word)) requested = true;
    first += 1;
  }

  let last = tokens.length;
  for (let index = first + 1; index < last; index += 1) if (AFTER_A_SUBJECT.has(tokens[index].word) || (tokens[index].word === "s" && /['’]/.test(text[tokens[index].end] ?? "") && text[tokens[index].start - 1] === " ")) last = index;
  const idle = ({ word, end }: Token) => (/^[a-z\d]$/.test(word) ? /['’]/.test(text[end] ?? "") : TRAILING.has(word) || (question && REQUESTS.has(word)));
  while (last > first + 1 && idle(tokens[last - 1])) last -= 1;
  if (last <= first) return { subject: null, requested };
  const words = tokens.slice(first, last).map(({ word }) => word);
  if (words.every((word) => TOO_WIDE.has(word) || LINKS.has(word) || JOINING.has(word) || isNumber(word))) return { subject: null, requested };
  if (words.every((word) => namesNothing(word) || isNumber(word))) return { subject: null, requested };

  // « CD4+ », « Na+ » keep their sign.
  const signed = /^[+⁺⁻]+/.exec(text.slice(tokens[last - 1].end))?.[0] ?? "";
  const start = tokens[first].start + (STUCK_ARTICLE.test(tokens[first].word) ? 1 : 0);
  let subject = `${text.slice(start, tokens[last - 1].end)}${signed}`;
  if (comparing) {
    const at = APART.exec(subject);
    const [one, two] = at ? [subject.slice(0, at.index), subject.slice(at.index + at[0].length)] : (APART_FROM.exec(subject)?.slice(1) ?? [subject, ""]);
    const other = one && two ? namedIn(two, false).subject : null;
    if (other) subject = `${one} vs ${other}`;
  }
  return { subject: fitted(subject), requested };
}

/** « Critères de Duke », « signe de Babinski »: a name of its own, not an aspect of what follows. */
function namesAnother(text: string, tokens: Token[], index: number): boolean {
  const [link, name, more] = [tokens[index + 1], tokens[index + 2], tokens[index + 3]];
  if (!link || !name || (link.word !== "de" && link.word !== "d" && link.word !== "of")) return false;
  const written = text.slice(name.start, name.end);
  // « Critères de Duke », not « critères de SDRA »: a proper noun, not initials.
  if (/^\p{Lu}\p{Ll}/u.test(written)) return !NAMED_AFTER_ONE.has(tokens[index].word) && /^(?:signes|signs|stades?|stages?)$/.test(tokens[index].word) ? !namesMedicine(written) : true;
  return NAMED_AFTER_ONE.has(tokens[index].word) && !more && /^\p{Ll}/u.test(written) && !/(?:ite|ose|ome|ie|isme|tion|algie|emie|ure)$/.test(name.word);
}

/** A subject the picture banks can be asked: short enough, cut at its first joining word when it is not. */
function fitted(subject: string): string | null {
  const count = (text: string) => text.split(/\s+/).filter(Boolean).length;
  let text = subject.replace(/\s+/g, " ").trim();
  if (count(text) > MAX_SUBJECT_WORDS || text.length > MAX_SUBJECT_CHARS) text = text.split(/\s+(?:dans|par|avec|pour|chez|sur|qui|que|dont|lors|en|which|that|with|by|where)\s+/i)[0];
  if (text.length < 3 || text.length > MAX_SUBJECT_CHARS || count(text) > MAX_SUBJECT_WORDS || !LETTER.test(text) || isSection(text)) return null;
  return text;
}

/** A heading's or a term's words as a search subject, or null (only a section's name). */
export function asSubject(piece: string): string | null {
  if (isSection(piece.replace(/^[\s,;:–—-]+|[\s?!.,;:…–—-]+$/g, ""))) return null;
  return namedIn(piece, false).subject;
}

/** The subject a heading or bolded term names, or null. */
export function subjectOf(raw: string): string | null {
  const text = plain(raw).replace(NUMBERING, "");
  for (const piece of text.split(/\s*[:—–|]\s*|\s+-\s+/)) {
    const subject = piece ? asSubject(piece) : null;
    if (subject) return subject;
  }
  return null;
}

/** « Plus de détail », « encore des images », « et le traitement ? », « زيدني »: a message that names no subject of its own. */
export function isFollowUp(question: string): boolean {
  const words = tokensOf(typed(question)).map(({ word }) => word);
  const people = words.some((word) => BESIDE_PEOPLE.has(word));
  return (
    words.length > 0 &&
    words.length <= MAX_FOLLOW_UP_WORDS &&
    words.every((word) => namesNothing(word) || ADJECTIVES.has(word) || ASKING_AFTER_HOW.has(word) || TRAILING.has(word) || isNumber(word) || (people && PEOPLE.has(word)))
  );
}

/** The subject of the student's question, or null: of its clauses, the one that asks and is about medicine, else the best of the others. */
export function questionSubject(question: string): string | null {
  if (isFollowUp(question)) return null;
  // « E. coli », « H. pylori »: a genus's initial ends no sentence.
  const text = typed(question).replace(/(^|[\s'’(])([A-Z])\.\s+(?=\p{Ll})/gu, "$1$2\u2024 ");
  let best: { subject: string; worth: number } | null = null;
  for (const clause of text.split(CLAUSES)) {
    const { subject, requested } = namedIn(clause ?? "", true);
    if (!subject) continue;
    const worth = (namesMedicine(subject) ? 2 : 0) + (requested ? 1 : 0);
    if (!best || worth > best.worth) best = { subject, worth };
  }
  return best ? best.subject.replace(/\u2024/g, ".") : null;
}
