import { answers, resetCloud, texts } from "./cloud";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { beforeEach, test } from "node:test";
import { STUDIO_EXPLICATION_PROMPT_VERSION, STUDIO_PROMPT_CONFIG } from "@/lib/ai/studio-prompts";
import { coursePlan } from "@/lib/explication-plan";
import { isOpeningStoryHeading, splitExplicationByChapter } from "@/lib/explication-sections";
import { explicationStoryRequest, readExplicationStory, storyProse, withOpeningStory, writeExplicationStory } from "@/lib/explication-story";
import { termsAlreadyMet } from "@/lib/explication-terms";
import { COURSE, LESSON } from "./fixtures";

/** What the writer is told, and the opening story. */

const PROSE = [
  "Au départ, tout va bien : le rein filtre le sang goutte après goutte, et l'eau utile retourne dans le corps. Puis une artère se bouche, et le rein reçoit moins de sang qu'il ne lui en faut pour travailler.",
  "Comme il manque de pression, il croit que tout le corps se vide. Il libère alors un messager qui serre les vaisseaux et retient le sel, si bien que l'eau s'accumule et que la tension monte partout.",
  "Le patient gonfle des jambes et se plaint de maux de tête. Le médecin mesure sa tension, écoute son ventre, puis demande une image de ses artères, qui montre enfin l'endroit rétréci.",
  "En rouvrant ce passage, il rend au rein sa pression : le messager se tait, le sel repart dans les urines, et la tension redescend d'elle-même, parce que la cause a disparu.",
].join("\n\n");

beforeEach(resetCloud);

/**
 * The lines version 7 changed or added (first and last, counted from 1): one
 * fact said once, the micrometric detail, a marker for each kind of notion,
 * and the example rewritten with them.
 */
const VERSION_7 = [[10, 10], [30, 31], [34, 35], [37, 49], [55, 55], [58, 58], [64, 67], [69, 69], [76, 76], [82, 82], [96, 98], [103, 103], [110, 131], [143, 143]];

test("le prompt « Explication ultra-détaillée » : les lignes gardées le sont au caractère près, le volume aussi", () => {
  const { systemPrompt, maxTokens } = STUDIO_PROMPT_CONFIG.explication;
  assert.equal(STUDIO_EXPLICATION_PROMPT_VERSION, 7);
  assert.equal(maxTokens, 8_000);
  const lines = systemPrompt.split("\n");
  const kept = lines.filter((_, i) => !VERSION_7.some(([first, last]) => i + 1 >= first && i + 1 <= last));
  assert.deepEqual([lines.length, kept.length], [148, 94]);
  // sha256 of these 94 lines in version 6, before the change.
  assert.equal(createHash("sha256").update(kept.join("\n")).digest("hex"), "1c3237becda7f29a484a72f2ed9f3bd1767ac41bad50aa90e69dee1d33a4325f");
  // Right after « POURQUOI ? » and « COMMENT ? », the two rules of version 6.
  const at = kept.findIndex((line) => line.startsWith("- CES DEUX RÉPONSES PARLENT DU COURS"));
  assert.match(kept[at], /Un terme se définit UNE seule fois/);
  assert.match(kept[at + 1], /^- RIGUEUR MÉDICALE STRICTE SUR LE SENS DES VARIATIONS.*la VS est accélérée \(élevée\) et la CRP est élevée, jamais « effondrées »/);
  // What version 7 asks for, and what it no longer asks for.
  assert.match(lines[9], /^- UN FAIT, UNE SEULE FOIS : .*Te paraphraser toi-même est aussi interdit que paraphraser le cours/);
  assert.match(lines[33], /^- LE DÉTAIL MICROMÉTRIQUE : /);
  assert.match(lines[41], /^LA FORME ÉPOUSE LE TYPE D'EXPLICATION : /);
  assert.match(lines[102], /la longueur totale, elle, ne change pas/);
  assert.doesNotMatch(systemPrompt, /60 secondes/);
});

test("chaque morceau connaît les sujets des autres, tels que le cours les titre", () => {
  const first = "L'HYPERTENSION ARTÉRIELLE\nI. DÉFINITION\nUne pression trop haute.\nII. PHYSIOPATHOLOGIE :\nQuatre mécanismes :\n i) le rein\n ii) le sympathique";
  const second = "La suite de la physiopathologie.\nIII - DIAGNOSTIC\nChapitre 4 : Le bilan initial\nCréatinine et kaliémie.";
  const third = "V/ TRAITEMENT\nRègles de vie.\nPartie 2 : La surveillance\n1. Première consultation\nIV. 5 g";
  // The chapter a piece opens in the middle of is still its own.
  assert.deepEqual(coursePlan(first, second, third), { before: ["DÉFINITION"], after: ["TRAITEMENT", "La surveillance"] });
  assert.deepEqual(coursePlan(`${first}\n${second}`, third, ""), { before: ["DÉFINITION", "PHYSIOPATHOLOGIE", "DIAGNOSTIC", "Le bilan initial"], after: [] });
  assert.deepEqual(coursePlan("", first, `${second}\n${third}`), { before: [], after: ["DIAGNOSTIC", "Le bilan initial", "TRAITEMENT", "La surveillance"] });
  // Words in capitals at the top of every page are not a chapter, and a course without numbered titles gives no plan.
  assert.deepEqual(coursePlan("FACULTÉ DE MÉDECINE\nCours de cardiologie", "FACULTÉ DE MÉDECINE\nSuite", "FACULTÉ DE MÉDECINE\nFin"), { before: [], after: [] });
  // Never more than ten subjects on each side: the nearest ones.
  const many = (from: number) => Array.from({ length: 14 }, (_, i) => `Chapitre ${from + i} : Sujet numéro ${from + i}`).join("\n");
  const { before, after } = coursePlan(many(1), "Chapitre 15 : Celui-ci", many(16));
  assert.deepEqual([before.length, before.at(-1), after.length, after[0]], [10, "Sujet numéro 14", 10, "Sujet numéro 16"]);
});

test("l'histoire : tout le cours lu, sa logique et non l'ordre des diapositives, aucune forme autre que la prose", () => {
  const { messages, callOptions } = explicationStoryRequest(COURSE);
  const [system, user] = messages.map(({ content }) => String(content));
  assert.ok(user.includes(COURSE));
  for (const rule of [/Ne suis PAS l'ordre des diapositives/, /point de départ/, /chez le patient/, /comment le médecin le reconnaît/, /comment il intervient/, /INTERDITS : titre.*schéma.*« Piège d'examen », « À retenir »/, /LA SIMPLICITÉ D'ABORD/, /jamais « effondrée »/]) assert.match(system, rule);
  assert.equal(callOptions.model, "deepseek-flash");
  assert.match(String(explicationStoryRequest(COURSE, "en").messages[0].content), /en ANGLAIS/);
  // A very long course is read to its end.
  const long = Array.from({ length: 4_000 }, (_, i) => `Ligne ${i} du cours, avec son contenu propre.`).join("\n");
  const excerpt = String(explicationStoryRequest(long).messages[1].content);
  assert.ok(excerpt.includes("Ligne 0 ") && excerpt.includes("Ligne 3999 ") && excerpt.length < 90_000);
});

test("jamais de schéma, d'encadré, de liste ni de titre dans l'ouverture", () => {
  assert.equal(storyProse(PROSE), PROSE);
  const [first, second, ...rest] = PROSE.split("\n\n");
  const dressed = [
    "Voici l'histoire de ton cours :",
    "## Acte 1",
    first,
    "```mermaid\nflowchart TD\n  A --> B\n```",
    '<FreeMedImage query="renal artery stenosis" />',
    `🩺 ${second}`,
    "---",
    ...rest,
    "> **📌 Piège d'examen** : la tension est élevée.",
    "**À retenir :**\n- le rein\n- le sel",
  ].join("\n\n");
  assert.equal(storyProse(dressed), PROSE);
  assert.doesNotMatch(storyProse(PROSE.replace("Puis une artère", "→ une artère"))!, /→/);
  assert.ok(storyProse(PROSE.replace("maux de tête. Le médecin", "maux de tête, comme ici :\n\n```mermaid\nflowchart TD\n```\n\nLe médecin"))!.includes("comme ici.\n\nLe médecin"));
  // A list or a box in the middle would leave a hole in the story: refused as a whole.
  assert.equal(storyProse([first, "- une étape\n- une autre", second, ...rest].join("\n\n")), null);
  assert.equal(storyProse([first, "**Piège d'examen :** ne confonds pas.", second, ...rest].join("\n\n")), null);
  assert.equal(storyProse("Je ne peux pas raconter ce cours."), null);
});

test("une histoire refusée est redemandée une fois, puis la leçon s'en passe ; une bonne est gardée", async () => {
  answers.text = ["- une liste", "- encore une liste", "- jamais demandée"];
  assert.equal(await writeExplicationStory(`${COURSE} A`), null);
  assert.equal(texts.length, 2);
  resetCloud();
  answers.text = ["- une liste", PROSE];
  assert.equal(await writeExplicationStory(`${COURSE} B`), PROSE);
  assert.equal(await writeExplicationStory(`${COURSE} B`), PROSE);
  assert.equal(await readExplicationStory(`${COURSE} B`), PROSE);
  assert.equal(await readExplicationStory(`${COURSE} C`), null);
  assert.equal(texts.length, 2);
  answers.textDown = 500;
  assert.equal(await writeExplicationStory(`${COURSE} D`), null);
});

test("elle ouvre la leçon, sans jamais compter comme un chapitre", () => {
  assert.equal(withOpeningStory("## 1. Un chapitre\n\nTexte.", PROSE), `## Le film du cours\n\n${PROSE}\n\n## 1. Un chapitre\n\nTexte.`);
  assert.equal(withOpeningStory("# Titre\n\n*Sous-titre*\n\n## Sommaire\n\n- 1", PROSE), `# Titre\n\n*Sous-titre*\n\n## Le film du cours\n\n${PROSE}\n\n## Sommaire\n\n- 1`);
  assert.ok(withOpeningStory("## One", PROSE, "en").startsWith("## The story of the course\n\n"));
  assert.equal(withOpeningStory("## 1. Un chapitre", null), "## 1. Un chapitre");
  const chapters = splitExplicationByChapter(LESSON).map(({ headingText }) => headingText);
  assert.ok(chapters.includes("1. L'alerte dans le tissu") && !chapters.some(isOpeningStoryHeading));
});

test("les termes déjà rencontrés plus haut dans le cours, et eux seuls", () => {
  const earlier = "La CRP et la VS montent. L'hyperleucocytose et l'anémie sont fréquentes. Le fibrinogène augmente.";
  assert.deepEqual(termsAlreadyMet(earlier, "Après trois jours, la VS reste élevée, la CRP baisse, l'anémie persiste, la ferritine monte et le fibrinogène aussi."), ["VS", "CRP", "anémie", "fibrinogène"]);
  assert.deepEqual(termsAlreadyMet("Un œdème, un ictère, une analyse, 3 grammes.", "L'analyse montre des œdèmes sans ictère, à 5 grammes."), ["œdèmes", "ictère"]);
  assert.deepEqual(termsAlreadyMet("", "La CRP et la VS."), []);
  assert.deepEqual(termsAlreadyMet(earlier, "LE TRAITEMENT DE LA CAUSE ET LA SURVEILLANCE DU PATIENT"), []);
  assert.deepEqual(termsAlreadyMet("Les anémies.", "Une anémie."), ["anémie"]);
  assert.ok(termsAlreadyMet(LESSON.repeat(2), LESSON).length <= 40);
});
