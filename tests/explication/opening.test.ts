import { answers, resetCloud, texts } from "./cloud";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { beforeEach, test } from "node:test";
import { STUDIO_PROMPT_CONFIG } from "@/lib/ai/studio-prompts";
import { isOpeningStoryHeading, splitExplicationByChapter } from "@/lib/explication-sections";
import { explicationStoryRequest, readExplicationStory, storyProse, withOpeningStory, writeExplicationStory } from "@/lib/explication-story";
import { termsAlreadyMet } from "@/lib/explication-terms";
import { COURSE, LESSON } from "./fixtures";

/** The two changes made to the text: the opening story, and a « Comment & Pourquoi » tied to the course. */

const PROSE = [
  "Au départ, tout va bien : le rein filtre le sang goutte après goutte, et l'eau utile retourne dans le corps. Puis une artère se bouche, et le rein reçoit moins de sang qu'il ne lui en faut pour travailler.",
  "Comme il manque de pression, il croit que tout le corps se vide. Il libère alors un messager qui serre les vaisseaux et retient le sel, si bien que l'eau s'accumule et que la tension monte partout.",
  "Le patient gonfle des jambes et se plaint de maux de tête. Le médecin mesure sa tension, écoute son ventre, puis demande une image de ses artères, qui montre enfin l'endroit rétréci.",
  "En rouvrant ce passage, il rend au rein sa pression : le messager se tait, le sel repart dans les urines, et la tension redescend d'elle-même, parce que la cause a disparu.",
].join("\n\n");

beforeEach(resetCloud);

test("le prompt « Explication ultra-détaillée » est l'ancien, au caractère près, plus deux consignes", () => {
  const { systemPrompt, maxTokens } = STUDIO_PROMPT_CONFIG.explication;
  const added = systemPrompt.split("\n").filter((line) => /^- (CES DEUX RÉPONSES PARLENT DU COURS|RIGUEUR MÉDICALE STRICTE SUR LE SENS DES VARIATIONS)/.test(line));
  assert.equal(added.length, 2);
  // sha256 of the prompt of version 5, as it was before (18,612 characters).
  const before = systemPrompt.split("\n").filter((line) => !added.includes(line)).join("\n");
  assert.equal(createHash("sha256").update(before).digest("hex"), "4b5ac984a911d7166f9c017672b87fab3bfe56537bee6f448a46bd4658e9216d");
  assert.equal(maxTokens, 8_000);
  // Right after « POURQUOI ? » and « COMMENT ? ».
  const lines = systemPrompt.split("\n");
  const at = lines.indexOf(added[0]);
  assert.ok(lines[at - 1].startsWith("- COMMENT ?") && lines[at - 2].startsWith("- POURQUOI ?") && lines[at + 1] === added[1]);
  assert.match(added[0], /Un terme se définit UNE seule fois/);
  assert.match(added[1], /la VS est accélérée \(élevée\) et la CRP est élevée, jamais « effondrées »/);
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
    "[IMG_03]",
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
