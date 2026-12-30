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

/** Everything around the chapters. */
const TITLE = "# Le syndrome inflammatoire biologique\n\n*Comprendre l'alerte du corps, de la bactérie à la prise de sang, sans rien apprendre par cœur.*";
const CONTENTS = `## Sommaire\n\n${TOPICS.map(([title], i) => `- ${i + 1}. ${title}`).join("\n")}`;
const DIAGRAM = "```mermaid\nflowchart TD\n  A[\"Bactérie\"] --> B[\"Macrophage\"]\n\n  B --> C[\"Foie\"]\n```";
const TABLE = "| Examen | Ce qui change | Ce que cela prouve |\n|---|---|---|\n| VS | elle est accélérée | le fibrinogène est élevé |\n| CRP | elle est élevée | le foie a reçu l'alerte |";
const RECAP = "## Récapitulatif\n\nLe foie, prévenu par l'interleukine 6, fabrique la protéine C réactive et le fibrinogène, ce qui accélère la vitesse de sédimentation.";
const MINUTE = "## L'histoire complète du cours en 60 secondes\n\nUne bactérie entre, le macrophage alerte, le foie répond, le sang change, et le médecin lit cette réponse sur la prise de sang.";

const STORY_SECTION = `## Le film du cours\n\n${STORY}`;
export const LESSON = [TITLE, STORY_SECTION, CONTENTS, ...TOPICS.map((topic, i) => chapter(topic, i + 1)), DIAGRAM, "Ce tableau rassemble les deux examens que tu liras le plus souvent :", TABLE, RECAP, MINUTE].join("\n\n");

/** A lesson with one passage of every kind the prompt asks for, in the words of its labels. */
export const PASSAGES = `## Le film du cours

Tout commence dans une artère du cœur. Depuis des années, une plaque de graisse grossit dans sa paroi, sans un bruit.

Un matin, la plaque se fend, un caillot se forme et l'artère se ferme.

## Sommaire

● Chapitre I : Où se joue l'infarctus ?
■ Chapitre II : Du caillot au muscle

## Chapitre I : Où se joue l'infarctus ? Les trois artères du cœur

Le cœur baigne dans le sang mais n'en boit presque rien : son muscle est nourri de l'extérieur.

🔤 **Le mot décortiqué :** **myo-** = muscle, **-carde** = cœur ; donc le muscle du cœur.

🧭 **Repère-toi :** pose la main sur ta poitrine, un peu à gauche
- **En avant** : l'artère interventriculaire antérieure descend entre les deux ventricules.
- **En dessous** : la coronaire droite nourrit la face posée sur le diaphragme.

<FreeMedImage query="coronary artery anatomy" />

## Chapitre II : Du caillot au muscle

💡 **Imagine :** un champ dont on ferme le canal ; les rangs les plus loin de l'eau sèchent d'abord.

⚙️ **Étape par étape :** du caillot à la cellule morte
1. *organe* — L'artère se ferme : en aval, le muscle ne reçoit plus d'oxygène.
2. *cellule* — Sans oxygène, les mitochondries cessent de fabriquer l'ATP (l'énergie de la cellule).
3. *molécule* — Les pompes de la membrane s'arrêtent faute d'ATP : le sodium et l'eau entrent, la cellule gonfle.

🔁 **La boucle :** moins de muscle ➔ moins de sang éjecté ➔ moins de sang dans les coronaires ➔ retour à l'étape 1

🩺 **Chez le patient :**
- **Une douleur qui serre** (étape 1) : elle ne cède pas au repos, et dure plus de 20 minutes.
- **La troponine monte** (étape 3) : la cellule rompue laisse filer cette protéine dans le sang.

📏 **Les chiffres :**
- **10 minutes** : le délai pour obtenir un électrocardiogramme.
- **20 à 40 minutes** : le temps qu'il faut aux premières cellules pour mourir.

⏳ **Dans le temps :**
- **Après 1 minute** : le muscle cesse de se contracter.
- **Après 6 à 12 heures** : presque toute l'épaisseur de la paroi est morte.

🔎 **Le raisonnement :**
1. **Une douleur prolongée** : l'artère est restée fermée ; ce n'est pas un simple angor.
2. **Un segment ST élevé** : toute l'épaisseur du muscle souffre, on débouche sans attendre.

💊 **Le maillon visé :**
- **L'aspirine** : l'enzyme des plaquettes ➔ elles ne se collent plus ➔ le caillot cesse de grossir
- **L'angioplastie** : le caillot lui-même ➔ un ballonnet rouvre l'artère

**1. La reperfusion.**

**Pourquoi si vite ?** Parce que le muscle meurt de l'intérieur vers l'extérieur, minute après minute.

| Marqueur | S'élève après |
|---|---|
| Troponine | 3 à 6 heures |

| Territoire | Dérivations | Artère | Ce que tu crains |
|---|---|---|---|
| Antérieur | V1 à V4 | Interventriculaire antérieure | La pompe lâche, car ce territoire porte la plus grande masse de muscle. |
| Inférieur | D2, D3, aVF | Coronaire droite | Le pouls ralentit. |

\`\`\`mermaid
graph TD
    A[Douleur prolongée] --> B{Segment ST élevé ?}
    B -->|oui| C[Déboucher l'artère]
    B -->|non| D[Doser la troponine]
\`\`\`

> **L'Astuce du Prof** : retiens le champ sans eau ; plus tu attends, plus la terre meurt.

> 🔴 **Douleur et sueurs froides.** Appelle sans attendre : chaque minute coûte du muscle.

> 🟡 **Attention** : chez le diabétique, la douleur peut manquer, car ses nerfs sont abîmés.

> 🔵 **Un détail fin** : la face interne du muscle, la plus loin des artères, meurt la première.

> 🟢 **L'essentiel en une phrase :** une artère bouchée tue le muscle minute après minute, et tout l'art est de la rouvrir à temps.

*ملخص بالعربية : انسداد الشريان يقتل عضلة القلب دقيقة بعد دقيقة، فالمطلوب فتحه قبل أن تموت.*

## Récapitulatif

✦ **Le champ sans eau** : plus tu attends, plus la terre meurt.`;

/** The same, as a lesson of before these labels writes it: steps in one paragraph, a word taken apart on the way, a diagram that is not a tree. */
export const OLDER = `## Pourquoi la pression monte-t-elle ? Les mécanismes de l'HTA essentielle

Le cours est clair : c'est une formule simple, PA = DC × RPT, et 140/90 mmHg au cabinet.

🔤 **Le mot décortiqué :** **vaso-** = vaisseau, **-constriction** = resserrement ; donc **vasoconstriction** = « les vaisseaux se resserrent ».

⚙️ **Étape par étape :** 1. Le rein libère la **rénine** ➔ 2. Elle devient **angiotensine II** ➔ 3. Les artères se resserrent ➔ 4. La pression monte.

⚙️ Le stress libère l'adrénaline ➔ le cœur bat plus vite ➔ la pression monte.

**2. L'hyperactivité du système nerveux sympathique.** Elle accélère le cœur. 🔤 **tachy-** = rapide, **-cardie** = cœur.

**Le cœur.** Il s'épaissit pour pousser plus fort.

- **Créatinine** : un déchet des muscles, que le rein élimine.
- **Kaliémie** (potassium dans le sang) : elle oriente vers une cause surrénalienne.

🩺 **Chez le patient :**

Rien, le plus souvent : c'est la prise de tension qui parle à sa place.

Deux habitudes comptent aussi :

- une ligne simple
- une autre, sans terme

> **📌 Piège d'examen** : la pression se mesure aux deux bras, jamais à un seul.

> Une remarque sans étiquette, et sans couleur.

🧪 **Un repère inconnu :** il garde sa forme de paragraphe.

\`\`\`mermaid
flowchart TD
    A[Pression élevée] --> B[Artère rigide]
    B --> C[Résistance plus forte]
    C --> A
\`\`\`

✦ الخلاصة: يرتفع الضغط لأن الشرايين تضيق ويزداد حجم الدم فيها.`;
