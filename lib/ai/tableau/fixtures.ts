/**
 * Mode Tableau — the prototype's two scripted lessons (heart failure, acid–
 * base), re-expressed in the semantic lesson format. Used for QA without AI
 * cost: POST /api/tableau with `fixture` (non-production only) streams them,
 * and the client answers mic questions with the scripted Q&A items.
 *
 * `say` texts and board texts are the prototype's, verbatim (the Henderson-
 * Hasselbalch keypoint is condensed to the 36-character keypoint limit).
 */
import type { TableauAnswer, TableauLesson } from "./types";

export type TableauFixtureId = "ic" | "ph";

export const TABLEAU_FIXTURE_IDS: readonly TableauFixtureId[] = ["ic", "ph"];

const IC: TableauLesson = {
  title: "Physiopathologie de l'Insuffisance Cardiaque",
  subtitle: "Déséquilibre, compensations, cercle vicieux",
  outline: ["Le déséquilibre", "Les compensations", "Court terme vs long terme", "Pièges & à retenir"],
  beats: [
    {
      step: 0,
      say: "Imagine une balance. À gauche, ce que le cœur fournit : le débit cardiaque. À droite, ce dont l'organisme a besoin.",
      ops: [{ op: "balance", left: { label: "offre", under: "Débit cardiaque" }, right: { label: "demande", under: "Besoins" } }],
    },
    {
      step: 0,
      say: "Dans l'insuffisance cardiaque, le cœur ne suit plus. L'offre devient trop faible : la balance penche du côté des besoins.",
      ops: [
        { op: "tilt", side: "right", strength: "strong" },
        { op: "line", id: "ofd", text: "Offre < demande", style: "note", color: "red" },
      ],
    },
    {
      step: 0,
      say: "Définition à retenir : le cœur n'assure plus un débit adapté aux besoins de l'organisme… ou seulement au prix de pressions de remplissage élevées.",
      ops: [
        { op: "line", id: "d1", text: "IC = débit insuffisant pour les besoins", style: "title", color: "slate" },
        { op: "line", id: "d2", text: "… ou au prix de pressions de remplissage ↑", style: "normal", color: "slate" },
      ],
    },
    {
      step: 0,
      say: "Le débit cardiaque, c'est le volume d'éjection systolique multiplié par la fréquence cardiaque.",
      ops: [{ op: "line", id: "qc", text: "Qc = VES × FC", style: "formula", color: "slate" }],
    },
    {
      step: 0,
      say: "Et le volume d'éjection dépend de trois facteurs : la précharge, la contractilité et la postcharge. Garde-les en tête !",
      ops: [{ op: "line", id: "ves", text: "VES ← précharge · contractilité · postcharge", style: "normal", color: "blue" }],
    },
    {
      step: 1,
      say: "Pour défendre la pression artérielle, l'organisme déclenche des mécanismes de compensation. On les range dans un tableau : compensation à gauche, décompensation à droite.",
      ops: [{ op: "table", left: "Compensation (court terme)", right: "Décompensation (long terme)" }],
    },
    {
      step: 1,
      say: "Premier mécanisme : le système sympathique. Il accélère le cœur et renforce sa contraction : le débit remonte.",
      ops: [{ op: "row", id: "c1", col: "left", text: "1. Sympathique : ↑ FC, ↑ contractilité", color: "blue" }],
    },
    {
      step: 1,
      say: "Deuxième : le système rénine-angiotensine-aldostérone. Il resserre les vaisseaux et retient l'eau et le sel : la précharge augmente.",
      ops: [{ op: "row", id: "c2", col: "left", text: "2. SRAA : vasoconstriction + rétention Na^{+}/H_{2}O", color: "blue" }],
    },
    {
      step: 1,
      say: "Troisième : la loi de Frank-Starling. Plus le ventricule est rempli, plus il se contracte fort : le volume d'éjection augmente.",
      ops: [{ op: "row", id: "c3", col: "left", text: "3. Frank-Starling : ↑ précharge → ↑ VES", color: "blue" }],
    },
    {
      step: 1,
      say: "Résultat : à court terme, le débit est maintenu, et la balance revient presque à l'équilibre.",
      ops: [
        { op: "tilt", side: "right", strength: "slight" },
        { op: "line", id: "ok", text: "✓ à court terme : débit maintenu… pour l’instant", style: "note", color: "blue" },
      ],
    },
    {
      step: 2,
      say: "Le problème : ces compensations s'emballent. À long terme, elles deviennent toxiques pour le cœur : c'est la décompensation.",
      ops: [{ op: "underline", ref: "table:right", color: "red", wavy: true }],
    },
    {
      step: 2,
      say: "Le sympathique fait battre le cœur trop vite et trop fort : tachycardie, besoins en oxygène accrus, arythmies.",
      ops: [{ op: "row", id: "e1", col: "right", text: "Tachycardie, ↑ besoins en O_{2}, arythmies", color: "slate" }],
    },
    {
      step: 2,
      say: "Le SRAA surcharge le système : la postcharge augmente, et l'eau retenue s'accumule… œdèmes, voire œdème aigu du poumon.",
      ops: [{ op: "row", id: "e2", col: "right", text: "↑ postcharge + congestion (œdèmes, OAP)", color: "slate" }],
    },
    {
      step: 2,
      say: "Et le ventricule, trop étiré, se dilate et se remodèle : sa contractilité baisse encore.",
      ops: [{ op: "row", id: "e3", col: "right", text: "Dilatation, remodelage → ↓ contractilité", color: "slate" }],
    },
    {
      step: 2,
      say: "C'est un cercle vicieux : chaque compensation aggrave l'insuffisance cardiaque… et la balance repart du mauvais côté.",
      ops: [
        { op: "conclusion", id: "vic", text: "Cercle vicieux : la compensation aggrave l’IC", loop: true },
        { op: "tilt", side: "right", strength: "strong" },
      ],
    },
    {
      step: 3,
      say: "Les pièges classiques. Un : sur un cœur déjà dilaté, la courbe de Frank-Starling plafonne. Remplir davantage n'augmente plus le débit : ça donne de la congestion.",
      ops: [
        { op: "circle", ref: "c3", color: "red" },
        { op: "trap", id: "t1", text: "Cœur dilaté : Frank-Starling plafonne → ↑ précharge = congestion" },
      ],
    },
    {
      step: 3,
      say: "Deux : une fraction d'éjection normale n'exclut pas l'insuffisance cardiaque. C'est l'IC à fraction d'éjection préservée : le problème, c'est le remplissage.",
      ops: [
        { op: "underline", ref: "d2", word: "pressions de remplissage", color: "red", wavy: false },
        { op: "trap", id: "t2", text: "FE normale n’exclut pas l’IC (IC à FE préservée : remplissage)" },
      ],
    },
    {
      step: 3,
      say: "Trois : ces mécanismes sont utiles à court terme, mais délétères à long terme. C'est pour ça que les traitements de fond les bloquent.",
      ops: [
        { op: "underline", ref: "c1", word: "Sympathique", color: "red", wavy: false },
        { op: "underline", ref: "c2", word: "SRAA", color: "red", wavy: false },
      ],
    },
    {
      step: 3,
      say: "Et la formule qui résume tout : pression artérielle moyenne égale volume d'éjection, fois fréquence cardiaque, fois résistances vasculaires. L'organisme défend sa pression… au prix du cœur.",
      ops: [{ op: "keypoint", id: "f", text: "PAM ≈ VES × FC × RVS", note: "← défendue… au prix du cœur" }],
    },
    {
      step: 3,
      say: "Voilà : déséquilibre, compensation, décompensation. Une question ? Appuie sur le micro !",
      ops: [],
    },
  ],
};

const IC_ANSWERS: TableauAnswer[] = [
  {
    q: "Pourquoi le débit, c’est VES × FC ?",
    say: "Bonne question ! À chaque battement, le ventricule éjecte environ 70 millilitres : c'est le VES. Multiplié par environ 70 battements par minute, ça fait à peu près 5 litres par minute. Si l'un des deux baisse, l'autre doit monter pour garder le débit.",
    lines: [
      { text: "VES ≈ 70 mL par battement", color: "slate" },
      { text: "× FC ≈ 70 battements/min", color: "slate" },
      { text: "Qc ≈ 5 L/min", color: "blue", big: true },
      { text: "VES ↓ → FC ↑ pour compenser", color: "red" },
    ],
  },
  {
    q: "C’est quoi exactement la précharge ?",
    say: "La précharge, c'est l'étirement des fibres du ventricule en fin de diastole, reflété par le volume télédiastolique. Plus on étire, plus la contraction est forte… jusqu'à un plateau. Sur un cœur défaillant, la courbe est plus basse et plafonne plus vite.",
    lines: [
      { text: "Précharge = étirement en fin de diastole", color: "slate" },
      { text: "≈ volume télédiastolique (VTD)", color: "blue" },
      { text: "↑ étirement → ↑ force… jusqu’au plateau", color: "slate" },
    ],
    graph: {
      xLabel: "VTD (précharge)",
      yLabel: "VES",
      curves: [
        { label: "cœur normal", color: "blue", shape: "plateau" },
        { label: "IC : plateau bas", color: "red", shape: "plateau" },
      ],
    },
  },
  {
    q: "Pourquoi des bêtabloquants si le sympathique aide ?",
    say: "Parce qu'à long terme, la stimulation sympathique est toxique pour le myocarde. Les bêtabloquants, les IEC ou ARA2 et les antialdostérones bloquent ces compensations délétères : ils diminuent la mortalité. On les introduit à petite dose, puis on augmente progressivement.",
    lines: [
      { text: "Long terme : sympathique + SRAA = toxiques", color: "slate" },
      { text: "→ bêtabloquants, IEC/ARA2, anti-aldostérone", color: "blue" },
      { text: "= ↓ mortalité", color: "blue", big: true },
      { text: "⚠ petite dose, puis titration progressive", color: "red" },
    ],
  },
  {
    q: "Et le BNP, c’est une compensation aussi ?",
    say: "Oui ! Le BNP est sécrété par les ventricules quand ils sont étirés. Il favorise l'élimination du sodium et la vasodilatation : c'est une contre-régulation bénéfique… mais insuffisante. En pratique, on le dose pour le diagnostic et le pronostic.",
    lines: [
      { text: "BNP ← ventricules étirés", color: "slate" },
      { text: "natriurèse + vasodilatation = bénéfique", color: "blue" },
      { text: "… mais insuffisant face au SRAA", color: "slate" },
      { text: "Dosage : diagnostic & pronostic", color: "red" },
    ],
  },
];

const PH: TableauLesson = {
  title: "Équilibre Acido-Basique (pH)",
  subtitle: "Acidose vs alcalose, compensation, Henderson-Hasselbalch",
  outline: ["La balance du pH", "Acidose vs alcalose", "La compensation", "Pièges & formule"],
  beats: [
    {
      step: 0,
      say: "Le pH aussi, c'est une balance. D'un côté les acides, portés surtout par le CO₂. De l'autre, les bases : les bicarbonates.",
      ops: [
        {
          op: "balance",
          left: { label: "CO_{2}", under: "Acides", color: "red" },
          right: { label: "HCO_{3}^{–}", under: "Bases", color: "blue" },
        },
      ],
    },
    {
      step: 0,
      say: "Quand les deux s'équilibrent, le pH du sang est à 7,40, entre 7,35 et 7,45.",
      ops: [{ op: "line", id: "n1", text: "pH normal = 7,40 (7,35 – 7,45)", style: "title", color: "slate" }],
    },
    {
      step: 0,
      say: "Le lien entre les deux, c'est cette équation : le CO₂ et l'eau donnent de l'acide carbonique, qui libère un ion H plus et un bicarbonate.",
      ops: [{ op: "line", id: "n2", text: "CO_{2} + H_{2}O ⇌ H_{2}CO_{3} ⇌ H^{+} + HCO_{3}^{–}", style: "formula", color: "blue" }],
    },
    {
      step: 0,
      say: "Valeurs à connaître : bicarbonates autour de 24 millimoles par litre, PaCO₂ autour de 40 millimètres de mercure.",
      ops: [{ op: "line", id: "n3", text: "HCO_{3}^{–} ≈ 24 mmol/L · PaCO_{2} ≈ 40 mmHg", style: "normal", color: "slate" }],
    },
    {
      step: 0,
      say: "Le poumon règle le CO₂ en quelques minutes ; le rein règle les bicarbonates en quelques jours. Et c'est leur rapport qui fixe le pH : environ 20 pour 1.",
      ops: [
        { op: "line", id: "n4", text: "Poumon → CO_{2} (minutes) · Rein → HCO_{3}^{–} (jours)", style: "normal", color: "blue" },
        { op: "line", id: "n5", text: "pH ← rapport HCO_{3}^{–} / CO_{2} dissous ≈ 20", style: "normal", color: "slate" },
      ],
    },
    {
      step: 1,
      say: "Si ce rapport bouge, le pH bouge. Deux colonnes : l'acidose, pH sous 7,35… et l'alcalose, au-dessus de 7,45.",
      ops: [{ op: "table", left: "Acidose (pH < 7,35)", right: "Alcalose (pH > 7,45)" }],
    },
    {
      step: 1,
      say: "Acidose métabolique : les bicarbonates baissent. Par exemple une diarrhée, ou une acidocétose diabétique. La balance penche côté acide.",
      ops: [
        { op: "row", id: "a1", col: "left", text: "Métabolique : ↓ HCO_{3}^{–} (diarrhée, acidocétose)", color: "slate" },
        { op: "tilt", side: "left", strength: "strong" },
      ],
    },
    {
      step: 1,
      say: "Acidose respiratoire : le CO₂ s'accumule parce qu'on ventile mal. Hypoventilation, PaCO₂ qui monte.",
      ops: [{ op: "row", id: "a2", col: "left", text: "Respiratoire : ↑ PaCO_{2} (hypoventilation)", color: "slate" }],
    },
    {
      step: 1,
      say: "L'alcalose, c'est le miroir : des bicarbonates qui montent, souvent après des vomissements… ou une PaCO₂ qui baisse quand on hyperventile.",
      ops: [
        { op: "tilt", side: "right", strength: "strong" },
        { op: "row", id: "b1", col: "right", text: "Métabolique : ↑ HCO_{3}^{–} (vomissements)", color: "slate" },
        { op: "row", id: "b2", col: "right", text: "Respiratoire : ↓ PaCO_{2} (hyperventilation)", color: "slate" },
      ],
    },
    {
      step: 1,
      say: "Retiens le principe : métabolique, ce sont les bicarbonates ; respiratoire, c'est le CO₂.",
      ops: [
        { op: "tilt", side: "level", strength: "slight" },
        { op: "underline", ref: "a1", word: "Métabolique", color: "blue", wavy: false },
        { op: "underline", ref: "a2", word: "Respiratoire", color: "blue", wavy: false },
      ],
    },
    {
      step: 2,
      say: "Face à un trouble, l'organisme compense avec l'autre système. Ajoutons la ligne des compensations.",
      ops: [{ op: "divider" }],
    },
    {
      step: 2,
      say: "Une acidose métabolique ? Le poumon hyperventile pour chasser du CO₂ : la PaCO₂ baisse. C'est rapide : de quelques minutes à quelques heures.",
      ops: [
        { op: "tilt", side: "left", strength: "strong" },
        { op: "row", id: "k1", col: "left", text: "Si métabolique → poumon : hyperventilation, ↓ PaCO_{2}", color: "blue" },
        { op: "tilt", side: "left", strength: "slight" },
      ],
    },
    {
      step: 2,
      say: "Une acidose respiratoire ? C'est le rein qui compense, en retenant des bicarbonates. Plus lent : deux à cinq jours.",
      ops: [{ op: "row", id: "k2", col: "left", text: "Si respiratoire → rein : retient HCO_{3}^{–} (2–5 j)", color: "blue" }],
    },
    {
      step: 2,
      say: "Pour l'alcalose, c'est l'inverse : hypoventilation si c'est métabolique, et le rein élimine des bicarbonates si c'est respiratoire.",
      ops: [
        { op: "row", id: "k3", col: "right", text: "Si métabolique → poumon : hypoventilation, ↑ PaCO_{2}", color: "blue" },
        { op: "row", id: "k4", col: "right", text: "Si respiratoire → rein : élimine HCO_{3}^{–} (2–5 j)", color: "blue" },
      ],
    },
    {
      step: 2,
      say: "Regarde la balance : la compensation la ramène vers l'équilibre… presque. Jamais tout à fait.",
      ops: [
        { op: "tilt", side: "left", strength: "slight" },
        { op: "line", id: "al", text: "≈ retour vers l’équilibre… jamais parfait", style: "note", color: "blue" },
      ],
    },
    {
      step: 3,
      say: "Piège numéro un : la compensation ne corrige jamais complètement le pH. Si le pH est parfaitement normal avec des valeurs anormales, cherche un deuxième trouble.",
      ops: [
        { op: "trap", id: "t1", text: "La compensation ne normalise jamais complètement le pH" },
        { op: "underline", ref: "t1", word: "jamais", color: "red", wavy: true },
      ],
    },
    {
      step: 3,
      say: "Piège numéro deux : la compensation va dans le même sens que le trouble. Bicarbonates qui baissent… PaCO₂ qui baisse aussi.",
      ops: [
        { op: "circle", ref: "k1", color: "red" },
        { op: "trap", id: "t2", text: "Compensation = même sens : ↓ HCO_{3}^{–} → ↓ PaCO_{2}" },
      ],
    },
    {
      step: 3,
      say: "Et la formule à connaître par cœur : Henderson-Hasselbalch. Le pH égale 6,1, plus le logarithme du rapport : bicarbonates sur 0,03 fois la PaCO₂.",
      ops: [{ op: "keypoint", id: "f", text: "pH = 6,1 + log(HCO_{3}^{–} / 0,03 × PaCO_{2})", note: "24 / 1,2 = 20 ✓" }],
    },
    {
      step: 3,
      say: "Avec les valeurs normales : 24 sur 1,2, ça fait 20. Log de 20, environ 1,3. Et 6,1 plus 1,3… 7,4. Tout est cohérent !",
      ops: [],
    },
    {
      step: 3,
      say: "Voilà l'essentiel de l'équilibre acido-basique. Une question ? Appuie sur le micro, je t'explique.",
      ops: [],
    },
  ],
};

const PH_ANSWERS: TableauAnswer[] = [
  {
    q: "Pourquoi le CO_{2} est-il un acide ?",
    say: "Parce qu'il se combine à l'eau pour former de l'acide carbonique, qui libère des ions H plus. Plus de CO₂, plus d'H plus, donc un pH plus bas. C'est un acide volatil : le poumon l'élimine à chaque expiration.",
    lines: [
      { text: "CO_{2} ↑ → H_{2}CO_{3} ↑ → H^{+} ↑ → pH ↓", color: "blue", big: true },
      { text: "= acide « volatil »", color: "slate" },
      { text: "éliminé par le poumon (ventilation)", color: "slate" },
    ],
  },
  {
    q: "Comment savoir si c’est métabolique ou respiratoire ?",
    say: "Regarde d'abord le pH, puis qui l'explique. Si les bicarbonates vont dans le même sens que le pH, c'est métabolique. Si la PaCO₂ va en sens inverse du pH, c'est respiratoire.",
    lines: [
      { text: "1) pH ↓ = acidose · pH ↑ = alcalose", color: "slate" },
      { text: "2) HCO_{3}^{–} même sens que le pH → métabolique", color: "blue" },
      { text: "    PaCO_{2} sens inverse du pH → respiratoire", color: "blue" },
      { text: "ex : pH ↓ + HCO_{3}^{–} ↓ → acidose métabolique", color: "red" },
    ],
  },
  {
    q: "Comment vérifier que la compensation est adaptée ?",
    say: "Pour une acidose métabolique, utilise la formule de Winter : PaCO₂ attendue égale 1,5 fois les bicarbonates, plus 8, à plus ou moins 2. Si la PaCO₂ mesurée sort de cette fourchette, il y a un trouble respiratoire associé.",
    lines: [
      { text: "Winter : PaCO_{2} attendue = 1,5 × HCO_{3}^{–} + 8 ± 2", color: "blue" },
      { text: "ex : HCO_{3}^{–} = 12 → PaCO_{2} att. ≈ 26 (24–28)", color: "slate" },
      { text: "mesurée hors fourchette → trouble associé", color: "red" },
    ],
  },
  {
    q: "Et le trou anionique, ça sert à quoi ?",
    say: "Devant une acidose métabolique, calcule le trou anionique : le sodium, moins la somme chlore plus bicarbonates. Normal autour de 12. S'il est élevé, un acide a été ajouté : acidocétose, lactates, insuffisance rénale, toxiques. S'il est normal, on a perdu des bicarbonates, comme dans la diarrhée.",
    lines: [
      { text: "TA = Na^{+} - (Cl^{–} + HCO_{3}^{–}) ≈ 12 ± 4", color: "slate", big: true },
      { text: "TA ↑ : cétose, lactates, IR, toxiques", color: "red" },
      { text: "TA normal : perte de HCO_{3}^{–} (diarrhée)", color: "blue" },
    ],
  },
];

export const TABLEAU_FIXTURES: Record<TableauFixtureId, { lesson: TableauLesson; answers: TableauAnswer[] }> = {
  ic: { lesson: IC, answers: IC_ANSWERS },
  ph: { lesson: PH, answers: PH_ANSWERS },
};

export function isTableauFixtureId(value: unknown): value is TableauFixtureId {
  return value === "ic" || value === "ph";
}
