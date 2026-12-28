/** A course, and a finished Explication in miniature that holds everything the real ones do, in the same order. */

export const COURSE = `SYNDROME INFLAMMATOIRE BIOLOGIQUE
Définition : ensemble des modifications biologiques qui accompagnent une inflammation.
La CRP est synthétisée par le foie sous l'effet de l'IL-6.
La VS mesure la chute des hématies en une heure.
L'hyperleucocytose traduit la mobilisation des polynucléaires neutrophiles.
Le fibrinogène augmente et favorise les rouleaux d'hématies.
Traitement : celui de la cause, puis surveillance de la CRP.`;

const STORY = [
  "Tout commence par une agression : une bactérie entre dans un tissu, ou une articulation se blesse. Les cellules de garde la repèrent et donnent l'alerte.",
  "Cette alerte voyage dans le sang jusqu'au foie, qui change aussitôt de travail et fabrique des protéines de défense.",
  "Le médecin voit alors un malade fiévreux et fatigué, et une prise de sang lui montre cette alerte en marche.",
].join("\n\n");

const TOPICS = [
  ["L'alerte dans le tissu", "le macrophage du tissu reconnaît la bactérie grâce à ses récepteurs de surface", "les vaisseaux voisins se dilatent et laissent sortir un liquide riche en protéines", "les polynucléaires neutrophiles roulent contre la paroi puis la traversent"],
  ["La réponse du foie", "l'interleukine 6 se fixe sur l'hépatocyte et change les gènes qu'il exprime", "la protéine C réactive se colle à la membrane des bactéries mortes", "le fibrinogène produit en excès rend le plasma plus visqueux"],
  ["La vitesse de sédimentation", "les hématies s'empilent en rouleaux quand le fibrinogène augmente", "les rouleaux plus lourds tombent plus vite au fond du tube gradué", "la colonne de plasma clair devient plus haute après une heure"],
  ["La numération sanguine", "la moelle osseuse libère ses réserves de polynucléaires neutrophiles", "les plaquettes augmentent aussi sous l'effet de la thrombopoïétine", "l'anémie inflammatoire vient du fer retenu dans les macrophages"],
  ["Les signes chez le patient", "l'hypothalamus élève la température centrale et provoque les frissons", "l'articulation atteinte devient rouge, chaude, gonflée et douloureuse", "la perte musculaire apparaît quand l'inflammation dure plusieurs mois"],
  ["Traiter la cause", "l'antibiotique détruit la paroi de la bactérie responsable", "la ponction évacue le liquide trouble de l'articulation infectée", "la baisse de la protéine C réactive confirme que le traitement agit"],
] as const;

const chapter = ([title, ...facts]: readonly string[], n: number) =>
  [
    `## ${n}. ${title}`,
    `Regarde d'abord où nous en sommes : ${facts[0]}, et c'est le premier maillon de ce chapitre ${n}.`,
    `**Pourquoi ?** Parce que ${facts[1]}, ce qui change tout pour la suite du chapitre ${n}.`,
    `### Le mécanisme pas à pas`,
    `- Au départ, ${facts[0]}.\n- Ensuite, ${facts[1]}.\n- Enfin, ${facts[2]}, au terme du chapitre ${n}.`,
    `Comment le voit-on ? Au laboratoire comme au lit du malade, ${facts[2]}, et cela se vérifie au chapitre ${n}.`,
    `> **📌 Piège d'examen** : dans le chapitre ${n}, ${facts[2]}, jamais l'inverse.`,
    `✦ الخلاصة: هذا هو الجزء رقم ${n} من الدرس`,
  ].join("\n\n");

/** Everything around the chapters: none of it may receive an illustration. */
const TITLE = "# Le syndrome inflammatoire biologique\n\n*Comprendre l'alerte du corps, de la bactérie à la prise de sang, sans rien apprendre par cœur.*";
const CONTENTS = `## Sommaire\n\n${TOPICS.map(([title], i) => `- ${i + 1}. ${title}`).join("\n")}`;
const DIAGRAM = "```mermaid\nflowchart TD\n  A[\"Bactérie\"] --> B[\"Macrophage\"]\n\n  B --> C[\"Foie\"]\n```";
const TABLE = "| Examen | Ce qui change | Ce que cela prouve |\n|---|---|---|\n| VS | elle est accélérée | le fibrinogène est élevé |\n| CRP | elle est élevée | le foie a reçu l'alerte |";
const RECAP = "## Récapitulatif\n\nLe foie, prévenu par l'interleukine 6, fabrique la protéine C réactive et le fibrinogène, ce qui accélère la vitesse de sédimentation.";
const MINUTE = "## L'histoire complète du cours en 60 secondes\n\nUne bactérie entre, le macrophage alerte, le foie répond, le sang change, et le médecin lit cette réponse sur la prise de sang.";

export const STORY_SECTION = `## Le film du cours\n\n${STORY}`;
export const LESSON = [TITLE, STORY_SECTION, CONTENTS, ...TOPICS.map((topic, i) => chapter(topic, i + 1)), DIAGRAM, "Ce tableau rassemble les deux examens que tu liras le plus souvent :", TABLE, RECAP, MINUTE].join("\n\n");
/** The same one, long enough to be shown chunk by chunk (components/reader/MedicalMarkdown.tsx). */
export const LONG_LESSON = [TITLE, STORY_SECTION, CONTENTS, ...Array.from({ length: 24 }, (_, i) => chapter(TOPICS[i % TOPICS.length], i + 1)), DIAGRAM, TABLE, RECAP, MINUTE].join("\n\n");
